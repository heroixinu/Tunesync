import type { FastifyInstance } from 'fastify';
import { InsightsRangeSchema } from '@tunesync/shared';
import type { DbContext } from '../db/index.js';
import { computeInsightsOverview } from '../core/insights.js';

export function registerInsightsRoutes(app: FastifyInstance, ctx: DbContext): void {
  app.get('/api/insights/overview', async (req, reply) => {
    const query = req.query as { range?: string };
    const rawRange = query.range === '' ? undefined : query.range;
    const parsed = InsightsRangeSchema.safeParse(rawRange);
    if (!parsed.success) {
      return reply.code(400).send({
        error: '无效的时间范围参数，仅支持 7d / 30d / all',
        details: parsed.error.flatten(),
      });
    }

    return computeInsightsOverview(ctx, parsed.data);
  });
}
