import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  sanitizePlatformCookie,
  type CanonicalTrack,
  type LibraryAlbumsResponseDto,
  type LibraryArtistsResponseDto,
  type LibraryFiltersDto,
  type LibraryListResponseDto,
} from '@tunesync/shared';
import { buildServer } from './app.js';
import {
  decryptJson,
  encryptJson,
  lyricsCache,
  platformAccounts,
  syncRules,
  syncTrackMappings,
  trackCatalogCache,
} from './db/index.js';
import { exportBackupData, importBackupData } from './core/backup.js';
import {
  classifyDurationBucket,
  inferTrackDecade,
  inferTrackLanguage,
} from './core/library.js';
import { AdapterRegistry } from './adapters/index.js';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tunesync-phase7-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Phase 7.3: Cookie Sanitizer & Credential Minimization', () => {
  it('minimizes cookies across all 5 cookie-based platforms while stripping tracking/unrelated keys', () => {
    const biliRaw =
      "curl 'https://api.bilibili.com/x/web-interface/nav' -H 'cookie: SESSDATA=secret_s; bili_jct=csrf123; DedeUserID=42; buvid3=b3; rpdid=track1; CURRENT_FNVAL=4048; _uuid=u1; PVID=9'";
    const biliRes = sanitizePlatformCookie('bilibili', biliRaw);
    expect(biliRes.bypassed).toBe(false);
    expect(biliRes.keptKeys).toEqual(['SESSDATA', 'bili_jct', 'DedeUserID', 'buvid3']);
    expect(biliRes.strippedKeys).toEqual(['rpdid', 'CURRENT_FNVAL', '_uuid', 'PVID']);
    expect(biliRes.sanitizedCookie).toBe('SESSDATA=secret_s; bili_jct=csrf123; DedeUserID=42; buvid3=b3');

    const ytRaw =
      'SAPISID=s1; __Secure-3PAPISID=p3; SID=sid1; LOGIN_INFO=li1; NID=ads_track; AEC=exp1; 1P_JAR=jar1';
    const ytRes = sanitizePlatformCookie('youtube', ytRaw);
    expect(ytRes.bypassed).toBe(false);
    expect(ytRes.keptKeys).toEqual(['SAPISID', '__Secure-3PAPISID', 'SID', 'LOGIN_INFO']);
    expect(ytRes.strippedKeys).toEqual(['NID', 'AEC', '1P_JAR']);

    const qqRaw = 'uin=o12345; qm_keyst=Q_H_L_123; pgv_pvid=999; ts_uid=888; RK=777';
    const qqRes = sanitizePlatformCookie('qqmusic', qqRaw);
    expect(qqRes.keptKeys).toEqual(['uin', 'qm_keyst']);
    expect(qqRes.strippedKeys).toEqual(['pgv_pvid', 'ts_uid', 'RK']);

    const neRaw = 'MUSIC_U=mu1; __csrf=c1; _ntes_nnid=track; WM_TID=tid1';
    const neRes = sanitizePlatformCookie('netease', neRaw);
    expect(neRes.keptKeys).toEqual(['MUSIC_U', '__csrf']);
    expect(neRes.strippedKeys).toEqual(['_ntes_nnid', 'WM_TID']);

    // Safety fallback: unknown keys never get wiped to empty
    const fallbackRes = sanitizePlatformCookie('bilibili', 'custom_test_key=val1');
    expect(fallbackRes.bypassed).toBe(true);
    expect(fallbackRes.sanitizedCookie).toBe('custom_test_key=val1');
  });

  it('sanitizes cookies before encrypting into SQLite on account connect and returns summary', async () => {
    const dataDir = createTempDir();
    const adapters = new AdapterRegistry();
    const qqAdapter = adapters.get('qqmusic');
    qqAdapter.checkAuthHealth = async () => ({
      status: 'ACTIVE',
      message: 'Connected',
    });
    const server = await buildServer({ dataDir, adapters, enableScheduler: false });
    try {

      const res = await server.app.inject({
        method: 'POST',
        url: '/api/accounts/qqmusic',
        payload: {
          displayName: 'Sanitized QQ',
          mode: 'cookie',
          cookie: 'uin=o10001; qm_keyst=secret_key; pgv_pvid=drop1; ts_uid=drop2; RK=drop3',
        },
      });
      expect(res.statusCode).toBe(201);
      const body = res.json<{
        id: string;
        cookieSanitizeSummary?: {
          keptKeys: string[];
          strippedKeys: string[];
          keptCount: number;
          strippedCount: number;
        };
      }>();
      expect(body.cookieSanitizeSummary?.keptKeys).toEqual(['uin', 'qm_keyst']);
      expect(body.cookieSanitizeSummary?.strippedKeys).toEqual(['pgv_pvid', 'ts_uid', 'RK']);

      const row = server.ctx.db.select().from(platformAccounts).all()[0]!;
      const decrypted = decryptJson<{ cookie?: string }>(row.credentialsEncrypted, dataDir);
      expect(decrypted.cookie).toBe('uin=o10001; qm_keyst=secret_key');
      expect(decrypted.cookie).not.toContain('pgv_pvid');
    } finally {
      await server.app.close();
      server.ctx.sqlite.close();
    }
  });
});

describe('Phase 7.1 & 7.2: Multi-View Library, Facets, Lyrics Search, Tagging & Batch Workbench', () => {
  it('infers track languages, decades, and duration buckets deterministically', () => {
    expect(inferTrackLanguage('晴天', ['周杰伦'], '叶惠美')).toBe('zh');
    expect(inferTrackLanguage('富士山下 (粤语)', ['陈奕迅'])).toBe('yue');
    expect(inferTrackLanguage('夜に駆ける', ['YOASOBI'])).toBe('ja');
    expect(inferTrackLanguage('Dynamite', ['방탄소년단'])).toBe('ko');
    expect(inferTrackLanguage('Chandelier', ['Sia'], '1000 Forms of Fear')).toBe('en');

    expect(inferTrackDecade('2003-07-31')).toBe('2000s');
    expect(inferTrackDecade('1994-06-01')).toBe('1990s');
    expect(inferTrackDecade('2024-02-15')).toBe('2020s');
    expect(inferTrackDecade(undefined, 'Best of 1988')).toBe('1980s');
    expect(inferTrackDecade(undefined, 'No Year')).toBe('unknown');

    expect(classifyDurationBucket(150_000)).toBe('short');
    expect(classifyDurationBucket(240_000)).toBe('medium');
    expect(classifyDurationBucket(360_000)).toBe('long');
  });

  it('supports multi-dimensional Artists/Albums views, lyric full-text search, tagging, auto-tag, add-to-playlist, and backup round-trip', async () => {
    const dataDir = createTempDir();
    const adapters = new AdapterRegistry();
    const server = await buildServer({ dataDir, adapters, enableScheduler: false });
    const now = Date.now();

    try {
      // Seed 2 accounts + 1 sync rule
      server.ctx.db
        .insert(platformAccounts)
        .values([
          {
            id: 'acc-qq',
            platform: 'qqmusic',
            displayName: 'QQ Test',
            authMode: 'cookie',
            credentialsEncrypted: encryptJson({ mode: 'cookie', cookie: 'uin=1; qm_keyst=k' }, dataDir),
            healthStatus: 'ACTIVE',
            createdAt: now,
          },
          {
            id: 'acc-sp',
            platform: 'spotify',
            displayName: 'Spotify Test',
            authMode: 'oauth',
            credentialsEncrypted: encryptJson(
              { accessToken: 'tok', clientId: 'cid', redirectUri: 'http://127.0.0.1:3000/cb' },
              dataDir,
            ),
            healthStatus: 'ACTIVE',
            createdAt: now,
          },
        ])
        .run();

      server.ctx.db
        .insert(syncRules)
        .values({
          id: 'rule-1',
          name: 'QQ -> Spotify',
          sourceAccountId: 'acc-qq',
          sourcePlaylistId: 'pl-src',
          sourcePlaylistName: 'Favorites',
          targetAccountId: 'acc-sp',
          targetPlaylistId: 'pl-tgt',
          targetPlaylistName: 'Synced Favorites',
          syncMode: 'APPEND_ONLY',
          versionPolicy: 'PREFER_STUDIO',
          pollIntervalMinutes: 30,
          enabled: true,
          createdAt: now,
        })
        .run();

      // Seed 3 distinct tracks across languages & decades
      server.ctx.db
        .insert(trackCatalogCache)
        .values([
          {
            cacheKey: 'qqmusic:t1',
            platform: 'qqmusic',
            trackId: 't1',
            title: '晴天',
            artistsJson: JSON.stringify(['周杰伦']),
            album: '叶惠美',
            releaseDate: '2003-07-31',
            durationMs: 269_000,
            versionType: 'STUDIO',
            classifierSource: 'RULE',
            versionConfidence: 0.95,
            updatedAt: now,
          },
          {
            cacheKey: 'spotify:sp-t1',
            platform: 'spotify',
            trackId: 'sp-t1',
            title: '晴天',
            artistsJson: JSON.stringify(['Jay Chou']),
            album: '叶惠美',
            releaseDate: '2003-07-31',
            durationMs: 269_000,
            versionType: 'STUDIO',
            classifierSource: 'RULE',
            versionConfidence: 0.95,
            updatedAt: now,
          },
          {
            cacheKey: 'qqmusic:t2',
            platform: 'qqmusic',
            trackId: 't2',
            title: '夜に駆ける (Live)',
            artistsJson: JSON.stringify(['YOASOBI']),
            album: 'THE BOOK',
            releaseDate: '2021-01-06',
            durationMs: 261_000,
            versionType: 'LIVE',
            classifierSource: 'RULE',
            versionConfidence: 0.92,
            updatedAt: now - 1000,
          },
          {
            cacheKey: 'qqmusic:t3',
            platform: 'qqmusic',
            trackId: 't3',
            title: 'Chandelier',
            artistsJson: JSON.stringify(['Sia']),
            album: '1000 Forms of Fear',
            releaseDate: '2014-07-04',
            durationMs: 216_000,
            versionType: 'STUDIO',
            classifierSource: 'RULE',
            versionConfidence: 0.95,
            updatedAt: now - 2000,
          },
        ])
        .run();

      server.ctx.db
        .insert(syncTrackMappings)
        .values([
          {
            id: 'm1',
            ruleId: 'rule-1',
            sourceTrackKey: 'qqmusic:t1',
            targetTrackKey: 'spotify:sp-t1',
            direction: 'FORWARD',
            status: 'SYNCED',
            matchScore: 0.99,
            lastSyncedAt: now,
          },
          {
            id: 'm2',
            ruleId: 'rule-1',
            sourceTrackKey: 'qqmusic:t2',
            targetTrackKey: null,
            direction: 'FORWARD',
            status: 'NOT_FOUND',
            matchScore: 0,
            lastSyncedAt: now,
          },
          {
            id: 'm3',
            ruleId: 'rule-1',
            sourceTrackKey: 'qqmusic:t3',
            targetTrackKey: null,
            direction: 'FORWARD',
            status: 'NOT_FOUND',
            matchScore: 0,
            lastSyncedAt: now,
          },
        ])
        .run();

      // Seed cached lyrics for t1 so lyrics full-text search hits
      server.ctx.db
        .insert(lyricsCache)
        .values({
          cacheKey: 'qqmusic:t1',
          source: 'QQMUSIC',
          instrumental: false,
          syncedLyrics: '[00:28.50]故事的小黄花\n[00:32.00]从出生那年就飘着',
          plainLyrics: '故事的小黄花\n从出生那年就飘着',
          translatedLyrics: null,
          updatedAt: now,
        })
        .run();

      // 1) Lyrics full-text search
      const lyricSearchRes = await server.app.inject({
        method: 'GET',
        url: `/api/library/tracks?q=${encodeURIComponent('小黄花')}&searchLyrics=true`,
      });
      expect(lyricSearchRes.statusCode).toBe(200);
      const lyricList = lyricSearchRes.json<LibraryListResponseDto>();
      expect(lyricList.total).toBe(1);
      expect(lyricList.items[0]?.title).toBe('晴天');
      expect(lyricList.items[0]?.matchedLyricSnippet).toContain('故事的小黄花');

      // 2) Coverage & Language & Decade filters
      const multiRes = await server.app.inject({
        method: 'GET',
        url: '/api/library/tracks?coverage=multi',
      });
      expect(multiRes.json<LibraryListResponseDto>().total).toBe(1);

      const missingRes = await server.app.inject({
        method: 'GET',
        url: '/api/library/tracks?coverage=missing_target&language=ja',
      });
      const missingData = missingRes.json<LibraryListResponseDto>();
      expect(missingData.items.map((x) => x.trackId)).toEqual(['t2']);

      // 3) Artists & Albums multi-dimensional endpoints
      const artistsRes = await server.app.inject({
        method: 'GET',
        url: '/api/library/artists?sort=tracks',
      });
      expect(artistsRes.statusCode).toBe(200);
      const artistsData = artistsRes.json<LibraryArtistsResponseDto>();
      expect(artistsData.total).toBeGreaterThanOrEqual(3);
      expect(artistsData.items.some((a) => a.artist === 'YOASOBI' && a.trackCount === 1)).toBe(true);

      const albumsRes = await server.app.inject({
        method: 'GET',
        url: '/api/library/albums?decade=2000s',
      });
      expect(albumsRes.statusCode).toBe(200);
      const albumsData = albumsRes.json<LibraryAlbumsResponseDto>();
      expect(albumsData.total).toBe(1);
      expect(albumsData.items[0]?.album).toBe('叶惠美');

      // 4) Batch organize: tags + star + archive + unarchive
      const tagRes = await server.app.inject({
        method: 'POST',
        url: '/api/library/tracks/organize',
        payload: {
          cacheKeys: ['qqmusic:t1', 'qqmusic:t2'],
          action: 'add_tags',
          tags: ['深夜', '通勤'],
        },
      });
      expect(tagRes.statusCode).toBe(200);
      expect(tagRes.json<{ updatedCount: number }>().updatedCount).toBe(2);

      await server.app.inject({
        method: 'POST',
        url: '/api/library/tracks/organize',
        payload: { cacheKeys: ['qqmusic:t1'], action: 'star' },
      });
      await server.app.inject({
        method: 'POST',
        url: '/api/library/tracks/organize',
        payload: { cacheKeys: ['qqmusic:t3'], action: 'archive' },
      });

      const filtersRes = await server.app.inject({ method: 'GET', url: '/api/library/filters' });
      const filters = filtersRes.json<LibraryFiltersDto>();
      expect(filters.starredCount).toBe(1);
      expect(filters.archivedCount).toBe(1);
      expect(filters.totalTracks).toBe(2); // t3 hidden by default
      expect(filters.tags.some((t) => t.tag === '深夜' && t.count === 2)).toBe(true);

      // 5) Auto-tag deterministic rules on t2
      const autoTagRes = await server.app.inject({
        method: 'POST',
        url: '/api/library/tracks/auto-tag',
        payload: { cacheKeys: ['qqmusic:t2'], useAi: false },
      });
      expect(autoTagRes.statusCode).toBe(200);
      const autoTagBody = autoTagRes.json<{ taggedCount: number; tagsAdded: string[] }>();
      expect(autoTagBody.taggedCount).toBe(1);
      expect(autoTagBody.tagsAdded).toEqual(expect.arrayContaining(['日语', '20年代', 'Live 现场']));

      // 6) Batch Add-to-Playlist (t1 already mapped to spotify:sp-t1; mock addTracks)
      const addedTrackIds: string[] = [];
      const spAdapter = adapters.get('spotify');
      spAdapter.getPlaylistTracks = async () => [] as CanonicalTrack[];
      spAdapter.addTracks = async (_acc, _plId, ids) => {
        addedTrackIds.push(...ids);
      };

      const addPlRes = await server.app.inject({
        method: 'POST',
        url: '/api/library/tracks/add-to-playlist',
        payload: {
          cacheKeys: ['qqmusic:t1'],
          targetAccountId: 'acc-sp',
          targetPlaylistId: 'pl-custom',
        },
      });
      expect(addPlRes.statusCode).toBe(200);
      expect(addPlRes.json<{ addedCount: number }>().addedCount).toBe(1);
      expect(addedTrackIds).toEqual(['sp-t1']);

      // 7) Backup export/import preserves libraryTrackAnnotations
      const exported = exportBackupData(server.ctx, server.syncService, {
        includeCredentials: false,
      });
      expect((exported.libraryTrackAnnotations ?? []).length).toBeGreaterThanOrEqual(2);

      const importDir = createTempDir();
      const server2 = await buildServer({ dataDir: importDir, enableScheduler: false });
      try {
        importBackupData(server2.ctx, server2.syncService, server2.scheduler, {
          backup: exported,
          mode: 'replace',
        });
        const restoredFilters = await server2.app.inject({
          method: 'GET',
          url: '/api/library/filters',
        });
        const rf = restoredFilters.json<LibraryFiltersDto>();
        expect(rf.starredCount).toBe(1);
        expect(rf.archivedCount).toBe(1);
        expect(rf.tags.some((t) => t.tag === '深夜')).toBe(true);
      } finally {
        await server2.app.close();
        server2.ctx.sqlite.close();
      }
    } finally {
      await server.app.close();
      server.ctx.sqlite.close();
    }
  });
});
