import type { CanonicalTrack, PlaylistSummary } from '@tunesync/shared';
import {
  computeTrackListFingerprint,
  fetchWithRetry,
  MinIntervalLimiter,
  type AccountContext,
  type AuthHealth,
  type MusicPlatformAdapter,
  type QQMusicCredentials,
  type SearchQuery,
} from './base.js';

const QQ_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

export function extractQQPlaylistId(input: string): string {
  const trimmed = input.trim();
  if (/^\d+$/.test(trimmed)) return trimmed;
  const match =
    trimmed.match(/playlist\/(\d+)/i) ??
    trimmed.match(/[?&](?:id|disstid|tid)=(\d+)/i) ??
    trimmed.match(/(\d{6,})/);
  return match?.[1] ?? trimmed;
}

function parseCookieField(cookie: string | undefined, key: string): string | undefined {
  if (!cookie) return undefined;
  const regex = new RegExp(`(?:^|;\\s*)${key}=([^;]+)`);
  const match = cookie.match(regex);
  return match?.[1]?.trim();
}

function computeGtk(cookie?: string): number {
  const token =
    parseCookieField(cookie, 'qqmusic_key') ??
    parseCookieField(cookie, 'qm_keyst') ??
    parseCookieField(cookie, 'p_skey') ??
    '';
  let hash = 5381;
  for (let i = 0; i < token.length; i++) {
    hash += (hash << 5) + token.charCodeAt(i);
  }
  return hash & 0x7fffffff;
}

function resolveUin(creds: QQMusicCredentials): string {
  if (creds.uin && /^\d+$/.test(creds.uin.trim())) return creds.uin.trim();
  const fromCookie =
    parseCookieField(creds.cookie, 'uin') ??
    parseCookieField(creds.cookie, 'wxuin') ??
    parseCookieField(creds.cookie, 'p_uin') ??
    '';
  return fromCookie.replace(/^[o0]+/i, '') || '0';
}

interface QQRawSinger {
  name?: string;
}

interface QQRawSong {
  mid?: string;
  songmid?: string;
  id?: number | string;
  songid?: number | string;
  name?: string;
  songname?: string;
  title?: string;
  subtitle?: string;
  singer?: QQRawSinger[];
  album?: { name?: string; mid?: string };
  albumname?: string;
  albummid?: string;
  interval?: number;
  isrc?: string;
  time_public?: string;
}

function mapQQSong(raw: QQRawSong): CanonicalTrack | null {
  const trackId = String(raw.mid ?? raw.songmid ?? raw.id ?? raw.songid ?? '').trim();
  const title = (raw.title ?? raw.name ?? raw.songname ?? '').trim();
  if (!trackId || !title) return null;

  const artists = (raw.singer ?? [])
    .map((s) => s.name?.trim())
    .filter((v): v is string => Boolean(v));
  const albumMid = raw.album?.mid ?? raw.albummid;

  return {
    platform: 'qqmusic',
    trackId,
    title,
    subtitle: raw.subtitle?.trim() || undefined,
    artists: artists.length > 0 ? artists : ['Unknown Artist'],
    album: raw.album?.name?.trim() || raw.albumname?.trim() || undefined,
    releaseDate: raw.time_public?.trim() || undefined,
    durationMs: typeof raw.interval === 'number' && raw.interval > 0 ? raw.interval * 1000 : undefined,
    isrc: raw.isrc?.trim() || undefined,
    coverUrl: albumMid
      ? `https://y.gtimg.cn/music/photo_new/T002R300x300M000${albumMid}.jpg`
      : undefined,
    externalUrl: `https://y.qq.com/n/ryqq/songDetail/${trackId}`,
  };
}

export class QQMusicAdapter implements MusicPlatformAdapter<QQMusicCredentials> {
  readonly platform = 'qqmusic' as const;
  private readonly limiter = new MinIntervalLimiter(1200, 600);

  private buildHeaders(creds: QQMusicCredentials): Record<string, string> {
    const headers: Record<string, string> = {
      'User-Agent': QQ_USER_AGENT,
      Referer: 'https://y.qq.com/',
      Origin: 'https://y.qq.com',
      Accept: 'application/json, text/plain, */*',
    };
    if (creds.mode === 'cookie' && creds.cookie) {
      headers.Cookie = creds.cookie;
    }
    return headers;
  }

  private async postMusicu<T>(
    creds: QQMusicCredentials,
    payload: Record<string, unknown>,
  ): Promise<T> {
    await this.limiter.wait();
    const res = await fetchWithRetry('https://u.y.qq.com/cgi-bin/musicu.fcg', {
      method: 'POST',
      headers: {
        ...this.buildHeaders(creds),
        'Content-Type': 'application/json;charset=utf-8',
      },
      body: JSON.stringify({
        comm: {
          ct: 24,
          cv: 0,
          uin: resolveUin(creds),
          g_tk: computeGtk(creds.cookie),
          format: 'json',
        },
        ...payload,
      }),
    });

    if (!res.ok) {
      throw new Error(`QQ Music API HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  }

  async checkAuthHealth(account: AccountContext<QQMusicCredentials>): Promise<AuthHealth> {
    const creds = account.credentials;
    if (creds.mode === 'public_only') {
      return {
        status: 'ACTIVE',
        message: '公开歌单模式已就绪（无需 Cookie，仅支持读取公开歌单）',
      };
    }

    if (!creds.cookie?.trim()) {
      return { status: 'EXPIRED', message: '未提供 QQ 音乐 Cookie' };
    }

    const uin = resolveUin(creds);
    if (uin === '0') {
      return {
        status: 'EXPIRED',
        message: '未能从 Cookie 中解析出 uin / wxuin，请确认复制了完整 Cookie',
      };
    }

    try {
      const playlists = await this.listUserPlaylists(account);
      return {
        status: 'ACTIVE',
        message: `Cookie 有效（uin: ${uin}，可读取 ${playlists.length} 个自建歌单）`,
      };
    } catch (err) {
      return {
        status: 'EXPIRED',
        message: `QQ 音乐凭证校验失败：${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  async listUserPlaylists(account: AccountContext<QQMusicCredentials>): Promise<PlaylistSummary[]> {
    const creds = account.credentials;
    if (creds.mode === 'public_only') {
      return [];
    }

    const uin = resolveUin(creds);
    const gtk = computeGtk(creds.cookie);
    await this.limiter.wait();

    const url = new URL('https://c.y.qq.com/rsc/fcgi-bin/fcg_user_created_diss');
    url.searchParams.set('hostuin', uin);
    url.searchParams.set('sin', '0');
    url.searchParams.set('size', '100');
    url.searchParams.set('r', String(Date.now()));
    url.searchParams.set('g_tk', String(gtk));
    url.searchParams.set('format', 'json');
    url.searchParams.set('inCharset', 'utf8');
    url.searchParams.set('outCharset', 'utf-8');

    const res = await fetchWithRetry(url, { headers: this.buildHeaders(creds) });
    if (!res.ok) {
      throw new Error(`获取 QQ 音乐歌单列表失败 HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      code?: number;
      data?: {
        disslist?: Array<{
          tid?: number | string;
          diss_name?: string;
          song_cnt?: number;
          diss_cover?: string;
        }>;
      };
    };

    if (json.code && json.code !== 0) {
      throw new Error(`QQ 音乐返回错误码 ${json.code}，Cookie 可能已过期`);
    }

    const list = json.data?.disslist ?? [];
    return list
      .filter((item) => item.tid && String(item.tid) !== '0')
      .map((item) => ({
        id: String(item.tid),
        name: item.diss_name ?? `歌单 ${item.tid}`,
        trackCount: item.song_cnt ?? 0,
        coverUrl: item.diss_cover || undefined,
        editable: true,
      }));
  }

  async getPlaylistFingerprint(
    account: AccountContext<QQMusicCredentials>,
    playlistId: string,
  ): Promise<string | null> {
    const tracks = await this.getPlaylistTracks(account, playlistId);
    return computeTrackListFingerprint(tracks.map((t) => t.trackId));
  }

  async getPlaylistTracks(
    account: AccountContext<QQMusicCredentials>,
    playlistId: string,
  ): Promise<CanonicalTrack[]> {
    const dissid = extractQQPlaylistId(playlistId);
    const creds = account.credentials;

    // 1. Try modern musicu endpoint first
    try {
      const musicuRes = await this.postMusicu<{
        req_0?: {
          code?: number;
          data?: {
            songlist?: QQRawSong[];
          };
        };
      }>(creds, {
        req_0: {
          module: 'music.srfDissInfo.aiDissInfo',
          method: 'uniform_get_Dissinfo',
          param: {
            disstid: Number(dissid),
            enc_host_uin: '',
            tag: 1,
            userinfo: 1,
            song_begin: 0,
            song_num: 1000,
          },
        },
      });

      const songlist = musicuRes.req_0?.data?.songlist;
      if (Array.isArray(songlist) && songlist.length > 0) {
        return songlist.map(mapQQSong).filter((t): t is CanonicalTrack => t !== null);
      }
    } catch {
      // Fall through to legacy web endpoint
    }

    // 2. Fallback to classic web playlist endpoint
    await this.limiter.wait();
    const url = new URL('https://c.y.qq.com/qzone/fcg-bin/fcg_ucc_getcdinfo_byids_cp.fcg');
    url.searchParams.set('type', '1');
    url.searchParams.set('json', '1');
    url.searchParams.set('utf8', '1');
    url.searchParams.set('onlysong', '0');
    url.searchParams.set('disstid', dissid);
    url.searchParams.set('format', 'json');
    url.searchParams.set('inCharset', 'utf8');
    url.searchParams.set('outCharset', 'utf-8');

    const res = await fetchWithRetry(url, { headers: this.buildHeaders(creds) });
    if (!res.ok) {
      throw new Error(`拉取 QQ 音乐歌单 ${dissid} 失败 HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      code?: number;
      cdlist?: Array<{ songlist?: QQRawSong[] }>;
    };
    if (json.code && json.code !== 0) {
      throw new Error(`QQ 音乐歌单接口返回错误码 ${json.code}`);
    }

    const songs = json.cdlist?.[0]?.songlist ?? [];
    return songs.map(mapQQSong).filter((t): t is CanonicalTrack => t !== null);
  }

  async searchByIsrc(
    _account: AccountContext<QQMusicCredentials>,
    _isrcs: string[],
  ): Promise<Map<string, CanonicalTrack[]>> {
    // QQ Music public search does not reliably expose an ISRC filter
    return new Map();
  }

  async searchTracks(
    account: AccountContext<QQMusicCredentials>,
    query: SearchQuery,
  ): Promise<CanonicalTrack[]> {
    const keyword =
      query.rawQuery?.trim() || `${query.title} ${query.artists.slice(0, 2).join(' ')}`.trim();
    const limit = Math.min(query.limit ?? 10, 20);

    const res = await this.postMusicu<{
      req_0?: {
        data?: {
          body?: {
            song?: {
              list?: QQRawSong[];
            };
          };
        };
      };
    }>(account.credentials, {
      req_0: {
        module: 'music.search.SearchCgiService',
        method: 'DoSearchForQQMusicDesktop',
        param: {
          num_per_page: limit,
          page_num: 1,
          query: keyword,
          search_type: 0,
        },
      },
    });

    const list = res.req_0?.data?.body?.song?.list ?? [];
    return list.map(mapQQSong).filter((t): t is CanonicalTrack => t !== null);
  }

  async addTracks(
    account: AccountContext<QQMusicCredentials>,
    playlistId: string,
    trackIds: string[],
  ): Promise<void> {
    const creds = account.credentials;
    if (creds.mode !== 'cookie' || !creds.cookie) {
      throw new Error('向 QQ 音乐写入歌单需要登录 Cookie，当前账号为仅公开只读模式');
    }
    if (trackIds.length === 0) return;

    const dissid = Number(extractQQPlaylistId(playlistId));
    const res = await this.postMusicu<{
      req_0?: { code?: number; msg?: string };
    }>(creds, {
      req_0: {
        module: 'music.musicasset.PlaylistDetailWrite',
        method: 'AddSonglist',
        param: {
          dirId: dissid,
          v_songInfo: trackIds.map((mid) => ({ songType: 0, songMid: mid })),
        },
      },
    });

    const code = res.req_0?.code ?? 0;
    if (code !== 0) {
      throw new Error(`QQ 音乐写入歌单失败 (code=${code}): ${res.req_0?.msg ?? '未知错误'}`);
    }
  }

  async removeTracks(
    account: AccountContext<QQMusicCredentials>,
    playlistId: string,
    trackIds: string[],
  ): Promise<void> {
    const creds = account.credentials;
    if (creds.mode !== 'cookie' || !creds.cookie) {
      throw new Error('从 QQ 音乐移除曲目需要登录 Cookie，当前账号为仅公开只读模式');
    }
    if (trackIds.length === 0) return;

    const dissid = Number(extractQQPlaylistId(playlistId));
    const res = await this.postMusicu<{
      req_0?: { code?: number; msg?: string };
    }>(creds, {
      req_0: {
        module: 'music.musicasset.PlaylistDetailWrite',
        method: 'DelSonglist',
        param: {
          dirId: dissid,
          v_songInfo: trackIds.map((mid) => ({ songType: 0, songMid: mid })),
        },
      },
    });

    const code = res.req_0?.code ?? 0;
    if (code !== 0) {
      throw new Error(`QQ 音乐移除歌单曲目失败 (code=${code}): ${res.req_0?.msg ?? '未知错误'}`);
    }
  }

  async createPlaylist(
    account: AccountContext<QQMusicCredentials>,
    params: { name: string; description?: string },
  ): Promise<PlaylistSummary> {
    const creds = account.credentials;
    if (creds.mode !== 'cookie' || !creds.cookie) {
      throw new Error('创建 QQ 音乐歌单需要登录 Cookie，当前账号为仅公开只读模式');
    }

    const res = await this.postMusicu<{
      req_0?: { code?: number; msg?: string; data?: { dirId?: number; tid?: number } };
    }>(creds, {
      req_0: {
        module: 'music.musicasset.PlaylistBaseWrite',
        method: 'CreateDir',
        param: {
          dirName: params.name.trim(),
        },
      },
    });

    const code = res.req_0?.code ?? 0;
    const id = String(res.req_0?.data?.tid ?? res.req_0?.data?.dirId ?? '');
    if (code !== 0 || !id) {
      throw new Error(`QQ 音乐创建歌单失败 (code=${code}): ${res.req_0?.msg ?? '未知错误'}`);
    }

    return {
      id,
      name: params.name.trim(),
      description: params.description,
      trackCount: 0,
      editable: true,
    };
  }
}
