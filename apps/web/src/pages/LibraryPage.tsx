import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Disc3,
  FileText,
  Headphones,
  LayoutGrid,
  List,
  Loader2,
  Music2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Volume2,
  X,
} from 'lucide-react';
import type {
  CanonicalTrack,
  LibraryFiltersDto,
  LibraryTrackDto,
  LyricsSource,
  Platform,
  TrackLyricsDto,
  TrackVersionType,
} from '@tunesync/shared';
import { api } from '../api';
import { useI18n } from '../lib/i18n';
import { PLATFORM_LABELS, PlatformBadge, VersionBadge, formatDuration } from '../components/Badges';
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
type SortMode = 'recent' | 'title' | 'artist' | 'duration';
type PreviewSource = 'CACHE' | 'DEEZER' | 'ITUNES';

const PAGE_SIZE_GRID = 24;
const PAGE_SIZE_LIST = 30;

function toCanonicalTrack(track: LibraryTrackDto): CanonicalTrack {
  return {
    platform: track.platform,
    trackId: track.trackId,
    title: track.title,
    artists: track.artists,
    album: track.album,
    releaseDate: track.releaseDate,
    durationMs: track.durationMs,
    isrc: track.isrc,
    previewUrl: track.previewUrl,
    coverUrl: track.coverUrl,
    externalUrl: track.externalUrl,
    versionType: track.versionType,
  };
}

function formatLrcTime(ms: number): string {
  const safeMs = Math.max(0, Math.floor(ms));
  const totalSec = Math.floor(safeMs / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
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

export function LibraryPage({
  onNotify,
}: {
  onNotify: (msg: string, isError?: boolean) => void;
}) {
  const { t, isEn } = useI18n();

  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [filtersMeta, setFiltersMeta] = useState<LibraryFiltersDto | null>(null);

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
  const [playerTrack, setPlayerTrack] = useState<LibraryTrackDto | null>(null);
  const [playerSource, setPlayerSource] = useState<PreviewSource | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioTimeMs, setAudioTimeMs] = useState(0);
  const [audioDurationMs, setAudioDurationMs] = useState(30_000);
  const [previewLoadingKey, setPreviewLoadingKey] = useState<string | null>(null);

  // Synced lyrics modal state
  const [lyricsTrack, setLyricsTrack] = useState<LibraryTrackDto | null>(null);
  const [lyricsData, setLyricsData] = useState<TrackLyricsDto | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [showTranslation, setShowTranslation] = useState(true);
  const lyricsReqIdRef = useRef(0);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);

  const pageSize = viewMode === 'grid' ? PAGE_SIZE_GRID : PAGE_SIZE_LIST;

  const getPlatformName = useCallback(
    (p: Platform): string => {
      if (isEn) {
        if (p === 'qqmusic') return 'QQ Music';
        if (p === 'netease') return 'NetEase Cloud';
      }
      return PLATFORM_LABELS[p] ?? p;
    },
    [isEn],
  );

  const getVersionLabel = useCallback(
    (v: TrackVersionType): string => {
      switch (v) {
        case 'STUDIO':
          return t('录音室版', 'Studio');
        case 'LIVE':
          return t('现场 Live', 'Live');
        case 'ACOUSTIC':
          return t('不插电', 'Acoustic');
        case 'REMIX':
          return 'Remix';
        case 'INSTRUMENTAL':
          return t('伴奏 / 纯音乐', 'Instrumental');
        case 'UNKNOWN':
        default:
          return t('未知版本', 'Unknown');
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
          return t('网易云音乐', 'NetEase');
        case 'QQMUSIC':
          return t('QQ 音乐', 'QQ Music');
        case 'NONE':
        default:
          return t('暂无来源', 'No Source');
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
          : t('加载曲库筛选项失败', 'Failed to load library filters'),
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
          : t('加载曲库列表失败', 'Failed to load library tracks'),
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
    onNotify(t('曲库数据已刷新', 'Library refreshed'));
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

  // Safe audio element teardown
  const teardownAudio = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.onerror = null;
    audio.ontimeupdate = null;
    audio.onloadedmetadata = null;
    audio.onended = null;
    audio.onplay = null;
    audio.onpause = null;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    audioRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      teardownAudio();
    };
  }, [teardownAudio]);

  const closePlayer = useCallback(() => {
    teardownAudio();
    setPlayerTrack(null);
    setPlayerSource(null);
    setIsPlaying(false);
    setAudioTimeMs(0);
    setAudioDurationMs(30_000);
  }, [teardownAudio]);

  const startAudioPlayback = useCallback(
    (track: LibraryTrackDto, previewUrl: string, source: PreviewSource) => {
      teardownAudio();

      const audio = new Audio();
      audio.preload = 'auto';
      audio.src = previewUrl;

      audio.onloadedmetadata = () => {
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          setAudioDurationMs(Math.round(audio.duration * 1000));
        }
      };
      audio.ontimeupdate = () => {
        setAudioTimeMs(Math.round(audio.currentTime * 1000));
      };
      audio.onplay = () => {
        setIsPlaying(true);
      };
      audio.onpause = () => {
        setIsPlaying(false);
      };
      audio.onended = () => {
        setIsPlaying(false);
        setAudioTimeMs(0);
      };
      audio.onerror = () => {
        setIsPlaying(false);
        onNotify(
          t(
            '试听音频加载失败，请稍后重试或打开原平台播放',
            'Preview audio failed to load. Please retry or open on the platform.',
          ),
          true,
        );
      };

      audioRef.current = audio;
      setPlayerTrack(track);
      setPlayerSource(source);
      setAudioTimeMs(0);
      setAudioDurationMs(30_000);

      void audio.play().catch(() => {
        setIsPlaying(false);
        onNotify(
          t('浏览器拦截了自动播放，请点击播放器中的播放按钮', 'Autoplay blocked by browser, click play in the bar.'),
          true,
        );
      });
    },
    [onNotify, t, teardownAudio],
  );

  const handlePreviewTrack = useCallback(
    async (track: LibraryTrackDto) => {
      // Toggle play/pause if clicking currently loaded track
      if (playerTrack && playerTrack.cacheKey === track.cacheKey && audioRef.current) {
        if (audioRef.current.paused) {
          void audioRef.current.play().catch(() => {
            onNotify(t('无法继续播放试听音频', 'Failed to resume audio preview'), true);
          });
        } else {
          audioRef.current.pause();
        }
        return;
      }

      if (track.previewUrl) {
        startAudioPlayback(track, track.previewUrl, 'CACHE');
        return;
      }

      setPreviewLoadingKey(track.cacheKey);
      try {
        const res = await api.getLibraryPreview({
          title: track.title,
          artist: track.artists[0] ?? '',
          isrc: track.isrc,
          cacheKey: track.cacheKey,
        });

        if (!res.found || !res.previewUrl) {
          onNotify(
            t(
              '未找到该曲目的 30 秒试听片段',
              'No 30s audio preview available for this track',
            ),
            true,
          );
          return;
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
        startAudioPlayback(updatedTrack, res.previewUrl, resolvedSource);
      } catch (err) {
        onNotify(
          err instanceof Error
            ? err.message
            : t('获取试听音频失败', 'Failed to resolve track preview'),
          true,
        );
      } finally {
        setPreviewLoadingKey(null);
      }
    },
    [onNotify, playerTrack, startAudioPlayback, t],
  );

  const togglePlayerPlayPause = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      void audio.play().catch(() => {
        onNotify(t('播放失败', 'Playback failed'), true);
      });
    } else {
      audio.pause();
    }
  }, [onNotify, t]);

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
          t(
            '30 秒试听片段仅包含前段音频，无法跳转至该歌词时间点',
            '30s preview cannot seek past the preview clip length',
          ),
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
              ? t('已重新拉取最新歌词', 'Lyrics refreshed')
              : t('重新检索后仍未找到歌词', 'Still no lyrics found after refresh'),
            !res.found,
          );
        }
      } catch (err) {
        if (reqId !== lyricsReqIdRef.current) return;
        onNotify(
          err instanceof Error
            ? err.message
            : t('获取歌词失败', 'Failed to fetch lyrics'),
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

  const activeLyricIndex = useMemo(() => {
    if (!isLyricsTrackPlaying || !lyricsData?.synced || lyricsData.lines.length === 0) {
      return -1;
    }
    let idx = -1;
    for (let i = 0; i < lyricsData.lines.length; i++) {
      if (lyricsData.lines[i]!.timeMs <= audioTimeMs + 150) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [audioTimeMs, isLyricsTrackPlaying, lyricsData]);

  useEffect(() => {
    if (activeLyricIndex >= 0 && isPlaying && activeLineRef.current) {
      activeLineRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [activeLyricIndex, isPlaying]);

  // Build custom Select option lists
  const platformOptions: SelectOption[] = useMemo(() => {
    const opts: SelectOption[] = [{ value: '', label: t('全部平台', 'All Platforms') }];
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
    const opts: SelectOption[] = [{ value: '', label: t('全部账号', 'All Accounts') }];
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
    const opts: SelectOption[] = [{ value: '', label: t('全部规则 / 歌单', 'All Rules / Playlists') }];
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
    const opts: SelectOption[] = [{ value: '', label: t('全部版本', 'All Versions') }];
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
      { value: 'recent', label: t('最近更新', 'Recently Updated') },
      { value: 'title', label: t('按歌名排序', 'Sort by Title') },
      { value: 'artist', label: t('按歌手排序', 'Sort by Artist') },
      { value: 'duration', label: t('按时长排序', 'Sort by Duration') },
    ],
    [t],
  );

  const progressPct =
    audioDurationMs > 0 ? Math.min(100, Math.max(0, (audioTimeMs / audioDurationMs) * 100)) : 0;

  return (
    <div className={cn('space-y-5', playerTrack && 'pb-24')}>
      <PageHeader
        title={
          <span className="inline-flex items-center gap-2.5 flex-wrap">
            <span>{t('我的曲库', 'My Library')}</span>
            <Pill tone="info" mono>
              {t(`${total} 首曲目`, `${total} tracks`)}
            </Pill>
          </span>
        }
        description={t(
          '集中浏览跨平台缓存的歌曲封面、版本标签、同步覆盖状态，支持 30 秒试听与多源双语滚动歌词。',
          'Browse cached cross-platform tracks with cover art, version badges, sync coverage, 30s audio previews, and multi-source synced lyrics.',
        )}
        actions={
          <>
            <SegmentedControl<ViewMode>
              value={viewMode}
              onChange={(next) => {
                setViewMode(next);
                setPage(1);
              }}
              options={[
                {
                  value: 'grid',
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      <LayoutGrid className="size-3.5" aria-hidden="true" />
                      {t('网格视图', 'Grid')}
                    </span>
                  ),
                },
                {
                  value: 'list',
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      <List className="size-3.5" aria-hidden="true" />
                      {t('列表视图', 'List')}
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
              <RefreshCw className="size-3.5" aria-hidden="true" />
              {t('刷新', 'Refresh')}
            </Button>
          </>
        }
      />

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
              placeholder={t(
                '搜索歌名、歌手、专辑或 ISRC 编码...',
                'Search by title, artist, album, or ISRC...',
              )}
              className="pl-9 pr-8"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                aria-label={t('清空搜索', 'Clear search')}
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
                label={t('仅看失效曲目', 'Dead Tracks Only')}
                labelPosition="right"
                size="sm"
              />
            </div>

            {hasActiveFilters && (
              <Button variant="ghost" size="sm" onClick={resetFilters}>
                <RotateCcw className="size-3.5" aria-hidden="true" />
                {t('重置筛选', 'Reset Filters')}
              </Button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <Select
            size="sm"
            value={platform}
            options={platformOptions}
            placeholder={t('全部平台', 'All Platforms')}
            onValueChange={(val) => {
              setPlatform(val);
              setPage(1);
            }}
          />
          <Select
            size="sm"
            value={accountId}
            options={accountOptions}
            placeholder={t('全部账号', 'All Accounts')}
            onValueChange={(val) => {
              setAccountId(val);
              setPage(1);
            }}
          />
          <Select
            size="sm"
            value={ruleId}
            options={ruleOptions}
            placeholder={t('全部规则 / 歌单', 'All Rules / Playlists')}
            onValueChange={(val) => {
              setRuleId(val);
              setPage(1);
            }}
          />
          <Select
            size="sm"
            value={versionType}
            options={versionOptions}
            placeholder={t('全部版本', 'All Versions')}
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
            {t('正在加载曲库曲目...', 'Loading library tracks...')}
          </p>
        </Card>
      ) : tracks.length === 0 ? (
        <EmptyState
          icon={<Disc3 className="size-5" />}
          title={
            hasActiveFilters
              ? t('没有符合筛选条件的曲目', 'No tracks match your filters')
              : t('曲库缓存暂无曲目', 'Your library cache is empty')
          }
          description={
            hasActiveFilters
              ? t(
                  '尝试放宽搜索关键词或重置部分筛选条件。',
                  'Try broadening your search query or resetting filters.',
                )
              : t(
                  '执行任意一次同步规则、歌单迁移或下架扫描后，曲目元数据与封面将自动归档到这里。',
                  'Run a sync rule, playlist transfer, or dead-track scan to populate cached tracks and cover art here.',
                )
          }
          action={
            hasActiveFilters ? (
              <Button variant="secondary" size="sm" onClick={resetFilters}>
                <RotateCcw className="size-3.5" aria-hidden="true" />
                {t('重置筛选', 'Reset Filters')}
              </Button>
            ) : undefined
          }
        />
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {tracks.map((track) => {
            const isCurrentPlayer = playerTrack?.cacheKey === track.cacheKey;
            const isTrackPlaying = isCurrentPlayer && isPlaying;
            const isPreviewLoading = previewLoadingKey === track.cacheKey;

            return (
              <div
                key={track.cacheKey}
                className={cn(
                  'group bg-white dark:bg-zinc-900 border rounded-xl shadow-xs overflow-hidden flex flex-col transition-colors',
                  isCurrentPlayer
                    ? 'border-blue-400 dark:border-blue-500 ring-1 ring-blue-500/20'
                    : 'border-slate-200 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700',
                )}
              >
                {/* Cover Art */}
                <div className="relative aspect-square w-full overflow-hidden">
                  <CoverArt
                    src={track.coverUrl}
                    alt={track.title}
                    className="size-full"
                    iconClassName="size-12"
                  />

                  {/* Top overlays */}
                  <div className="absolute top-2.5 left-2.5 right-2.5 flex items-start justify-between gap-2 pointer-events-none">
                    <div className="flex items-center gap-1 flex-wrap pointer-events-auto">
                      {track.isDead && (
                        <span
                          title={track.deadReason || t('该曲目已被标记为失效或无版权', 'Marked as unavailable')}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-rose-600/90 text-white shadow-xs backdrop-blur-xs"
                        >
                          <AlertTriangle className="size-3" aria-hidden="true" />
                          {t('已失效', 'Unavailable')}
                        </span>
                      )}
                    </div>
                    {track.durationMs && track.durationMs > 0 && (
                      <span className="px-1.5 py-0.5 rounded-md text-[11px] font-mono font-medium bg-slate-950/70 text-white backdrop-blur-xs tabular-nums">
                        {formatDuration(track.durationMs)}
                      </span>
                    )}
                  </div>

                  {/* Floating Preview Play button */}
                  <button
                    type="button"
                    onClick={() => void handlePreviewTrack(track)}
                    disabled={isPreviewLoading}
                    aria-label={
                      isTrackPlaying
                        ? t('暂停试听', 'Pause preview')
                        : t('试听 30 秒', 'Preview 30s')
                    }
                    className={cn(
                      'absolute bottom-2.5 right-2.5 size-10 rounded-full flex items-center justify-center shadow-lg transition-all cursor-pointer',
                      isTrackPlaying
                        ? 'bg-blue-600 text-white opacity-100 scale-100'
                        : 'bg-blue-600/95 hover:bg-blue-700 text-white opacity-90 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100',
                    )}
                  >
                    {isPreviewLoading ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : isTrackPlaying ? (
                      <Pause className="size-4" />
                    ) : (
                      <Play className="size-4 translate-x-[1px]" />
                    )}
                  </button>
                </div>

                {/* Card Body */}
                <div className="p-3.5 flex-1 flex flex-col gap-2.5 min-w-0">
                  <div className="min-w-0 space-y-0.5">
                    <h3
                      title={track.title}
                      className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate"
                    >
                      {track.title}
                    </h3>
                    <p
                      title={track.artists.join(' / ')}
                      className="text-xs text-slate-600 dark:text-zinc-300 truncate"
                    >
                      {track.artists.length > 0
                        ? track.artists.join(' / ')
                        : t('未知歌手', 'Unknown Artist')}
                    </p>
                    {track.album && (
                      <p
                        title={track.album}
                        className="text-[11.5px] text-slate-400 dark:text-zinc-500 truncate"
                      >
                        {track.album}
                      </p>
                    )}
                  </div>

                  {/* Badges */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <PlatformBadge platform={track.platform} />
                    <VersionBadge version={track.versionType} />
                    {track.isrc && (
                      <span
                        title={`ISRC: ${track.isrc}`}
                        className="inline-flex items-center px-1.5 py-0.5 rounded text-[10.5px] font-mono bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400 truncate max-w-[116px]"
                      >
                        {track.isrc}
                      </span>
                    )}
                  </div>

                  {/* Synced cross-platform logos */}
                  {track.mappedPlatforms.length > 1 && (
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span className="text-[11px] text-slate-400 dark:text-zinc-500 shrink-0">
                        {t('已同步平台', 'Synced on')}
                      </span>
                      <div className="flex items-center gap-1 flex-wrap justify-end">
                        {track.mappedPlatforms.map((mp) => (
                          <span
                            key={mp}
                            title={getPlatformName(mp)}
                            className="inline-flex items-center justify-center size-5 rounded-full bg-slate-100 dark:bg-zinc-800 border border-slate-200/80 dark:border-zinc-700"
                          >
                            <PlatformLogo platform={mp} className="size-3.5" />
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Footer Actions */}
                  <div className="mt-auto pt-2.5 border-t border-slate-100 dark:border-zinc-800 flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5">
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
                        {isTrackPlaying ? t('暂停', 'Pause') : t('试听 30s', 'Preview 30s')}
                      </Button>

                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => void fetchLyricsForTrack(track, false)}
                      >
                        <FileText className="size-3" aria-hidden="true" />
                        {t('查看歌词', 'Lyrics')}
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
        /* List View */
        <Card divided>
          {tracks.map((track) => {
            const isCurrentPlayer = playerTrack?.cacheKey === track.cacheKey;
            const isTrackPlaying = isCurrentPlayer && isPlaying;
            const isPreviewLoading = previewLoadingKey === track.cacheKey;

            return (
              <div
                key={track.cacheKey}
                className={cn(
                  'px-4 py-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between transition-colors',
                  isCurrentPlayer
                    ? 'bg-blue-50/50 dark:bg-blue-950/25'
                    : 'hover:bg-slate-50/80 dark:hover:bg-zinc-800/40',
                )}
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => void handlePreviewTrack(track)}
                    disabled={isPreviewLoading}
                    aria-label={
                      isTrackPlaying
                        ? t('暂停试听', 'Pause preview')
                        : t('试听 30 秒', 'Preview 30s')
                    }
                    className="relative group/thumb size-12 rounded-lg overflow-hidden shrink-0 cursor-pointer"
                  >
                    <CoverArt
                      src={track.coverUrl}
                      alt={track.title}
                      className="size-12 rounded-lg"
                      iconClassName="size-5"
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
                        <Loader2 className="size-4 animate-spin" />
                      ) : isTrackPlaying ? (
                        <Pause className="size-4" />
                      ) : (
                        <Play className="size-4 translate-x-[1px]" />
                      )}
                    </span>
                  </button>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 min-w-0 flex-wrap">
                      <span className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate max-w-full sm:max-w-[280px] lg:max-w-[360px]">
                        {track.title}
                      </span>
                      {track.isDead && (
                        <Pill tone="error">
                          <AlertTriangle className="size-3" aria-hidden="true" />
                          {t('已失效', 'Unavailable')}
                        </Pill>
                      )}
                      {track.isrc && (
                        <span className="hidden md:inline-flex px-1.5 py-0.5 rounded text-[10.5px] font-mono bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400">
                          {track.isrc}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-zinc-400 min-w-0 flex-wrap">
                      <span className="truncate max-w-[220px] text-slate-700 dark:text-zinc-300">
                        {track.artists.length > 0
                          ? track.artists.join(' / ')
                          : t('未知歌手', 'Unknown Artist')}
                      </span>
                      {track.album && (
                        <>
                          <span className="text-slate-300 dark:text-zinc-700">·</span>
                          <span className="truncate max-w-[220px]">{track.album}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Metadata + Actions */}
                <div className="flex items-center justify-between sm:justify-end gap-2.5 flex-wrap shrink-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <PlatformBadge platform={track.platform} />
                    <VersionBadge version={track.versionType} />

                    {track.mappedPlatforms.length > 1 && (
                      <div
                        className="inline-flex items-center gap-1 pl-1"
                        title={t('跨平台同步覆盖', 'Synced across platforms')}
                      >
                        {track.mappedPlatforms
                          .filter((mp) => mp !== track.platform)
                          .map((mp) => (
                            <span
                              key={mp}
                              title={getPlatformName(mp)}
                              className="inline-flex items-center justify-center size-5 rounded-full bg-slate-100 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700"
                            >
                              <PlatformLogo platform={mp} className="size-3.5" />
                            </span>
                          ))}
                      </div>
                    )}

                    <span className="text-xs font-mono text-slate-400 dark:text-zinc-500 tabular-nums w-11 text-right">
                      {formatDuration(track.durationMs)}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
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
                      {isTrackPlaying ? t('暂停', 'Pause') : t('试听 30s', 'Preview 30s')}
                    </Button>

                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => void fetchLyricsForTrack(track, false)}
                    >
                      <FileText className="size-3" aria-hidden="true" />
                      {t('查看歌词', 'Lyrics')}
                    </Button>

                    <TrackOpenLinks track={toCanonicalTrack(track)} compact />
                  </div>
                </div>
              </div>
            );
          })}
        </Card>
      )}

      {/* Pagination */}
      {total > 0 && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between pt-1">
          <div className="text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
            {t(
              `共 ${total} 首曲目，第 ${page} / ${totalPages} 页`,
              `${total} tracks total, Page ${page} of ${totalPages}`,
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft className="size-3.5" aria-hidden="true" />
              {t('上一页', 'Previous')}
            </Button>
            <span className="px-2.5 text-xs font-medium text-slate-700 dark:text-zinc-300 tabular-nums">
              {t(`第 ${page} / ${totalPages} 页`, `${page} / ${totalPages}`)}
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              {t('下一页', 'Next')}
              <ChevronRight className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
        </div>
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
                      {playerSource === 'CACHE' ? t('缓存', 'Cache') : playerSource}
                    </span>
                  )}
                </div>
                <p className="text-[11.5px] text-slate-500 dark:text-zinc-400 truncate">
                  {playerTrack.artists.join(' / ') || t('未知歌手', 'Unknown Artist')}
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
                aria-label={isPlaying ? t('暂停', 'Pause') : t('播放', 'Play')}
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
                  {formatLrcTime(audioTimeMs)}
                </span>

                <div
                  role="slider"
                  tabIndex={0}
                  aria-label={t('试听进度', 'Preview progress')}
                  aria-valuemin={0}
                  aria-valuemax={audioDurationMs}
                  aria-valuenow={audioTimeMs}
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    if (rect.width <= 0) return;
                    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
                    seekAudioMs(ratio * audioDurationMs);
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
                  className="relative h-2 flex-1 rounded-full bg-slate-200 dark:bg-zinc-800 cursor-pointer overflow-hidden group/bar"
                >
                  <div
                    className="h-full rounded-full bg-blue-600 dark:bg-blue-500 transition-[width] duration-100"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>

                <span className="text-[11px] font-mono text-slate-500 dark:text-zinc-400 tabular-nums w-9 shrink-0">
                  {formatLrcTime(audioDurationMs)}
                </span>
              </div>
            </div>

            {/* Right controls */}
            <div className="flex items-center justify-end gap-1.5 shrink-0">
              <Button
                variant="secondary"
                size="xs"
                onClick={() => void fetchLyricsForTrack(playerTrack, false)}
              >
                <FileText className="size-3.5" aria-hidden="true" />
                {t('打开歌词', 'Open Lyrics')}
              </Button>
              <Button
                variant="ghost"
                size="xs"
                iconOnly
                onClick={closePlayer}
                aria-label={t('关闭播放器', 'Close player')}
                title={t('关闭播放器', 'Close player')}
              >
                <X className="size-4" />
              </Button>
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
                  {lyricsTrack.artists.join(' / ') || t('未知歌手', 'Unknown Artist')}
                  {lyricsTrack.album ? ` · ${lyricsTrack.album}` : ''}
                </div>
              </div>
            </div>
          ) : (
            t('歌词', 'Lyrics')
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
                    ? t('暂停试听', 'Pause Preview')
                    : t('试听 30s', 'Preview 30s')}
                </Button>

                <Button
                  variant="secondary"
                  size="sm"
                  loading={lyricsLoading}
                  onClick={() => void fetchLyricsForTrack(lyricsTrack, true)}
                >
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  {t('刷新歌词', 'Refresh Lyrics')}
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
                {t('关闭', 'Close')}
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
                    {t('歌词源: ', 'Source: ')}
                    {getLyricsSourceLabel(lyricsData.source)}
                  </Pill>
                )}
                {lyricsData?.cached && (
                  <Pill tone="neutral">{t('本地缓存', 'Cached')}</Pill>
                )}
                {lyricsData?.synced && (
                  <Pill tone="success">{t('时间轴同步', 'Synced LRC')}</Pill>
                )}
              </div>

              {hasTranslations && (
                <Switch
                  checked={showTranslation}
                  onChange={setShowTranslation}
                  label={t('双语翻译', 'Bilingual')}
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
                  {t('正在多源检索同步歌词...', 'Fetching synced lyrics from sources...')}
                </p>
              </div>
            ) : lyricsData?.instrumental ? (
              <EmptyState
                compact
                icon={<Music2 className="size-5" />}
                title={t('纯音乐，暂无歌词', 'Instrumental Track')}
                description={t(
                  '该曲目标记为纯音乐或无填词伴奏，请尽情欣赏旋律。',
                  'This track is marked as instrumental with no vocal lyrics.',
                )}
              />
            ) : lyricsData?.synced && lyricsData.lines.length > 0 ? (
              <div className="space-y-1 max-h-[52vh] overflow-y-auto pr-1">
                {isLyricsTrackPlaying && (
                  <p className="text-[11.5px] text-blue-600 dark:text-blue-400 pb-1.5">
                    {t(
                      '正在同步 30 秒试听进度，点击前段歌词行可跳转播放位置。',
                      'Synced with 30s audio preview. Click a line within the clip to seek.',
                    )}
                  </p>
                )}
                {lyricsData.lines.map((line, index) => {
                  const isActive = index === activeLyricIndex;
                  return (
                    <button
                      key={`${line.timeMs}-${index}`}
                      ref={isActive ? activeLineRef : null}
                      type="button"
                      onClick={() => {
                        if (isLyricsTrackPlaying) {
                          seekAudioMs(line.timeMs);
                        }
                      }}
                      className={cn(
                        'w-full text-left px-3 py-2 rounded-lg transition-colors flex items-start gap-3',
                        isLyricsTrackPlaying && 'cursor-pointer',
                        !isLyricsTrackPlaying && 'cursor-default',
                        isActive
                          ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                          : 'hover:bg-slate-50 dark:hover:bg-zinc-800/60 text-slate-800 dark:text-zinc-200',
                      )}
                    >
                      <span
                        className={cn(
                          'text-[11px] font-mono tabular-nums pt-0.5 shrink-0 w-11',
                          isActive
                            ? 'text-blue-600 dark:text-blue-400 font-semibold'
                            : 'text-slate-400 dark:text-zinc-500',
                        )}
                      >
                        {formatLrcTime(line.timeMs)}
                      </span>
                      <span className="min-w-0 flex-1 space-y-0.5">
                        <span
                          className={cn(
                            'block text-sm leading-relaxed',
                            isActive && 'font-semibold',
                          )}
                        >
                          {line.text}
                        </span>
                        {showTranslation && line.translation && (
                          <span
                            className={cn(
                              'block text-xs leading-relaxed',
                              isActive
                                ? 'text-blue-600/80 dark:text-blue-300/80'
                                : 'text-slate-500 dark:text-zinc-400',
                            )}
                          >
                            {line.translation}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : lyricsData?.plainLyrics ? (
              <div className="space-y-4 max-h-[52vh] overflow-y-auto pr-1">
                <pre className="whitespace-pre-wrap font-sans text-sm leading-7 text-slate-800 dark:text-zinc-200 bg-slate-50/70 dark:bg-zinc-950/50 border border-slate-100 dark:border-zinc-800 rounded-xl p-4">
                  {lyricsData.plainLyrics}
                </pre>
                {showTranslation && lyricsData.translatedLyrics && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-slate-500 dark:text-zinc-400">
                      {t('参考译文', 'Translation')}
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
                title={t('暂未找到该曲目的歌词', 'No Lyrics Found')}
                description={t(
                  '已依次检索 LRCLIB、网易云音乐与 QQ 音乐曲库，可尝试点击下方按钮强制刷新重试。',
                  'Searched LRCLIB, NetEase, and QQ Music. You can force a fresh lookup below.',
                )}
                action={
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={lyricsLoading}
                    onClick={() => void fetchLyricsForTrack(lyricsTrack, true)}
                  >
                    <RefreshCw className="size-3.5" aria-hidden="true" />
                    {t('重新检索歌词', 'Retry Lookup')}
                  </Button>
                }
              />
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
