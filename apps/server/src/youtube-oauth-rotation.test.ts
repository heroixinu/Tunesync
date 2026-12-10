import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { buildServer } from './app.js';
import { decryptJson, platformAccounts } from './db/index.js';
import {
  mergeRotatedYouTubeSetCookies,
  parseIso8601DurationMs,
  YouTubeAdapter,
  type AccountContext,
  type YouTubeCredentials,
} from './adapters/index.js';

const tempDirs: string[] = [];
const activeServers: http.Server[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tunesync-yt-oauth-'));
  tempDirs.push(dir);
  return dir;
}

async function listenHttp(server: http.Server): Promise<string> {
  activeServers.push(server);
  return new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo;
      resolve(`http://127.0.0.1:${addr.port}`);
    });
    server.on('error', reject);
  });
}

afterEach(async () => {
  delete process.env.GOOGLE_OAUTH_TOKEN_URL;
  delete process.env.YOUTUBE_DATA_API_BASE;
  delete process.env.YOUTUBE_API_BASE;
  while (activeServers.length > 0) {
    const s = activeServers.pop()!;
    await new Promise<void>((resolve) => s.close(() => resolve()));
  }
  while (tempDirs.length > 0) {
    const d = tempDirs.pop()!;
    fs.rmSync(d, { recursive: true, force: true });
  }
});

describe('YouTube Set-Cookie Auto-Rotation Persistence (Part B)', () => {
  it('merges rotated allowlisted Google session cookies while ignoring tracking and Max-Age=0 deletions', () => {
    const headers = new Headers();
    headers.append('set-cookie', '__Secure-1PSIDTS=new_ts_token_2; Path=/; Secure; HttpOnly');
    headers.append('set-cookie', 'SIDCC=rotated_sidcc_99; Path=/');
    headers.append('set-cookie', 'NID=ads_cookie_drop; Path=/');
    headers.append('set-cookie', 'SAPISID=deleted; Max-Age=0; Path=/');

    const res = new Response('{}', { status: 200, headers });
    const merged = mergeRotatedYouTubeSetCookies(
      'SAPISID=orig_sap; __Secure-1PSIDTS=old_ts_1; SID=keep_sid',
      res,
      'youtube',
    );
    expect(merged.changed).toBe(true);
    expect(merged.rotatedKeys).toEqual(['__Secure-1PSIDTS', 'SIDCC']);
    expect(merged.nextCookie).toContain('SAPISID=orig_sap');
    expect(merged.nextCookie).toContain('__Secure-1PSIDTS=new_ts_token_2');
    expect(merged.nextCookie).toContain('SIDCC=rotated_sidcc_99');
    expect(merged.nextCookie).not.toContain('NID=');
  });

  it('persists rotated Set-Cookie headers through YouTubeAdapter.onCredentialsUpdated', async () => {
    const mockInnerTube = http.createServer((_req, res) => {
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Set-Cookie', [
        '__Secure-3PSIDTS=fresh_rotated_3psidts; Path=/; Secure',
        'SIDCC=fresh_sidcc_val; Path=/',
      ]);
      res.end(
        JSON.stringify({
          actions: [
            {
              openPopupAction: {
                popup: {
                  multiPageMenuRenderer: {
                    header: {
                      activeAccountHeaderRenderer: {
                        accountName: { simpleText: 'Test Listener' },
                      },
                    },
                  },
                },
              },
            },
          ],
        }),
      );
    });
    process.env.YOUTUBE_API_BASE = await listenHttp(mockInnerTube);

    const adapter = new YouTubeAdapter();
    let persistedCookie = '';
    const account: AccountContext<YouTubeCredentials> = {
      id: 'yt-rot-1',
      platform: 'youtube',
      displayName: 'My YouTube',
      storefront: 'US',
      authMode: 'cookie',
      credentials: {
        mode: 'cookie',
        cookie: 'SAPISID=sap123; __Secure-3PSIDTS=stale_val; SID=sid123',
        region: 'US',
        language: 'zh-CN',
      },
      onCredentialsUpdated: async (updated) => {
        persistedCookie = updated.cookie ?? '';
      },
    };

    const health = await adapter.checkAuthHealth(account);
    expect(health.status).toBe('ACTIVE');
    expect(persistedCookie).toContain('__Secure-3PSIDTS=fresh_rotated_3psidts');
    expect(persistedCookie).toContain('SIDCC=fresh_sidcc_val');
    expect(persistedCookie).toContain('SAPISID=sap123');
  });
});

describe('YouTube Official OAuth 2.0 + Public InnerTube Hybrid Mode (Part A)', () => {
  it('parses ISO-8601 durations cleanly', () => {
    expect(parseIso8601DurationMs('PT4M13S')).toBe(253_000);
    expect(parseIso8601DurationMs('PT1H2M3S')).toBe(3_723_000);
    expect(parseIso8601DurationMs('PT45S')).toBe(45_000);
    expect(parseIso8601DurationMs('INVALID')).toBeUndefined();
  });

  it('completes OAuth 2.0 PKCE flow, auto-refreshes expired tokens, manages playlists via Data API v3, and searches via public InnerTube with zero API quota', async () => {
    let refreshCalls = 0;
    let innerTubeSearchCalls = 0;
    const insertedVideos: string[] = [];
    const deletedPlaylistItems: string[] = [];

    const mockGoogle = http.createServer(async (req, res) => {
      const urlObj = new URL(req.url ?? '/', 'http://127.0.0.1');
      let rawBody = '';
      for await (const chunk of req) rawBody += String(chunk);
      res.setHeader('Content-Type', 'application/json');

      // OAuth token endpoint
      if (urlObj.pathname === '/token') {
        const params = new URLSearchParams(rawBody);
        const grant = params.get('grant_type');
        if (grant === 'authorization_code') {
          res.end(
            JSON.stringify({
              access_token: 'google_access_initial',
              refresh_token: 'google_refresh_permanent',
              expires_in: 3600,
            }),
          );
          return;
        }
        if (grant === 'refresh_token') {
          refreshCalls++;
          res.end(
            JSON.stringify({
              access_token: 'google_access_refreshed',
              expires_in: 3600,
            }),
          );
          return;
        }
      }

      // Public InnerTube search endpoint (must NOT receive Authorization Bearer)
      if (urlObj.pathname === '/innertube/search') {
        innerTubeSearchCalls++;
        expect(req.headers.authorization).toBeUndefined();
        res.end(
          JSON.stringify({
            contents: {
              twoColumnSearchResultsRenderer: {
                primaryContents: {
                  sectionListRenderer: {
                    contents: [
                      {
                        itemSectionRenderer: {
                          contents: [
                            {
                              videoRenderer: {
                                videoId: 'ytSearch001',
                                title: { runs: [{ text: 'Sia - Chandelier (Official Video)' }] },
                                ownerText: { runs: [{ text: 'Sia' }] },
                                lengthText: { simpleText: '3:51' },
                              },
                            },
                          ],
                        },
                      },
                    ],
                  },
                },
              },
            },
          }),
        );
        return;
      }

      // Data API v3 endpoints (must carry Bearer token)
      if (!req.headers.authorization?.startsWith('Bearer ')) {
        res.statusCode = 401;
        res.end(JSON.stringify({ error: { message: 'Missing Bearer token' } }));
        return;
      }

      if (urlObj.pathname === '/youtube/v3/channels') {
        res.end(
          JSON.stringify({
            items: [{ snippet: { title: 'My Music Channel', customUrl: '@mymusic' } }],
          }),
        );
        return;
      }

      if (urlObj.pathname === '/youtube/v3/playlists' && req.method === 'GET') {
        res.end(
          JSON.stringify({
            items: [
              {
                id: 'PL_CUSTOM_1',
                snippet: { title: '我喜欢的歌' },
                contentDetails: { itemCount: 2 },
              },
            ],
          }),
        );
        return;
      }

      if (urlObj.pathname === '/youtube/v3/playlists' && req.method === 'POST') {
        const parsed = JSON.parse(rawBody) as { snippet?: { title?: string } };
        res.end(
          JSON.stringify({
            id: 'PL_NEW_99',
            snippet: { title: parsed.snippet?.title ?? 'New List' },
          }),
        );
        return;
      }

      if (urlObj.pathname === '/youtube/v3/playlistItems' && req.method === 'GET') {
        res.end(
          JSON.stringify({
            items: [
              {
                id: 'PLI_1',
                snippet: {
                  title: 'Sia - Chandelier (Official Video)',
                  videoOwnerChannelTitle: 'Sia',
                  videoOwnerChannelId: 'UC_SIA_01',
                  resourceId: { videoId: 'ytSearch001' },
                },
                contentDetails: { videoId: 'ytSearch001' },
                status: { privacyStatus: 'public' },
              },
              {
                id: 'PLI_2',
                snippet: {
                  title: 'Deleted video',
                  resourceId: { videoId: 'ytDead002' },
                },
                contentDetails: { videoId: 'ytDead002' },
                status: { privacyStatus: 'privacyStatusUnspecified' },
              },
            ],
          }),
        );
        return;
      }

      if (urlObj.pathname === '/youtube/v3/videos' && req.method === 'GET') {
        res.end(
          JSON.stringify({
            items: [
              {
                id: 'ytSearch001',
                snippet: {
                  channelTitle: 'Sia',
                  channelId: 'UC_SIA_01',
                  tags: ['Sia', 'Official Video'],
                },
                contentDetails: { duration: 'PT3M51S', definition: 'hd' },
                statistics: { viewCount: '2700000000' },
              },
            ],
          }),
        );
        return;
      }

      if (urlObj.pathname === '/youtube/v3/playlistItems' && req.method === 'POST') {
        const parsed = JSON.parse(rawBody) as {
          snippet?: { resourceId?: { videoId?: string } };
        };
        if (parsed.snippet?.resourceId?.videoId) {
          insertedVideos.push(parsed.snippet.resourceId.videoId);
        }
        res.end(JSON.stringify({ id: 'PLI_ADDED_1' }));
        return;
      }

      if (urlObj.pathname === '/youtube/v3/playlistItems' && req.method === 'DELETE') {
        const itemId = urlObj.searchParams.get('id');
        if (itemId) deletedPlaylistItems.push(itemId);
        res.statusCode = 204;
        res.end();
        return;
      }

      res.statusCode = 404;
      res.end(JSON.stringify({ error: { message: `Unhandled ${req.method} ${urlObj.pathname}` } }));
    });

    const baseUrl = await listenHttp(mockGoogle);
    process.env.GOOGLE_OAUTH_TOKEN_URL = `${baseUrl}/token`;
    process.env.YOUTUBE_DATA_API_BASE = `${baseUrl}/youtube/v3`;
    process.env.YOUTUBE_API_BASE = `${baseUrl}/innertube`;

    const dataDir = createTempDir();
    const server = await buildServer({ dataDir, enableScheduler: false });

    try {
      // 1) Connect YouTube in OAuth 2.0 mode -> returns Google authUrl with offline/consent/PKCE
      const connectRes = await server.app.inject({
        method: 'POST',
        url: '/api/accounts/youtube/connect',
        payload: {
          displayName: 'OAuth YouTube',
          mode: 'oauth',
          clientId: 'google-client-123.apps.googleusercontent.com',
          clientSecret: 'GOCSPX-secret',
          redirectUri: 'http://127.0.0.1:3000/api/auth/youtube/callback',
          region: 'US',
        },
      });
      expect(connectRes.statusCode).toBe(201);
      const connectJson = connectRes.json<{
        account: { id: string; authMode: string };
        accountId: string;
        authUrl: string;
      }>();
      expect(connectJson.account.authMode).toBe('oauth');
      const authUrlObj = new URL(connectJson.authUrl);
      expect(authUrlObj.searchParams.get('access_type')).toBe('offline');
      expect(authUrlObj.searchParams.get('prompt')).toBe('consent');
      expect(authUrlObj.searchParams.get('code_challenge_method')).toBe('S256');
      const state = authUrlObj.searchParams.get('state')!;
      expect(state).toBeTruthy();

      // 2) Simulate Google OAuth callback
      const cbRes = await server.app.inject({
        method: 'GET',
        url: `/api/auth/youtube/callback?code=mock_code_777&state=${encodeURIComponent(state)}`,
      });
      expect(cbRes.statusCode).toBe(302);
      expect(cbRes.headers.location).toBe('/accounts?youtube_connected=1');

      // Verify account is ACTIVE and refresh_token persisted
      const accRow = server.ctx.db.select().from(platformAccounts).all()[0]!;
      expect(accRow.healthStatus).toBe('ACTIVE');
      expect(accRow.healthMessage).toContain('My Music Channel');
      const savedCreds = decryptJson<YouTubeCredentials>(accRow.credentialsEncrypted, dataDir);
      expect(savedCreds.refreshToken).toBe('google_refresh_permanent');

      // 3) Force-expire accessToken and verify automatic refresh_token renewal on next API call
      const accountCtx = server.syncService.loadAccountContext(connectJson.accountId) as AccountContext<YouTubeCredentials>;
      accountCtx.credentials = { ...accountCtx.credentials, expiresAt: Date.now() - 10_000 };
      const adapter = new YouTubeAdapter();

      const playlists = await adapter.listUserPlaylists(accountCtx);
      expect(refreshCalls).toBe(1);
      expect(playlists.some((p) => p.id === 'PL_CUSTOM_1' && p.trackCount === 2)).toBe(true);

      // 4) Playlist tracks via Data API v3 enrich duration, HD, views, tags & detect deleted videos
      const tracks = await adapter.getPlaylistTracks(accountCtx, 'PL_CUSTOM_1');
      expect(tracks).toHaveLength(2);
      expect(tracks[0]?.durationMs).toBe(231_000);
      expect(tracks[0]?.videoHasHd).toBe(true);
      expect(tracks[0]?.videoViewCount).toBe(2_700_000_000);
      expect(tracks[1]?.availability).toBe('UNAVAILABLE');

      // 5) Add, Remove, and Create playlist via Data API v3
      await adapter.addTracks(accountCtx, 'PL_CUSTOM_1', ['ytNewVideo88']);
      expect(insertedVideos).toEqual(['ytNewVideo88']);

      await adapter.removeTracks(accountCtx, 'PL_CUSTOM_1', ['ytSearch001']);
      expect(deletedPlaylistItems).toEqual(['PLI_1']);

      const createdPl = await adapter.createPlaylist(accountCtx, { name: 'Synced MV' });
      expect(createdPl.id).toBe('PL_NEW_99');

      // 6) Search uses unauthenticated public InnerTube (zero Data API quota!)
      const searchResults = await adapter.searchTracks(accountCtx, {
        title: 'Chandelier',
        artists: ['Sia'],
      });
      expect(innerTubeSearchCalls).toBeGreaterThan(0);
      expect(searchResults[0]?.trackId).toBe('ytSearch001');
    } finally {
      await server.app.close();
      server.ctx.sqlite.close();
    }
  });
});
