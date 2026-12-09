import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { AuthStatusDto } from '@tunesync/shared';
import { appSettings, decryptJson, encryptJson, type DbContext } from '../db/index.js';

export const SESSION_COOKIE_NAME = 'tunesync_session';
const SETTINGS_KEY = 'auth_security';
const DEFAULT_TTL_SEC = 7 * 24 * 60 * 60; // 7 days
const REMEMBER_TTL_SEC = 30 * 24 * 60 * 60; // 30 days
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 min
const RATE_LIMIT_MAX_ATTEMPTS = 8;

interface StoredAuthConfig {
  enabled: boolean;
  passwordHash?: string;
  sessionSecret: string;
  updatedAt: number;
}

interface SessionPayload {
  v: 1;
  iat: number;
  exp: number;
  jti: string;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPasswordHash(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
    const expected = Buffer.from(keyHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function timingSafeStringEquals(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export function parseCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function buildSessionCookie(token: string, maxAgeSec: number, isHttps: boolean): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSec))}`,
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

export function buildClearSessionCookie(isHttps: boolean): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

export class AuthRateLimitError extends Error {
  constructor(
    public readonly retryAfterSec: number,
    message: string,
  ) {
    super(message);
    this.name = 'AuthRateLimitError';
  }
}

export class AuthManager {
  private cachedConfig: StoredAuthConfig | null = null;
  private readonly failedAttemptsByIp = new Map<string, number[]>();
  private readonly envPassword: string | null;

  constructor(
    private readonly ctx: DbContext,
    envPasswordOverride?: string,
  ) {
    const rawEnv =
      envPasswordOverride !== undefined ? envPasswordOverride : process.env.TUNESYNC_PASSWORD;
    const trimmed = rawEnv?.trim() ?? '';
    this.envPassword = trimmed.length > 0 ? trimmed : null;
  }

  private loadConfig(): StoredAuthConfig {
    if (this.cachedConfig) return this.cachedConfig;
    const row = this.ctx.db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, SETTINGS_KEY))
      .get();

    if (row) {
      try {
        const parsed = decryptJson<StoredAuthConfig>(row.valueEncrypted, this.ctx.dataDir);
        if (parsed && typeof parsed.sessionSecret === 'string' && parsed.sessionSecret.length >= 32) {
          this.cachedConfig = parsed;
          return parsed;
        }
      } catch {
        // Fall through to initialize clean config
      }
    }

    const fresh: StoredAuthConfig = {
      enabled: false,
      sessionSecret: crypto.randomBytes(32).toString('hex'),
      updatedAt: Date.now(),
    };
    this.saveConfig(fresh);
    return fresh;
  }

  private saveConfig(cfg: StoredAuthConfig): void {
    this.cachedConfig = cfg;
    const encrypted = encryptJson(cfg, this.ctx.dataDir);
    const now = Date.now();
    this.ctx.db
      .insert(appSettings)
      .values({ key: SETTINGS_KEY, valueEncrypted: encrypted, updatedAt: now })
      .onConflictDoUpdate({
        target: appSettings.key,
        set: { valueEncrypted: encrypted, updatedAt: now },
      })
      .run();
  }

  isManagedByEnv(): boolean {
    return this.envPassword !== null;
  }

  isAuthEnabled(): boolean {
    if (this.envPassword !== null) return true;
    const cfg = this.loadConfig();
    return Boolean(cfg.enabled && cfg.passwordHash);
  }

  private issueToken(ttlSec: number): { token: string; maxAgeSec: number } {
    const cfg = this.loadConfig();
    const nowSec = Math.floor(Date.now() / 1000);
    const payload: SessionPayload = {
      v: 1,
      iat: nowSec,
      exp: nowSec + ttlSec,
      jti: crypto.randomBytes(12).toString('hex'),
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', cfg.sessionSecret)
      .update(encoded)
      .digest('base64url');
    return { token: `${encoded}.${sig}`, maxAgeSec: ttlSec };
  }

  verifySessionToken(token: string | null): boolean {
    if (!token) return false;
    const dotIdx = token.indexOf('.');
    if (dotIdx <= 0) return false;
    const encoded = token.slice(0, dotIdx);
    const sig = token.slice(dotIdx + 1);
    if (!encoded || !sig) return false;

    const cfg = this.loadConfig();
    const expectedSig = crypto
      .createHmac('sha256', cfg.sessionSecret)
      .update(encoded)
      .digest('base64url');

    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return false;
    }

    try {
      const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
      if (parsed.v !== 1 || typeof parsed.exp !== 'number') return false;
      return parsed.exp > Math.floor(Date.now() / 1000);
    } catch {
      return false;
    }
  }

  verifyRequestCookie(cookieHeader: string | undefined): boolean {
    if (!this.isAuthEnabled()) return true;
    const token = parseCookieValue(cookieHeader, SESSION_COOKIE_NAME);
    return this.verifySessionToken(token);
  }

  getStatus(cookieHeader: string | undefined): AuthStatusDto {
    const enabled = this.isAuthEnabled();
    const cfg = this.loadConfig();
    return {
      enabled,
      authenticated: enabled ? this.verifyRequestCookie(cookieHeader) : true,
      managedByEnv: this.isManagedByEnv(),
      hasPassword: this.isManagedByEnv() || Boolean(cfg.passwordHash),
    };
  }

  private checkRateLimit(clientIp: string): void {
    const now = Date.now();
    const attempts = (this.failedAttemptsByIp.get(clientIp) ?? []).filter(
      (ts) => now - ts < RATE_LIMIT_WINDOW_MS,
    );
    if (attempts.length === 0) {
      this.failedAttemptsByIp.delete(clientIp);
      return;
    }
    this.failedAttemptsByIp.set(clientIp, attempts);
    if (attempts.length >= RATE_LIMIT_MAX_ATTEMPTS) {
      const oldest = attempts[0]!;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000));
      const mins = Math.ceil(retryAfterSec / 60);
      throw new AuthRateLimitError(
        retryAfterSec,
        `密码错误次数过多，请等待约 ${mins} 分钟后再试`,
      );
    }
  }

  private recordFailure(clientIp: string): number {
    const now = Date.now();
    const attempts = (this.failedAttemptsByIp.get(clientIp) ?? []).filter(
      (ts) => now - ts < RATE_LIMIT_WINDOW_MS,
    );
    attempts.push(now);
    this.failedAttemptsByIp.set(clientIp, attempts);
    return Math.max(0, RATE_LIMIT_MAX_ATTEMPTS - attempts.length);
  }

  private verifyPasswordInternal(password: string): boolean {
    if (this.envPassword !== null) {
      return timingSafeStringEquals(password, this.envPassword);
    }
    const cfg = this.loadConfig();
    if (!cfg.passwordHash) return false;
    return verifyPasswordHash(password, cfg.passwordHash);
  }

  login(
    password: string,
    clientIp: string,
    rememberMe = true,
  ): { token: string; maxAgeSec: number } {
    if (!this.isAuthEnabled()) {
      return this.issueToken(rememberMe ? REMEMBER_TTL_SEC : DEFAULT_TTL_SEC);
    }

    this.checkRateLimit(clientIp);

    if (!this.verifyPasswordInternal(password)) {
      const remaining = this.recordFailure(clientIp);
      if (remaining === 0) {
        throw new AuthRateLimitError(
          Math.ceil(RATE_LIMIT_WINDOW_MS / 1000),
          '密码错误次数过多，已临时锁定 15 分钟',
        );
      }
      throw new Error(`访问密码错误（15 分钟内还可尝试 ${remaining} 次）`);
    }

    this.failedAttemptsByIp.delete(clientIp);
    return this.issueToken(rememberMe ? REMEMBER_TTL_SEC : DEFAULT_TTL_SEC);
  }

  configure(input: {
    action: 'enable' | 'change' | 'disable';
    currentPassword?: string;
    newPassword?: string;
  }): { token?: string; maxAgeSec?: number; message: string } {
    if (this.isManagedByEnv()) {
      throw new Error(
        '当前访问密码由环境变量 TUNESYNC_PASSWORD 强制管理，如需更改或关闭请修改环境变量后重启服务',
      );
    }

    const cfg = this.loadConfig();

    if (input.action === 'enable') {
      if (cfg.enabled && cfg.passwordHash) {
        throw new Error('访问密码已开启，如需更改请使用「修改密码」');
      }
      const nextPwd = input.newPassword?.trim() ?? '';
      if (nextPwd.length < 6) {
        throw new Error('访问密码至少需要 6 位字符');
      }
      this.saveConfig({
        enabled: true,
        passwordHash: hashPassword(nextPwd),
        sessionSecret: crypto.randomBytes(32).toString('hex'),
        updatedAt: Date.now(),
      });
      const session = this.issueToken(REMEMBER_TTL_SEC);
      return {
        ...session,
        message: '已开启访问密码保护，当前浏览器已自动保持登录状态',
      };
    }

    if (input.action === 'change') {
      if (!cfg.enabled || !cfg.passwordHash) {
        throw new Error('当前尚未开启访问密码，请直接设置新密码');
      }
      if (!input.currentPassword || !verifyPasswordHash(input.currentPassword, cfg.passwordHash)) {
        throw new Error('当前密码验证失败，请检查后重试');
      }
      const nextPwd = input.newPassword?.trim() ?? '';
      if (nextPwd.length < 6) {
        throw new Error('新密码至少需要 6 位字符');
      }
      this.saveConfig({
        enabled: true,
        passwordHash: hashPassword(nextPwd),
        sessionSecret: crypto.randomBytes(32).toString('hex'),
        updatedAt: Date.now(),
      });
      const session = this.issueToken(REMEMBER_TTL_SEC);
      return {
        ...session,
        message: '访问密码已更新，其他已登录设备已自动下线',
      };
    }

    // disable
    if (!cfg.enabled || !cfg.passwordHash) {
      return { message: '访问密码保护当前处于关闭状态' };
    }
    if (!input.currentPassword || !verifyPasswordHash(input.currentPassword, cfg.passwordHash)) {
      throw new Error('当前密码验证失败，无法关闭密码保护');
    }
    this.saveConfig({
      enabled: false,
      passwordHash: undefined,
      sessionSecret: crypto.randomBytes(32).toString('hex'),
      updatedAt: Date.now(),
    });
    return { message: '已关闭访问密码保护（恢复为局域网/本地免登访问）' };
  }

  logoutAllDevices(): void {
    const cfg = this.loadConfig();
    this.saveConfig({
      ...cfg,
      sessionSecret: crypto.randomBytes(32).toString('hex'),
      updatedAt: Date.now(),
    });
  }
}
