import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  EyeOff,
  FolderSearch,
  History,
  Layers,
  ListMusic,
  Loader2,
  Music2,
  Pause,
  Play,
  Radar,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import type {
  CanonicalTrack,
  DeadTrackAlternativesDto,
  DeadTrackFindingDto,
  DeadTrackMonitorSettings,
  DeadTrackMonitorStatusDto,
  DeadTrackReason,
  DeadTrackScanRecord,
  DeadTrackScanScope,
  DeadTrackStatus,
  Platform,
  PlatformAccountDto,
  PlaylistSummary,
} from '@tunesync/shared';
import { api } from '../api';
import {
  formatDuration,
  getPlatformLabel,
  PlatformBadge,
  VersionBadge,
} from '../components/Badges';
import { localizeMatchReason, useI18n } from '../lib/i18n';
import { PlatformLogo } from '../components/PlatformLogos';
import { TrackOpenLinks } from '../components/TrackOpenLinks';
import {
  AlertBanner,
  Button,
  Card,
  CardBody,
  CardFooter,
  CardHeader,
  EmptyState,
  FormField,
  Input,
  Modal,
  PageHeader,
  Pill,
  Select,
  StatCard,
  Switch,
  cn,
  type SelectOption,
  type SemanticTone,
} from '../components/ui';

interface DeadTracksPageProps {
  accounts: PlatformAccountDto[];
  initialStatus?: DeadTrackMonitorStatusDto | null;
  onNotify: (msg: string, isError?: boolean) => void;
  onRefreshBadge: (nextStatus?: DeadTrackMonitorStatusDto) => Promise<void> | void;
}

type MonitorTab = 'findings' | 'schedule';
type StatusFilter = 'ALL' | DeadTrackStatus;

const ALL_PLATFORMS: Platform[] = [
  'qqmusic',
  'netease',
  'spotify',
  'apple_music',
  'youtube_music',
  'tidal',
  'deezer',
  'qobuz',
  'navidrome',
  'jellyfin',
  'plex',
];

function isPublicOnlyAccount(acc: PlatformAccountDto | null | undefined): boolean {
  return Boolean(
    acc &&
      (acc.platform === 'qqmusic' ||
        acc.platform === 'netease' ||
        acc.platform === 'youtube_music' ||
        acc.platform === 'deezer') &&
      acc.authMode === 'public_only',
  );
}

const DEFAULT_SETTINGS: DeadTrackMonitorSettings = {
  enabled: false,
  frequency: 'weekly',
  timeOfDay: '04:00',
  dayOfWeek: 0,
  scanScope: 'RULE_PLAYLISTS',
  notifyOnNewDeadTracks: true,
};

const BASE_MINUTE_VALUES = ['00', '15', '30', '45'];

const DAY_OF_WEEK_LABELS: Array<{ value: string; zh: string; en: string }> = [
  { value: '0', zh: '每周日', en: 'Every Sunday' },
  { value: '1', zh: '每周一', en: 'Every Monday' },
  { value: '2', zh: '每周二', en: 'Every Tuesday' },
  { value: '3', zh: '每周三', en: 'Every Wednesday' },
  { value: '4', zh: '每周四', en: 'Every Thursday' },
  { value: '5', zh: '每周五', en: 'Every Friday' },
  { value: '6', zh: '每周六', en: 'Every Saturday' },
];

const REASON_META: Record<DeadTrackReason, { zh: string; en: string; tone: SemanticTone }> = {
  COPYRIGHT_REMOVED: { zh: '无版权 / 已下架', en: 'Removed / No Rights', tone: 'error' },
  REGION_RESTRICTED: { zh: '地区受限', en: 'Region Restricted', tone: 'warning' },
  DELETED_OR_PRIVATE: { zh: '已删除 / 私享', en: 'Deleted / Private', tone: 'error' },
  NO_CATALOG_MATCH: { zh: '无目录源', en: 'Not in Catalog', tone: 'warning' },
  UNPLAYABLE: { zh: '无法播放', en: 'Unplayable', tone: 'warning' },
};

const STATUS_META: Record<DeadTrackStatus, { zh: string; en: string; tone: SemanticTone }> = {
  OPEN: { zh: '待处理', en: 'Open', tone: 'warning' },
  REPLACED: { zh: '已替换', en: 'Replaced', tone: 'success' },
  RECOVERED: { zh: '已恢复', en: 'Recovered', tone: 'info' },
  IGNORED: { zh: '已忽略', en: 'Ignored', tone: 'neutral' },
};

const STATUS_FILTERS: Array<{ value: StatusFilter; zh: string; en: string }> = [
  { value: 'OPEN', zh: '待处理', en: 'Open' },
  { value: 'ALL', zh: '全部', en: 'All' },
  { value: 'REPLACED', zh: '已替换', en: 'Replaced' },
  { value: 'RECOVERED', zh: '已恢复', en: 'Recovered' },
  { value: 'IGNORED', zh: '已忽略', en: 'Ignored' },
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatShortDateTime(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function formatDurationMs(startedAt: number, finishedAt: number, isEn: boolean): string {
  const sec = Math.max(0, Math.round((finishedAt - startedAt) / 1000));
  if (sec < 60) return isEn ? `${sec}s` : `${sec} 秒`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return isEn ? `${m}m ${s}s` : `${m} 分 ${s} 秒`;
}

function parseTimeOfDay(timeOfDay: string): { hour: string; minute: string } {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(timeOfDay);
  if (!match) return { hour: '04', minute: '00' };
  return { hour: match[1]!, minute: match[2]! };
}

function getScoreTone(score: number): SemanticTone {
  if (score >= 0.8) return 'success';
  if (score >= 0.6) return 'info';
  return 'warning';
}

function getDefaultAltQuery(finding: DeadTrackFindingDto): string {
  return `${finding.track.title} ${finding.track.artists.join(' ')}`.trim();
}

function ToggleRow({
  checked,
  onChange,
  label,
  description,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0 space-y-0.5">
        <div className="text-[13px] font-medium text-slate-900 dark:text-zinc-100">{label}</div>
        {description && (
          <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">{description}</p>
        )}
      </div>
      <Switch
        checked={checked}
        onChange={onChange}
        ariaLabel={label}
        disabled={disabled}
        className="mt-0.5"
      />
    </div>
  );
}

function TrackCover({
  coverUrl,
  title,
  size = 'md',
}: {
  coverUrl?: string;
  title: string;
  size?: 'sm' | 'md';
}) {
  const [imgFailed, setImgFailed] = useState(false);
  useEffect(() => {
    setImgFailed(false);
  }, [coverUrl]);
  const dim = size === 'sm' ? 'size-10 rounded-lg' : 'size-12 rounded-lg';

  if (coverUrl && !imgFailed) {
    return (
      <img
        src={coverUrl}
        alt={title}
        loading="lazy"
        onError={() => setImgFailed(true)}
        className={cn(
          dim,
          'object-cover shrink-0 border border-slate-200/80 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-800',
        )}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className={cn(
        dim,
        'shrink-0 grid place-items-center border border-slate-200/80 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-800/80 text-slate-400 dark:text-zinc-500',
      )}
    >
      <Music2 className={size === 'sm' ? 'size-4' : 'size-5'} />
    </div>
  );
}

export function DeadTracksPage({
  accounts,
  initialStatus = null,
  onNotify,
  onRefreshBadge,
}: DeadTracksPageProps) {
  const { t, isEn } = useI18n();
  const [activeTab, setActiveTab] = useState<MonitorTab>('findings');
  const [status, setStatus] = useState<DeadTrackMonitorStatusDto | null>(initialStatus);
  const [findings, setFindings] = useState<DeadTrackFindingDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('OPEN');
  const [platformFilter, setPlatformFilter] = useState<Platform | 'ALL'>('ALL');
  const [searchText, setSearchText] = useState('');

  // Batch selection
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);
  const [busyFindingId, setBusyFindingId] = useState<string | null>(null);
  const selectAllRef = useRef<HTMLInputElement | null>(null);

  // Scan state
  const [scanningAll, setScanningAll] = useState(false);

  // Targeted playlist scan modal state
  const [targetScanOpen, setTargetScanOpen] = useState(false);
  const [targetScanAccountId, setTargetScanAccountId] = useState('');
  const [targetScanPlaylists, setTargetScanPlaylists] = useState<PlaylistSummary[]>([]);
  const [targetScanLoadingPl, setTargetScanLoadingPl] = useState(false);
  const [targetScanPlaylistId, setTargetScanPlaylistId] = useState('');
  const [targetScanRunning, setTargetScanRunning] = useState(false);

  // Schedule settings form state
  const [settingsForm, setSettingsForm] = useState<DeadTrackMonitorSettings>(
    initialStatus?.settings ?? DEFAULT_SETTINGS,
  );
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  // Replacement modal state
  const [replaceModalFinding, setReplaceModalFinding] = useState<DeadTrackFindingDto | null>(null);
  const [altTargetAccountId, setAltTargetAccountId] = useState('');
  const [altTargetPlaylists, setAltTargetPlaylists] = useState<PlaylistSummary[]>([]);
  const [altLoadingPlaylists, setAltLoadingPlaylists] = useState(false);
  const [altTargetPlaylistId, setAltTargetPlaylistId] = useState('');
  const [altQuery, setAltQuery] = useState('');
  const [altRemoveOriginal, setAltRemoveOriginal] = useState(true);
  const [altSearching, setAltSearching] = useState(false);
  const [altError, setAltError] = useState<string | null>(null);
  const [altResult, setAltResult] = useState<DeadTrackAlternativesDto | null>(null);
  const [replacingTrackId, setReplacingTrackId] = useState<string | null>(null);
  const altQueryRef = useRef('');
  const altSearchSeqRef = useRef(0);

  useEffect(() => {
    altQueryRef.current = altQuery;
  }, [altQuery]);

  // Audio preview state inside replacement modal
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingPreviewUrl, setPlayingPreviewUrl] = useState<string | null>(null);

  const stopPreviewAudio = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      audioRef.current = null;
    }
    setPlayingPreviewUrl(null);
  }, []);

  useEffect(() => {
    return () => {
      stopPreviewAudio();
    };
  }, [stopPreviewAudio]);

  const togglePreviewAudio = useCallback(
    (previewUrl: string) => {
      if (playingPreviewUrl === previewUrl) {
        stopPreviewAudio();
        return;
      }
      stopPreviewAudio();
      const audio = new Audio(previewUrl);
      audioRef.current = audio;
      setPlayingPreviewUrl(previewUrl);
      audio.onended = () => {
        setPlayingPreviewUrl((cur) => (cur === previewUrl ? null : cur));
      };
      audio.onerror = () => {
        setPlayingPreviewUrl((cur) => (cur === previewUrl ? null : cur));
        onNotify(
          t('该曲目试听片段暂时无法播放', 'Audio preview is currently unavailable for this track'),
          true,
        );
      };
      void audio.play().catch(() => {
        setPlayingPreviewUrl((cur) => (cur === previewUrl ? null : cur));
        onNotify(
          t('浏览器阻止或无法播放试听音频', 'Browser blocked or failed to play audio preview'),
          true,
        );
      });
    },
    [playingPreviewUrl, stopPreviewAudio, onNotify, t],
  );

  const loadAll = useCallback(
    async (opts: { syncForm?: boolean; propagateBadge?: boolean } = {}) => {
      try {
        const [nextStatus, nextFindings] = await Promise.all([
          api.getDeadTrackStatus(),
          api.listDeadTracks(),
        ]);
        setStatus(nextStatus);
        setFindings(nextFindings);
        setLoadError(null);
        if (opts.syncForm || !settingsDirty) {
          setSettingsForm({ ...DEFAULT_SETTINGS, ...nextStatus.settings });
          if (opts.syncForm) setSettingsDirty(false);
        }
        if (opts.propagateBadge !== false) {
          await onRefreshBadge(nextStatus);
        }
        return { nextStatus, nextFindings };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setLoadError(msg);
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [onRefreshBadge, settingsDirty],
  );

  useEffect(() => {
    void loadAll({ syncForm: true, propagateBadge: false }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep selections valid when findings change
  useEffect(() => {
    const validIds = new Set(findings.map((f) => f.id));
    setSelectedIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [findings]);

  // Derived filtered findings
  const queryLower = searchText.trim().toLowerCase();
  const filteredFindings = useMemo(() => {
    return findings.filter((item) => {
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (platformFilter !== 'ALL' && item.platform !== platformFilter) return false;
      if (queryLower) {
        const hay = [
          item.track.title,
          ...item.track.artists,
          item.track.album ?? '',
          item.playlistName,
          item.accountName,
          item.detail ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(queryLower)) return false;
      }
      return true;
    });
  }, [findings, statusFilter, platformFilter, queryLower]);

  const statusCounts = useMemo(() => {
    const counts = { ALL: findings.length, OPEN: 0, REPLACED: 0, RECOVERED: 0, IGNORED: 0 };
    for (const f of findings) {
      counts[f.status] += 1;
    }
    return counts;
  }, [findings]);

  const summary = status?.summary ?? {
    open: statusCounts.OPEN,
    replaced: statusCounts.REPLACED,
    ignored: statusCounts.IGNORED,
    recovered: statusCounts.RECOVERED,
    total: statusCounts.ALL,
    byPlatform: {},
  };

  // Batch selection derived state
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const filteredIds = useMemo(() => filteredFindings.map((f) => f.id), [filteredFindings]);
  const selectedInFiltered = useMemo(
    () => filteredFindings.filter((f) => selectedSet.has(f.id)),
    [filteredFindings, selectedSet],
  );
  const selectedOpenIds = useMemo(
    () => selectedInFiltered.filter((f) => f.status === 'OPEN').map((f) => f.id),
    [selectedInFiltered],
  );
  const selectedIgnoredIds = useMemo(
    () => selectedInFiltered.filter((f) => f.status === 'IGNORED').map((f) => f.id),
    [selectedInFiltered],
  );
  const allFilteredSelected =
    filteredIds.length > 0 && selectedInFiltered.length === filteredIds.length;
  const someFilteredSelected =
    selectedInFiltered.length > 0 && selectedInFiltered.length < filteredIds.length;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someFilteredSelected;
    }
  }, [someFilteredSelected]);

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      const fSet = new Set(filteredIds);
      setSelectedIds((prev) => prev.filter((id) => !fSet.has(id)));
    } else {
      setSelectedIds((prev) => [...new Set([...prev, ...filteredIds])]);
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  // Run full / default scope scan
  const handleRunScanNow = async () => {
    setScanningAll(true);
    try {
      const res = await api.runDeadTrackScan();
      await loadAll({ syncForm: false, propagateBadge: true });
      const { scan } = res;
      if (scan.status === 'FAILED') {
        onNotify(scan.errorMessage || t('曲库巡检执行失败', 'Library scan failed'), true);
      } else {
        const parts = [
          t(
            `已巡检 ${scan.playlistsScanned} 个歌单（${scan.tracksScanned} 首）`,
            `Scanned ${scan.playlistsScanned} playlists (${scan.tracksScanned} tracks)`,
          ),
          t(`发现异常 ${scan.deadFoundCount} 首`, `Found ${scan.deadFoundCount} unavailable`),
        ];
        if (scan.newDeadCount > 0) {
          parts.push(t(`新增 ${scan.newDeadCount} 首`, `${scan.newDeadCount} new`));
        }
        if (scan.recoveredCount > 0) {
          parts.push(t(`自动恢复 ${scan.recoveredCount} 首`, `${scan.recoveredCount} recovered`));
        }
        onNotify(parts.join(isEn ? ', ' : '，'), scan.status === 'PARTIAL');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setScanningAll(false);
    }
  };

  // Targeted playlist scan modal handlers
  const selectedTargetScanAccount = useMemo(
    () => accounts.find((a) => a.id === targetScanAccountId) ?? null,
    [accounts, targetScanAccountId],
  );
  const isTargetScanPublicOnly = isPublicOnlyAccount(selectedTargetScanAccount);

  const openTargetScanModal = () => {
    const firstAcc = accounts[0]?.id ?? '';
    setTargetScanAccountId(firstAcc);
    setTargetScanPlaylistId('');
    setTargetScanPlaylists([]);
    setTargetScanOpen(true);
  };

  useEffect(() => {
    if (!targetScanOpen || !targetScanAccountId) {
      setTargetScanPlaylists([]);
      setTargetScanPlaylistId('');
      setTargetScanLoadingPl(false);
      return;
    }
    if (isTargetScanPublicOnly) {
      setTargetScanPlaylists([]);
      setTargetScanPlaylistId('');
      setTargetScanLoadingPl(false);
      return;
    }
    let active = true;
    setTargetScanLoadingPl(true);
    setTargetScanPlaylistId('');
    api
      .getPlaylists(targetScanAccountId)
      .then((pls) => {
        if (!active) return;
        setTargetScanPlaylists(pls);
        if (pls.length > 0) setTargetScanPlaylistId(pls[0]!.id);
      })
      .catch((err) => {
        if (!active) return;
        setTargetScanPlaylists([]);
        onNotify(
          err instanceof Error ? err.message : t('加载歌单列表失败', 'Failed to load playlists'),
          true,
        );
      })
      .finally(() => {
        if (active) setTargetScanLoadingPl(false);
      });
    return () => {
      active = false;
    };
  }, [targetScanOpen, targetScanAccountId, isTargetScanPublicOnly, onNotify, t]);

  const handleRunTargetedScan = async () => {
    const trimmedPlaylistId = targetScanPlaylistId.trim();
    if (!targetScanAccountId || !trimmedPlaylistId) {
      onNotify(
        isTargetScanPublicOnly
          ? t('请先输入公开歌单 ID 或链接', 'Please enter a public playlist ID or URL first')
          : t('请先选择账号和要扫描的歌单', 'Please select an account and playlist to scan'),
        true,
      );
      return;
    }
    const chosenPl = targetScanPlaylists.find((p) => p.id === trimmedPlaylistId);
    setTargetScanRunning(true);
    try {
      const res = await api.runDeadTrackScan({
        accountId: targetScanAccountId,
        playlistId: trimmedPlaylistId,
        playlistName: chosenPl?.name,
      });
      await loadAll({ syncForm: false, propagateBadge: true });
      setTargetScanOpen(false);
      const { scan } = res;
      if (scan.status === 'FAILED') {
        onNotify(scan.errorMessage || t('定向扫描失败', 'Targeted scan failed'), true);
      } else {
        const targetLabel = chosenPl?.name ?? trimmedPlaylistId;
        onNotify(
          t(
            `定向扫描「${targetLabel}」完成：共 ${scan.tracksScanned} 首，异常 ${scan.deadFoundCount} 首${scan.newDeadCount > 0 ? `，新增 ${scan.newDeadCount} 首` : ''}${scan.recoveredCount > 0 ? `，恢复 ${scan.recoveredCount} 首` : ''}`,
            `Targeted scan for "${targetLabel}" finished: ${scan.tracksScanned} tracks, ${scan.deadFoundCount} unavailable${scan.newDeadCount > 0 ? `, ${scan.newDeadCount} new` : ''}${scan.recoveredCount > 0 ? `, ${scan.recoveredCount} recovered` : ''}`,
          ),
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setTargetScanRunning(false);
    }
  };

  // Single finding status / delete mutations
  const handleToggleStatus = async (finding: DeadTrackFindingDto, nextStatus: 'OPEN' | 'IGNORED') => {
    setBusyFindingId(finding.id);
    try {
      await api.updateDeadTrackStatus(finding.id, nextStatus);
      await loadAll({ syncForm: false, propagateBadge: true });
      onNotify(
        nextStatus === 'IGNORED'
          ? t(`已忽略「${finding.track.title}」`, `Ignored "${finding.track.title}"`)
          : t(`已重新打开「${finding.track.title}」`, `Reopened "${finding.track.title}"`),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyFindingId(null);
    }
  };

  const handleDeleteFinding = async (finding: DeadTrackFindingDto) => {
    if (
      !confirm(
        t(
          `确定删除「${finding.track.title}」的异常巡检记录吗？`,
          `Delete the dead-track record for "${finding.track.title}"?`,
        ),
      )
    )
      return;
    setBusyFindingId(finding.id);
    try {
      await api.deleteDeadTrack(finding.id);
      await loadAll({ syncForm: false, propagateBadge: true });
      onNotify(
        t(
          `已删除「${finding.track.title}」的巡检记录`,
          `Deleted record for "${finding.track.title}"`,
        ),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyFindingId(null);
    }
  };

  const handleBatchStatus = async (ids: string[], nextStatus: 'OPEN' | 'IGNORED') => {
    if (ids.length === 0) return;
    if (
      nextStatus === 'IGNORED' &&
      !confirm(
        t(
          `确定批量忽略选中的 ${ids.length} 条异常曲目记录吗？后续巡检将不再提醒这些条目。`,
          `Ignore ${ids.length} selected dead-track records? Future scans will skip alerts for these items.`,
        ),
      )
    ) {
      return;
    }
    setBatchBusy(true);
    try {
      let totalUpdated = 0;
      for (let i = 0; i < ids.length; i += 200) {
        const res = await api.batchUpdateDeadTrackStatus(ids.slice(i, i + 200), nextStatus);
        totalUpdated += res.updated;
      }
      setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
      await loadAll({ syncForm: false, propagateBadge: true });
      onNotify(
        nextStatus === 'IGNORED'
          ? t(`已批量忽略 ${totalUpdated} 条异常记录`, `Ignored ${totalUpdated} records`)
          : t(`已批量重新打开 ${totalUpdated} 条异常记录`, `Reopened ${totalUpdated} records`),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBatchBusy(false);
    }
  };

  // Schedule settings save
  const { hour, minute } = useMemo(
    () => parseTimeOfDay(settingsForm.timeOfDay),
    [settingsForm.timeOfDay],
  );

  const hourOptions = useMemo<SelectOption[]>(
    () =>
      Array.from({ length: 24 }, (_, idx) => {
        const val = String(idx).padStart(2, '0');
        return { value: val, label: isEn ? val : `${val} 时` };
      }),
    [isEn],
  );

  const dayOfWeekOptions = useMemo<SelectOption[]>(
    () => DAY_OF_WEEK_LABELS.map((item) => ({ value: item.value, label: isEn ? item.en : item.zh })),
    [isEn],
  );

  const minuteOptions = useMemo<SelectOption[]>(() => {
    const set = new Set(BASE_MINUTE_VALUES);
    set.add(minute);
    return Array.from(set)
      .sort()
      .map((val) => ({ value: val, label: isEn ? val : `${val} 分` }));
  }, [minute, isEn]);

  const updateSettings = (patch: Partial<DeadTrackMonitorSettings>) => {
    setSettingsDirty(true);
    setSettingsForm((prev) => ({ ...prev, ...patch }));
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const nextStatus = await api.saveDeadTrackSettings(settingsForm);
      setStatus(nextStatus);
      setSettingsForm({ ...DEFAULT_SETTINGS, ...nextStatus.settings });
      setSettingsDirty(false);
      await onRefreshBadge(nextStatus);
      onNotify(
        nextStatus.settings.enabled && nextStatus.nextRunAt
          ? t(
              `巡检设置已保存，下次巡检：${formatShortDateTime(nextStatus.nextRunAt)}`,
              `Scan settings saved. Next scan: ${formatShortDateTime(nextStatus.nextRunAt)}`,
            )
          : t('巡检设置已保存', 'Scan settings saved'),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingSettings(false);
    }
  };

  // Alternative search & replacement modal handlers
  const runAlternativeSearch = useCallback(
    async (
      finding: DeadTrackFindingDto,
      targetAccountId: string,
      queryText: string,
      targetPlaylistId?: string,
    ) => {
      const resolvedAccountId = targetAccountId || finding.accountId;
      const resolvedPlaylistId =
        resolvedAccountId === finding.accountId
          ? finding.playlistId
          : targetPlaylistId || undefined;
      const defaultQuery = getDefaultAltQuery(finding);
      const trimmedQuery = queryText.trim();
      const customQuery =
        trimmedQuery && trimmedQuery.toLowerCase() !== defaultQuery.toLowerCase()
          ? trimmedQuery
          : undefined;

      const seq = ++altSearchSeqRef.current;
      setAltSearching(true);
      setAltError(null);
      stopPreviewAudio();
      try {
        const res = await api.searchDeadTrackAlternatives(finding.id, {
          targetAccountId: resolvedAccountId,
          targetPlaylistId: resolvedPlaylistId,
          query: customQuery,
          limit: 15,
        });
        if (seq !== altSearchSeqRef.current) return;
        setAltResult(res);
      } catch (err) {
        if (seq !== altSearchSeqRef.current) return;
        const msg = err instanceof Error ? err.message : String(err);
        setAltError(msg);
        setAltResult(null);
      } finally {
        if (seq === altSearchSeqRef.current) {
          setAltSearching(false);
        }
      }
    },
    [stopPreviewAudio],
  );

  const openReplaceModal = (finding: DeadTrackFindingDto) => {
    stopPreviewAudio();
    const defaultQuery = getDefaultAltQuery(finding);
    altQueryRef.current = defaultQuery;
    setReplaceModalFinding(finding);
    setAltTargetAccountId(finding.accountId);
    setAltTargetPlaylists([]);
    setAltTargetPlaylistId('');
    setAltQuery(defaultQuery);
    setAltRemoveOriginal(true);
    setAltError(null);
    setAltResult(null);
    void runAlternativeSearch(finding, finding.accountId, defaultQuery, finding.playlistId);
  };

  const closeReplaceModal = useCallback(() => {
    altSearchSeqRef.current += 1;
    stopPreviewAudio();
    setReplaceModalFinding(null);
    setReplacingTrackId(null);
  }, [stopPreviewAudio]);

  const isCrossPlatformTarget =
    Boolean(replaceModalFinding) &&
    Boolean(altTargetAccountId) &&
    altTargetAccountId !== replaceModalFinding?.accountId;

  // Load target account playlists when cross-platform account selected, then search with dedup check
  useEffect(() => {
    if (!replaceModalFinding || !isCrossPlatformTarget || !altTargetAccountId) {
      setAltTargetPlaylists([]);
      setAltTargetPlaylistId('');
      return;
    }
    let active = true;
    setAltLoadingPlaylists(true);
    setAltTargetPlaylistId('');
    api
      .getPlaylists(altTargetAccountId)
      .then((pls) => {
        if (!active) return;
        setAltTargetPlaylists(pls);
        const firstId = pls.length > 0 ? pls[0]!.id : '';
        setAltTargetPlaylistId(firstId);
        void runAlternativeSearch(
          replaceModalFinding,
          altTargetAccountId,
          altQueryRef.current,
          firstId || undefined,
        );
      })
      .catch((err) => {
        if (!active) return;
        setAltTargetPlaylists([]);
        onNotify(
          err instanceof Error
            ? err.message
            : t('加载目标账号歌单失败', 'Failed to load target account playlists'),
          true,
        );
        void runAlternativeSearch(
          replaceModalFinding,
          altTargetAccountId,
          altQueryRef.current,
          undefined,
        );
      })
      .finally(() => {
        if (active) setAltLoadingPlaylists(false);
      });
    return () => {
      active = false;
    };
  }, [replaceModalFinding, isCrossPlatformTarget, altTargetAccountId, onNotify, runAlternativeSearch, t]);

  const handleSwitchTargetAccount = (nextAccountId: string) => {
    setAltTargetAccountId(nextAccountId);
    if (!replaceModalFinding) return;
    if (nextAccountId === replaceModalFinding.accountId) {
      void runAlternativeSearch(
        replaceModalFinding,
        nextAccountId,
        altQuery,
        replaceModalFinding.playlistId,
      );
    } else {
      altSearchSeqRef.current += 1;
      setAltResult(null);
      setAltError(null);
      setAltSearching(true);
    }
  };

  const handleSwitchTargetPlaylist = (nextPlaylistId: string) => {
    setAltTargetPlaylistId(nextPlaylistId);
    if (replaceModalFinding) {
      void runAlternativeSearch(
        replaceModalFinding,
        altTargetAccountId,
        altQuery,
        nextPlaylistId || undefined,
      );
    }
  };

  const handleConfirmReplace = async (candidateTrack: CanonicalTrack) => {
    if (!replaceModalFinding) return;
    if (isCrossPlatformTarget && !altTargetPlaylistId) {
      onNotify(
        t('请先选择跨平台转存的目标歌单', 'Please select a target playlist for cross-platform rescue'),
        true,
      );
      return;
    }
    const chosenPlaylist = isCrossPlatformTarget
      ? altTargetPlaylists.find((p) => p.id === altTargetPlaylistId)
      : undefined;

    stopPreviewAudio();
    setReplacingTrackId(candidateTrack.trackId);
    try {
      const res = await api.replaceDeadTrack(replaceModalFinding.id, {
        targetAccountId: altTargetAccountId || replaceModalFinding.accountId,
        targetPlaylistId: isCrossPlatformTarget ? altTargetPlaylistId : undefined,
        targetPlaylistName: isCrossPlatformTarget ? chosenPlaylist?.name : undefined,
        replacementTrack: candidateTrack,
        removeDeadTrack: isCrossPlatformTarget ? false : altRemoveOriginal,
      });
      await loadAll({ syncForm: false, propagateBadge: true });
      closeReplaceModal();
      const notice = res.warning
        ? t(`${res.message}（注意：${res.warning}）`, `${res.message} (Note: ${res.warning})`)
        : res.message;
      onNotify(notice, false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setReplacingTrackId(null);
    }
  };

  // Select options for accounts & playlists
  const targetedAccountOptions = useMemo<SelectOption[]>(
    () =>
      accounts.map((acc) => ({
        value: acc.id,
        label: `${getPlatformLabel(acc.platform, isEn)} · ${acc.displayName}`,
        icon: <PlatformLogo platform={acc.platform} className="size-3.5" />,
        badge: isPublicOnlyAccount(acc)
          ? t('只读', 'Read-only')
          : acc.healthStatus !== 'ACTIVE'
            ? t('异常', 'Error')
            : undefined,
      })),
    [accounts, isEn, t],
  );

  const targetedPlaylistOptions = useMemo<SelectOption[]>(
    () =>
      targetScanPlaylists.map((pl) => ({
        value: pl.id,
        label: pl.name,
        badge:
          pl.trackCount !== undefined
            ? t(`${pl.trackCount} 首`, `${pl.trackCount} tracks`)
            : undefined,
      })),
    [targetScanPlaylists, t],
  );

  const modalAccountOptions = useMemo<SelectOption[]>(() => {
    if (!replaceModalFinding) return [];
    const ownAcc = accounts.find((a) => a.id === replaceModalFinding.accountId);
    const ownLabel = `${getPlatformLabel(replaceModalFinding.platform, isEn)} ${ownAcc?.displayName ?? replaceModalFinding.accountName}`;
    const list: SelectOption[] = [
      {
        value: replaceModalFinding.accountId,
        label: t(
          `当前账号（原地替换）· ${ownLabel}`,
          `Current Account (In-place) · ${ownLabel}`,
        ),
        icon: <PlatformLogo platform={replaceModalFinding.platform} className="size-3.5" />,
      },
    ];
    for (const acc of accounts) {
      if (acc.id === replaceModalFinding.accountId) continue;
      if (isPublicOnlyAccount(acc)) continue;
      const accLabel = `${getPlatformLabel(acc.platform, isEn)} ${acc.displayName}`;
      list.push({
        value: acc.id,
        label: t(`跨平台救援 · ${accLabel}`, `Cross-Platform Rescue · ${accLabel}`),
        icon: <PlatformLogo platform={acc.platform} className="size-3.5" />,
      });
    }
    return list;
  }, [accounts, replaceModalFinding, isEn, t]);

  const modalTargetPlaylistOptions = useMemo<SelectOption[]>(
    () =>
      altTargetPlaylists.map((pl) => ({
        value: pl.id,
        label: pl.name,
        badge:
          pl.trackCount !== undefined
            ? t(`${pl.trackCount} 首`, `${pl.trackCount} tracks`)
            : undefined,
      })),
    [altTargetPlaylists, t],
  );

  const scheduleHeaderPill = useMemo(() => {
    if (loading && !status) {
      return <Pill tone="neutral">{t('加载中...', 'Loading...')}</Pill>;
    }
    if (status?.settings.enabled) {
      return (
        <Pill tone="success">
          <CalendarClock className="size-3" />
          {status.nextRunAt
            ? t(
                `已开启 · 下次 ${formatShortDateTime(status.nextRunAt)}`,
                `Enabled · Next ${formatShortDateTime(status.nextRunAt)}`,
              )
            : t('已开启', 'Enabled')}
        </Pill>
      );
    }
    return <Pill tone="neutral">{t('未开启', 'Disabled')}</Pill>;
  }, [loading, status, t]);

  const renderScanStatusPill = (scanStatus: DeadTrackScanRecord['status']) => {
    if (scanStatus === 'SUCCESS') return <Pill tone="success">{t('成功', 'Success')}</Pill>;
    if (scanStatus === 'PARTIAL') return <Pill tone="warning">{t('部分异常', 'Partial')}</Pill>;
    return <Pill tone="error">{t('失败', 'Failed')}</Pill>;
  };

  const hasNeverScanned = !loading && !status?.lastScan && findings.length === 0;
  const isScanning = scanningAll || Boolean(status?.running);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('歌曲下架与变灰巡检', 'Dead & Grayed-Out Track Monitor')}
        description={t(
          '定期扫描各平台歌单中无版权下架、地区受限或已删除的曲目，支持一键在本平台或跨平台检索替代版本并替换。',
          'Periodically scan playlists for removed, region-restricted, or deleted tracks, and search for playable replacements on the same or another platform.',
        )}
        actions={
          <>
            <Button
              variant="secondary"
              size="md"
              disabled={accounts.length === 0 || isScanning}
              onClick={openTargetScanModal}
            >
              <FolderSearch className="size-4" />
              {t('定向扫描歌单', 'Scan Single Playlist')}
            </Button>
            <Button
              variant="primary"
              size="md"
              loading={isScanning}
              disabled={accounts.length === 0}
              onClick={handleRunScanNow}
            >
              {!isScanning && <Radar className="size-4" />}
              {isScanning ? t('巡检扫描中...', 'Scanning...') : t('立即巡检', 'Scan Now')}
            </Button>
          </>
        }
      />

      {loadError && (
        <AlertBanner
          tone="error"
          title={t('加载曲库巡检数据失败', 'Failed to load dead-track monitor data')}
          description={loadError}
          action={
            <Button
              variant="secondary"
              size="xs"
              onClick={() => void loadAll({ syncForm: false }).catch(() => {})}
            >
              {t('重试', 'Retry')}
            </Button>
          }
        />
      )}

      {/* 4 Summary Stat Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard
          label={t('待处理异常', 'Open Issues')}
          value={
            <span
              className={cn(
                summary.open > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-900 dark:text-zinc-100',
              )}
            >
              {summary.open}
            </span>
          }
          meta={
            summary.open > 0
              ? t('建议尽快检索替代版本', 'Find playable replacements soon')
              : status?.lastScan
                ? t(
                    `上次巡检 ${formatShortDateTime(status.lastScan.finishedAt)}`,
                    `Last scan ${formatShortDateTime(status.lastScan.finishedAt)}`,
                  )
                : t('尚未巡检', 'Never scanned')
          }
          icon={
            <AlertTriangle
              className={cn(
                'size-4',
                summary.open > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-500 dark:text-zinc-400',
              )}
            />
          }
          className={cn(
            summary.open > 0 &&
              'border-amber-200/90 dark:border-amber-900/70 bg-amber-50/30 dark:bg-amber-950/15',
          )}
          onClick={() => {
            setActiveTab('findings');
            setStatusFilter('OPEN');
          }}
        />

        <StatCard
          label={t('已成功替换', 'Replaced')}
          value={
            <span className="text-emerald-600 dark:text-emerald-400">{summary.replaced}</span>
          }
          meta={t('原地替换或跨平台救援', 'In-place or cross-platform rescue')}
          icon={<CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />}
          onClick={() => {
            setActiveTab('findings');
            setStatusFilter('REPLACED');
          }}
        />

        <StatCard
          label={t('自动恢复可用', 'Auto-Recovered')}
          value={<span className="text-blue-600 dark:text-blue-400">{summary.recovered}</span>}
          meta={t('巡检时版权已恢复可播', 'Rights restored during scan')}
          icon={<Sparkles className="size-4 text-blue-600 dark:text-blue-400" />}
          onClick={() => {
            setActiveTab('findings');
            setStatusFilter('RECOVERED');
          }}
        />

        <StatCard
          label={t('已忽略', 'Ignored')}
          value={summary.ignored}
          meta={t('后续巡检自动跳过提醒', 'Skipped in future alerts')}
          icon={<EyeOff className="size-4 text-slate-500 dark:text-zinc-400" />}
          onClick={() => {
            setActiveTab('findings');
            setStatusFilter('IGNORED');
          }}
        />
      </div>

      {/* 2 Clean Top Tabs (matching SettingsPage tab bar style) */}
      <div>
        <div
          role="tablist"
          aria-label={t('曲库巡检视图切换', 'Dead-track monitor views')}
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 w-full sm:w-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'findings'}
            onClick={() => setActiveTab('findings')}
            className={cn(
              'flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg text-[13px] font-medium transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40',
              activeTab === 'findings'
                ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs ring-1 ring-slate-200/80 dark:ring-zinc-700'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200 hover:bg-white/60 dark:hover:bg-zinc-800/50',
            )}
          >
            <ShieldAlert
              className={cn(
                'size-4 shrink-0',
                activeTab === 'findings'
                  ? 'text-blue-600 dark:text-blue-400'
                  : 'text-slate-400 dark:text-zinc-500',
              )}
            />
            <span>{t('异常曲目清单', 'Dead Tracks')}</span>
            <span
              className={cn(
                'text-[10.5px] font-mono px-1.5 py-0.5 rounded-full leading-none',
                summary.open > 0
                  ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300'
                  : 'bg-slate-200/80 text-slate-600 dark:bg-zinc-700 dark:text-zinc-300',
              )}
            >
              {summary.open > 0 ? summary.open : summary.total}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'schedule'}
            onClick={() => setActiveTab('schedule')}
            className={cn(
              'flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg text-[13px] font-medium transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40',
              activeTab === 'schedule'
                ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs ring-1 ring-slate-200/80 dark:ring-zinc-700'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200 hover:bg-white/60 dark:hover:bg-zinc-800/50',
            )}
          >
            <Clock
              className={cn(
                'size-4 shrink-0',
                activeTab === 'schedule'
                  ? 'text-blue-600 dark:text-blue-400'
                  : 'text-slate-400 dark:text-zinc-500',
              )}
            />
            <span>{t('巡检计划与记录', 'Schedule & History')}</span>
            {status?.settings.enabled && (
              <span
                className="size-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400 shrink-0"
                aria-hidden="true"
              />
            )}
          </button>
        </div>
      </div>

      {/* Tab 1: Abnormal Tracks Findings List */}
      {activeTab === 'findings' && (
        <div className="space-y-4">
          {/* Filter Bar Card */}
          <Card className="p-4 sm:px-5 space-y-3.5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              {/* Status Filter Pills */}
              <div className="flex items-center gap-1.5 flex-wrap">
                {STATUS_FILTERS.map((sf) => {
                  const active = statusFilter === sf.value;
                  const count = statusCounts[sf.value];
                  return (
                    <button
                      key={sf.value}
                      type="button"
                      onClick={() => setStatusFilter(sf.value)}
                      className={cn(
                        'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40',
                        active
                          ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700',
                      )}
                    >
                      <span>{t(sf.zh, sf.en)}</span>
                      <span
                        className={cn(
                          'text-[10.5px] font-mono leading-none',
                          active
                            ? 'text-slate-300 dark:text-zinc-600'
                            : 'text-slate-400 dark:text-zinc-500',
                        )}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Search Input */}
              <div className="relative w-full lg:w-72 shrink-0">
                <Search className="size-3.5 text-slate-400 dark:text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  size="sm"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder={t(
                    '搜索歌名、歌手、专辑或歌单...',
                    'Search title, artist, album, or playlist...',
                  )}
                  className="pl-8"
                />
              </div>
            </div>

            {/* Platform Filter Pills */}
            <div className="flex items-center gap-1.5 flex-wrap pt-2.5 border-t border-slate-200/70 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => setPlatformFilter('ALL')}
                className={cn(
                  'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border cursor-pointer transition-colors',
                  platformFilter === 'ALL'
                    ? 'border-blue-500 dark:border-blue-400 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-400 hover:border-slate-300 dark:hover:border-zinc-700',
                )}
              >
                {t('全部平台', 'All Platforms')}
              </button>
              {ALL_PLATFORMS.map((p) => {
                const active = platformFilter === p;
                const openCount = summary.byPlatform?.[p] ?? 0;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPlatformFilter(p)}
                    className={cn(
                      'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border cursor-pointer transition-colors',
                      active
                        ? 'border-blue-500 dark:border-blue-400 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-400 hover:border-slate-300 dark:hover:border-zinc-700',
                    )}
                  >
                    <PlatformLogo platform={p} className="size-3.5" />
                    <span>{getPlatformLabel(p, isEn)}</span>
                    {openCount > 0 && (
                      <span className="text-[10.5px] font-mono px-1 rounded bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300 leading-tight">
                        {openCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Batch Actions Bar */}
            {filteredFindings.length > 0 && (
              <div className="pt-2.5 border-t border-slate-200/70 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 flex-wrap">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-zinc-300 cursor-pointer select-none">
                    <input
                      ref={selectAllRef}
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={toggleSelectAllFiltered}
                      disabled={batchBusy}
                      className="rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500 cursor-pointer"
                    />
                    <span>
                      {t(
                        `全选当前列表（${filteredFindings.length}）`,
                        `Select all in list (${filteredFindings.length})`,
                      )}
                    </span>
                  </label>
                  {selectedInFiltered.length > 0 && (
                    <button
                      type="button"
                      disabled={batchBusy}
                      onClick={() => setSelectedIds([])}
                      className="text-xs text-slate-400 dark:text-zinc-500 hover:text-slate-700 dark:hover:text-zinc-300 cursor-pointer"
                    >
                      {t('取消选择', 'Clear selection')}
                    </button>
                  )}
                </div>

                {selectedInFiltered.length > 0 && (
                  <div className="flex items-center gap-2 flex-wrap">
                    <Pill tone="info" mono>
                      {t(`已选 ${selectedInFiltered.length} 项`, `${selectedInFiltered.length} selected`)}
                    </Pill>
                    {selectedOpenIds.length > 0 && (
                      <Button
                        variant="danger-soft"
                        size="xs"
                        loading={batchBusy}
                        onClick={() => void handleBatchStatus(selectedOpenIds, 'IGNORED')}
                      >
                        {!batchBusy && <EyeOff className="size-3.5" />}
                        {t(
                          `批量忽略 (${selectedOpenIds.length})`,
                          `Ignore Selected (${selectedOpenIds.length})`,
                        )}
                      </Button>
                    )}
                    {selectedIgnoredIds.length > 0 && (
                      <Button
                        variant="secondary"
                        size="xs"
                        loading={batchBusy}
                        onClick={() => void handleBatchStatus(selectedIgnoredIds, 'OPEN')}
                      >
                        {!batchBusy && <RotateCcw className="size-3.5" />}
                        {t(
                          `批量重新打开 (${selectedIgnoredIds.length})`,
                          `Reopen Selected (${selectedIgnoredIds.length})`,
                        )}
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )}
          </Card>

          {/* Findings Content */}
          {loading ? (
            <Card padded className="flex items-center justify-center py-12">
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
                <Loader2 className="size-4 animate-spin text-blue-600 dark:text-blue-400" />
                <span>{t('正在加载异常曲目清单...', 'Loading dead tracks...')}</span>
              </div>
            </Card>
          ) : hasNeverScanned ? (
            <EmptyState
              icon={<Radar className="size-5 text-blue-600 dark:text-blue-400" />}
              title={t('尚未执行曲库巡检', 'No library scans yet')}
              description={t(
                '扫描各平台歌单，自动识别无版权下架、地区受限或已删除的灰色曲目，并支持一键检索替代版本。',
                'Scan your playlists to detect removed, region-restricted, or deleted tracks and find playable replacements in one click.',
              )}
              action={
                <Button
                  variant="primary"
                  size="md"
                  loading={isScanning}
                  disabled={accounts.length === 0}
                  onClick={handleRunScanNow}
                >
                  {!isScanning && <Radar className="size-4" />}
                  {t('立即开始首次巡检', 'Run First Scan')}
                </Button>
              }
            />
          ) : filteredFindings.length === 0 ? (
            <EmptyState
              compact={findings.length > 0}
              icon={
                findings.length === 0 ? (
                  <CheckCircle2 className="size-5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Search className="size-5" />
                )
              }
              title={
                findings.length === 0
                  ? t('曲库状态健康，未发现下架或变灰曲目', 'Library is healthy - no dead tracks found')
                  : statusFilter === 'OPEN' && platformFilter === 'ALL' && !queryLower
                    ? t('当前没有待处理的异常曲目', 'No open dead tracks to handle')
                    : t('当前筛选条件下暂无异常曲目', 'No dead tracks match current filters')
              }
              description={
                findings.length === 0
                  ? t(
                      '所有已扫描歌单中的曲目均可正常播放。你也可以在「巡检计划与记录」中开启定期自动巡检。',
                      'All tracks in scanned playlists are playable. You can enable automated scans under "Schedule & History".',
                    )
                  : t(
                      '可以切换状态或平台筛选条件，查看已替换、已恢复或已忽略的历史记录。',
                      'Switch status or platform filters to view replaced, recovered, or ignored history.',
                    )
              }
              action={
                findings.length > 0 ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setStatusFilter('ALL');
                      setPlatformFilter('ALL');
                      setSearchText('');
                    }}
                  >
                    {t('查看全部记录', 'View All Records')}
                  </Button>
                ) : (
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={isScanning}
                    disabled={accounts.length === 0}
                    onClick={handleRunScanNow}
                  >
                    {!isScanning && <RefreshCw className="size-3.5" />}
                    {t('重新巡检', 'Scan Again')}
                  </Button>
                )
              }
            />
          ) : (
            <Card divided>
              {filteredFindings.map((finding) => {
                const reasonEntry = REASON_META[finding.reason];
                const reasonMeta = reasonEntry
                  ? { label: t(reasonEntry.zh, reasonEntry.en), tone: reasonEntry.tone }
                  : { label: finding.reason, tone: 'warning' as SemanticTone };
                const statusEntry = STATUS_META[finding.status];
                const statusMeta = statusEntry
                  ? { label: t(statusEntry.zh, statusEntry.en), tone: statusEntry.tone }
                  : { label: finding.status, tone: 'neutral' as SemanticTone };
                const isSelected = selectedSet.has(finding.id);
                const isBusy = busyFindingId === finding.id || batchBusy;

                return (
                  <div
                    key={finding.id}
                    className={cn(
                      'p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition-colors',
                      isSelected
                        ? 'bg-blue-50/40 dark:bg-blue-950/20'
                        : 'hover:bg-slate-50/70 dark:hover:bg-zinc-800/30',
                    )}
                  >
                    {/* Left: Checkbox + Cover + Track Metadata */}
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        disabled={batchBusy}
                        onChange={() => toggleSelectOne(finding.id)}
                        aria-label={t(`选择 ${finding.track.title}`, `Select ${finding.track.title}`)}
                        className="mt-1.5 rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                      />

                      <TrackCover
                        coverUrl={finding.track.coverUrl}
                        title={finding.track.title}
                      />

                      <div className="min-w-0 flex-1 space-y-1.5">
                        {/* Title & Reason & Status */}
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-medium text-slate-900 dark:text-zinc-100 break-words">
                            {finding.track.title}
                          </span>
                          <Pill tone={reasonMeta.tone}>{reasonMeta.label}</Pill>
                          <Pill tone={statusMeta.tone}>{statusMeta.label}</Pill>
                          {finding.track.durationMs ? (
                            <span className="text-[11.5px] font-mono text-slate-400 dark:text-zinc-500">
                              {formatDuration(finding.track.durationMs)}
                            </span>
                          ) : null}
                          <TrackOpenLinks track={finding.track} compact />
                        </div>

                        {/* Artists & Album */}
                        <div className="text-xs text-slate-600 dark:text-zinc-300 truncate">
                          {finding.track.artists.join(' / ') || t('未知歌手', 'Unknown Artist')}
                          {finding.track.album ? (
                            <span className="text-slate-400 dark:text-zinc-500">
                              {' '}
                              · {finding.track.album}
                            </span>
                          ) : null}
                        </div>

                        {/* Platform + Playlist + Detection time */}
                        <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
                          <PlatformBadge platform={finding.platform} />
                          <span className="inline-flex items-center gap-1 min-w-0 truncate max-w-[260px]">
                            <ListMusic className="size-3 shrink-0 text-slate-400 dark:text-zinc-500" />
                            <span className="truncate font-medium text-slate-700 dark:text-zinc-300">
                              {finding.playlistName}
                            </span>
                          </span>
                          <span className="text-slate-300 dark:text-zinc-700">·</span>
                          <span className="truncate max-w-[160px]">{finding.accountName}</span>
                          <span className="text-slate-300 dark:text-zinc-700">·</span>
                          <span className="font-mono text-[11.5px] text-slate-400 dark:text-zinc-500">
                            {t(
                              `检测于 ${formatShortDateTime(finding.lastDetectedAt)}`,
                              `Detected ${formatShortDateTime(finding.lastDetectedAt)}`,
                            )}
                          </span>
                        </div>

                        {finding.detail && (
                          <p className="text-[11.5px] text-slate-400 dark:text-zinc-500 leading-relaxed">
                            {t('异常详情：', 'Details: ')}
                            {finding.detail}
                          </p>
                        )}

                        {/* Replacement Summary */}
                        {finding.status === 'REPLACED' && finding.replacementTrack && (
                          <div className="mt-2 inline-flex items-center gap-2 flex-wrap rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900/60 px-2.5 py-1.5 text-xs">
                            <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            <span className="font-medium text-emerald-800 dark:text-emerald-300">
                              {t('已替换为：', 'Replaced with:')}
                            </span>
                            <span className="text-slate-800 dark:text-zinc-100 font-medium">
                              {finding.replacementTrack.title}
                            </span>
                            <span className="text-slate-500 dark:text-zinc-400">
                              ({finding.replacementTrack.artists.join(' / ')})
                            </span>
                            <ArrowRight className="size-3 text-slate-400 shrink-0" />
                            <PlatformBadge platform={finding.replacementTrack.platform} />
                            {finding.replacementPlaylistName && (
                              <span className="text-slate-600 dark:text-zinc-300">
                                {finding.replacementPlaylistName}
                              </span>
                            )}
                            {finding.resolvedAt && (
                              <span className="font-mono text-[11px] text-slate-400 dark:text-zinc-500">
                                · {formatShortDateTime(finding.resolvedAt)}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Right: Actions */}
                    <div className="flex items-center gap-2 shrink-0 pl-7 lg:pl-0 flex-wrap">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => openReplaceModal(finding)}
                        className="inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200/80 dark:border-blue-800/70 hover:bg-blue-100 dark:hover:bg-blue-950 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 whitespace-nowrap"
                      >
                        <Search className="size-3.5" />
                        {t('检索替代版本', 'Find Alternatives')}
                      </button>

                      {finding.status === 'OPEN' && (
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => void handleToggleStatus(finding, 'IGNORED')}
                        >
                          <EyeOff className="size-3.5" />
                          {t('忽略', 'Ignore')}
                        </Button>
                      )}

                      {finding.status === 'IGNORED' && (
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => void handleToggleStatus(finding, 'OPEN')}
                        >
                          <RotateCcw className="size-3.5" />
                          {t('重新打开', 'Reopen')}
                        </Button>
                      )}

                      <Button
                        variant="ghost"
                        size="sm"
                        iconOnly
                        disabled={isBusy}
                        onClick={() => void handleDeleteFinding(finding)}
                        title={t('删除记录', 'Delete record')}
                        aria-label={t('删除记录', 'Delete record')}
                        className="text-slate-400 dark:text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </Card>
          )}
        </div>
      )}

      {/* Tab 2: Schedule Settings & Scan History */}
      {activeTab === 'schedule' && (
        <div className="max-w-3xl space-y-6">
          {/* Scheduled Scan Settings Card */}
          <Card>
            <CardHeader
              title={t('定时巡检设置', 'Scheduled Scan Settings')}
              description={t(
                '开启后将在后台按周期扫描歌单曲目可用性，自动更新恢复状态并在发现新下架曲目时发送提醒。',
                'Automatically check track availability on a schedule, update recovered tracks, and notify when new dead tracks appear.',
              )}
              action={scheduleHeaderPill}
            />
            <form onSubmit={handleSaveSettings}>
              <CardBody className="space-y-6">
                {/* Toggles */}
                <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/50 p-4 space-y-4">
                  <ToggleRow
                    checked={settingsForm.enabled}
                    onChange={(enabled) => updateSettings({ enabled })}
                    label={t('启用定时巡检', 'Enable Scheduled Scans')}
                    description={t(
                      '按照下方设定的周期和时间在后台自动检测歌单中是否出现无版权或变灰曲目。',
                      'Automatically check playlists in the background for unavailable or grayed-out tracks on the schedule below.',
                    )}
                  />

                  <div className="pt-3 border-t border-slate-200/80 dark:border-zinc-800">
                    <ToggleRow
                      checked={settingsForm.notifyOnNewDeadTracks}
                      onChange={(notifyOnNewDeadTracks) =>
                        updateSettings({ notifyOnNewDeadTracks })
                      }
                      label={t('发现新下架曲目时推送通知', 'Notify on New Dead Tracks')}
                      description={t(
                        '复用「系统设置 > 消息通知」已启用的通道（Webhook / Telegram / Bark），仅在检出新增异常时推送。',
                        'Uses enabled channels in "Settings > Notifications" (Webhook / Telegram / Bark) and only alerts on newly detected issues.',
                      )}
                    />
                  </div>
                </div>

                {/* Frequency Selector Cards */}
                <section className="space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-slate-700 dark:text-zinc-300">
                    <CalendarClock className="size-3.5 text-blue-600 dark:text-blue-400" />
                    {t('巡检频率与执行时间', 'Frequency & Execution Time')}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {(
                      [
                        {
                          value: 'daily' as const,
                          title: t('每天巡检', 'Daily'),
                          desc: t(
                            '每日定时巡检一次，第一时间察觉歌单版权变动和灰歌风险。',
                            'Run once every day to catch rights changes and unavailable tracks early.',
                          ),
                          icon: CalendarClock,
                        },
                        {
                          value: 'weekly' as const,
                          title: t('每周巡检', 'Weekly'),
                          desc: t(
                            '每周固定日期执行一次巡检，兼顾 API 配额消耗与曲库维护。',
                            'Run once a week on a fixed day to balance API quota and library health.',
                          ),
                          icon: CalendarDays,
                        },
                      ] as const
                    ).map((opt) => {
                      const Icon = opt.icon;
                      const active = settingsForm.frequency === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={active}
                          onClick={() => updateSettings({ frequency: opt.value })}
                          className={cn(
                            'p-3.5 rounded-xl border text-left flex flex-col gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40',
                            active
                              ? 'border-blue-500 dark:border-blue-400 bg-blue-50/50 dark:bg-blue-950/30 ring-1 ring-blue-500/25'
                              : 'border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-slate-300 dark:hover:border-zinc-700',
                          )}
                        >
                          <div className="flex items-center justify-between gap-2 w-full">
                            <span className="inline-flex items-center gap-2 text-xs font-medium text-slate-900 dark:text-zinc-100">
                              <span
                                className={cn(
                                  'size-7 rounded-lg inline-grid place-items-center shrink-0',
                                  active
                                    ? 'bg-blue-100 dark:bg-blue-950/70 text-blue-600 dark:text-blue-400'
                                    : 'bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400',
                                )}
                              >
                                <Icon className="size-3.5" />
                              </span>
                              {opt.title}
                            </span>
                            <span
                              className={cn(
                                'size-4 rounded-full border inline-grid place-items-center shrink-0',
                                active
                                  ? 'border-blue-600 dark:border-blue-500 bg-blue-600 dark:bg-blue-500 text-white'
                                  : 'border-slate-300 dark:border-zinc-600 bg-white dark:bg-zinc-900',
                              )}
                              aria-hidden="true"
                            >
                              {active && <Check className="size-2.5" />}
                            </span>
                          </div>
                          <p className="text-[11.5px] leading-relaxed text-slate-500 dark:text-zinc-400">
                            {opt.desc}
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  <div
                    className={cn(
                      'grid grid-cols-1 gap-3 pt-1',
                      settingsForm.frequency === 'weekly' ? 'sm:grid-cols-3' : 'sm:grid-cols-2',
                    )}
                  >
                    {settingsForm.frequency === 'weekly' && (
                      <FormField label={t('每周执行日', 'Day of Week')} htmlFor="deadtrack-dow">
                        <Select
                          id="deadtrack-dow"
                          value={String(settingsForm.dayOfWeek)}
                          options={dayOfWeekOptions}
                          onValueChange={(val) => updateSettings({ dayOfWeek: Number(val) })}
                        />
                      </FormField>
                    )}

                    <FormField label={t('执行小时', 'Hour')} htmlFor="deadtrack-hour">
                      <Select
                        id="deadtrack-hour"
                        mono
                        value={hour}
                        options={hourOptions}
                        onValueChange={(nextHour) =>
                          updateSettings({ timeOfDay: `${nextHour}:${minute}` })
                        }
                      />
                    </FormField>

                    <FormField label={t('执行分钟', 'Minute')} htmlFor="deadtrack-minute">
                      <Select
                        id="deadtrack-minute"
                        mono
                        value={minute}
                        options={minuteOptions}
                        onValueChange={(nextMin) =>
                          updateSettings({ timeOfDay: `${hour}:${nextMin}` })
                        }
                      />
                    </FormField>
                  </div>
                </section>

                {/* Scan Scope Selector Cards */}
                <section className="space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-slate-700 dark:text-zinc-300">
                    <Layers className="size-3.5 text-blue-600 dark:text-blue-400" />
                    {t('默认巡检范围', 'Default Scan Scope')}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {(
                      [
                        {
                          value: 'RULE_PLAYLISTS' as DeadTrackScanScope,
                          title: t(
                            '仅巡检同步规则关联歌单（推荐，省配额）',
                            'Sync Rule Playlists Only (Recommended, Saves Quota)',
                          ),
                          desc: t(
                            '自动去重汇总所有同步规则中的源歌单与目标歌单，覆盖核心常用歌单并减少平台接口请求。',
                            'Deduplicates all source and target playlists from your sync rules to cover key playlists while minimizing API calls.',
                          ),
                        },
                        {
                          value: 'ALL_PLAYLISTS' as DeadTrackScanScope,
                          title: t('巡检全部已绑定账号歌单', 'All Playlists Across Connected Accounts'),
                          desc: t(
                            '拉取每个已绑定账号下的全部歌单进行全量扫描，适合彻底排查历史曲库中的灰歌。',
                            'Fetches every playlist from all connected accounts for a full library audit.',
                          ),
                        },
                      ] as const
                    ).map((opt) => {
                      const active = settingsForm.scanScope === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={active}
                          onClick={() => updateSettings({ scanScope: opt.value })}
                          className={cn(
                            'p-3.5 rounded-xl border text-left flex flex-col gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40',
                            active
                              ? 'border-blue-500 dark:border-blue-400 bg-blue-50/50 dark:bg-blue-950/30 ring-1 ring-blue-500/25'
                              : 'border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-slate-300 dark:hover:border-zinc-700',
                          )}
                        >
                          <div className="flex items-center justify-between gap-2 w-full">
                            <span className="text-xs font-medium text-slate-900 dark:text-zinc-100 leading-snug">
                              {opt.title}
                            </span>
                            <span
                              className={cn(
                                'size-4 rounded-full border inline-grid place-items-center shrink-0',
                                active
                                  ? 'border-blue-600 dark:border-blue-500 bg-blue-600 dark:bg-blue-500 text-white'
                                  : 'border-slate-300 dark:border-zinc-600 bg-white dark:bg-zinc-900',
                              )}
                              aria-hidden="true"
                            >
                              {active && <Check className="size-2.5" />}
                            </span>
                          </div>
                          <p className="text-[11.5px] leading-relaxed text-slate-500 dark:text-zinc-400">
                            {opt.desc}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </section>
              </CardBody>

              <CardFooter className="justify-between flex-wrap">
                <span className="text-xs text-slate-400 dark:text-zinc-500">
                  {settingsDirty
                    ? t('有未保存的更改', 'Unsaved changes')
                    : t('设置已同步至后台调度器', 'Settings synced with background scheduler')}
                </span>
                <Button type="submit" variant="primary" size="md" loading={savingSettings}>
                  {savingSettings
                    ? t('保存中...', 'Saving...')
                    : t('保存巡检设置', 'Save Scan Settings')}
                </Button>
              </CardFooter>
            </form>
          </Card>

          {/* Recent Scan History Card */}
          <Card>
            <CardHeader
              title={t('最近巡检记录', 'Recent Scan History')}
              description={t(
                '保留最近 20 次定时与手动巡检的扫描统计与结果摘要。',
                'Keeps summary stats for the last 20 scheduled and manual scans.',
              )}
              icon={<History className="size-4" />}
              action={
                status?.history?.length ? (
                  <Pill tone="neutral" mono>
                    {t(`共 ${status.history.length} 条`, `${status.history.length} runs`)}
                  </Pill>
                ) : undefined
              }
            />
            {!status?.history || status.history.length === 0 ? (
              <CardBody>
                <div className="py-8 text-center text-xs text-slate-400 dark:text-zinc-500">
                  {t(
                    '暂无巡检记录，点击右上角「立即巡检」开始首次扫描。',
                    'No scan history yet. Click "Scan Now" in the top right to run your first scan.',
                  )}
                </div>
              </CardBody>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-zinc-800">
                {status.history.map((rec) => (
                  <div
                    key={rec.id}
                    className="px-4 py-3.5 sm:px-5 space-y-2 hover:bg-slate-50/70 dark:hover:bg-zinc-800/30"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-mono font-medium text-slate-800 dark:text-zinc-200">
                          {formatShortDateTime(rec.startedAt)}
                        </span>
                        <Pill tone={rec.trigger === 'SCHEDULED' ? 'info' : 'neutral'}>
                          {rec.trigger === 'SCHEDULED'
                            ? t('定时', 'Scheduled')
                            : t('手动', 'Manual')}
                        </Pill>
                        {renderScanStatusPill(rec.status)}
                        <span className="text-[11.5px] font-mono text-slate-400 dark:text-zinc-500">
                          {t(
                            `耗时 ${formatDurationMs(rec.startedAt, rec.finishedAt, isEn)}`,
                            `Duration ${formatDurationMs(rec.startedAt, rec.finishedAt, isEn)}`,
                          )}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        <Pill tone="neutral" mono>
                          {t(
                            `歌单 ${rec.playlistsScanned} · 曲目 ${rec.tracksScanned}`,
                            `Playlists ${rec.playlistsScanned} · Tracks ${rec.tracksScanned}`,
                          )}
                        </Pill>
                        <Pill tone={rec.deadFoundCount > 0 ? 'warning' : 'neutral'} mono>
                          {t(`异常 ${rec.deadFoundCount}`, `Dead ${rec.deadFoundCount}`)}
                        </Pill>
                        {rec.newDeadCount > 0 && (
                          <Pill tone="error" mono>
                            {t(`新增 +${rec.newDeadCount}`, `New +${rec.newDeadCount}`)}
                          </Pill>
                        )}
                        {rec.recoveredCount > 0 && (
                          <Pill tone="info" mono>
                            {t(`恢复 ${rec.recoveredCount}`, `Recovered ${rec.recoveredCount}`)}
                          </Pill>
                        )}
                      </div>
                    </div>

                    {rec.errorMessage && (
                      <div className="rounded-lg bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-900/60 px-3 py-2 text-xs text-rose-700 dark:text-rose-300 leading-relaxed break-words">
                        {rec.errorMessage}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Targeted Playlist Scan Modal */}
      <Modal
        open={targetScanOpen}
        onClose={() => {
          if (!targetScanRunning) setTargetScanOpen(false);
        }}
        title={t('定向扫描单个歌单', 'Scan Single Playlist')}
        description={t(
          '选择任意已绑定账号及其歌单，仅对该歌单执行一次变灰与下架巡检。',
          'Select any connected account and playlist to run a one-time availability scan.',
        )}
        size="sm"
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              disabled={targetScanRunning}
              onClick={() => setTargetScanOpen(false)}
            >
              {t('取消', 'Cancel')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={targetScanRunning}
              disabled={!targetScanAccountId || !targetScanPlaylistId.trim() || targetScanLoadingPl}
              onClick={() => void handleRunTargetedScan()}
            >
              {!targetScanRunning && <Radar className="size-3.5" />}
              {targetScanRunning ? t('扫描中...', 'Scanning...') : t('开始扫描', 'Start Scan')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <FormField label={t('选择账号', 'Select Account')} htmlFor="target-scan-account">
            <Select
              id="target-scan-account"
              value={targetScanAccountId}
              options={targetedAccountOptions}
              placeholder={t('请选择已绑定账号...', 'Select a connected account...')}
              onValueChange={setTargetScanAccountId}
              disabled={targetScanRunning}
            />
          </FormField>

          {isTargetScanPublicOnly ? (
            <FormField
              label={t('公开歌单 ID 或链接', 'Public Playlist ID or URL')}
              htmlFor="target-scan-playlist-input"
              help={t(
                '只读账号不支持自动拉取歌单列表，请粘贴该平台公开歌单 ID 或分享链接。',
                'Read-only accounts cannot list playlists automatically. Paste a public playlist ID or share URL.',
              )}
            >
              <Input
                id="target-scan-playlist-input"
                mono
                value={targetScanPlaylistId}
                onChange={(e) => setTargetScanPlaylistId(e.target.value)}
                placeholder={t('粘贴该平台公开歌单 ID 或链接', 'Paste public playlist ID or URL')}
                disabled={targetScanRunning}
              />
            </FormField>
          ) : (
            <FormField
              label={t('选择歌单', 'Select Playlist')}
              htmlFor="target-scan-playlist"
              help={
                targetScanLoadingPl
                  ? t('正在拉取该账号的歌单列表...', 'Loading playlists for this account...')
                  : targetScanAccountId && targetScanPlaylists.length === 0
                    ? t('该账号下暂无可读取的歌单', 'No readable playlists found for this account')
                    : undefined
              }
            >
              <Select
                id="target-scan-playlist"
                value={targetScanPlaylistId}
                options={targetedPlaylistOptions}
                placeholder={
                  targetScanLoadingPl
                    ? t('加载歌单中...', 'Loading playlists...')
                    : t('请选择要巡检的歌单...', 'Select a playlist to scan...')
                }
                onValueChange={setTargetScanPlaylistId}
                disabled={
                  targetScanRunning || targetScanLoadingPl || targetScanPlaylists.length === 0
                }
              />
            </FormField>
          )}
        </div>
      </Modal>

      {/* One-Click Alternative Search & Replacement Modal */}
      <Modal
        open={Boolean(replaceModalFinding)}
        onClose={() => {
          if (!replacingTrackId) closeReplaceModal();
        }}
        title={t('检索替代版本并一键替换', 'Find Playable Alternatives & Replace')}
        description={t(
          '优先匹配同平台可播放音源原地替换，也可切换至其他已绑定平台账号跨平台转存救援。',
          'Match playable tracks on the same platform for in-place replacement, or switch accounts for cross-platform rescue.',
        )}
        size="lg"
        footer={
          <Button
            variant="secondary"
            size="sm"
            disabled={Boolean(replacingTrackId)}
            onClick={() => {
              if (!replacingTrackId) closeReplaceModal();
            }}
          >
            {t('关闭', 'Close')}
          </Button>
        }
      >
        {replaceModalFinding && (
          <div className="space-y-4">
            {/* Dead Track Header Card */}
            <div className="rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 p-3.5 flex items-start gap-3">
              <TrackCover
                coverUrl={replaceModalFinding.track.coverUrl}
                title={replaceModalFinding.track.title}
              />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-semibold text-slate-900 dark:text-zinc-100 break-words">
                    {replaceModalFinding.track.title}
                  </span>
                  <Pill tone={REASON_META[replaceModalFinding.reason]?.tone ?? 'warning'}>
                    {REASON_META[replaceModalFinding.reason]
                      ? t(
                          REASON_META[replaceModalFinding.reason]!.zh,
                          REASON_META[replaceModalFinding.reason]!.en,
                        )
                      : replaceModalFinding.reason}
                  </Pill>
                  {replaceModalFinding.track.durationMs ? (
                    <span className="text-xs font-mono text-slate-400 dark:text-zinc-500">
                      {formatDuration(replaceModalFinding.track.durationMs)}
                    </span>
                  ) : null}
                </div>
                <div className="text-xs text-slate-600 dark:text-zinc-300 truncate">
                  {replaceModalFinding.track.artists.join(' / ') || t('未知歌手', 'Unknown Artist')}
                  {replaceModalFinding.track.album ? ` · ${replaceModalFinding.track.album}` : ''}
                </div>
                <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400 pt-0.5">
                  <PlatformBadge platform={replaceModalFinding.platform} />
                  <span className="truncate font-medium text-slate-700 dark:text-zinc-300">
                    {replaceModalFinding.playlistName}
                  </span>
                  {replaceModalFinding.detail && (
                    <>
                      <span className="text-slate-300 dark:text-zinc-700">·</span>
                      <span className="text-[11.5px] text-slate-400 dark:text-zinc-500">
                        {replaceModalFinding.detail}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Target Account + Target Playlist + Search Controls */}
            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3.5 space-y-3">
              <div
                className={cn(
                  'grid grid-cols-1 gap-3',
                  isCrossPlatformTarget ? 'sm:grid-cols-2' : 'sm:grid-cols-1',
                )}
              >
                <FormField label={t('检索与写入账号', 'Search & Target Account')} htmlFor="alt-target-account">
                  <Select
                    id="alt-target-account"
                    value={altTargetAccountId}
                    options={modalAccountOptions}
                    onValueChange={handleSwitchTargetAccount}
                    disabled={replacingTrackId !== null}
                  />
                </FormField>

                {isCrossPlatformTarget && (
                  <FormField
                    label={t('写入目标歌单', 'Target Playlist')}
                    htmlFor="alt-target-playlist"
                    help={
                      altLoadingPlaylists
                        ? t('正在拉取目标账号歌单...', 'Loading target account playlists...')
                        : altTargetPlaylists.length === 0
                          ? t('该账号暂无可写入歌单', 'No writable playlists in this account')
                          : undefined
                    }
                  >
                    <Select
                      id="alt-target-playlist"
                      value={altTargetPlaylistId}
                      options={modalTargetPlaylistOptions}
                      placeholder={
                        altLoadingPlaylists
                          ? t('加载歌单中...', 'Loading playlists...')
                          : t('请选择写入目标歌单...', 'Select target playlist...')
                      }
                      onValueChange={handleSwitchTargetPlaylist}
                      disabled={
                        replacingTrackId !== null ||
                        altLoadingPlaylists ||
                        altTargetPlaylists.length === 0
                      }
                    />
                  </FormField>
                )}
              </div>

              <form
                className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void runAlternativeSearch(
                    replaceModalFinding,
                    altTargetAccountId,
                    altQuery,
                    isCrossPlatformTarget
                      ? altTargetPlaylistId || undefined
                      : replaceModalFinding.playlistId,
                  );
                }}
              >
                <div className="relative flex-1 min-w-0">
                  <Search className="size-3.5 text-slate-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <Input
                    value={altQuery}
                    onChange={(e) => setAltQuery(e.target.value)}
                    placeholder={t(
                      '输入歌名、歌手或英文译名重新检索...',
                      'Enter title, artist, or alternate name to search...',
                    )}
                    className="pl-8"
                    disabled={altSearching || replacingTrackId !== null}
                  />
                </div>
                <Button
                  type="submit"
                  variant="secondary"
                  size="md"
                  loading={altSearching}
                  disabled={replacingTrackId !== null}
                >
                  {!altSearching && <RefreshCw className="size-3.5" />}
                  {t('重新检索', 'Search Again')}
                </Button>
              </form>

              {!isCrossPlatformTarget && (
                <div className="pt-2 border-t border-slate-200/70 dark:border-zinc-800 flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-600 dark:text-zinc-300">
                    {t(
                      '替换成功后自动从原歌单移除变灰曲目',
                      'Automatically remove the dead track from the original playlist after replacement',
                    )}
                  </span>
                  <Switch
                    checked={altRemoveOriginal}
                    onChange={setAltRemoveOriginal}
                    ariaLabel={t(
                      '替换成功后自动从原歌单移除变灰曲目',
                      'Automatically remove the dead track from the original playlist after replacement',
                    )}
                    disabled={replacingTrackId !== null}
                  />
                </div>
              )}
            </div>

            {/* Candidate Results */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
                  <span className="font-medium text-slate-700 dark:text-zinc-300">
                    {t('可播放替代候选', 'Playable Alternatives')}
                  </span>
                  {altResult && (
                    <>
                      <PlatformBadge platform={altResult.targetPlatform} />
                      <span className="font-mono text-[11.5px]">
                        {t(`共 ${altResult.candidates.length} 首`, `${altResult.candidates.length} found`)}
                      </span>
                    </>
                  )}
                </div>
                {altResult?.queryUsed && (
                  <span className="text-[11.5px] text-slate-400 dark:text-zinc-500 truncate max-w-xs">
                    {t('检索词：', 'Query: ')}
                    {altResult.queryUsed}
                  </span>
                )}
              </div>

              {!altSearching && !altError && altResult?.alreadyInTargetPlaylist && (
                <AlertBanner
                  tone="info"
                  description={t(
                    '目标歌单中似乎已存在这首曲目，请先确认下方「目标歌单已存在」标记，避免重复添加。',
                    'This track appears to already exist in the target playlist. Check the "Already in Target Playlist" badge below to avoid duplicates.',
                  )}
                />
              )}

              {altSearching ? (
                <div className="rounded-xl border border-slate-200 dark:border-zinc-800 py-10 flex flex-col items-center justify-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
                  <Loader2 className="size-5 animate-spin text-blue-600 dark:text-blue-400" />
                  <span>
                    {t(
                      '正在检索可播放替代音源并按匹配度排序...',
                      'Searching playable alternatives and ranking by match score...',
                    )}
                  </span>
                </div>
              ) : altError ? (
                <AlertBanner
                  tone="error"
                  title={t('检索替代版本失败', 'Failed to search alternatives')}
                  description={altError}
                  action={
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={() =>
                        void runAlternativeSearch(
                          replaceModalFinding,
                          altTargetAccountId,
                          altQuery,
                          isCrossPlatformTarget
                            ? altTargetPlaylistId || undefined
                            : replaceModalFinding.playlistId,
                        )
                      }
                    >
                      {t('重试', 'Retry')}
                    </Button>
                  }
                />
              ) : !altResult || altResult.candidates.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 dark:border-zinc-700 bg-slate-50/70 dark:bg-zinc-950/60 px-4 py-8 text-center space-y-1.5">
                  <p className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                    {t(
                      '当前平台未检索到可用的替代版本',
                      'No playable alternatives found on this platform',
                    )}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    {t(
                      '尝试简化关键词重新检索，或在上方切换其他已绑定平台账号执行跨平台救援。',
                      'Try simplifying your search query, or switch to another connected account above for cross-platform rescue.',
                    )}
                  </p>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 divide-y divide-slate-200 dark:divide-zinc-800 overflow-hidden">
                  {altResult.candidates.map((cand, idx) => {
                    const isPlaying =
                      Boolean(cand.track.previewUrl) &&
                      playingPreviewUrl === cand.track.previewUrl;
                    const isThisReplacing = replacingTrackId === cand.track.trackId;
                    const scorePct = Math.round(cand.score * 100);
                    const isAlreadyInTarget = Boolean(cand.alreadyInTargetPlaylist);

                    return (
                      <div
                        key={`${cand.track.trackId}-${idx}`}
                        className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/80 dark:hover:bg-zinc-800/40"
                      >
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          <TrackCover
                            coverUrl={cand.track.coverUrl}
                            title={cand.track.title}
                            size="sm"
                          />
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[13px] font-medium text-slate-900 dark:text-zinc-100 break-words">
                                {cand.track.title}
                              </span>
                              <VersionBadge version={cand.versionType} />
                              <Pill tone={getScoreTone(cand.score)} mono>
                                {scorePct}%
                              </Pill>
                              {isAlreadyInTarget && (
                                <Pill tone="success">
                                  {t('目标歌单已存在', 'Already in Target Playlist')}
                                </Pill>
                              )}
                              <span className="text-[11.5px] font-mono text-slate-400 dark:text-zinc-500">
                                {formatDuration(cand.track.durationMs)}
                              </span>
                              <TrackOpenLinks track={cand.track} compact />
                            </div>
                            <div className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                              {cand.track.artists.join(' / ') || t('未知歌手', 'Unknown Artist')}
                              {cand.track.album ? ` · ${cand.track.album}` : ''}
                            </div>
                            {cand.reason && (
                              <div className="text-[11.5px] text-slate-400 dark:text-zinc-500 leading-relaxed">
                                {localizeMatchReason(cand.reason, isEn)}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 pl-13 sm:pl-0">
                          {cand.track.previewUrl && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => togglePreviewAudio(cand.track.previewUrl!)}
                              title={
                                isPlaying
                                  ? t('暂停试听', 'Pause preview')
                                  : t('试听 30 秒片段', 'Play 30s preview')
                              }
                              aria-label={
                                isPlaying
                                  ? t('暂停试听', 'Pause preview')
                                  : t('试听 30 秒片段', 'Play 30s preview')
                              }
                            >
                              {isPlaying ? (
                                <>
                                  <Pause className="size-3.5 text-blue-600 dark:text-blue-400" />
                                  <Volume2 className="size-3.5 text-blue-600 dark:text-blue-400 animate-pulse" />
                                </>
                              ) : (
                                <>
                                  <Play className="size-3.5" />
                                  {t('试听', 'Preview')}
                                </>
                              )}
                            </Button>
                          )}

                          <Button
                            variant={isAlreadyInTarget ? 'secondary' : 'primary'}
                            size="sm"
                            loading={isThisReplacing}
                            disabled={
                              (replacingTrackId !== null && !isThisReplacing) ||
                              (isCrossPlatformTarget && !altTargetPlaylistId)
                            }
                            onClick={() => void handleConfirmReplace(cand.track)}
                          >
                            {!isThisReplacing && <Check className="size-3.5" />}
                            {isAlreadyInTarget
                              ? t('已存在 · 标记已处理', 'Exists · Mark Resolved')
                              : isCrossPlatformTarget
                                ? t('转存到目标歌单', 'Rescue to Playlist')
                                : t('一键替换', 'Replace Now')}
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
