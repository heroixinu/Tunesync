import type { FastifyInstance } from 'fastify';
import {
  AiSettingsSchema,
  ImportBackupSchema,
  NotificationSettingsSchema,
} from '@tunesync/shared';
import type { DbContext } from '../db/index.js';
import type { SyncService } from '../core/sync-engine.js';
import type { SyncScheduler } from '../core/scheduler.js';
import { exportBackupData, importBackupData } from '../core/backup.js';
import { listOllamaModels, testAiSettings } from '../core/classifier/llm.js';
import { dispatchNotification } from '../core/notifier.js';

export function registerSettingsRoutes(
  app: FastifyInstance,
  ctx: DbContext,
  syncService: SyncService,
  scheduler: SyncScheduler,
): void {
  app.get('/api/settings/ai', async () => {
    const current = syncService.getAiSettings();
    return {
      mode: current.mode,
      baseUrl: current.baseUrl,
      model: current.model,
      hasApiKey: Boolean(current.apiKey && current.apiKey.length > 0),
    };
  });

  app.put('/api/settings/ai', async (req, reply) => {
    const parsed = AiSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    const saved = syncService.saveAiSettings(parsed.data);
    return {
      mode: saved.mode,
      baseUrl: saved.baseUrl,
      model: saved.model,
      hasApiKey: Boolean(saved.apiKey && saved.apiKey.length > 0),
    };
  });

  app.post('/api/settings/ai/test', async (req, reply) => {
    const parsed = AiSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    const stored = syncService.getAiSettings();
    const effective = {
      ...parsed.data,
      apiKey: parsed.data.apiKey?.trim() || stored.apiKey,
    };
    return testAiSettings(effective);
  });

  app.get('/api/settings/ollama/models', async (req, reply) => {
    const { baseUrl } = req.query as { baseUrl?: string };
    try {
      const models = await listOllamaModels(baseUrl || 'http://127.0.0.1:11434/v1');
      return { models };
    } catch (err) {
      return reply.code(400).send({
        models: [],
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.get('/api/settings/notifications', async () => {
    const current = syncService.getNotificationSettings();
    return {
      ...current,
      telegramBotToken: undefined,
      hasTelegramBotToken: Boolean(current.telegramBotToken?.trim()),
    };
  });

  app.put('/api/settings/notifications', async (req, reply) => {
    const parsed = NotificationSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    const saved = syncService.saveNotificationSettings(parsed.data);
    return {
      ...saved,
      telegramBotToken: undefined,
      hasTelegramBotToken: Boolean(saved.telegramBotToken?.trim()),
    };
  });

  app.post('/api/settings/notifications/test', async (req, reply) => {
    const parsed = NotificationSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    const stored = syncService.getNotificationSettings();
    const effective = {
      ...parsed.data,
      telegramBotToken: parsed.data.telegramBotToken?.trim() || stored.telegramBotToken,
    };
    return dispatchNotification(
      effective,
      {
        event: 'test',
        title: 'Tunesync 通知测试',
        body: '恭喜！您的 Tunesync 消息通知通道已配置成功，同步完成或凭证过期时将第一时间提醒您。',
      },
      { force: true },
    );
  });

  app.get('/api/backup/export', async (req, reply) => {
    const query = req.query as {
      includeCredentials?: string;
      includeHistory?: string;
      download?: string;
    };
    const includeCredentials = query.includeCredentials === 'true' || query.includeCredentials === '1';
    const includeHistory = query.includeHistory === 'true' || query.includeHistory === '1';
    const backup = exportBackupData(ctx, syncService, {
      includeCredentials,
      includeHistory,
    });

    if (query.download === 'true' || query.download === '1') {
      const stamp = new Date(backup.exportedAt)
        .toISOString()
        .replace(/[-:]/g, '')
        .replace(/\.\d+Z$/, '')
        .replace('T', '-');
      const suffix = includeCredentials ? 'full' : 'safe';
      reply.header(
        'Content-Disposition',
        `attachment; filename="tunesync-backup-${suffix}-${stamp}.json"`,
      );
      reply.header('Content-Type', 'application/json; charset=utf-8');
      return reply.send(JSON.stringify(backup, null, 2));
    }

    return backup;
  });

  app.post(
    '/api/backup/import',
    { bodyLimit: 50 * 1024 * 1024 },
    async (req, reply) => {
      const parsed = ImportBackupSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: '备份文件格式无效或版本不兼容，请确认选择了有效的 Tunesync JSON 备份文件',
          details: parsed.error.flatten(),
        });
      }
      try {
        const result = importBackupData(ctx, syncService, scheduler, parsed.data);
        return result;
      } catch (err) {
        return reply.code(400).send({
          error: err instanceof Error ? err.message : String(err),
        });
      }
    },
  );
}
