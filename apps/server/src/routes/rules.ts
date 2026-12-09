import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { and, desc, eq, inArray } from 'drizzle-orm';
import {
  CopyDiffTracksSchema,
  CreateSyncRuleSchema,
  RemoveDiffTracksSchema,
  ResetRuleStateSchema,
  ResyncMissingTracksSchema,
  UpdateSyncRuleSchema,
  type CanonicalTrack,
  type MappingStatus,
  type Platform,
  type SyncMode,
  type SyncRuleDto,
  type SyncRunDto,
  type SyncRunStatus,
  type TrackMappingDto,
  type TrackVersionType,
  type VersionPolicy,
} from '@tunesync/shared';
import {
  platformAccounts,
  playlistSnapshots,
  syncRules,
  syncRuns,
  syncTrackMappings,
  trackCatalogCache,
  type DbContext,
} from '../db/index.js';
import type { SyncService } from '../core/sync-engine.js';
import type { SyncScheduler } from '../core/scheduler.js';
import {
  extractNetEasePlaylistId,
  extractQQPlaylistId,
  extractYouTubeMusicPlaylistId,
} from '../adapters/index.js';

function normalizePlaylistRef(platform: string | undefined, playlistId: string): string {
  const trimmed = playlistId.trim();
  if (platform === 'qqmusic') {
    return extractQQPlaylistId(trimmed);
  }
  if (platform === 'netease') {
    return extractNetEasePlaylistId(trimmed);
  }
  if (platform === 'youtube_music') {
    return extractYouTubeMusicPlaylistId(trimmed);
  }
  return trimmed;
}

export function registerRuleRoutes(
  app: FastifyInstance,
  ctx: DbContext,
  syncService: SyncService,
  scheduler: SyncScheduler,
): void {
  app.get('/api/rules', async () => {
    const rules = ctx.db.select().from(syncRules).orderBy(desc(syncRules.createdAt)).all();
    const accounts = ctx.db.select().from(platformAccounts).all();
    const accMap = new Map(accounts.map((a) => [a.id, a]));
    const runs = ctx.db.select().from(syncRuns).orderBy(desc(syncRuns.startedAt)).all();
    const snapshots = ctx.db.select().from(playlistSnapshots).all();
    const mappings = ctx.db.select().from(syncTrackMappings).all();

    const lastRunByRule = new Map<string, typeof syncRuns.$inferSelect>();
    for (const run of runs) {
      if (!lastRunByRule.has(run.ruleId)) {
        lastRunByRule.set(run.ruleId, run);
      }
    }

    const ruleById = new Map(rules.map((r) => [r.id, r]));
    const latestCountByPlaylist = new Map<string, { count: number; updatedAt: number }>();
    const recordPlaylistCount = (
      accountId: string | undefined,
      playlistId: string | undefined,
      count: number | undefined,
      updatedAt: number | undefined,
    ) => {
      if (!accountId || !playlistId || typeof count !== 'number') return;
      const key = `${accountId}:${playlistId}`;
      const ts = updatedAt ?? 0;
      const prev = latestCountByPlaylist.get(key);
      if (!prev || ts >= prev.updatedAt) {
        latestCountByPlaylist.set(key, { count, updatedAt: ts });
      }
    };

    const snapCountByRule = new Map<
      string,
      { source?: number; target?: number; updatedAt?: number }
    >();
    for (const snap of snapshots) {
      let count = 0;
      try {
        const arr = JSON.parse(snap.trackIdsJson) as unknown[];
        count = Array.isArray(arr) ? arr.length : 0;
      } catch {
        count = 0;
      }
      const entry = snapCountByRule.get(snap.ruleId) ?? {};
      if (snap.side === 'SOURCE') entry.source = count;
      else if (snap.side === 'TARGET') entry.target = count;
      entry.updatedAt = Math.max(entry.updatedAt ?? 0, snap.capturedAt);
      snapCountByRule.set(snap.ruleId, entry);

      const ruleRow = ruleById.get(snap.ruleId);
      if (ruleRow) {
        if (snap.side === 'SOURCE') {
          recordPlaylistCount(ruleRow.sourceAccountId, ruleRow.sourcePlaylistId, count, snap.capturedAt);
        } else if (snap.side === 'TARGET') {
          recordPlaylistCount(ruleRow.targetAccountId, ruleRow.targetPlaylistId, count, snap.capturedAt);
        }
      }
    }

    for (const r of rules) {
      const live = syncService.getLiveRuleCounts(r.id);
      if (live) {
        recordPlaylistCount(r.sourceAccountId, r.sourcePlaylistId, live.sourceCount, live.updatedAt);
        recordPlaylistCount(r.targetAccountId, r.targetPlaylistId, live.targetCount, live.updatedAt);
      }
    }

    const syncedCountByRule = new Map<string, number>();
    for (const m of mappings) {
      if (m.status === 'SYNCED' || m.status === 'DEGRADED') {
        syncedCountByRule.set(m.ruleId, (syncedCountByRule.get(m.ruleId) ?? 0) + 1);
      }
    }

    return rules.map((r): SyncRuleDto => {
      const src = accMap.get(r.sourceAccountId);
      const dst = accMap.get(r.targetAccountId);
      const lastRun = lastRunByRule.get(r.id);
      const live = syncService.getLiveRuleCounts(r.id);
      const snap = snapCountByRule.get(r.id);
      const sharedSrc = latestCountByPlaylist.get(`${r.sourceAccountId}:${r.sourcePlaylistId}`);
      const sharedDst = latestCountByPlaylist.get(`${r.targetAccountId}:${r.targetPlaylistId}`);
      return {
        id: r.id,
        name: r.name,
        sourceAccountId: r.sourceAccountId,
        sourcePlatform: (src?.platform ?? 'qqmusic') as Platform,
        sourcePlaylistId: r.sourcePlaylistId,
        sourcePlaylistName: r.sourcePlaylistName,
        targetAccountId: r.targetAccountId,
        targetPlatform: (dst?.platform ?? 'spotify') as Platform,
        targetPlaylistId: r.targetPlaylistId,
        targetPlaylistName: r.targetPlaylistName,
        syncMode: (r.syncMode === 'BIDIRECTIONAL'
          ? 'BIDIRECTIONAL'
          : r.syncMode === 'MIRROR'
            ? 'MIRROR'
            : 'APPEND_ONLY') as SyncMode,
        versionPolicy: r.versionPolicy as VersionPolicy,
        pollIntervalMinutes: r.pollIntervalMinutes,
        enabled: r.enabled,
        notes: r.notes ?? null,
        skipInstrumental: Boolean(r.skipInstrumental),
        skipRemix: Boolean(r.skipRemix),
        excludeKeywords: r.excludeKeywords ?? null,
        deleteCircuitRatio: r.deleteCircuitRatio ?? 30,
        notFoundRetryDays: r.notFoundRetryDays ?? 7,
        lastRunAt: lastRun?.startedAt ?? null,
        lastRunStatus: (lastRun?.status as SyncRunStatus) ?? null,
        isRunning: syncService.isRuleRunning(r.id),
        sourceTrackCount: live?.sourceCount ?? snap?.source ?? sharedSrc?.count ?? null,
        targetTrackCount: live?.targetCount ?? snap?.target ?? sharedDst?.count ?? null,
        syncedCount: syncedCountByRule.get(r.id) ?? 0,
        diffUpdatedAt:
          live?.updatedAt ?? snap?.updatedAt ?? sharedSrc?.updatedAt ?? sharedDst?.updatedAt ?? null,
        createdAt: r.createdAt,
      };
    });
  });

  app.post('/api/rules', async (req, reply) => {
    const parsed = CreateSyncRuleSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    const data = parsed.data;
    const srcAcc = ctx.db
      .select()
      .from(platformAccounts)
      .where(eq(platformAccounts.id, data.sourceAccountId))
      .get();
    const dstAcc = ctx.db
      .select()
      .from(platformAccounts)
      .where(eq(platformAccounts.id, data.targetAccountId))
      .get();

    const normSrcPl = normalizePlaylistRef(srcAcc?.platform, data.sourcePlaylistId);
    const normDstPl = normalizePlaylistRef(dstAcc?.platform, data.targetPlaylistId);
    if (data.sourceAccountId === data.targetAccountId && normSrcPl === normDstPl) {
      return reply.code(400).send({ error: '源歌单与目标歌单不能完全相同' });
    }

    const id = crypto.randomUUID();
    const now = Date.now();

    ctx.db
      .insert(syncRules)
      .values({
        id,
        name: data.name,
        sourceAccountId: data.sourceAccountId,
        sourcePlaylistId: data.sourcePlaylistId,
        sourcePlaylistName: data.sourcePlaylistName ?? null,
        targetAccountId: data.targetAccountId,
        targetPlaylistId: data.targetPlaylistId,
        targetPlaylistName: data.targetPlaylistName ?? null,
        syncMode: data.syncMode,
        versionPolicy: data.versionPolicy,
        pollIntervalMinutes: data.pollIntervalMinutes,
        enabled: data.enabled,
        notes: data.notes?.trim() || null,
        skipInstrumental: Boolean(data.skipInstrumental),
        skipRemix: Boolean(data.skipRemix),
        excludeKeywords: data.excludeKeywords?.trim() || null,
        deleteCircuitRatio: data.deleteCircuitRatio ?? 30,
        notFoundRetryDays: data.notFoundRetryDays ?? 7,
        createdAt: now,
      })
      .run();

    scheduler.reloadRule(id);
    const created = ctx.db.select().from(syncRules).where(eq(syncRules.id, id)).get()!;
    return reply.code(201).send(created);
  });

  app.patch('/api/rules/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const parsed = UpdateSyncRuleSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    const existing = ctx.db.select().from(syncRules).where(eq(syncRules.id, id)).get();
    if (!existing) return reply.code(404).send({ error: '规则不存在' });

    const nextSourceAccId = parsed.data.sourceAccountId ?? existing.sourceAccountId;
    const nextTargetAccId = parsed.data.targetAccountId ?? existing.targetAccountId;
    const nextSourcePlId = parsed.data.sourcePlaylistId ?? existing.sourcePlaylistId;
    const nextTargetPlId = parsed.data.targetPlaylistId ?? existing.targetPlaylistId;

    if (nextSourceAccId === nextTargetAccId) {
      const acc = ctx.db
        .select()
        .from(platformAccounts)
        .where(eq(platformAccounts.id, nextSourceAccId))
        .get();
      if (
        normalizePlaylistRef(acc?.platform, nextSourcePlId) ===
        normalizePlaylistRef(acc?.platform, nextTargetPlId)
      ) {
        return reply.code(400).send({ error: '源歌单与目标歌单不能完全相同' });
      }
    }

    const { resetMappingsOnEndpointChange, ...patchFields } = parsed.data;
    if (patchFields.notes !== undefined) {
      patchFields.notes = patchFields.notes?.trim() || null;
    }
    if (patchFields.excludeKeywords !== undefined) {
      patchFields.excludeKeywords = patchFields.excludeKeywords?.trim() || null;
    }
    if (patchFields.sourcePlaylistName !== undefined) {
      patchFields.sourcePlaylistName = patchFields.sourcePlaylistName?.trim() || null;
    }
    if (patchFields.targetPlaylistName !== undefined) {
      patchFields.targetPlaylistName = patchFields.targetPlaylistName?.trim() || null;
    }

    const endpointsChanged =
      nextSourceAccId !== existing.sourceAccountId ||
      nextTargetAccId !== existing.targetAccountId ||
      nextSourcePlId.trim() !== existing.sourcePlaylistId.trim() ||
      nextTargetPlId.trim() !== existing.targetPlaylistId.trim();

    ctx.db.update(syncRules).set(patchFields).where(eq(syncRules.id, id)).run();

    if (endpointsChanged) {
      // Clear stale 3-way/mirror snapshots & live counts whenever source or target playlist changes
      ctx.db.delete(playlistSnapshots).where(eq(playlistSnapshots.ruleId, id)).run();
      syncService.clearLiveRuleCounts(id);
      if (resetMappingsOnEndpointChange) {
        ctx.db.delete(syncTrackMappings).where(eq(syncTrackMappings.ruleId, id)).run();
      }
    }

    scheduler.reloadRule(id);
    const updated = ctx.db.select().from(syncRules).where(eq(syncRules.id, id)).get()!;
    return updated;
  });

  app.post('/api/rules/:id/reset-state', async (req, reply) => {
    const { id } = req.params as { id: string };
    const parsed = ResetRuleStateSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    const existing = ctx.db.select().from(syncRules).where(eq(syncRules.id, id)).get();
    if (!existing) return reply.code(404).send({ error: '规则不存在' });

    if (syncService.isRuleRunning(id)) {
      return reply.code(409).send({ error: '该规则正在同步中，请先停止同步后再重置状态' });
    }

    let deletedMappings = 0;
    let deletedSnapshots = 0;

    if (parsed.data.mode === 'unmatched') {
      const res = ctx.db
        .delete(syncTrackMappings)
        .where(
          and(
            eq(syncTrackMappings.ruleId, id),
            inArray(syncTrackMappings.status, ['NOT_FOUND', 'NEEDS_REVIEW', 'IGNORED']),
          ),
        )
        .run();
      deletedMappings = res.changes;
    } else if (parsed.data.mode === 'snapshots') {
      const res = ctx.db.delete(playlistSnapshots).where(eq(playlistSnapshots.ruleId, id)).run();
      deletedSnapshots = res.changes;
      syncService.clearLiveRuleCounts(id);
    } else if (parsed.data.mode === 'all') {
      const mRes = ctx.db.delete(syncTrackMappings).where(eq(syncTrackMappings.ruleId, id)).run();
      const sRes = ctx.db.delete(playlistSnapshots).where(eq(playlistSnapshots.ruleId, id)).run();
      deletedMappings = mRes.changes;
      deletedSnapshots = sRes.changes;
      syncService.clearLiveRuleCounts(id);
    }

    return { mode: parsed.data.mode, deletedMappings, deletedSnapshots };
  });

  app.delete('/api/rules/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    scheduler.unscheduleRule(id);
    ctx.db.delete(syncRules).where(eq(syncRules.id, id)).run();
    return reply.code(204).send();
  });

  app.post('/api/rules/:id/dry-run', async (req, reply) => {
    const { id } = req.params as { id: string };
    const { maxTracks } = (req.body as { maxTracks?: number } | undefined) ?? {};
    try {
      const result = await syncService.runDryPreview(id, maxTracks ?? 50);
      return result;
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/rules/:id/diff', async (req, reply) => {
    const { id } = req.params as { id: string };
    try {
      const diff = await syncService.getRuleDiff(id);
      return diff;
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/rules/:id/diff/resync-missing', async (req, reply) => {
    const { id } = req.params as { id: string };
    const parsed = ResyncMissingTracksSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    try {
      const result = await syncService.resyncMissingTracks(id, parsed.data);
      return result;
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/rules/:id/diff/remove-tracks', async (req, reply) => {
    const { id } = req.params as { id: string };
    const parsed = RemoveDiffTracksSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    try {
      const result = await syncService.removeTracksFromRuleSide(id, parsed.data);
      return result;
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/rules/:id/diff/copy-to-playlist', async (req, reply) => {
    const { id } = req.params as { id: string };
    const parsed = CopyDiffTracksSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    try {
      const result = await syncService.copyTracksToPlaylist(id, parsed.data);
      return result;
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/rules/:id/sync', async (req, reply) => {
    const { id } = req.params as { id: string };
    const { force } = (req.body as { force?: boolean } | undefined) ?? {};
    try {
      const run = await syncService.runSyncRule(id, { force: Boolean(force) });
      return run;
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/rules/:id/cancel', async (req, reply) => {
    const { id } = req.params as { id: string };
    const cancelled = syncService.cancelSyncRule(id);
    if (!cancelled) {
      return reply.code(404).send({ error: '该规则当前未在同步中' });
    }
    return { cancelled: true, message: '已发送停止指令，将在当前曲目结束后安全保存进度并停止' };
  });

  app.post('/api/rules/sync-all', async (req, reply) => {
    const { ruleIds } = (req.body as { ruleIds?: string[] } | undefined) ?? {};
    try {
      const summary = await syncService.runBatchRules(
        Array.isArray(ruleIds) && ruleIds.length > 0 ? ruleIds : undefined,
      );
      return summary;
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/runs', async () => {
    const runs = ctx.db
      .select()
      .from(syncRuns)
      .orderBy(desc(syncRuns.startedAt))
      .limit(50)
      .all();
    const rules = ctx.db.select().from(syncRules).all();
    const ruleMap = new Map(rules.map((r) => [r.id, r.name]));

    return runs.map((r): SyncRunDto => ({
      id: r.id,
      ruleId: r.ruleId,
      ruleName: ruleMap.get(r.ruleId) ?? r.ruleId,
      dryRun: r.dryRun,
      status: r.status as SyncRunStatus,
      addedCount: r.addedCount,
      removedCount: r.removedCount ?? 0,
      degradedCount: r.degradedCount,
      reviewCount: r.reviewCount,
      notFoundCount: r.notFoundCount,
      skippedCount: r.skippedCount,
      errorMessage: r.errorMessage,
      startedAt: r.startedAt,
      finishedAt: r.finishedAt,
    }));
  });

  app.get('/api/mappings', async (req) => {
    const { ruleId, status, q, limit, page, pageSize } = req.query as {
      ruleId?: string;
      status?: string;
      q?: string;
      limit?: string;
      page?: string;
      pageSize?: string;
    };
    const isPaginated = page !== undefined || pageSize !== undefined;
    const maxItems = Math.min(Math.max(Number(limit ?? '200') || 200, 1), 5000);
    const parsedPageSize = Math.min(Math.max(Number(pageSize ?? '20') || 20, 1), 200);
    const requestedPage = Math.max(Number(page ?? '1') || 1, 1);
    const search = q?.trim().toLowerCase() ?? '';

    const rows = ctx.db
      .select()
      .from(syncTrackMappings)
      .orderBy(desc(syncTrackMappings.lastSyncedAt))
      .all();

    const rules = ctx.db.select().from(syncRules).all();
    const ruleMap = new Map(rules.map((r) => [r.id, r.name]));
    const cacheRows = ctx.db.select().from(trackCatalogCache).all();
    const cacheMap = new Map(cacheRows.map((c) => [c.cacheKey, c]));

    const toTrack = (row: typeof trackCatalogCache.$inferSelect | undefined): CanonicalTrack | null => {
      if (!row) return null;
      return {
        platform: row.platform as Platform,
        trackId: row.trackId,
        title: row.title,
        localizedTitles: row.localizedTitlesJson ? JSON.parse(row.localizedTitlesJson) : undefined,
        subtitle: row.subtitle ?? undefined,
        artists: JSON.parse(row.artistsJson) as string[],
        album: row.album ?? undefined,
        releaseDate: row.releaseDate ?? undefined,
        durationMs: row.durationMs ?? undefined,
        isrc: row.isrc ?? undefined,
        previewUrl: row.previewUrl ?? undefined,
        coverUrl: row.coverUrl ?? undefined,
        externalUrl: row.externalUrl ?? undefined,
        versionType: row.versionType as TrackVersionType,
        versionConfidence: row.versionConfidence,
      };
    };

    const filtered: TrackMappingDto[] = [];
    for (const m of rows) {
      if (ruleId && m.ruleId !== ruleId) continue;
      if (status && m.status !== status) continue;

      const sourceTrack = toTrack(cacheMap.get(m.sourceTrackKey));
      if (!sourceTrack) continue;
      const targetTrack = m.targetTrackKey ? toTrack(cacheMap.get(m.targetTrackKey)) : null;

      if (search) {
        const hay = [
          sourceTrack.title,
          ...sourceTrack.artists,
          targetTrack?.title ?? '',
          ...(targetTrack?.artists ?? []),
          m.matchReason ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(search)) continue;
      }

      filtered.push({
        id: m.id,
        ruleId: m.ruleId,
        ruleName: ruleMap.get(m.ruleId) ?? m.ruleId,
        sourceTrack,
        targetTrack,
        status: m.status as MappingStatus,
        matchScore: m.matchScore,
        matchReason: m.matchReason,
        lastSyncedAt: m.lastSyncedAt,
      });

      if (!isPaginated && filtered.length >= maxItems) break;
    }

    if (!isPaginated) {
      return filtered;
    }

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / parsedPageSize));
    const safePage = Math.min(requestedPage, totalPages);
    const start = (safePage - 1) * parsedPageSize;
    return {
      items: filtered.slice(start, start + parsedPageSize),
      total,
      page: safePage,
      pageSize: parsedPageSize,
      totalPages,
    };
  });
}
