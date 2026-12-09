import type { CanonicalTrack, PlaylistSummary } from '@tunesync/shared';
import {
  chunkArray,
  computeTrackListFingerprint,
  fetchWithRetry,
  MinIntervalLimiter,
  RateLimitError,
  type AccountContext,
  type AuthHealth,
  type DeezerCredentials,
  type MusicPlatformAdapter,
  type SearchQuery,
} from './base.js';

const DEFAULT_DEEZER_API_BASE = 'https://api.deezer.com';

function getDeezerApiBase(): string {
  return (process.env.DEEZER_API_BASE || DEFAULT_DEEZER_API_BASE).replace(/\/+$/, '');
}

function normalizeIsrcKey(isrc: string): string {
  return isrc.replace(/[\s-]/g, '').trim().toUpperCase();
}

export class DeezerApiError extends Error {
  constructor(
    message: string,
    public readonly code?: number,
    public readonly type?: string,
  ) {
    super(message);
    this.name = 'DeezerApiError';
  }
}

export interface DeezerRawTrack {
  id?: number | string;
  readable?: boolean;
  title?: string;
  title_short?: string;
  link?: string;
  duration?: number;
  isrc?: string;
  preview?: string;
  explicit_lyrics?: boolean;
  release_date?: string;
  artist?: {
    id?: number | string;
    name?: string;
  };
  contributors?: Array<{
    id?: number | string;
    name?: string;
  }>;
  album?: {
    id?: number | string;
    title?: string;
    cover?: string;
    cover_medium?: string;
    cover_big?: string;
    release_date?: string;
  };
}

interface DeezerErrorPayload {
  error?: {
    type?: string;
    message?: string;
    code?: number;
  };
}

interface DeezerPagedResponse<T> extends DeezerErrorPayload {
  data?: T[];
  total?: number;
  next?: string;
}

interface DeezerUserResponse extends DeezerErrorPayload {
  id?: number | string;
  name?: string;
  country?: string;
}

interface DeezerPlaylistItem {
  id?: number | string;
  title?: string;
  description?: string;
  nb_tracks?: number;
  public?: boolean;
  is_loved_track?: boolean;
  picture?: string;
  picture_medium?: string;
  creator?: {
    id?: number | string;
    name?: string;
  };
}

export function extractDeezerPlaylistId(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  if (/^\d+$/.test(trimmed)) return trimmed;

  const deezerMatch = trimmed.match(
    /deezer\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?playlist\/(\d+)/i,
  );
  if (deezerMatch?.[1]) return deezerMatch[1];

  const genericMatch = trimmed.match(/\/playlist\/(\d+)/i);
  if (genericMatch?.[1]) return genericMatch[1];

  return trimmed;
}

export function mapDeezerTrack(raw: DeezerRawTrack | null | undefined): CanonicalTrack | null {
  if (!raw || raw.id === undefined || raw.id === null) return null;
  const trackId = String(raw.id).trim();
  const title = (raw.title || raw.title_short || '').trim();
  if (!trackId || !title) return null;

  const artists: string[] = [];
  const seenArtists = new Set<string>();
  const addArtist = (name?: string) => {
    const trimmed = name?.trim();
    if (!trimmed) return;
    const lower = trimmed.toLowerCase();
    if (!seenArtists.has(lower)) {
      seenArtists.add(lower);
      artists.push(trimmed);
    }
  };

  addArtist(raw.artist?.name);
  if (Array.isArray(raw.contributors)) {
    for (const c of raw.contributors) {
      addArtist(c?.name);
    }
  }

  const album = raw.album?.title?.trim() || undefined;
  const releaseDate = raw.release_date || raw.album?.release_date || undefined;
  const durationMs =
    typeof raw.duration === 'number' && Number.isFinite(raw.duration) && raw.duration >= 0
      ? Math.round(raw.duration * 1000)
      : undefined;
  const isrc = raw.isrc?.trim() ? normalizeIsrcKey(raw.isrc) : undefined;
  const previewUrl = raw.preview?.trim() || undefined;
  const coverUrl =
    raw.album?.cover_medium?.trim() ||
    raw.album?.cover_big?.trim() ||
    raw.album?.cover?.trim() ||
    undefined;
  const externalUrl = raw.link?.trim() || `https://www.deezer.com/track/${trackId}`;
  const isExplicit = typeof raw.explicit_lyrics === 'boolean' ? raw.explicit_lyrics : undefined;

  const isUnavailable = raw.readable === false;

  return {
    platform: 'deezer',
    trackId,
    title,
    artists: artists.length > 0 ? artists : ['Unknown Artist'],
    ...(album ? { album } : {}),
    ...(releaseDate ? { releaseDate } : {}),
    ...(durationMs !== undefined ? { durationMs } : {}),
    ...(isrc ? { isrc } : {}),
    ...(previewUrl ? { previewUrl } : {}),
    ...(coverUrl ? { coverUrl } : {}),
    externalUrl,
    ...(isExplicit !== undefined ? { isExplicit } : {}),
    availability: isUnavailable ? 'UNAVAILABLE' : 'AVAILABLE',
    ...(isUnavailable
      ? {
          unavailableReason: 'REGION_RESTRICTED' as const,
          unavailableDetail: 'Deezer 当前地区不可播放 (readable=false)',
        }
      : {}),
  };
}

function appendAccessToken(urlStr: string, token?: string): string {
  if (!token?.trim()) return urlStr;
  const u = new URL(urlStr);
  if (!u.searchParams.has('access_token')) {
    u.searchParams.set('access_token', token.trim());
  }
  return u.toString();
}

export class DeezerAdapter implements MusicPlatformAdapter<DeezerCredentials> {
  readonly platform = 'deezer' as const;
  private readonly limiter = new MinIntervalLimiter(220, 80);

  private async throttle(): Promise<void> {
    if (!process.env.VITEST) {
      await this.limiter.wait();
    }
  }

  private async requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
    await this.throttle();
    const res = await fetchWithRetry(
      url,
      {
        ...init,
        headers: {
          Accept: 'application/json',
          ...(init.headers as Record<string, string> | undefined),
        },
      },
      { retries: 2, timeoutMs: 15_000 },
    );

    if (res.status === 429) {
      const retryAfter = Number(res.headers.get('retry-after') ?? 5);
      const sec = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 5;
      throw new RateLimitError('deezer', sec, `Deezer 触发限流 (HTTP 429)，需等待约 ${sec} 秒`);
    }

    if (res.status === 401 || res.status === 403) {
      throw new DeezerApiError(`Deezer 访问凭证无效 (HTTP ${res.status})`, 300, 'OAuthException');
    }

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Deezer API HTTP ${res.status}: ${text}`);
    }

    const parsed = (await res.json()) as T & DeezerErrorPayload;
    if (parsed && typeof parsed === 'object' && 'error' in parsed && parsed.error) {
      const code = parsed.error.code;
      const type = parsed.error.type;
      const msg = parsed.error.message || 'Deezer API 返回错误';
      if (code === 4) {
        throw new RateLimitError('deezer', 5, `Deezer 触发限流 (code 4): ${msg}`);
      }
      if (code === 200 || code === 300) {
        throw new DeezerApiError(`Deezer Access Token 无效或已过期 (code ${code}): ${msg}`, code, type);
      }
      throw new DeezerApiError(`Deezer API 错误 (code ${code ?? 'unknown'}): ${msg}`, code, type);
    }

    return parsed;
  }

  private requireAccessToken(account: AccountContext<DeezerCredentials>): string {
    if (account.credentials.mode === 'public_only' || !account.credentials.accessToken?.trim()) {
      throw new Error(
        'Deezer 公开歌单模式为只读，无法执行写入操作；请切换为 Token 模式并填写有效的 Access Token',
      );
    }
    return account.credentials.accessToken.trim();
  }

  async checkAuthHealth(account: AccountContext<DeezerCredentials>): Promise<AuthHealth> {
    if (account.credentials.mode === 'public_only') {
      return {
        status: 'ACTIVE',
        message: '公开歌单模式（仅读取 + 免费 ISRC 查询）',
      };
    }

    const token = account.credentials.accessToken?.trim();
    if (!token) {
      return {
        status: 'EXPIRED',
        message: '缺少 Deezer Access Token，请填写 Token 或切换为公开歌单模式',
      };
    }

    try {
      const url = `${getDeezerApiBase()}/user/me?access_token=${encodeURIComponent(token)}`;
      const data = await this.requestJson<DeezerUserResponse>(url);
      const userId = data.id !== undefined ? String(data.id) : undefined;
      const name = data.name?.trim() || userId || 'Deezer User';
      const country = data.country?.trim().toUpperCase() || undefined;

      if (userId && userId !== account.credentials.userId) {
        const updated: DeezerCredentials = { ...account.credentials, userId };
        account.credentials = updated;
        await account.onCredentialsUpdated?.(updated);
      }

      return {
        status: 'ACTIVE',
        message: country ? `已连接 Deezer 账号: ${name} (${country})` : `已连接 Deezer 账号: ${name}`,
        ...(country ? { storefront: country } : {}),
      };
    } catch (err) {
      if (err instanceof RateLimitError) {
        return { status: 'RATE_LIMITED', message: err.message };
      }
      if (err instanceof DeezerApiError && (err.code === 200 || err.code === 300)) {
        return { status: 'EXPIRED', message: err.message };
      }
      return {
        status: 'EXPIRED',
        message: `Deezer 校验失败: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  async listUserPlaylists(account: AccountContext<DeezerCredentials>): Promise<PlaylistSummary[]> {
    if (account.credentials.mode === 'public_only' || !account.credentials.accessToken?.trim()) {
      return [];
    }

    const token = account.credentials.accessToken.trim();
    const playlists: PlaylistSummary[] = [];
    let nextUrl: string | null =
      `${getDeezerApiBase()}/user/me/playlists?access_token=${encodeURIComponent(token)}&limit=100`;
    let pages = 0;

    while (nextUrl && pages < 50) {
      pages++;
      const data: DeezerPagedResponse<DeezerPlaylistItem> =
        await this.requestJson<DeezerPagedResponse<DeezerPlaylistItem>>(nextUrl);
      for (const pl of data.data ?? []) {
        if (pl.id === undefined || pl.id === null) continue;
        playlists.push({
          id: String(pl.id),
          name: pl.title?.trim() || String(pl.id),
          ...(pl.description?.trim() ? { description: pl.description.trim() } : {}),
          ...(typeof pl.nb_tracks === 'number' ? { trackCount: pl.nb_tracks } : {}),
          ...(pl.picture_medium || pl.picture
            ? { coverUrl: pl.picture_medium || pl.picture }
            : {}),
          isPublic: Boolean(pl.public),
          ...(pl.creator?.name?.trim() ? { ownerName: pl.creator.name.trim() } : {}),
          editable: !pl.is_loved_track,
        });
      }
      nextUrl = data.next ? appendAccessToken(data.next, token) : null;
    }

    return playlists;
  }

  async getPlaylistTracks(
    account: AccountContext<DeezerCredentials>,
    playlistId: string,
  ): Promise<CanonicalTrack[]> {
    const id = extractDeezerPlaylistId(playlistId);
    const token =
      account.credentials.mode === 'token' ? account.credentials.accessToken?.trim() : undefined;
    const tracks: CanonicalTrack[] = [];
    let nextUrl: string | null = appendAccessToken(
      `${getDeezerApiBase()}/playlist/${encodeURIComponent(id)}/tracks?limit=100`,
      token,
    );
    let pages = 0;

    while (nextUrl && pages < 50) {
      pages++;
      const data: DeezerPagedResponse<DeezerRawTrack> =
        await this.requestJson<DeezerPagedResponse<DeezerRawTrack>>(nextUrl);
      for (const item of data.data ?? []) {
        const mapped = mapDeezerTrack(item);
        if (mapped) {
          tracks.push(mapped);
        }
      }
      nextUrl = data.next ? appendAccessToken(data.next, token) : null;
    }

    return tracks;
  }

  async getPlaylistFingerprint(
    account: AccountContext<DeezerCredentials>,
    playlistId: string,
  ): Promise<string | null> {
    const tracks = await this.getPlaylistTracks(account, playlistId);
    return computeTrackListFingerprint(tracks.map((t) => t.trackId));
  }

  async searchByIsrc(
    _account: AccountContext<DeezerCredentials>,
    isrcs: string[],
  ): Promise<Map<string, CanonicalTrack[]>> {
    const result = new Map<string, CanonicalTrack[]>();
    const unique = [...new Set(isrcs.map(normalizeIsrcKey).filter(Boolean))];
    if (unique.length === 0) return result;

    const base = getDeezerApiBase();
    for (const isrc of unique) {
      try {
        const raw = await this.requestJson<DeezerRawTrack>(
          `${base}/track/isrc:${encodeURIComponent(isrc)}`,
        );
        const mapped = mapDeezerTrack(raw);
        if (mapped) {
          if (!mapped.isrc) {
            mapped.isrc = isrc;
          }
          result.set(isrc, [mapped]);
        }
      } catch (err) {
        if (err instanceof RateLimitError) {
          throw err;
        }
        // Code 800 ("no data") or 404 simply means this ISRC is not in Deezer catalog
        if (err instanceof DeezerApiError && err.code === 800) {
          continue;
        }
      }
    }

    return result;
  }

  async searchTracks(
    _account: AccountContext<DeezerCredentials>,
    query: SearchQuery,
  ): Promise<CanonicalTrack[]> {
    const limit = Math.min(Math.max(query.limit ?? 10, 1), 50);
    const base = getDeezerApiBase();

    const runSearch = async (q: string): Promise<CanonicalTrack[]> => {
      const trimmed = q.trim();
      if (!trimmed) return [];
      const data = await this.requestJson<DeezerPagedResponse<DeezerRawTrack>>(
        `${base}/search?q=${encodeURIComponent(trimmed)}&limit=${limit}`,
      );
      const tracks: CanonicalTrack[] = [];
      for (const raw of data.data ?? []) {
        const mapped = mapDeezerTrack(raw);
        if (mapped) tracks.push(mapped);
      }
      return tracks;
    };

    const primaryArtist = query.artists[0]?.trim();
    const title = query.title?.trim();

    if (title && primaryArtist) {
      const escapedArtist = primaryArtist.replace(/"/g, '');
      const escapedTitle = title.replace(/"/g, '');
      const structured = await runSearch(`artist:"${escapedArtist}" track:"${escapedTitle}"`);
      if (structured.length > 0) {
        return structured;
      }
    }

    const plainQuery =
      query.rawQuery?.trim() || [title, ...query.artists].filter(Boolean).join(' ').trim();
    return runSearch(plainQuery);
  }

  async addTracks(
    account: AccountContext<DeezerCredentials>,
    playlistId: string,
    trackIds: string[],
  ): Promise<void> {
    if (trackIds.length === 0) return;
    const token = this.requireAccessToken(account);
    const id = extractDeezerPlaylistId(playlistId);
    const base = getDeezerApiBase();

    for (const batch of chunkArray(trackIds, 50)) {
      const url = `${base}/playlist/${encodeURIComponent(id)}/tracks?access_token=${encodeURIComponent(token)}&songs=${encodeURIComponent(batch.join(','))}`;
      await this.requestJson<boolean | Record<string, unknown>>(url, { method: 'POST' });
    }
  }

  async removeTracks(
    account: AccountContext<DeezerCredentials>,
    playlistId: string,
    trackIds: string[],
  ): Promise<void> {
    if (trackIds.length === 0) return;
    const token = this.requireAccessToken(account);
    const id = extractDeezerPlaylistId(playlistId);
    const base = getDeezerApiBase();

    for (const batch of chunkArray(trackIds, 50)) {
      const url = `${base}/playlist/${encodeURIComponent(id)}/tracks?access_token=${encodeURIComponent(token)}&songs=${encodeURIComponent(batch.join(','))}`;
      await this.requestJson<boolean | Record<string, unknown>>(url, { method: 'DELETE' });
    }
  }

  async createPlaylist(
    account: AccountContext<DeezerCredentials>,
    params: { name: string; description?: string; isPublic?: boolean; initialTrackIds?: string[] },
  ): Promise<PlaylistSummary> {
    const token = this.requireAccessToken(account);
    const base = getDeezerApiBase();
    const url = `${base}/user/me/playlists?access_token=${encodeURIComponent(token)}&title=${encodeURIComponent(params.name)}`;
    const data = await this.requestJson<{ id?: number | string }>(url, { method: 'POST' });
    const id = data?.id !== undefined && data.id !== null ? String(data.id) : '';
    if (!id) {
      throw new Error('Deezer 创建歌单失败：响应缺少歌单 ID');
    }

    if (params.initialTrackIds && params.initialTrackIds.length > 0) {
      await this.addTracks(account, id, params.initialTrackIds);
    }

    return {
      id,
      name: params.name,
      description: params.description,
      trackCount: params.initialTrackIds?.length ?? 0,
      isPublic: Boolean(params.isPublic),
      editable: true,
    };
  }
}
