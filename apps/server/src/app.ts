import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import { createDb, type DbContext } from './db/index.js';
import { AdapterRegistry } from './adapters/index.js';
import { SyncService } from './core/sync-engine.js';
import { SyncScheduler } from './core/scheduler.js';
import { registerAccountRoutes } from './routes/accounts.js';
import { registerRuleRoutes } from './routes/rules.js';
import { registerReviewRoutes } from './routes/reviews.js';
import { registerSettingsRoutes } from './routes/settings.js';
import { registerEventRoutes } from './routes/events.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface ServerOptions {
  dataDir?: string;
  dbFileName?: string;
  adapters?: AdapterRegistry;
  enableScheduler?: boolean;
  spotifyRedirectUri?: string;
  logger?: boolean;
}

export interface ServerBundle {
  app: FastifyInstance;
  ctx: DbContext;
  syncService: SyncService;
  scheduler: SyncScheduler;
}

export async function buildServer(options: ServerOptions = {}): Promise<ServerBundle> {
  const dataDir =
    options.dataDir ??
    process.env.DATA_DIR ??
    path.resolve(__dirname, '../../../data');
  const ctx = createDb(dataDir, options.dbFileName ?? 'tunesync.db');
  const adapters = options.adapters ?? new AdapterRegistry();
  const syncService = new SyncService(ctx, adapters);
  const scheduler = new SyncScheduler(ctx, syncService);

  const port = Number(process.env.PORT ?? 3000);
  const defaultRedirectUri =
    options.spotifyRedirectUri ??
    process.env.SPOTIFY_REDIRECT_URI ??
    `http://127.0.0.1:${port}/api/auth/spotify/callback`;

  const app = Fastify({ logger: options.logger ?? false });

  await app.register(cors, { origin: true });

  app.get('/api/health', async () => ({
    status: 'ok',
    name: 'Tunesync',
    version: '0.1.0',
    timestamp: Date.now(),
  }));

  registerAccountRoutes(app, ctx, adapters, syncService, defaultRedirectUri);
  registerRuleRoutes(app, ctx, syncService, scheduler);
  registerReviewRoutes(app, ctx, syncService);
  registerSettingsRoutes(app, ctx, syncService, scheduler);
  registerEventRoutes(app);

  // Serve built local Web UI when present
  const webDistDir = path.resolve(__dirname, '../../web/dist');
  if (fs.existsSync(webDistDir)) {
    await app.register(fastifyStatic, {
      root: webDistDir,
      prefix: '/',
    });

    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) {
        return reply.code(404).send({ error: 'Not Found' });
      }
      return reply.sendFile('index.html');
    });
  }

  if (options.enableScheduler !== false) {
    scheduler.startAll();
  }

  app.addHook('onClose', async () => {
    scheduler.stopAll();
    ctx.sqlite.close();
  });

  return { app, ctx, syncService, scheduler };
}
