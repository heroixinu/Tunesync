import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import OpenAI from 'openai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  CanonicalTrack,
  DeadTrackAlternativesDto,
  DeadTrackFindingDto,
  DeadTrackReplaceResultDto,
  ParsedTransferTrack,
  Platform,
  PlaylistSummary,
  TransferCommitResultDto,
  TransferExportResultDto,
  TransferMatchResultDto,
  TransferParseResultDto,
} from '@tunesync/shared';
import {
  AdapterRegistry,
  RateLimitError,
  type AccountContext,
  type AuthHealth,
  type MusicPlatformAdapter,
  type PlatformCredentials,
  type SearchQuery,
} from './adapters/index.js';
import { buildServer } from './app.js';
import {
  detectFormat,
  parseCsv,
  parseM3u8,
  parsePlainText,
  serializeToCsv,
  serializeToM3u8,
  serializeToPlainText,
} from './core/playlist-formats.js';
import {
  assertSafePublicHttpUrl,
  detectShareLinkPlatform,
  extractUrlFromShareText,
  resolveShortLink,
} from './core/share-link-parser.js';

class MockTransferAdapter implements MusicPlatformAdapter<PlatformCredentials> {
  readonly searchTracksCalls: SearchQuery[] = [];
  readonly searchByIsrcCalls: string[][] = [];
  readonly addedLog: Array<{ playlistId: string; trackIds: string[] }> = [];
  readonly removedLog: Array<{ playlistId: string; trackIds: string[] }> = [];
  readonly createdPlaylists: Array<{ id: string; name: string }> = [];

  constructor(
    readonly platform: Platform,
    readonly playlists: Record<string, CanonicalTrack[]>,
    readonly catalog: CanonicalTrack[],
  ) {}

  async checkAuthHealth(): Promise<AuthHealth> {
    return { status: 'ACTIVE', message: 'mock ok', storefront: 'us' };
  }

  async listUserPlaylists(): Promise<PlaylistSummary[]> {
    return Object.entries(this.playlists).map(([id, tracks]) => ({
      id,
      name: `Playlist ${id}`,
      trackCount: tracks.length,
      editable: true,
    }));
  }

  async getPlaylistFingerprint(_acc: AccountContext, playlistId: string): Promise<string | null> {
    return (this.playlists[playlistId] ?? []).map((t) => t.trackId).join(',');
  }

  async getPlaylistTracks(_acc: AccountContext, playlistId: string): Promise<CanonicalTrack[]> {
    return [...(this.playlists[playlistId] ?? [])];
  }

  async searchByIsrc(
    _acc: AccountContext,
    isrcs: string[],
  ): Promise<Map<string, CanonicalTrack[]>> {
    this.searchByIsrcCalls.push([...isrcs]);
    const map = new Map<string, CanonicalTrack[]>();
    const wanted = new Set(isrcs.map((s) => s.toUpperCase()));
    for (const track of this.catalog) {
      if (track.isrc && wanted.has(track.isrc.toUpperCase())) {
        const key = track.isrc.toUpperCase();
        map.set(key, [...(map.get(key) ?? []), track]);
      }
    }
    return map;
  }

  async searchTracks(_acc: AccountContext, query: SearchQuery): Promise<CanonicalTrack[]> {
    this.searchTracksCalls.push({ ...query, artists: [...query.artists] });
    const tokens = `${query.rawQuery ?? ''} ${query.title} ${query.artists.join(' ')}`
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length > 0);
    if (tokens.length === 0) return [...this.catalog];

    return this.catalog.filter((track) => {
      const hay = [
        track.title,
        ...Object.values(track.localizedTitles ?? {}),
        ...track.artists,
        track.album ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return tokens.some((tok) => hay.includes(tok));
    });
  }

  async addTracks(_acc: AccountContext, playlistId: string, trackIds: string[]): Promise<void> {
    this.addedLog.push({ playlistId, trackIds: [...trackIds] });
    const list = this.playlists[playlistId] ?? [];
    for (const id of trackIds) {
      const found = this.catalog.find((c) => c.trackId === id);
      if (found) {
        list.push(found);
      }
    }
    this.playlists[playlistId] = list;
  }

  async removeTracks(_acc: AccountContext, playlistId: string, trackIds: string[]): Promise<void> {
    this.removedLog.push({ playlistId, trackIds: [...trackIds] });
    const removeSet = new Set(trackIds);
    this.playlists[playlistId] = (this.playlists[playlistId] ?? []).filter(
      (t) => !removeSet.has(t.trackId),
    );
  }

  async createPlaylist(
    _acc: AccountContext,
    params: { name: string; description?: string; isPublic?: boolean },
  ): Promise<PlaylistSummary> {
    const id = `created-pl-${this.createdPlaylists.length + 1}`;
    this.playlists[id] = [];
    this.createdPlaylists.push({ id, name: params.name });
    return {
      id,
      name: params.name,
      description: params.description,
      trackCount: 0,
      editable: true,
    };
  }
}

// =============================================================================
// 1. Pure Format Parsers & Serializers (playlist-formats.ts)
// =============================================================================
describe('Phase 3.1: Playlist Format Parsers & Serializers', () => {
  it('parseM3u8 strips UTF-8 BOM, parses #PLAYLIST/#EXTINF/#EXTALB, filename fallback, and URL metadata', () => {
    const m3u8 = [
      '\uFEFF#EXTM3U',
      '#PLAYLIST:深夜华语精选',
      '#EXTINF:269,周杰伦 - 晴天',
      '#EXTALB:叶惠美',
      'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT',
      '/Music/Jay Chou - Nocturne.flac',
      '#EXTINF:245,陈奕迅 - 富士山下',
      '/Local/eason-fuji.mp3',
    ].join('\n');

    expect(detectFormat(m3u8)).toBe('m3u8');
    const parsed = parseM3u8(m3u8);
    expect(parsed.playlistName).toBe('深夜华语精选');
    expect(parsed.warnings).toEqual([]);
    expect(parsed.tracks).toHaveLength(3);

    expect(parsed.tracks[0]).toMatchObject({
      index: 0,
      title: '晴天',
      artists: ['周杰伦'],
      album: '叶惠美',
      durationMs: 269_000,
      sourcePlatform: 'spotify',
      sourceTrackId: '4cOdK2wGLETKBW3PvgPWqT',
      externalUrl: 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT',
    });

    expect(parsed.tracks[1]).toMatchObject({
      index: 1,
      title: 'Nocturne',
      artists: ['Jay Chou'],
    });

    expect(parsed.tracks[2]).toMatchObject({
      index: 2,
      title: '富士山下',
      artists: ['陈奕迅'],
      durationMs: 245_000,
    });
  });

  it('parseCsv handles RFC4180 quoted commas, escaped quotes, Chinese/English headers, mm:ss and ms durations, and ISRC', () => {
    const englishCsv = [
      '\uFEFFTrack Name,Artist Name(s),Album Name,Duration (ms),ISRC,Track URI',
      '"Hello, World","Jay Chou; ""Guest"" Artist","Album, Vol. 1",269000,twk970300103,spotify:track:sp123',
      '"Say ""Hi"" Again","Eason Chan","Live ""2024""",4:12,HKUM70600123,https://open.spotify.com/track/sp456',
    ].join('\r\n');

    expect(detectFormat(englishCsv)).toBe('csv');
    const parsedEn = parseCsv(englishCsv);
    expect(parsedEn.tracks).toHaveLength(2);
    expect(parsedEn.tracks[0]).toMatchObject({
      title: 'Hello, World',
      artists: ['Jay Chou', '"Guest" Artist'],
      album: 'Album, Vol. 1',
      durationMs: 269_000,
      isrc: 'TWK970300103',
      sourcePlatform: 'spotify',
      sourceTrackId: 'sp123',
    });
    expect(parsedEn.tracks[1]).toMatchObject({
      title: 'Say "Hi" Again',
      artists: ['Eason Chan'],
      album: 'Live "2024"',
      durationMs: 252_000,
      isrc: 'HKUM70600123',
      sourcePlatform: 'spotify',
      sourceTrackId: 'sp456',
    });

    const chineseCsv = [
      '歌名,歌手,专辑,时长,ISRC',
      '晴天,周杰伦,叶惠美,4:29,TWK970300103',
      '稻香,周杰伦,魔杰座,223000,TWK970800102',
    ].join('\n');

    expect(detectFormat(chineseCsv)).toBe('csv');
    const parsedZh = parseCsv(chineseCsv);
    expect(parsedZh.tracks).toHaveLength(2);
    expect(parsedZh.tracks[0]).toMatchObject({
      title: '晴天',
      artists: ['周杰伦'],
      album: '叶惠美',
      durationMs: 269_000,
      isrc: 'TWK970300103',
    });
    expect(parsedZh.tracks[1]).toMatchObject({
      title: '稻香',
      artists: ['周杰伦'],
      album: '魔杰座',
      durationMs: 223_000,
      isrc: 'TWK970800102',
    });
  });

  it('parsePlainText parses numbered lines, Chinese book-title format, and respects title_artist vs artist_title order', () => {
    const txt = [
      '# 注释行应跳过',
      '',
      '1. 晴天 - 周杰伦',
      '02、稻香 - 周杰伦',
      '[3] 七里香 - 周杰伦',
      '《泡沫》 邓紫棋',
      '// 另一条注释',
    ].join('\n');

    const titleFirst = parsePlainText(txt, 'title_artist');
    expect(titleFirst.tracks).toHaveLength(4);
    expect(titleFirst.tracks.map((t) => ({ title: t.title, artists: t.artists }))).toEqual([
      { title: '晴天', artists: ['周杰伦'] },
      { title: '稻香', artists: ['周杰伦'] },
      { title: '七里香', artists: ['周杰伦'] },
      { title: '泡沫', artists: ['邓紫棋'] },
    ]);

    const artistFirstTxt = [
      '1. 周杰伦 - 晴天',
      '02、林俊杰 - 江南',
      '[3] 陈奕迅 - 十年',
      '《光年之外》 邓紫棋',
    ].join('\n');

    const artistFirst = parsePlainText(artistFirstTxt, 'artist_title');
    expect(artistFirst.tracks).toHaveLength(4);
    expect(artistFirst.tracks.map((t) => ({ title: t.title, artists: t.artists }))).toEqual([
      { title: '晴天', artists: ['周杰伦'] },
      { title: '江南', artists: ['林俊杰'] },
      { title: '十年', artists: ['陈奕迅'] },
      { title: '光年之外', artists: ['邓紫棋'] },
    ]);
  });

  it('round-trips serializeToM3u8, serializeToCsv (UTF-8 BOM), and serializeToPlainText cleanly', () => {
    const tracks: ParsedTransferTrack[] = [
      {
        index: 0,
        title: '晴天',
        artists: ['周杰伦'],
        album: '叶惠美',
        durationMs: 269_000,
        isrc: 'TWK970300103',
        sourcePlatform: 'spotify',
        externalUrl: 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT',
      },
      {
        index: 1,
        title: 'Hello, "Music"',
        artists: ['Artist A', 'Artist B'],
        album: 'Special, Edition',
        durationMs: 215_000,
        isrc: 'USRC17607839',
      },
    ];

    // M3U8 round-trip
    const m3u8Out = serializeToM3u8(tracks, 'Tunesync 测试歌单');
    expect(m3u8Out.startsWith('#EXTM3U\n#PLAYLIST:Tunesync 测试歌单\n')).toBe(true);
    const m3u8Back = parseM3u8(m3u8Out);
    expect(m3u8Back.playlistName).toBe('Tunesync 测试歌单');
    expect(m3u8Back.tracks).toHaveLength(2);
    expect(m3u8Back.tracks[0]).toMatchObject({
      title: '晴天',
      artists: ['周杰伦'],
      album: '叶惠美',
      durationMs: 269_000,
      externalUrl: 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT',
    });
    expect(m3u8Back.tracks[1]).toMatchObject({
      title: 'Hello, "Music"',
      artists: ['Artist A', 'Artist B'],
      album: 'Special, Edition',
      durationMs: 215_000,
    });

    // CSV round-trip (UTF-8 BOM required for Excel compatibility)
    const csvOut = serializeToCsv(tracks);
    expect(csvOut.startsWith('\uFEFFTitle,Artists,Album,Duration(ms),ISRC,Platform,URL\n')).toBe(true);
    const csvBack = parseCsv(csvOut);
    expect(csvBack.tracks).toHaveLength(2);
    expect(csvBack.tracks[0]).toMatchObject({
      title: '晴天',
      artists: ['周杰伦'],
      album: '叶惠美',
      durationMs: 269_000,
      isrc: 'TWK970300103',
      externalUrl: 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT',
    });
    expect(csvBack.tracks[1]).toMatchObject({
      title: 'Hello, "Music"',
      artists: ['Artist A', 'Artist B'],
      album: 'Special, Edition',
      durationMs: 215_000,
      isrc: 'USRC17607839',
    });

    // Plain text round-trip (both orders)
    const txtTitleArtist = serializeToPlainText(tracks, 'title_artist');
    const txtBackTitleArtist = parsePlainText(txtTitleArtist, 'title_artist');
    expect(txtBackTitleArtist.tracks.map((t) => ({ title: t.title, artists: t.artists }))).toEqual([
      { title: '晴天', artists: ['周杰伦'] },
      { title: 'Hello, "Music"', artists: ['Artist A', 'Artist B'] },
    ]);

    const txtArtistTitle = serializeToPlainText(tracks, 'artist_title');
    const txtBackArtistTitle = parsePlainText(txtArtistTitle, 'artist_title');
    expect(txtBackArtistTitle.tracks.map((t) => ({ title: t.title, artists: t.artists }))).toEqual([
      { title: '晴天', artists: ['周杰伦'] },
      { title: 'Hello, "Music"', artists: ['Artist A', 'Artist B'] },
    ]);
  });
});

// =============================================================================
// 2. Share Link Extraction & Platform Detection (share-link-parser.ts)
// =============================================================================
describe('Phase 3.1: Share Link Extraction & Platform Detection', () => {
  it('extractUrlFromShareText cleanly extracts URLs from messy mobile share copy without trailing Chinese punctuation', () => {
    expect(
      extractUrlFromShareText(
        '分享歌单《华语怀旧金曲》https://y.qq.com/n/ryqq/playlist/8834219012，快来QQ音乐听吧！',
      ),
    ).toBe('https://y.qq.com/n/ryqq/playlist/8834219012');

    expect(
      extractUrlFromShareText(
        '分享「深夜emo」歌单（https://music.163.com/#/playlist?id=24381616）@网易云音乐。',
      ),
    ).toBe('https://music.163.com/#/playlist?id=24381616');

    expect(
      extractUrlFromShareText(
        'Check out this playlist: https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc123！',
      ),
    ).toBe('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc123');

    expect(
      extractUrlFromShareText(
        'Apple Music 分享：https://music.apple.com/cn/playlist/jay-chou/pl.u-8aAVZ66fvb12345）。',
      ),
    ).toBe('https://music.apple.com/cn/playlist/jay-chou/pl.u-8aAVZ66fvb12345');

    expect(
      extractUrlFromShareText(
        'YouTube Music 歌单：https://music.youtube.com/playlist?list=PL12345_abcDE；快听！',
      ),
    ).toBe('https://music.youtube.com/playlist?list=PL12345_abcDE');

    expect(
      extractUrlFromShareText(
        '汽水音乐分享歌单《通勤歌单》https://qishui.douyin.com/s/playlist?playlist_id=73199887766，打开App收听！',
      ),
    ).toBe('https://qishui.douyin.com/s/playlist?playlist_id=73199887766');

    expect(extractUrlFromShareText('spotify:playlist:37i9dQZF1DXcBWIGoYBM5M')).toBe(
      'spotify:playlist:37i9dQZF1DXcBWIGoYBM5M',
    );
    expect(extractUrlFromShareText('这里没有任何链接')).toBe('');
  });

  it('detectShareLinkPlatform accurately detects all 6 platforms and extracts exact playlistId', () => {
    expect(detectShareLinkPlatform('https://y.qq.com/n/ryqq/playlist/8834219012')).toEqual({
      platform: 'qqmusic',
      playlistId: '8834219012',
    });

    expect(detectShareLinkPlatform('https://i.y.qq.com/n2/m/share/details/taoge.html?id=99001122')).toEqual({
      platform: 'qqmusic',
      playlistId: '99001122',
    });

    expect(detectShareLinkPlatform('https://music.163.com/#/playlist?id=24381616')).toEqual({
      platform: 'netease',
      playlistId: '24381616',
    });

    expect(detectShareLinkPlatform('https://y.music.163.com/m/playlist?id=77889900&userid=123')).toEqual({
      platform: 'netease',
      playlistId: '77889900',
    });

    expect(detectShareLinkPlatform('https://music.youtube.com/playlist?list=PL12345_abcDE')).toEqual({
      platform: 'youtube_music',
      playlistId: 'PL12345_abcDE',
    });

    expect(detectShareLinkPlatform('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=xyz')).toEqual({
      platform: 'spotify',
      playlistId: '37i9dQZF1DXcBWIGoYBM5M',
    });

    expect(detectShareLinkPlatform('spotify:playlist:37i9dQZF1DXcBWIGoYBM5M')).toEqual({
      platform: 'spotify',
      playlistId: '37i9dQZF1DXcBWIGoYBM5M',
    });

    expect(
      detectShareLinkPlatform('https://music.apple.com/cn/playlist/jay-chou/pl.u-8aAVZ66fvb12345'),
    ).toEqual({
      platform: 'apple_music',
      playlistId: 'pl.u-8aAVZ66fvb12345',
      storefront: 'cn',
    });

    expect(
      detectShareLinkPlatform('https://qishui.douyin.com/s/playlist?playlist_id=73199887766'),
    ).toEqual({
      platform: 'qishui',
      playlistId: '73199887766',
    });

    expect(detectShareLinkPlatform('https://example.com/playlist/123')).toBeNull();
    expect(detectShareLinkPlatform('not-a-url')).toBeNull();
  });
});

// =============================================================================
// 3. Transfer API E2E (/api/transfer/parse-file, parse-link, match, commit, export)
// =============================================================================
describe('Phase 3.1: Transfer API E2E', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    vi.restoreAllMocks();
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('POST /api/transfer/parse-file parses M3U8, CSV, TXT and rejects empty/invalid inputs; parse-link supports zero-login QQ share text', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tunesync-transfer-parse-'));
    tempDirs.push(tmpDir);

    const qqPublicTrack: CanonicalTrack = {
      platform: 'qqmusic',
      trackId: 'qq-pub-1',
      title: '稻香',
      artists: ['周杰伦'],
      album: '魔杰座',
      durationMs: 223_000,
      isrc: 'TWK970800102',
    };
    const qqAdapter = new MockTransferAdapter('qqmusic', { '8834219012': [qqPublicTrack] }, []);

    const { app } = await buildServer({
      dataDir: tmpDir,
      adapters: new AdapterRegistry({ qqmusic: qqAdapter }),
      enableScheduler: false,
      envPassword: '',
    });

    try {
      // M3U8 auto-detect
      const m3u8Res = await app.inject({
        method: 'POST',
        url: '/api/transfer/parse-file',
        payload: {
          content: '#EXTM3U\n#PLAYLIST:晨跑清单\n#EXTINF:269,周杰伦 - 晴天\n/music/qingtian.flac',
          fileName: 'run.m3u8',
          format: 'auto',
        },
      });
      expect(m3u8Res.statusCode).toBe(200);
      const m3u8Data = m3u8Res.json() as TransferParseResultDto;
      expect(m3u8Data.detectedFormat).toBe('m3u8');
      expect(m3u8Data.playlistName).toBe('晨跑清单');
      expect(m3u8Data.tracks).toHaveLength(1);
      expect(m3u8Data.tracks[0]?.title).toBe('晴天');

      // CSV auto-detect
      const csvRes = await app.inject({
        method: 'POST',
        url: '/api/transfer/parse-file',
        payload: {
          content: 'Title,Artists,ISRC\n"Hello, World","周杰伦",TWK970300103',
          fileName: 'favorites.csv',
        },
      });
      expect(csvRes.statusCode).toBe(200);
      const csvData = csvRes.json() as TransferParseResultDto;
      expect(csvData.detectedFormat).toBe('csv');
      expect(csvData.playlistName).toBe('favorites');
      expect(csvData.tracks[0]).toMatchObject({
        title: 'Hello, World',
        artists: ['周杰伦'],
        isrc: 'TWK970300103',
      });

      // TXT with textOrder
      const txtRes = await app.inject({
        method: 'POST',
        url: '/api/transfer/parse-file',
        payload: {
          content: '1. 晴天 - 周杰伦\n2. 七里香 - 周杰伦',
          format: 'txt',
          textOrder: 'title_artist',
        },
      });
      expect(txtRes.statusCode).toBe(200);
      const txtData = txtRes.json() as TransferParseResultDto;
      expect(txtData.detectedFormat).toBe('txt');
      expect(txtData.tracks).toHaveLength(2);
      expect(txtData.tracks[1]).toMatchObject({ title: '七里香', artists: ['周杰伦'] });

      // Empty & comment-only inputs rejected with 400
      const emptyRes = await app.inject({
        method: 'POST',
        url: '/api/transfer/parse-file',
        payload: { content: '' },
      });
      expect(emptyRes.statusCode).toBe(400);

      const commentOnlyRes = await app.inject({
        method: 'POST',
        url: '/api/transfer/parse-file',
        payload: { content: '# only comments\n// nothing here\n   ', format: 'txt' },
      });
      expect(commentOnlyRes.statusCode).toBe(400);

      // Zero-login QQ Music share link parsing (no bound QQ account in DB!)
      const linkRes = await app.inject({
        method: 'POST',
        url: '/api/transfer/parse-link',
        payload: {
          url: '分享歌单《周杰伦精选》https://y.qq.com/n/ryqq/playlist/8834219012，快来QQ音乐听吧！',
        },
      });
      expect(linkRes.statusCode).toBe(200);
      const linkData = linkRes.json() as TransferParseResultDto;
      expect(linkData.sourceType).toBe('share_link');
      expect(linkData.detectedPlatform).toBe('qqmusic');
      expect(linkData.playlistName).toBe('周杰伦精选');
      expect(linkData.tracks).toHaveLength(1);
      expect(linkData.tracks[0]).toMatchObject({
        title: '稻香',
        artists: ['周杰伦'],
        sourcePlatform: 'qqmusic',
        sourceTrackId: 'qq-pub-1',
      });

      // Invalid share link rejected with 400
      const badLinkRes = await app.inject({
        method: 'POST',
        url: '/api/transfer/parse-link',
        payload: { url: '这是一段不包含链接的纯文本' },
      });
      expect(badLinkRes.statusCode).toBe(400);
    } finally {
      await app.close();
    }
  });

  it('POST /api/transfer/match detects ALREADY_EXISTS without wasting search calls, scores matches/versions, and marks NOT_FOUND', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tunesync-transfer-match-'));
    tempDirs.push(tmpDir);

    const existingTrack: CanonicalTrack = {
      platform: 'spotify',
      trackId: 'sp-existing-1',
      title: '晴天',
      artists: ['周杰伦'],
      album: '叶惠美',
      durationMs: 269_000,
      isrc: 'TWK970300103',
    };
    const studioMatch: CanonicalTrack = {
      platform: 'spotify',
      trackId: 'sp-daoxiang-studio',
      title: '稻香',
      artists: ['周杰伦'],
      album: '魔杰座',
      durationMs: 223_000,
      isrc: 'TWK970800102',
    };
    const liveMatch: CanonicalTrack = {
      platform: 'spotify',
      trackId: 'sp-daoxiang-live',
      title: '稻香 (Live)',
      artists: ['周杰伦'],
      album: '地表最强演唱会',
      durationMs: 230_000,
    };

    const spAdapter = new MockTransferAdapter(
      'spotify',
      { 'sp-pl-target': [existingTrack] },
      [existingTrack, studioMatch, liveMatch],
    );

    const { app } = await buildServer({
      dataDir: tmpDir,
      adapters: new AdapterRegistry({ spotify: spAdapter }),
      enableScheduler: false,
      envPassword: '',
    });

    try {
      const spAcc = (
        await app.inject({
          method: 'POST',
          url: '/api/accounts/spotify',
          payload: { displayName: 'Spotify Main', clientId: 'client-id-123456' },
        })
      ).json() as { account: { id: string } };

      const matchRes = await app.inject({
        method: 'POST',
        url: '/api/transfer/match',
        payload: {
          targetAccountId: spAcc.account.id,
          targetPlaylistId: 'sp-pl-target',
          versionPolicy: 'PREFER_STUDIO',
          tracks: [
            {
              index: 0,
              title: '晴天',
              artists: ['周杰伦'],
              durationMs: 269_000,
              isrc: 'TWK970300103',
            },
            {
              index: 1,
              title: '稻香',
              artists: ['周杰伦'],
              durationMs: 223_000,
            },
            {
              index: 2,
              title: '完全不存在的神秘歌曲XYZ',
              artists: ['未知乐队'],
            },
          ],
        },
      });

      expect(matchRes.statusCode).toBe(200);
      const data = matchRes.json() as TransferMatchResultDto;
      expect(data.aiMode).toBe('disabled');
      expect(data.aiUsedCount).toBe(0);
      expect(data.summary).toEqual({
        total: 3,
        matched: 1,
        alreadyExists: 1,
        needsReview: 0,
        notFound: 1,
      });

      // Track 0: detected as ALREADY_EXISTS before any search
      expect(data.items[0]?.status).toBe('ALREADY_EXISTS');
      expect(data.items[0]?.selectedCandidate?.track.trackId).toBe('sp-existing-1');
      expect(data.items[0]?.selectedCandidate?.alreadyInTargetPlaylist).toBe(true);

      // Verify zero search calls were wasted on '晴天' or its ISRC
      expect(
        spAdapter.searchTracksCalls.some((q) => q.title.includes('晴天') || q.rawQuery?.includes('晴天')),
      ).toBe(false);
      expect(
        spAdapter.searchByIsrcCalls.flat().includes('TWK970300103'),
      ).toBe(false);

      // Track 1: matched studio over live under PREFER_STUDIO
      expect(data.items[1]?.status).toBe('MATCHED');
      expect(data.items[1]?.selectedCandidate?.track.trackId).toBe('sp-daoxiang-studio');
      expect(data.items[1]?.selectedCandidate?.versionType).toBe('STUDIO');
      expect(data.items[1]?.selectedCandidate?.score).toBeGreaterThanOrEqual(0.72);
      expect(data.items[1]?.candidates.length).toBeGreaterThanOrEqual(2);

      // Track 2: NOT_FOUND
      expect(data.items[2]?.status).toBe('NOT_FOUND');
      expect(data.items[2]?.selectedCandidate).toBeNull();
    } finally {
      await app.close();
    }
  });

  it('POST /api/transfer/match runs pluggable AI rerank when enabled, sets aiMode/aiUsedCount/aiReranked, boosts AI translation matches, and blocks AI-excluded false positives', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tunesync-transfer-ai-'));
    tempDirs.push(tmpDir);

    const translatedTrack: CanonicalTrack = {
      platform: 'spotify',
      trackId: 'sp-sunny-day',
      title: 'Sunny Day',
      artists: ['Jay Chou'],
      album: 'Ye Hui Mei',
      durationMs: 269_000,
    };
    const fakeCoverTrack: CanonicalTrack = {
      platform: 'spotify',
      trackId: 'sp-fake-cover',
      title: '海藏',
      artists: ['某未知歌手'],
      album: '热门单曲精选',
      durationMs: 250_000,
    };

    const spAdapter = new MockTransferAdapter('spotify', {}, [translatedTrack, fakeCoverTrack]);
    // Override searchTracks to return our exact candidate per source title
    spAdapter.searchTracks = async (_acc, query) => {
      spAdapter.searchTracksCalls.push({ ...query, artists: [...query.artists] });
      if (query.title.includes('晴天')) return [translatedTrack];
      if (query.title.includes('海藏')) return [fakeCoverTrack];
      return [];
    };

    const { app } = await buildServer({
      dataDir: tmpDir,
      adapters: new AdapterRegistry({ spotify: spAdapter }),
      enableScheduler: false,
      envPassword: '',
    });

    const completionSpy = vi
      .spyOn(OpenAI.Chat.Completions.prototype, 'create')
      .mockImplementation(
        (async (body: { messages?: Array<{ role?: string; content?: string }> }) => {
          const userMsg = body?.messages?.find((m) => m.role === 'user')?.content ?? '';
          const isSunnyDay = userMsg.includes('晴天');
          const payload = isSunnyDay
            ? {
                sourceVersion: 'STUDIO',
                selectedCandidateIndex: 0,
                confidence: 0.92,
                isTranslationMatch: true,
                reason: '中英文译名一致，确认为周杰伦录音室原版',
                candidateVersions: [{ index: 0, versionType: 'STUDIO', isCoverOrKaraoke: false }],
              }
            : {
                sourceVersion: 'STUDIO',
                selectedCandidateIndex: -1,
                confidence: 0.91,
                isTranslationMatch: false,
                reason: '候选为非原唱翻唱版本',
                candidateVersions: [{ index: 0, versionType: 'STUDIO', isCoverOrKaraoke: true }],
              };

          return {
            id: 'chatcmpl-mock',
            object: 'chat.completion',
            created: Math.floor(Date.now() / 1000),
            model: 'mock-llm',
            choices: [
              {
                index: 0,
                message: { role: 'assistant', content: JSON.stringify(payload), refusal: null },
                finish_reason: 'stop',
                logprobs: null,
              },
            ],
          };
        }) as unknown as typeof OpenAI.Chat.Completions.prototype.create,
      );

    try {
      const spAcc = (
        await app.inject({
          method: 'POST',
          url: '/api/accounts/spotify',
          payload: { displayName: 'Spotify AI', clientId: 'client-id-123456' },
        })
      ).json() as { account: { id: string } };

      const aiCfgRes = await app.inject({
        method: 'PUT',
        url: '/api/settings/ai',
        payload: {
          mode: 'openai_compatible',
          baseUrl: 'https://mock-ai.example.test/v1',
          apiKey: 'sk-mock-key',
          model: 'mock-llm',
        },
      });
      expect(aiCfgRes.statusCode).toBe(200);

      const matchRes = await app.inject({
        method: 'POST',
        url: '/api/transfer/match',
        payload: {
          targetAccountId: spAcc.account.id,
          versionPolicy: 'PREFER_STUDIO',
          tracks: [
            { index: 0, title: '晴天', artists: ['周杰伦'], durationMs: 269_000 },
            { index: 1, title: '海藏', artists: ['周深'], durationMs: 250_000 },
          ],
        },
      });

      expect(matchRes.statusCode).toBe(200);
      const data = matchRes.json() as TransferMatchResultDto;
      expect(data.aiMode).toBe('openai_compatible');
      expect(data.aiUsedCount).toBe(2);
      expect(completionSpy).toHaveBeenCalledTimes(2);
      expect(data.summary).toEqual({
        total: 2,
        matched: 1,
        alreadyExists: 0,
        needsReview: 0,
        notFound: 1,
      });

      // Track 0: AI confirmed translation match
      expect(data.items[0]?.status).toBe('MATCHED');
      expect(data.items[0]?.aiReranked).toBe(true);
      expect(data.items[0]?.selectedCandidate?.track.trackId).toBe('sp-sunny-day');
      expect(data.items[0]?.selectedCandidate?.classifierSource).toBe('LLM');
      expect(data.items[0]?.selectedCandidate?.score).toBeGreaterThanOrEqual(0.92);
      expect(data.items[0]?.reason).toContain('AI 识别：');

      // Track 1: AI rejected cover false positive
      expect(data.items[1]?.status).toBe('NOT_FOUND');
      expect(data.items[1]?.aiReranked).toBe(true);
      expect(data.items[1]?.selectedCandidate).toBeNull();
      expect(data.items[1]?.reason).toContain('AI 排除：');
    } finally {
      completionSpy.mockRestore();
      await app.close();
    }
  });

  it('POST /api/transfer/commit skips duplicates in existing playlist mode, supports createPlaylistName mode, and blocks public_only accounts', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tunesync-transfer-commit-'));
    tempDirs.push(tmpDir);

    const existingTrack: CanonicalTrack = {
      platform: 'spotify',
      trackId: 'sp-1',
      title: '晴天',
      artists: ['周杰伦'],
    };
    const newTrack1: CanonicalTrack = {
      platform: 'spotify',
      trackId: 'sp-2',
      title: '稻香',
      artists: ['周杰伦'],
    };
    const newTrack2: CanonicalTrack = {
      platform: 'spotify',
      trackId: 'sp-3',
      title: '七里香',
      artists: ['周杰伦'],
    };

    const spAdapter = new MockTransferAdapter(
      'spotify',
      { 'sp-pl-1': [existingTrack] },
      [existingTrack, newTrack1, newTrack2],
    );
    const qqAdapter = new MockTransferAdapter('qqmusic', {}, []);

    const { app } = await buildServer({
      dataDir: tmpDir,
      adapters: new AdapterRegistry({ spotify: spAdapter, qqmusic: qqAdapter }),
      enableScheduler: false,
      envPassword: '',
    });

    try {
      const spAcc = (
        await app.inject({
          method: 'POST',
          url: '/api/accounts/spotify',
          payload: { displayName: 'Spotify Main', clientId: 'client-id-123456' },
        })
      ).json() as { account: { id: string } };

      const qqPublicAcc = (
        await app.inject({
          method: 'POST',
          url: '/api/accounts/qqmusic',
          payload: { displayName: 'QQ ReadOnly', mode: 'public_only' },
        })
      ).json() as { id: string };

      // 1) Existing playlist mode: sp-1 already exists, sp-2 is duplicated in request, sp-3 is new
      const commitExistingRes = await app.inject({
        method: 'POST',
        url: '/api/transfer/commit',
        payload: {
          targetAccountId: spAcc.account.id,
          targetPlaylistId: 'sp-pl-1',
          trackIds: ['sp-1', 'sp-2', 'sp-2', 'sp-3'],
        },
      });
      expect(commitExistingRes.statusCode).toBe(200);
      const commitExisting = commitExistingRes.json() as TransferCommitResultDto;
      expect(commitExisting.createdPlaylist).toBe(false);
      expect(commitExisting.skippedExistingCount).toBe(1);
      expect(commitExisting.addedCount).toBe(2);
      expect(spAdapter.addedLog).toEqual([{ playlistId: 'sp-pl-1', trackIds: ['sp-2', 'sp-3'] }]);
      expect(spAdapter.playlists['sp-pl-1']?.map((t) => t.trackId)).toEqual([
        'sp-1',
        'sp-2',
        'sp-3',
      ]);

      // Repeating exact same tracks -> zero addTracks write!
      const commitDupOnlyRes = await app.inject({
        method: 'POST',
        url: '/api/transfer/commit',
        payload: {
          targetAccountId: spAcc.account.id,
          targetPlaylistId: 'sp-pl-1',
          trackIds: ['sp-1', 'sp-2'],
        },
      });
      expect(commitDupOnlyRes.statusCode).toBe(200);
      const commitDupOnly = commitDupOnlyRes.json() as TransferCommitResultDto;
      expect(commitDupOnly.addedCount).toBe(0);
      expect(commitDupOnly.skippedExistingCount).toBe(2);
      expect(spAdapter.addedLog).toHaveLength(1);

      // 2) Create new playlist mode
      const commitCreateRes = await app.inject({
        method: 'POST',
        url: '/api/transfer/commit',
        payload: {
          targetAccountId: spAcc.account.id,
          createPlaylistName: '我的导入新歌单',
          trackIds: ['sp-1', 'sp-3'],
        },
      });
      expect(commitCreateRes.statusCode).toBe(200);
      const commitCreate = commitCreateRes.json() as TransferCommitResultDto;
      expect(commitCreate.createdPlaylist).toBe(true);
      expect(commitCreate.targetPlaylistName).toBe('我的导入新歌单');
      expect(commitCreate.targetPlaylistId).toBe('created-pl-1');
      expect(commitCreate.addedCount).toBe(2);
      expect(commitCreate.skippedExistingCount).toBe(0);
      expect(spAdapter.createdPlaylists).toEqual([{ id: 'created-pl-1', name: '我的导入新歌单' }]);
      expect(spAdapter.playlists['created-pl-1']?.map((t) => t.trackId)).toEqual(['sp-1', 'sp-3']);

      // 3) Reject public_only read-only account with 400
      const publicOnlyRes = await app.inject({
        method: 'POST',
        url: '/api/transfer/commit',
        payload: {
          targetAccountId: qqPublicAcc.id,
          targetPlaylistId: 'qq-pl-1',
          trackIds: ['qq-1'],
        },
      });
      expect(publicOnlyRes.statusCode).toBe(400);
    } finally {
      await app.close();
    }
  });

  it('POST /api/transfer/export exports bound account playlist to m3u8, csv (with BOM), and txt', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tunesync-transfer-export-'));
    tempDirs.push(tmpDir);

    const tracks: CanonicalTrack[] = [
      {
        platform: 'spotify',
        trackId: 'sp-exp-1',
        title: '晴天',
        artists: ['周杰伦'],
        album: '叶惠美',
        durationMs: 269_000,
        isrc: 'TWK970300103',
        externalUrl: 'https://open.spotify.com/track/sp-exp-1',
      },
      {
        platform: 'spotify',
        trackId: 'sp-exp-2',
        title: '富士山下',
        artists: ['陈奕迅'],
        album: 'What\'s Going On...?',
        durationMs: 259_000,
        isrc: 'HKUM70600123',
      },
    ];

    const spAdapter = new MockTransferAdapter('spotify', { 'sp-export-pl': tracks }, tracks);

    const { app } = await buildServer({
      dataDir: tmpDir,
      adapters: new AdapterRegistry({ spotify: spAdapter }),
      enableScheduler: false,
      envPassword: '',
    });

    try {
      const spAcc = (
        await app.inject({
          method: 'POST',
          url: '/api/accounts/spotify',
          payload: { displayName: 'Spotify Export', clientId: 'client-id-123456' },
        })
      ).json() as { account: { id: string } };

      // M3U8 export
      const m3u8Res = await app.inject({
        method: 'POST',
        url: '/api/transfer/export',
        payload: {
          accountId: spAcc.account.id,
          playlistId: 'sp-export-pl',
          playlistName: '经典收藏',
          format: 'm3u8',
        },
      });
      expect(m3u8Res.statusCode).toBe(200);
      const m3u8Out = m3u8Res.json() as TransferExportResultDto;
      expect(m3u8Out.fileName).toBe('经典收藏.m3u8');
      expect(m3u8Out.mimeType).toContain('audio/x-mpegurl');
      expect(m3u8Out.trackCount).toBe(2);
      expect(m3u8Out.content).toContain('#EXTM3U');
      expect(m3u8Out.content).toContain('#PLAYLIST:经典收藏');
      expect(m3u8Out.content).toContain('#EXTINF:269,周杰伦 - 晴天');
      expect(m3u8Out.content).toContain('#EXTALB:叶惠美');

      // CSV export
      const csvRes = await app.inject({
        method: 'POST',
        url: '/api/transfer/export',
        payload: {
          accountId: spAcc.account.id,
          playlistId: 'sp-export-pl',
          playlistName: '经典收藏',
          format: 'csv',
        },
      });
      expect(csvRes.statusCode).toBe(200);
      const csvOut = csvRes.json() as TransferExportResultDto;
      expect(csvOut.fileName).toBe('经典收藏.csv');
      expect(csvOut.mimeType).toContain('text/csv');
      expect(csvOut.trackCount).toBe(2);
      expect(csvOut.content.startsWith('\uFEFF')).toBe(true);
      expect(csvOut.content).toContain('TWK970300103');
      expect(csvOut.content).toContain('富士山下');

      // TXT export
      const txtRes = await app.inject({
        method: 'POST',
        url: '/api/transfer/export',
        payload: {
          accountId: spAcc.account.id,
          playlistId: 'sp-export-pl',
          playlistName: '经典收藏',
          format: 'txt',
          textOrder: 'artist_title',
        },
      });
      expect(txtRes.statusCode).toBe(200);
      const txtOut = txtRes.json() as TransferExportResultDto;
      expect(txtOut.fileName).toBe('经典收藏.txt');
      expect(txtOut.mimeType).toContain('text/plain');
      expect(txtOut.trackCount).toBe(2);
      expect(txtOut.content.trim().split('\n')).toEqual(['周杰伦 - 晴天', '陈奕迅 - 富士山下']);
    } finally {
      await app.close();
    }
  });
});

// =============================================================================
// 4. Cross-Platform Rescue Target-Playlist Dedup Check & #47 Gate Regression
// =============================================================================
describe('Phase 3.1: Dead Track Cross-Platform Rescue Target-Playlist Dedup E2E', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    vi.restoreAllMocks();
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('annotates alreadyInTargetPlaylist on alternatives, drops garbage on pre-filled default query (#47), and skips duplicate addTracks on replace', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tunesync-dead-dedup-'));
    tempDirs.push(tmpDir);

    const qqDeadTrack: CanonicalTrack = {
      platform: 'qqmusic',
      trackId: 'qq-dead-jay',
      title: '不爱我就拉倒',
      artists: ['周杰伦'],
      album: '最伟大的作品',
      durationMs: 245_000,
      isrc: 'TWK971800101',
      availability: 'UNAVAILABLE',
      unavailableReason: 'COPYRIGHT_REMOVED',
    };

    const spExistingMatch: CanonicalTrack = {
      platform: 'spotify',
      trackId: 'sp-jay-studio',
      title: '不爱我就拉倒',
      artists: ['周杰伦'],
      album: '最伟大的作品',
      durationMs: 245_000,
      isrc: 'TWK971800101',
      availability: 'AVAILABLE',
    };

    const spLiveAlt: CanonicalTrack = {
      platform: 'spotify',
      trackId: 'sp-jay-live',
      title: '不爱我就拉倒 (Live)',
      artists: ['周杰伦'],
      album: '嘉年华演唱会',
      durationMs: 250_000,
      availability: 'AVAILABLE',
    };

    const spGarbageCandidate: CanonicalTrack = {
      platform: 'spotify',
      trackId: 'sp-garbage-tonghua',
      title: '童话',
      artists: ['泰安周杰伦'],
      album: '网络翻唱',
      durationMs: 240_000,
      availability: 'AVAILABLE',
    };

    const qqAdapter = new MockTransferAdapter(
      'qqmusic',
      { 'qq-pl-1': [qqDeadTrack] },
      [],
    );
    const spAdapter = new MockTransferAdapter(
      'spotify',
      {
        'sp-pl-has-track': [spExistingMatch],
        'sp-pl-empty': [],
      },
      [spExistingMatch, spLiveAlt, spGarbageCandidate],
    );

    const { app } = await buildServer({
      dataDir: tmpDir,
      adapters: new AdapterRegistry({ qqmusic: qqAdapter, spotify: spAdapter }),
      enableScheduler: false,
      envPassword: '',
    });

    try {
      const qqAcc = (
        await app.inject({
          method: 'POST',
          url: '/api/accounts/qqmusic',
          payload: { displayName: 'QQ Main', mode: 'public_only' },
        })
      ).json() as { id: string };

      const spAcc = (
        await app.inject({
          method: 'POST',
          url: '/api/accounts/spotify',
          payload: { displayName: 'Spotify Target', clientId: 'client-id-123456' },
        })
      ).json() as { account: { id: string } };

      // Scan QQ playlist to create dead track finding
      const scanRes = await app.inject({
        method: 'POST',
        url: '/api/dead-tracks/scan',
        payload: {
          accountId: qqAcc.id,
          playlistId: 'qq-pl-1',
          playlistName: '周杰伦歌单',
        },
      });
      expect(scanRes.statusCode).toBe(200);

      const findingsRes = await app.inject({ method: 'GET', url: '/api/dead-tracks?status=OPEN' });
      const findings = findingsRes.json() as DeadTrackFindingDto[];
      expect(findings).toHaveLength(1);
      const findingId = findings[0]!.id;

      // 1) Cross-platform alternatives targeting sp-pl-has-track (already contains the track)
      // Also passes the pre-filled default query to verify #47 relevance gate still drops garbage '童话 - 泰安周杰伦'
      const altHasRes = await app.inject({
        method: 'POST',
        url: `/api/dead-tracks/${findingId}/alternatives`,
        payload: {
          targetAccountId: spAcc.account.id,
          targetPlaylistId: 'sp-pl-has-track',
          query: '不爱我就拉倒 周杰伦',
        },
      });
      expect(altHasRes.statusCode).toBe(200);
      const altHas = altHasRes.json() as DeadTrackAlternativesDto;
      expect(altHas.targetPlaylistId).toBe('sp-pl-has-track');
      expect(altHas.alreadyInTargetPlaylist).toBe(true);
      expect(altHas.candidates.some((c) => c.track.trackId === 'sp-garbage-tonghua')).toBe(false);
      const studioCand = altHas.candidates.find((c) => c.track.trackId === 'sp-jay-studio');
      expect(studioCand?.alreadyInTargetPlaylist).toBe(true);

      // 2) Cross-platform alternatives targeting sp-pl-empty (does NOT contain the track)
      const altEmptyRes = await app.inject({
        method: 'POST',
        url: `/api/dead-tracks/${findingId}/alternatives`,
        payload: {
          targetAccountId: spAcc.account.id,
          targetPlaylistId: 'sp-pl-empty',
        },
      });
      expect(altEmptyRes.statusCode).toBe(200);
      const altEmpty = altEmptyRes.json() as DeadTrackAlternativesDto;
      expect(altEmpty.targetPlaylistId).toBe('sp-pl-empty');
      expect(altEmpty.alreadyInTargetPlaylist).toBe(false);
      expect(altEmpty.candidates.every((c) => c.alreadyInTargetPlaylist === false)).toBe(true);

      // 3) Replace into sp-pl-has-track -> MUST NOT call addTracks (zero duplicate write!), returns alreadyExisted: true, marks REPLACED
      const replaceDupRes = await app.inject({
        method: 'POST',
        url: `/api/dead-tracks/${findingId}/replace`,
        payload: {
          targetAccountId: spAcc.account.id,
          targetPlaylistId: 'sp-pl-has-track',
          targetPlaylistName: 'Spotify 已有歌单',
          replacementTrack: spExistingMatch,
          removeDeadTrack: false,
        },
      });
      expect(replaceDupRes.statusCode).toBe(200);
      const replaceDup = replaceDupRes.json() as DeadTrackReplaceResultDto;
      expect(replaceDup.alreadyExisted).toBe(true);
      expect(replaceDup.finding.status).toBe('REPLACED');
      expect(replaceDup.message).toBe('目标歌单中已存在该曲目，已跳过重复写入并标记为已处理');
      expect(spAdapter.addedLog).toHaveLength(0);
      expect(spAdapter.playlists['sp-pl-has-track']).toHaveLength(1);

      // 4) Reset status to OPEN and replace into sp-pl-empty -> calls addTracks once, alreadyExisted: false
      await app.inject({
        method: 'PATCH',
        url: `/api/dead-tracks/${findingId}/status`,
        payload: { status: 'OPEN' },
      });

      const replaceNewRes = await app.inject({
        method: 'POST',
        url: `/api/dead-tracks/${findingId}/replace`,
        payload: {
          targetAccountId: spAcc.account.id,
          targetPlaylistId: 'sp-pl-empty',
          targetPlaylistName: 'Spotify 空歌单',
          replacementTrack: spExistingMatch,
          removeDeadTrack: false,
        },
      });
      expect(replaceNewRes.statusCode).toBe(200);
      const replaceNew = replaceNewRes.json() as DeadTrackReplaceResultDto;
      expect(replaceNew.alreadyExisted).toBe(false);
      expect(replaceNew.finding.status).toBe('REPLACED');
      expect(spAdapter.addedLog).toEqual([
        { playlistId: 'sp-pl-empty', trackIds: ['sp-jay-studio'] },
      ]);
      expect(spAdapter.playlists['sp-pl-empty']?.map((t) => t.trackId)).toEqual(['sp-jay-studio']);
    } finally {
      await app.close();
    }
  });

  it('blocks SSRF private/loopback URLs and unsafe redirects, parses space-quoted CSV and attributed M3U8, surfaces 429 in transfer match, and keeps Live/Studio dedup distinct', async () => {
    // 1. SSRF URL validation
    for (const unsafeUrl of [
      'http://127.0.0.1/admin',
      'http://localhost:8080/api',
      'http://10.0.0.5/internal',
      'http://192.168.1.1/',
      'http://172.16.0.1/',
      'http://169.254.169.254/latest/meta-data/',
      'http://0.0.0.0/',
      'http://[::1]/',
      'http://[fc00::1]/',
      'http://[fe80::1]/',
      'http://nas.local/music',
      'http://metadata.google.internal/',
      'file:///etc/passwd',
    ]) {
      expect(() => assertSafePublicHttpUrl(unsafeUrl)).toThrow();
    }
    expect(assertSafePublicHttpUrl('https://music.apple.com/cn/playlist/test/pl.u-123').hostname).toBe(
      'music.apple.com',
    );

    // 2. resolveShortLink blocks private redirect target and ignores non-meta url= strings in HTML
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    fetchSpy.mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { location: 'http://127.0.0.1/secret' },
      }),
    );
    await expect(resolveShortLink('https://163cn.tv/evil')).rejects.toThrow(/拒绝访问|私有|回环|本地/);

    fetchSpy.mockResolvedValueOnce(
      new Response('<html><body><a href="/go?url=http://127.0.0.1/bad">click</a></body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      }),
    );
    const nonMetaRes = await resolveShortLink('https://163cn.tv/benign');
    expect(nonMetaRes).toBe('https://163cn.tv/benign');
    fetchSpy.mockRestore();

    // 3. Space-preceded CSV quotes & M3U8 #EXTINF attributes
    const csvParsed = parseCsv('Title, Artist\n"晴天", "周杰伦"\n');
    expect(csvParsed.tracks).toHaveLength(1);
    expect(csvParsed.tracks[0]?.title).toBe('晴天');
    expect(csvParsed.tracks[0]?.artists).toEqual(['周杰伦']);

    const m3uParsed = parseM3u8('#EXTM3U\n#EXTINF:269 tvg-id="1" group-title="Pop",周杰伦 - 晴天\nhttps://example.com/1.mp3\n');
    expect(m3uParsed.tracks).toHaveLength(1);
    expect(m3uParsed.tracks[0]?.durationMs).toBe(269_000);
    expect(m3uParsed.tracks[0]?.title).toBe('晴天');

    // 4. RateLimitError surfaced as HTTP 429 in POST /api/transfer/match & version-aware target dedup
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tunesync-transfer-hardening-'));
    tempDirs.push(tmpDir);

    const spLiveOnly: CanonicalTrack = {
      platform: 'spotify',
      trackId: 'sp-live-only',
      title: '晴天 (Live)',
      artists: ['周杰伦'],
      durationMs: 300_000,
      availability: 'AVAILABLE',
    };
    const spStudioTrack: CanonicalTrack = {
      platform: 'spotify',
      trackId: 'sp-studio-1',
      title: '晴天',
      artists: ['周杰伦'],
      durationMs: 269_000,
      availability: 'AVAILABLE',
    };

    const spAdapter = new MockTransferAdapter('spotify', { 'sp-live-pl': [spLiveOnly] }, [spStudioTrack]);
    const origSearch = spAdapter.searchTracks.bind(spAdapter);

    const { app } = await buildServer({
      dataDir: tmpDir,
      adapters: new AdapterRegistry({ spotify: spAdapter }),
      enableScheduler: false,
      envPassword: '',
    });

    try {
      const spAcc = (
        await app.inject({
          method: 'POST',
          url: '/api/accounts/spotify',
          payload: { displayName: 'Spotify RateLimit Test', clientId: 'cid-rl-123' },
        })
      ).json() as { account: { id: string } };

      // Studio input must NOT be skipped as ALREADY_EXISTS when playlist only contains Live version
      const versionDedupRes = await app.inject({
        method: 'POST',
        url: '/api/transfer/match',
        payload: {
          targetAccountId: spAcc.account.id,
          targetPlaylistId: 'sp-live-pl',
          versionPolicy: 'PREFER_STUDIO',
          tracks: [{ index: 0, title: '晴天', artists: ['周杰伦'], durationMs: 269_000 }],
        },
      });
      expect(versionDedupRes.statusCode).toBe(200);
      const versionDedup = versionDedupRes.json() as TransferMatchResultDto;
      expect(versionDedup.items[0]?.status).toBe('MATCHED');
      expect(versionDedup.items[0]?.selectedCandidate?.track.trackId).toBe('sp-studio-1');

      // RateLimitError during searchTracks must return HTTP 429 instead of swallowing as NOT_FOUND
      spAdapter.searchTracks = async () => {
        throw new RateLimitError('spotify', 30);
      };
      const rlRes = await app.inject({
        method: 'POST',
        url: '/api/transfer/match',
        payload: {
          targetAccountId: spAcc.account.id,
          tracks: [{ index: 0, title: '七里香', artists: ['周杰伦'] }],
        },
      });
      expect(rlRes.statusCode).toBe(429);
      spAdapter.searchTracks = origSearch;
    } finally {
      await app.close();
    }
  });
});
