import crypto from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import type {
  AiSettings,
  CanonicalTrack,
  DryRunResultDto,
  DryRunTrackPreview,
  MappingStatus,
  MatchCandidate,
  NotificationSettings,
  Platform,
  ReviewReason,
  SyncRunDto,
  VersionPolicy,
} from '@tunesync/shared';
import {
  appSettings,
  decryptJson,
  encryptJson,
  platformAccounts,
  playlistSnapshots,
  reviewQueue,
  syncRules,
  syncRuns,
  syncTrackMappings,
  trackCatalogCache,
  type DbContext,
} from '../db/index.js';
import {
  AdapterRegistry,
  computeTrackListFingerprint,
  RateLimitError,
  type AccountContext,
  type PlatformCredentials,
  type SpotifyCredentials,
} from '../adapters/index.js';
import { classifyTrackByRules, resolveVersionPolicy } from './classifier/rules.js';
import { resolveArtistAliasesWithLlm } from './classifier/llm.js';
import { matchTrackAcrossPlatforms } from './matcher.js';
import { prematchFreeMetadata } from './prematch.js';
import { syncEventBus } from './events.js';
import { dispatchNotification, type NotificationMessage } from './notifier.js';

const NOT_FOUND_RETRY_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
const WRITE_FLUSH_BATCH_SIZE = 15;
const MIRROR_DELETE_CIRCUIT_RATIO = 0.3;
const MIRROR_DELETE_CIRCUIT_MIN_COUNT = 5;

export function makeTrackCacheKey(platform: Platform, trackId: string): string {
  return `${platform}:${trackId}`;
}

export class SyncService {
  private readonly runningRules = new Map<string, AbortController>();
  private artistAliasCache: Record<string, string[]> | null = null;

  constructor(
    private readonly ctx: DbContext,
    private readonly adapters: AdapterRegistry,
  ) {
    this.recoverStaleRuns();
  }

  isRuleRunning(ruleId: string): boolean {
    return this.runningRules.has(ruleId);
  }

  getRunningRuleIds(): string[] {
    return [...this.runningRules.keys()];
  }

  cancelSyncRule(ruleId: string): boolean {
    const controller = this.runningRules.get(ruleId);
    if (!controller) return false;
    controller.abort();
    return true;
  }

  /** Mark any leftover RUNNING runs from a previous process crash/restart as PARTIAL */
  private recoverStaleRuns(): void {
    const now = Date.now();
    this.ctx.db
      .update(syncRuns)
      .set({
        status: 'PARTIAL',
        errorMessage: '服务重启导致该次同步中断，剩余曲目将在下次同步自动续传',
        finishedAt: now,
      })
      .where(eq(syncRuns.status, 'RUNNING'))
      .run();
  }

  private loadArtistAliasCache(): Record<string, string[]> {
    if (this.artistAliasCache) return this.artistAliasCache;
    const row = this.ctx.db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, 'artist_alias_cache'))
      .get();
    if (!row) {
      this.artistAliasCache = {};
      return this.artistAliasCache;
    }
    try {
      this.artistAliasCache = decryptJson<Record<string, string[]>>(
        row.valueEncrypted,
        this.ctx.dataDir,
      );
    } catch {
      this.artistAliasCache = {};
    }
    return this.artistAliasCache;
  }

  private saveArtistAliasCache(cache: Record<string, string[]>): void {
    this.artistAliasCache = cache;
    const encrypted = encryptJson(cache, this.ctx.dataDir);
    const now = Date.now();
    this.ctx.db
      .insert(appSettings)
      .values({ key: 'artist_alias_cache', valueEncrypted: encrypted, updatedAt: now })
      .onConflictDoUpdate({
        target: appSettings.key,
        set: { valueEncrypted: encrypted, updatedAt: now },
      })
      .run();
  }

  private makeCachedIsrcLookup(targetPlatform: Platform) {
    return (isrc: string): CanonicalTrack | null => {
      const row = this.ctx.db
        .select()
        .from(trackCatalogCache)
        .where(
          and(
            eq(trackCatalogCache.platform, targetPlatform),
            eq(trackCatalogCache.isrc, isrc),
          ),
        )
        .get();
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
      };
    };
  }

  private shouldUseFreePrematch(targetAccount: AccountContext<PlatformCredentials>): boolean {
    if (process.env.VITEST) return false;
    // Enable Plan 2 free Deezer/iTunes ISRC pre-matching when targeting Spotify without Pathfinder Web Search config
    if (targetAccount.platform === 'spotify') {
      const creds = targetAccount.credentials as SpotifyCredentials;
      return !creds.webSearchConfig;
    }
    return false;
  }

  private makeArtistAliasResolver(aiSettings: AiSettings) {
    return async (artistName: string, sampleTitle: string): Promise<string[]> => {
      const key = artistName.trim().toLowerCase();
      if (!key) return [];
      const cache = this.loadArtistAliasCache();
      if (cache[key]) return cache[key]!;
      const resolved = await resolveArtistAliasesWithLlm({
        settings: aiSettings,
        artistName,
        sampleTitle,
      });
      cache[key] = resolved;
      this.saveArtistAliasCache(cache);
      return resolved;
    };
  }

  getAiSettings(): AiSettings {
    const row = this.ctx.db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, 'ai_settings'))
      .get();

    if (!row) {
      return {
        mode: 'disabled',
        baseUrl: 'http://127.0.0.1:11434/v1',
        model: 'qwen2.5:3b',
      };
    }
    return decryptJson<AiSettings>(row.valueEncrypted, this.ctx.dataDir);
  }

  saveAiSettings(next: AiSettings): AiSettings {
    const existing = this.getAiSettings();
    const merged: AiSettings = {
      mode: next.mode,
      baseUrl: next.baseUrl?.trim() || 'http://127.0.0.1:11434/v1',
      model: next.model?.trim() || 'qwen2.5:3b',
      // Preserve existing API key if UI leaves it empty when updating model/baseUrl
      apiKey: next.apiKey && next.apiKey.trim().length > 0 ? next.apiKey.trim() : existing.apiKey,
    };
    const encrypted = encryptJson(merged, this.ctx.dataDir);
    const now = Date.now();
    this.ctx.db
      .insert(appSettings)
      .values({ key: 'ai_settings', valueEncrypted: encrypted, updatedAt: now })
      .onConflictDoUpdate({
        target: appSettings.key,
        set: { valueEncrypted: encrypted, updatedAt: now },
      })
      .run();
    return merged;
  }

  getNotificationSettings(): NotificationSettings {
    const row = this.ctx.db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, 'notification_settings'))
      .get();

    if (!row) {
      return {
        enabled: false,
        provider: 'webhook',
        webhookUrl: '',
        telegramBotToken: '',
        telegramChatId: '',
        hasTelegramBotToken: false,
        barkUrl: '',
        onSyncFinished: true,
        onlyNotifyWhenChanged: true,
        onAuthExpired: true,
        onSyncError: true,
      };
    }

    const stored = decryptJson<NotificationSettings>(row.valueEncrypted, this.ctx.dataDir);
    return {
      ...stored,
      hasTelegramBotToken: Boolean(stored.telegramBotToken?.trim()),
    };
  }

  saveNotificationSettings(next: NotificationSettings): NotificationSettings {
    const existing = this.getNotificationSettings();
    const merged: NotificationSettings = {
      enabled: Boolean(next.enabled),
      provider: next.provider ?? 'webhook',
      webhookUrl: next.webhookUrl?.trim() ?? '',
      telegramBotToken:
        next.telegramBotToken && next.telegramBotToken.trim().length > 0
          ? next.telegramBotToken.trim()
          : existing.telegramBotToken ?? '',
      telegramChatId: next.telegramChatId?.trim() ?? '',
      barkUrl: next.barkUrl?.trim() ?? '',
      onSyncFinished: next.onSyncFinished ?? true,
      onlyNotifyWhenChanged: next.onlyNotifyWhenChanged ?? true,
      onAuthExpired: next.onAuthExpired ?? true,
      onSyncError: next.onSyncError ?? true,
    };

    const encrypted = encryptJson(merged, this.ctx.dataDir);
    const now = Date.now();
    this.ctx.db
      .insert(appSettings)
      .values({ key: 'notification_settings', valueEncrypted: encrypted, updatedAt: now })
      .onConflictDoUpdate({
        target: appSettings.key,
        set: { valueEncrypted: encrypted, updatedAt: now },
      })
      .run();

    return {
      ...merged,
      hasTelegramBotToken: Boolean(merged.telegramBotToken?.trim()),
    };
  }

  notifyEvent(msg: NotificationMessage, hasChanges = true): void {
    if (process.env.VITEST) return;
    const settings = this.getNotificationSettings();
    if (!settings.enabled) return;
    if (msg.event === 'sync_finished') {
      if (!settings.onSyncFinished) return;
      if (settings.onlyNotifyWhenChanged && !hasChanges) return;
    } else if (msg.event === 'sync_error' && !settings.onSyncError) {
      return;
    } else if (msg.event === 'auth_expired' && !settings.onAuthExpired) {
      return;
    }
    void dispatchNotification(settings, msg).catch(() => {});
  }

  private loadTrackByCacheKey(cacheKey: string): CanonicalTrack | null {
    const row = this.ctx.db
      .select()
      .from(trackCatalogCache)
      .where(eq(trackCatalogCache.cacheKey, cacheKey))
      .get();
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
      coverUrl: row.coverUrl ?? undefined,
      externalUrl: row.externalUrl ?? undefined,
      versionType: row.versionType as CanonicalTrack['versionType'],
    };
  }

  private computeMirrorRemovals(params: {
    sourceTracks: CanonicalTrack[];
    existingMappings: Array<typeof syncTrackMappings.$inferSelect>;
    existingTargetIds: Set<string>;
    targetPlatform: Platform;
  }): {
    targetIdsToRemove: string[];
    mappingIdsToRemove: string[];
    orphanMappingIds: string[];
    targetTracksPreview: CanonicalTrack[];
    circuitBreakerReason: string | null;
  } {
    const { sourceTracks, existingMappings, existingTargetIds, targetPlatform } = params;
    const currentSourceKeys = new Set(
      sourceTracks.map((t) => makeTrackCacheKey(t.platform, t.trackId)),
    );

    const syncedMappings = existingMappings.filter(
      (m) => (m.status === 'SYNCED' || m.status === 'DEGRADED') && Boolean(m.targetTrackKey),
    );
    const targetPrefix = `${targetPlatform}:`;

    const targetIdsToRemove: string[] = [];
    const mappingIdsToRemove: string[] = [];
    const orphanMappingIds: string[] = [];
    const targetTracksPreview: CanonicalTrack[] = [];
    const seenTargetIds = new Set<string>();

    for (const m of existingMappings) {
      if (currentSourceKeys.has(m.sourceTrackKey)) continue;
      if ((m.status === 'SYNCED' || m.status === 'DEGRADED') && m.targetTrackKey) {
        const targetId = m.targetTrackKey.startsWith(targetPrefix)
          ? m.targetTrackKey.slice(targetPrefix.length)
          : m.targetTrackKey;
        mappingIdsToRemove.push(m.id);
        if (existingTargetIds.has(targetId) && !seenTargetIds.has(targetId)) {
          seenTargetIds.add(targetId);
          targetIdsToRemove.push(targetId);
          const cached = this.loadTrackByCacheKey(m.targetTrackKey);
          if (cached) targetTracksPreview.push(cached);
        }
      } else {
        // Track was removed from source before it was ever synced — safe to clear stale mapping/review
        orphanMappingIds.push(m.id);
      }
    }

    let circuitBreakerReason: string | null = null;
    if (sourceTracks.length === 0 && syncedMappings.length > 0) {
      circuitBreakerReason =
        '源歌单本次拉取为空，为防接口异常误清空目标歌单，已触发安全熔断并跳过镜像删除';
    } else if (
      targetIdsToRemove.length >= MIRROR_DELETE_CIRCUIT_MIN_COUNT &&
      targetIdsToRemove.length / Math.max(syncedMappings.length, 1) > MIRROR_DELETE_CIRCUIT_RATIO
    ) {
      circuitBreakerReason = `待镜像移除 ${targetIdsToRemove.length} 首（超过已同步曲目 ${Math.round(
        MIRROR_DELETE_CIRCUIT_RATIO * 100,
      )}% 安全阈值），为防误删已暂停自动移除`;
    }

    return {
      targetIdsToRemove,
      mappingIdsToRemove,
      orphanMappingIds,
      targetTracksPreview,
      circuitBreakerReason,
    };
  }

  loadAccountContext(accountId: string): AccountContext<PlatformCredentials> {
    const row = this.ctx.db
      .select()
      .from(platformAccounts)
      .where(eq(platformAccounts.id, accountId))
      .get();

    if (!row) {
      throw new Error(`账号不存在: ${accountId}`);
    }

    const creds = decryptJson<PlatformCredentials>(row.credentialsEncrypted, this.ctx.dataDir);
    return {
      id: row.id,
      platform: row.platform as Platform,
      displayName: row.displayName,
      storefront: row.storefront,
      authMode: row.authMode,
      credentials: creds,
      onCredentialsUpdated: async (updated) => {
        const encrypted = encryptJson(updated, this.ctx.dataDir);
        const storefront =
          'storefront' in updated
            ? updated.storefront
            : 'market' in updated
              ? updated.market ?? row.storefront
              : row.storefront;
        this.ctx.db
          .update(platformAccounts)
          .set({ credentialsEncrypted: encrypted, storefront })
          .where(eq(platformAccounts.id, row.id))
          .run();
      },
    };
  }

  private upsertTrackCache(track: CanonicalTrack): string {
    const key = makeTrackCacheKey(track.platform, track.trackId);
    const now = Date.now();
    this.ctx.db
      .insert(trackCatalogCache)
      .values({
        cacheKey: key,
        platform: track.platform,
        trackId: track.trackId,
        title: track.title,
        localizedTitlesJson: track.localizedTitles ? JSON.stringify(track.localizedTitles) : null,
        subtitle: track.subtitle ?? null,
        artistsJson: JSON.stringify(track.artists),
        album: track.album ?? null,
        releaseDate: track.releaseDate ?? null,
        durationMs: track.durationMs ?? null,
        isrc: track.isrc ?? null,
        previewUrl: track.previewUrl ?? null,
        coverUrl: track.coverUrl ?? null,
        externalUrl: track.externalUrl ?? null,
        versionType: track.versionType ?? 'UNKNOWN',
        classifierSource: track.classifierSource ?? 'RULE',
        versionConfidence: track.versionConfidence ?? 0,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: trackCatalogCache.cacheKey,
        set: {
          title: track.title,
          localizedTitlesJson: track.localizedTitles ? JSON.stringify(track.localizedTitles) : null,
          subtitle: track.subtitle ?? null,
          artistsJson: JSON.stringify(track.artists),
          album: track.album ?? null,
          durationMs: track.durationMs ?? null,
          isrc: track.isrc ?? null,
          previewUrl: track.previewUrl ?? null,
          coverUrl: track.coverUrl ?? null,
          versionType: track.versionType ?? 'UNKNOWN',
          classifierSource: track.classifierSource ?? 'RULE',
          versionConfidence: track.versionConfidence ?? 0,
          updatedAt: now,
        },
      })
      .run();
    return key;
  }

  async runDryPreview(ruleId: string, maxTracks = 50): Promise<DryRunResultDto> {
    const rule = this.ctx.db.select().from(syncRules).where(eq(syncRules.id, ruleId)).get();
    if (!rule) throw new Error(`同步规则不存在: ${ruleId}`);

    const sourceAccount = this.loadAccountContext(rule.sourceAccountId);
    const targetAccount = this.loadAccountContext(rule.targetAccountId);
    const sourceAdapter = this.adapters.get(sourceAccount.platform);
    const targetAdapter = this.adapters.get(targetAccount.platform);
    const aiSettings = this.getAiSettings();
    const policy = rule.versionPolicy as VersionPolicy;

    const sourceTracks = await sourceAdapter.getPlaylistTracks(sourceAccount, rule.sourcePlaylistId);
    const existingTargetTracks = await targetAdapter.getPlaylistTracks(
      targetAccount,
      rule.targetPlaylistId,
    );
    const existingTargetIds = new Set(existingTargetTracks.map((t) => t.trackId));

    const existingMappings = this.ctx.db
      .select()
      .from(syncTrackMappings)
      .where(eq(syncTrackMappings.ruleId, rule.id))
      .all();
    const mappingBySource = new Map(existingMappings.map((m) => [m.sourceTrackKey, m]));

    const pendingTracks: CanonicalTrack[] = [];
    let alreadySynced = 0;

    for (const track of sourceTracks) {
      const key = makeTrackCacheKey(track.platform, track.trackId);
      const existing = mappingBySource.get(key);
      if (existing && (existing.status === 'SYNCED' || existing.status === 'IGNORED')) {
        alreadySynced++;
        continue;
      }
      pendingTracks.push(track);
    }

    const slice = pendingTracks.slice(0, maxTracks);

    // Batch prefetch ISRCs for tracks that don't require cross-version switching
    const batchIsrcs: string[] = [];
    for (const t of slice) {
      const srcCls = classifyTrackByRules(t);
      const dec = resolveVersionPolicy(policy, srcCls.versionType);
      if (!dec.needsCrossVersion && t.isrc) batchIsrcs.push(t.isrc);
    }
    const prefetchedIsrcMap =
      batchIsrcs.length > 0 ? await targetAdapter.searchByIsrc(targetAccount, batchIsrcs) : undefined;

    const items: DryRunTrackPreview[] = [];
    let synced = 0;
    let degraded = 0;
    let needsReview = 0;
    let notFound = 0;

    syncEventBus.emit({
      type: 'sync_started',
      ruleId: rule.id,
      dryRun: true,
      total: slice.length,
      processed: 0,
      message: `开始试运行预览（共 ${slice.length} 首待匹配曲目）`,
      timestamp: Date.now(),
    });

    const resolveArtistAliases = this.makeArtistAliasResolver(aiSettings);
    const lookupCachedTargetByIsrc = this.makeCachedIsrcLookup(targetAccount.platform);
    const prematchEnricher = this.shouldUseFreePrematch(targetAccount)
      ? prematchFreeMetadata
      : undefined;

    for (let i = 0; i < slice.length; i++) {
      const track = slice[i]!;
      const outcome = await matchTrackAcrossPlatforms({
        sourceTrack: track,
        targetAdapter,
        targetAccount,
        policy,
        aiSettings,
        prefetchedIsrcMap,
        resolveArtistAliases,
        prematchEnricher,
        lookupCachedTargetByIsrc,
      });

      const alreadyInTarget = Boolean(
        outcome.selectedCandidate && existingTargetIds.has(outcome.selectedCandidate.track.trackId),
      );

      if (outcome.status === 'SYNCED') synced++;
      else if (outcome.status === 'DEGRADED') degraded++;
      else if (outcome.status === 'NEEDS_REVIEW') needsReview++;
      else notFound++;

      items.push({
        ...outcome,
        alreadyInTarget,
      });

      syncEventBus.emit({
        type: 'track_processed',
        ruleId: rule.id,
        dryRun: true,
        processed: i + 1,
        total: slice.length,
        trackTitle: track.title,
        status: outcome.status,
        message: `${track.title} → ${outcome.status}`,
        timestamp: Date.now(),
      });
    }

    const mirrorPreview =
      rule.syncMode === 'MIRROR'
        ? this.computeMirrorRemovals({
            sourceTracks,
            existingMappings,
            existingTargetIds,
            targetPlatform: targetAccount.platform,
          })
        : null;

    syncEventBus.emit({
      type: 'sync_finished',
      ruleId: rule.id,
      dryRun: true,
      processed: slice.length,
      total: slice.length,
      status: 'SUCCESS',
      message: `试运行完成：命中 ${synced}，降级 ${degraded}，待确认 ${needsReview}，未找到 ${notFound}${
        mirrorPreview && mirrorPreview.targetIdsToRemove.length > 0
          ? `，镜像待移除 ${mirrorPreview.targetIdsToRemove.length}`
          : ''
      }`,
      timestamp: Date.now(),
    });

    return {
      ruleId: rule.id,
      totalSourceTracks: sourceTracks.length,
      pendingCount: pendingTracks.length,
      summary: {
        synced,
        degraded,
        needsReview,
        notFound,
        alreadySynced,
        toRemove: mirrorPreview?.targetIdsToRemove.length ?? 0,
      },
      items,
      toRemoveTracks: mirrorPreview?.targetTracksPreview ?? [],
    };
  }

  async runSyncRule(
    ruleId: string,
    options: { force?: boolean; prefetchedSourceTracks?: CanonicalTrack[] } = {},
  ): Promise<SyncRunDto> {
    if (this.runningRules.has(ruleId)) {
      throw new Error('该同步规则正在运行中，请稍后再试');
    }

    const rule = this.ctx.db.select().from(syncRules).where(eq(syncRules.id, ruleId)).get();
    if (!rule) throw new Error(`同步规则不存在: ${ruleId}`);

    const abortController = new AbortController();
    this.runningRules.set(ruleId, abortController);
    const runId = crypto.randomUUID();
    const startedAt = Date.now();

    this.ctx.db
      .insert(syncRuns)
      .values({
        id: runId,
        ruleId: rule.id,
        dryRun: false,
        status: 'RUNNING',
        startedAt,
      })
      .run();

    let addedCount = 0;
    let removedCount = 0;
    let degradedCount = 0;
    let reviewCount = 0;
    let notFoundCount = 0;
    let skippedCount = 0;
    let flushedWriteCount = 0;
    let flushPendingWrites: () => Promise<void> = async () => {};

    try {
      const sourceAccount = this.loadAccountContext(rule.sourceAccountId);
      const targetAccount = this.loadAccountContext(rule.targetAccountId);
      const sourceAdapter = this.adapters.get(sourceAccount.platform);
      const targetAdapter = this.adapters.get(targetAccount.platform);
      const aiSettings = this.getAiSettings();
      const policy = rule.versionPolicy as VersionPolicy;

      // Step 1: Fast fingerprint check for Spotify (saves pulling all tracks when unchanged)
      const prevSnap = this.ctx.db
        .select()
        .from(playlistSnapshots)
        .where(and(eq(playlistSnapshots.ruleId, rule.id), eq(playlistSnapshots.side, 'SOURCE')))
        .get();

      if (!options.force && sourceAccount.platform === 'spotify' && prevSnap) {
        const currentFp = await sourceAdapter.getPlaylistFingerprint(
          sourceAccount,
          rule.sourcePlaylistId,
        );
        if (currentFp && currentFp === prevSnap.fingerprint) {
          const finishedAt = Date.now();
          this.ctx.db
            .update(syncRuns)
            .set({ status: 'SUCCESS', finishedAt })
            .where(eq(syncRuns.id, runId))
            .run();
          return {
            id: runId,
            ruleId: rule.id,
            dryRun: false,
            status: 'SUCCESS',
            addedCount: 0,
            degradedCount: 0,
            reviewCount: 0,
            notFoundCount: 0,
            skippedCount: 0,
            errorMessage: null,
            startedAt,
            finishedAt,
          };
        }
      }

      // Step 2: Pull source tracks & existing target tracks (for write-before-deduplication)
      const sourceTracks =
        options.prefetchedSourceTracks ??
        (await sourceAdapter.getPlaylistTracks(sourceAccount, rule.sourcePlaylistId));
      const sourceFingerprint = computeTrackListFingerprint(sourceTracks.map((t) => t.trackId));

      const existingTargetTracks = await targetAdapter.getPlaylistTracks(
        targetAccount,
        rule.targetPlaylistId,
      );
      const existingTargetIds = new Set(existingTargetTracks.map((t) => t.trackId));

      const existingMappings = this.ctx.db
        .select()
        .from(syncTrackMappings)
        .where(eq(syncTrackMappings.ruleId, rule.id))
        .all();
      const mappingBySource = new Map(existingMappings.map((m) => [m.sourceTrackKey, m]));

      const now = Date.now();
      const pendingTracks: CanonicalTrack[] = [];

      for (const track of sourceTracks) {
        const sourceKey = makeTrackCacheKey(track.platform, track.trackId);
        const existing = mappingBySource.get(sourceKey);
        if (existing) {
          if (
            existing.status === 'SYNCED' ||
            existing.status === 'DEGRADED' ||
            existing.status === 'IGNORED' ||
            existing.status === 'NEEDS_REVIEW'
          ) {
            skippedCount++;
            continue;
          }
          if (
            !options.force &&
            existing.status === 'NOT_FOUND' &&
            existing.nextRetryAt &&
            existing.nextRetryAt > now
          ) {
            skippedCount++;
            continue;
          }
        }
        pendingTracks.push(track);
      }

      syncEventBus.emit({
        type: 'sync_started',
        ruleId: rule.id,
        runId,
        dryRun: false,
        total: pendingTracks.length,
        processed: 0,
        message: `开始同步「${rule.name}」（待处理 ${pendingTracks.length} 首）`,
        timestamp: Date.now(),
      });

      // Step 3: Batch ISRC prefetch for non-cross-version tracks
      const batchIsrcs: string[] = [];
      for (const t of pendingTracks) {
        const srcCls = classifyTrackByRules(t);
        const dec = resolveVersionPolicy(policy, srcCls.versionType);
        if (!dec.needsCrossVersion && t.isrc) batchIsrcs.push(t.isrc);
      }
      const prefetchedIsrcMap =
        batchIsrcs.length > 0
          ? await targetAdapter.searchByIsrc(targetAccount, batchIsrcs)
          : undefined;

      // Step 4: Match each pending track and flush target writes in batches (so rate limits / network blips never lose progress)
      let stopNotice: string | null = null;
      let trackErrorCount = 0;
      let consecutiveTrackErrors = 0;
      const toWriteTargetIds: string[] = [];
      const resolveArtistAliases = this.makeArtistAliasResolver(aiSettings);
      const lookupCachedTargetByIsrc = this.makeCachedIsrcLookup(targetAccount.platform);
      const prematchEnricher = this.shouldUseFreePrematch(targetAccount)
        ? prematchFreeMetadata
        : undefined;

      flushPendingWrites = async () => {
        if (toWriteTargetIds.length === 0) return;
        const batch = toWriteTargetIds.splice(0, toWriteTargetIds.length);
        try {
          await targetAdapter.addTracks(targetAccount, rule.targetPlaylistId, batch);
          flushedWriteCount += batch.length;
        } catch (err) {
          // Put unwritten tracks back at the front in case caller retries
          toWriteTargetIds.unshift(...batch);
          throw err;
        }
      };

      for (let i = 0; i < pendingTracks.length; i++) {
        if (abortController.signal.aborted) {
          try {
            await flushPendingWrites();
          } catch {
            // Ignore flush error on manual cancel
          }
          stopNotice = `已由用户手动停止（已保存本批写入的 ${flushedWriteCount} 首，剩余 ${pendingTracks.length - i} 首将在下次同步继续）`;
          break;
        }
        const track = pendingTracks[i]!;
        let outcome;
        try {
          outcome = await matchTrackAcrossPlatforms({
            sourceTrack: track,
            targetAdapter,
            targetAccount,
            policy,
            aiSettings,
            prefetchedIsrcMap,
            resolveArtistAliases,
            prematchEnricher,
            lookupCachedTargetByIsrc,
          });
          consecutiveTrackErrors = 0;
        } catch (err) {
          if (err instanceof RateLimitError) {
            // Gracefully flush already matched tracks before stopping this run!
            try {
              await flushPendingWrites();
            } catch {
              // If even write is rate-limited, keep notice accurate
            }
            stopNotice = `已先写入本批匹配成功的 ${flushedWriteCount} 首；${err.message}，剩余 ${pendingTracks.length - i} 首将在下次同步自动续传`;
            syncEventBus.emit({
              type: 'track_processed',
              ruleId: rule.id,
              runId,
              processed: i,
              total: pendingTracks.length,
              message: stopNotice,
              timestamp: Date.now(),
            });
            break;
          }

          // Transient network error (e.g. fetch failed / ECONNRESET / timeout) after adapter retries:
          // Do NOT abort the entire playlist! Skip this track (leave unmapped for automatic retry next run)
          // and keep going unless 5 consecutive tracks fail (indicating full network outage).
          trackErrorCount++;
          consecutiveTrackErrors++;
          const errMsg = err instanceof Error ? err.message : String(err);
          syncEventBus.emit({
            type: 'track_processed',
            ruleId: rule.id,
            runId,
            dryRun: false,
            processed: i + 1,
            total: pendingTracks.length,
            trackTitle: track.title,
            message: `「${track.title}」网络请求失败（已跳过，下次自动重试）: ${errMsg}`,
            timestamp: Date.now(),
          });

          if (consecutiveTrackErrors >= 5) {
            try {
              await flushPendingWrites();
            } catch {
              // Ignore secondary write error during outage
            }
            stopNotice = `连续 ${consecutiveTrackErrors} 首曲目网络请求失败（${errMsg}），已保存本批写入的 ${flushedWriteCount} 首，剩余 ${pendingTracks.length - i - 1} 首将在下次同步自动续传`;
            break;
          }

          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }

        const sourceKey = this.upsertTrackCache({
          ...track,
          versionType: outcome.sourceVersion,
        });

        let targetKey: string | null = null;
        if (outcome.selectedCandidate) {
          targetKey = this.upsertTrackCache(outcome.selectedCandidate.track);
        }

        const shouldAutoAppend =
          (outcome.status === 'SYNCED' || outcome.status === 'DEGRADED') &&
          outcome.selectedCandidate !== null;

        if (shouldAutoAppend && outcome.selectedCandidate) {
          const targetId = outcome.selectedCandidate.track.trackId;
          if (!existingTargetIds.has(targetId)) {
            toWriteTargetIds.push(targetId);
            existingTargetIds.add(targetId);
          }
        }

        const prevMapping = mappingBySource.get(sourceKey);
        const mappingId = prevMapping?.id ?? crypto.randomUUID();
        const ts = Date.now();

        this.ctx.db
          .insert(syncTrackMappings)
          .values({
            id: mappingId,
            ruleId: rule.id,
            sourceTrackKey: sourceKey,
            targetTrackKey: targetKey,
            status: outcome.status,
            matchScore: outcome.selectedCandidate?.score ?? 0,
            matchReason: outcome.reason,
            retryCount: outcome.status === 'NOT_FOUND' ? (prevMapping?.retryCount ?? 0) + 1 : 0,
            nextRetryAt:
              outcome.status === 'NOT_FOUND' ? ts + NOT_FOUND_RETRY_INTERVAL_MS : null,
            lastSyncedAt: ts,
          })
          .onConflictDoUpdate({
            target: [syncTrackMappings.ruleId, syncTrackMappings.sourceTrackKey],
            set: {
              targetTrackKey: targetKey,
              status: outcome.status,
              matchScore: outcome.selectedCandidate?.score ?? 0,
              matchReason: outcome.reason,
              retryCount: outcome.status === 'NOT_FOUND' ? (prevMapping?.retryCount ?? 0) + 1 : 0,
              nextRetryAt:
                outcome.status === 'NOT_FOUND' ? ts + NOT_FOUND_RETRY_INTERVAL_MS : null,
              lastSyncedAt: ts,
            },
          })
          .run();

        // Enqueue into review_queue for degraded / needs_review / not_found
        if (outcome.status !== 'SYNCED') {
          const reason: ReviewReason =
            outcome.status === 'DEGRADED'
              ? 'VERSION_DEGRADED'
              : outcome.status === 'NOT_FOUND'
                ? 'NOT_FOUND'
                : outcome.reason.includes('严格模式')
                  ? 'STRICT_MISMATCH'
                  : 'LOW_CONFIDENCE';

          this.ctx.db
            .insert(reviewQueue)
            .values({
              id: crypto.randomUUID(),
              mappingId,
              candidatesJson: JSON.stringify(outcome.candidates),
              reason,
              resolved: false,
              createdAt: ts,
            })
            .run();
        }

        if (outcome.status === 'SYNCED') addedCount++;
        else if (outcome.status === 'DEGRADED') {
          addedCount++;
          degradedCount++;
        } else if (outcome.status === 'NEEDS_REVIEW') reviewCount++;
        else if (outcome.status === 'NOT_FOUND') notFoundCount++;

        // Periodically flush writes to target playlist so large playlists commit incrementally
        if (toWriteTargetIds.length >= WRITE_FLUSH_BATCH_SIZE) {
          try {
            await flushPendingWrites();
          } catch (err) {
            if (err instanceof RateLimitError) {
              stopNotice = `已写入 ${flushedWriteCount} 首；写入阶段触发限流（${err.message}），下次同步将继续`;
              break;
            }
            const errMsg = err instanceof Error ? err.message : String(err);
            syncEventBus.emit({
              type: 'track_processed',
              ruleId: rule.id,
              runId,
              processed: i + 1,
              total: pendingTracks.length,
              message: `批量写入目标歌单遇到网络波动（${errMsg}），将在批次结束时重试写入`,
              timestamp: Date.now(),
            });
          }
        }

        syncEventBus.emit({
          type: 'track_processed',
          ruleId: rule.id,
          runId,
          dryRun: false,
          processed: i + 1,
          total: pendingTracks.length,
          trackTitle: track.title,
          status: outcome.status,
          message: `${track.title} → ${outcome.status}`,
          timestamp: Date.now(),
        });
      }

      // Step 5: Flush any remaining matched tracks
      if (!stopNotice) {
        await flushPendingWrites();
      }

      // Step 5.5: MIRROR mode removal (only removes tracks previously mapped by Tunesync, protected by circuit breaker)
      let mirrorNotice: string | null = null;
      if (!stopNotice && rule.syncMode === 'MIRROR') {
        const removalPlan = this.computeMirrorRemovals({
          sourceTracks,
          existingMappings,
          existingTargetIds,
          targetPlatform: targetAccount.platform,
        });

        if (removalPlan.orphanMappingIds.length > 0) {
          this.ctx.db
            .delete(syncTrackMappings)
            .where(inArray(syncTrackMappings.id, removalPlan.orphanMappingIds))
            .run();
        }

        if (removalPlan.circuitBreakerReason) {
          mirrorNotice = removalPlan.circuitBreakerReason;
          syncEventBus.emit({
            type: 'track_processed',
            ruleId: rule.id,
            runId,
            message: mirrorNotice,
            timestamp: Date.now(),
          });
        } else if (removalPlan.targetIdsToRemove.length > 0) {
          if (typeof targetAdapter.removeTracks !== 'function') {
            mirrorNotice = `目标平台（${targetAccount.platform}）官方接口不支持删除歌单单曲，已跳过 ${removalPlan.targetIdsToRemove.length} 首镜像移除`;
            syncEventBus.emit({
              type: 'track_processed',
              ruleId: rule.id,
              runId,
              message: mirrorNotice,
              timestamp: Date.now(),
            });
          } else {
            await targetAdapter.removeTracks(
              targetAccount,
              rule.targetPlaylistId,
              removalPlan.targetIdsToRemove,
            );
            removedCount = removalPlan.targetIdsToRemove.length;
            if (removalPlan.mappingIdsToRemove.length > 0) {
              this.ctx.db
                .delete(syncTrackMappings)
                .where(inArray(syncTrackMappings.id, removalPlan.mappingIdsToRemove))
                .run();
            }
            syncEventBus.emit({
              type: 'track_processed',
              ruleId: rule.id,
              runId,
              message: `镜像模式已从目标歌单移除 ${removedCount} 首源歌单已删除的曲目`,
              timestamp: Date.now(),
            });
          }
        } else if (removalPlan.mappingIdsToRemove.length > 0) {
          // Track was already manually removed from target playlist — just clean mapping
          this.ctx.db
            .delete(syncTrackMappings)
            .where(inArray(syncTrackMappings.id, removalPlan.mappingIdsToRemove))
            .run();
        }
      }

      // Step 6: Persist latest source snapshot ONLY when run wasn't cut short by rate limit or network skips
      if (!stopNotice && trackErrorCount === 0) {
        const snapTime = Date.now();
        this.ctx.db
          .insert(playlistSnapshots)
          .values({
            id: crypto.randomUUID(),
            ruleId: rule.id,
            side: 'SOURCE',
            fingerprint: sourceFingerprint,
            trackIdsJson: JSON.stringify(sourceTracks.map((t) => t.trackId)),
            capturedAt: snapTime,
          })
          .onConflictDoUpdate({
            target: [playlistSnapshots.ruleId, playlistSnapshots.side],
            set: {
              fingerprint: sourceFingerprint,
              trackIdsJson: JSON.stringify(sourceTracks.map((t) => t.trackId)),
              capturedAt: snapTime,
            },
          })
          .run();
      }

      const finalNotice =
        stopNotice ??
        mirrorNotice ??
        (trackErrorCount > 0
          ? `已完成本轮同步，其中 ${trackErrorCount} 首因网络波动跳过（将在下次同步自动重试）`
          : null);

      const finalStatus =
        finalNotice || reviewCount > 0 || notFoundCount > 0 || degradedCount > 0
          ? 'PARTIAL'
          : 'SUCCESS';
      const finishedAt = Date.now();

      this.ctx.db
        .update(syncRuns)
        .set({
          status: finalStatus,
          addedCount,
          removedCount,
          degradedCount,
          reviewCount,
          notFoundCount,
          skippedCount,
          errorMessage: finalNotice,
          finishedAt,
        })
        .where(eq(syncRuns.id, runId))
        .run();

      const summaryMessage =
        finalNotice ??
        `同步完成：新增 ${flushedWriteCount} 首${
          removedCount > 0 ? `，移除 ${removedCount} 首` : ''
        }，降级 ${degradedCount}，待审 ${reviewCount}，未找到 ${notFoundCount}`;

      syncEventBus.emit({
        type: 'sync_finished',
        ruleId: rule.id,
        runId,
        dryRun: false,
        processed: pendingTracks.length,
        total: pendingTracks.length,
        status: finalStatus,
        message: summaryMessage,
        timestamp: finishedAt,
      });

      this.notifyEvent(
        {
          event: 'sync_finished',
          title: `Tunesync 同步完成 · ${rule.name}`,
          body: summaryMessage,
        },
        addedCount > 0 || removedCount > 0 || reviewCount > 0 || Boolean(finalNotice),
      );

      return {
        id: runId,
        ruleId: rule.id,
        dryRun: false,
        status: finalStatus,
        addedCount,
        removedCount,
        degradedCount,
        reviewCount,
        notFoundCount,
        skippedCount,
        errorMessage: finalNotice,
        startedAt,
        finishedAt,
      };
    } catch (err) {
      try {
        await flushPendingWrites();
      } catch {
        // Ignore secondary flush failure in error handler
      }
      const finishedAt = Date.now();
      const message = err instanceof Error ? err.message : String(err);
      this.ctx.db
        .update(syncRuns)
        .set({
          status: 'FAILED',
          addedCount,
          removedCount,
          degradedCount,
          reviewCount,
          notFoundCount,
          skippedCount,
          errorMessage: message,
          finishedAt,
        })
        .where(eq(syncRuns.id, runId))
        .run();

      syncEventBus.emit({
        type: 'sync_error',
        ruleId: rule.id,
        runId,
        status: 'FAILED',
        message,
        timestamp: finishedAt,
      });

      this.notifyEvent(
        {
          event: 'sync_error',
          title: `Tunesync 同步失败 · ${rule.name}`,
          body: message,
        },
        true,
      );

      throw err;
    } finally {
      this.runningRules.delete(ruleId);
    }
  }

  /**
   * Batch-sync all enabled rules (or a subset of rule IDs), sharing source playlist fetches
   * across multi-platform fan-out rules (1 source -> N targets).
   */
  async runBatchRules(ruleIds?: string[]): Promise<{
    started: number;
    skipped: number;
    results: Array<{ ruleId: string; status: string; error?: string }>;
  }> {
    const allRules = this.ctx.db.select().from(syncRules).all();
    const targets = ruleIds
      ? allRules.filter((r) => ruleIds.includes(r.id))
      : allRules.filter((r) => r.enabled);

    const sourceTrackCache = new Map<string, CanonicalTrack[]>();
    const results: Array<{ ruleId: string; status: string; error?: string }> = [];
    let skipped = 0;

    for (const rule of targets) {
      if (this.runningRules.has(rule.id)) {
        skipped++;
        continue;
      }

      const sourceCacheKey = `${rule.sourceAccountId}:${rule.sourcePlaylistId}`;
      let prefetched = sourceTrackCache.get(sourceCacheKey);
      if (!prefetched) {
        try {
          const sourceAccount = this.loadAccountContext(rule.sourceAccountId);
          const sourceAdapter = this.adapters.get(sourceAccount.platform);
          prefetched = await sourceAdapter.getPlaylistTracks(sourceAccount, rule.sourcePlaylistId);
          sourceTrackCache.set(sourceCacheKey, prefetched);
        } catch {
          // Let runSyncRule report the source fetch error cleanly in sync_runs
        }
      }

      try {
        const run = await this.runSyncRule(rule.id, {
          force: true,
          prefetchedSourceTracks: prefetched,
        });
        results.push({ ruleId: rule.id, status: run.status });
      } catch (err) {
        results.push({
          ruleId: rule.id,
          status: 'FAILED',
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return {
      started: results.length,
      skipped,
      results,
    };
  }

  async resolveReview(
    reviewId: string,
    payload: {
      action: 'select_candidate' | 'manual_track' | 'ignore';
      candidateIndex?: number;
      customTrack?: CanonicalTrack;
    },
  ): Promise<{ status: MappingStatus; addedTrackId?: string }> {
    const item = this.ctx.db
      .select()
      .from(reviewQueue)
      .where(eq(reviewQueue.id, reviewId))
      .get();
    if (!item) throw new Error('审核项不存在');

    const mapping = this.ctx.db
      .select()
      .from(syncTrackMappings)
      .where(eq(syncTrackMappings.id, item.mappingId))
      .get();
    if (!mapping) throw new Error('关联曲目映射不存在');

    const rule = this.ctx.db
      .select()
      .from(syncRules)
      .where(eq(syncRules.id, mapping.ruleId))
      .get();
    if (!rule) throw new Error('关联同步规则不存在');

    if (payload.action === 'ignore') {
      this.ctx.db
        .update(syncTrackMappings)
        .set({ status: 'IGNORED', matchReason: '用户手动忽略', lastSyncedAt: Date.now() })
        .where(eq(syncTrackMappings.id, mapping.id))
        .run();
      this.ctx.db
        .update(reviewQueue)
        .set({ resolved: true })
        .where(eq(reviewQueue.id, reviewId))
        .run();
      return { status: 'IGNORED' };
    }

    let chosenTrack: CanonicalTrack | null = null;
    if (payload.action === 'select_candidate') {
      const candidates = JSON.parse(item.candidatesJson) as MatchCandidate[];
      const picked = candidates[payload.candidateIndex ?? 0];
      if (!picked) throw new Error('候选下标无效');
      chosenTrack = picked.track;
    } else if (payload.action === 'manual_track' && payload.customTrack) {
      chosenTrack = payload.customTrack;
    }

    if (!chosenTrack) throw new Error('未提供有效的目标曲目');

    const targetAccount = this.loadAccountContext(rule.targetAccountId);
    const targetAdapter = this.adapters.get(targetAccount.platform);
    await targetAdapter.addTracks(targetAccount, rule.targetPlaylistId, [chosenTrack.trackId]);

    const targetKey = this.upsertTrackCache({
      ...chosenTrack,
      classifierSource: 'MANUAL',
    });

    this.ctx.db
      .update(syncTrackMappings)
      .set({
        targetTrackKey: targetKey,
        status: 'SYNCED',
        matchScore: 1,
        matchReason: '人工审核确认并写入',
        lastSyncedAt: Date.now(),
      })
      .where(eq(syncTrackMappings.id, mapping.id))
      .run();

    this.ctx.db
      .update(reviewQueue)
      .set({ resolved: true })
      .where(eq(reviewQueue.id, reviewId))
      .run();

    return { status: 'SYNCED', addedTrackId: chosenTrack.trackId };
  }

  clearReviewQueue(options: {
    ruleId?: string;
    mode: 'reset_for_resync' | 'ignore_all';
  }): { clearedReviews: number; resetMappings: number } {
    const unresolved = this.ctx.db
      .select()
      .from(reviewQueue)
      .where(eq(reviewQueue.resolved, false))
      .all();

    const mappings = this.ctx.db.select().from(syncTrackMappings).all();
    const mappingMap = new Map(mappings.map((m) => [m.id, m]));

    const targetReviewIds: string[] = [];
    const targetMappingIds = new Set<string>();
    const affectedRuleIds = new Set<string>();

    for (const item of unresolved) {
      const mapping = mappingMap.get(item.mappingId);
      if (!mapping) {
        targetReviewIds.push(item.id);
        continue;
      }
      if (options.ruleId && mapping.ruleId !== options.ruleId) {
        continue;
      }
      targetReviewIds.push(item.id);
      targetMappingIds.add(mapping.id);
      affectedRuleIds.add(mapping.ruleId);
    }

    let resetMappings = 0;

    if (options.mode === 'ignore_all') {
      const now = Date.now();
      for (const reviewId of targetReviewIds) {
        this.ctx.db
          .update(reviewQueue)
          .set({ resolved: true })
          .where(eq(reviewQueue.id, reviewId))
          .run();
      }
      for (const mappingId of targetMappingIds) {
        const m = mappingMap.get(mappingId);
        if (m && m.status !== 'SYNCED') {
          this.ctx.db
            .update(syncTrackMappings)
            .set({ status: 'IGNORED', matchReason: '批量清空并忽略', lastSyncedAt: now })
            .where(eq(syncTrackMappings.id, mappingId))
            .run();
          resetMappings++;
        }
      }
      return { clearedReviews: targetReviewIds.length, resetMappings };
    }

    // Default: reset_for_resync — delete pending reviews & reset non-SYNCED mappings so next sync re-evaluates with current LLM
    for (const reviewId of targetReviewIds) {
      this.ctx.db.delete(reviewQueue).where(eq(reviewQueue.id, reviewId)).run();
    }
    for (const mappingId of targetMappingIds) {
      const m = mappingMap.get(mappingId);
      if (m && m.status !== 'SYNCED') {
        this.ctx.db.delete(syncTrackMappings).where(eq(syncTrackMappings.id, mappingId)).run();
        resetMappings++;
      }
    }
    // Clear SOURCE snapshots for affected rules so next sync won't short-circuit as NO_CHANGE
    for (const ruleId of affectedRuleIds) {
      this.ctx.db
        .delete(playlistSnapshots)
        .where(and(eq(playlistSnapshots.ruleId, ruleId), eq(playlistSnapshots.side, 'SOURCE')))
        .run();
    }

    return { clearedReviews: targetReviewIds.length, resetMappings };
  }
}
