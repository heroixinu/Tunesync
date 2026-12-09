import type { FastifyInstance } from 'fastify';
import {
  LibraryTracksQuerySchema,
  LyricsQuerySchema,
  TrackPreviewQuerySchema,
} from '@tunesync/shared';
import type { DbContext } from '../db/index.js';
import {
  getLibraryFilters,
  queryLibraryTracks,
  resolveTrackPreview,
} from '../core/library.js';
import { fetchTrackLyrics } from '../core/lyrics.js';

function cleanQuery(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object') return {};
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (value === undefined || value === null) continue;
    if (typeof value === 'string' && value.trim() === '') continue;
    cleaned[key] = value;
  }
  return cleaned;
}

export function registerLibraryRoutes(app: FastifyInstance, ctx: DbContext): void {
  app.get('/api/library/tracks', async (req, reply) => {
    const parsed = LibraryTracksQuerySchema.safeParse(cleanQuery(req.query));
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message;
      return reply.code(400).send({
        error: firstIssue || '曲库查询参数无效',
        details: parsed.error.flatten(),
      });
    }
    return queryLibraryTracks(ctx, parsed.data);
  });

  app.get('/api/library/filters', async () => {
    return getLibraryFilters(ctx);
  });

  app.get('/api/library/lyrics', async (req, reply) => {
    const parsed = LyricsQuerySchema.safeParse(cleanQuery(req.query));
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message;
      return reply.code(400).send({
        error: firstIssue || '歌词查询参数无效',
        details: parsed.error.flatten(),
      });
    }
    return fetchTrackLyrics(ctx, parsed.data);
  });

  app.get('/api/library/preview', async (req, reply) => {
    const parsed = TrackPreviewQuerySchema.safeParse(cleanQuery(req.query));
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message;
      return reply.code(400).send({
        error: firstIssue || '试听音频查询参数无效',
        details: parsed.error.flatten(),
      });
    }
    return resolveTrackPreview(ctx, parsed.data);
  });
}
