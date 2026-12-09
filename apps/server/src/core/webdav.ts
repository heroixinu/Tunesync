export interface WebdavConfig {
  url: string;
  username?: string;
  password?: string;
  remoteDir?: string;
}

export const BACKUP_FILENAME_REGEX =
  /^tunesync-backup-(?:full|safe)-(\d{8}-\d{6})(?:\.enc)?\.json$/;

const REQUEST_TIMEOUT_MS = 20000;
const PROPFIND_XML_BODY =
  '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>';

function normalizeBaseUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) {
    throw new Error('WebDAV 地址必须以 http:// 或 https:// 开头');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('WebDAV 地址格式无效');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('WebDAV 地址仅支持 http:// 或 https://');
  }
  // Remove trailing slashes from base path for consistent joining
  parsed.pathname = parsed.pathname.replace(/\/+$/, '');
  parsed.search = '';
  parsed.hash = '';
  return parsed;
}

function parseRemoteDirSegments(remoteDir?: string): string[] {
  if (!remoteDir) return [];
  const segments = remoteDir
    .trim()
    .replace(/\\/g, '/')
    .split('/')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== '.');

  for (const seg of segments) {
    if (seg === '..') {
      throw new Error('WebDAV 远端目录不能包含非法路径段 ".."');
    }
  }
  return segments;
}

function getBaseUrlString(cfg: WebdavConfig): string {
  const base = normalizeBaseUrl(cfg.url);
  const cleanPath = base.pathname.replace(/\/+$/, '');
  return `${base.origin}${cleanPath}`;
}

export function getWebdavTargetDirUrl(cfg: WebdavConfig): string {
  const base = getBaseUrlString(cfg);
  const segments = parseRemoteDirSegments(cfg.remoteDir);
  if (segments.length === 0) {
    return `${base}/`;
  }
  return `${base}/${segments.map(encodeURIComponent).join('/')}/`;
}

export function getWebdavFileUrl(cfg: WebdavConfig, fileName: string): string {
  return `${getWebdavTargetDirUrl(cfg)}${encodeURIComponent(fileName)}`;
}

function buildWebdavHeaders(
  cfg: WebdavConfig,
  extra: Record<string, string> = {},
): Record<string, string> {
  const headers: Record<string, string> = { ...extra };
  const username = cfg.username ?? '';
  const password = cfg.password ?? '';
  if (username.length > 0 || password.length > 0) {
    const token = Buffer.from(`${username}:${password}`, 'utf8').toString('base64');
    headers.Authorization = `Basic ${token}`;
  }
  return headers;
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function extractBackupTimestamp(fileName: string): string {
  const match = BACKUP_FILENAME_REGEX.exec(fileName);
  return match?.[1] ?? '';
}

export function sortBackupFileNamesNewestFirst(fileNames: string[]): string[] {
  return [...fileNames].sort((a, b) => {
    const tsA = extractBackupTimestamp(a);
    const tsB = extractBackupTimestamp(b);
    if (tsA !== tsB) {
      return tsB.localeCompare(tsA);
    }
    return b.localeCompare(a);
  });
}

function formatHttpStatusError(action: string, status: number, detail?: string): string {
  if (status === 401) {
    return `${action}失败（HTTP 401）：用户名或应用密码错误`;
  }
  if (status === 403) {
    return `${action}失败（HTTP 403）：无权访问或写入目标目录`;
  }
  if (status === 404) {
    return `${action}失败（HTTP 404）：目标路径不存在，请检查 WebDAV 地址或远端目录`;
  }
  const suffix = detail ? `：${detail.slice(0, 160)}` : '';
  return `${action}失败（HTTP ${status}）${suffix}`;
}

export async function ensureWebdavDirectory(cfg: WebdavConfig): Promise<void> {
  const base = getBaseUrlString(cfg);
  const segments = parseRemoteDirSegments(cfg.remoteDir);
  if (segments.length === 0) {
    return;
  }

  let currentPath = base;
  for (const segment of segments) {
    currentPath = `${currentPath}/${encodeURIComponent(segment)}`;
    const dirUrl = `${currentPath}/`;
    const res = await fetch(dirUrl, {
      method: 'MKCOL',
      headers: buildWebdavHeaders(cfg),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    // 200/201/204: created; 301/302/405: already exists on standard WebDAV servers
    if (
      res.status === 200 ||
      res.status === 201 ||
      res.status === 204 ||
      res.status === 301 ||
      res.status === 302 ||
      res.status === 405
    ) {
      continue;
    }

    if (res.status === 409) {
      // Some WebDAV servers return 409 when collection already exists; verify via PROPFIND Depth 0
      const checkRes = await fetch(dirUrl, {
        method: 'PROPFIND',
        headers: buildWebdavHeaders(cfg, {
          Depth: '0',
          'Content-Type': 'application/xml; charset=utf-8',
        }),
        body: PROPFIND_XML_BODY,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (checkRes.status === 200 || checkRes.status === 207) {
        continue;
      }
      throw new Error(formatHttpStatusError('创建 WebDAV 目录', res.status));
    }

    const errText = await res.text().catch(() => '');
    throw new Error(formatHttpStatusError('创建 WebDAV 目录', res.status, errText));
  }
}

export async function testWebdavConnection(
  cfg: WebdavConfig,
): Promise<{ ok: boolean; message: string }> {
  try {
    normalizeBaseUrl(cfg.url);
    parseRemoteDirSegments(cfg.remoteDir);
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : String(err),
    };
  }

  try {
    if (parseRemoteDirSegments(cfg.remoteDir).length > 0) {
      await ensureWebdavDirectory(cfg);
    }

    const targetDirUrl = getWebdavTargetDirUrl(cfg);
    const propRes = await fetch(targetDirUrl, {
      method: 'PROPFIND',
      headers: buildWebdavHeaders(cfg, {
        Depth: '0',
        'Content-Type': 'application/xml; charset=utf-8',
      }),
      body: PROPFIND_XML_BODY,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (propRes.status === 200 || propRes.status === 207) {
      return { ok: true, message: 'WebDAV 连接成功，目标目录可正常访问' };
    }

    if (propRes.status === 401) {
      return { ok: false, message: 'WebDAV 认证失败（HTTP 401）：用户名或应用密码错误' };
    }

    if (propRes.status === 403) {
      return { ok: false, message: 'WebDAV 访问被拒绝（HTTP 403）：请检查目录读写权限' };
    }

    if (propRes.status === 405 || propRes.status === 501) {
      const optRes = await fetch(targetDirUrl, {
        method: 'OPTIONS',
        headers: buildWebdavHeaders(cfg),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (optRes.ok) {
        return { ok: true, message: 'WebDAV 连接成功' };
      }
      return { ok: false, message: formatHttpStatusError('WebDAV 连接测试', optRes.status) };
    }

    const errText = await propRes.text().catch(() => '');
    return {
      ok: false,
      message: formatHttpStatusError('WebDAV 连接测试', propRes.status, errText),
    };
  } catch (err) {
    return {
      ok: false,
      message: `WebDAV 连接失败：${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export async function uploadWebdavFile(
  cfg: WebdavConfig,
  fileName: string,
  content: string | Buffer,
): Promise<{ remoteUrl: string }> {
  await ensureWebdavDirectory(cfg);
  const remoteUrl = getWebdavFileUrl(cfg, fileName);
  const body = typeof content === 'string' ? content : new Uint8Array(content);

  const res = await fetch(remoteUrl, {
    method: 'PUT',
    headers: buildWebdavHeaders(cfg, {
      'Content-Type': 'application/json; charset=utf-8',
    }),
    body,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(formatHttpStatusError('WebDAV 上传备份', res.status, errText));
  }

  return { remoteUrl };
}

export async function listWebdavBackups(cfg: WebdavConfig): Promise<string[]> {
  const targetDirUrl = getWebdavTargetDirUrl(cfg);
  const res = await fetch(targetDirUrl, {
    method: 'PROPFIND',
    headers: buildWebdavHeaders(cfg, {
      Depth: '1',
      'Content-Type': 'application/xml; charset=utf-8',
    }),
    body: PROPFIND_XML_BODY,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (res.status !== 200 && res.status !== 207) {
    const errText = await res.text().catch(() => '');
    throw new Error(formatHttpStatusError('列出 WebDAV 备份', res.status, errText));
  }

  const xml = await res.text();
  const hrefRegex = /<(?:[a-zA-Z0-9_-]+:)?href\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?href>/gi;
  const found = new Set<string>();

  let match: RegExpExecArray | null;
  while ((match = hrefRegex.exec(xml)) !== null) {
    const rawHref = decodeXmlEntities((match[1] ?? '').trim());
    if (!rawHref) continue;

    // Strip query/hash and trailing slash
    const cleanPath = rawHref.split(/[?#]/)[0]?.replace(/\/+$/, '') ?? '';
    const lastSegment = cleanPath.slice(cleanPath.lastIndexOf('/') + 1);
    if (!lastSegment) continue;

    let decodedName: string;
    try {
      decodedName = decodeURIComponent(lastSegment);
    } catch {
      decodedName = lastSegment;
    }

    if (BACKUP_FILENAME_REGEX.test(decodedName)) {
      found.add(decodedName);
    }
  }

  return sortBackupFileNamesNewestFirst([...found]);
}

export async function pruneWebdavBackups(cfg: WebdavConfig, keepCount: number): Promise<number> {
  const keep = Math.max(1, Math.floor(keepCount));
  const files = await listWebdavBackups(cfg);
  const toDelete = files.slice(keep);

  let pruned = 0;
  for (const fileName of toDelete) {
    const fileUrl = getWebdavFileUrl(cfg, fileName);
    const res = await fetch(fileUrl, {
      method: 'DELETE',
      headers: buildWebdavHeaders(cfg),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (res.ok || res.status === 404) {
      pruned++;
    }
  }
  return pruned;
}
