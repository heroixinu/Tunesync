import { Cron } from 'croner';
import { eq } from 'drizzle-orm';
import { syncRules, type DbContext } from '../db/index.js';
import type { SyncService } from './sync-engine.js';

function minutesToCron(minutes: number): string {
  const clamped = Math.max(5, Math.min(1440, Math.round(minutes)));
  if (clamped < 60) {
    return `*/${clamped} * * * *`;
  }
  const hours = Math.max(1, Math.min(24, Math.round(clamped / 60)));
  if (hours >= 24) return '0 3 * * *';
  return `0 */${hours} * * *`;
}

export class SyncScheduler {
  private readonly jobs = new Map<string, Cron>();

  constructor(
    private readonly ctx: DbContext,
    private readonly syncService: SyncService,
  ) {}

  startAll(): void {
    const rules = this.ctx.db.select().from(syncRules).all();
    for (const rule of rules) {
      if (rule.enabled) {
        this.scheduleRule(rule.id, rule.pollIntervalMinutes);
      }
    }
  }

  scheduleRule(ruleId: string, pollIntervalMinutes: number): void {
    this.unscheduleRule(ruleId);
    const expr = minutesToCron(pollIntervalMinutes);
    const job = new Cron(expr, { protect: true }, async () => {
      try {
        await this.syncService.runSyncRule(ruleId);
      } catch (err) {
        console.error(`[scheduler] Rule ${ruleId} failed:`, err);
      }
    });
    this.jobs.set(ruleId, job);
  }

  reloadRule(ruleId: string): void {
    const rule = this.ctx.db.select().from(syncRules).where(eq(syncRules.id, ruleId)).get();
    if (!rule || !rule.enabled) {
      this.unscheduleRule(ruleId);
      return;
    }
    this.scheduleRule(rule.id, rule.pollIntervalMinutes);
  }

  unscheduleRule(ruleId: string): void {
    const existing = this.jobs.get(ruleId);
    if (existing) {
      existing.stop();
      this.jobs.delete(ruleId);
    }
  }

  stopAll(): void {
    for (const job of this.jobs.values()) {
      job.stop();
    }
    this.jobs.clear();
  }
}
