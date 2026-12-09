import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  AccountRetryNotFoundResultDto,
  CanonicalTrack,
  MissingTrackWebhookPayload,
  NotificationSettings,
  Platform,
  PlatformAccountDto,
  PlaylistSummary,
  RuleRetryNotFoundResultDto,
  SyncRuleDto,
  SyncRunDto,
  TunesyncBackupPayload,
} from '@tunesync/shared';
import {
  AdapterRegistry,
  JellyfinAdapter,
  NavidromeAdapter,
  PlexAdapter,
  type AccountContext,
  type AuthHealth,
  type JellyfinCredentials,
  type MusicPlatformAdapter,
  type NavidromeCredentials,
  type PlatformCredentials,
  type PlexCredentials,
  type SearchQuery,
} from './adapters/index.js';
import { buildServer } from './app.js';
import { exportBackupData } from './core/backup.js';
import { reviewQueue } from './db/index.js';

// =============================================================================
// Shared Cleanup & Mock HTTP Server Helpers
// =============================================================================

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()!;
    await fn();
  }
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

async function readRequestBody(req: http.IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}

// -----------------------------------------------------------------------------
// Mock Navidrome / OpenSubsonic Server
// -----------------------------------------------------------------------------

interface MockNavidromeSong {
  id: string;
  title: string;
  artist: string;
  artists?: Array<{ id: string; name: string }>;
  album?: string;
  year?: number;
  duration?: number;
  isrc?: string;
}

interface MockNavidromePlaylist {
  id: string;
  name: string;
  comment?: string;
  owner?: string;
  public?: boolean;
  entry: MockNavidromeSong[];
}

interface MockNavidromeServer {
  url: string;
  catalog: MockNavidromeSong[];
  playlists: Map<string, MockNavidromePlaylist>;
  scanCount: number;
  authChecks: Array<{ endpoint: string; mode: 'token' | 'legacy'; u: string; s?: string; t?: string }>;
  removedIndicesLog: number[][];
}

async function startMockNavidromeServer(options: {
  username: string;
  password: string;
  initialCatalog?: MockNavidromeSong[];
  initialPlaylists?: MockNavidromePlaylist[];
  useHttp401OnBadAuth?: boolean;
}): Promise<MockNavidromeServer> {
  const state: MockNavidromeServer = {
    url: '',
    catalog: [...(options.initialCatalog ?? [])],
    playlists: new Map((options.initialPlaylists ?? []).map((p) => [p.id, { ...p, entry: [...p.entry] }])),
    scanCount: 0,
    authChecks: [],
    removedIndicesLog: [],
  };
  let nextPlaylistNum = 100;

  const sendSubsonic = (res: http.ServerResponse, statusCode: number, body: Record<string, unknown>) => {
    res.writeHead(statusCode, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        'subsonic-response': {
          version: '1.16.1',
          type: 'navidrome',
          serverVersion: '0.53.3',
          openSubsonic: true,
          ...body,
        },
      }),
    );
  };

  const server = http.createServer((req, res) => {
    const parsedUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    const endpointMatch = parsedUrl.pathname.match(/^\/rest\/([^/]+)\.view$/);
    if (!endpointMatch) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }

    const endpoint = endpointMatch[1]!;
    const params = parsedUrl.searchParams;
    const u = params.get('u') ?? '';
    const t = params.get('t');
    const s = params.get('s');
    const p = params.get('p');

    let authed = false;
    if (t && s) {
      const expected = crypto.createHash('md5').update(`${options.password}${s}`).digest('hex');
      authed = u === options.username && t === expected;
      state.authChecks.push({ endpoint, mode: 'token', u, s, t });
    } else if (p !== null) {
      authed = u === options.username && p === options.password;
      state.authChecks.push({ endpoint, mode: 'legacy', u });
    }

    if (!authed) {
      if (options.useHttp401OnBadAuth) {
        res.writeHead(401, { 'Content-Type': 'text/plain' });
        res.end('Unauthorized');
        return;
      }
      sendSubsonic(res, 200, {
        status: 'failed',
        error: { code: 40, message: 'Wrong username or password.' },
      });
      return;
    }

    if (endpoint === 'ping') {
      sendSubsonic(res, 200, { status: 'ok' });
      return;
    }

    if (endpoint === 'getPlaylists') {
      const list = Array.from(state.playlists.values()).map((pl) => ({
        id: pl.id,
        name: pl.name,
        comment: pl.comment,
        owner: pl.owner ?? options.username,
        public: pl.public ?? false,
        songCount: pl.entry.length,
      }));
      sendSubsonic(res, 200, { status: 'ok', playlists: { playlist: list } });
      return;
    }

    if (endpoint === 'getPlaylist') {
      const id = params.get('id') ?? '';
      const pl = state.playlists.get(id);
      if (!pl) {
        sendSubsonic(res, 200, { status: 'failed', error: { code: 70, message: 'Playlist not found' } });
        return;
      }
      sendSubsonic(res, 200, {
        status: 'ok',
        playlist: {
          id: pl.id,
          name: pl.name,
          songCount: pl.entry.length,
          owner: pl.owner ?? options.username,
          entry: pl.entry,
        },
      });
      return;
    }

    if (endpoint === 'search3') {
      const query = (params.get('query') ?? '').trim().toLowerCase();
      const songCount = Number(params.get('songCount') ?? '20');
      const tokens = query.split(/\s+/).filter(Boolean);
      const hits = state.catalog
        .filter((song) => {
          const hay = [
            song.title,
            song.artist,
            ...(song.artists?.map((a) => a.name) ?? []),
            song.album ?? '',
          ]
            .join(' ')
            .toLowerCase();
          return tokens.every((tok) => hay.includes(tok));
        })
        .slice(0, songCount);
      sendSubsonic(res, 200, { status: 'ok', searchResult3: { song: hits } });
      return;
    }

    if (endpoint === 'createPlaylist') {
      const name = params.get('name') ?? 'Untitled';
      const id = `nav-pl-${nextPlaylistNum++}`;
      const pl: MockNavidromePlaylist = { id, name, owner: options.username, entry: [] };
      state.playlists.set(id, pl);
      sendSubsonic(res, 200, {
        status: 'ok',
        playlist: { id: pl.id, name: pl.name, songCount: 0, owner: pl.owner },
      });
      return;
    }

    if (endpoint === 'updatePlaylist') {
      const playlistId = params.get('playlistId') ?? '';
      const pl = state.playlists.get(playlistId);
      if (!pl) {
        sendSubsonic(res, 200, { status: 'failed', error: { code: 70, message: 'Playlist not found' } });
        return;
      }

      const removeIndices = params
        .getAll('songIndexToRemove')
        .map((val) => Number(val))
        .filter((n) => Number.isInteger(n) && n >= 0);
      if (removeIndices.length > 0) {
        state.removedIndicesLog.push([...removeIndices]);
        // Apply sequentially exactly like Subsonic/Navidrome does: if caller sent ascending
        // indices instead of descending, splicing would shift indices and remove wrong items.
        for (const idx of removeIndices) {
          if (idx >= 0 && idx < pl.entry.length) {
            pl.entry.splice(idx, 1);
          }
        }
      }

      const idsToAdd = params.getAll('songIdToAdd');
      for (const songId of idsToAdd) {
        const song = state.catalog.find((c) => c.id === songId);
        if (song) {
          pl.entry.push({ ...song });
        }
      }

      sendSubsonic(res, 200, { status: 'ok' });
      return;
    }

    if (endpoint === 'startScan') {
      state.scanCount += 1;
      sendSubsonic(res, 200, {
        status: 'ok',
        scanStatus: { scanning: true, count: state.catalog.length },
      });
      return;
    }

    sendSubsonic(res, 200, { status: 'failed', error: { code: 0, message: `Unknown endpoint ${endpoint}` } });
  });

  state.url = await listenLocalServer(server);
  return state;
}

// -----------------------------------------------------------------------------
// Mock Jellyfin / Emby Server
// -----------------------------------------------------------------------------

interface MockJellyfinAudio {
  Id: string;
  Name: string;
  Artists: string[];
  Album?: string;
  ProductionYear?: number;
  RunTimeTicks?: number;
  ProviderIds?: Record<string, string>;
}

interface MockJellyfinPlaylistEntry {
  playlistItemId: string;
  track: MockJellyfinAudio;
}

interface MockJellyfinPlaylist {
  Id: string;
  Name: string;
  Overview?: string;
  entries: MockJellyfinPlaylistEntry[];
}

interface MockJellyfinServer {
  url: string;
  catalog: MockJellyfinAudio[];
  playlists: Map<string, MockJellyfinPlaylist>;
  refreshCount: number;
  deletedEntryIdsLog: string[][];
  authByNameCalls: number;
  usersListCalls: number;
}

async function startMockJellyfinServer(options: {
  apiKey: string;
  username: string;
  password: string;
  adminUserId: string;
  accessToken: string;
  initialCatalog?: MockJellyfinAudio[];
  initialPlaylists?: MockJellyfinPlaylist[];
}): Promise<MockJellyfinServer> {
  const state: MockJellyfinServer = {
    url: '',
    catalog: [...(options.initialCatalog ?? [])],
    playlists: new Map(
      (options.initialPlaylists ?? []).map((p) => [p.Id, { ...p, entries: [...p.entries] }]),
    ),
    refreshCount: 0,
    deletedEntryIdsLog: [],
    authByNameCalls: 0,
    usersListCalls: 0,
  };
  let nextPlaylistNum = 200;
  let nextEntryNum = 500;
  const validTokens = new Set([options.apiKey, options.accessToken]);

  const isAuthorized = (req: http.IncomingMessage): boolean => {
    const embyToken = String(req.headers['x-emby-token'] ?? '').trim();
    const authHeader = String(req.headers.authorization ?? '');
    const tokenMatch = authHeader.match(/Token="([^"]+)"/);
    const headerToken = tokenMatch?.[1] ?? '';
    return Boolean(embyToken && validTokens.has(embyToken) && headerToken === embyToken);
  };

  const server = http.createServer(async (req, res) => {
    const parsedUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    const pathname = parsedUrl.pathname;
    const method = (req.method ?? 'GET').toUpperCase();

    if (method === 'POST' && pathname === '/Users/AuthenticateByName') {
      state.authByNameCalls += 1;
      const rawBody = await readRequestBody(req);
      const body = JSON.parse(rawBody || '{}') as { Username?: string; Pw?: string };
      if (body.Username !== options.username || body.Pw !== options.password) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid credentials' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          AccessToken: options.accessToken,
          User: { Id: options.adminUserId, Name: options.username, Policy: { IsAdministrator: true } },
        }),
      );
      return;
    }

    if (!isAuthorized(req)) {
      res.writeHead(401, { 'Content-Type': 'text/plain' });
      res.end('Unauthorized');
      return;
    }

    if (method === 'GET' && pathname === '/Users') {
      state.usersListCalls += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify([
          { Id: 'user-guest-001', Name: 'Guest', Policy: { IsAdministrator: false } },
          { Id: options.adminUserId, Name: options.username, Policy: { IsAdministrator: true } },
        ]),
      );
      return;
    }

    if (method === 'GET' && pathname === '/System/Info') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ServerName: 'Mock Jellyfin', Version: '10.10.3' }));
      return;
    }

    const userItemsMatch = pathname.match(/^\/Users\/([^/]+)\/Items$/);
    if (method === 'GET' && userItemsMatch) {
      const includeTypes = parsedUrl.searchParams.get('IncludeItemTypes') ?? '';
      if (includeTypes === 'Playlist') {
        const items = Array.from(state.playlists.values()).map((pl) => ({
          Id: pl.Id,
          Name: pl.Name,
          Overview: pl.Overview,
          ChildCount: pl.entries.length,
        }));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ Items: items }));
        return;
      }
      if (includeTypes === 'Audio') {
        const searchTerm = (parsedUrl.searchParams.get('SearchTerm') ?? '').trim().toLowerCase();
        const limit = Number(parsedUrl.searchParams.get('Limit') ?? '20');
        const tokens = searchTerm.split(/\s+/).filter(Boolean);
        const hits = state.catalog
          .filter((item) => {
            const hay = [item.Name, ...item.Artists, item.Album ?? ''].join(' ').toLowerCase();
            return tokens.every((tok) => hay.includes(tok));
          })
          .slice(0, limit);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ Items: hits }));
        return;
      }
    }

    if (method === 'POST' && pathname === '/Playlists') {
      const rawBody = await readRequestBody(req);
      const body = JSON.parse(rawBody || '{}') as { Name?: string };
      const id = `jf-pl-${nextPlaylistNum++}`;
      state.playlists.set(id, { Id: id, Name: body.Name ?? 'Untitled', entries: [] });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ Id: id }));
      return;
    }

    const playlistItemsMatch = pathname.match(/^\/Playlists\/([^/]+)\/Items$/);
    if (playlistItemsMatch) {
      const plId = decodeURIComponent(playlistItemsMatch[1]!);
      const pl = state.playlists.get(plId);
      if (!pl) {
        res.writeHead(404);
        res.end('Playlist not found');
        return;
      }

      if (method === 'GET') {
        const items = pl.entries.map((entry) => ({
          ...entry.track,
          PlaylistItemId: entry.playlistItemId,
        }));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ Items: items }));
        return;
      }

      if (method === 'POST') {
        const ids = (parsedUrl.searchParams.get('ids') ?? '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        for (const trackId of ids) {
          const found = state.catalog.find((c) => c.Id === trackId);
          if (found) {
            pl.entries.push({
              playlistItemId: `jf-entry-${nextEntryNum++}`,
              track: { ...found },
            });
          }
        }
        res.writeHead(204);
        res.end();
        return;
      }

      if (method === 'DELETE') {
        const entryIds = (parsedUrl.searchParams.get('entryIds') ?? '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        state.deletedEntryIdsLog.push(entryIds);
        const delSet = new Set(entryIds);
        pl.entries = pl.entries.filter((e) => !delSet.has(e.playlistItemId));
        res.writeHead(204);
        res.end();
        return;
      }
    }

    if (method === 'POST' && pathname === '/Library/Refresh') {
      state.refreshCount += 1;
      res.writeHead(204);
      res.end();
      return;
    }

    res.writeHead(404);
    res.end('Not Found');
  });

  state.url = await listenLocalServer(server);
  return state;
}

// -----------------------------------------------------------------------------
// Mock Plex Media Server
// -----------------------------------------------------------------------------

interface MockPlexTrack {
  ratingKey: string;
  title: string;
  grandparentTitle: string;
  originalTitle?: string;
  parentTitle?: string;
  parentYear?: number;
  duration?: number;
}

interface MockPlexPlaylistEntry {
  playlistItemID: string;
  track: MockPlexTrack;
}

interface MockPlexPlaylist {
  ratingKey: string;
  title: string;
  summary?: string;
  smart?: boolean;
  entries: MockPlexPlaylistEntry[];
}

interface MockPlexServer {
  url: string;
  machineIdentifier: string;
  musicSectionId: string;
  catalog: MockPlexTrack[];
  playlists: Map<string, MockPlexPlaylist>;
  addUrisLog: string[];
  deletedPlaylistItemIds: string[];
  refreshedSections: string[];
}

async function startMockPlexServer(options: {
  token: string;
  machineIdentifier: string;
  musicSectionId: string;
  initialCatalog?: MockPlexTrack[];
  initialPlaylists?: MockPlexPlaylist[];
}): Promise<MockPlexServer> {
  const state: MockPlexServer = {
    url: '',
    machineIdentifier: options.machineIdentifier,
    musicSectionId: options.musicSectionId,
    catalog: [...(options.initialCatalog ?? [])],
    playlists: new Map(
      (options.initialPlaylists ?? []).map((p) => [p.ratingKey, { ...p, entries: [...p.entries] }]),
    ),
    addUrisLog: [],
    deletedPlaylistItemIds: [],
    refreshedSections: [],
  };
  let nextPlaylistKey = 700;
  let nextItemId = 9000;

  const sendPlex = (res: http.ServerResponse, container: Record<string, unknown>) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ MediaContainer: container }));
  };

  const server = http.createServer((req, res) => {
    const reqToken = String(req.headers['x-plex-token'] ?? '').trim();
    if (reqToken !== options.token) {
      res.writeHead(401, { 'Content-Type': 'text/plain' });
      res.end('Unauthorized');
      return;
    }

    const parsedUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    const pathname = parsedUrl.pathname;
    const method = (req.method ?? 'GET').toUpperCase();

    if (method === 'GET' && pathname === '/') {
      sendPlex(res, {
        machineIdentifier: options.machineIdentifier,
        friendlyName: 'Mock Plex NAS',
        version: '1.41.2',
      });
      return;
    }

    if (method === 'GET' && pathname === '/library/sections') {
      sendPlex(res, {
        Directory: [
          { key: '1', type: 'movie', title: 'Movies' },
          { key: options.musicSectionId, type: 'artist', title: 'Lossless Music' },
        ],
      });
      return;
    }

    const refreshMatch = pathname.match(/^\/library\/sections\/([^/]+)\/refresh$/);
    if (method === 'GET' && refreshMatch) {
      state.refreshedSections.push(decodeURIComponent(refreshMatch[1]!));
      res.writeHead(200);
      res.end();
      return;
    }

    const sectionSearchMatch = pathname.match(/^\/library\/sections\/([^/]+)\/all$/);
    if (method === 'GET' && sectionSearchMatch) {
      const titleQuery = (parsedUrl.searchParams.get('title') ?? '').trim().toLowerCase();
      const hits = state.catalog.filter((t) => t.title.toLowerCase().includes(titleQuery));
      sendPlex(res, { Metadata: hits });
      return;
    }

    if (method === 'GET' && pathname === '/hubs/search') {
      const query = (parsedUrl.searchParams.get('query') ?? '').trim().toLowerCase();
      const tokens = query.split(/\s+/).filter(Boolean);
      const trackHits = state.catalog
        .filter((t) => {
          const hay = [t.title, t.originalTitle ?? '', t.grandparentTitle, t.parentTitle ?? '']
            .join(' ')
            .toLowerCase();
          return tokens.some((tok) => hay.includes(tok));
        })
        .map((t) => ({ ...t, type: 'track' }));

      sendPlex(res, {
        Hub: [
          {
            type: 'artist',
            Metadata: [{ ratingKey: 'artist-ignore-1', type: 'artist', title: 'Should Ignore Artist' }],
          },
          {
            type: 'track',
            Metadata: trackHits,
          },
        ],
      });
      return;
    }

    if (method === 'GET' && pathname === '/playlists') {
      const list = Array.from(state.playlists.values()).map((pl) => ({
        ratingKey: pl.ratingKey,
        title: pl.title,
        summary: pl.summary,
        leafCount: pl.entries.length,
        smart: pl.smart ?? false,
      }));
      sendPlex(res, { Metadata: list });
      return;
    }

    if (method === 'POST' && pathname === '/playlists') {
      const title = parsedUrl.searchParams.get('title') ?? 'Untitled';
      const ratingKey = String(nextPlaylistKey++);
      state.playlists.set(ratingKey, { ratingKey, title, smart: false, entries: [] });
      sendPlex(res, { Metadata: [{ ratingKey, title, leafCount: 0, smart: false }] });
      return;
    }

    const plItemsMatch = pathname.match(/^\/playlists\/([^/]+)\/items$/);
    if (plItemsMatch) {
      const plId = decodeURIComponent(plItemsMatch[1]!);
      const pl = state.playlists.get(plId);
      if (!pl) {
        res.writeHead(404);
        res.end('Playlist not found');
        return;
      }

      if (method === 'GET') {
        const items = pl.entries.map((entry) => ({
          ...entry.track,
          playlistItemID: entry.playlistItemID,
        }));
        sendPlex(res, { Metadata: items });
        return;
      }

      if (method === 'PUT') {
        const uri = parsedUrl.searchParams.get('uri') ?? '';
        state.addUrisLog.push(uri);
        const prefix = `server://${options.machineIdentifier}/com.plexapp.plugins.library/library/metadata/`;
        if (!uri.startsWith(prefix)) {
          res.writeHead(400, { 'Content-Type': 'text/plain' });
          res.end(`Invalid Plex URI: ${uri}`);
          return;
        }
        const ids = uri
          .slice(prefix.length)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        for (const rk of ids) {
          const found = state.catalog.find((c) => c.ratingKey === rk);
          if (found) {
            pl.entries.push({
              playlistItemID: String(nextItemId++),
              track: { ...found },
            });
          }
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ MediaContainer: {} }));
        return;
      }
    }

    const deleteItemMatch = pathname.match(/^\/playlists\/([^/]+)\/items\/([^/]+)$/);
    if (method === 'DELETE' && deleteItemMatch) {
      const plId = decodeURIComponent(deleteItemMatch[1]!);
      const itemId = decodeURIComponent(deleteItemMatch[2]!);
      const pl = state.playlists.get(plId);
      if (!pl) {
        res.writeHead(404);
        res.end('Playlist not found');
        return;
      }
      state.deletedPlaylistItemIds.push(itemId);
      pl.entries = pl.entries.filter((e) => e.playlistItemID !== itemId);
      res.writeHead(200);
      res.end();
      return;
    }

    res.writeHead(404);
    res.end('Not Found');
  });

  state.url = await listenLocalServer(server);
  return state;
}

// -----------------------------------------------------------------------------
// Mock Webhook Receiver
// -----------------------------------------------------------------------------

interface MockWebhookServer {
  url: string;
  received: Array<{ path: string; body: MissingTrackWebhookPayload }>;
}

async function startMockWebhookServer(): Promise<MockWebhookServer> {
  const state: MockWebhookServer = {
    url: '',
    received: [],
  };

  const server = http.createServer(async (req, res) => {
    const raw = await readRequestBody(req);
    const parsed = JSON.parse(raw || '{}') as MissingTrackWebhookPayload;
    state.received.push({ path: req.url ?? '/', body: parsed });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });

  state.url = await listenLocalServer(server);
  return state;
}

// -----------------------------------------------------------------------------
// Mock Online Source Adapter (for E2E sync -> Navidrome)
// -----------------------------------------------------------------------------

class MockOnlineSourceAdapter implements MusicPlatformAdapter<PlatformCredentials> {
  constructor(
    readonly platform: Platform,
    readonly playlists: Record<string, CanonicalTrack[]>,
  ) {}

  async checkAuthHealth(): Promise<AuthHealth> {
    return { status: 'ACTIVE', message: 'mock online ok', storefront: 'cn' };
  }

  async listUserPlaylists(): Promise<PlaylistSummary[]> {
    return Object.entries(this.playlists).map(([id, tracks]) => ({
      id,
      name: `Online Playlist ${id}`,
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

  async searchByIsrc(): Promise<Map<string, CanonicalTrack[]>> {
    return new Map();
  }

  async searchTracks(_acc: AccountContext, _query: SearchQuery): Promise<CanonicalTrack[]> {
    return [];
  }

  async addTracks(): Promise<void> {}
  async removeTracks(): Promise<void> {}
}

// =============================================================================
// 1. Navidrome (OpenSubsonic) Adapter Tests
// =============================================================================

describe('Phase 3.2: Navidrome (OpenSubsonic) Adapter', () => {
  it('validates MD5 salted token auth on ping (rejecting wrong password with code 40 or HTTP 401) and supports legacy auth', async () => {
    const mock = await startMockNavidromeServer({
      username: 'audiophile',
      password: 'flac-secret-password',
    });
    const adapter = new NavidromeAdapter();

    const goodAccount: AccountContext<NavidromeCredentials> = {
      id: 'acc-nav-1',
      platform: 'navidrome',
      displayName: 'Home Navidrome',
      storefront: null,
      authMode: 'subsonic_token',
      credentials: {
        serverUrl: `${mock.url}/rest/`,
        username: 'audiophile',
        password: 'flac-secret-password',
        useLegacyAuth: false,
      },
    };

    const okHealth = await adapter.checkAuthHealth(goodAccount);
    expect(okHealth.status).toBe('ACTIVE');
    expect(okHealth.message).toContain('navidrome');
    expect(okHealth.message).toContain('OpenSubsonic');
    expect(mock.authChecks).toHaveLength(1);
    expect(mock.authChecks[0]!.mode).toBe('token');
    expect(mock.authChecks[0]!.s).toBeTruthy();
    const expectedToken = crypto
      .createHash('md5')
      .update(`flac-secret-password${mock.authChecks[0]!.s}`)
      .digest('hex');
    expect(mock.authChecks[0]!.t).toBe(expectedToken);

    // Wrong password -> Subsonic error code 40
    const badHealth = await adapter.checkAuthHealth({
      ...goodAccount,
      credentials: { ...goodAccount.credentials, password: 'wrong-password' },
    });
    expect(badHealth.status).toBe('EXPIRED');
    expect(badHealth.message).toContain('Wrong username or password');

    // Legacy auth mode sends p=password
    const legacyHealth = await adapter.checkAuthHealth({
      ...goodAccount,
      authMode: 'legacy',
      credentials: { ...goodAccount.credentials, useLegacyAuth: true },
    });
    expect(legacyHealth.status).toBe('ACTIVE');
    expect(mock.authChecks[mock.authChecks.length - 1]!.mode).toBe('legacy');

    // HTTP 401 server variant
    const mock401 = await startMockNavidromeServer({
      username: 'audiophile',
      password: 'flac-secret-password',
      useHttp401OnBadAuth: true,
    });
    const bad401 = await adapter.checkAuthHealth({
      ...goodAccount,
      credentials: { ...goodAccount.credentials, serverUrl: mock401.url, password: 'nope' },
    });
    expect(bad401.status).toBe('EXPIRED');
    expect(bad401.message).toContain('HTTP 401');
  });

  it('supports listUserPlaylists, getPlaylistTracks, searchTracks, createPlaylist, addTracks, descending-index removeTracks, and triggerLibraryScan', async () => {
    const song1: MockNavidromeSong = {
      id: 's-1',
      title: '晴天',
      artist: '周杰伦',
      album: '叶惠美',
      year: 2003,
      duration: 269,
      isrc: 'TWK970300303',
    };
    const song2: MockNavidromeSong = {
      id: 's-2',
      title: '七里香',
      artist: '周杰伦',
      album: '七里香',
      year: 2004,
      duration: 299,
    };
    const song3: MockNavidromeSong = {
      id: 's-3',
      title: '夜曲',
      artist: '周杰伦',
      album: '十一月的萧邦',
      year: 2005,
      duration: 226,
    };

    const mock = await startMockNavidromeServer({
      username: 'admin',
      password: 'secret',
      initialCatalog: [song1, song2, song3],
      initialPlaylists: [
        { id: 'pl-existing', name: '无损华语', comment: 'FLAC', entry: [song1] },
      ],
    });

    const adapter = new NavidromeAdapter();
    const account: AccountContext<NavidromeCredentials> = {
      id: 'acc-nav-crud',
      platform: 'navidrome',
      displayName: 'Navidrome CRUD',
      storefront: null,
      authMode: 'subsonic_token',
      credentials: {
        serverUrl: mock.url,
        username: 'admin',
        password: 'secret',
      },
    };

    const playlists = await adapter.listUserPlaylists(account);
    expect(playlists).toHaveLength(1);
    expect(playlists[0]).toMatchObject({ id: 'pl-existing', name: '无损华语', trackCount: 1 });

    const existingTracks = await adapter.getPlaylistTracks(account, 'pl-existing');
    expect(existingTracks).toHaveLength(1);
    expect(existingTracks[0]).toMatchObject({
      platform: 'navidrome',
      trackId: 's-1',
      title: '晴天',
      artists: ['周杰伦'],
      album: '叶惠美',
      durationMs: 269_000,
      isrc: 'TWK970300303',
    });

    const searched = await adapter.searchTracks(account, { title: '七里香', artists: ['周杰伦'] });
    expect(searched.map((t) => t.trackId)).toEqual(['s-2']);

    const created = await adapter.createPlaylist(account, { name: '新建无损歌单' });
    expect(created.id).toBeTruthy();
    expect(created.name).toBe('新建无损歌单');

    // Add 3 tracks: index 0 = s-1, index 1 = s-2, index 2 = s-3
    await adapter.addTracks(account, created.id, ['s-1', 's-2', 's-3']);
    const afterAdd = await adapter.getPlaylistTracks(account, created.id);
    expect(afterAdd.map((t) => t.trackId)).toEqual(['s-1', 's-2', 's-3']);

    // Remove s-1 (index 0) and s-3 (index 2): MUST send 0-based indices in DESCENDING order [2, 0]
    await adapter.removeTracks(account, created.id, ['s-1', 's-3']);
    expect(mock.removedIndicesLog).toEqual([[2, 0]]);
    const afterRemove = await adapter.getPlaylistTracks(account, created.id);
    expect(afterRemove.map((t) => t.trackId)).toEqual(['s-2']);

    // Trigger library scan
    const scan = await adapter.triggerLibraryScan(account);
    expect(scan.triggered).toBe(true);
    expect(mock.scanCount).toBe(1);
  });
});

// =============================================================================
// 2. Jellyfin / Emby Adapter Tests
// =============================================================================

describe('Phase 3.2: Jellyfin / Emby Adapter', () => {
  it('supports API Key auth with automatic admin UserId discovery, username+password AuthenticateByName, and full playlist CRUD + library refresh', async () => {
    const audioA: MockJellyfinAudio = {
      Id: 'jf-track-1',
      Name: '富士山下',
      Artists: ['陈奕迅'],
      Album: 'What Going On',
      ProductionYear: 2006,
      RunTimeTicks: 2_590_000_000,
      ProviderIds: { Isrc: 'HKUM70600123' },
    };
    const audioB: MockJellyfinAudio = {
      Id: 'jf-track-2',
      Name: '十年',
      Artists: ['陈奕迅'],
      Album: '黑白灰',
      ProductionYear: 2003,
      RunTimeTicks: 2_050_000_000,
    };

    const mock = await startMockJellyfinServer({
      apiKey: 'jf-api-key-999',
      username: 'musicadmin',
      password: 'jf-password-123',
      adminUserId: 'user-admin-777',
      accessToken: 'jf-session-token-888',
      initialCatalog: [audioA, audioB],
      initialPlaylists: [
        {
          Id: 'jf-pl-1',
          Name: '粤语无损',
          entries: [
            { playlistItemId: 'entry-distinct-alpha', track: audioA },
            { playlistItemId: 'entry-distinct-beta', track: audioB },
          ],
        },
      ],
    });

    const adapter = new JellyfinAdapter();

    // 1. API Key auth + automatic UserId discovery via /Users
    let persistedApiKeyCreds: JellyfinCredentials | undefined;
    const apiKeyAccount: AccountContext<JellyfinCredentials> = {
      id: 'acc-jf-apikey',
      platform: 'jellyfin',
      displayName: 'Home Jellyfin',
      storefront: null,
      authMode: 'api_key',
      credentials: {
        serverUrl: `${mock.url}/`,
        apiKey: 'jf-api-key-999',
      },
      onCredentialsUpdated: async (updated) => {
        persistedApiKeyCreds = updated;
      },
    };

    const apiKeyHealth = await adapter.checkAuthHealth(apiKeyAccount);
    expect(apiKeyHealth.status).toBe('ACTIVE');
    expect(apiKeyHealth.message).toContain('Mock Jellyfin');
    expect(mock.usersListCalls).toBe(1);
    expect(persistedApiKeyCreds?.userId).toBe('user-admin-777');

    // Invalid API key -> EXPIRED
    const badKeyHealth = await adapter.checkAuthHealth({
      ...apiKeyAccount,
      credentials: { serverUrl: mock.url, apiKey: 'invalid-key' },
    });
    expect(badKeyHealth.status).toBe('EXPIRED');

    // 2. Username + password auth via /Users/AuthenticateByName
    let persistedPwdCreds: JellyfinCredentials | undefined;
    const pwdAccount: AccountContext<JellyfinCredentials> = {
      id: 'acc-jf-pwd',
      platform: 'jellyfin',
      displayName: 'Jellyfin Login',
      storefront: null,
      authMode: 'user_password',
      credentials: {
        serverUrl: mock.url,
        username: 'musicadmin',
        password: 'jf-password-123',
      },
      onCredentialsUpdated: async (updated) => {
        persistedPwdCreds = updated;
      },
    };
    const pwdHealth = await adapter.checkAuthHealth(pwdAccount);
    expect(pwdHealth.status).toBe('ACTIVE');
    expect(mock.authByNameCalls).toBe(1);
    expect(persistedPwdCreds?.apiKey).toBe('jf-session-token-888');
    expect(persistedPwdCreds?.userId).toBe('user-admin-777');

    const badPwdHealth = await adapter.checkAuthHealth({
      ...pwdAccount,
      credentials: { serverUrl: mock.url, username: 'musicadmin', password: 'wrong' },
    });
    expect(badPwdHealth.status).toBe('EXPIRED');

    // 3. Playlist listing, reading, search, create, add, remove via PlaylistItemId, and scan
    const playlists = await adapter.listUserPlaylists(apiKeyAccount);
    expect(playlists).toHaveLength(1);
    expect(playlists[0]).toMatchObject({ id: 'jf-pl-1', name: '粤语无损', trackCount: 2 });

    const tracks = await adapter.getPlaylistTracks(apiKeyAccount, 'jf-pl-1');
    expect(tracks).toHaveLength(2);
    expect(tracks[0]).toMatchObject({
      platform: 'jellyfin',
      trackId: 'jf-track-1',
      title: '富士山下',
      artists: ['陈奕迅'],
      durationMs: 259_000,
      isrc: 'HKUM70600123',
    });

    const searched = await adapter.searchTracks(apiKeyAccount, { title: '十年', artists: ['陈奕迅'] });
    expect(searched.map((t) => t.trackId)).toEqual(['jf-track-2']);

    // Remove jf-track-1 from jf-pl-1: MUST delete by PlaylistItemId ('entry-distinct-alpha'), not 'jf-track-1'
    await adapter.removeTracks(apiKeyAccount, 'jf-pl-1', ['jf-track-1']);
    expect(mock.deletedEntryIdsLog).toEqual([['entry-distinct-alpha']]);
    const remaining = await adapter.getPlaylistTracks(apiKeyAccount, 'jf-pl-1');
    expect(remaining.map((t) => t.trackId)).toEqual(['jf-track-2']);

    // Create playlist + add tracks
    const created = await adapter.createPlaylist(apiKeyAccount, { name: '新建 Jellyfin 歌单' });
    expect(created.id).toBeTruthy();
    await adapter.addTracks(apiKeyAccount, created.id, ['jf-track-1', 'jf-track-2']);
    const createdTracks = await adapter.getPlaylistTracks(apiKeyAccount, created.id);
    expect(createdTracks.map((t) => t.trackId)).toEqual(['jf-track-1', 'jf-track-2']);

    // Trigger library scan (/Library/Refresh)
    const scan = await adapter.triggerLibraryScan(apiKeyAccount);
    expect(scan.triggered).toBe(true);
    expect(mock.refreshCount).toBe(1);
  });
});

// =============================================================================
// 3. Plex Adapter Tests
// =============================================================================

describe('Phase 3.2: Plex Adapter', () => {
  it('supports X-Plex-Token auth, machineIdentifier + music section discovery, search dedup, server:// URI addTracks, playlistItemID removeTracks, and section refresh', async () => {
    const track1: MockPlexTrack = {
      ratingKey: '501',
      title: '稻香',
      grandparentTitle: '周杰伦',
      parentTitle: '魔杰座',
      parentYear: 2008,
      duration: 223_000,
    };
    const track2: MockPlexTrack = {
      ratingKey: '502',
      title: '说好的幸福呢',
      grandparentTitle: '周杰伦',
      originalTitle: '周杰伦 (Jay Chou)',
      parentTitle: '魔杰座',
      parentYear: 2008,
      duration: 256_000,
    };

    const mock = await startMockPlexServer({
      token: 'plex-secret-token-xyz',
      machineIdentifier: 'machine-nas-001',
      musicSectionId: '4',
      initialCatalog: [track1, track2],
      initialPlaylists: [
        {
          ratingKey: 'pl-plex-1',
          title: 'Plex Lossless',
          summary: 'Hi-Res',
          entries: [
            { playlistItemID: '9101', track: track1 },
            { playlistItemID: '9102', track: track2 },
          ],
        },
      ],
    });

    const adapter = new PlexAdapter();
    const account: AccountContext<PlexCredentials> = {
      id: 'acc-plex-1',
      platform: 'plex',
      displayName: 'Home Plex',
      storefront: null,
      authMode: 'plex_token',
      credentials: {
        serverUrl: `${mock.url}/`,
        token: 'plex-secret-token-xyz',
      },
    };

    const health = await adapter.checkAuthHealth(account);
    expect(health.status).toBe('ACTIVE');
    expect(health.message).toContain('Mock Plex NAS');

    const badHealth = await adapter.checkAuthHealth({
      ...account,
      credentials: { serverUrl: mock.url, token: 'wrong-token' },
    });
    expect(badHealth.status).toBe('EXPIRED');

    const playlists = await adapter.listUserPlaylists(account);
    expect(playlists).toHaveLength(1);
    expect(playlists[0]).toMatchObject({
      id: 'pl-plex-1',
      name: 'Plex Lossless',
      trackCount: 2,
      editable: true,
    });

    const tracks = await adapter.getPlaylistTracks(account, 'pl-plex-1');
    expect(tracks).toHaveLength(2);
    expect(tracks[0]).toMatchObject({
      platform: 'plex',
      trackId: '501',
      title: '稻香',
      artists: ['周杰伦'],
      album: '魔杰座',
      durationMs: 223_000,
    });
    expect(tracks[1]!.artists).toEqual(['周杰伦 (Jay Chou)']);

    // Search combines section search + /hubs/search, deduplicates ratingKey '501', and drops non-track hubs
    const searched = await adapter.searchTracks(account, { title: '稻香', artists: ['周杰伦'] });
    expect(searched.map((t) => t.trackId)).toEqual(['501', '502']);
    expect(searched.some((t) => t.trackId === 'artist-ignore-1')).toBe(false);

    // Create playlist + addTracks via server://{machineId}/com.plexapp.plugins.library/library/metadata/{ratingKeys}
    const created = await adapter.createPlaylist(account, { name: 'Plex Sync Target' });
    await adapter.addTracks(account, created.id, ['501', '502']);
    expect(mock.addUrisLog).toEqual([
      'server://machine-nas-001/com.plexapp.plugins.library/library/metadata/501,502',
    ]);
    const afterAdd = await adapter.getPlaylistTracks(account, created.id);
    expect(afterAdd.map((t) => t.trackId)).toEqual(['501', '502']);

    // Remove track 501 from pl-plex-1 via its playlistItemID ('9101')
    await adapter.removeTracks(account, 'pl-plex-1', ['501']);
    expect(mock.deletedPlaylistItemIds).toEqual(['9101']);
    const afterRemove = await adapter.getPlaylistTracks(account, 'pl-plex-1');
    expect(afterRemove.map((t) => t.trackId)).toEqual(['502']);

    // Trigger library scan auto-discovers music section '4' (skipping movie section '1')
    const scan = await adapter.triggerLibraryScan(account);
    expect(scan.triggered).toBe(true);
    expect(mock.refreshedSections).toEqual(['4']);
  });
});

// =============================================================================
// 4. Full Lossless Ecosystem E2E Workflow + Account Patch + Backup Redaction
// =============================================================================

describe('Phase 3.2: Lossless Workflow E2E (Navidrome + Webhook + Instant Backfill + Redaction)', () => {
  it('runs complete missing-track webhook -> external download -> account/rule retry-not-found backfill loop', async () => {
    const trackA: CanonicalTrack = {
      platform: 'qqmusic',
      trackId: 'qq-track-a',
      title: '晴天',
      artists: ['周杰伦'],
      album: '叶惠美',
      durationMs: 269_000,
      isrc: 'TWK970300303',
    };
    const trackB: CanonicalTrack = {
      platform: 'qqmusic',
      trackId: 'qq-track-b',
      title: '以父之名',
      artists: ['周杰伦'],
      album: '叶惠美',
      durationMs: 342_000,
      isrc: 'TWK970300301',
    };
    const trackC: CanonicalTrack = {
      platform: 'qqmusic',
      trackId: 'qq-track-c',
      title: '东风破',
      artists: ['周杰伦'],
      album: '叶惠美',
      durationMs: 315_000,
      isrc: 'TWK970300305',
    };

    // Mock Navidrome initially ONLY has Track A in its library and an empty target playlist
    const navMock = await startMockNavidromeServer({
      username: 'lossless',
      password: 'nav-password-2026',
      initialCatalog: [
        {
          id: 'nav-song-a',
          title: '晴天',
          artist: '周杰伦',
          album: '叶惠美',
          year: 2003,
          duration: 269,
          isrc: 'TWK970300303',
        },
      ],
      initialPlaylists: [{ id: 'nav-target-pl', name: '本地无损同步歌单', entry: [] }],
    });

    const webhookMock = await startMockWebhookServer();
    const onlinePlaylists: Record<string, CanonicalTrack[]> = {
      'qq-pl-1': [trackA, trackB],
    };

    const registry = new AdapterRegistry({
      qqmusic: new MockOnlineSourceAdapter('qqmusic', onlinePlaylists),
    });

    const dataDir = createTempDataDir('tunesync-local-e2e-');
    const bundle = await buildServer({
      dataDir,
      adapters: registry,
      enableScheduler: false,
    });
    cleanups.push(async () => {
      await bundle.app.close();
      bundle.ctx.sqlite.close();
    });

    // 1. Connect Navidrome via REST API (wrong password rejected, valid password accepted)
    const badConnectRes = await bundle.app.inject({
      method: 'POST',
      url: '/api/accounts/navidrome/connect',
      payload: {
        displayName: 'Bad Navidrome',
        serverUrl: navMock.url,
        username: 'lossless',
        password: 'wrong-password',
      },
    });
    expect(badConnectRes.statusCode).toBe(400);

    const connectNavRes = await bundle.app.inject({
      method: 'POST',
      url: '/api/accounts/navidrome/connect',
      payload: {
        displayName: 'Home Lossless Navidrome',
        serverUrl: navMock.url,
        username: 'lossless',
        password: 'nav-password-2026',
      },
    });
    expect(connectNavRes.statusCode).toBe(201);
    const navAccount = connectNavRes.json<PlatformAccountDto>();
    expect(navAccount.platform).toBe('navidrome');
    expect(navAccount.healthStatus).toBe('ACTIVE');
    expect(navAccount.serverUrl).toBe(navMock.url);

    // Connect mock online source account
    const connectQqRes = await bundle.app.inject({
      method: 'POST',
      url: '/api/accounts/qqmusic',
      payload: { displayName: 'Mock QQ Source', mode: 'public_only' },
    });
    expect(connectQqRes.statusCode).toBe(201);
    const qqAccount = connectQqRes.json<PlatformAccountDto>();

    // 2. Configure missingTrackWebhookUrl via PUT /api/settings/notifications
    const notifRes = await bundle.app.inject({
      method: 'PUT',
      url: '/api/settings/notifications',
      payload: {
        enabled: false,
        provider: 'webhook',
        onSyncSuccess: false,
        onSyncError: true,
        onAuthExpired: true,
        onMissingTracks: true,
        missingTrackWebhookUrl: `${webhookMock.url}/hooks/missing`,
      },
    });
    expect(notifRes.statusCode).toBe(200);
    const savedNotif = notifRes.json<NotificationSettings>();
    expect(savedNotif.onMissingTracks).toBe(true);
    expect(savedNotif.missingTrackWebhookUrl).toBe(`${webhookMock.url}/hooks/missing`);

    // 3. Create sync rule: Mock QQ [Track A, Track B] -> Navidrome playlist
    const createRuleRes = await bundle.app.inject({
      method: 'POST',
      url: '/api/rules',
      payload: {
        name: 'QQ -> Navidrome 无损同步',
        sourceAccountId: qqAccount.id,
        sourcePlaylistId: 'qq-pl-1',
        sourcePlaylistName: 'QQ 精选',
        targetAccountId: navAccount.id,
        targetPlaylistId: 'nav-target-pl',
        targetPlaylistName: '本地无损同步歌单',
        syncMode: 'APPEND_ONLY',
        versionPolicy: 'PREFER_STUDIO',
        notFoundRetryDays: 7,
      },
    });
    expect(createRuleRes.statusCode).toBe(201);
    const rule = createRuleRes.json<SyncRuleDto>();

    // 4. First sync: Track A added, Track B NOT_FOUND, webhook receives tunesync.tracks_missing
    const firstSyncRes = await bundle.app.inject({
      method: 'POST',
      url: `/api/rules/${rule.id}/sync`,
      payload: { force: true },
    });
    expect(firstSyncRes.statusCode).toBe(200);
    const firstRun = firstSyncRes.json<SyncRunDto>();
    expect(firstRun.addedCount).toBe(1);
    expect(firstRun.notFoundCount).toBe(1);
    expect(navMock.playlists.get('nav-target-pl')!.entry.map((s) => s.id)).toEqual(['nav-song-a']);

    expect(webhookMock.received).toHaveLength(1);
    const hookPayload = webhookMock.received[0]!.body;
    expect(hookPayload.event).toBe('tunesync.tracks_missing');
    expect(hookPayload.missingCount).toBe(1);
    expect(hookPayload.rule).toMatchObject({
      id: rule.id,
      name: 'QQ -> Navidrome 无损同步',
      targetPlatform: 'navidrome',
      targetAccountId: navAccount.id,
      targetPlaylistId: 'nav-target-pl',
    });
    expect(hookPayload.tracks).toHaveLength(1);
    expect(hookPayload.tracks[0]).toMatchObject({
      title: '以父之名',
      artists: ['周杰伦'],
      album: '叶惠美',
      durationMs: 342_000,
      isrc: 'TWK970300301',
      sourcePlatform: 'qqmusic',
      sourceTrackId: 'qq-track-b',
    });

    // 5. Simulate external lossless workflow downloading Track B into Navidrome library,
    //    then call POST /api/accounts/:navidromeAccountId/retry-not-found
    navMock.catalog.push({
      id: 'nav-song-b',
      title: '以父之名',
      artist: '周杰伦',
      album: '叶惠美',
      year: 2003,
      duration: 342,
      isrc: 'TWK970300301',
    });

    const accountRetryRes = await bundle.app.inject({
      method: 'POST',
      url: `/api/accounts/${navAccount.id}/retry-not-found`,
      payload: {},
    });
    expect(accountRetryRes.statusCode).toBe(200);
    const accountRetry = accountRetryRes.json<AccountRetryNotFoundResultDto>();
    expect(navMock.scanCount).toBe(1);
    expect(accountRetry.scannedLibrary).toBe(true);
    expect(accountRetry.rulesTriggered).toBe(1);
    expect(accountRetry.totalAdded).toBe(1);
    expect(accountRetry.results).toHaveLength(1);
    expect(accountRetry.results[0]).toMatchObject({
      ruleId: rule.id,
      addedCount: 1,
      notFoundCount: 0,
    });
    expect(navMock.playlists.get('nav-target-pl')!.entry.map((s) => s.id)).toEqual([
      'nav-song-a',
      'nav-song-b',
    ]);

    // 6. Verify POST /api/rules/:id/retry-not-found with a newly added Track C
    onlinePlaylists['qq-pl-1'] = [trackA, trackB, trackC];
    const secondSyncRes = await bundle.app.inject({
      method: 'POST',
      url: `/api/rules/${rule.id}/sync`,
      payload: { force: true },
    });
    expect(secondSyncRes.statusCode).toBe(200);
    expect(secondSyncRes.json<SyncRunDto>().notFoundCount).toBe(1);
    expect(webhookMock.received).toHaveLength(2);
    expect(webhookMock.received[1]!.body.tracks[0]!.title).toBe('东风破');

    // Add Track C to Navidrome library and trigger rule-level retry-not-found
    navMock.catalog.push({
      id: 'nav-song-c',
      title: '东风破',
      artist: '周杰伦',
      album: '叶惠美',
      year: 2003,
      duration: 315,
      isrc: 'TWK970300305',
    });

    const ruleRetryRes = await bundle.app.inject({
      method: 'POST',
      url: `/api/rules/${rule.id}/retry-not-found`,
      payload: {},
    });
    expect(ruleRetryRes.statusCode).toBe(200);
    const ruleRetry = ruleRetryRes.json<RuleRetryNotFoundResultDto>();
    expect(navMock.scanCount).toBe(2);
    expect(ruleRetry.scannedLibrary).toBe(true);
    expect(ruleRetry.clearedCooldownCount).toBe(1);
    expect(ruleRetry.run.addedCount).toBe(1);
    expect(ruleRetry.run.notFoundCount).toBe(0);
    expect(navMock.playlists.get('nav-target-pl')!.entry.map((s) => s.id)).toEqual([
      'nav-song-a',
      'nav-song-b',
      'nav-song-c',
    ]);
  });

  it('preserves blank secrets on PATCH /api/accounts/:id/credentials and redacts Navidrome password, Jellyfin apiKey, and Plex token on safe backup export', async () => {
    const navMock = await startMockNavidromeServer({
      username: 'navuser',
      password: 'nav-super-secret-password',
    });
    const jfMock = await startMockJellyfinServer({
      apiKey: 'jf-super-secret-api-key',
      username: 'jfadmin',
      password: 'jf-login-password',
      adminUserId: 'jf-admin-id',
      accessToken: 'jf-access-token',
    });
    const plexMock = await startMockPlexServer({
      token: 'plex-super-secret-token',
      machineIdentifier: 'plex-machine-99',
      musicSectionId: '2',
    });

    const dataDir = createTempDataDir('tunesync-local-creds-');
    const bundle = await buildServer({
      dataDir,
      enableScheduler: false,
    });
    cleanups.push(async () => {
      await bundle.app.close();
      bundle.ctx.sqlite.close();
    });

    // Connect all 3 local media accounts via real routes
    const navRes = await bundle.app.inject({
      method: 'POST',
      url: '/api/accounts/navidrome/connect',
      payload: {
        displayName: 'Nav Original',
        serverUrl: navMock.url,
        username: 'navuser',
        password: 'nav-super-secret-password',
      },
    });
    expect(navRes.statusCode).toBe(201);
    const navAcc = navRes.json<PlatformAccountDto>();

    const jfRes = await bundle.app.inject({
      method: 'POST',
      url: '/api/accounts/jellyfin/connect',
      payload: {
        displayName: 'Jellyfin Original',
        serverUrl: jfMock.url,
        apiKey: 'jf-super-secret-api-key',
      },
    });
    expect(jfRes.statusCode).toBe(201);
    const jfAcc = jfRes.json<PlatformAccountDto>();

    const plexRes = await bundle.app.inject({
      method: 'POST',
      url: '/api/accounts/plex/connect',
      payload: {
        displayName: 'Plex Original',
        serverUrl: plexMock.url,
        token: 'plex-super-secret-token',
      },
    });
    expect(plexRes.statusCode).toBe(201);
    const plexAcc = plexRes.json<PlatformAccountDto>();

    // PATCH /api/accounts/:id/credentials omitting secrets -> preserves existing secret & stays ACTIVE
    const patchNavRes = await bundle.app.inject({
      method: 'PATCH',
      url: `/api/accounts/${navAcc.id}/credentials`,
      payload: {
        displayName: 'Nav Renamed Without Password',
        username: 'navuser',
      },
    });
    expect(patchNavRes.statusCode).toBe(200);
    const patchedNav = patchNavRes.json<PlatformAccountDto>();
    expect(patchedNav.displayName).toBe('Nav Renamed Without Password');
    expect(patchedNav.healthStatus).toBe('ACTIVE');

    const patchJfRes = await bundle.app.inject({
      method: 'PATCH',
      url: `/api/accounts/${jfAcc.id}/credentials`,
      payload: {
        displayName: 'Jellyfin Renamed Without Key',
      },
    });
    expect(patchJfRes.statusCode).toBe(200);
    expect(patchJfRes.json<PlatformAccountDto>().healthStatus).toBe('ACTIVE');

    const patchPlexRes = await bundle.app.inject({
      method: 'PATCH',
      url: `/api/accounts/${plexAcc.id}/credentials`,
      payload: {
        displayName: 'Plex Renamed Without Token',
        musicSectionId: '2',
      },
    });
    expect(patchPlexRes.statusCode).toBe(200);
    expect(patchPlexRes.json<PlatformAccountDto>().healthStatus).toBe('ACTIVE');

    // Verify exportBackupData({ includeCredentials: false }) redacts all 3 local media secrets
    const redactedBackup: TunesyncBackupPayload = exportBackupData(bundle.ctx, bundle.syncService, {
      includeCredentials: false,
    });
    const navExport = redactedBackup.accounts.find((a) => a.id === navAcc.id)!;
    const jfExport = redactedBackup.accounts.find((a) => a.id === jfAcc.id)!;
    const plexExport = redactedBackup.accounts.find((a) => a.id === plexAcc.id)!;

    expect(navExport.hasCredentials).toBe(false);
    expect(navExport.credentials?.serverUrl).toBe(navMock.url);
    expect(navExport.credentials?.username).toBe('navuser');
    expect(navExport.credentials).not.toHaveProperty('password');

    expect(jfExport.hasCredentials).toBe(false);
    expect(jfExport.credentials?.serverUrl).toBe(jfMock.url);
    expect(jfExport.credentials?.userId).toBe('jf-admin-id');
    expect(jfExport.credentials).not.toHaveProperty('apiKey');
    expect(jfExport.credentials).not.toHaveProperty('password');

    expect(plexExport.hasCredentials).toBe(false);
    expect(plexExport.credentials?.serverUrl).toBe(plexMock.url);
    expect(plexExport.credentials?.musicSectionId).toBe('2');
    expect(plexExport.credentials).not.toHaveProperty('token');

    const redactedSerialized = JSON.stringify(redactedBackup);
    expect(redactedSerialized).not.toContain('nav-super-secret-password');
    expect(redactedSerialized).not.toContain('jf-super-secret-api-key');
    expect(redactedSerialized).not.toContain('plex-super-secret-token');

    // Verify includeCredentials: true still retains secrets for full backups
    const fullBackup = exportBackupData(bundle.ctx, bundle.syncService, {
      includeCredentials: true,
    });
    expect(fullBackup.accounts.find((a) => a.id === navAcc.id)?.credentials?.password).toBe(
      'nav-super-secret-password',
    );
    expect(fullBackup.accounts.find((a) => a.id === jfAcc.id)?.credentials?.apiKey).toBe(
      'jf-super-secret-api-key',
    );
    expect(fullBackup.accounts.find((a) => a.id === plexAcc.id)?.credentials?.token).toBe(
      'plex-super-secret-token',
    );
  });

  it('supports Plex createPlaylist with initialTrackIds (no empty-URI HTTP 400), Jellyfin non-admin auth without password leak, no duplicate missing-track webhook/review_queue on retry, and Navidrome year=0 hygiene', async () => {
    // 1. Plex createPlaylist with initialTrackIds + commitTransferTracks only calls addTracks for overflow (>50)
    const plexCreateUris: string[] = [];
    const plexPutUris: string[] = [];
    const plexStrictServer = http.createServer((req, res) => {
      const parsedUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
      const pathname = parsedUrl.pathname;
      const method = (req.method ?? 'GET').toUpperCase();
      const sendPlex = (container: Record<string, unknown>) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ MediaContainer: container }));
      };
      if (method === 'GET' && pathname === '/') {
        sendPlex({ machineIdentifier: 'strict-plex-m1', friendlyName: 'Strict Plex', version: '1.41.5' });
        return;
      }
      if (method === 'POST' && pathname === '/playlists') {
        const uri = parsedUrl.searchParams.get('uri') ?? '';
        plexCreateUris.push(uri);
        const prefix = 'server://strict-plex-m1/com.plexapp.plugins.library/library/metadata/';
        const ids = uri.startsWith(prefix) ? uri.slice(prefix.length).split(',').filter(Boolean) : [];
        if (ids.length === 0) {
          res.writeHead(400, { 'Content-Type': 'text/plain' });
          res.end('Empty playlist URI rejected');
          return;
        }
        sendPlex({ Metadata: [{ ratingKey: 'pl-strict-1', title: 'New Plex PL', leafCount: ids.length, smart: false }] });
        return;
      }
      if (method === 'PUT' && pathname === '/playlists/pl-strict-1/items') {
        plexPutUris.push(parsedUrl.searchParams.get('uri') ?? '');
        sendPlex({});
        return;
      }
      res.writeHead(404);
      res.end('Not found');
    });
    const plexStrictUrl = await listenLocalServer(plexStrictServer);

    // 2. Non-admin Jellyfin server: /Users and /System/Info return 403, while /Users/Me, /Users/:id, /System/Info/Public return 200
    const jfNonAdminServer = http.createServer(async (req, res) => {
      const parsedUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
      const pathname = parsedUrl.pathname;
      const method = (req.method ?? 'GET').toUpperCase();
      if (method === 'POST' && pathname === '/Users/AuthenticateByName') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ AccessToken: 'nonadmin-tok', User: { Id: 'u-nonadmin-7' } }));
        return;
      }
      if (pathname === '/Users' || pathname === '/System/Info') {
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('Forbidden: Admin required');
        return;
      }
      if (method === 'GET' && pathname === '/Users/Me') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ Id: 'u-nonadmin-7', Name: 'NormalUser', Policy: { IsAdministrator: false } }));
        return;
      }
      if (method === 'GET' && pathname === '/Users/u-nonadmin-7') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ Id: 'u-nonadmin-7', Name: 'NormalUser' }));
        return;
      }
      if (method === 'GET' && pathname === '/System/Info/Public') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ServerName: 'NonAdmin Jellyfin', Version: '10.10.5' }));
        return;
      }
      res.writeHead(404);
      res.end('Not found');
    });
    const jfNonAdminUrl = await listenLocalServer(jfNonAdminServer);

    // Verify Jellyfin non-admin token health check & password stripped from onCredentialsUpdated
    const jfAdapter = new JellyfinAdapter();
    let persistedCreds: JellyfinCredentials | undefined;
    const jfCtx: AccountContext<JellyfinCredentials> = {
      id: 'jf-nonadmin-test',
      platform: 'jellyfin',
      displayName: 'JF NonAdmin',
      storefront: null,
      authMode: 'user_password',
      credentials: {
        serverUrl: jfNonAdminUrl,
        username: 'normaluser',
        password: 'plain-password-must-be-removed',
      },
      onCredentialsUpdated: async (u) => {
        persistedCreds = u;
      },
    };
    const jfHealth = await jfAdapter.checkAuthHealth(jfCtx);
    expect(jfHealth.status).toBe('ACTIVE');
    expect(jfHealth.message).toContain('NonAdmin Jellyfin');
    expect(persistedCreds?.apiKey).toBe('nonadmin-tok');
    expect(persistedCreds?.userId).toBe('u-nonadmin-7');
    expect(persistedCreds?.password).toBeUndefined();

    // Also test non-admin API key without userId (uses /Users/Me instead of 403 /Users)
    const jfTokenCtx: AccountContext<JellyfinCredentials> = {
      id: 'jf-nonadmin-tok',
      platform: 'jellyfin',
      displayName: 'JF NonAdmin Tok',
      storefront: null,
      authMode: 'api_key',
      credentials: { serverUrl: jfNonAdminUrl, apiKey: 'nonadmin-tok' },
    };
    const jfTokHealth = await jfAdapter.checkAuthHealth(jfTokenCtx);
    expect(jfTokHealth.status).toBe('ACTIVE');

    // 3. Test Plex Transfer commit creating a brand-new playlist via Fastify
    const navMock = await startMockNavidromeServer({
      username: 'nav0',
      password: 'pw0',
      initialCatalog: [{ id: 's-y0', title: 'ZeroYear', artist: 'Art', year: 0, duration: 200 }],
      initialPlaylists: [{ id: 'nav-pl-retry', name: 'Retry PL', entry: [] }],
    });
    const webhookMock = await startMockWebhookServer();

    const dataDir = createTempDataDir('tunesync-hardening-e2e-');
    const qqTrackMissing: CanonicalTrack = {
      platform: 'qqmusic',
      trackId: 'qq-still-missing',
      title: '永远缺失的歌',
      artists: ['未知歌手'],
      durationMs: 210_000,
    };
    const bundle = await buildServer({
      dataDir,
      adapters: new AdapterRegistry({
        qqmusic: new MockOnlineSourceAdapter('qqmusic', { 'qq-miss-pl': [qqTrackMissing] }),
      }),
      enableScheduler: false,
    });
    cleanups.push(async () => {
      await bundle.app.close();
      bundle.ctx.sqlite.close();
    });

    // Verify Navidrome year === 0 produces releaseDate === undefined
    const navAdapter = new NavidromeAdapter();
    const navTracks = await navAdapter.searchTracks(
      {
        id: 'nav-y0',
        platform: 'navidrome',
        displayName: 'Nav',
        storefront: null,
        authMode: 'subsonic_token',
        credentials: { serverUrl: navMock.url, username: 'nav0', password: 'pw0' },
      },
      { title: 'ZeroYear', artists: ['Art'] },
    );
    expect(navTracks[0]?.releaseDate).toBeUndefined();

    // Connect strict Plex account & commit 52 tracks to a new playlist
    const plexConnRes = await bundle.app.inject({
      method: 'POST',
      url: '/api/accounts/plex/connect',
      payload: { displayName: 'Strict Plex', serverUrl: plexStrictUrl, token: 'strict-tok' },
    });
    expect(plexConnRes.statusCode).toBe(201);
    const plexAcc = plexConnRes.json<PlatformAccountDto>();

    const trackIds52 = Array.from({ length: 52 }, (_, i) => `rk-${i + 1}`);
    const commitRes = await bundle.app.inject({
      method: 'POST',
      url: '/api/transfer/commit',
      payload: {
        targetAccountId: plexAcc.id,
        createPlaylistName: 'New Plex PL',
        trackIds: trackIds52,
      },
    });
    expect(commitRes.statusCode).toBe(200);
    expect(plexCreateUris).toHaveLength(1);
    expect(plexCreateUris[0]).toContain('rk-1,rk-2');
    expect(plexCreateUris[0]).not.toContain('rk-51');
    expect(plexPutUris).toHaveLength(1);
    expect(plexPutUris[0]).toContain('rk-51,rk-52');

    // 4. Verify retry of still-NOT_FOUND track does NOT re-fire webhook and does NOT duplicate review_queue rows
    const qqAcc = (
      await bundle.app.inject({
        method: 'POST',
        url: '/api/accounts/qqmusic',
        payload: { displayName: 'QQ Miss', mode: 'public_only' },
      })
    ).json<{ id: string }>();
    const navAcc = (
      await bundle.app.inject({
        method: 'POST',
        url: '/api/accounts/navidrome/connect',
        payload: { displayName: 'Nav Miss', serverUrl: navMock.url, username: 'nav0', password: 'pw0' },
      })
    ).json<PlatformAccountDto>();

    await bundle.app.inject({
      method: 'PUT',
      url: '/api/settings/notifications',
      payload: {
        enabled: true,
        provider: 'webhook',
        onMissingTracks: true,
        missingTrackWebhookUrl: `${webhookMock.url}/hooks/missing`,
      },
    });

    const rule = (
      await bundle.app.inject({
        method: 'POST',
        url: '/api/rules',
        payload: {
          name: 'Retry Dedup Rule',
          sourceAccountId: qqAcc.id,
          sourcePlaylistId: 'qq-miss-pl',
          targetAccountId: navAcc.id,
          targetPlaylistId: 'nav-pl-retry',
          syncMode: 'APPEND_ONLY',
          versionPolicy: 'PREFER_STUDIO',
        },
      })
    ).json<SyncRuleDto>();

    // First sync: fires 1 webhook and creates 1 unresolved review_queue row
    const firstRun = (
      await bundle.app.inject({
        method: 'POST',
        url: `/api/rules/${rule.id}/sync`,
        payload: { force: true },
      })
    ).json<SyncRunDto>();
    expect(firstRun.notFoundCount).toBe(1);
    expect(webhookMock.received).toHaveLength(1);
    expect(bundle.ctx.db.select().from(reviewQueue).all().filter((r) => !r.resolved)).toHaveLength(1);

    // Retry while track is STILL missing: MUST NOT fire a 2nd webhook and MUST NOT duplicate review_queue rows
    const retryRes = await bundle.app.inject({
      method: 'POST',
      url: `/api/rules/${rule.id}/retry-not-found`,
      payload: { triggerLibraryScan: false },
    });
    expect(retryRes.statusCode).toBe(200);
    expect(webhookMock.received).toHaveLength(1);
    expect(bundle.ctx.db.select().from(reviewQueue).all().filter((r) => !r.resolved)).toHaveLength(1);
  });
});
