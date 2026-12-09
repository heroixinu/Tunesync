import type { FastifyInstance } from 'fastify';
import { desc, eq } from 'drizzle-orm';
import {
  BatchResolveReviewsSchema,
  ResolveReviewSchema,
  type CanonicalTrack,
  type MatchCandidate,
  type Platform,
  type ReviewItemDto,
  type ReviewReason,
  type TrackVersionType,
} from '@tunesync/shared';
import {
  reviewQueue,
  syncRules,
  syncTrackMappings,
  trackCatalogCache,
  type DbContext,
} from '../db/index.js';
import type { SyncService } from '../core/sync-engine.js';

function rowToCanonical(row: typeof trackCatalogCache.$inferSelect | undefined): CanonicalTrack | null {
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
}

export function registerReviewRoutes(
  app: FastifyInstance,
  ctx: DbContext,
  syncService: SyncService,
): void {
  app.get('/api/reviews', async (req) => {
    const { resolved } = req.query as { resolved?: string };
    const showResolved = resolved === 'true';

    const items = ctx.db
      .select()
      .from(reviewQueue)
      .where(eq(reviewQueue.resolved, showResolved))
      .orderBy(desc(reviewQueue.createdAt))
      .limit(200)
      .all();

    const mappings = ctx.db.select().from(syncTrackMappings).all();
    const mappingMap = new Map(mappings.map((m) => [m.id, m]));
    const rules = ctx.db.select().from(syncRules).all();
    const ruleMap = new Map(rules.map((r) => [r.id, r]));
    const cacheRows = ctx.db.select().from(trackCatalogCache).all();
    const cacheMap = new Map(cacheRows.map((c) => [c.cacheKey, c]));

    const result: ReviewItemDto[] = [];
    for (const item of items) {
      const mapping = mappingMap.get(item.mappingId);
      if (!mapping) continue;
      const rule = ruleMap.get(mapping.ruleId);
      const sourceTrack = rowToCanonical(cacheMap.get(mapping.sourceTrackKey));
      if (!sourceTrack) continue;
      const targetTrack = mapping.targetTrackKey
        ? rowToCanonical(cacheMap.get(mapping.targetTrackKey))
        : null;

      result.push({
        id: item.id,
        mappingId: item.mappingId,
        ruleId: mapping.ruleId,
        ruleName: rule?.name ?? mapping.ruleId,
        direction: mapping.direction === 'REVERSE' ? 'REVERSE' : 'FORWARD',
        sourceTrack,
        selectedTargetTrack: targetTrack,
        candidates: JSON.parse(item.candidatesJson) as MatchCandidate[],
        reason: item.reason as ReviewReason,
        matchReason: mapping.matchReason,
        resolved: item.resolved,
        createdAt: item.createdAt,
      });
    }

    return result;
  });

  app.delete('/api/reviews', async (req) => {
    const { ruleId, mode } = req.query as {
      ruleId?: string;
      mode?: 'reset_for_resync' | 'ignore_all';
    };
    const clearMode = mode === 'ignore_all' ? 'ignore_all' : 'reset_for_resync';
    return syncService.clearReviewQueue({ ruleId: ruleId?.trim() || undefined, mode: clearMode });
  });

  app.post('/api/reviews/batch-resolve', async (req, reply) => {
    const parsed = BatchResolveReviewsSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    const { reviewIds, action } = parsed.data;
    const uniqueIds = [...new Set(reviewIds)];
    let succeeded = 0;
    const errors: Array<{ id: string; error: string }> = [];

    for (const id of uniqueIds) {
      try {
        if (action === 'ignore') {
          await syncService.resolveReview(id, { action: 'ignore' });
        } else {
          await syncService.resolveReview(id, { action: 'select_candidate', candidateIndex: 0 });
        }
        succeeded++;
      } catch (err) {
        errors.push({ id, error: err instanceof Error ? err.message : String(err) });
      }
    }

    return {
      succeeded,
      failed: errors.length,
      errors,
    };
  });

  app.post('/api/reviews/:id/resolve', async (req, reply) => {
    const { id } = req.params as { id: string };
    const parsed = ResolveReviewSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    try {
      const result = await syncService.resolveReview(id, parsed.data);
      return result;
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });
}
