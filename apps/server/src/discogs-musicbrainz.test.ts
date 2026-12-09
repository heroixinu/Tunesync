import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import type {
  CanonicalTrack,
  DiscogsFolderDto,
  DiscogsSettingsDto,
  MusicBrainzSettings,
  MusicBrainzTestResultDto,
  Platform,
  PlaylistSummary,
  TransferMatchResultDto,
  TransferParseResultDto,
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
import {
  clearMusicBrainzCache,
  lookupMusicBrainzRecording,
  testMusicBrainzConnection,
} from './core/classifier/musicbrainz.js';
import {
  DiscogsError,
  extractDiscogsId,
  listDiscogsFolders,
  parseDiscogsDurationToMs,
  parseDiscogsSource,
  stripDiscogsArtistSuffix,
} from './core/discogs.js';
import { appSettings, trackCatalogCache } from './db/index.js';

// =============================================================================
// Shared Cleanup, Env Isolation & Local Mock HTTP Server Helpers
// =============================================================================

const ORIGINAL_ENV = {
  MUSICBRAINZ_API_BASE: process.env.MUSICBRAINZ_API_BASE,
  DISCOGS_API_BASE: process.env.DISCOGS_API_BASE,
};

function restoreEnv(): void {
  for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
}

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()!;
    await fn();
  }
  clearMusicBrainzCache();
  restoreEnv();
});

afterAll(() => {
  clearMusicBrainzCache();
  restoreEnv();
});

async function listenLocalServer(server: http.Server): Promise<string> {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  const addr = server.address() as AddressInfo;
  cleanups.push(
    () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  );
  return `http://127.0.0.1:${addr.port}`;
}

function createTempDataDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  cleanups.push(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

// =============================================================================
// Mock Target Adapter for Transfer Matching E2E
// =============================================================================

class MockTargetAdapter implements MusicPlatformAdapter<PlatformCredentials> {
  readonly searchByIsrcCalls: string[][] = [];
  readonly searchTracksCalls: SearchQuery[] = [];

  constructor(
    readonly platform: Platform,
    readonly catalog: CanonicalTrack[],
    readonly playlists: Record<string, CanonicalTrack[]> = {},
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
    return [];
  }

  async addTracks(): Promise<void> {}
  async removeTracks(): Promise<void> {}
  async createPlaylist(
    _acc: AccountContext,
    params: { name: string; description?: string; isPublic?: boolean },
  ): Promise<PlaylistSummary> {
    return { id: 'created-1', name: params.name, trackCount: 0, editable: true };
  }
}

// =============================================================================
// Mock MusicBrainz WS/2 HTTP Server
// =============================================================================

interface MockMbRecording {
  id: string;
  title: string;
  length?: number;
  disambiguation?: string;
  isrcs?: string[];
  'first-release-date'?: string;
  'artist-credit': Array<{ name: string; artist?: { name: string } }>;
  releases?: Array<{
    title?: string;
    date?: string;
    'release-group'?: {
      'primary-type'?: string;
      'secondary-types'?: string[];
    };
  }>;
  tags?: Array<{ name: string; count?: number }>;
}

interface MockMusicBrainzServer {
  baseUrl: string;
  hitCount: number;
  requests: Array<{ url: string; userAgent?: string }>;
  forceStatus: number | null;
  handler: (query: string) => MockMbRecording[];
}

async function startMockMusicBrainzServer(
  initialHandler: (query: string) => MockMbRecording[],
): Promise<MockMusicBrainzServer> {
  const state: MockMusicBrainzServer = {
    baseUrl: '',
    hitCount: 0,
    requests: [],
    forceStatus: null,
    handler: initialHandler,
  };

  const server = http.createServer((req, res) => {
    state.hitCount++;
    state.requests.push({
      url: req.url ?? '',
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined,
    });

    if (state.forceStatus !== null) {
      res.writeHead(state.forceStatus, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: `forced status ${state.forceStatus}` }));
      return;
    }

    const parsed = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (parsed.pathname === '/ws/2/recording') {
      const q = parsed.searchParams.get('query') ?? '';
      const recordings = state.handler(q);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ recordings }));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'not found' }));
  });

  const origin = await listenLocalServer(server);
  state.baseUrl = `${origin}/ws/2`;
  process.env.MUSICBRAINZ_API_BASE = state.baseUrl;
  return state;
}

// =============================================================================
// Mock Discogs REST API HTTP Server
// =============================================================================

interface MockDiscogsRequestLog {
  path: string;
  query: string;
  authorization?: string;
  userAgent?: string;
}

interface MockDiscogsServer {
  baseUrl: string;
  requests: MockDiscogsRequestLog[];
  forceStatusByPathPrefix: Map<string, number>;
  foldersByUser: Map<string, DiscogsFolderDto[]>;
  collectionPages: Map<
    string,
    {
      pagination: { page: number; pages: number; items: number };
      releases: Array<{ id: number; basic_information: { id: number; title: string } }>;
    }
  >;
  wantlistPages: Map<
    string,
    {
      pagination: { page: number; pages: number; items: number };
      wants: Array<{ id: number; basic_information: { id: number; title: string } }>;
    }
  >;
  releasesById: Map<string, Record<string, unknown>>;
  mastersById: Map<string, Record<string, unknown>>;
}

async function startMockDiscogsServer(): Promise<MockDiscogsServer> {
  const state: MockDiscogsServer = {
    baseUrl: '',
    requests: [],
    forceStatusByPathPrefix: new Map(),
    foldersByUser: new Map(),
    collectionPages: new Map(),
    wantlistPages: new Map(),
    releasesById: new Map(),
    mastersById: new Map(),
  };

  const server = http.createServer((req, res) => {
    const parsed = new URL(req.url ?? '/', 'http://127.0.0.1');
    const pathname = parsed.pathname;
    state.requests.push({
      path: pathname,
      query: parsed.search,
      authorization:
        typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined,
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined,
    });

    for (const [prefix, status] of state.forceStatusByPathPrefix.entries()) {
      if (pathname.startsWith(prefix)) {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: `forced HTTP ${status}` }));
        return;
      }
    }

    // Folders: /users/:username/collection/folders
    const foldersMatch = pathname.match(/^\/users\/([^/]+)\/collection\/folders$/);
    if (foldersMatch?.[1]) {
      const user = decodeURIComponent(foldersMatch[1]);
      const folders = state.foldersByUser.get(user);
      if (!folders) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'User not found' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ folders }));
      return;
    }

    // Collection releases: /users/:username/collection/folders/:folderId/releases
    const colMatch = pathname.match(
      /^\/users\/([^/]+)\/collection\/folders\/(\d+)\/releases$/,
    );
    if (colMatch?.[1] && colMatch[2]) {
      const user = decodeURIComponent(colMatch[1]);
      const folderId = colMatch[2];
      const page = parsed.searchParams.get('page') ?? '1';
      const key = `${user}:${folderId}:${page}`;
      const payload = state.collectionPages.get(key);
      if (!payload) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'Collection page not found' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(payload));
      return;
    }

    // Wantlist: /users/:username/wants
    const wantsMatch = pathname.match(/^\/users\/([^/]+)\/wants$/);
    if (wantsMatch?.[1]) {
      const user = decodeURIComponent(wantsMatch[1]);
      const page = parsed.searchParams.get('page') ?? '1';
      const key = `${user}:${page}`;
      const payload = state.wantlistPages.get(key);
      if (!payload) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'Wantlist not found' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(payload));
      return;
    }

    // Single Release: /releases/:id
    const relMatch = pathname.match(/^\/releases\/(\d+)$/);
    if (relMatch?.[1]) {
      const rel = state.releasesById.get(relMatch[1]);
      if (!rel) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'Release not found' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(rel));
      return;
    }

    // Master Release: /masters/:id
    const masterMatch = pathname.match(/^\/masters\/(\d+)$/);
    if (masterMatch?.[1]) {
      const master = state.mastersById.get(masterMatch[1]);
      if (!master) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'Master not found' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(master));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'Not found' }));
  });

  state.baseUrl = await listenLocalServer(server);
  process.env.DISCOGS_API_BASE = state.baseUrl;
  return state;
}

// =============================================================================
// 1. MusicBrainz Unit & Cache Tests
// =============================================================================

describe('Phase 3.3B: MusicBrainz Unit & Cache Tests', () => {
  it('extracts normalized 12-char ISRC, firstReleaseDate, recordingMbid, and classifies STUDIO/LIVE/ACOUSTIC/REMIX', async () => {
    const mockMb = await startMockMusicBrainzServer((query) => {
      if (query.includes('So What')) {
        return [
          {
            id: 'mbid-studio-001',
            title: 'So What',
            length: 562_000,
            isrcs: ['invalid-isrc', 'us-sm1-59-00112'],
            'first-release-date': '1959-08-17',
            'artist-credit': [{ name: 'Miles Davis', artist: { name: 'Miles Davis' } }],
            releases: [
              {
                title: 'Kind of Blue',
                'release-group': { 'primary-type': 'Album', 'secondary-types': [] },
              },
            ],
          },
        ];
      }
      if (query.includes('Live Disambig Track')) {
        return [
          {
            id: 'mbid-live-disambig',
            title: 'Live Disambig Track',
            length: 310_000,
            disambiguation: 'live at Tokyo Budokan 1978',
            isrcs: ['GBAYE7800123'],
            'first-release-date': '1979-02-01',
            'artist-credit': [{ name: 'Cheap Trick' }],
          },
        ];
      }
      if (query.includes('Live Tag Track')) {
        return [
          {
            id: 'mbid-live-tag',
            title: 'Live Tag Track',
            length: 280_000,
            'artist-credit': [{ name: 'Nirvana' }],
            tags: [{ name: 'live', count: 6 }],
          },
        ];
      }
      if (query.includes('Live Secondary Track')) {
        return [
          {
            id: 'mbid-live-secondary',
            title: 'Live Secondary Track',
            length: 295_000,
            'artist-credit': [{ name: 'Eagles' }],
            releases: [
              {
                title: 'Hell Freezes Over',
                'release-group': { 'primary-type': 'Album', 'secondary-types': ['Live'] },
              },
            ],
          },
        ];
      }
      if (query.includes('Acoustic Ballad')) {
        return [
          {
            id: 'mbid-acoustic-001',
            title: 'Acoustic Ballad',
            length: 245_000,
            disambiguation: 'MTV Unplugged acoustic version',
            'artist-credit': [{ name: 'Eric Clapton' }],
          },
        ];
      }
      if (query.includes('Club Anthem')) {
        return [
          {
            id: 'mbid-remix-001',
            title: 'Club Anthem',
            length: 340_000,
            'artist-credit': [{ name: 'Daft Punk' }],
            releases: [
              {
                title: 'Homework Remixes',
                'release-group': { 'primary-type': 'Album', 'secondary-types': ['Remix'] },
              },
            ],
          },
        ];
      }
      return [];
    });

    const studio = await lookupMusicBrainzRecording({
      title: 'So What',
      artists: ['Miles Davis'],
      album: 'Kind of Blue',
      durationMs: 562_000,
    });
    expect(studio).not.toBeNull();
    expect(studio!.recordingMbid).toBe('mbid-studio-001');
    expect(studio!.isrc).toBe('USSM15900112');
    expect(studio!.firstReleaseDate).toBe('1959-08-17');
    expect(studio!.versionType).toBe('STUDIO');
    expect(studio!.confidence).toBeGreaterThanOrEqual(0.85);
    expect(mockMb.requests[0]?.userAgent).toContain('Tunesync/');

    const liveDisambig = await lookupMusicBrainzRecording({
      title: 'Live Disambig Track',
      artists: ['Cheap Trick'],
      durationMs: 310_000,
    });
    expect(liveDisambig?.versionType).toBe('LIVE');
    expect(liveDisambig?.isrc).toBe('GBAYE7800123');

    const liveTag = await lookupMusicBrainzRecording({
      title: 'Live Tag Track',
      artists: ['Nirvana'],
    });
    expect(liveTag?.versionType).toBe('LIVE');

    const liveSecondary = await lookupMusicBrainzRecording({
      title: 'Live Secondary Track',
      artists: ['Eagles'],
    });
    expect(liveSecondary?.versionType).toBe('LIVE');

    const acoustic = await lookupMusicBrainzRecording({
      title: 'Acoustic Ballad',
      artists: ['Eric Clapton'],
    });
    expect(acoustic?.versionType).toBe('ACOUSTIC');

    const remix = await lookupMusicBrainzRecording({
      title: 'Club Anthem',
      artists: ['Daft Punk'],
    });
    expect(remix?.versionType).toBe('REMIX');
  });

  it('caches both positive and negative lookups in memory so repeat lookups do not hit the server', async () => {
    const mockMb = await startMockMusicBrainzServer((query) => {
      if (query.includes('Bohemian Rhapsody')) {
        return [
          {
            id: 'mbid-queen-001',
            title: 'Bohemian Rhapsody',
            length: 354_000,
            isrcs: ['GBUM71029604'],
            'first-release-date': '1975-10-31',
            'artist-credit': [{ name: 'Queen' }],
            releases: [{ title: 'A Night at the Opera', 'release-group': { 'primary-type': 'Album' } }],
          },
        ];
      }
      return [];
    });

    // Positive lookup + cache hit
    const firstPos = await lookupMusicBrainzRecording({
      title: 'Bohemian Rhapsody',
      artists: ['Queen'],
      durationMs: 354_000,
    });
    expect(firstPos?.recordingMbid).toBe('mbid-queen-001');
    expect(mockMb.hitCount).toBe(1);

    const secondPos = await lookupMusicBrainzRecording({
      title: 'Bohemian Rhapsody',
      artists: ['Queen'],
      durationMs: 354_000,
    });
    expect(secondPos).toEqual(firstPos);
    expect(mockMb.hitCount).toBe(1);

    // Negative lookup + cache hit
    const firstNeg = await lookupMusicBrainzRecording({
      title: 'Completely Nonexistent Demo Track',
      artists: ['Unknown Indie Band'],
    });
    expect(firstNeg).toBeNull();
    expect(mockMb.hitCount).toBe(2);

    const secondNeg = await lookupMusicBrainzRecording({
      title: 'Completely Nonexistent Demo Track',
      artists: ['Unknown Indie Band'],
    });
    expect(secondNeg).toBeNull();
    expect(mockMb.hitCount).toBe(2);

    // Clearing cache forces a fresh upstream call
    clearMusicBrainzCache();
    await lookupMusicBrainzRecording({
      title: 'Bohemian Rhapsody',
      artists: ['Queen'],
    });
    expect(mockMb.hitCount).toBe(3);
  });

  it('testMusicBrainzConnection returns ok: true with sampleMbid on 200 and ok: false gracefully on 503', async () => {
    const mockMb = await startMockMusicBrainzServer(() => [
      {
        id: 'b1a9c0e9-d987-4042-ae91-78d6a3267d69',
        title: 'Bohemian Rhapsody',
        'artist-credit': [{ name: 'Queen' }],
      },
    ]);

    const okRes = await testMusicBrainzConnection();
    expect(okRes.ok).toBe(true);
    expect(okRes.latencyMs).toBeGreaterThanOrEqual(0);
    expect(okRes.sampleMbid).toBe('b1a9c0e9-d987-4042-ae91-78d6a3267d69');

    mockMb.forceStatus = 503;
    const failRes = await testMusicBrainzConnection();
    expect(failRes.ok).toBe(false);
    expect(failRes.latencyMs).toBeGreaterThanOrEqual(0);
    expect(failRes.sampleMbid).toBeUndefined();
    expect(failRes.message).toContain('503');
  });
});

// =============================================================================
// 2. MusicBrainz Integration with Settings, Transfer Matching & SyncService
// =============================================================================

describe('Phase 3.3B: MusicBrainz Integration with Transfer & Sync', () => {
  it('supports GET/PUT /api/settings/musicbrainz and POST /api/settings/musicbrainz/test', async () => {
    const mockMb = await startMockMusicBrainzServer(() => [
      {
        id: 'sample-mbid-42',
        title: 'Bohemian Rhapsody',
        'artist-credit': [{ name: 'Queen' }],
      },
    ]);
    const tmpDir = createTempDataDir('tunesync-mb-settings-');
    const { app } = await buildServer({
      dataDir: tmpDir,
      enableScheduler: false,
      envPassword: '',
    });
    cleanups.push(() => app.close());

    const initial = await app.inject({ method: 'GET', url: '/api/settings/musicbrainz' });
    expect(initial.statusCode).toBe(200);
    expect(initial.json() as MusicBrainzSettings).toEqual({
      enabled: false,
      enrichMissingIsrc: true,
      assistVersionClassification: true,
    });

    const updated = await app.inject({
      method: 'PUT',
      url: '/api/settings/musicbrainz',
      payload: {
        enabled: true,
        enrichMissingIsrc: true,
        assistVersionClassification: false,
      },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json() as MusicBrainzSettings).toEqual({
      enabled: true,
      enrichMissingIsrc: true,
      assistVersionClassification: false,
    });

    const reloaded = await app.inject({ method: 'GET', url: '/api/settings/musicbrainz' });
    expect(reloaded.json() as MusicBrainzSettings).toEqual({
      enabled: true,
      enrichMissingIsrc: true,
      assistVersionClassification: false,
    });

    const testOk = await app.inject({ method: 'POST', url: '/api/settings/musicbrainz/test' });
    expect(testOk.statusCode).toBe(200);
    const testOkBody = testOk.json() as MusicBrainzTestResultDto;
    expect(testOkBody.ok).toBe(true);
    expect(testOkBody.sampleMbid).toBe('sample-mbid-42');

    mockMb.forceStatus = 503;
    const testFail = await app.inject({ method: 'POST', url: '/api/settings/musicbrainz/test' });
    expect(testFail.statusCode).toBe(200);
    expect((testFail.json() as MusicBrainzTestResultDto).ok).toBe(false);
  });

  it('POST /api/transfer/match enriches missing ISRC via MusicBrainz and hits exact ISRC match on target adapter', async () => {
    const mockMb = await startMockMusicBrainzServer((query) => {
      if (query.includes('Blue in Green')) {
        return [
          {
            id: 'mbid-blue-in-green',
            title: 'Blue in Green',
            length: 337_000,
            isrcs: ['US-SM1-59-00114'],
            'first-release-date': '1959-08-17',
            'artist-credit': [{ name: 'Miles Davis' }],
            releases: [{ title: 'Kind of Blue', 'release-group': { 'primary-type': 'Album' } }],
          },
        ];
      }
      return [];
    });

    const tmpDir = createTempDataDir('tunesync-mb-transfer-');
    const targetTrack: CanonicalTrack = {
      platform: 'spotify',
      trackId: 'sp-track-big-01',
      title: 'Blue in Green (Legacy Edition)',
      artists: ['Miles Davis'],
      album: 'Kind of Blue',
      durationMs: 337_000,
      isrc: 'USSM15900114',
    };
    const mockAdapter = new MockTargetAdapter('spotify', [targetTrack]);

    const { app } = await buildServer({
      dataDir: tmpDir,
      adapters: new AdapterRegistry({ spotify: mockAdapter }),
      enableScheduler: false,
      envPassword: '',
    });
    cleanups.push(() => app.close());

    const accRes = await app.inject({
      method: 'POST',
      url: '/api/accounts/spotify',
      payload: { displayName: 'Spotify Target', clientId: 'client-id-mb-test' },
    });
    expect(accRes.statusCode).toBe(201);
    const targetAccountId = (accRes.json() as { account: { id: string } }).account.id;

    // Enable MusicBrainz ISRC enrichment
    const saveMbRes = await app.inject({
      method: 'PUT',
      url: '/api/settings/musicbrainz',
      payload: {
        enabled: true,
        enrichMissingIsrc: true,
        assistVersionClassification: false,
      },
    });
    expect(saveMbRes.statusCode).toBe(200);

    // Input track has NO isrc; mockAdapter.searchTracks returns [] so only enriched ISRC can match
    const matchRes = await app.inject({
      method: 'POST',
      url: '/api/transfer/match',
      payload: {
        targetAccountId,
        versionPolicy: 'PREFER_STUDIO',
        tracks: [
          {
            index: 0,
            title: 'Blue in Green',
            artists: ['Miles Davis'],
            album: 'Kind of Blue',
            durationMs: 337_000,
          },
        ],
      },
    });
    expect(matchRes.statusCode).toBe(200);
    const matchData = matchRes.json() as TransferMatchResultDto;
    expect(matchData.musicBrainzEnrichedCount).toBe(1);
    expect(matchData.summary.matched).toBe(1);
    expect(matchData.items[0]?.status).toBe('MATCHED');
    expect(matchData.items[0]?.selectedCandidate?.track.trackId).toBe('sp-track-big-01');
    expect(matchData.items[0]?.selectedCandidate?.reason).toContain('ISRC 精确命中');
    expect(mockAdapter.searchByIsrcCalls).toEqual([['USSM15900114']]);
    expect(mockAdapter.searchTracksCalls).toHaveLength(0);
    expect(mockMb.hitCount).toBe(1);
  });

  it('SyncService.classifyTrack uses MusicBrainz when assistVersionClassification is enabled and rule confidence is low, and caches classifierSource: MUSICBRAINZ', async () => {
    const mockMb = await startMockMusicBrainzServer((query) => {
      if (query.includes('Hotel California')) {
        return [
          {
            id: 'mbid-eagles-live',
            title: 'Hotel California',
            length: 432_000,
            disambiguation: 'live at Burbank Studios 1994',
            isrcs: ['USGE19400006'],
            'first-release-date': '1994-11-08',
            'artist-credit': [{ name: 'Eagles' }],
            releases: [
              {
                title: 'Hell Freezes Over',
                'release-group': { 'primary-type': 'Album', 'secondary-types': ['Live'] },
              },
            ],
          },
        ];
      }
      return [];
    });

    const tmpDir = createTempDataDir('tunesync-mb-classify-');
    const { app, ctx, syncService } = await buildServer({
      dataDir: tmpDir,
      enableScheduler: false,
      envPassword: '',
    });
    cleanups.push(() => app.close());

    const ambiguousTrack: CanonicalTrack = {
      platform: 'qqmusic',
      trackId: 'qq-hc-94',
      title: 'Hotel California',
      artists: ['Eagles'],
      album: 'Hell Freezes Over',
      durationMs: 432_000,
    };

    // With MusicBrainz disabled by default, classifyTrack stays on RULE (STUDIO, confidence 0.76)
    const ruleOnly = await syncService.classifyTrack(ambiguousTrack);
    expect(ruleOnly.source).toBe('RULE');
    expect(ruleOnly.versionType).toBe('STUDIO');
    expect(ruleOnly.confidence).toBeLessThan(0.85);
    expect(mockMb.hitCount).toBe(0);

    // Enable MusicBrainz version classification assistance
    syncService.saveMusicBrainzSettings({
      enabled: true,
      enrichMissingIsrc: true,
      assistVersionClassification: true,
    });

    const assisted = await syncService.classifyTrack(ambiguousTrack);
    expect(assisted.source).toBe('MUSICBRAINZ');
    expect(assisted.versionType).toBe('LIVE');
    expect(assisted.confidence).toBeGreaterThanOrEqual(0.9);
    expect(mockMb.hitCount).toBe(1);

    // Verify persisted in SQLite trackCatalogCache with classifierSource = 'MUSICBRAINZ'
    const cachedRow = ctx.db
      .select()
      .from(trackCatalogCache)
      .where(eq(trackCatalogCache.cacheKey, 'qqmusic:qq-hc-94'))
      .get();
    expect(cachedRow).toBeDefined();
    expect(cachedRow!.classifierSource).toBe('MUSICBRAINZ');
    expect(cachedRow!.versionType).toBe('LIVE');
    expect(cachedRow!.isrc).toBe('USGE19400006');
  });
});

// =============================================================================
// 3. Discogs Unit & Parser Tests
// =============================================================================

describe('Phase 3.3B: Discogs Unit & Parser Tests', () => {
  it('stripDiscogsArtistSuffix, parseDiscogsDurationToMs, and extractDiscogsId handle Discogs formats accurately', () => {
    expect(stripDiscogsArtistSuffix('Miles Davis (2)')).toBe('Miles Davis');
    expect(stripDiscogsArtistSuffix('Radiohead*')).toBe('Radiohead');
    expect(stripDiscogsArtistSuffix('Bill Evans Trio (3)*')).toBe('Bill Evans Trio');
    expect(stripDiscogsArtistSuffix('  John Coltrane  ')).toBe('John Coltrane');

    expect(parseDiscogsDurationToMs('4:15')).toBe(255_000);
    expect(parseDiscogsDurationToMs('1:02:30')).toBe(3_750_000);
    expect(parseDiscogsDurationToMs('0:00')).toBeUndefined();
    expect(parseDiscogsDurationToMs('')).toBeUndefined();
    expect(parseDiscogsDurationToMs('bad')).toBeUndefined();
    expect(parseDiscogsDurationToMs(undefined)).toBeUndefined();

    expect(
      extractDiscogsId('https://www.discogs.com/release/249504-Miles-Davis-Kind-Of-Blue'),
    ).toEqual({ kind: 'release', id: '249504' });
    expect(
      extractDiscogsId('https://www.discogs.com/master/5460-Miles-Davis-Kind-Of-Blue'),
    ).toEqual({ kind: 'master', id: '5460' });
    expect(extractDiscogsId('https://www.discogs.com/releases/998877')).toEqual({
      kind: 'release',
      id: '998877',
    });
    expect(extractDiscogsId('249504')).toEqual({ kind: 'release', id: '249504' });
    expect(extractDiscogsId('m5460')).toEqual({ kind: 'master', id: '5460' });
    expect(extractDiscogsId('[r12345]')).toEqual({ kind: 'release', id: '12345' });
    expect(extractDiscogsId('not-a-discogs-link')).toBeNull();
  });

  it('listDiscogsFolders returns folders and sends Authorization header when token is provided', async () => {
    const mockDiscogs = await startMockDiscogsServer();
    mockDiscogs.foldersByUser.set('jazzfan', [
      { id: 0, name: 'All', count: 42 },
      { id: 1, name: 'Uncategorized', count: 12 },
      { id: 88, name: 'Blue Note Vinyl', count: 30 },
    ]);

    const foldersNoToken = await listDiscogsFolders('jazzfan');
    expect(foldersNoToken).toHaveLength(3);
    expect(foldersNoToken[2]).toEqual({ id: 88, name: 'Blue Note Vinyl', count: 30 });
    expect(mockDiscogs.requests[0]?.authorization).toBeUndefined();

    const foldersWithToken = await listDiscogsFolders('jazzfan', 'my-personal-token');
    expect(foldersWithToken).toHaveLength(3);
    expect(mockDiscogs.requests[1]?.authorization).toBe('Discogs token=my-personal-token');
  });

  it('parseDiscogsSource parses collection with folderId, pagination, maxReleases cap, heading skipping, index sub_tracks unfolding, and artist suffix cleaning', async () => {
    const mockDiscogs = await startMockDiscogsServer();

    mockDiscogs.collectionPages.set('vinylhead:88:1', {
      pagination: { page: 1, pages: 2, items: 3 },
      releases: [
        { id: 1001, basic_information: { id: 1001, title: 'Kind of Blue' } },
      ],
    });
    mockDiscogs.collectionPages.set('vinylhead:88:2', {
      pagination: { page: 2, pages: 2, items: 3 },
      releases: [
        { id: 1002, basic_information: { id: 1002, title: 'A Love Supreme' } },
        { id: 1003, basic_information: { id: 1003, title: 'Should Be Capped' } },
      ],
    });

    mockDiscogs.releasesById.set('1001', {
      id: 1001,
      title: 'Kind of Blue',
      uri: 'https://www.discogs.com/release/1001',
      artists: [{ name: 'Miles Davis (2)*' }],
      tracklist: [
        { type_: 'heading', title: 'Side A', position: '' },
        {
          type_: 'track',
          position: 'A1',
          title: 'So What',
          duration: '9:22',
        },
        {
          type_: 'index',
          title: 'Suite Medley',
          sub_tracks: [
            {
              type_: 'track',
              position: 'B1a',
              title: 'All Blues',
              duration: '11:33',
              artists: [{ name: 'Miles Davis (2)' }, { name: 'John Coltrane*' }],
            },
            {
              type_: 'track',
              position: 'B1b',
              title: 'Flamenco Sketches',
              duration: '9:26',
            },
          ],
        },
      ],
    });

    mockDiscogs.releasesById.set('1002', {
      id: 1002,
      title: 'A Love Supreme',
      uri: 'https://www.discogs.com/release/1002',
      artists: [{ name: 'John Coltrane (4)' }],
      tracklist: [
        {
          type_: 'track',
          position: 'A1',
          title: 'Part I: Acknowledgement',
          duration: '7:43',
        },
      ],
    });

    mockDiscogs.releasesById.set('1003', {
      id: 1003,
      title: 'Should Be Capped',
      artists: [{ name: 'Ignored Artist' }],
      tracklist: [{ type_: 'track', position: 'A1', title: 'Never Reached', duration: '3:00' }],
    });

    const parsed = await parseDiscogsSource({
      source: 'collection',
      username: 'vinylhead',
      folderId: 88,
      maxReleases: 2,
    });

    expect(parsed.sourceType).toBe('discogs');
    expect(parsed.detectedPlatform).toBe('discogs');
    expect(parsed.detectedFormat).toBe('discogs_collection');
    expect(parsed.playlistName).toContain('#88');
    expect(parsed.warnings.some((w) => w.includes('3') && w.includes('2'))).toBe(true);
    expect(parsed.tracks).toHaveLength(4);

    // Heading skipped, Artist (2)* cleaned, index sub_tracks unfolded
    expect(parsed.tracks[0]).toMatchObject({
      index: 0,
      title: 'So What',
      artists: ['Miles Davis'],
      album: 'Kind of Blue',
      durationMs: 562_000,
      sourceTrackId: 'discogs:1001:A1',
    });
    expect(parsed.tracks[1]).toMatchObject({
      index: 1,
      title: 'All Blues',
      artists: ['Miles Davis', 'John Coltrane'],
      album: 'Kind of Blue',
      durationMs: 693_000,
      sourceTrackId: 'discogs:1001:B1a',
    });
    expect(parsed.tracks[2]).toMatchObject({
      index: 2,
      title: 'Flamenco Sketches',
      artists: ['Miles Davis'],
      album: 'Kind of Blue',
      durationMs: 566_000,
      sourceTrackId: 'discogs:1001:B1b',
    });
    expect(parsed.tracks[3]).toMatchObject({
      index: 3,
      title: 'Part I: Acknowledgement',
      artists: ['John Coltrane'],
      album: 'A Love Supreme',
      durationMs: 463_000,
      sourceTrackId: 'discogs:1002:A1',
    });

    // Release 1003 must not have been requested due to maxReleases: 2
    expect(mockDiscogs.requests.some((r) => r.path === '/releases/1003')).toBe(false);
  });

  it('parseDiscogsSource expands wantlist and resolves both direct /release/{id} and /master/{id}', async () => {
    const mockDiscogs = await startMockDiscogsServer();

    mockDiscogs.wantlistPages.set('crate_digger:1', {
      pagination: { page: 1, pages: 1, items: 1 },
      wants: [{ id: 2001, basic_information: { id: 2001, title: 'Time Out' } }],
    });

    mockDiscogs.releasesById.set('2001', {
      id: 2001,
      title: 'Time Out',
      uri: 'https://www.discogs.com/release/2001',
      artists: [{ name: 'The Dave Brubeck Quartet (2)' }],
      tracklist: [
        { type_: 'track', position: 'A1', title: 'Blue Rondo a la Turk', duration: '6:44' },
        { type_: 'track', position: 'A3', title: 'Take Five', duration: '5:24' },
      ],
    });

    // Master with empty tracklist that resolves via main_release
    mockDiscogs.mastersById.set('5460', {
      id: 5460,
      title: 'Time Out Master',
      main_release: 2001,
      tracklist: [],
    });

    // Wantlist
    const wantRes = await parseDiscogsSource({
      source: 'wantlist',
      username: 'crate_digger',
      maxReleases: 10,
    });
    expect(wantRes.detectedFormat).toBe('discogs_wantlist');
    expect(wantRes.detectedPlatform).toBe('discogs');
    expect(wantRes.tracks).toHaveLength(2);
    expect(wantRes.tracks[1]).toMatchObject({
      title: 'Take Five',
      artists: ['The Dave Brubeck Quartet'],
      durationMs: 324_000,
    });

    // Direct /release/{id}
    const directRes = await parseDiscogsSource({
      source: 'release',
      releaseUrl: 'https://www.discogs.com/release/2001-The-Dave-Brubeck-Quartet-Time-Out',
      maxReleases: 15,
    });
    expect(directRes.detectedFormat).toBe('discogs_release');
    expect(directRes.playlistName).toBe('The Dave Brubeck Quartet - Time Out');
    expect(directRes.tracks).toHaveLength(2);

    // /master/{id} resolving main_release -> /releases/2001
    const masterRes = await parseDiscogsSource({
      source: 'release',
      releaseUrl: 'https://www.discogs.com/master/5460-The-Dave-Brubeck-Quartet-Time-Out',
      maxReleases: 15,
    });
    expect(masterRes.detectedFormat).toBe('discogs_release');
    expect(masterRes.tracks).toHaveLength(2);
    expect(mockDiscogs.requests.some((r) => r.path === '/masters/5460')).toBe(true);
    expect(mockDiscogs.requests.some((r) => r.path === '/releases/2001')).toBe(true);
  });

  it('maps Discogs HTTP 401, 403, and 404 responses to clean DiscogsError status codes', async () => {
    const mockDiscogs = await startMockDiscogsServer();

    mockDiscogs.forceStatusByPathPrefix.set('/users/private401', 401);
    await expect(
      parseDiscogsSource({ source: 'collection', username: 'private401', maxReleases: 15 }),
    ).rejects.toSatisfy((err: unknown) => err instanceof DiscogsError && err.statusCode === 401);

    mockDiscogs.forceStatusByPathPrefix.set('/users/private403', 403);
    await expect(
      parseDiscogsSource({ source: 'wantlist', username: 'private403', maxReleases: 15 }),
    ).rejects.toSatisfy((err: unknown) => err instanceof DiscogsError && err.statusCode === 403);

    await expect(
      parseDiscogsSource({
        source: 'release',
        releaseUrl: 'https://www.discogs.com/release/99999999',
        maxReleases: 15,
      }),
    ).rejects.toSatisfy((err: unknown) => err instanceof DiscogsError && err.statusCode === 404);
  });
});

// =============================================================================
// 4. Discogs Fastify API & Backup Privacy Redaction E2E
// =============================================================================

describe('Phase 3.3B: Discogs Fastify API & Backup Privacy Redaction E2E', () => {
  it('GET/PUT /api/settings/discogs encrypts token, never leaks plaintext, preserves on blank update, and clears with clearToken', async () => {
    const tmpDir = createTempDataDir('tunesync-discogs-settings-');
    const { app, ctx, syncService } = await buildServer({
      dataDir: tmpDir,
      enableScheduler: false,
      envPassword: '',
    });
    cleanups.push(() => app.close());

    // Initial state
    const initRes = await app.inject({ method: 'GET', url: '/api/settings/discogs' });
    expect(initRes.statusCode).toBe(200);
    expect(initRes.json() as DiscogsSettingsDto).toEqual({
      username: '',
      hasToken: false,
    });

    // Save username + secret token
    const saveRes = await app.inject({
      method: 'PUT',
      url: '/api/settings/discogs',
      payload: {
        username: 'vinyl_collector',
        token: 'discogs-secret-pat-98765',
      },
    });
    expect(saveRes.statusCode).toBe(200);
    const saveBody = saveRes.json() as Record<string, unknown>;
    expect(saveBody).toEqual({
      username: 'vinyl_collector',
      hasToken: true,
    });
    expect(saveBody.token).toBeUndefined();
    expect(saveRes.body).not.toContain('discogs-secret-pat-98765');

    // GET never leaks plaintext token
    const getRes = await app.inject({ method: 'GET', url: '/api/settings/discogs' });
    expect(getRes.statusCode).toBe(200);
    expect(getRes.json()).toEqual({ username: 'vinyl_collector', hasToken: true });
    expect(getRes.body).not.toContain('discogs-secret-pat-98765');

    // Verify encrypted at rest in SQLite appSettings
    const rawRow = ctx.db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, 'discogs_settings'))
      .get();
    expect(rawRow).toBeDefined();
    expect(rawRow!.valueEncrypted).not.toContain('discogs-secret-pat-98765');

    // Blank token update preserves existing token
    const preserveRes = await app.inject({
      method: 'PUT',
      url: '/api/settings/discogs',
      payload: {
        username: 'vinyl_collector_renamed',
        token: '',
      },
    });
    expect(preserveRes.statusCode).toBe(200);
    expect(preserveRes.json()).toEqual({
      username: 'vinyl_collector_renamed',
      hasToken: true,
    });
    expect(syncService.getDiscogsSettings().token).toBe('discogs-secret-pat-98765');

    // clearToken: true removes the stored token
    const clearRes = await app.inject({
      method: 'PUT',
      url: '/api/settings/discogs',
      payload: {
        username: 'vinyl_collector_renamed',
        clearToken: true,
      },
    });
    expect(clearRes.statusCode).toBe(200);
    expect(clearRes.json()).toEqual({
      username: 'vinyl_collector_renamed',
      hasToken: false,
    });
    expect(syncService.getDiscogsSettings().token).toBeUndefined();
  });

  it('POST /api/transfer/discogs-folders and /api/transfer/parse-discogs automatically use saved Discogs token when omitted in request body', async () => {
    const mockDiscogs = await startMockDiscogsServer();
    mockDiscogs.foldersByUser.set('saved_user', [
      { id: 0, name: 'All', count: 5 },
      { id: 12, name: 'Japanese Jazz', count: 5 },
    ]);
    mockDiscogs.collectionPages.set('saved_user:12:1', {
      pagination: { page: 1, pages: 1, items: 1 },
      releases: [{ id: 3001, basic_information: { id: 3001, title: 'Scenery' } }],
    });
    mockDiscogs.releasesById.set('3001', {
      id: 3001,
      title: 'Scenery',
      uri: 'https://www.discogs.com/release/3001',
      artists: [{ name: 'Ryo Fukui (2)' }],
      tracklist: [
        { type_: 'track', position: 'A1', title: 'It Could Happen To You', duration: '4:15' },
        { type_: 'track', position: 'B2', title: 'Early Summer', duration: '10:45' },
      ],
    });

    const tmpDir = createTempDataDir('tunesync-discogs-routes-');
    const { app } = await buildServer({
      dataDir: tmpDir,
      enableScheduler: false,
      envPassword: '',
    });
    cleanups.push(() => app.close());

    // Save credentials via settings API
    const saveRes = await app.inject({
      method: 'PUT',
      url: '/api/settings/discogs',
      payload: {
        username: 'saved_user',
        token: 'saved-pat-auto-inject',
      },
    });
    expect(saveRes.statusCode).toBe(200);

    // Call /api/transfer/discogs-folders omitting token (and even username)
    const foldersRes = await app.inject({
      method: 'POST',
      url: '/api/transfer/discogs-folders',
      payload: {},
    });
    expect(foldersRes.statusCode).toBe(200);
    const foldersData = foldersRes.json() as { folders: DiscogsFolderDto[] };
    expect(foldersData.folders).toHaveLength(2);
    expect(foldersData.folders[1]?.name).toBe('Japanese Jazz');

    // Call /api/transfer/parse-discogs omitting token and username
    const parseRes = await app.inject({
      method: 'POST',
      url: '/api/transfer/parse-discogs',
      payload: {
        source: 'collection',
        folderId: 12,
        maxReleases: 5,
      },
    });
    expect(parseRes.statusCode).toBe(200);
    const parseData = parseRes.json() as TransferParseResultDto;
    expect(parseData.sourceType).toBe('discogs');
    expect(parseData.detectedPlatform).toBe('discogs');
    expect(parseData.tracks).toHaveLength(2);
    expect(parseData.tracks[0]).toMatchObject({
      title: 'It Could Happen To You',
      artists: ['Ryo Fukui'],
      durationMs: 255_000,
    });

    // Every Discogs upstream request must have received the saved token
    expect(mockDiscogs.requests.length).toBeGreaterThanOrEqual(3);
    for (const reqLog of mockDiscogs.requests) {
      expect(reqLog.authorization).toBe('Discogs token=saved-pat-auto-inject');
    }
  });

  it('exportBackupData redacts discogs.token when includeCredentials: false while keeping username & musicBrainz, and merge import preserves local discogs.token', async () => {
    const tmpDir = createTempDataDir('tunesync-discogs-backup-');
    const { app, ctx, syncService, scheduler } = await buildServer({
      dataDir: tmpDir,
      enableScheduler: false,
      envPassword: '',
    });
    cleanups.push(() => app.close());

    syncService.saveMusicBrainzSettings({
      enabled: true,
      enrichMissingIsrc: true,
      assistVersionClassification: false,
    });
    syncService.saveDiscogsSettings({
      username: 'collector_alpha',
      token: 'super-secret-discogs-token',
    });

    // Redacted export (includeCredentials: false)
    const redactedBackup = exportBackupData(ctx, syncService, {
      includeCredentials: false,
      includeHistory: false,
    });
    expect(redactedBackup.settings?.musicBrainz).toEqual({
      enabled: true,
      enrichMissingIsrc: true,
      assistVersionClassification: false,
    });
    expect(redactedBackup.settings?.discogs).toEqual({
      username: 'collector_alpha',
    });
    expect(redactedBackup.settings?.discogs?.token).toBeUndefined();
    expect(JSON.stringify(redactedBackup)).not.toContain('super-secret-discogs-token');

    // Full export (includeCredentials: true) includes discogs.token
    const fullBackup = exportBackupData(ctx, syncService, {
      includeCredentials: true,
      includeHistory: false,
    });
    expect(fullBackup.settings?.discogs).toEqual({
      username: 'collector_alpha',
      token: 'super-secret-discogs-token',
    });

    // Mutate redacted backup username & musicBrainz, then merge-import back into local instance
    const modifiedRedacted = structuredClone(redactedBackup);
    modifiedRedacted.settings!.discogs = { username: 'collector_beta' };
    modifiedRedacted.settings!.musicBrainz = {
      enabled: true,
      enrichMissingIsrc: false,
      assistVersionClassification: true,
    };

    const mergeResult = importBackupData(ctx, syncService, scheduler, {
      mode: 'merge',
      backup: modifiedRedacted,
    });
    expect(mergeResult.imported.settingsRestored).toBe(true);

    // Local discogs.token MUST be preserved on merge import of redacted backup!
    const afterMergeDiscogs = syncService.getDiscogsSettings();
    expect(afterMergeDiscogs.username).toBe('collector_beta');
    expect(afterMergeDiscogs.hasToken).toBe(true);
    expect(afterMergeDiscogs.token).toBe('super-secret-discogs-token');

    expect(syncService.getMusicBrainzSettings()).toEqual({
      enabled: true,
      enrichMissingIsrc: false,
      assistVersionClassification: true,
    });

    // Replace mode with redacted backup clears the token cleanly
    importBackupData(ctx, syncService, scheduler, {
      mode: 'replace',
      backup: modifiedRedacted,
    });
    const afterReplaceDiscogs = syncService.getDiscogsSettings();
    expect(afterReplaceDiscogs.username).toBe('collector_beta');
    expect(afterReplaceDiscogs.hasToken).toBe(false);
    expect(afterReplaceDiscogs.token).toBeUndefined();
  });
});
