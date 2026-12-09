import { eq } from 'drizzle-orm';
import {
  PlatformSchema,
  TrackVersionTypeSchema,
  type LibraryFiltersDto,
  type LibraryListResponseDto,
  type LibraryTrackDto,
  type LibraryTrackMappingBadge,
  type LibraryTracksQuery,
  type Platform,
  type TrackPreviewQuery,
  type TrackPreviewResolveDto,
  type TrackVersionType,
} from '@tunesync/shared';
import {
  deadTrackFindings,
  platformAccounts,
  syncRules,
  syncTrackMappings,
  trackCatalogCache,
  type DbContext,
} from '../db/index.js';

const DEFAULT_DEEZER_API_BASE = 'https://api.deezer.com';
const DEFAULT_ITUNES_API_BASE = 'https://itunes.apple.com';
const PREVIEW_USER_AGENT = 'Tunesync/1.0 (+https://github.com/listill/Tunesync)';
const PREVIEW_TIMEOUT_MS = 6_000;

interface ExtraSourceEntry {
  accountId: string;
  playlistId?: string;
  playlistName?: string;
}

interface EnrichedLibraryEntry {
  dto: LibraryTrackDto;
  ruleIds: Set<string>;
  accountIds: Set<string>;
}

function safeParseArtists(json: string | null | undefined): string[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.map((v) => String(v ?? '').trim()).filter(Boolean);
    }
  } catch {
    // Ignore malformed JSON
  }
  return [];
}

function safeParseExtraSources(json: string | null | undefined): ExtraSourceEntry[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.filter(
        (item): item is ExtraSourceEntry =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as { accountId?: unknown }).accountId === 'string',
      );
    }
  } catch {
    // Ignore malformed JSON
  }
  return [];
}

function parsePlatformSafe(value: string | null | undefined): Platform | null {
  if (!value) return null;
  const parsed = PlatformSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function parsePlatformFromTrackKey(trackKey: string | null | undefined): Platform | null {
  if (!trackKey) return null;
  const idx = trackKey.indexOf(':');
  if (idx <= 0) return null;
  return parsePlatformSafe(trackKey.slice(0, idx));
}

function parseVersionTypeSafe(value: string | null | undefined): TrackVersionType {
  const parsed = TrackVersionTypeSchema.safeParse(value);
  return parsed.success ? parsed.data : 'UNKNOWN';
}

function buildLibraryIndex(ctx: DbContext): {
  entries: EnrichedLibraryEntry[];
  accounts: Array<{ id: string; platform: Platform; displayName: string }>;
  rules: Array<{
    id: string;
    name: string;
    sourcePlatform: Platform;
    targetPlatform: Platform;
    sourcePlaylistName: string | null;
    targetPlaylistName: string | null;
  }>;
} {
  const accountRows = ctx.db.select().from(platformAccounts).all();
  const ruleRows = ctx.db.select().from(syncRules).all();
  const mappingRows = ctx.db.select().from(syncTrackMappings).all();
  const trackRows = ctx.db.select().from(trackCatalogCache).all();
  const openDeadRows = ctx.db
    .select()
    .from(deadTrackFindings)
    .where(eq(deadTrackFindings.status, 'OPEN'))
    .all();

  const accountMap = new Map<string, { id: string; platform: Platform; displayName: string }>();
  for (const row of accountRows) {
    const platform = parsePlatformSafe(row.platform);
    if (!platform) continue;
    accountMap.set(row.id, {
      id: row.id,
      platform,
      displayName: row.displayName,
    });
  }

  interface RuleMeta {
    id: string;
    name: string;
    sourceAccountId: string;
    targetAccountId: string;
    sourcePlatform: Platform;
    targetPlatform: Platform;
    sourcePlaylistName: string | null;
    targetPlaylistName: string | null;
    involvedAccountIds: string[];
  }

  const ruleMap = new Map<string, RuleMeta>();
  for (const row of ruleRows) {
    const sourceAcc = accountMap.get(row.sourceAccountId);
    const targetAcc = accountMap.get(row.targetAccountId);
    if (!sourceAcc || !targetAcc) continue;

    const extraSources = safeParseExtraSources(row.extraSourcesJson);
    const involvedAccountIds = new Set<string>([row.sourceAccountId, row.targetAccountId]);
    for (const extra of extraSources) {
      if (extra.accountId) {
        involvedAccountIds.add(extra.accountId);
      }
    }

    ruleMap.set(row.id, {
      id: row.id,
      name: row.name,
      sourceAccountId: row.sourceAccountId,
      targetAccountId: row.targetAccountId,
      sourcePlatform: sourceAcc.platform,
      targetPlatform: targetAcc.platform,
      sourcePlaylistName: row.sourcePlaylistName ?? null,
      targetPlaylistName: row.targetPlaylistName ?? null,
      involvedAccountIds: Array.from(involvedAccountIds),
    });
  }

  // Build open dead track lookup keyed by `${platform}:${trackId}`
  const deadMap = new Map<string, { reason: string; accountIds: Set<string> }>();
  for (const dead of openDeadRows) {
    const key = `${dead.platform}:${dead.trackId}`;
    const existing = deadMap.get(key);
    if (existing) {
      existing.accountIds.add(dead.accountId);
    } else {
      deadMap.set(key, {
        reason: dead.reason,
        accountIds: new Set([dead.accountId]),
      });
    }
  }

  // Group mappings by track cacheKey (for both sourceTrackKey and targetTrackKey)
  interface TrackAssoc {
    ruleMap: Map<string, { id: string; name: string; playlistName: string | null }>;
    accountIds: Set<string>;
    mappedPlatforms: Set<Platform>;
    mappings: LibraryTrackMappingBadge[];
    mappingDedup: Set<string>;
  }

  const assocByTrackKey = new Map<string, TrackAssoc>();

  const getOrCreateAssoc = (trackKey: string): TrackAssoc => {
    let assoc = assocByTrackKey.get(trackKey);
    if (!assoc) {
      assoc = {
        ruleMap: new Map(),
        accountIds: new Set(),
        mappedPlatforms: new Set(),
        mappings: [],
        mappingDedup: new Set(),
      };
      assocByTrackKey.set(trackKey, assoc);
    }
    return assoc;
  };

  for (const m of mappingRows) {
    const rule = ruleMap.get(m.ruleId);
    if (!rule) continue;

    const sourcePlatform =
      parsePlatformFromTrackKey(m.sourceTrackKey) ?? rule.sourcePlatform;
    const targetPlatform =
      parsePlatformFromTrackKey(m.targetTrackKey) ?? rule.targetPlatform;

    // Source track side
    const srcAssoc = getOrCreateAssoc(m.sourceTrackKey);
    if (!srcAssoc.ruleMap.has(rule.id)) {
      srcAssoc.ruleMap.set(rule.id, {
        id: rule.id,
        name: rule.name,
        playlistName: rule.sourcePlaylistName ?? rule.targetPlaylistName,
      });
    }
    for (const accId of rule.involvedAccountIds) {
      srcAssoc.accountIds.add(accId);
    }
    srcAssoc.mappedPlatforms.add(sourcePlatform);
    if (m.targetTrackKey || m.status === 'SYNCED' || m.status === 'DEGRADED') {
      srcAssoc.mappedPlatforms.add(targetPlatform);
    }
    const srcBadgeKey = `${rule.id}:${targetPlatform}:${m.status}`;
    if (!srcAssoc.mappingDedup.has(srcBadgeKey)) {
      srcAssoc.mappingDedup.add(srcBadgeKey);
      srcAssoc.mappings.push({
        ruleId: rule.id,
        ruleName: rule.name,
        targetPlatform,
        targetPlaylistName: rule.targetPlaylistName,
        status: m.status,
      });
    }

    // Target track side (when mapped to a target track)
    if (m.targetTrackKey) {
      const tgtAssoc = getOrCreateAssoc(m.targetTrackKey);
      if (!tgtAssoc.ruleMap.has(rule.id)) {
        tgtAssoc.ruleMap.set(rule.id, {
          id: rule.id,
          name: rule.name,
          playlistName: rule.targetPlaylistName ?? rule.sourcePlaylistName,
        });
      }
      for (const accId of rule.involvedAccountIds) {
        tgtAssoc.accountIds.add(accId);
      }
      tgtAssoc.mappedPlatforms.add(targetPlatform);
      tgtAssoc.mappedPlatforms.add(sourcePlatform);

      const tgtBadgeKey = `${rule.id}:${sourcePlatform}:${m.status}`;
      if (!tgtAssoc.mappingDedup.has(tgtBadgeKey)) {
        tgtAssoc.mappingDedup.add(tgtBadgeKey);
        tgtAssoc.mappings.push({
          ruleId: rule.id,
          ruleName: rule.name,
          targetPlatform: sourcePlatform,
          targetPlaylistName: rule.sourcePlaylistName,
          status: m.status,
        });
      }
    }
  }

  const entries: EnrichedLibraryEntry[] = [];

  for (const row of trackRows) {
    const platform = parsePlatformSafe(row.platform);
    if (!platform) continue;

    const artists = safeParseArtists(row.artistsJson);
    const versionType = parseVersionTypeSafe(row.versionType);
    const assoc = assocByTrackKey.get(row.cacheKey);

    const deadInfo =
      deadMap.get(`${platform}:${row.trackId}`) ?? deadMap.get(row.cacheKey);

    const mappedPlatformsSet = new Set<Platform>([platform]);
    if (assoc) {
      for (const p of assoc.mappedPlatforms) {
        mappedPlatformsSet.add(p);
      }
    }

    const accountIds = new Set<string>();
    if (assoc) {
      for (const accId of assoc.accountIds) {
        accountIds.add(accId);
      }
    }
    if (deadInfo) {
      for (const accId of deadInfo.accountIds) {
        accountIds.add(accId);
      }
    }

    const rules = assoc ? Array.from(assoc.ruleMap.values()) : [];
    const ruleIds = new Set<string>(rules.map((r) => r.id));

    const dto: LibraryTrackDto = {
      cacheKey: row.cacheKey,
      platform,
      trackId: row.trackId,
      title: row.title,
      artists,
      album: row.album ?? undefined,
      releaseDate: row.releaseDate ?? undefined,
      durationMs: row.durationMs ?? undefined,
      isrc: row.isrc ?? undefined,
      previewUrl: row.previewUrl ?? undefined,
      coverUrl: row.coverUrl ?? undefined,
      externalUrl: row.externalUrl ?? undefined,
      versionType,
      classifierSource: row.classifierSource,
      versionConfidence: row.versionConfidence,
      updatedAt: row.updatedAt,
      isDead: Boolean(deadInfo),
      deadReason: deadInfo?.reason ?? null,
      rules,
      mappedPlatforms: Array.from(mappedPlatformsSet),
      mappings: assoc ? assoc.mappings : [],
    };

    entries.push({ dto, ruleIds, accountIds });
  }

  return {
    entries,
    accounts: Array.from(accountMap.values()),
    rules: Array.from(ruleMap.values()).map((r) => ({
      id: r.id,
      name: r.name,
      sourcePlatform: r.sourcePlatform,
      targetPlatform: r.targetPlatform,
      sourcePlaylistName: r.sourcePlaylistName,
      targetPlaylistName: r.targetPlaylistName,
    })),
  };
}

export function queryLibraryTracks(
  ctx: DbContext,
  query: LibraryTracksQuery,
): LibraryListResponseDto {
  const { entries } = buildLibraryIndex(ctx);

  const qLower = query.q?.trim().toLowerCase() || '';

  const filtered = entries.filter((entry) => {
    const { dto, ruleIds, accountIds } = entry;

    if (query.platform && dto.platform !== query.platform) {
      return false;
    }
    if (query.accountId && !accountIds.has(query.accountId)) {
      return false;
    }
    if (query.ruleId && !ruleIds.has(query.ruleId)) {
      return false;
    }
    if (query.versionType && dto.versionType !== query.versionType) {
      return false;
    }
    if (query.onlyDead && !dto.isDead) {
      return false;
    }
    if (qLower) {
      const haystack = [
        dto.title,
        dto.artists.join(' '),
        dto.album ?? '',
        dto.isrc ?? '',
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(qLower)) {
        return false;
      }
    }
    return true;
  });

  filtered.sort((a, b) => {
    switch (query.sort) {
      case 'title': {
        const cmp = a.dto.title.localeCompare(b.dto.title, 'zh-CN', {
          sensitivity: 'base',
        });
        return cmp !== 0 ? cmp : b.dto.updatedAt - a.dto.updatedAt;
      }
      case 'artist': {
        const artistA = a.dto.artists[0] ?? '';
        const artistB = b.dto.artists[0] ?? '';
        const cmp = artistA.localeCompare(artistB, 'zh-CN', {
          sensitivity: 'base',
        });
        if (cmp !== 0) return cmp;
        return a.dto.title.localeCompare(b.dto.title, 'zh-CN', {
          sensitivity: 'base',
        });
      }
      case 'duration': {
        const durA = a.dto.durationMs ?? -1;
        const durB = b.dto.durationMs ?? -1;
        if (durB !== durA) return durB - durA;
        return a.dto.title.localeCompare(b.dto.title, 'zh-CN', {
          sensitivity: 'base',
        });
      }
      case 'recent':
      default: {
        if (b.dto.updatedAt !== a.dto.updatedAt) {
          return b.dto.updatedAt - a.dto.updatedAt;
        }
        return a.dto.title.localeCompare(b.dto.title, 'zh-CN', {
          sensitivity: 'base',
        });
      }
    }
  });

  const total = filtered.length;
  const pageSize = query.pageSize;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, query.page), totalPages);
  const start = (safePage - 1) * pageSize;

  return {
    items: filtered.slice(start, start + pageSize).map((e) => e.dto),
    total,
    page: safePage,
    pageSize,
    totalPages,
  };
}

export function getLibraryFilters(ctx: DbContext): LibraryFiltersDto {
  const { entries, accounts, rules } = buildLibraryIndex(ctx);

  const platformCounts = new Map<Platform, number>();
  const versionCounts = new Map<TrackVersionType, number>();
  const accountTrackCounts = new Map<string, number>();
  const ruleTrackCounts = new Map<string, number>();

  for (const entry of entries) {
    platformCounts.set(
      entry.dto.platform,
      (platformCounts.get(entry.dto.platform) ?? 0) + 1,
    );
    versionCounts.set(
      entry.dto.versionType,
      (versionCounts.get(entry.dto.versionType) ?? 0) + 1,
    );
    for (const accId of entry.accountIds) {
      accountTrackCounts.set(accId, (accountTrackCounts.get(accId) ?? 0) + 1);
    }
    for (const ruleId of entry.ruleIds) {
      ruleTrackCounts.set(ruleId, (ruleTrackCounts.get(ruleId) ?? 0) + 1);
    }
  }

  const platforms = Array.from(platformCounts.entries())
    .map(([platform, count]) => ({ platform, count }))
    .sort((a, b) => b.count - a.count);

  const accountsWithCounts = accounts
    .map((acc) => ({
      id: acc.id,
      platform: acc.platform,
      displayName: acc.displayName,
      trackCount: accountTrackCounts.get(acc.id) ?? 0,
    }))
    .sort((a, b) => b.trackCount - a.trackCount || a.displayName.localeCompare(b.displayName));

  const rulesWithCounts = rules
    .map((rule) => ({
      id: rule.id,
      name: rule.name,
      sourcePlatform: rule.sourcePlatform,
      targetPlatform: rule.targetPlatform,
      sourcePlaylistName: rule.sourcePlaylistName,
      targetPlaylistName: rule.targetPlaylistName,
      trackCount: ruleTrackCounts.get(rule.id) ?? 0,
    }))
    .sort((a, b) => b.trackCount - a.trackCount || a.name.localeCompare(b.name));

  const versions = Array.from(versionCounts.entries())
    .map(([versionType, count]) => ({ versionType, count }))
    .sort((a, b) => b.count - a.count);

  return {
    totalTracks: entries.length,
    platforms,
    accounts: accountsWithCounts,
    rules: rulesWithCounts,
    versions,
  };
}

function getDeezerBase(): string {
  return (process.env.DEEZER_API_BASE || DEFAULT_DEEZER_API_BASE).replace(/\/+$/, '');
}

function getItunesBase(): string {
  return (process.env.ITUNES_API_BASE || DEFAULT_ITUNES_API_BASE).replace(/\/+$/, '');
}

async function fetchPreviewJson<T>(url: string): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PREVIEW_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': PREVIEW_USER_AGENT,
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

interface DeezerTrackItem {
  id?: number;
  title?: string;
  preview?: string;
  artist?: { name?: string };
  album?: {
    cover_xl?: string;
    cover_big?: string;
    cover_medium?: string;
    cover?: string;
  };
  error?: unknown;
}

interface DeezerSearchResponse {
  data?: DeezerTrackItem[];
}

function extractDeezerCover(item: DeezerTrackItem): string | null {
  return (
    item.album?.cover_xl ||
    item.album?.cover_big ||
    item.album?.cover_medium ||
    item.album?.cover ||
    null
  );
}

function normalizeSimple(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

function pickBestPreviewMatch<T>(
  items: T[],
  queryTitle: string,
  queryArtist: string,
  getTitle: (item: T) => string,
  getArtist: (item: T) => string,
  getPreview: (item: T) => string | undefined,
): T | null {
  const qTitle = normalizeSimple(queryTitle);
  const qArtist = normalizeSimple(queryArtist);

  let bestItem: T | null = null;
  let bestScore = -1;

  for (const item of items) {
    const preview = getPreview(item)?.trim();
    if (!preview) continue;

    const cTitle = normalizeSimple(getTitle(item));
    const cArtist = normalizeSimple(getArtist(item));
    let score = 1;

    if (cTitle === qTitle) score += 20;
    else if (cTitle.includes(qTitle) || qTitle.includes(cTitle)) score += 10;

    if (qArtist) {
      if (cArtist === qArtist) score += 15;
      else if (cArtist.includes(qArtist) || qArtist.includes(cArtist)) score += 8;
    }

    if (score > bestScore) {
      bestScore = score;
      bestItem = item;
    }
  }

  return bestItem;
}

interface ItunesSearchItem {
  trackName?: string;
  artistName?: string;
  previewUrl?: string;
  artworkUrl100?: string;
  artworkUrl60?: string;
}

interface ItunesSearchResponse {
  results?: ItunesSearchItem[];
}

function backfillTrackCache(
  ctx: DbContext,
  cacheKey: string | undefined,
  existingCoverUrl: string | null,
  previewUrl: string,
  coverUrl: string | null,
): void {
  if (!cacheKey) return;
  const updateSet: { previewUrl: string; coverUrl?: string } = { previewUrl };
  if (!existingCoverUrl && coverUrl) {
    updateSet.coverUrl = coverUrl;
  }
  ctx.db
    .update(trackCatalogCache)
    .set(updateSet)
    .where(eq(trackCatalogCache.cacheKey, cacheKey))
    .run();
}

export async function resolveTrackPreview(
  ctx: DbContext,
  query: TrackPreviewQuery,
): Promise<TrackPreviewResolveDto> {
  const cacheKey = query.cacheKey?.trim() || undefined;
  let cachedRow: typeof trackCatalogCache.$inferSelect | undefined;

  if (cacheKey) {
    cachedRow = ctx.db
      .select()
      .from(trackCatalogCache)
      .where(eq(trackCatalogCache.cacheKey, cacheKey))
      .get();

    if (cachedRow?.previewUrl?.trim()) {
      return {
        found: true,
        previewUrl: cachedRow.previewUrl.trim(),
        source: 'CACHE',
        coverUrl: cachedRow.coverUrl ?? null,
      };
    }
  }

  const effectiveIsrc = (query.isrc?.trim() || cachedRow?.isrc?.trim() || '')
    .toUpperCase()
    .replace(/[\s-]+/g, '');
  const deezerBase = getDeezerBase();

  // 1) Deezer ISRC direct lookup
  if (effectiveIsrc.length >= 5) {
    const byIsrc = await fetchPreviewJson<DeezerTrackItem>(
      `${deezerBase}/track/isrc:${encodeURIComponent(effectiveIsrc)}`,
    );
    if (byIsrc && !byIsrc.error && byIsrc.preview?.trim()) {
      const previewUrl = byIsrc.preview.trim();
      const coverUrl = extractDeezerCover(byIsrc) ?? cachedRow?.coverUrl ?? null;
      backfillTrackCache(ctx, cacheKey, cachedRow?.coverUrl ?? null, previewUrl, coverUrl);
      return {
        found: true,
        previewUrl,
        source: 'DEEZER',
        coverUrl,
      };
    }
  }

  // 2) Deezer search fallback
  const searchTerm = [query.title, query.artist].filter(Boolean).join(' ').trim();
  if (searchTerm) {
    const searchData = await fetchPreviewJson<DeezerSearchResponse>(
      `${deezerBase}/search?q=${encodeURIComponent(searchTerm)}&limit=3`,
    );
    const items = Array.isArray(searchData?.data) ? searchData.data : [];
    const matched = pickBestPreviewMatch(
      items,
      query.title,
      query.artist || '',
      (item) => item.title || '',
      (item) => item.artist?.name || '',
      (item) => item.preview,
    );
    if (matched?.preview?.trim()) {
      const previewUrl = matched.preview.trim();
      const coverUrl = extractDeezerCover(matched) ?? cachedRow?.coverUrl ?? null;
      backfillTrackCache(ctx, cacheKey, cachedRow?.coverUrl ?? null, previewUrl, coverUrl);
      return {
        found: true,
        previewUrl,
        source: 'DEEZER',
        coverUrl,
      };
    }
  }

  // 3) iTunes Search API fallback (skip live external call during Vitest when only Deezer mock is configured)
  const skipLiveItunesInTest =
    Boolean(process.env.VITEST) &&
    Boolean(process.env.DEEZER_API_BASE) &&
    !process.env.ITUNES_API_BASE;

  if (searchTerm && !skipLiveItunesInTest) {
    const itunesData = await fetchPreviewJson<ItunesSearchResponse>(
      `${getItunesBase()}/search?term=${encodeURIComponent(searchTerm)}&media=music&entity=song&limit=3`,
    );
    const results = Array.isArray(itunesData?.results) ? itunesData.results : [];
    const matched = pickBestPreviewMatch(
      results,
      query.title,
      query.artist || '',
      (item) => item.trackName || '',
      (item) => item.artistName || '',
      (item) => item.previewUrl,
    );
    if (matched?.previewUrl?.trim()) {
      const previewUrl = matched.previewUrl.trim();
      const rawArt = matched.artworkUrl100 || matched.artworkUrl60 || null;
      const coverUrl =
        (rawArt ? rawArt.replace('100x100bb', '600x600bb') : null) ??
        cachedRow?.coverUrl ??
        null;
      backfillTrackCache(ctx, cacheKey, cachedRow?.coverUrl ?? null, previewUrl, coverUrl);
      return {
        found: true,
        previewUrl,
        source: 'ITUNES',
        coverUrl,
      };
    }
  }

  return {
    found: false,
    previewUrl: null,
    source: 'NONE',
    coverUrl: cachedRow?.coverUrl ?? null,
  };
}
