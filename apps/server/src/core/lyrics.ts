import { eq } from 'drizzle-orm';
import type {
  LyricLineDto,
  LyricsQuery,
  LyricsSource,
  TrackLyricsDto,
} from '@tunesync/shared';
import { lyricsCache, type DbContext } from '../db/index.js';

const DEFAULT_LRCLIB_API_BASE = 'https://lrclib.net';
const DEFAULT_NETEASE_LYRIC_BASE = 'https://music.163.com';
const DEFAULT_QQ_LYRIC_BASE = 'https://c.y.qq.com';

const LYRICS_USER_AGENT = 'Tunesync/1.0 (+https://github.com/listill/Tunesync)';
const REQUEST_TIMEOUT_MS = 6_000;
const POSITIVE_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const NEGATIVE_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const TRANSLATION_ALIGN_TOLERANCE_MS = 1_200;

const METADATA_TAG_RE = /^\[(ar|ti|al|by|offset|re|ve|length|id):[^\]]*\]$/i;
const TIMESTAMP_TAG_RE = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const KANA_OR_HANGUL_RE = /[\u3040-\u30ff\uac00-\ud7af]/;

function getLrclibBase(): string {
  return (process.env.LRCLIB_API_BASE || DEFAULT_LRCLIB_API_BASE).replace(/\/+$/, '');
}

function getNeteaseBase(): string {
  return (process.env.NETEASE_LYRIC_BASE || DEFAULT_NETEASE_LYRIC_BASE).replace(/\/+$/, '');
}

function getQqBase(): string {
  return (process.env.QQ_LYRIC_BASE || DEFAULT_QQ_LYRIC_BASE).replace(/\/+$/, '');
}

function normalizeForKey(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeForCompare(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&apos;/gi, "'")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#10;/g, '\n')
    .replace(/&#13;/g, '\r');
}

function buildLyricsCacheKey(query: LyricsQuery): string {
  const trackId = query.trackId?.trim() || '';
  if (query.platform === 'netease' && /^\d+$/.test(trackId)) {
    return `netease:${trackId}`;
  }
  if (query.platform === 'qqmusic' && trackId.length > 0) {
    return `qqmusic:${trackId}`;
  }
  const titleNorm = normalizeForKey(query.title);
  const artistNorm = normalizeForKey(query.artist || '');
  const durationBucket =
    query.durationMs && query.durationMs > 0 ? Math.round(query.durationMs / 5_000) : 0;
  return `meta:${titleNorm}::${artistNorm}::${durationBucket}`;
}

function parseTimestampMs(minStr: string, secStr: string, fracStr?: string): number {
  const minutes = Number.parseInt(minStr, 10);
  const seconds = Number.parseInt(secStr, 10);
  let millis = 0;
  if (fracStr) {
    if (fracStr.length === 1) {
      millis = Number.parseInt(fracStr, 10) * 100;
    } else if (fracStr.length === 2) {
      millis = Number.parseInt(fracStr, 10) * 10;
    } else {
      millis = Number.parseInt(fracStr.slice(0, 3), 10);
    }
  }
  return minutes * 60_000 + seconds * 1_000 + millis;
}

function extractTimedLines(lrcText: string): Array<{ timeMs: number; text: string }> {
  const result: Array<{ timeMs: number; text: string }> = [];
  const rawLines = lrcText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (METADATA_TAG_RE.test(trimmed)) continue;

    TIMESTAMP_TAG_RE.lastIndex = 0;
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    while ((match = TIMESTAMP_TAG_RE.exec(trimmed)) !== null) {
      if (match[1] !== undefined && match[2] !== undefined) {
        timestamps.push(parseTimestampMs(match[1], match[2], match[3]));
      }
    }

    if (timestamps.length === 0) continue;

    const text = trimmed.replace(TIMESTAMP_TAG_RE, '').trim();
    if (!text) continue;

    for (const timeMs of timestamps) {
      result.push({ timeMs, text });
    }
  }

  result.sort((a, b) => a.timeMs - b.timeMs);
  return result;
}

export function parseLrcLyrics(syncedLrc: string, translatedLrc?: string): LyricLineDto[] {
  if (!syncedLrc || !syncedLrc.trim()) {
    return [];
  }

  const primaryLines = extractTimedLines(syncedLrc);
  if (primaryLines.length === 0) {
    return [];
  }

  const translationLines = translatedLrc
    ? extractTimedLines(translatedLrc).filter((item) => item.text !== '//')
    : [];

  if (translationLines.length === 0) {
    return primaryLines.map((line) => ({
      timeMs: line.timeMs,
      text: line.text,
    }));
  }

  return primaryLines.map((line) => {
    let bestTranslation: string | undefined;
    let bestDiff = TRANSLATION_ALIGN_TOLERANCE_MS + 1;

    for (const tLine of translationLines) {
      const diff = Math.abs(tLine.timeMs - line.timeMs);
      if (diff <= TRANSLATION_ALIGN_TOLERANCE_MS && diff < bestDiff) {
        bestDiff = diff;
        bestTranslation = tLine.text;
      }
    }

    return bestTranslation
      ? { timeMs: line.timeMs, text: line.text, translation: bestTranslation }
      : { timeMs: line.timeMs, text: line.text };
  });
}

async function fetchTextWithTimeout(
  url: string,
  extraHeaders?: Record<string, string>,
): Promise<{ ok: boolean; status: number; text: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json, text/plain, */*',
        'User-Agent': LYRICS_USER_AGENT,
        ...extraHeaders,
      },
      signal: controller.signal,
    });
    const text = await res.text();
    return { ok: res.ok, status: res.status, text };
  } catch {
    return { ok: false, status: 0, text: '' };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJsonWithTimeout<T>(
  url: string,
  extraHeaders?: Record<string, string>,
): Promise<T | null> {
  const res = await fetchTextWithTimeout(url, extraHeaders);
  if (!res.ok || !res.text.trim()) return null;
  try {
    return JSON.parse(res.text) as T;
  } catch {
    return null;
  }
}

interface RawLyricsCandidate {
  source: LyricsSource;
  instrumental: boolean;
  syncedLyrics: string | null;
  plainLyrics: string | null;
  translatedLyrics: string | null;
}

function extractPlainFromSynced(lines: LyricLineDto[]): string | null {
  if (lines.length === 0) return null;
  return lines.map((l) => l.text).join('\n');
}

function buildTrackLyricsDto(
  row: {
    source: LyricsSource;
    instrumental: boolean;
    syncedLyrics: string | null;
    plainLyrics: string | null;
    translatedLyrics: string | null;
  },
  cached: boolean,
): TrackLyricsDto {
  const lines = row.syncedLyrics
    ? parseLrcLyrics(row.syncedLyrics, row.translatedLyrics ?? undefined)
    : [];
  const synced = lines.length > 0;
  const plainLyrics = row.plainLyrics?.trim()
    ? row.plainLyrics.trim()
    : extractPlainFromSynced(lines) ?? undefined;
  const translatedLyrics = row.translatedLyrics?.trim() || undefined;
  const found =
    row.source !== 'NONE' && (row.instrumental || synced || Boolean(plainLyrics));

  let message: string | undefined;
  if (row.instrumental) {
    message = '纯音乐，暂无歌词';
  } else if (!found) {
    message = '暂未找到该曲目的歌词';
  }

  return {
    found,
    cached,
    source: found ? row.source : 'NONE',
    instrumental: row.instrumental || undefined,
    synced,
    lines,
    plainLyrics,
    translatedLyrics,
    message,
  };
}

interface NeteaseLyricResponse {
  nolyric?: boolean;
  uncollected?: boolean;
  lrc?: { lyric?: string };
  tlyric?: { lyric?: string };
}

async function fetchNeteaseById(trackId: string): Promise<RawLyricsCandidate | null> {
  const url = `${getNeteaseBase()}/api/song/lyric?id=${encodeURIComponent(trackId)}&lv=1&tv=1`;
  const data = await fetchJsonWithTimeout<NeteaseLyricResponse>(url, {
    Referer: 'https://music.163.com/',
  });
  if (!data) return null;

  if (data.nolyric) {
    return {
      source: 'NETEASE',
      instrumental: true,
      syncedLyrics: null,
      plainLyrics: null,
      translatedLyrics: null,
    };
  }

  const rawLrc = data.lrc?.lyric?.trim() || '';
  const rawTlyric = data.tlyric?.lyric?.trim() || '';
  if (!rawLrc) return null;

  const parsedLines = parseLrcLyrics(rawLrc, rawTlyric || undefined);
  if (parsedLines.length > 0) {
    return {
      source: 'NETEASE',
      instrumental: false,
      syncedLyrics: rawLrc,
      plainLyrics: extractPlainFromSynced(parsedLines),
      translatedLyrics: rawTlyric || null,
    };
  }

  // Plain text without timestamps
  const cleanedPlain = rawLrc.replace(/\r\n/g, '\n').trim();
  if (!cleanedPlain) return null;
  if (/^纯音乐[，,\s]*请欣赏/.test(cleanedPlain)) {
    return {
      source: 'NETEASE',
      instrumental: true,
      syncedLyrics: null,
      plainLyrics: null,
      translatedLyrics: null,
    };
  }

  return {
    source: 'NETEASE',
    instrumental: false,
    syncedLyrics: null,
    plainLyrics: cleanedPlain,
    translatedLyrics: rawTlyric || null,
  };
}

interface NeteaseSearchSong {
  id: number;
  name?: string;
  duration?: number;
  artists?: Array<{ name?: string }>;
}

interface NeteaseSearchResponse {
  result?: {
    songs?: NeteaseSearchSong[];
  };
}

function scoreMatch(
  queryTitle: string,
  queryArtist: string,
  queryDurationMs: number | undefined,
  candTitle: string,
  candArtists: string[],
  candDurationMs?: number,
): number {
  const qTitle = normalizeForCompare(queryTitle);
  const cTitle = normalizeForCompare(candTitle);
  if (!cTitle) return -1;

  let score = 0;
  if (cTitle === qTitle) {
    score += 50;
  } else if (cTitle.includes(qTitle) || qTitle.includes(cTitle)) {
    score += 30;
  } else {
    const qTokens = new Set(qTitle.split(' ').filter(Boolean));
    const cTokens = new Set(cTitle.split(' ').filter(Boolean));
    let overlap = 0;
    for (const tok of qTokens) {
      if (cTokens.has(tok)) overlap += 1;
    }
    if (qTokens.size > 0) {
      score += Math.round((overlap / qTokens.size) * 25);
    }
  }

  const qArtist = normalizeForCompare(queryArtist);
  if (qArtist) {
    const joinedArtists = normalizeForCompare(candArtists.join(' '));
    if (joinedArtists === qArtist) {
      score += 35;
    } else if (
      joinedArtists.includes(qArtist) ||
      qArtist.includes(joinedArtists) ||
      candArtists.some((a) => {
        const na = normalizeForCompare(a);
        return na.length > 0 && (qArtist.includes(na) || na.includes(qArtist));
      })
    ) {
      score += 25;
    }
  } else {
    score += 10;
  }

  if (queryDurationMs && queryDurationMs > 0 && candDurationMs && candDurationMs > 0) {
    const diffMs = Math.abs(queryDurationMs - candDurationMs);
    if (diffMs <= 3_000) score += 20;
    else if (diffMs <= 8_000) score += 12;
    else if (diffMs <= 15_000) score += 5;
    else if (diffMs > 30_000) score -= 15;
  }

  return score;
}

async function fetchNeteaseBySearch(query: LyricsQuery): Promise<RawLyricsCandidate | null> {
  const keyword = [query.title, query.artist].filter(Boolean).join(' ').trim();
  if (!keyword) return null;

  const searchUrl = `${getNeteaseBase()}/api/search/get/web?s=${encodeURIComponent(keyword)}&type=1&limit=5`;
  const data = await fetchJsonWithTimeout<NeteaseSearchResponse>(searchUrl, {
    Referer: 'https://music.163.com/',
  });
  const songs = data?.result?.songs;
  if (!Array.isArray(songs) || songs.length === 0) return null;

  let bestSong: NeteaseSearchSong | null = null;
  let bestScore = 15;

  for (const song of songs) {
    if (!song?.id) continue;
    const artists = (song.artists ?? []).map((a) => a.name || '').filter(Boolean);
    const s = scoreMatch(
      query.title,
      query.artist || '',
      query.durationMs,
      song.name || '',
      artists,
      song.duration,
    );
    if (s > bestScore) {
      bestScore = s;
      bestSong = song;
    }
  }

  if (!bestSong) return null;
  return fetchNeteaseById(String(bestSong.id));
}

interface LrclibRecord {
  id?: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

function lrclibToCandidate(rec: LrclibRecord): RawLyricsCandidate | null {
  if (rec.instrumental) {
    return {
      source: 'LRCLIB',
      instrumental: true,
      syncedLyrics: null,
      plainLyrics: null,
      translatedLyrics: null,
    };
  }
  const synced = rec.syncedLyrics?.trim() || null;
  const plain = rec.plainLyrics?.trim() || null;
  if (!synced && !plain) return null;

  return {
    source: 'LRCLIB',
    instrumental: false,
    syncedLyrics: synced,
    plainLyrics: plain,
    translatedLyrics: null,
  };
}

async function fetchLrclib(query: LyricsQuery): Promise<RawLyricsCandidate | null> {
  const base = getLrclibBase();

  // 1) Exact match via /api/get
  const getParams = new URLSearchParams();
  getParams.set('track_name', query.title);
  if (query.artist?.trim()) getParams.set('artist_name', query.artist.trim());
  if (query.album?.trim()) getParams.set('album_name', query.album.trim());
  if (query.durationMs && query.durationMs > 0) {
    getParams.set('duration', String(Math.round(query.durationMs / 1_000)));
  }

  const exact = await fetchJsonWithTimeout<LrclibRecord>(`${base}/api/get?${getParams.toString()}`);
  if (exact) {
    const candidate = lrclibToCandidate(exact);
    if (candidate) return candidate;
  }

  // 2) Fallback to /api/search
  const searchParams = new URLSearchParams();
  searchParams.set('track_name', query.title);
  if (query.artist?.trim()) {
    searchParams.set('artist_name', query.artist.trim());
  }

  const results = await fetchJsonWithTimeout<LrclibRecord[]>(
    `${base}/api/search?${searchParams.toString()}`,
  );
  if (!Array.isArray(results) || results.length === 0) return null;

  let bestRec: LrclibRecord | null = null;
  let bestScore = -1;

  for (const rec of results) {
    if (!rec.instrumental && !rec.syncedLyrics?.trim() && !rec.plainLyrics?.trim()) continue;
    let score = scoreMatch(
      query.title,
      query.artist || '',
      query.durationMs,
      rec.trackName || '',
      rec.artistName ? [rec.artistName] : [],
      typeof rec.duration === 'number' ? Math.round(rec.duration * 1_000) : undefined,
    );
    if (rec.syncedLyrics?.trim()) score += 10;
    if (score > bestScore) {
      bestScore = score;
      bestRec = rec;
    }
  }

  if (!bestRec || bestScore < 15) return null;
  return lrclibToCandidate(bestRec);
}

interface QqLyricResponse {
  retcode?: number;
  lyric?: string;
  trans?: string;
}

async function fetchQqMusicDirect(trackId: string): Promise<RawLyricsCandidate | null> {
  const url = `${getQqBase()}/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=${encodeURIComponent(trackId)}&format=json&nobase64=1`;
  const res = await fetchTextWithTimeout(url, {
    Referer: 'https://y.qq.com/',
  });
  if (!res.ok || !res.text.trim()) return null;

  let body = res.text.trim();
  const jsonpMatch = body.match(/^[a-zA-Z0-9_$.]+\(([\s\S]*)\);?$/);
  if (jsonpMatch?.[1]) {
    body = jsonpMatch[1];
  }

  let data: QqLyricResponse;
  try {
    data = JSON.parse(body) as QqLyricResponse;
  } catch {
    return null;
  }

  const rawLyric = data.lyric ? decodeHtmlEntities(data.lyric).trim() : '';
  const rawTrans = data.trans ? decodeHtmlEntities(data.trans).trim() : '';
  if (!rawLyric) return null;

  const lines = parseLrcLyrics(rawLyric, rawTrans || undefined);
  if (lines.length > 0) {
    return {
      source: 'QQMUSIC',
      instrumental: false,
      syncedLyrics: rawLyric,
      plainLyrics: extractPlainFromSynced(lines),
      translatedLyrics: rawTrans || null,
    };
  }

  if (/此歌曲为没有填词的纯音乐/.test(rawLyric)) {
    return {
      source: 'QQMUSIC',
      instrumental: true,
      syncedLyrics: null,
      plainLyrics: null,
      translatedLyrics: null,
    };
  }

  return {
    source: 'QQMUSIC',
    instrumental: false,
    syncedLyrics: null,
    plainLyrics: rawLyric,
    translatedLyrics: rawTrans || null,
  };
}

function shouldEnrichCjkTranslation(candidate: RawLyricsCandidate): boolean {
  if (candidate.instrumental || candidate.translatedLyrics) return false;
  const sample = candidate.syncedLyrics || candidate.plainLyrics || '';
  return KANA_OR_HANGUL_RE.test(sample);
}

export async function fetchTrackLyrics(
  ctx: DbContext,
  query: LyricsQuery,
): Promise<TrackLyricsDto> {
  const cacheKey = buildLyricsCacheKey(query);
  const now = Date.now();

  if (!query.refresh) {
    const cachedRow = ctx.db
      .select()
      .from(lyricsCache)
      .where(eq(lyricsCache.cacheKey, cacheKey))
      .get();

    if (cachedRow) {
      const ttl =
        cachedRow.source === 'NONE' ? NEGATIVE_CACHE_TTL_MS : POSITIVE_CACHE_TTL_MS;
      if (now - cachedRow.updatedAt < ttl) {
        return buildTrackLyricsDto(
          {
            source: cachedRow.source as LyricsSource,
            instrumental: Boolean(cachedRow.instrumental),
            syncedLyrics: cachedRow.syncedLyrics ?? null,
            plainLyrics: cachedRow.plainLyrics ?? null,
            translatedLyrics: cachedRow.translatedLyrics ?? null,
          },
          true,
        );
      }
    }
  }

  let resolved: RawLyricsCandidate | null = null;
  const trimmedTrackId = query.trackId?.trim() || '';

  // 1) NetEase direct when NetEase numeric ID is provided
  if (query.platform === 'netease' && /^\d+$/.test(trimmedTrackId)) {
    resolved = await fetchNeteaseById(trimmedTrackId);
  }

  // 2) LRCLIB exact / search
  if (!resolved) {
    resolved = await fetchLrclib(query);
  }

  // 3) NetEase search fallback (if LRCLIB missed or lacks Chinese translation for JP/KR tracks)
  if (!resolved) {
    resolved = await fetchNeteaseBySearch(query);
  } else if (resolved.source === 'LRCLIB' && shouldEnrichCjkTranslation(resolved)) {
    const neteaseHit = await fetchNeteaseBySearch(query);
    if (neteaseHit?.translatedLyrics) {
      if (resolved.syncedLyrics) {
        resolved = {
          ...resolved,
          translatedLyrics: neteaseHit.translatedLyrics,
        };
      } else if (neteaseHit.syncedLyrics) {
        resolved = neteaseHit;
      }
    }
  }

  // 4) QQ Music direct when QQ Music songmid is provided
  if (!resolved && query.platform === 'qqmusic' && trimmedTrackId) {
    resolved = await fetchQqMusicDirect(trimmedTrackId);
  }

  const finalRecord: RawLyricsCandidate = resolved ?? {
    source: 'NONE',
    instrumental: false,
    syncedLyrics: null,
    plainLyrics: null,
    translatedLyrics: null,
  };

  ctx.db
    .insert(lyricsCache)
    .values({
      cacheKey,
      source: finalRecord.source,
      instrumental: finalRecord.instrumental,
      syncedLyrics: finalRecord.syncedLyrics,
      plainLyrics: finalRecord.plainLyrics,
      translatedLyrics: finalRecord.translatedLyrics,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: lyricsCache.cacheKey,
      set: {
        source: finalRecord.source,
        instrumental: finalRecord.instrumental,
        syncedLyrics: finalRecord.syncedLyrics,
        plainLyrics: finalRecord.plainLyrics,
        translatedLyrics: finalRecord.translatedLyrics,
        updatedAt: now,
      },
    })
    .run();

  return buildTrackLyricsDto(finalRecord, false);
}
