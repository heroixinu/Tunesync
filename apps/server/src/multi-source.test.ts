import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  CanonicalTrack,
  DryRunResultDto,
  Platform,
  PlaylistSummary,
  RuleDiffDto,
  SyncRuleDto,
  SyncRunDto,
} from '@tunesync/shared';
import {
  AdapterRegistry,
  type AccountContext,
  type AuthHealth,
  type MusicPlatformAdapter,
  type PlatformCredentials,
  type SearchQuery,
} from './adapters/index.js';
import { buildServer } from './app.js';
import { exportBackupData, importBackupData } from './core/backup.js';
import { toSimplifiedChinese } from './core/classifier/rules.js';
import {
  deduplicateMultiSourceTracks,
  getRuleSourceSpecs,
  parseExtraSources,
} from './core/multi-source.js';

class SpyMultiSourceAdapter implements MusicPlatformAdapter<PlatformCredentials> {
  readonly searchByIsrcCalls: string[][] = [];
  readonly searchTracksCalls: SearchQuery[] = [];
  readonly addedLog: Array<{ playlistId: string; trackIds: string[] }> = [];
  readonly removedLog: Array<{ playlistId: string; trackIds: string[] }> = [];
  readonly fetchedPlaylists: string[] = [];

  constructor(
    readonly platform: Platform,
    readonly playlists: Record<string, CanonicalTrack[]>,
    private readonly catalog: CanonicalTrack[],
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
    this.fetchedPlaylists.push(playlistId);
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
    this.searchTracksCalls.push({
      ...query,
      artists: [...query.artists],
    });
    const needle = toSimplifiedChinese(
      `${query.title} ${query.artists.join(' ')}`,
    ).toLowerCase();
    const tokens = needle
      .split(/\s+/)
      .filter((w) => w.length > 0 && w !== 'live');

    return this.catalog.filter((track) => {
      const hay = toSimplifiedChinese(
        [
          track.title,
          ...Object.values(track.localizedTitles ?? {}),
          ...track.artists,
          track.album ?? '',
        ].join(' '),
      ).toLowerCase();
      return tokens.some((word) => hay.includes(word));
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
    params: { name: string; description?: string },
  ): Promise<PlaylistSummary> {
    const id = `created-${Object.keys(this.playlists).length + 1}`;
    this.playlists[id] = [];
    return {
      id,
      name: params.name,
      description: params.description,
      trackCount: 0,
      editable: true,
    };
  }
}

describe('Phase 2.3 Unit Tests: multi-source helpers & deduplicateMultiSourceTracks', () => {
  it('parses extraSources JSON safely and deduplicates against primary source', () => {
    expect(parseExtraSources(null)).toEqual([]);
    expect(parseExtraSources('')).toEqual([]);
    expect(parseExtraSources('not-json')).toEqual([]);
    expect(parseExtraSources('{"accountId":"a"}')).toEqual([]);

    const specs = getRuleSourceSpecs({
      sourceAccountId: 'acc-1',
      sourcePlaylistId: 'pl-1',
      sourcePlaylistName: 'Primary',
      extraSourcesJson: JSON.stringify([
        { accountId: 'acc-1', playlistId: 'pl-1', playlistName: 'Duplicate Primary' },
        { accountId: 'acc-2', playlistId: 'pl-2', playlistName: 'Second' },
        { accountId: 'acc-2', playlistId: 'pl-2', playlistName: 'Duplicate Second' },
        { accountId: 'acc-3', playlistId: 'pl-3' },
        { accountId: '', playlistId: 'invalid' },
      ]),
    });

    expect(specs).toEqual([
      { accountId: 'acc-1', playlistId: 'pl-1', playlistName: 'Primary' },
      { accountId: 'acc-2', playlistId: 'pl-2', playlistName: 'Second' },
      { accountId: 'acc-3', playlistId: 'pl-3', playlistName: null },
    ]);
  });

  it('deduplicates identical platform:trackId across two playlists on the same platform', () => {
    const sharedTrack: CanonicalTrack = {
      platform: 'qqmusic',
      trackId: 'qq-100',
      title: '稻香',
      artists: ['周杰伦'],
      album: '魔杰座',
      durationMs: 223_000,
    };
    const unique1: CanonicalTrack = {
      platform: 'qqmusic',
      trackId: 'qq-101',
      title: '七里香',
      artists: ['周杰伦'],
      durationMs: 299_000,
    };
    const unique2: CanonicalTrack = {
      platform: 'qqmusic',
      trackId: 'qq-102',
      title: '夜曲',
      artists: ['周杰伦'],
      durationMs: 226_000,
    };

    const result = deduplicateMultiSourceTracks([
      {
        source: { accountId: 'acc-qq', playlistId: 'pl-a', playlistName: 'QQ A' },
        platform: 'qqmusic',
        tracks: [sharedTrack, unique1],
      },
      {
        source: { accountId: 'acc-qq', playlistId: 'pl-b', playlistName: 'QQ B' },
        platform: 'qqmusic',
        tracks: [{ ...sharedTrack }, unique2],
      },
    ]);

    expect(result.tracks.map((t) => t.trackId)).toEqual(['qq-100', 'qq-101', 'qq-102']);
    expect(result.crossSourceDedupCount).toBe(1);
    expect(result.duplicates).toHaveLength(1);
    expect(result.duplicates[0]?.dropped.trackId).toBe('qq-100');
    expect(result.duplicates[0]?.kept.trackId).toBe('qq-100');
    expect(result.sourceBreakdown).toEqual([
      { accountId: 'acc-qq', platform: 'qqmusic', playlistId: 'pl-a', playlistName: 'QQ A', rawCount: 2 },
      { accountId: 'acc-qq', platform: 'qqmusic', playlistId: 'pl-b', playlistName: 'QQ B', rawCount: 2 },
    ]);
  });

  it('deduplicates identical ISRC across different platforms and enriches missing metadata on kept track', () => {
    const qqTrack: CanonicalTrack = {
      platform: 'qqmusic',
      trackId: 'qq-sunny',
      title: '晴天',
      artists: ['周杰伦'],
      durationMs: 269_000,
      isrc: 'TWK970300103',
    };
    const spTrack: CanonicalTrack = {
      platform: 'spotify',
      trackId: 'sp-sunny',
      title: 'Sunny Day',
      localizedTitles: { 'en-US': 'Sunny Day', 'zh-Hans-CN': '晴天' },
      artists: ['Jay Chou'],
      durationMs: 269_000,
      isrc: 'twk97-0300103',
    };
    const ytmTrack: CanonicalTrack = {
      platform: 'youtube_music',
      trackId: 'ytm-sunny',
      title: 'Sunny Day (Official Audio)',
      localizedTitles: { 'zh-Hant-TW': '晴天' },
      artists: ['Jay Chou'],
      durationMs: 270_000,
      isrc: 'TWK970300103',
    };

    // Also test enriching missing ISRC on kept track when matched via cachedIsrcByKey
    const qqNoIsrc: CanonicalTrack = {
      platform: 'qqmusic',
      trackId: 'qq-no-isrc',
      title: '告白气球',
      artists: ['周杰伦'],
      durationMs: 215_000,
    };
    const spWithIsrc: CanonicalTrack = {
      platform: 'spotify',
      trackId: 'sp-balloon',
      title: 'Love Confession',
      localizedTitles: { 'zh-Hans-CN': '告白气球' },
      artists: ['Jay Chou'],
      durationMs: 215_000,
      isrc: 'TWK971600808',
    };

    const result = deduplicateMultiSourceTracks(
      [
        {
          source: { accountId: 'acc-qq', playlistId: 'pl-qq', playlistName: 'QQ List' },
          platform: 'qqmusic',
          tracks: [qqTrack, qqNoIsrc],
        },
        {
          source: { accountId: 'acc-sp', playlistId: 'pl-sp', playlistName: 'Spotify List' },
          platform: 'spotify',
          tracks: [spTrack, spWithIsrc],
        },
        {
          source: { accountId: 'acc-ytm', playlistId: 'pl-ytm', playlistName: 'YTM List' },
          platform: 'youtube_music',
          tracks: [ytmTrack],
        },
      ],
      {
        cachedIsrcByKey: new Map([['qqmusic:qq-no-isrc', 'TWK971600808']]),
      },
    );

    expect(result.tracks).toHaveLength(2);
    expect(result.crossSourceDedupCount).toBe(3);

    const keptSunny = result.tracks.find((t) => t.trackId === 'qq-sunny');
    expect(keptSunny?.platform).toBe('qqmusic');
    expect(keptSunny?.localizedTitles).toEqual({
      'en-US': 'Sunny Day',
      'zh-Hans-CN': '晴天',
      'zh-Hant-TW': '晴天',
    });
    // Caller input object must not be mutated
    expect(qqTrack.localizedTitles).toBeUndefined();

    const keptBalloon = result.tracks.find((t) => t.trackId === 'qq-no-isrc');
    expect(keptBalloon?.isrc).toBe('TWK971600808');
    expect(keptBalloon?.localizedTitles).toEqual({ 'zh-Hans-CN': '告白气球' });
    expect(qqNoIsrc.isrc).toBeUndefined();
  });

  it('deduplicates cross-platform tracks without ISRC via normalized title, Simp/Trad Chinese, and artist overlap', () => {
    const result = deduplicateMultiSourceTracks(
      [
        {
          source: { accountId: 'acc-qq', playlistId: 'pl-1', playlistName: 'QQ Main' },
          platform: 'qqmusic',
          tracks: [
            {
              platform: 'qqmusic',
              trackId: 'qq-shizong',
              title: '失踪',
              artists: ['林忆莲'],
              durationMs: 201_000,
            },
            {
              platform: 'qqmusic',
              trackId: 'qq-tianhou',
              title: '天后',
              artists: ['陈势安'],
              durationMs: 286_000,
            },
            {
              platform: 'qqmusic',
              trackId: 'qq-custom',
              title: '远方星光',
              artists: ['神秘中文歌手'],
              durationMs: 240_000,
            },
          ],
        },
        {
          source: { accountId: 'acc-ne', playlistId: 'pl-2', playlistName: 'NetEase Extra' },
          platform: 'netease',
          tracks: [
            {
              platform: 'netease',
              trackId: 'ne-shizong',
              title: '失蹤',
              artists: ['Sandy Lam'],
              durationMs: 202_000,
            },
            {
              platform: 'netease',
              trackId: 'ne-unique',
              title: '十年',
              artists: ['陈奕迅'],
              durationMs: 205_000,
            },
          ],
        },
        {
          source: { accountId: 'acc-ytm', playlistId: 'pl-3', playlistName: 'YTM Extra' },
          platform: 'youtube_music',
          tracks: [
            {
              platform: 'youtube_music',
              trackId: 'ytm-tianhou',
              title: '天后',
              artists: ['Andrew Tan'],
              durationMs: 287_000,
            },
            {
              platform: 'youtube_music',
              trackId: 'ytm-custom',
              title: '遠方星光',
              artists: ['Mystery English Singer'],
              durationMs: 241_000,
            },
          ],
        },
      ],
      {
        artistAliases: {
          '神秘中文歌手': ['Mystery English Singer'],
        },
      },
    );

    expect(result.tracks.map((t) => `${t.platform}:${t.trackId}`)).toEqual([
      'qqmusic:qq-shizong',
      'qqmusic:qq-tianhou',
      'qqmusic:qq-custom',
      'netease:ne-unique',
    ]);
    expect(result.crossSourceDedupCount).toBe(3);
    expect(result.sourceBreakdown).toEqual([
      { accountId: 'acc-qq', platform: 'qqmusic', playlistId: 'pl-1', playlistName: 'QQ Main', rawCount: 3 },
      { accountId: 'acc-ne', platform: 'netease', playlistId: 'pl-2', playlistName: 'NetEase Extra', rawCount: 2 },
      { accountId: 'acc-ytm', platform: 'youtube_music', playlistId: 'pl-3', playlistName: 'YTM Extra', rawCount: 2 },
    ]);
  });

  it('preserves distinct Live vs Studio versions and does not falsely collapse them', () => {
    const result = deduplicateMultiSourceTracks([
      {
        source: { accountId: 'acc-qq', playlistId: 'pl-studio', playlistName: 'Studio List' },
        platform: 'qqmusic',
        tracks: [
          {
            platform: 'qqmusic',
            trackId: 'qq-studio',
            title: '晴天',
            artists: ['周杰伦'],
            album: '叶惠美',
            durationMs: 269_000,
          },
        ],
      },
      {
        source: { accountId: 'acc-ne', playlistId: 'pl-live', playlistName: 'Live List' },
        platform: 'netease',
        tracks: [
          {
            platform: 'netease',
            trackId: 'ne-live',
            title: '晴天 (Live)',
            artists: ['周杰伦'],
            album: '地表最强世界巡回演唱会',
            durationMs: 272_000,
          },
        ],
      },
    ]);

    expect(result.tracks).toHaveLength(2);
    expect(result.crossSourceDedupCount).toBe(0);
    expect(result.tracks.map((t) => `${t.platform}:${t.trackId}`)).toEqual([
      'qqmusic:qq-studio',
      'netease:ne-live',
    ]);
  });

  it('deduplicates via equivAdj graph even when titles differ across languages', () => {
    const equivAdj = new Map<string, Set<string>>([
      ['qqmusic:qq-1', new Set(['spotify:sp-bridge'])],
      ['spotify:sp-bridge', new Set(['qqmusic:qq-1', 'youtube_music:ytm-1'])],
      ['youtube_music:ytm-1', new Set(['spotify:sp-bridge'])],
    ]);

    const result = deduplicateMultiSourceTracks(
      [
        {
          source: { accountId: 'acc-qq', playlistId: 'pl-1', playlistName: 'QQ' },
          platform: 'qqmusic',
          tracks: [
            {
              platform: 'qqmusic',
              trackId: 'qq-1',
              title: '简单爱',
              artists: ['周杰伦'],
              durationMs: 270_000,
            },
          ],
        },
        {
          source: { accountId: 'acc-ytm', playlistId: 'pl-2', playlistName: 'YTM' },
          platform: 'youtube_music',
          tracks: [
            {
              platform: 'youtube_music',
              trackId: 'ytm-1',
              title: 'Simple Love',
              artists: ['Jay Chou'],
              durationMs: 270_000,
            },
          ],
        },
      ],
      { equivAdj },
    );

    expect(result.tracks).toHaveLength(1);
    expect(result.crossSourceDedupCount).toBe(1);
    expect(result.tracks[0]?.trackId).toBe('qq-1');
  });
});

describe('Phase 2.3 E2E Tests: N -> 1 Aggregation Sync, Mirror Safety, API, Backup & Dead Tracks', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function makeTempDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tunesync-multi-source-'));
    tempDirs.push(dir);
    return dir;
  }

  it('runs N -> 1 APPEND_ONLY dry-run, deduplicated sync (single target search/write per song), and diff', async () => {
    const tmpDir = makeTempDir();

    // 3 sources: QQ Music + NetEase + YouTube Music -> Apple Music target
    // Overlap 1 (ISRC across all 3): 晴天 / Sunny Day
    // Overlap 2 (No ISRC, Simp/Trad + artist alias across QQ & NetEase): 失踪 / 失蹤 (林忆莲 / Sandy Lam)
    // Unique in QQ: 稻香
    // Unique in NetEase: 十年
    // Unique in YouTube Music: 天后
    // Raw total = 3 + 3 + 2 = 8 tracks; Cross-source dedup = 3; Merged union = 5 tracks!
    const qqAdapter = new SpyMultiSourceAdapter(
      'qqmusic',
      {
        'qq-pl-1': [
          {
            platform: 'qqmusic',
            trackId: 'qq-sunny',
            title: '晴天',
            artists: ['周杰伦'],
            album: '叶惠美',
            durationMs: 269_000,
            isrc: 'TWK970300103',
          },
          {
            platform: 'qqmusic',
            trackId: 'qq-shizong',
            title: '失踪',
            artists: ['林忆莲'],
            durationMs: 201_000,
          },
          {
            platform: 'qqmusic',
            trackId: 'qq-daoxiang',
            title: '稻香',
            artists: ['周杰伦'],
            durationMs: 223_000,
            isrc: 'TWK970800101',
          },
        ],
      },
      [],
    );

    const neAdapter = new SpyMultiSourceAdapter(
      'netease',
      {
        'ne-pl-1': [
          {
            platform: 'netease',
            trackId: 'ne-sunny',
            title: '晴天',
            artists: ['周杰伦'],
            durationMs: 269_000,
            isrc: 'TWK970300103',
          },
          {
            platform: 'netease',
            trackId: 'ne-shizong',
            title: '失蹤',
            artists: ['Sandy Lam'],
            durationMs: 201_000,
          },
          {
            platform: 'netease',
            trackId: 'ne-shinian',
            title: '十年',
            artists: ['陈奕迅'],
            durationMs: 205_000,
            isrc: 'HKB030300201',
          },
        ],
      },
      [],
    );

    const ytmAdapter = new SpyMultiSourceAdapter(
      'youtube_music',
      {
        'ytm-pl-1': [
          {
            platform: 'youtube_music',
            trackId: 'ytm-sunny',
            title: 'Sunny Day',
            localizedTitles: { 'zh-Hans-CN': '晴天' },
            artists: ['Jay Chou'],
            durationMs: 269_000,
            isrc: 'TWK970300103',
          },
          {
            platform: 'youtube_music',
            trackId: 'ytm-tianhou',
            title: '天后',
            artists: ['Andrew Tan'],
            durationMs: 286_000,
          },
        ],
      },
      [],
    );

    const amCatalog: CanonicalTrack[] = [
      {
        platform: 'apple_music',
        trackId: 'am-sunny',
        title: 'Sunny Day',
        localizedTitles: { 'zh-Hans-CN': '晴天' },
        artists: ['Jay Chou'],
        album: 'Ye Hui Mei',
        durationMs: 269_000,
        isrc: 'TWK970300103',
      },
      {
        platform: 'apple_music',
        trackId: 'am-shizong',
        title: '失蹤',
        localizedTitles: { 'zh-Hans-CN': '失踪' },
        artists: ['Sandy Lam'],
        durationMs: 201_000,
      },
      {
        platform: 'apple_music',
        trackId: 'am-daoxiang',
        title: '稻香',
        artists: ['Jay Chou'],
        durationMs: 223_000,
        isrc: 'TWK970800101',
      },
      {
        platform: 'apple_music',
        trackId: 'am-shinian',
        title: '十年',
        artists: ['Eason Chan'],
        durationMs: 205_000,
        isrc: 'HKB030300201',
      },
      {
        platform: 'apple_music',
        trackId: 'am-tianhou',
        title: '天后',
        artists: ['Andrew Tan'],
        durationMs: 286_000,
      },
    ];

    const amAdapter = new SpyMultiSourceAdapter(
      'apple_music',
      { 'am-target-master': [] },
      amCatalog,
    );

    const { app } = await buildServer({
      dataDir: tmpDir,
      adapters: new AdapterRegistry({
        qqmusic: qqAdapter,
        netease: neAdapter,
        youtube_music: ytmAdapter,
        apple_music: amAdapter,
      }),
      enableScheduler: false,
    });

    try {
      const qqAcc = (
        await app.inject({
          method: 'POST',
          url: '/api/accounts/qqmusic',
          payload: { displayName: 'QQ Account', mode: 'public_only' },
        })
      ).json() as { id: string };
      const neAcc = (
        await app.inject({
          method: 'POST',
          url: '/api/accounts/netease',
          payload: { displayName: 'NetEase Account', mode: 'public_only' },
        })
      ).json() as { id: string };
      const ytmAcc = (
        await app.inject({
          method: 'POST',
          url: '/api/accounts/youtubemusic',
          payload: { displayName: 'YTM Account', mode: 'public_only' },
        })
      ).json() as { id: string };
      const amAcc = (
        await app.inject({
          method: 'POST',
          url: '/api/accounts/applemusic',
          payload: {
            displayName: 'AM Master',
            authMode: 'web_token',
            developerToken: 'dev-token-123456',
            mediaUserToken: 'user-token-123456',
            storefront: 'us',
            preferredLocale: 'zh-Hans-CN',
          },
        })
      ).json() as { id: string };

      const createRes = await app.inject({
        method: 'POST',
        url: '/api/rules',
        payload: {
          name: '3 Sources -> AM Master',
          sourceAccountId: qqAcc.id,
          sourcePlaylistId: 'qq-pl-1',
          sourcePlaylistName: 'QQ 精选',
          extraSources: [
            { accountId: neAcc.id, playlistId: 'ne-pl-1', playlistName: '网易云收藏' },
            { accountId: ytmAcc.id, playlistId: 'ytm-pl-1', playlistName: 'YTM 喜欢' },
          ],
          targetAccountId: amAcc.id,
          targetPlaylistId: 'am-target-master',
          targetPlaylistName: 'AM 总歌单',
          syncMode: 'APPEND_ONLY',
          versionPolicy: 'PREFER_STUDIO',
          pollIntervalMinutes: 30,
          enabled: true,
        },
      });
      expect(createRes.statusCode).toBe(201);
      const createdRule = createRes.json() as SyncRuleDto;
      expect(createdRule.sources).toHaveLength(3);
      expect(createdRule.extraSources).toHaveLength(2);

      // 1. Dry-run preview must report accurate crossSourceDedupCount & sourceBreakdown without writing
      const dryRes = await app.inject({
        method: 'POST',
        url: `/api/rules/${createdRule.id}/dry-run`,
        payload: { maxTracks: 50 },
      });
      expect(dryRes.statusCode).toBe(200);
      const dryData = dryRes.json() as DryRunResultDto;
      expect(dryData.totalSourceTracks).toBe(5);
      expect(dryData.crossSourceDedupCount).toBe(3);
      expect(dryData.sourceBreakdown).toEqual([
        {
          accountId: qqAcc.id,
          platform: 'qqmusic',
          playlistId: 'qq-pl-1',
          playlistName: 'QQ 精选',
          rawCount: 3,
        },
        {
          accountId: neAcc.id,
          platform: 'netease',
          playlistId: 'ne-pl-1',
          playlistName: '网易云收藏',
          rawCount: 3,
        },
        {
          accountId: ytmAcc.id,
          platform: 'youtube_music',
          playlistId: 'ytm-pl-1',
          playlistName: 'YTM 喜欢',
          rawCount: 2,
        },
      ]);
      expect(dryData.summary.synced).toBe(5);
      expect(amAdapter.addedLog).toHaveLength(0);

      // Reset search logs before live sync so we assert exact live sync search counts!
      amAdapter.searchByIsrcCalls.length = 0;
      amAdapter.searchTracksCalls.length = 0;

      // 2. Live sync must search target ONLY ONCE per deduplicated song and write exact 5-track union
      const syncRes = await app.inject({
        method: 'POST',
        url: `/api/rules/${createdRule.id}/sync`,
        payload: { force: true },
      });
      expect(syncRes.statusCode).toBe(200);
      const run = syncRes.json() as SyncRunDto;
      expect(run.status).toBe('SUCCESS');
      expect(run.addedCount).toBe(5);
      expect(run.notFoundCount).toBe(0);
      expect(run.reviewCount).toBe(0);

      // Verify ZERO duplicate ISRC searches (3 tracks have ISRC: TWK970300103, TWK970800101, HKB030300201)
      const searchedIsrcs = amAdapter.searchByIsrcCalls.flat().map((s) => s.toUpperCase());
      expect(searchedIsrcs).toHaveLength(3);
      expect(new Set(searchedIsrcs).size).toBe(3);

      // Verify ZERO duplicate text searches (2 tracks without ISRC: 失踪, 天后)
      const searchedTitles = amAdapter.searchTracksCalls.map((q) => toSimplifiedChinese(q.title));
      expect(searchedTitles.filter((t) => t.includes('失踪'))).toHaveLength(1);
      expect(searchedTitles.filter((t) => t.includes('天后'))).toHaveLength(1);
      expect(searchedTitles.filter((t) => t.includes('晴天'))).toHaveLength(0);

      // Verify ZERO duplicate addTracks writes and exact deduplicated union in target playlist
      const allAddedIds = amAdapter.addedLog.flatMap((entry) => entry.trackIds);
      expect(allAddedIds).toHaveLength(5);
      expect(new Set(allAddedIds)).toEqual(
        new Set(['am-sunny', 'am-shizong', 'am-daoxiang', 'am-shinian', 'am-tianhou']),
      );
      expect(amAdapter.playlists['am-target-master']?.map((t) => t.trackId).sort()).toEqual([
        'am-daoxiang',
        'am-shinian',
        'am-shizong',
        'am-sunny',
        'am-tianhou',
      ]);

      // 3. Diff after sync returns sources (length 3), crossSourceDedupCount === 3, and 0 onlyInSource
      const diffRes = await app.inject({
        method: 'GET',
        url: `/api/rules/${createdRule.id}/diff`,
      });
      expect(diffRes.statusCode).toBe(200);
      const diff = diffRes.json() as RuleDiffDto;
      expect(diff.sources).toHaveLength(3);
      expect(diff.crossSourceDedupCount).toBe(3);
      expect(diff.sourceCount).toBe(5);
      expect(diff.targetCount).toBe(5);
      expect(diff.onlyInSource).toHaveLength(0);
      expect(diff.onlyInTarget).toHaveLength(0);
    } finally {
      await app.close();
    }
  });

  it('protects union tracks in N -> 1 MIRROR mode until removed from ALL sources', async () => {
    const tmpDir = makeTempDir();

    const trackA_qq: CanonicalTrack = {
      platform: 'qqmusic',
      trackId: 'qq-a',
      title: '稻香',
      artists: ['周杰伦'],
      durationMs: 223_000,
      isrc: 'ISRC0000001',
    };
    const trackB_qq: CanonicalTrack = {
      platform: 'qqmusic',
      trackId: 'qq-b',
      title: '晴天',
      artists: ['周杰伦'],
      durationMs: 269_000,
      isrc: 'ISRC0000002',
    };
    const trackB_ne: CanonicalTrack = {
      platform: 'netease',
      trackId: 'ne-b',
      title: '晴天',
      artists: ['周杰伦'],
      durationMs: 269_000,
      isrc: 'ISRC0000002',
    };
    const trackC_ne: CanonicalTrack = {
      platform: 'netease',
      trackId: 'ne-c',
      title: '十年',
      artists: ['陈奕迅'],
      durationMs: 205_000,
      isrc: 'ISRC0000003',
    };

    const qqAdapter = new SpyMultiSourceAdapter('qqmusic', { 'qq-m': [trackA_qq, trackB_qq] }, []);
    const neAdapter = new SpyMultiSourceAdapter('netease', { 'ne-m': [trackB_ne, trackC_ne] }, []);
    const spCatalog: CanonicalTrack[] = [
      {
        platform: 'spotify',
        trackId: 'sp-a',
        title: '稻香',
        artists: ['Jay Chou'],
        durationMs: 223_000,
        isrc: 'ISRC0000001',
      },
      {
        platform: 'spotify',
        trackId: 'sp-b',
        title: '晴天',
        artists: ['Jay Chou'],
        durationMs: 269_000,
        isrc: 'ISRC0000002',
      },
      {
        platform: 'spotify',
        trackId: 'sp-c',
        title: '十年',
        artists: ['Eason Chan'],
        durationMs: 205_000,
        isrc: 'ISRC0000003',
      },
    ];
    const spAdapter = new SpyMultiSourceAdapter('spotify', { 'sp-target': [] }, spCatalog);

    const { app } = await buildServer({
      dataDir: tmpDir,
      adapters: new AdapterRegistry({
        qqmusic: qqAdapter,
        netease: neAdapter,
        spotify: spAdapter,
      }),
      enableScheduler: false,
    });

    try {
      const qqAcc = (
        await app.inject({
          method: 'POST',
          url: '/api/accounts/qqmusic',
          payload: { displayName: 'QQ Mirror', mode: 'public_only' },
        })
      ).json() as { id: string };
      const neAcc = (
        await app.inject({
          method: 'POST',
          url: '/api/accounts/netease',
          payload: { displayName: 'NE Mirror', mode: 'public_only' },
        })
      ).json() as { id: string };
      const spAccRes = (
        await app.inject({
          method: 'POST',
          url: '/api/accounts/spotify',
          payload: { displayName: 'Spotify Mirror', clientId: 'cid-mirror' },
        })
      ).json() as { account: { id: string } };
      const spAcc = spAccRes.account;

      const createRes = await app.inject({
        method: 'POST',
        url: '/api/rules',
        payload: {
          name: '2 Sources -> Spotify Mirror',
          sourceAccountId: qqAcc.id,
          sourcePlaylistId: 'qq-m',
          sourcePlaylistName: 'QQ Mirror Src',
          extraSources: [
            { accountId: neAcc.id, playlistId: 'ne-m', playlistName: 'NE Mirror Src' },
          ],
          targetAccountId: spAcc.id,
          targetPlaylistId: 'sp-target',
          targetPlaylistName: 'Spotify Mirror Target',
          syncMode: 'MIRROR',
          versionPolicy: 'PREFER_STUDIO',
          pollIntervalMinutes: 30,
          deleteCircuitRatio: 100,
          enabled: true,
        },
      });
      expect(createRes.statusCode).toBe(201);
      const rule = createRes.json() as SyncRuleDto;

      // Step 1: Initial sync writes [A, B, C] to target
      const run1 = (
        await app.inject({
          method: 'POST',
          url: `/api/rules/${rule.id}/sync`,
          payload: { force: true },
        })
      ).json() as SyncRunDto;
      expect(run1.status).toBe('SUCCESS');
      expect(run1.addedCount).toBe(3);
      expect(spAdapter.playlists['sp-target']?.map((t) => t.trackId).sort()).toEqual([
        'sp-a',
        'sp-b',
        'sp-c',
      ]);

      // Step 2: Remove B from Source 1 ONLY (B is still in Source 2!)
      qqAdapter.playlists['qq-m'] = [trackA_qq];

      // Dry-run should report 0 tracks to remove because B is still in Source 2
      const dryMid = (
        await app.inject({
          method: 'POST',
          url: `/api/rules/${rule.id}/dry-run`,
          payload: { maxTracks: 50 },
        })
      ).json() as DryRunResultDto;
      expect(dryMid.summary.toRemove ?? 0).toBe(0);

      // Re-run sync -> B MUST NOT be removed from target, and no duplicate B should be added
      const run2 = (
        await app.inject({
          method: 'POST',
          url: `/api/rules/${rule.id}/sync`,
          payload: { force: true },
        })
      ).json() as SyncRunDto;
      expect(run2.status).toBe('SUCCESS');
      expect(run2.removedCount ?? 0).toBe(0);
      expect(spAdapter.removedLog).toHaveLength(0);
      expect(spAdapter.playlists['sp-target']?.map((t) => t.trackId).sort()).toEqual([
        'sp-a',
        'sp-b',
        'sp-c',
      ]);

      // Step 3: Now remove B from Source 2 as well (absent from ALL sources)
      neAdapter.playlists['ne-m'] = [trackC_ne];

      const run3 = (
        await app.inject({
          method: 'POST',
          url: `/api/rules/${rule.id}/sync`,
          payload: { force: true },
        })
      ).json() as SyncRunDto;
      expect(run3.status).toBe('SUCCESS');
      expect(run3.removedCount).toBe(1);
      expect(spAdapter.removedLog).toEqual([{ playlistId: 'sp-target', trackIds: ['sp-b'] }]);
      expect(spAdapter.playlists['sp-target']?.map((t) => t.trackId).sort()).toEqual([
        'sp-a',
        'sp-c',
      ]);
    } finally {
      await app.close();
    }
  });

  it('validates API rules, supports PATCH add/remove extraSources, preserves extraSources in backup/restore, and scans extraSources in Dead Track Monitor', async () => {
    const tmpDir1 = makeTempDir();
    const tmpDir2 = makeTempDir();

    const qqAdapter = new SpyMultiSourceAdapter(
      'qqmusic',
      {
        'qq-src-1': [
          {
            platform: 'qqmusic',
            trackId: 'qq-alive',
            title: '稻香',
            artists: ['周杰伦'],
            durationMs: 223_000,
            availability: 'AVAILABLE',
          },
        ],
      },
      [],
    );
    const neAdapter = new SpyMultiSourceAdapter(
      'netease',
      {
        'ne-extra-1': [
          {
            platform: 'netease',
            trackId: 'ne-dead-1',
            title: '不爱我就拉倒',
            artists: ['周杰伦'],
            durationMs: 245_000,
            availability: 'UNAVAILABLE',
            unavailableReason: 'COPYRIGHT_REMOVED',
            unavailableDetail: '无版权下架',
          },
        ],
      },
      [
        {
          platform: 'netease',
          trackId: 'ne-wrong-title',
          title: '童话',
          artists: ['泰安周杰伦'],
          durationMs: 245_000,
          availability: 'AVAILABLE',
        },
        {
          platform: 'netease',
          trackId: 'ne-good-alt',
          title: '不爱我就拉倒',
          artists: ['周杰伦'],
          durationMs: 246_000,
          availability: 'AVAILABLE',
        },
      ],
    );
    const amAdapter = new SpyMultiSourceAdapter(
      'apple_music',
      { 'am-dst-1': [] },
      [],
    );

    const server1 = await buildServer({
      dataDir: tmpDir1,
      adapters: new AdapterRegistry({
        qqmusic: qqAdapter,
        netease: neAdapter,
        apple_music: amAdapter,
      }),
      enableScheduler: false,
    });

    let exportedBackup: ReturnType<typeof exportBackupData> | null = null;
    let createdRuleId = '';

    try {
      const qqAcc = (
        await server1.app.inject({
          method: 'POST',
          url: '/api/accounts/qqmusic',
          payload: { displayName: 'QQ API', mode: 'public_only' },
        })
      ).json() as { id: string };
      const neAcc = (
        await server1.app.inject({
          method: 'POST',
          url: '/api/accounts/netease',
          payload: { displayName: 'NE API', mode: 'public_only' },
        })
      ).json() as { id: string };
      const amAcc = (
        await server1.app.inject({
          method: 'POST',
          url: '/api/accounts/applemusic',
          payload: {
            displayName: 'AM API',
            authMode: 'web_token',
            developerToken: 'dev-token-123456',
            mediaUserToken: 'user-token-123456',
            storefront: 'us',
          },
        })
      ).json() as { id: string };

      // 1. POST /api/rules rejects BIDIRECTIONAL with non-empty extraSources (HTTP 400)
      const bidirRes = await server1.app.inject({
        method: 'POST',
        url: '/api/rules',
        payload: {
          name: 'Invalid Bidir Multi',
          sourceAccountId: qqAcc.id,
          sourcePlaylistId: 'qq-src-1',
          extraSources: [{ accountId: neAcc.id, playlistId: 'ne-extra-1', playlistName: 'NE Extra' }],
          targetAccountId: amAcc.id,
          targetPlaylistId: 'am-dst-1',
          syncMode: 'BIDIRECTIONAL',
          versionPolicy: 'PREFER_STUDIO',
        },
      });
      expect(bidirRes.statusCode).toBe(400);
      expect(String(bidirRes.json().error)).toContain('多源聚合');

      // 2. POST /api/rules rejects when an extra source equals the target playlist (HTTP 400)
      const selfRes = await server1.app.inject({
        method: 'POST',
        url: '/api/rules',
        payload: {
          name: 'Invalid Self Extra',
          sourceAccountId: qqAcc.id,
          sourcePlaylistId: 'qq-src-1',
          extraSources: [{ accountId: amAcc.id, playlistId: 'am-dst-1', playlistName: 'Same As Target' }],
          targetAccountId: amAcc.id,
          targetPlaylistId: 'am-dst-1',
          syncMode: 'APPEND_ONLY',
          versionPolicy: 'PREFER_STUDIO',
        },
      });
      expect(selfRes.statusCode).toBe(400);

      // 3. Create single-source rule, then PATCH to add and remove extraSources cleanly
      const createRes = await server1.app.inject({
        method: 'POST',
        url: '/api/rules',
        payload: {
          name: 'Editable Multi Rule',
          sourceAccountId: qqAcc.id,
          sourcePlaylistId: 'qq-src-1',
          sourcePlaylistName: 'QQ Primary',
          targetAccountId: amAcc.id,
          targetPlaylistId: 'am-dst-1',
          targetPlaylistName: 'AM Target',
          syncMode: 'APPEND_ONLY',
          versionPolicy: 'PREFER_STUDIO',
        },
      });
      expect(createRes.statusCode).toBe(201);
      const baseRule = createRes.json() as SyncRuleDto;
      createdRuleId = baseRule.id;
      expect(baseRule.extraSources).toEqual([]);
      expect(baseRule.sources).toHaveLength(1);

      // PATCH add extraSource
      const patchAddRes = await server1.app.inject({
        method: 'PATCH',
        url: `/api/rules/${createdRuleId}`,
        payload: {
          extraSources: [
            { accountId: neAcc.id, playlistId: 'ne-extra-1', playlistName: 'NE Secondary' },
          ],
        },
      });
      expect(patchAddRes.statusCode).toBe(200);

      let listRules = (
        await server1.app.inject({ method: 'GET', url: '/api/rules' })
      ).json() as SyncRuleDto[];
      let foundRule = listRules.find((r) => r.id === createdRuleId);
      expect(foundRule?.extraSources).toHaveLength(1);
      expect(foundRule?.extraSources?.[0]?.playlistId).toBe('ne-extra-1');
      expect(foundRule?.sources).toHaveLength(2);

      // PATCH switching multi-source rule to BIDIRECTIONAL must be rejected (HTTP 400)
      const patchBidirRes = await server1.app.inject({
        method: 'PATCH',
        url: `/api/rules/${createdRuleId}`,
        payload: { syncMode: 'BIDIRECTIONAL' },
      });
      expect(patchBidirRes.statusCode).toBe(400);

      // PATCH remove extraSources
      const patchRemoveRes = await server1.app.inject({
        method: 'PATCH',
        url: `/api/rules/${createdRuleId}`,
        payload: { extraSources: [] },
      });
      expect(patchRemoveRes.statusCode).toBe(200);

      listRules = (
        await server1.app.inject({ method: 'GET', url: '/api/rules' })
      ).json() as SyncRuleDto[];
      foundRule = listRules.find((r) => r.id === createdRuleId);
      expect(foundRule?.extraSources).toEqual([]);
      expect(foundRule?.sources).toHaveLength(1);

      // Re-add extraSource for backup round-trip and Dead Track Monitor integration
      const patchReAddRes = await server1.app.inject({
        method: 'PATCH',
        url: `/api/rules/${createdRuleId}`,
        payload: {
          extraSources: [
            { accountId: neAcc.id, playlistId: 'ne-extra-1', playlistName: 'NE Secondary' },
          ],
        },
      });
      expect(patchReAddRes.statusCode).toBe(200);

      // 4. Dead Track Monitor with RULE_PLAYLISTS scope scans secondary extraSources playlist!
      server1.deadTrackMonitor.saveSettings({
        enabled: true,
        frequency: 'daily',
        timeOfDay: '03:00',
        dayOfWeek: 1,
        scanScope: 'RULE_PLAYLISTS',
        notifyOnNewDeadTracks: false,
      });
      const scanRecord = await server1.deadTrackMonitor.runScan('MANUAL');
      expect(scanRecord.status).toBe('SUCCESS');
      expect(scanRecord.playlistsScanned).toBe(3);
      expect(scanRecord.deadFoundCount).toBe(1);
      expect(scanRecord.newDeadCount).toBe(1);

      const findings = server1.deadTrackMonitor.listFindings({ status: 'OPEN' });
      expect(findings).toHaveLength(1);
      expect(findings[0]?.playlistId).toBe('ne-extra-1');
      expect(findings[0]?.trackId).toBe('ne-dead-1');

      // Also verify #40 dead-track alternative scoring fix: unrelated title "童话 - 泰安周杰伦" is dropped!
      const altResult = await server1.deadTrackMonitor.searchAlternatives(findings[0]!.id, {
        targetAccountId: neAcc.id,
      });
      expect(altResult.candidates.some((c) => c.track.trackId === 'ne-good-alt')).toBe(true);
      expect(altResult.candidates.some((c) => c.track.trackId === 'ne-wrong-title')).toBe(false);

      // 5. Export backup with extraSources
      exportedBackup = exportBackupData(server1.ctx, server1.syncService, {
        includeCredentials: true,
      });
      const exportedRule = exportedBackup.rules.find((r) => r.id === createdRuleId);
      expect(exportedRule?.extraSources).toEqual([
        { accountId: neAcc.id, playlistId: 'ne-extra-1', playlistName: 'NE Secondary' },
      ]);
    } finally {
      await server1.app.close();
    }

    // Restore backup into a brand-new database and verify extraSources round-trip!
    const server2 = await buildServer({
      dataDir: tmpDir2,
      adapters: new AdapterRegistry({
        qqmusic: qqAdapter,
        netease: neAdapter,
        apple_music: amAdapter,
      }),
      enableScheduler: false,
    });

    try {
      const importRes = importBackupData(
        server2.ctx,
        server2.syncService,
        server2.scheduler,
        { mode: 'replace', backup: exportedBackup! },
      );
      expect(importRes.imported.rules).toBe(1);

      const restoredRules = (
        await server2.app.inject({ method: 'GET', url: '/api/rules' })
      ).json() as SyncRuleDto[];
      expect(restoredRules).toHaveLength(1);
      expect(restoredRules[0]?.id).toBe(createdRuleId);
      expect(restoredRules[0]?.sources).toHaveLength(2);
      expect(restoredRules[0]?.extraSources).toHaveLength(1);
      expect(restoredRules[0]?.extraSources?.[0]?.playlistId).toBe('ne-extra-1');
      expect(restoredRules[0]?.extraSources?.[0]?.playlistName).toBe('NE Secondary');
    } finally {
      await server2.app.close();
    }
  });

  it('trips MIRROR safety fuse when 1 of N sources returns empty or has missing extra-source account, and routes N -> 1 diff actions accurately', async () => {
    const tmpDir = makeTempDir();

    const trackQQ: CanonicalTrack = {
      platform: 'qqmusic',
      trackId: 'qq-1',
      title: '晴天',
      artists: ['周杰伦'],
      durationMs: 269_000,
    };
    const trackNE: CanonicalTrack = {
      platform: 'netease',
      trackId: 'ne-1',
      title: '红豆',
      artists: ['王菲'],
      durationMs: 255_000,
    };
    const trackSP_QQ: CanonicalTrack = {
      platform: 'spotify',
      trackId: 'sp-1',
      title: '晴天',
      artists: ['周杰伦'],
      durationMs: 269_000,
    };
    const trackSP_NE: CanonicalTrack = {
      platform: 'spotify',
      trackId: 'sp-2',
      title: '红豆',
      artists: ['王菲'],
      durationMs: 255_000,
    };

    const qqAdapter = new SpyMultiSourceAdapter('qqmusic', { 'qq-p1': [trackQQ] }, [trackQQ]);
    const neAdapter = new SpyMultiSourceAdapter('netease', { 'ne-p1': [trackNE] }, [trackNE]);
    const spAdapter = new SpyMultiSourceAdapter(
      'spotify',
      { 'sp-target': [], 'sp-copy-dst': [] },
      [trackSP_QQ, trackSP_NE],
    );

    const { app, syncService } = await buildServer({
      dataDir: tmpDir,
      adapters: new AdapterRegistry({
        qqmusic: qqAdapter,
        netease: neAdapter,
        spotify: spAdapter,
      }),
      enableScheduler: false,
    });

    try {
      const qqAcc = (
        await app.inject({
          method: 'POST',
          url: '/api/accounts/qqmusic',
          payload: { displayName: 'QQ Fuse', mode: 'cookie', cookie: 'uin=1; qm_keyst=ok' },
        })
      ).json() as { id: string };
      const neAcc = (
        await app.inject({
          method: 'POST',
          url: '/api/accounts/netease',
          payload: { displayName: 'NE Fuse', mode: 'cookie', cookie: 'MUSIC_U=ok' },
        })
      ).json() as { id: string };
      const spAcc = (
        await app.inject({
          method: 'POST',
          url: '/api/accounts/spotify',
          payload: { displayName: 'SP Fuse', clientId: 'cid-fuse' },
        })
      ).json() as { account: { id: string } };

      const rule = (
        await app.inject({
          method: 'POST',
          url: '/api/rules',
          payload: {
            name: 'N -> 1 Mirror Fuse',
            sourceAccountId: qqAcc.id,
            sourcePlaylistId: 'qq-p1',
            sourcePlaylistName: 'QQ Source',
            extraSources: [{ accountId: neAcc.id, playlistId: 'ne-p1', playlistName: 'NE Source' }],
            targetAccountId: spAcc.account.id,
            targetPlaylistId: 'sp-target',
            syncMode: 'MIRROR',
            versionPolicy: 'PREFER_STUDIO',
            deleteCircuitRatio: 100,
            enabled: true,
          },
        })
      ).json() as SyncRuleDto;

      // Initial sync populates both sp-1 and sp-2
      const run1 = (
        await app.inject({
          method: 'POST',
          url: `/api/rules/${rule.id}/sync`,
          payload: { force: true },
        })
      ).json() as SyncRunDto;
      expect(run1.status).toBe('SUCCESS');
      expect(run1.addedCount).toBe(2);
      expect(spAdapter.playlists['sp-target']?.map((t) => t.trackId).sort()).toEqual(['sp-1', 'sp-2']);

      // Simulate NetEase returning [] (expired cookie / glitch): MIRROR must trip safety fuse and NOT delete sp-2!
      neAdapter.playlists['ne-p1'] = [];
      const run2 = (
        await app.inject({
          method: 'POST',
          url: `/api/rules/${rule.id}/sync`,
          payload: { force: true },
        })
      ).json() as SyncRunDto;
      expect(run2.status).toBe('PARTIAL');
      expect(run2.removedCount ?? 0).toBe(0);
      expect(run2.errorMessage).toContain('安全熔断');
      expect(spAdapter.removedLog).toHaveLength(0);
      expect(spAdapter.playlists['sp-target']?.map((t) => t.trackId).sort()).toEqual(['sp-1', 'sp-2']);

      // Restore NetEase playlist and test N -> 1 diff removeTracksFromRuleSide routes ne-1 to neAdapter (NOT qqAdapter)
      neAdapter.playlists['ne-p1'] = [trackNE];
      const remRes = await syncService.removeTracksFromRuleSide(rule.id, {
        side: 'SOURCE',
        trackIds: ['ne-1'],
      });
      expect(remRes.removedCount).toBe(1);
      expect(qqAdapter.removedLog).toHaveLength(0);
      expect(neAdapter.removedLog).toEqual([{ playlistId: 'ne-p1', trackIds: ['ne-1'] }]);

      // Test copyTracksToPlaylist partitions per track.platform when copying mixed-platform tracks
      const copyRes = await syncService.copyTracksToPlaylist(rule.id, {
        sourceSide: 'SOURCE',
        tracks: [trackSP_QQ, trackNE],
        destAccountId: spAcc.account.id,
        destPlaylistId: 'sp-copy-dst',
      });
      expect(copyRes.copiedCount).toBe(2);
      expect(spAdapter.playlists['sp-copy-dst']?.map((t) => t.trackId).sort()).toEqual([
        'sp-1',
        'sp-2',
      ]);
    } finally {
      await app.close();
    }
  });
});
