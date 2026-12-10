import type { FastifyInstance } from 'fastify';
import { and, desc, eq, inArray, or } from 'drizzle-orm';
import {
  isVideoPlatform,
  VideoLibraryItemsQuerySchema,
  VideoLibraryReplaceSchema,
  VideoLibrarySearchCandidatesSchema,
  type CanonicalTrack,
  type MappingStatus,
  type Platform,
  type PreferredCreator,
  type TrackVersionType,
  type VideoLibraryItemDto,
  type VideoLibraryLinkedTrackDto,
  type VideoLibraryListResponseDto,
  type VideoLibraryReplaceResultDto,
  type VideoMatchOptions,
} from '@tunesync/shared';
import {
  deadTrackFindings,
  syncRules,
  syncRuns,
  syncTrackMappings,
  trackCatalogCache,
  type DbContext,
} from '../db/index.js';
import type { AdapterRegistry } from '../adapters/index.js';
import type { SyncService } from '../core/sync-engine.js';
import {
  cleanVideoTrackForMusicSync,
  evaluateVideoCandidate,
} from '../core/video-matcher.js';

function makeTrackKey(platform: Platform, trackId: string): string {
  return `${platform}:${trackId}`;
}

function parseArtistsJson(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw) as unknown;
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function upsertVideoTrackCache(ctx: DbContext, track: CanonicalTrack): void {
  const cacheKey = makeTrackKey(track.platform, track.trackId);
  const now = Date.now();
  ctx.db
    .insert(trackCatalogCache)
    .values({
      cacheKey,
      platform: track.platform,
      trackId: track.trackId,
      title: track.title,
      localizedTitlesJson: track.localizedTitles ? JSON.stringify(track.localizedTitles) : null,
      subtitle: track.subtitle ?? null,
      artistsJson: JSON.stringify(track.artists ?? []),
      album: track.album ?? null,
      releaseDate: track.releaseDate ?? null,
      durationMs: track.durationMs ?? null,
      isrc: track.isrc ?? null,
      previewUrl: track.previewUrl ?? null,
      coverUrl: track.coverUrl ?? null,
      externalUrl: track.externalUrl ?? null,
      versionType: track.versionType ?? 'UNKNOWN',
      classifierSource: track.classifierSource ?? 'RULE',
      versionConfidence: track.versionConfidence ?? 0.5,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: trackCatalogCache.cacheKey,
      set: {
        title: track.title,
        artistsJson: JSON.stringify(track.artists ?? []),
        durationMs: track.durationMs ?? null,
        coverUrl: track.coverUrl ?? null,
        externalUrl: track.externalUrl ?? null,
        updatedAt: now,
      },
    })
    .run();
}

const VIDEO_PLAYLIST_CACHE_TTL_MS = 3 * 60 * 1000;

interface CachedPlaylistVideos {
  videos: CanonicalTrack[];
  fetchedAt: number;
}

export function registerVideoLibraryRoutes(
  app: FastifyInstance,
  ctx: DbContext,
  adapters: AdapterRegistry,
  syncService: SyncService,
): void {
  const playlistVideosCache = new Map<string, CachedPlaylistVideos>();
  const inflightPlaylistFetches = new Map<string, Promise<CanonicalTrack[]>>();

  const getLatestSyncFinishedAtForAccount = (accountId: string): number => {
    const ruleRows = ctx.db
      .select({ id: syncRules.id })
      .from(syncRules)
      .where(
        or(eq(syncRules.targetAccountId, accountId), eq(syncRules.sourceAccountId, accountId)),
      )
      .all();
    if (ruleRows.length === 0) return 0;
    const latestRun = ctx.db
      .select({ finishedAt: syncRuns.finishedAt })
      .from(syncRuns)
      .where(
        and(
          inArray(
            syncRuns.ruleId,
            ruleRows.map((r) => r.id),
          ),
          eq(syncRuns.dryRun, false),
        ),
      )
      .orderBy(desc(syncRuns.finishedAt))
      .limit(1)
      .get();
    return latestRun?.finishedAt ?? 0;
  };

  app.get('/api/video-library/items', async (req, reply) => {
    const parsed = VideoLibraryItemsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    const { accountId, playlistId, playlistName, refresh } = parsed.data;

    let accountCtx;
    try {
      accountCtx = syncService.loadAccountContext(accountId);
    } catch (err) {
      return reply.code(404).send({ error: err instanceof Error ? err.message : String(err) });
    }

    if (!isVideoPlatform(accountCtx.platform)) {
      return reply.code(400).send({ error: '仅支持 Bilibili 与 YouTube 视频音乐账号' });
    }

    const platform = accountCtx.platform;
    const cacheKey = `${accountId}:${playlistId}`;
    const nowMs = Date.now();
    let videos: CanonicalTrack[];
    try {
      const cached = !refresh ? playlistVideosCache.get(cacheKey) : undefined;
      const latestSyncAt = cached ? getLatestSyncFinishedAtForAccount(accountId) : 0;
      const isCacheFresh =
        cached !== undefined &&
        nowMs - cached.fetchedAt < VIDEO_PLAYLIST_CACHE_TTL_MS &&
        cached.fetchedAt >= latestSyncAt;

      if (isCacheFresh) {
        videos = cached.videos;
      } else {
        let fetchPromise = !refresh ? inflightPlaylistFetches.get(cacheKey) : undefined;
        if (!fetchPromise) {
          fetchPromise = adapters
            .get(platform)
            .getPlaylistTracks(accountCtx, playlistId)
            .then((fetched) => {
              playlistVideosCache.set(cacheKey, { videos: fetched, fetchedAt: Date.now() });
              return fetched;
            })
            .finally(() => {
              if (inflightPlaylistFetches.get(cacheKey) === fetchPromise) {
                inflightPlaylistFetches.delete(cacheKey);
              }
            });
          inflightPlaylistFetches.set(cacheKey, fetchPromise);
        }
        videos = await fetchPromise;
      }
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }

    const videoKeys = videos.map((v) => makeTrackKey(platform, v.trackId));
    const mappingsByVideoKey = new Map<
      string,
      Array<{
        mappingId: string;
        otherKey: string;
        ruleId: string;
        matchScore: number;
        matchStatus: MappingStatus;
        matchReason?: string;
      }>
    >();
    const otherTrackKeys = new Set<string>();
    const ruleIds = new Set<string>();

    if (videoKeys.length > 0) {
      const mappingRows = ctx.db
        .select()
        .from(syncTrackMappings)
        .where(
          or(
            inArray(syncTrackMappings.targetTrackKey, videoKeys),
            inArray(syncTrackMappings.sourceTrackKey, videoKeys),
          ),
        )
        .all();

      const videoKeySet = new Set(videoKeys);
      for (const m of mappingRows) {
        if (m.targetTrackKey && videoKeySet.has(m.targetTrackKey) && m.sourceTrackKey) {
          const list = mappingsByVideoKey.get(m.targetTrackKey) ?? [];
          list.push({
            mappingId: m.id,
            otherKey: m.sourceTrackKey,
            ruleId: m.ruleId,
            matchScore: m.matchScore,
            matchStatus: m.status as MappingStatus,
            matchReason: m.matchReason ?? undefined,
          });
          mappingsByVideoKey.set(m.targetTrackKey, list);
          otherTrackKeys.add(m.sourceTrackKey);
          ruleIds.add(m.ruleId);
        } else if (m.sourceTrackKey && videoKeySet.has(m.sourceTrackKey) && m.targetTrackKey) {
          const list = mappingsByVideoKey.get(m.sourceTrackKey) ?? [];
          list.push({
            mappingId: m.id,
            otherKey: m.targetTrackKey,
            ruleId: m.ruleId,
            matchScore: m.matchScore,
            matchStatus: m.status as MappingStatus,
            matchReason: m.matchReason ?? undefined,
          });
          mappingsByVideoKey.set(m.sourceTrackKey, list);
          otherTrackKeys.add(m.targetTrackKey);
          ruleIds.add(m.ruleId);
        }
      }
    }

    const cacheMap = new Map<string, typeof trackCatalogCache.$inferSelect>();
    if (otherTrackKeys.size > 0) {
      const cacheRows = ctx.db
        .select()
        .from(trackCatalogCache)
        .where(inArray(trackCatalogCache.cacheKey, [...otherTrackKeys]))
        .all();
      for (const row of cacheRows) {
        cacheMap.set(row.cacheKey, row);
      }
    }

    const ruleNameMap = new Map<string, string>();
    if (ruleIds.size > 0) {
      const ruleRows = ctx.db
        .select({ id: syncRules.id, name: syncRules.name })
        .from(syncRules)
        .where(inArray(syncRules.id, [...ruleIds]))
        .all();
      for (const r of ruleRows) {
        ruleNameMap.set(r.id, r.name);
      }
    }

    let linkedCount = 0;
    let deadCount = 0;

    const items: VideoLibraryItemDto[] = videos.map((video) => {
      if (video.availability === 'UNAVAILABLE') {
        deadCount++;
      }
      const key = makeTrackKey(platform, video.trackId);
      const rawLinks = mappingsByVideoKey.get(key) ?? [];
      const mappingIds = [...new Set(rawLinks.map((l) => l.mappingId))];
      const seenLinked = new Set<string>();
      const linkedTracks: VideoLibraryLinkedTrackDto[] = [];

      for (const link of rawLinks) {
        const cached = cacheMap.get(link.otherKey);
        if (!cached) continue;
        const dedupKey = `${cached.platform}:${cached.trackId}`;
        if (seenLinked.has(dedupKey)) continue;
        seenLinked.add(dedupKey);
        linkedTracks.push({
          platform: cached.platform as Platform,
          trackId: cached.trackId,
          title: cached.title,
          artists: parseArtistsJson(cached.artistsJson),
          album: cached.album ?? undefined,
          coverUrl: cached.coverUrl ?? undefined,
          externalUrl: cached.externalUrl ?? undefined,
          versionType: (cached.versionType as TrackVersionType) || undefined,
          ruleId: link.ruleId,
          ruleName: ruleNameMap.get(link.ruleId),
          matchScore: link.matchScore,
          matchStatus: link.matchStatus,
          matchReason: link.matchReason,
        });
      }

      if (linkedTracks.length > 0) {
        linkedCount++;
      }

      let suggestedSearchQuery = '';
      const primaryLinked = linkedTracks[0];
      if (primaryLinked) {
        suggestedSearchQuery = [primaryLinked.title, primaryLinked.artists[0]]
          .filter(Boolean)
          .join(' ')
          .trim();
      } else if (video.availability !== 'UNAVAILABLE') {
        const cleaned = cleanVideoTrackForMusicSync(video);
        suggestedSearchQuery = [cleaned.title, cleaned.artists[0]]
          .filter(Boolean)
          .join(' ')
          .trim();
      }

      return {
        video,
        suggestedSearchQuery,
        linkedTracks,
        mappingIds,
      };
    });

    const response: VideoLibraryListResponseDto = {
      accountId,
      accountName: accountCtx.displayName,
      platform,
      playlistId,
      playlistName: playlistName || playlistId,
      total: items.length,
      linkedCount,
      deadCount,
      items,
    };

    return response;
  });

  app.post('/api/video-library/search-candidates', async (req, reply) => {
    const parsed = VideoLibrarySearchCandidatesSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    const {
      accountId,
      query,
      contentMode,
      preferredCreator,
      preferOfficialLabels,
      preferSinglePart,
      limit,
    } = parsed.data;

    let accountCtx;
    try {
      accountCtx = syncService.loadAccountContext(accountId);
    } catch (err) {
      return reply.code(404).send({ error: err instanceof Error ? err.message : String(err) });
    }
    if (!isVideoPlatform(accountCtx.platform)) {
      return reply.code(400).send({ error: '仅支持 Bilibili 与 YouTube 视频音乐账号' });
    }

    // Merge any blockedCreators configured on sync rules targeting this video account
    const ruleRowsForBlock = ctx.db
      .select({ videoOptionsJson: syncRules.videoOptionsJson })
      .from(syncRules)
      .where(eq(syncRules.targetAccountId, accountId))
      .all();
    const blockedCreatorsMap = new Map<string, PreferredCreator>();
    for (const r of ruleRowsForBlock) {
      if (!r.videoOptionsJson) continue;
      try {
        const parsedOpts = JSON.parse(r.videoOptionsJson) as Partial<VideoMatchOptions>;
        for (const bc of parsedOpts.blockedCreators ?? []) {
          const key = (bc.id || bc.name).trim().toLowerCase();
          if (key && !blockedCreatorsMap.has(key)) blockedCreatorsMap.set(key, bc);
        }
      } catch {
        // ignore malformed json
      }
    }

    const videoOptions: VideoMatchOptions = {
      contentMode,
      preferOfficialLabels,
      preferredCreators: preferredCreator ? [preferredCreator] : [],
      blockedCreators: [...blockedCreatorsMap.values()],
      strictCreatorsOnly: false,
      preferSinglePart,
    };

    try {
      const results = await adapters.get(accountCtx.platform).searchTracks(accountCtx, {
        title: query,
        artists: [],
        rawQuery: query,
        limit,
        videoOptions,
      });

      const dummySource: CanonicalTrack = {
        platform: accountCtx.platform,
        trackId: '__search__',
        title: query,
        artists: [],
      };
      const ranked = results
        .map((track) => ({
          track,
          eval: evaluateVideoCandidate(dummySource, track, videoOptions),
        }))
        .filter((item) => !item.eval.rejectedByBlockedCreator)
        .sort((a, b) => b.eval.delta - a.eval.delta)
        .map((item) => item.track);

      return ranked;
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/video-library/replace', async (req, reply) => {
    const parsed = VideoLibraryReplaceSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    const { accountId, playlistId, oldTrackId, newTrack, removeOld } = parsed.data;

    let accountCtx;
    try {
      accountCtx = syncService.loadAccountContext(accountId);
    } catch (err) {
      return reply.code(404).send({ error: err instanceof Error ? err.message : String(err) });
    }
    if (!isVideoPlatform(accountCtx.platform)) {
      return reply.code(400).send({ error: '仅支持 Bilibili 与 YouTube 视频音乐账号' });
    }

    const platform = accountCtx.platform;
    const adapter = adapters.get(platform);
    const normalizedNewTrack: CanonicalTrack = {
      ...newTrack,
      platform,
    };

    // 1. Safe add-before-remove: add new video into the playlist/fav folder FIRST
    try {
      await adapter.addTracks(accountCtx, playlistId, [normalizedNewTrack.trackId]);
    } catch (err) {
      return reply.code(400).send({
        error: `添加新视频失败，未删除原视频：${err instanceof Error ? err.message : String(err)}`,
      });
    }

    // 2. Remove old video (best-effort if already removed/unavailable on platform)
    let removedOld = false;
    if (
      removeOld !== false &&
      oldTrackId !== normalizedNewTrack.trackId &&
      typeof adapter.removeTracks === 'function'
    ) {
      try {
        await adapter.removeTracks(accountCtx, playlistId, [oldTrackId]);
        removedOld = true;
      } catch {
        removedOld = false;
      }
    }

    // 3. Invalidate cached playlist videos so subsequent reload sees the updated video immediately
    playlistVideosCache.delete(`${accountId}:${playlistId}`);

    // 4. Cache new video and re-link any existing sync_track_mappings & dead_track_findings
    upsertVideoTrackCache(ctx, normalizedNewTrack);
    const oldKey = makeTrackKey(platform, oldTrackId);
    const newKey = makeTrackKey(platform, normalizedNewTrack.trackId);
    const now = Date.now();

    const targetMappingRows = ctx.db
      .select({ id: syncTrackMappings.id })
      .from(syncTrackMappings)
      .where(eq(syncTrackMappings.targetTrackKey, oldKey))
      .all();
    for (const row of targetMappingRows) {
      ctx.db
        .update(syncTrackMappings)
        .set({
          targetTrackKey: newKey,
          status: 'SYNCED',
          matchScore: 1,
          matchReason: '视频音乐库手动替换为更佳版本',
          lastSyncedAt: now,
        })
        .where(eq(syncTrackMappings.id, row.id))
        .run();
    }

    const sourceMappingRows = ctx.db
      .select({ id: syncTrackMappings.id })
      .from(syncTrackMappings)
      .where(eq(syncTrackMappings.sourceTrackKey, oldKey))
      .all();
    for (const row of sourceMappingRows) {
      ctx.db
        .update(syncTrackMappings)
        .set({
          sourceTrackKey: newKey,
          lastSyncedAt: now,
        })
        .where(eq(syncTrackMappings.id, row.id))
        .run();
    }

    const deadRows = ctx.db
      .select({ id: deadTrackFindings.id })
      .from(deadTrackFindings)
      .where(
        and(
          eq(deadTrackFindings.accountId, accountId),
          eq(deadTrackFindings.trackId, oldTrackId),
          eq(deadTrackFindings.status, 'OPEN'),
        ),
      )
      .all();
    for (const d of deadRows) {
      ctx.db
        .update(deadTrackFindings)
        .set({
          status: 'REPLACED',
          resolvedAt: now,
          replacementTrackJson: JSON.stringify(normalizedNewTrack),
          replacementAccountId: accountId,
          replacementPlaylistId: playlistId,
        })
        .where(eq(deadTrackFindings.id, d.id))
        .run();
    }

    const updatedMappingsCount = targetMappingRows.length + sourceMappingRows.length;
    const result: VideoLibraryReplaceResultDto = {
      ok: true,
      oldTrackId,
      newTrack: normalizedNewTrack,
      removedOld,
      updatedMappingsCount,
      resolvedDeadTracksCount: deadRows.length,
      message: removedOld
        ? `已替换为「${normalizedNewTrack.title}」并移除原视频`
        : `已添加新视频「${normalizedNewTrack.title}」到当前列表`,
    };

    return result;
  });
}
