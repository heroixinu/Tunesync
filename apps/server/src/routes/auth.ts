import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AuthConfigureSchema, AuthLoginSchema } from '@tunesync/shared';
import {
  AuthManager,
  AuthRateLimitError,
  buildClearSessionCookie,
  buildSessionCookie,
} from '../core/auth.js';

function isHttpsRequest(req: FastifyRequest): boolean {
  const fwd = String(req.headers['x-forwarded-proto'] ?? '')
    .split(',')[0]
    ?.trim()
    .toLowerCase();
  return req.protocol === 'https' || fwd === 'https';
}

function getClientIp(req: FastifyRequest): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0]!.trim();
  }
  return req.ip || '127.0.0.1';
}

export function registerAuthRoutes(app: FastifyInstance, authManager: AuthManager): void {
  app.get('/api/auth/status', async (req) => {
    return authManager.getStatus(req.headers.cookie);
  });

  app.post('/api/auth/login', async (req, reply) => {
    const parsed = AuthLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: '请输入访问密码' });
    }
    try {
      const { token, maxAgeSec } = authManager.login(
        parsed.data.password,
        getClientIp(req),
        parsed.data.rememberMe,
      );
      reply.header('Set-Cookie', buildSessionCookie(token, maxAgeSec, isHttpsRequest(req)));
      return { ok: true, status: authManager.getStatus(`tunesync_session=${encodeURIComponent(token)}`) };
    } catch (err) {
      if (err instanceof AuthRateLimitError) {
        reply.header('Retry-After', String(err.retryAfterSec));
        return reply.code(429).send({ error: err.message });
      }
      return reply.code(401).send({ error: err instanceof Error ? err.message : '登录失败' });
    }
  });

  app.post('/api/auth/logout', async (req, reply) => {
    reply.header('Set-Cookie', buildClearSessionCookie(isHttpsRequest(req)));
    return { ok: true };
  });

  app.post('/api/auth/logout-all', async (req, reply) => {
    authManager.logoutAllDevices();
    reply.header('Set-Cookie', buildClearSessionCookie(isHttpsRequest(req)));
    return { ok: true, message: '已使所有设备的登录会话失效' };
  });

  app.post('/api/auth/configure', async (req, reply) => {
    const parsed = AuthConfigureSchema.safeParse(req.body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message;
      return reply.code(400).send({ error: firstIssue || '参数校验失败' });
    }
    try {
      const result = authManager.configure(parsed.data);
      const isHttps = isHttpsRequest(req);
      if (result.token && result.maxAgeSec) {
        reply.header('Set-Cookie', buildSessionCookie(result.token, result.maxAgeSec, isHttps));
      } else if (parsed.data.action === 'disable') {
        reply.header('Set-Cookie', buildClearSessionCookie(isHttps));
      }
      return {
        ok: true,
        message: result.message,
        status: authManager.getStatus(
          result.token ? `tunesync_session=${encodeURIComponent(result.token)}` : undefined,
        ),
      };
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });
}
