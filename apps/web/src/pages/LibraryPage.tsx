import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Disc3,
  FileText,
  Headphones,
  Layers,
  LayoutGrid,
  List,
  Loader2,
  Music2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  CanonicalTrack,
  LibraryFiltersDto,
  LibraryTrackDto,
  LibraryTrackVariantDto,
  LyricsSource,
  Platform,
  PlatformAccountDto,
  SyncRuleDto,
  TrackLyricsDto,
  TrackVersionType,
} from '@tunesync/shared';
import { api } from '../api';
import { localizeDeadDetail, useI18n } from '../lib/i18n';
import { getPlatformLabel, PlatformBadge, VersionBadge, formatDuration } from '../components/Badges';
import { LibraryAuditPanel } from '../components/LibraryAuditPanel';
import { PlatformLogo } from '../components/PlatformLogos';
import { TrackOpenLinks } from '../components/TrackOpenLinks';
import {
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  PageHeader,
  Pill,
  SegmentedControl,
  Select,
  Switch,
  cn,
  type SelectOption,
} from '../components/ui';

type ViewMode = 'grid' | 'list';
type LibrarySection = 'browse' | 'audit';
type SortMode = 'recent' | 'title' | 'artist' | 'duration';
type PreviewSource = 'CACHE' | 'DEEZER' | 'ITUNES';

const PAGE_SIZE_GRID = 30;
const PAGE_SIZE_LIST = 30;
const LIBRARY_VIEW_MODE_STORAGE_KEY = 'tunesync:library:viewMode';
const LIBRARY_VOLUME_STORAGE_KEY = 'tunesync:library:volume';
const LIBRARY_MUTED_STORAGE_KEY = 'tunesync:library:muted';

function readStoredVolume(): number {
  try {
    if (typeof window !== 'undefined') {
      const raw = window.localStorage.getItem(LIBRARY_VOLUME_STORAGE_KEY);
      if (raw !== null) {
        const parsed = Number.parseFloat(raw);
        if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) {
          return parsed;
        }
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return 1;
}

function readStoredMuted(): boolean {
  try {
    if (typeof window !== 'undefined') {
      return window.localStorage.getItem(LIBRARY_MUTED_STORAGE_KEY) === '1';
    }
  } catch {
    // Ignore storage access errors
  }
  return false;
}
// 1-sample silent PCM WAV (44 bytes) used synchronously inside click handlers
// to unlock the persistent <audio> element before async preview resolution.
const SILENT_AUDIO_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

function isDzcdnPreviewUrl(url: string): boolean {
  return /dzcdn\.net|[?&]hdnea=/i.test(url);
}

function canProxyPreviewUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'audio-ssl.itunes.apple.com' ||
      host === 'p.scdn.co' ||
      host === 'preview.qobuz.com' ||
      host.endsWith('.itunes.apple.com') ||
      host.endsWith('.mzstatic.com') ||
      host.endsWith('.dzcdn.net') ||
      host.endsWith('.qobuz.com')
    );
  } catch {
    return false;
  }
}

function readStoredViewMode(): ViewMode {
  try {
    if (typeof window !== 'undefined') {
      const stored = window.localStorage.getItem(LIBRARY_VIEW_MODE_STORAGE_KEY);
      if (stored === 'grid' || stored === 'list') {
        return stored;
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return 'grid';
}

function toCanonicalTrack(track: LibraryTrackDto | LibraryTrackVariantDto): CanonicalTrack {
  return {
    platform: track.platform,
    trackId: track.trackId,
    title: track.title,
    artists: track.artists,
    album: track.album,
    releaseDate: 'releaseDate' in track ? track.releaseDate : undefined,
    durationMs: track.durationMs,
    isrc: track.isrc,
    previewUrl: track.previewUrl,
    coverUrl: track.coverUrl,
    externalUrl: track.externalUrl,
    versionType: track.versionType,
  };
}

function variantToTrackDto(
  parent: LibraryTrackDto,
  variant: LibraryTrackVariantDto,
): LibraryTrackDto {
  return {
    ...parent,
    cacheKey: variant.cacheKey,
    platform: variant.platform,
    trackId: variant.trackId,
    title: variant.title,
    artists: variant.artists.length > 0 ? variant.artists : parent.artists,
    album: variant.album ?? parent.album,
    durationMs: variant.durationMs,
    isrc: variant.isrc ?? parent.isrc,
    previewUrl: variant.previewUrl,
    coverUrl: variant.coverUrl ?? parent.coverUrl,
    externalUrl: variant.externalUrl,
    versionType: variant.versionType,
    isDead: variant.isDead,
    deadReason: variant.deadReason,
    mappedPlatforms: variant.mappedPlatforms,
    otherVersions: [],
  };
}

function formatLrcTime(ms: number): string {
  const safeMs = Math.max(0, Math.floor(ms));
  const totalSec = Math.floor(safeMs / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function buildPageNumbers(current: number, totalPages: number): Array<number | 'ellipsis'> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages: Array<number | 'ellipsis'> = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(totalPages - 1, current + 1);
  if (left > 2) pages.push('ellipsis');
  for (let p = left; p <= right; p++) {
    pages.push(p);
  }
  if (right < totalPages - 1) pages.push('ellipsis');
  pages.push(totalPages);
  return pages;
}

function CoverArt({
  src,
  alt,
  className,
  iconClassName,
}: {
  src?: string | null;
  alt: string;
  className?: string;
  iconClassName?: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(src && src !== failedSrc);

  return (
    <div
      className={cn(
        'relative overflow-hidden bg-slate-100 dark:bg-zinc-800/90 flex items-center justify-center shrink-0',
        className,
      )}
    >
      {showImage ? (
        <img
          src={src!}
          alt={alt}
          loading="lazy"
          decoding="async"
          onError={() => setFailedSrc(src ?? null)}
          className="size-full object-cover"
        />
      ) : (
        <div className="size-full flex items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200/80 dark:from-zinc-800 dark:to-zinc-900 text-slate-400 dark:text-zinc-500">
          <Music2 className={cn('size-8', iconClassName)} aria-hidden="true" />
        </div>
      )}
    </div>
  );
}

function SyncedPlatformStack({
  platforms,
  maxVisible,
  getPlatformName,
  tooltip,
}: {
  platforms: Platform[];
  maxVisible: number;
  getPlatformName: (p: Platform) => string;
  tooltip: string;
}) {
  if (platforms.length === 0) return null;
  const visible = platforms.slice(0, maxVisible);
  const overflow = platforms.length - visible.length;

  return (
    <div
      className="inline-flex items-center -space-x-1.5 shrink-0"
      title={tooltip}
      aria-label={tooltip}
    >
      {visible.map((mp) => (
        <span
          key={mp}
          title={getPlatformName(mp)}
          className="inline-flex items-center justify-center size-5 rounded-full bg-white dark:bg-zinc-900 ring-2 ring-white dark:ring-zinc-900 border border-slate-200/90 dark:border-zinc-700/90 shadow-2xs"
        >
          <PlatformLogo platform={mp} className="size-3.5" />
        </span>
      ))}
      {overflow > 0 && (
        <span className="inline-flex items-center justify-center h-5 min-w-5 px-1 rounded-full bg-slate-100 dark:bg-zinc-800 ring-2 ring-white dark:ring-zinc-900 border border-slate-200/90 dark:border-zinc-700 text-[10px] font-mono font-medium text-slate-600 dark:text-zinc-300">
          +{overflow}
        </span>
      )}
    </div>
  );
}

export function LibraryPage({
  accounts = [],
  rules = [],
  onNotify,
}: {
  accounts?: PlatformAccountDto[];
  rules?: SyncRuleDto[];
  onNotify: (msg: string, isError?: boolean) => void;
}) {
  const { t, isEn } = useI18n();

  const [section, setSection] = useState<LibrarySection>('browse');
  const [viewMode, setViewMode] = useState<ViewMode>(readStoredViewMode);
  const [filtersMeta, setFiltersMeta] = useState<LibraryFiltersDto | null>(null);

  const handleViewModeChange = useCallback((next: ViewMode) => {
    setViewMode(next);
    try {
      window.localStorage.setItem(LIBRARY_VIEW_MODE_STORAGE_KEY, next);
    } catch {
      // Ignore storage write errors
    }
    if (PAGE_SIZE_GRID !== PAGE_SIZE_LIST) {
      setPage(1);
    }
  }, []);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== LIBRARY_VIEW_MODE_STORAGE_KEY) return;
      if (event.newValue === 'grid' || event.newValue === 'list') {
        setViewMode(event.newValue);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Query state
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [platform, setPlatform] = useState<string>('');
  const [accountId, setAccountId] = useState<string>('');
  const [ruleId, setRuleId] = useState<string>('');
  const [versionType, setVersionType] = useState<string>('');
  const [onlyDead, setOnlyDead] = useState(false);
  const [sort, setSort] = useState<SortMode>('recent');
  const [page, setPage] = useState(1);

  // Data state
  const [tracks, setTracks] = useState<LibraryTrackDto[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);

  // Audio preview mini-player state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const previewReqIdRef = useRef(0);
  const primingAudioRef = useRef(false);
  const playbackSessionRef = useRef<{
    reqId: number;
    track: LibraryTrackDto;
    rawUrl: string;
    source: PreviewSource;
    usedProxy: boolean;
    triedRefresh: boolean;
    triedSkipDeezer: boolean;
    handlingFailure: boolean;
  } | null>(null);
  const [playerTrack, setPlayerTrack] = useState<LibraryTrackDto | null>(null);
  const [playerSource, setPlayerSource] = useState<PreviewSource | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioTimeMs, setAudioTimeMs] = useState(0);
  const [audioDurationMs, setAudioDurationMs] = useState(30_000);
  const [scrubTimeMs, setScrubTimeMs] = useState<number | null>(null);
  const scrubTimeRef = useRef<number | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const volumeBarRef = useRef<HTMLDivElement | null>(null);
  const draggingVolumeRef = useRef(false);
  const [draggingVolume, setDraggingVolume] = useState(false);
  const [volume, setVolume] = useState<number>(readStoredVolume);
  const [isMuted, setIsMuted] = useState<boolean>(readStoredMuted);
  const volumeRef = useRef(volume);
  const isMutedRef = useRef(isMuted);
  volumeRef.current = volume;
  isMutedRef.current = isMuted;
  const [previewLoadingKey, setPreviewLoadingKey] = useState<string | null>(null);

  // Synced lyrics modal state
  const [lyricsTrack, setLyricsTrack] = useState<LibraryTrackDto | null>(null);
  const [lyricsData, setLyricsData] = useState<TrackLyricsDto | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [showTranslation, setShowTranslation] = useState(true);
  const lyricsReqIdRef = useRef(0);

  // Alternate versions state: modal for grid view, inline expandable rows for list view
  const [versionsModalTrack, setVersionsModalTrack] = useState<LibraryTrackDto | null>(null);
  const [expandedVersionKeys, setExpandedVersionKeys] = useState<Record<string, boolean>>({});
  const [jumpPageInput, setJumpPageInput] = useState('');

  const goToPage = useCallback(
    (nextPage: number) => {
      const clamped = Math.min(Math.max(1, Math.floor(nextPage)), Math.max(1, totalPages));
      if (clamped !== page) {
        setPage(clamped);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      setJumpPageInput('');
    },
    [page, totalPages],
  );

  const handleJumpPageSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = Number.parseInt(jumpPageInput.trim(), 10);
    if (!Number.isFinite(parsed)) return;
    goToPage(parsed);
  };

  const toggleExpandedVersions = (cacheKey: string) => {
    setExpandedVersionKeys((prev) => ({ ...prev, [cacheKey]: !prev[cacheKey] }));
  };

  const pageSize = viewMode === 'grid' ? PAGE_SIZE_GRID : PAGE_SIZE_LIST;

  const getPlatformName = useCallback(
    (p: Platform): string => getPlatformLabel(p, isEn),
    [isEn],
  );

  const getVersionLabel = useCallback(
    (v: TrackVersionType): string => {
      switch (v) {
        case 'STUDIO':
          return t('library.studio');
        case 'LIVE':
          return t('library.live');
        case 'ACOUSTIC':
          return t('library.acoustic');
        case 'REMIX':
          return 'Remix';
        case 'INSTRUMENTAL':
          return t('library.instrumental');
        case 'UNKNOWN':
        default:
          return t('library.unknown');
      }
    },
    [t],
  );

  const getLyricsSourceLabel = useCallback(
    (source: LyricsSource): string => {
      switch (source) {
        case 'LRCLIB':
          return 'LRCLIB';
        case 'NETEASE':
          return t('library.netease');
        case 'QQMUSIC':
          return t('library.qqMusic');
        case 'NONE':
        default:
          return t('library.noSource');
      }
    },
    [t],
  );

  // Debounce keyword search
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQ(searchInput.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadFilters = useCallback(async () => {
    try {
      const data = await api.getLibraryFilters();
      setFiltersMeta(data);
    } catch (err) {
      onNotify(
        err instanceof Error
          ? err.message
          : t('library.failedToLoadLibrary'),
        true,
      );
    }
  }, [onNotify, t]);

  const loadTracks = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getLibraryTracks({
        platform: (platform || undefined) as Platform | undefined,
        accountId: accountId || undefined,
        ruleId: ruleId || undefined,
        versionType: (versionType || undefined) as TrackVersionType | undefined,
        onlyDead: onlyDead || undefined,
        q: debouncedQ || undefined,
        sort,
        page,
        pageSize,
      });
      setTracks(res.items);
      setTotal(res.total);
      setTotalPages(res.totalPages);
      if (res.page !== page) {
        setPage(res.page);
      }
    } catch (err) {
      onNotify(
        err instanceof Error
          ? err.message
          : t('library.failedToLoadLibrary2'),
        true,
      );
    } finally {
      setLoading(false);
    }
  }, [platform, accountId, ruleId, versionType, onlyDead, debouncedQ, sort, page, pageSize, onNotify, t]);

  useEffect(() => {
    void loadFilters();
  }, [loadFilters]);

  useEffect(() => {
    void loadTracks();
  }, [loadTracks]);

  const handleRefreshAll = useCallback(async () => {
    await Promise.all([loadFilters(), loadTracks()]);
    onNotify(t('library.libraryRefreshed'));
  }, [loadFilters, loadTracks, onNotify, t]);

  const hasActiveFilters = Boolean(
    searchInput.trim() || platform || accountId || ruleId || versionType || onlyDead || sort !== 'recent',
  );

  const resetFilters = () => {
    setSearchInput('');
    setDebouncedQ('');
    setPlatform('');
    setAccountId('');
    setRuleId('');
    setVersionType('');
    setOnlyDead(false);
    setSort('recent');
    setPage(1);
  };

  // Stop and clear the persistent audio element without destroying it
  const stopAudio = useCallback(() => {
    previewReqIdRef.current += 1;
    playbackSessionRef.current = null;
    primingAudioRef.current = false;
    const audio = audioRef.current;
    if (!audio) return;
    audio.pause();
    audio.muted = isMutedRef.current;
    audio.volume = volumeRef.current;
    audio.removeAttribute('src');
    audio.load();
  }, []);

  useEffect(() => {
    return () => {
      stopAudio();
    };
  }, [stopAudio]);

  const closePlayer = useCallback(() => {
    stopAudio();
    setPlayerTrack(null);
    setPlayerSource(null);
    setIsPlaying(false);
    setAudioTimeMs(0);
    setAudioDurationMs(30_000);
    setPreviewLoadingKey(null);
  }, [stopAudio]);

  // Synchronously bless the persistent <audio> element inside the click gesture
  // so subsequent play() calls after async preview resolution are not blocked by browser autoplay policy.
  const primeAudioElementSync = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    try {
      primingAudioRef.current = true;
      audio.pause();
      audio.muted = true;
      audio.src = SILENT_AUDIO_DATA_URI;
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        void playPromise
          .then(() => {
            if (primingAudioRef.current && audio.src === SILENT_AUDIO_DATA_URI) {
              audio.pause();
            }
          })
          .catch(() => {
            // Ignore silent prime errors; regular playback path handles user-visible notifications
          });
      }
    } catch {
      // Ignore silent prime errors
    }
  }, []);

  const startAudioPlaybackRef = useRef<
    (
      reqId: number,
      track: LibraryTrackDto,
      previewUrl: string,
      source: PreviewSource,
      opts?: {
        forceProxy?: boolean;
        triedRefresh?: boolean;
        triedSkipDeezer?: boolean;
      },
    ) => void
  >(() => {});

  const resolveAndPlayPreview = useCallback(
    async (
      reqId: number,
      track: LibraryTrackDto,
      options: {
        refresh?: boolean;
        skipDeezer?: boolean;
        silentNotFound?: boolean;
        triedRefresh?: boolean;
        triedSkipDeezer?: boolean;
      } = {},
    ): Promise<boolean> => {
      setPreviewLoadingKey(track.cacheKey);
      try {
        const res = await api.getLibraryPreview({
          title: track.title,
          artist: track.artists[0] ?? '',
          isrc: track.isrc,
          cacheKey: track.cacheKey,
          refresh: options.refresh,
          skipDeezer: options.skipDeezer,
        });

        if (reqId !== previewReqIdRef.current) {
          return false;
        }

        if (!res.found || !res.previewUrl) {
          primingAudioRef.current = false;
          if (!options.silentNotFound) {
            onNotify(t('library.no30sAudioPreview'), true);
          }
          return false;
        }

        const updatedTrack: LibraryTrackDto = {
          ...track,
          previewUrl: res.previewUrl,
          coverUrl: track.coverUrl || res.coverUrl || undefined,
        };

        setTracks((prev) =>
          prev.map((item) => (item.cacheKey === track.cacheKey ? updatedTrack : item)),
        );
        setLyricsTrack((prev) =>
          prev && prev.cacheKey === track.cacheKey ? updatedTrack : prev,
        );

        const resolvedSource: PreviewSource =
          res.source === 'DEEZER' || res.source === 'ITUNES' ? res.source : 'CACHE';
        startAudioPlaybackRef.current(reqId, updatedTrack, res.previewUrl, resolvedSource, {
          triedRefresh: Boolean(options.triedRefresh || options.refresh),
          triedSkipDeezer: Boolean(options.triedSkipDeezer || options.skipDeezer),
        });
        return true;
      } catch (err) {
        if (reqId !== previewReqIdRef.current) {
          return false;
        }
        primingAudioRef.current = false;
        if (!options.silentNotFound) {
          onNotify(
            err instanceof Error ? err.message : t('library.failedToResolveTrack'),
            true,
          );
        }
        return false;
      } finally {
        if (reqId === previewReqIdRef.current) {
          setPreviewLoadingKey(null);
        }
      }
    },
    [onNotify, t],
  );

  const handleMediaLoadFailure = useCallback(
    (reqId: number) => {
      const session = playbackSessionRef.current;
      if (
        !session ||
        session.reqId !== reqId ||
        reqId !== previewReqIdRef.current ||
        session.handlingFailure
      ) {
        return;
      }
      session.handlingFailure = true;
      setIsPlaying(false);

      // 1) If direct CDN failed, retry the same URL through the same-origin stream proxy
      if (!session.usedProxy && canProxyPreviewUrl(session.rawUrl)) {
        startAudioPlaybackRef.current(reqId, session.track, session.rawUrl, session.source, {
          forceProxy: true,
          triedRefresh: session.triedRefresh,
          triedSkipDeezer: session.triedSkipDeezer,
        });
        return;
      }

      // 2) Refresh from backend (preferring permanent iTunes preview)
      if (!session.triedRefresh) {
        const skipDz = isDzcdnPreviewUrl(session.rawUrl) || session.source === 'DEEZER';
        void resolveAndPlayPreview(reqId, session.track, {
          refresh: true,
          skipDeezer: skipDz,
          silentNotFound: true,
          triedRefresh: true,
          triedSkipDeezer: skipDz,
        }).then((ok) => {
          if (!ok && reqId === previewReqIdRef.current) {
            onNotify(t('library.previewAudioFailedTo'), true);
          }
        });
        return;
      }

      // 3) If Deezer failed even via proxy, force iTunes fallback
      if (!session.triedSkipDeezer && session.source === 'DEEZER') {
        void resolveAndPlayPreview(reqId, session.track, {
          refresh: true,
          skipDeezer: true,
          silentNotFound: true,
          triedRefresh: true,
          triedSkipDeezer: true,
        }).then((ok) => {
          if (!ok && reqId === previewReqIdRef.current) {
            onNotify(t('library.previewAudioFailedTo'), true);
          }
        });
        return;
      }

      onNotify(t('library.previewAudioFailedTo'), true);
    },
    [onNotify, resolveAndPlayPreview, t],
  );

  const startAudioPlayback = useCallback(
    (
      reqId: number,
      track: LibraryTrackDto,
      previewUrl: string,
      source: PreviewSource,
      opts: {
        forceProxy?: boolean;
        triedRefresh?: boolean;
        triedSkipDeezer?: boolean;
      } = {},
    ) => {
      if (reqId !== previewReqIdRef.current) return;
      const audio = audioRef.current;
      if (!audio) return;

      // Always proxy Deezer signed URLs through backend (same egress IP/proxy as token mint)
      const shouldProxy =
        canProxyPreviewUrl(previewUrl) &&
        (Boolean(opts.forceProxy) || isDzcdnPreviewUrl(previewUrl));
      const playableSrc = shouldProxy ? api.getLibraryPreviewStreamUrl(previewUrl) : previewUrl;

      primingAudioRef.current = false;
      playbackSessionRef.current = {
        reqId,
        track,
        rawUrl: previewUrl,
        source,
        usedProxy: shouldProxy,
        triedRefresh: Boolean(opts.triedRefresh),
        triedSkipDeezer: Boolean(opts.triedSkipDeezer),
        handlingFailure: false,
      };

      audio.pause();
      audio.muted = isMutedRef.current;
      audio.volume = volumeRef.current;
      audio.src = playableSrc;
      audio.load();

      setPlayerTrack(track);
      setPlayerSource(source);
      setAudioTimeMs(0);
      setAudioDurationMs(30_000);

      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        void playPromise.catch((err: unknown) => {
          if (reqId !== previewReqIdRef.current) return;
          const name = err instanceof DOMException ? err.name : '';
          // Interrupted by pause or another track selection: not a playback failure
          if (name === 'AbortError') return;
          if (name === 'NotAllowedError') {
            setIsPlaying(false);
            onNotify(t('library.autoplayBlockedByBrowser'), true);
            return;
          }
          handleMediaLoadFailure(reqId);
        });
      }
    },
    [handleMediaLoadFailure, onNotify, t],
  );
  startAudioPlaybackRef.current = startAudioPlayback;

  const handlePreviewTrack = useCallback(
    async (track: LibraryTrackDto) => {
      const audio = audioRef.current;
      // Toggle play/pause if clicking currently loaded track
      if (playerTrack && playerTrack.cacheKey === track.cacheKey && audio && !audio.error) {
        if (audio.paused) {
          audio.muted = isMutedRef.current;
          audio.volume = volumeRef.current;
          void audio.play().catch((err: unknown) => {
            const name = err instanceof DOMException ? err.name : '';
            if (name === 'AbortError') return;
            onNotify(t('library.failedToResumeAudio'), true);
          });
        } else {
          audio.pause();
        }
        return;
      }

      const reqId = ++previewReqIdRef.current;

      if (track.previewUrl) {
        startAudioPlayback(reqId, track, track.previewUrl, 'CACHE');
        return;
      }

      // Synchronously unlock the persistent <audio> element inside the click gesture
      // before awaiting backend preview resolution.
      primeAudioElementSync();
      await resolveAndPlayPreview(reqId, track);
    },
    [onNotify, playerTrack, primeAudioElementSync, resolveAndPlayPreview, startAudioPlayback, t],
  );

  const togglePlayerPlayPause = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.error && playerTrack) {
      const reqId = ++previewReqIdRef.current;
      primeAudioElementSync();
      void resolveAndPlayPreview(reqId, playerTrack, {
        refresh: true,
        skipDeezer: true,
      });
      return;
    }
    if (audio.paused) {
      audio.muted = isMutedRef.current;
      audio.volume = volumeRef.current;
      void audio.play().catch((err: unknown) => {
        const name = err instanceof DOMException ? err.name : '';
        if (name === 'AbortError') return;
        onNotify(t('library.playbackFailed'), true);
      });
    } else {
      audio.pause();
    }
  }, [onNotify, playerTrack, primeAudioElementSync, resolveAndPlayPreview, t]);

  const seekAudioMs = useCallback(
    (targetMs: number) => {
      const audio = audioRef.current;
      if (!audio) return;
      const maxSec =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration
          : audioDurationMs / 1000;
      const targetSec = targetMs / 1000;
      if (targetSec > maxSec) {
        onNotify(
          t('library.n30sPreviewCannotSeek'),
          false,
        );
        return;
      }
      audio.currentTime = Math.max(0, targetSec);
      setAudioTimeMs(Math.max(0, Math.round(targetSec * 1000)));
      if (audio.paused) {
        void audio.play().catch(() => {});
      }
    },
    [audioDurationMs, onNotify, t],
  );

  // Lyrics modal fetching
  const fetchLyricsForTrack = useCallback(
    async (track: LibraryTrackDto, refresh = false) => {
      const reqId = ++lyricsReqIdRef.current;
      setLyricsTrack(track);
      setLyricsLoading(true);
      if (!refresh) {
        setLyricsData(null);
      }
      try {
        const res = await api.getLibraryLyrics({
          title: track.title,
          artist: track.artists[0] ?? '',
          album: track.album,
          durationMs: track.durationMs,
          platform: track.platform,
          trackId: track.trackId,
          refresh,
        });
        if (reqId !== lyricsReqIdRef.current) return;
        setLyricsData(res);
        if (refresh) {
          onNotify(
            res.found
              ? t('library.lyricsRefreshed')
              : t('library.stillNoLyricsFound'),
            !res.found,
          );
        }
      } catch (err) {
        if (reqId !== lyricsReqIdRef.current) return;
        onNotify(
          err instanceof Error
            ? err.message
            : t('library.failedToFetchLyrics'),
          true,
        );
      } finally {
        if (reqId === lyricsReqIdRef.current) {
          setLyricsLoading(false);
        }
      }
    },
    [onNotify, t],
  );

  const isLyricsTrackPlaying = Boolean(
    lyricsTrack && playerTrack && lyricsTrack.cacheKey === playerTrack.cacheKey,
  );

  const hasTranslations = useMemo(() => {
    if (!lyricsData) return false;
    if (lyricsData.translatedLyrics?.trim()) return true;
    return lyricsData.lines.some((line) => Boolean(line.translation));
  }, [lyricsData]);

  // Build custom Select option lists
  const platformOptions: SelectOption[] = useMemo(() => {
    const opts: SelectOption[] = [{ value: '', label: t('common.allPlatforms') }];
    for (const p of filtersMeta?.platforms ?? []) {
      opts.push({
        value: p.platform,
        label: getPlatformName(p.platform),
        icon: <PlatformLogo platform={p.platform} className="size-3.5" />,
        badge: String(p.count),
      });
    }
    return opts;
  }, [filtersMeta, getPlatformName, t]);

  const accountOptions: SelectOption[] = useMemo(() => {
    const opts: SelectOption[] = [{ value: '', label: t('library.allAccounts') }];
    for (const acc of filtersMeta?.accounts ?? []) {
      opts.push({
        value: acc.id,
        label: acc.displayName,
        icon: <PlatformLogo platform={acc.platform} className="size-3.5" />,
        badge: String(acc.trackCount),
      });
    }
    return opts;
  }, [filtersMeta, t]);

  const ruleOptions: SelectOption[] = useMemo(() => {
    const opts: SelectOption[] = [{ value: '', label: t('library.allRulesPlaylists') }];
    for (const rule of filtersMeta?.rules ?? []) {
      const plLabel = rule.sourcePlaylistName || rule.targetPlaylistName;
      opts.push({
        value: rule.id,
        label: plLabel ? `${rule.name} (${plLabel})` : rule.name,
        icon: <PlatformLogo platform={rule.sourcePlatform} className="size-3.5" />,
        badge: String(rule.trackCount),
      });
    }
    return opts;
  }, [filtersMeta, t]);

  const versionOptions: SelectOption[] = useMemo(() => {
    const opts: SelectOption[] = [{ value: '', label: t('library.allVersions') }];
    for (const v of filtersMeta?.versions ?? []) {
      opts.push({
        value: v.versionType,
        label: getVersionLabel(v.versionType),
        badge: String(v.count),
      });
    }
    return opts;
  }, [filtersMeta, getVersionLabel, t]);

  const sortOptions: SelectOption[] = useMemo(
    () => [
      { value: 'recent', label: t('library.recentlyUpdated') },
      { value: 'title', label: t('library.sortByTitle') },
      { value: 'artist', label: t('library.sortByArtist') },
      { value: 'duration', label: t('library.sortByDuration') },
    ],
    [t],
  );

  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    const tick = () => {
      const audio = audioRef.current;
      if (audio && scrubTimeRef.current === null) {
        setAudioTimeMs(Math.round(audio.currentTime * 1000));
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying]);

  const computeScrubMsFromClientX = useCallback(
    (clientX: number): number => {
      const el = progressBarRef.current;
      if (!el || audioDurationMs <= 0) return 0;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return 0;
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      return Math.round(ratio * audioDurationMs);
    },
    [audioDurationMs],
  );

  // Sync volume & mute state with persistent <audio> element and localStorage
  useEffect(() => {
    const audio = audioRef.current;
    if (audio && !primingAudioRef.current) {
      audio.volume = volume;
      audio.muted = isMuted;
    }
    try {
      window.localStorage.setItem(LIBRARY_VOLUME_STORAGE_KEY, String(volume));
      window.localStorage.setItem(LIBRARY_MUTED_STORAGE_KEY, isMuted ? '1' : '0');
    } catch {
      // Ignore storage write errors
    }
  }, [volume, isMuted]);

  const applyVolumeLevel = useCallback((nextRaw: number) => {
    const clamped = Math.round(Math.min(1, Math.max(0, nextRaw)) * 100) / 100;
    setVolume(clamped);
    setIsMuted(clamped === 0);
  }, []);

  const toggleMute = useCallback(() => {
    if (isMuted || volume === 0) {
      if (volume === 0) {
        setVolume(0.5);
      }
      setIsMuted(false);
    } else {
      setIsMuted(true);
    }
  }, [isMuted, volume]);

  const computeVolumeFromClientX = useCallback((clientX: number): number => {
    const el = volumeBarRef.current;
    if (!el) return volumeRef.current;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return volumeRef.current;
    return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  }, []);

  const effectiveVolume = isMuted ? 0 : volume;
  const volumePct = Math.round(effectiveVolume * 100);

  const displayedAudioTimeMs = scrubTimeMs ?? audioTimeMs;
  const progressPct =
    audioDurationMs > 0
      ? Math.min(100, Math.max(0, (displayedAudioTimeMs / audioDurationMs) * 100))
      : 0;

  return (
    <div className={cn('space-y-5', playerTrack && 'pb-24')}>
      <PageHeader
        title={
          <span className="inline-flex items-center gap-2.5 flex-wrap">
            <span>{t('common.myLibrary')}</span>
            <Pill tone="info" mono>
              {t('library.tracks', { total })}
            </Pill>
          </span>
        }
        description={t('library.browseCachedCrossPlatform')}
        actions={
          <>
            <SegmentedControl<LibrarySection>
              value={section}
              onChange={setSection}
              options={[
                { value: 'browse', label: t('library.audit.tabBrowse') },
                { value: 'audit', label: t('library.audit.tabAudit') },
              ]}
            />
            {section === 'browse' && (
              <>
                <SegmentedControl<ViewMode>
                  value={viewMode}
                  onChange={handleViewModeChange}
                  options={[
                    {
                      value: 'grid',
                      label: (
                        <span className="inline-flex items-center gap-1.5">
                          <LayoutGrid className="size-3.5" aria-hidden="true" />
                          {t('library.grid')}
                        </span>
                      ),
                    },
                    {
                      value: 'list',
                      label: (
                        <span className="inline-flex items-center gap-1.5">
                          <List className="size-3.5" aria-hidden="true" />
                          {t('library.list')}
                        </span>
                      ),
                    },
                  ]}
                />
                <Button
                  variant="secondary"
                  size="sm"
                  loading={loading}
                  onClick={() => void handleRefreshAll()}
                >
                  {!loading && <RefreshCw className="size-3.5" aria-hidden="true" />}
                  {t('common.refresh')}
                </Button>
              </>
            )}
          </>
        }
      />

      {section === 'audit' ? (
        <LibraryAuditPanel
          accounts={accounts}
          rules={rules}
          filtersMeta={filtersMeta}
          activePreviewKey={playerTrack?.cacheKey ?? null}
          previewLoadingKey={previewLoadingKey}
          isPlaying={isPlaying}
          onPlayPreview={(tr) => void handlePreviewTrack(tr)}
          onNotify={onNotify}
          onLibraryChanged={handleRefreshAll}
        />
      ) : (
        <>
      {/* Filter Toolbar */}
      <Card padded className="space-y-3">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
          <div className="relative flex-1 min-w-0">
            <Search
              className="size-4 text-slate-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t('library.searchByTitleArtist')}
              className="pl-9 pr-8"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                aria-label={t('library.clearSearch')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:text-zinc-500 dark:hover:text-zinc-300"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2.5 flex-wrap shrink-0">
            <div className="inline-flex items-center px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50/70 dark:bg-zinc-950/60">
              <Switch
                checked={onlyDead}
                onChange={(checked) => {
                  setOnlyDead(checked);
                  setPage(1);
                }}
                label={t('library.deadTracksOnly')}
                labelPosition="right"
                size="sm"
              />
            </div>

            {hasActiveFilters && (
              <Button variant="ghost" size="sm" onClick={resetFilters}>
                <RotateCcw className="size-3.5" aria-hidden="true" />
                {t('common.resetFilters')}
              </Button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <Select
            size="sm"
            value={platform}
            options={platformOptions}
            placeholder={t('common.allPlatforms')}
            onValueChange={(val) => {
              setPlatform(val);
              setPage(1);
            }}
          />
          <Select
            size="sm"
            value={accountId}
            options={accountOptions}
            placeholder={t('library.allAccounts')}
            onValueChange={(val) => {
              setAccountId(val);
              setPage(1);
            }}
          />
          <Select
            size="sm"
            value={ruleId}
            options={ruleOptions}
            placeholder={t('library.allRulesPlaylists')}
            onValueChange={(val) => {
              setRuleId(val);
              setPage(1);
            }}
          />
          <Select
            size="sm"
            value={versionType}
            options={versionOptions}
            placeholder={t('library.allVersions')}
            onValueChange={(val) => {
              setVersionType(val);
              setPage(1);
            }}
          />
          <Select
            size="sm"
            value={sort}
            options={sortOptions}
            onValueChange={(val) => {
              setSort(val as SortMode);
              setPage(1);
            }}
          />
        </div>
      </Card>

      {/* Main Content */}
      {loading && tracks.length === 0 ? (
        <Card padded className="py-16 flex flex-col items-center justify-center gap-3">
          <Loader2 className="size-6 animate-spin text-blue-600 dark:text-blue-400" />
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            {t('library.loadingLibraryTracks')}
          </p>
        </Card>
      ) : tracks.length === 0 ? (
        <EmptyState
          icon={<Disc3 className="size-5" />}
          title={
            hasActiveFilters
              ? t('library.noTracksMatchYour')
              : t('library.yourLibraryCacheIs')
          }
          description={
            hasActiveFilters
              ? t('library.tryBroadeningYourSearch')
              : t('library.runASyncRule')
          }
          action={
            hasActiveFilters ? (
              <Button variant="secondary" size="sm" onClick={resetFilters}>
                <RotateCcw className="size-3.5" aria-hidden="true" />
                {t('common.resetFilters')}
              </Button>
            ) : undefined
          }
        />
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5">
          {tracks.map((track) => {
            const isCurrentPlayer = playerTrack?.cacheKey === track.cacheKey;
            const isTrackPlaying = isCurrentPlayer && isPlaying;
            const isPreviewLoading = previewLoadingKey === track.cacheKey;
            const otherPlatforms = track.mappedPlatforms.filter((mp) => mp !== track.platform);
            const subtitle = [
              track.artists.length > 0 ? track.artists.join(' / ') : t('common.unknownArtist'),
              track.album,
            ]
              .filter(Boolean)
              .join(' · ');

            return (
              <div
                key={track.cacheKey}
                className={cn(
                  'group bg-white dark:bg-zinc-900 border rounded-xl shadow-xs overflow-hidden flex flex-col transition-all',
                  isCurrentPlayer
                    ? 'border-blue-400 dark:border-blue-500 ring-1 ring-blue-500/20'
                    : 'border-slate-200 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700',
                )}
              >
                {/* Cover Art: strictly locked square + hairline bottom separator so white covers align evenly */}
                <div className="relative aspect-square w-full shrink-0 overflow-hidden bg-slate-100 dark:bg-zinc-800 border-b border-slate-200/70 dark:border-zinc-800">
                  <CoverArt
                    src={track.coverUrl}
                    alt={track.title}
                    className="size-full transition-transform duration-300 group-hover:scale-[1.02]"
                    iconClassName="size-10"
                  />

                  {/* Subtle top scrim for legible pills */}
                  <div className="pointer-events-none absolute inset-x-0 top-0 h-12 bg-gradient-to-b from-slate-950/35 to-transparent" />

                  {/* Top overlays: Version / Dead left, Duration right */}
                  <div className="absolute top-2 left-2 right-2 flex items-start justify-between gap-1.5 pointer-events-none">
                    <div className="flex items-center gap-1 flex-wrap pointer-events-auto">
                      {track.isDead && (
                        <span
                          title={
                            localizeDeadDetail(track.deadReason, isEn) ||
                            t('library.markedAsUnavailable')
                          }
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-rose-600/90 text-white shadow-xs backdrop-blur-xs"
                        >
                          <AlertTriangle className="size-2.5" aria-hidden="true" />
                          {t('library.unavailable')}
                        </span>
                      )}
                      {track.versionType && track.versionType !== 'UNKNOWN' && (
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-slate-950/65 text-white/95 backdrop-blur-xs">
                          {getVersionLabel(track.versionType)}
                        </span>
                      )}
                    </div>
                    {track.durationMs && track.durationMs > 0 && (
                      <span className="px-1.5 py-0.5 rounded-md text-[10px] font-mono font-medium bg-slate-950/65 text-white/95 backdrop-blur-xs tabular-nums shrink-0">
                        {formatDuration(track.durationMs)}
                      </span>
                    )}
                  </div>

                  {/* Bottom-left: Other Versions pill trigger when alternate versions exist */}
                  {track.otherVersions && track.otherVersions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setVersionsModalTrack(track)}
                      title={t('library.viewOtherVersions')}
                      className="absolute bottom-2 left-2 inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10.5px] font-medium bg-slate-950/75 hover:bg-blue-600 text-white backdrop-blur-xs shadow-xs transition-colors cursor-pointer"
                    >
                      <Layers className="size-3 shrink-0" aria-hidden="true" />
                      <span>
                        {t('library.moreVersions', { count: track.otherVersions.length })}
                      </span>
                    </button>
                  )}

                  {/* Floating Preview Play button */}
                  <button
                    type="button"
                    onClick={() => void handlePreviewTrack(track)}
                    disabled={isPreviewLoading}
                    aria-label={
                      isTrackPlaying
                        ? t('common.pausePreview')
                        : t('library.preview30s')
                    }
                    className={cn(
                      'absolute bottom-2 right-2 size-8 rounded-full flex items-center justify-center shadow-lg transition-all cursor-pointer',
                      isTrackPlaying
                        ? 'bg-blue-600 text-white opacity-100 scale-100'
                        : 'bg-blue-600/95 hover:bg-blue-700 text-white opacity-95 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100',
                    )}
                  >
                    {isPreviewLoading ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : isTrackPlaying ? (
                      <Pause className="size-3.5" />
                    ) : (
                      <Play className="size-3.5 translate-x-[1px]" />
                    )}
                  </button>
                </div>

                {/* Card Body: Compact uniform 3-row rhythm */}
                <div className="p-3 flex-1 flex flex-col gap-2 min-w-0">
                  {/* Row 1: Title + Single-line Artist · Album */}
                  <div className="min-w-0 space-y-0.5">
                    <h3
                      title={track.isrc ? `${track.title} (ISRC: ${track.isrc})` : track.title}
                      className="text-[13px] font-semibold text-slate-900 dark:text-zinc-100 truncate leading-snug"
                    >
                      {track.title}
                    </h3>
                    <p
                      title={subtitle}
                      className="text-[11.5px] text-slate-500 dark:text-zinc-400 truncate"
                    >
                      {subtitle}
                    </p>
                  </div>

                  {/* Row 2: Fixed-height single-line Primary Platform + Synced Stack */}
                  <div className="h-6 flex items-center justify-between gap-1.5 min-w-0">
                    <PlatformBadge platform={track.platform} />
                    <SyncedPlatformStack
                      platforms={otherPlatforms}
                      maxVisible={3}
                      getPlatformName={getPlatformName}
                      tooltip={t('library.syncedToTooltip', {
                        platforms: otherPlatforms.map(getPlatformName).join(', '),
                      })}
                    />
                  </div>

                  {/* Row 3: Compact Footer Actions */}
                  <div className="mt-auto pt-2 border-t border-slate-100 dark:border-zinc-800 flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1 min-w-0">
                      <Button
                        variant={isTrackPlaying ? 'primary' : 'secondary'}
                        size="xs"
                        loading={isPreviewLoading}
                        onClick={() => void handlePreviewTrack(track)}
                      >
                        {!isPreviewLoading &&
                          (isTrackPlaying ? (
                            <Pause className="size-3" aria-hidden="true" />
                          ) : (
                            <Headphones className="size-3" aria-hidden="true" />
                          ))}
                        {isTrackPlaying ? t('library.pause') : t('library.preview30s2')}
                      </Button>

                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => void fetchLyricsForTrack(track, false)}
                      >
                        <FileText className="size-3" aria-hidden="true" />
                        {t('library.lyrics')}
                      </Button>
                    </div>

                    <TrackOpenLinks track={toCanonicalTrack(track)} compact />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* List View: Aligned tabular layout with clear column headers */
        <Card divided>
          {/* Desktop Column Header */}
          <div className="hidden md:flex items-center gap-3 px-4 py-2.5 bg-slate-50/80 dark:bg-zinc-950/50 text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-zinc-400 select-none">
            <div className="flex-1 min-w-0">{t('library.colTrack')}</div>
            <div className="w-[126px] shrink-0">{t('library.colPlatform')}</div>
            <div className="w-[82px] shrink-0">{t('library.colVersion')}</div>
            <div className="w-[132px] shrink-0">{t('library.colSyncedTo')}</div>
            <div className="w-[46px] shrink-0 text-right">{t('library.colDuration')}</div>
            <div className="w-[184px] shrink-0 text-right">{t('library.colActions')}</div>
          </div>

          {tracks.map((track) => {
            const isCurrentPlayer = playerTrack?.cacheKey === track.cacheKey;
            const isTrackPlaying = isCurrentPlayer && isPlaying;
            const isPreviewLoading = previewLoadingKey === track.cacheKey;
            const otherPlatforms = track.mappedPlatforms.filter((mp) => mp !== track.platform);
            const otherVersions = track.otherVersions ?? [];
            const isVersionsExpanded = Boolean(expandedVersionKeys[track.cacheKey]);

            return (
              <div key={track.cacheKey}>
                <div
                  className={cn(
                    'px-4 py-2.5 flex flex-col gap-2.5 md:flex-row md:items-center md:gap-3 transition-colors',
                    isCurrentPlayer
                      ? 'bg-blue-50/50 dark:bg-blue-950/25'
                      : 'hover:bg-slate-50/80 dark:hover:bg-zinc-800/40',
                  )}
                >
                  {/* Col 1: Cover + Track Info */}
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => void handlePreviewTrack(track)}
                      disabled={isPreviewLoading}
                      aria-label={
                        isTrackPlaying
                          ? t('common.pausePreview')
                          : t('library.preview30s')
                      }
                      className="relative group/thumb size-10 rounded-lg overflow-hidden shrink-0 cursor-pointer"
                    >
                      <CoverArt
                        src={track.coverUrl}
                        alt={track.title}
                        className="size-10 rounded-lg"
                        iconClassName="size-4"
                      />
                      <span
                        className={cn(
                          'absolute inset-0 bg-slate-950/45 text-white flex items-center justify-center transition-opacity',
                          isTrackPlaying || isPreviewLoading
                            ? 'opacity-100'
                            : 'opacity-0 group-hover/thumb:opacity-100',
                        )}
                      >
                        {isPreviewLoading ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : isTrackPlaying ? (
                          <Pause className="size-3.5" />
                        ) : (
                          <Play className="size-3.5 translate-x-[1px]" />
                        )}
                      </span>
                    </button>

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          title={track.isrc ? `${track.title} (ISRC: ${track.isrc})` : track.title}
                          className="text-[13.5px] font-semibold text-slate-900 dark:text-zinc-100 truncate"
                        >
                          {track.title}
                        </span>
                        {otherVersions.length > 0 && (
                          <button
                            type="button"
                            onClick={() => toggleExpandedVersions(track.cacheKey)}
                            className={cn(
                              'inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] font-medium shrink-0 transition-colors cursor-pointer',
                              isVersionsExpanded
                                ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300'
                                : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700',
                            )}
                          >
                            <Layers className="size-3 shrink-0" aria-hidden="true" />
                            <span>
                              {t('library.moreVersions', { count: otherVersions.length })}
                            </span>
                            <ChevronDown
                              className={cn(
                                'size-3 transition-transform',
                                isVersionsExpanded && 'rotate-180',
                              )}
                              aria-hidden="true"
                            />
                          </button>
                        )}
                        {track.isDead && (
                          <Pill tone="error">
                            <AlertTriangle className="size-3" aria-hidden="true" />
                            {t('library.unavailable')}
                          </Pill>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-zinc-400 min-w-0">
                        <span className="truncate text-slate-600 dark:text-zinc-300">
                          {track.artists.length > 0
                            ? track.artists.join(' / ')
                            : t('common.unknownArtist')}
                        </span>
                        {track.album && (
                          <>
                            <span className="text-slate-300 dark:text-zinc-700 shrink-0">·</span>
                            <span className="truncate">{track.album}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Desktop aligned columns / Mobile compact wrap */}
                  <div className="flex items-center justify-between gap-2 flex-wrap md:contents">
                    {/* Col 2: Primary Platform */}
                    <div className="md:w-[126px] shrink-0 flex items-center">
                      <PlatformBadge platform={track.platform} />
                    </div>

                    {/* Col 3: Version */}
                    <div className="md:w-[82px] shrink-0 flex items-center">
                      <VersionBadge version={track.versionType} />
                    </div>

                    {/* Col 4: Synced Platforms Stack */}
                    <div className="md:w-[132px] shrink-0 flex items-center">
                      {otherPlatforms.length > 0 ? (
                        <SyncedPlatformStack
                          platforms={otherPlatforms}
                          maxVisible={5}
                          getPlatformName={getPlatformName}
                          tooltip={t('library.syncedToTooltip', {
                            platforms: otherPlatforms.map(getPlatformName).join(', '),
                          })}
                        />
                      ) : (
                        <span className="text-xs text-slate-300 dark:text-zinc-700 select-none">
                          --
                        </span>
                      )}
                    </div>

                    {/* Col 5: Duration */}
                    <div className="md:w-[46px] shrink-0 text-xs font-mono text-slate-400 dark:text-zinc-500 tabular-nums md:text-right">
                      {formatDuration(track.durationMs)}
                    </div>

                    {/* Col 6: Actions */}
                    <div className="md:w-[184px] shrink-0 flex items-center md:justify-end gap-1.5">
                      <Button
                        variant={isTrackPlaying ? 'primary' : 'secondary'}
                        size="xs"
                        loading={isPreviewLoading}
                        onClick={() => void handlePreviewTrack(track)}
                      >
                        {!isPreviewLoading &&
                          (isTrackPlaying ? (
                            <Pause className="size-3" aria-hidden="true" />
                          ) : (
                            <Headphones className="size-3" aria-hidden="true" />
                          ))}
                        {isTrackPlaying ? t('library.pause') : t('library.preview30s2')}
                      </Button>

                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => void fetchLyricsForTrack(track, false)}
                      >
                        <FileText className="size-3" aria-hidden="true" />
                        {t('library.lyrics')}
                      </Button>

                      <TrackOpenLinks track={toCanonicalTrack(track)} compact />
                    </div>
                  </div>
                </div>

                {/* Inline Expandable Mini-Section: Alternate Versions */}
                {isVersionsExpanded && otherVersions.length > 0 && (
                  <div className="bg-slate-50/80 dark:bg-zinc-950/60 border-t border-slate-100 dark:border-zinc-800/80 px-4 py-2.5 md:pl-16 space-y-2">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400 flex items-center gap-1.5">
                      <Layers className="size-3 text-blue-600 dark:text-blue-400" />
                      {t('library.alternateVersionsHeading', { count: otherVersions.length })}
                    </div>
                    <div className="space-y-1.5">
                      {otherVersions.map((variant) => {
                        const varDto = variantToTrackDto(track, variant);
                        const isVarCurrent = playerTrack?.cacheKey === variant.cacheKey;
                        const isVarPlaying = isVarCurrent && isPlaying;
                        const isVarLoading = previewLoadingKey === variant.cacheKey;
                        const varOtherPlatforms = variant.mappedPlatforms.filter(
                          (mp) => mp !== variant.platform,
                        );
                        return (
                          <div
                            key={variant.cacheKey}
                            className={cn(
                              'rounded-lg border px-3 py-2 flex flex-col gap-2 md:flex-row md:items-center md:gap-3 bg-white dark:bg-zinc-900/90',
                              isVarCurrent
                                ? 'border-blue-400 dark:border-blue-500'
                                : 'border-slate-200/80 dark:border-zinc-800',
                            )}
                          >
                            <div className="flex items-center gap-2.5 min-w-0 flex-1">
                              <CoverArt
                                src={variant.coverUrl ?? track.coverUrl}
                                alt={variant.title}
                                className="size-8 rounded-md shrink-0"
                                iconClassName="size-3.5"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="text-xs font-medium text-slate-900 dark:text-zinc-100 truncate">
                                  {variant.title}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                                  {variant.album || track.album || track.artists.join(' / ')}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 flex-wrap md:shrink-0">
                              <PlatformBadge platform={variant.platform} />
                              <VersionBadge version={variant.versionType} />
                              {varOtherPlatforms.length > 0 && (
                                <SyncedPlatformStack
                                  platforms={varOtherPlatforms}
                                  maxVisible={3}
                                  getPlatformName={getPlatformName}
                                  tooltip={t('library.syncedToTooltip', {
                                    platforms: varOtherPlatforms.map(getPlatformName).join(', '),
                                  })}
                                />
                              )}
                              <span className="text-[11.5px] font-mono text-slate-400 dark:text-zinc-500 tabular-nums w-10 text-right">
                                {formatDuration(variant.durationMs)}
                              </span>
                              <Button
                                variant={isVarPlaying ? 'primary' : 'secondary'}
                                size="xs"
                                loading={isVarLoading}
                                onClick={() => void handlePreviewTrack(varDto)}
                              >
                                {!isVarLoading &&
                                  (isVarPlaying ? (
                                    <Pause className="size-3" aria-hidden="true" />
                                  ) : (
                                    <Headphones className="size-3" aria-hidden="true" />
                                  ))}
                                {isVarPlaying ? t('library.pause') : t('library.preview30s2')}
                              </Button>
                              <Button
                                variant="ghost"
                                size="xs"
                                onClick={() => void fetchLyricsForTrack(varDto, false)}
                              >
                                <FileText className="size-3" aria-hidden="true" />
                                {t('library.lyrics')}
                              </Button>
                              <TrackOpenLinks track={toCanonicalTrack(variant)} compact />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </Card>
      )}

      {/* Pagination */}
      {total > 0 && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between pt-1">
          <div className="text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
            {t('library.tracksTotalPageOf', { total, page, totalPages })}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <Button
              variant="secondary"
              size="sm"
              disabled={page <= 1 || loading}
              onClick={() => goToPage(page - 1)}
            >
              <ChevronLeft className="size-3.5" aria-hidden="true" />
              {t('library.previous')}
            </Button>

            {/* Clickable page numbers with smart ellipsis */}
            <div className="hidden sm:flex items-center gap-1">
              {buildPageNumbers(page, totalPages).map((entry, idx) =>
                entry === 'ellipsis' ? (
                  <span
                    key={`ellipsis-${idx}`}
                    className="w-7 text-center text-xs text-slate-400 dark:text-zinc-500 select-none"
                  >
                    ...
                  </span>
                ) : (
                  <button
                    key={entry}
                    type="button"
                    disabled={loading}
                    onClick={() => goToPage(entry)}
                    aria-current={entry === page ? 'page' : undefined}
                    className={cn(
                      'min-w-8 h-8 px-2 rounded-lg text-xs font-mono tabular-nums transition-colors cursor-pointer disabled:opacity-50',
                      entry === page
                        ? 'bg-blue-600 text-white font-semibold shadow-2xs'
                        : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800',
                    )}
                  >
                    {entry}
                  </button>
                ),
              )}
            </div>

            <span className="sm:hidden px-2 text-xs font-medium text-slate-700 dark:text-zinc-300 tabular-nums">
              {t('library.label', { page, totalPages })}
            </span>

            <Button
              variant="secondary"
              size="sm"
              disabled={page >= totalPages || loading}
              onClick={() => goToPage(page + 1)}
            >
              {t('common.next')}
              <ChevronRight className="size-3.5" aria-hidden="true" />
            </Button>

            {/* Quick jump-to-page selector */}
            {totalPages > 1 && (
              <form
                onSubmit={handleJumpPageSubmit}
                className="inline-flex items-center gap-1.5 pl-2 ml-1 border-l border-slate-200 dark:border-zinc-800"
              >
                <span className="text-xs text-slate-500 dark:text-zinc-400">
                  {t('library.jumpToPage')}
                </span>
                <input
                  type="number"
                  min={1}
                  max={totalPages}
                  inputMode="numeric"
                  value={jumpPageInput}
                  onChange={(e) => setJumpPageInput(e.target.value)}
                  placeholder={String(page)}
                  aria-label={t('library.jumpToPage')}
                  className="w-14 h-8 px-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono tabular-nums text-center text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
                />
                <span className="text-xs text-slate-400 dark:text-zinc-500 font-mono tabular-nums">
                  / {totalPages}
                </span>
                <Button
                  type="submit"
                  variant="secondary"
                  size="sm"
                  disabled={loading || !jumpPageInput.trim()}
                >
                  {t('library.jumpGo')}
                </Button>
              </form>
            )}
          </div>
        </div>
      )}
        </>
      )}

      {/* Sticky Bottom 30s Audio Preview Mini-Player */}
      {playerTrack && (
        <div className="fixed bottom-4 left-4 right-4 lg:left-[268px] z-40 pointer-events-none flex justify-center">
          <div className="pointer-events-auto w-full max-w-4xl bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md border border-slate-200 dark:border-zinc-700 rounded-2xl shadow-xl px-3.5 py-2.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
            <div className="flex items-center gap-3 min-w-0 sm:w-64 shrink-0">
              <CoverArt
                src={playerTrack.coverUrl}
                alt={playerTrack.title}
                className="size-11 rounded-lg"
                iconClassName="size-5"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-xs font-semibold text-slate-900 dark:text-zinc-100 truncate">
                    {playerTrack.title}
                  </span>
                  {playerSource && (
                    <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400 shrink-0">
                      {playerSource === 'CACHE' ? t('library.cache') : playerSource} · {t('library.previewClipTag')}
                    </span>
                  )}
                </div>
                <p className="text-[11.5px] text-slate-500 dark:text-zinc-400 truncate">
                  {playerTrack.artists.join(' / ') || t('common.unknownArtist')}
                </p>
              </div>
            </div>

            {/* Play/Pause + Interactive Progress Bar */}
            <div className="flex items-center gap-3 flex-1 min-w-0">
              <Button
                variant="primary"
                size="sm"
                iconOnly
                onClick={togglePlayerPlayPause}
                aria-label={isPlaying ? t('library.pause') : t('library.play')}
                className="rounded-full"
              >
                {isPlaying ? (
                  <Pause className="size-4" />
                ) : (
                  <Play className="size-4 translate-x-[1px]" />
                )}
              </Button>

              <div className="flex items-center gap-2.5 flex-1 min-w-0">
                <span className="text-[11px] font-mono text-slate-500 dark:text-zinc-400 tabular-nums w-9 text-right shrink-0">
                  {formatLrcTime(displayedAudioTimeMs)}
                </span>

                <div
                  ref={progressBarRef}
                  role="slider"
                  tabIndex={0}
                  aria-label={t('library.previewProgress')}
                  aria-valuemin={0}
                  aria-valuemax={audioDurationMs}
                  aria-valuenow={displayedAudioTimeMs}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    const nextMs = computeScrubMsFromClientX(e.clientX);
                    scrubTimeRef.current = nextMs;
                    setScrubTimeMs(nextMs);
                  }}
                  onPointerMove={(e) => {
                    if (scrubTimeRef.current === null) return;
                    const nextMs = computeScrubMsFromClientX(e.clientX);
                    scrubTimeRef.current = nextMs;
                    setScrubTimeMs(nextMs);
                  }}
                  onPointerUp={(e) => {
                    if (scrubTimeRef.current === null) return;
                    const finalMs = computeScrubMsFromClientX(e.clientX);
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    }
                    scrubTimeRef.current = null;
                    setScrubTimeMs(null);
                    seekAudioMs(finalMs);
                  }}
                  onPointerCancel={(e) => {
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    }
                    scrubTimeRef.current = null;
                    setScrubTimeMs(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowRight') {
                      e.preventDefault();
                      seekAudioMs(Math.min(audioDurationMs, audioTimeMs + 3_000));
                    } else if (e.key === 'ArrowLeft') {
                      e.preventDefault();
                      seekAudioMs(Math.max(0, audioTimeMs - 3_000));
                    }
                  }}
                  className="relative py-2.5 flex-1 flex items-center cursor-pointer touch-none select-none group/bar focus-visible:outline-none"
                >
                  <div className="relative h-1.5 group-hover/bar:h-2 w-full rounded-full bg-slate-200 dark:bg-zinc-800 transition-[height] duration-150">
                    <div
                      className="h-full rounded-full bg-blue-600 dark:bg-blue-500"
                      style={{ width: `${progressPct}%` }}
                    />
                    <span
                      className={cn(
                        'pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 size-3.5 rounded-full bg-blue-600 dark:bg-blue-400 ring-2 ring-white dark:ring-zinc-900 shadow-sm transition-transform duration-100',
                        scrubTimeMs !== null
                          ? 'scale-115 opacity-100'
                          : 'scale-0 opacity-0 group-hover/bar:scale-100 group-hover/bar:opacity-100 group-focus-visible/bar:scale-100 group-focus-visible/bar:opacity-100',
                      )}
                      style={{ left: `${progressPct}%` }}
                    />
                  </div>
                </div>

                <span className="text-[11px] font-mono text-slate-500 dark:text-zinc-400 tabular-nums w-9 shrink-0">
                  {formatLrcTime(audioDurationMs)}
                </span>
              </div>
            </div>

            {/* Right controls: Volume + Lyrics + Close */}
            <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
              {/* Volume Control */}
              <div className="flex items-center gap-1.5 pr-1 sm:border-r sm:border-slate-200/80 dark:sm:border-zinc-800 sm:pr-2.5">
                <Button
                  variant="ghost"
                  size="xs"
                  iconOnly
                  onClick={toggleMute}
                  aria-label={effectiveVolume === 0 ? t('library.unmute') : t('library.mute')}
                  title={
                    effectiveVolume === 0
                      ? t('library.unmute')
                      : `${t('library.mute')} (${volumePct}%)`
                  }
                >
                  {effectiveVolume === 0 ? (
                    <VolumeX className="size-4 text-slate-400 dark:text-zinc-500" />
                  ) : effectiveVolume <= 0.5 ? (
                    <Volume1 className="size-4" />
                  ) : (
                    <Volume2 className="size-4" />
                  )}
                </Button>

                <div
                  ref={volumeBarRef}
                  role="slider"
                  tabIndex={0}
                  aria-label={t('library.volume')}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={volumePct}
                  aria-valuetext={`${volumePct}%`}
                  title={`${t('library.volume')} ${volumePct}%`}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    draggingVolumeRef.current = true;
                    setDraggingVolume(true);
                    applyVolumeLevel(computeVolumeFromClientX(e.clientX));
                  }}
                  onPointerMove={(e) => {
                    if (!draggingVolumeRef.current) return;
                    applyVolumeLevel(computeVolumeFromClientX(e.clientX));
                  }}
                  onPointerUp={(e) => {
                    if (!draggingVolumeRef.current) return;
                    applyVolumeLevel(computeVolumeFromClientX(e.clientX));
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    }
                    draggingVolumeRef.current = false;
                    setDraggingVolume(false);
                  }}
                  onPointerCancel={(e) => {
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    }
                    draggingVolumeRef.current = false;
                    setDraggingVolume(false);
                  }}
                  onWheel={(e) => {
                    e.preventDefault();
                    const delta = e.deltaY < 0 ? 0.05 : -0.05;
                    applyVolumeLevel(effectiveVolume + delta);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
                      e.preventDefault();
                      applyVolumeLevel(effectiveVolume + 0.05);
                    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
                      e.preventDefault();
                      applyVolumeLevel(effectiveVolume - 0.05);
                    }
                  }}
                  className="relative py-2.5 w-20 flex items-center cursor-pointer touch-none select-none group/vol focus-visible:outline-none"
                >
                  <div className="relative h-1.5 group-hover/vol:h-2 w-full rounded-full bg-slate-200 dark:bg-zinc-800 transition-[height] duration-150">
                    <div
                      className="h-full rounded-full bg-blue-600 dark:bg-blue-500"
                      style={{ width: `${volumePct}%` }}
                    />
                    <span
                      className={cn(
                        'pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 size-3 rounded-full bg-blue-600 dark:bg-blue-400 ring-2 ring-white dark:ring-zinc-900 shadow-sm transition-transform duration-100',
                        draggingVolume
                          ? 'scale-115 opacity-100'
                          : 'scale-0 opacity-0 group-hover/vol:scale-100 group-hover/vol:opacity-100 group-focus-visible/vol:scale-100 group-focus-visible/vol:opacity-100',
                      )}
                      style={{ left: `${volumePct}%` }}
                    />
                  </div>
                </div>

                <span className="hidden md:inline-block text-[10.5px] font-mono tabular-nums text-slate-400 dark:text-zinc-500 w-8 text-right select-none">
                  {volumePct}%
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => void fetchLyricsForTrack(playerTrack, false)}
                >
                  <FileText className="size-3.5" aria-hidden="true" />
                  {t('library.openLyrics')}
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  iconOnly
                  onClick={closePlayer}
                  aria-label={t('library.closePlayer')}
                  title={t('library.closePlayer')}
                >
                  <X className="size-4" />
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Synchronized Lyrics Modal */}
      <Modal
        open={Boolean(lyricsTrack)}
        onClose={() => {
          lyricsReqIdRef.current += 1;
          setLyricsTrack(null);
          setLyricsData(null);
          setLyricsLoading(false);
        }}
        size="lg"
        title={
          lyricsTrack ? (
            <div className="flex items-center gap-3 min-w-0">
              <CoverArt
                src={lyricsTrack.coverUrl}
                alt={lyricsTrack.title}
                className="size-11 rounded-lg"
                iconClassName="size-5"
              />
              <div className="min-w-0">
                <div className="truncate">{lyricsTrack.title}</div>
                <div className="text-xs font-normal text-slate-500 dark:text-zinc-400 truncate">
                  {lyricsTrack.artists.join(' / ') || t('common.unknownArtist')}
                  {lyricsTrack.album ? ` · ${lyricsTrack.album}` : ''}
                </div>
              </div>
            </div>
          ) : (
            t('library.lyrics2')
          )
        }
        footer={
          lyricsTrack ? (
            <div className="w-full flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                <Button
                  variant={isLyricsTrackPlaying && isPlaying ? 'primary' : 'secondary'}
                  size="sm"
                  loading={previewLoadingKey === lyricsTrack.cacheKey}
                  onClick={() => void handlePreviewTrack(lyricsTrack)}
                >
                  {isLyricsTrackPlaying && isPlaying ? (
                    <Pause className="size-3.5" aria-hidden="true" />
                  ) : (
                    <Volume2 className="size-3.5" aria-hidden="true" />
                  )}
                  {isLyricsTrackPlaying && isPlaying
                    ? t('library.pausePreview')
                    : t('library.preview30s2')}
                </Button>

                <Button
                  variant="secondary"
                  size="sm"
                  loading={lyricsLoading}
                  onClick={() => void fetchLyricsForTrack(lyricsTrack, true)}
                >
                  {!lyricsLoading && <RefreshCw className="size-3.5" aria-hidden="true" />}
                  {t('library.refreshLyrics')}
                </Button>
              </div>

              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  lyricsReqIdRef.current += 1;
                  setLyricsTrack(null);
                  setLyricsData(null);
                }}
              >
                {t('common.close')}
              </Button>
            </div>
          ) : undefined
        }
      >
        {lyricsTrack && (
          <div className="space-y-4">
            {/* Metadata & Source Controls Bar */}
            <div className="flex items-center justify-between gap-3 flex-wrap pb-3 border-b border-slate-100 dark:border-zinc-800">
              <div className="flex items-center gap-1.5 flex-wrap">
                <PlatformBadge platform={lyricsTrack.platform} />
                <VersionBadge version={lyricsTrack.versionType} />
                {lyricsData && (
                  <Pill tone={lyricsData.found ? 'info' : 'neutral'}>
                    {t('library.source')}
                    {getLyricsSourceLabel(lyricsData.source)}
                  </Pill>
                )}
                {lyricsData?.cached && (
                  <Pill tone="neutral">{t('library.cached')}</Pill>
                )}
                {lyricsData?.synced && (
                  <Pill tone="success">{t('library.syncedLrc')}</Pill>
                )}
              </div>

              {hasTranslations && (
                <Switch
                  checked={showTranslation}
                  onChange={setShowTranslation}
                  label={t('library.bilingual')}
                  labelPosition="left"
                  size="sm"
                />
              )}
            </div>

            {/* Lyrics Body */}
            {lyricsLoading && !lyricsData ? (
              <div className="py-16 flex flex-col items-center justify-center gap-3">
                <Loader2 className="size-6 animate-spin text-blue-600 dark:text-blue-400" />
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  {t('library.fetchingSyncedLyricsFrom')}
                </p>
              </div>
            ) : lyricsData?.instrumental ? (
              <EmptyState
                compact
                icon={<Music2 className="size-5" />}
                title={t('library.instrumentalTrack')}
                description={t('library.thisTrackIsMarked')}
              />
            ) : lyricsData?.synced && lyricsData.lines.length > 0 ? (
              <div className="space-y-1 max-h-[52vh] overflow-y-auto pr-1">
                <p className="text-[11.5px] text-slate-500 dark:text-zinc-400 bg-slate-50 dark:bg-zinc-950/60 border border-slate-200/70 dark:border-zinc-800 rounded-lg px-3 py-2 mb-2">
                  {t('library.previewClipDisclaimer')}
                </p>
                {lyricsData.lines.map((line, index) => (
                  <div
                    key={`${line.timeMs}-${index}`}
                    className="w-full text-left px-3 py-1.5 rounded-lg hover:bg-slate-50 dark:hover:bg-zinc-800/50 text-slate-800 dark:text-zinc-200 transition-colors flex items-start gap-3"
                  >
                    <span className="text-[11px] font-mono tabular-nums pt-0.5 shrink-0 w-11 text-slate-400 dark:text-zinc-500">
                      {formatLrcTime(line.timeMs)}
                    </span>
                    <span className="min-w-0 flex-1 space-y-0.5">
                      <span className="block text-sm leading-relaxed">{line.text}</span>
                      {showTranslation && line.translation && (
                        <span className="block text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
                          {line.translation}
                        </span>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            ) : lyricsData?.plainLyrics ? (
              <div className="space-y-4 max-h-[52vh] overflow-y-auto pr-1">
                <pre className="whitespace-pre-wrap font-sans text-sm leading-7 text-slate-800 dark:text-zinc-200 bg-slate-50/70 dark:bg-zinc-950/50 border border-slate-100 dark:border-zinc-800 rounded-xl p-4">
                  {lyricsData.plainLyrics}
                </pre>
                {showTranslation && lyricsData.translatedLyrics && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-slate-500 dark:text-zinc-400">
                      {t('library.translation')}
                    </div>
                    <pre className="whitespace-pre-wrap font-sans text-xs leading-6 text-slate-600 dark:text-zinc-300 bg-slate-50/50 dark:bg-zinc-950/30 border border-slate-100 dark:border-zinc-800 rounded-xl p-4">
                      {lyricsData.translatedLyrics}
                    </pre>
                  </div>
                )}
              </div>
            ) : (
              <EmptyState
                compact
                icon={<FileText className="size-5" />}
                title={t('library.noLyricsFound')}
                description={t('library.searchedLrclibNeteaseAnd')}
                action={
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={lyricsLoading}
                    onClick={() => void fetchLyricsForTrack(lyricsTrack, true)}
                  >
                    {!lyricsLoading && <RefreshCw className="size-3.5" aria-hidden="true" />}
                    {t('library.retryLookup')}
                  </Button>
                }
              />
            )}
          </div>
        )}
      </Modal>
      {/* Alternate Versions Mini-Panel Modal (for Grid View) */}
      <Modal
        open={Boolean(versionsModalTrack)}
        onClose={() => setVersionsModalTrack(null)}
        size="lg"
        title={
          versionsModalTrack
            ? t('library.otherVersionsTitle', { title: versionsModalTrack.title })
            : ''
        }
        description={
          versionsModalTrack
            ? t('library.otherVersionsDesc', {
                count: versionsModalTrack.otherVersions?.length ?? 0,
              })
            : undefined
        }
      >
        {versionsModalTrack && (
          <div className="space-y-4">
            {/* Primary Version Card */}
            <div className="rounded-xl border border-blue-200/80 dark:border-blue-900/70 bg-blue-50/40 dark:bg-blue-950/20 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <CoverArt
                  src={versionsModalTrack.coverUrl}
                  alt={versionsModalTrack.title}
                  className="size-11 rounded-lg shrink-0"
                  iconClassName="size-4"
                />
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                      {versionsModalTrack.title}
                    </span>
                    <Pill tone="info">{t('library.primaryVersion')}</Pill>
                    <VersionBadge version={versionsModalTrack.versionType} />
                  </div>
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-zinc-400 flex-wrap">
                    <PlatformBadge platform={versionsModalTrack.platform} />
                    {versionsModalTrack.album && (
                      <span className="truncate max-w-[220px]">{versionsModalTrack.album}</span>
                    )}
                    {versionsModalTrack.durationMs && (
                      <span className="font-mono tabular-nums">
                        {formatDuration(versionsModalTrack.durationMs)}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  variant={
                    playerTrack?.cacheKey === versionsModalTrack.cacheKey && isPlaying
                      ? 'primary'
                      : 'secondary'
                  }
                  size="xs"
                  loading={previewLoadingKey === versionsModalTrack.cacheKey}
                  onClick={() => void handlePreviewTrack(versionsModalTrack)}
                >
                  {previewLoadingKey !== versionsModalTrack.cacheKey &&
                    (playerTrack?.cacheKey === versionsModalTrack.cacheKey && isPlaying ? (
                      <Pause className="size-3" aria-hidden="true" />
                    ) : (
                      <Headphones className="size-3" aria-hidden="true" />
                    ))}
                  {playerTrack?.cacheKey === versionsModalTrack.cacheKey && isPlaying
                    ? t('library.pause')
                    : t('library.preview30s2')}
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    const target = versionsModalTrack;
                    setVersionsModalTrack(null);
                    void fetchLyricsForTrack(target, false);
                  }}
                >
                  <FileText className="size-3" aria-hidden="true" />
                  {t('library.lyrics')}
                </Button>
                <TrackOpenLinks track={toCanonicalTrack(versionsModalTrack)} compact />
              </div>
            </div>

            {/* Other Versions List */}
            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-500 dark:text-zinc-400">
                {t('library.alternateVersionsHeading', {
                  count: versionsModalTrack.otherVersions?.length ?? 0,
                })}
              </div>
              <div className="divide-y divide-slate-200/80 dark:divide-zinc-800 rounded-xl border border-slate-200 dark:border-zinc-800 overflow-hidden bg-white dark:bg-zinc-900">
                {(versionsModalTrack.otherVersions ?? []).map((variant) => {
                  const varDto = variantToTrackDto(versionsModalTrack, variant);
                  const isVarCurrent = playerTrack?.cacheKey === variant.cacheKey;
                  const isVarPlaying = isVarCurrent && isPlaying;
                  const isVarLoading = previewLoadingKey === variant.cacheKey;
                  return (
                    <div
                      key={variant.cacheKey}
                      className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-slate-50/70 dark:hover:bg-zinc-800/40"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <CoverArt
                          src={variant.coverUrl ?? versionsModalTrack.coverUrl}
                          alt={variant.title}
                          className="size-10 rounded-lg shrink-0"
                          iconClassName="size-4"
                        />
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[13px] font-medium text-slate-900 dark:text-zinc-100 truncate">
                              {variant.title}
                            </span>
                            <VersionBadge version={variant.versionType} />
                          </div>
                          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-zinc-400 flex-wrap">
                            <PlatformBadge platform={variant.platform} />
                            {variant.album && (
                              <span className="truncate max-w-[200px]">{variant.album}</span>
                            )}
                            {variant.durationMs && (
                              <span className="font-mono tabular-nums">
                                {formatDuration(variant.durationMs)}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          variant={isVarPlaying ? 'primary' : 'secondary'}
                          size="xs"
                          loading={isVarLoading}
                          onClick={() => void handlePreviewTrack(varDto)}
                        >
                          {!isVarLoading &&
                            (isVarPlaying ? (
                              <Pause className="size-3" aria-hidden="true" />
                            ) : (
                              <Headphones className="size-3" aria-hidden="true" />
                            ))}
                          {isVarPlaying ? t('library.pause') : t('library.preview30s2')}
                        </Button>
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => {
                            setVersionsModalTrack(null);
                            void fetchLyricsForTrack(varDto, false);
                          }}
                        >
                          <FileText className="size-3" aria-hidden="true" />
                          {t('library.lyrics')}
                        </Button>
                        <TrackOpenLinks track={toCanonicalTrack(variant)} compact />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Persistent hidden audio element unlocked synchronously within user click gestures */}
      <audio
        ref={audioRef}
        preload="auto"
        playsInline
        className="hidden"
        onLoadedMetadata={() => {
          if (primingAudioRef.current) return;
          const audio = audioRef.current;
          if (audio && Number.isFinite(audio.duration) && audio.duration > 0) {
            setAudioDurationMs(Math.round(audio.duration * 1000));
          }
        }}
        onTimeUpdate={() => {
          if (primingAudioRef.current || scrubTimeRef.current !== null) return;
          const audio = audioRef.current;
          if (audio) {
            setAudioTimeMs(Math.round(audio.currentTime * 1000));
          }
        }}
        onPlay={() => {
          if (primingAudioRef.current) return;
          setIsPlaying(true);
        }}
        onPause={() => {
          if (primingAudioRef.current) return;
          setIsPlaying(false);
        }}
        onEnded={() => {
          if (primingAudioRef.current) return;
          setIsPlaying(false);
          setAudioTimeMs(0);
        }}
        onError={() => {
          if (primingAudioRef.current) return;
          const session = playbackSessionRef.current;
          if (!session) return;
          handleMediaLoadFailure(session.reqId);
        }}
      />
    </div>
  );
}
