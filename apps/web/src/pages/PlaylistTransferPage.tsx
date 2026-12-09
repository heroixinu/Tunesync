import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  FileUp,
  FolderOpen,
  KeyRound,
  Link2,
  ListMusic,
  Music2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import type {
  DiscogsFolderDto,
  DiscogsSource,
  MatchCandidate,
  ParsedTransferTrack,
  Platform,
  PlatformAccountDto,
  PlaylistSummary,
  TrackVersionType,
  TransferCommitResultDto,
  TransferExportFormat,
  TransferExportResultDto,
  TransferFileFormat,
  TransferMatchItemDto,
  TransferMatchResultDto,
  TransferMatchStatus,
  TransferParseResultDto,
  TransferTextOrder,
  VersionPolicy,
} from '@tunesync/shared';
import { api } from '../api';
import discogsPng from '../assets/discogs.png';
import musicBrainzSvg from '../assets/musicbrainz.svg';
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
  PageHeader,
  Pill,
  SegmentedControl,
  Select,
  Textarea,
  cn,
  type SelectOption,
  type SemanticTone,
} from '../components/ui';

interface PlaylistTransferPageProps {
  accounts: PlatformAccountDto[];
  onNotify: (msg: string, isError?: boolean) => void;
}

type MainTab = 'import' | 'export';
type ImportSourceMode = 'file' | 'link' | 'discogs';
type TargetPlaylistMode = 'existing' | 'new';
type ExportSourceMode = 'account' | 'link' | 'parsed';
type MatchFilter = 'ALL' | TransferMatchStatus;

const CORE_PLATFORMS: Platform[] = [
  'qqmusic',
  'netease',
  'spotify',
  'apple_music',
  'youtube_music',
  'tidal',
  'deezer',
  'qobuz',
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

const FILE_FORMAT_LABELS: Array<{ value: TransferFileFormat; zh: string; en: string }> = [
  { value: 'auto', zh: '自动识别', en: 'Auto-detect' },
  { value: 'm3u8', zh: 'M3U8 播放列表', en: 'M3U8 Playlist' },
  { value: 'csv', zh: 'CSV / TSV 表格', en: 'CSV / TSV Table' },
  { value: 'txt', zh: '纯文本清单', en: 'Plain Text List' },
];

const TEXT_ORDER_LABELS: Array<{ value: TransferTextOrder; zh: string; en: string }> = [
  { value: 'title_artist', zh: '歌名 - 歌手', en: 'Title - Artist' },
  { value: 'artist_title', zh: '歌手 - 歌名', en: 'Artist - Title' },
];

const VERSION_POLICY_LABELS: Array<{ value: VersionPolicy; zh: string; en: string }> = [
  { value: 'PREFER_STUDIO', zh: '优先录音室版', en: 'Prefer Studio' },
  { value: 'KEEP_ORIGINAL', zh: '保持原版本', en: 'Keep Original' },
  { value: 'PREFER_LIVE', zh: '优先现场版', en: 'Prefer Live' },
];

const DISCOGS_MAX_RELEASES_LABELS: Array<{ value: string; zh: string; en: string }> = [
  { value: '5', zh: '5 张唱片', en: '5 releases' },
  { value: '15', zh: '15 张唱片 (推荐)', en: '15 releases (Recommended)' },
  { value: '30', zh: '30 张唱片', en: '30 releases' },
  { value: '50', zh: '50 张唱片', en: '50 releases' },
];

const VERSION_SHORT_LABELS: Record<TrackVersionType, { zh: string; en: string }> = {
  STUDIO: { zh: '录音室', en: 'Studio' },
  LIVE: { zh: '现场', en: 'Live' },
  ACOUSTIC: { zh: '不插电', en: 'Acoustic' },
  REMIX: { zh: 'Remix', en: 'Remix' },
  INSTRUMENTAL: { zh: '伴奏', en: 'Instrumental' },
  UNKNOWN: { zh: '未知', en: 'Unknown' },
};

const MATCH_STATUS_META: Record<
  TransferMatchStatus,
  { zh: string; en: string; tone: SemanticTone }
> = {
  MATCHED: { zh: '匹配成功', en: 'Matched', tone: 'success' },
  ALREADY_EXISTS: { zh: '目标已存在', en: 'Already Exists', tone: 'info' },
  NEEDS_REVIEW: { zh: '待确认', en: 'Needs Review', tone: 'warning' },
  NOT_FOUND: { zh: '未找到', en: 'Not Found', tone: 'error' },
};

const EXPORT_FORMAT_CARDS: Array<{
  value: TransferExportFormat;
  titleZh: string;
  titleEn: string;
  descZh: string;
  descEn: string;
  icon: typeof ListMusic;
}> = [
  {
    value: 'm3u8',
    titleZh: 'M3U8 播放列表 (.m3u8)',
    titleEn: 'M3U8 Playlist (.m3u8)',
    descZh: '兼容 VLC / foobar2000 / Navidrome / Jellyfin / Plex',
    descEn: 'Compatible with VLC / foobar2000 / Navidrome / Jellyfin / Plex',
    icon: ListMusic,
  },
  {
    value: 'csv',
    titleZh: 'CSV 表格 (.csv)',
    titleEn: 'CSV Spreadsheet (.csv)',
    descZh: 'UTF-8 BOM，含 ISRC 与链接，Excel 直接打开不乱码',
    descEn: 'UTF-8 BOM with ISRC and links, opens cleanly in Excel',
    icon: FileSpreadsheet,
  },
  {
    value: 'txt',
    titleZh: '纯文本清单 (.txt)',
    titleEn: 'Plain Text (.txt)',
    descZh: '支持自定义「歌名 - 歌手」或「歌手 - 歌名」',
    descEn: 'Customizable "Title - Artist" or "Artist - Title" format',
    icon: FileText,
  },
];

function getScoreTone(score: number): SemanticTone {
  if (score >= 0.8) return 'success';
  if (score >= 0.6) return 'info';
  return 'warning';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function isCorePlatform(value: unknown): value is Platform {
  return typeof value === 'string' && (CORE_PLATFORMS as string[]).includes(value);
}

function triggerFileDownload(result: TransferExportResultDto): void {
  const blob = new Blob([result.content], {
    type: result.mimeType || 'text/plain;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = result.fileName || 'playlist.txt';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function getInitialCandidateIndex(item: TransferMatchItemDto): number {
  if (item.candidates.length === 0) return -1;
  if (!item.selectedCandidate) return 0;
  const idx = item.candidates.findIndex(
    (c) => c.track.trackId === item.selectedCandidate?.track.trackId,
  );
  return idx >= 0 ? idx : 0;
}

function getActiveCandidate(
  item: TransferMatchItemDto,
  chosenIdx: number | undefined,
): MatchCandidate | null {
  if (item.candidates.length > 0) {
    const idx = chosenIdx !== undefined && chosenIdx >= 0 ? chosenIdx : getInitialCandidateIndex(item);
    return item.candidates[idx] ?? item.selectedCandidate ?? item.candidates[0] ?? null;
  }
  return item.selectedCandidate ?? null;
}

export function PlaylistTransferPage({ accounts, onNotify }: PlaylistTransferPageProps) {
  const { t, isEn } = useI18n();
  const [activeTab, setActiveTab] = useState<MainTab>('import');

  // ==================== Import Tab State ====================
  const [importMode, setImportMode] = useState<ImportSourceMode>('file');
  const [fileName, setFileName] = useState('');
  const [fileSize, setFileSize] = useState<number | null>(null);
  const [fileContent, setFileContent] = useState('');
  const [fileFormat, setFileFormat] = useState<TransferFileFormat>('auto');
  const [importTextOrder, setImportTextOrder] = useState<TransferTextOrder>('title_artist');
  const [textAreaExpanded, setTextAreaExpanded] = useState(true);
  const [draggingFile, setDraggingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [shareLinkInput, setShareLinkInput] = useState('');

  // Discogs Import State
  const [discogsSource, setDiscogsSource] = useState<DiscogsSource>('collection');
  const [discogsUsername, setDiscogsUsername] = useState('');
  const [discogsToken, setDiscogsToken] = useState('');
  const [discogsHasToken, setDiscogsHasToken] = useState(false);
  const [savingDiscogsSettings, setSavingDiscogsSettings] = useState(false);
  const [clearingDiscogsToken, setClearingDiscogsToken] = useState(false);
  const [discogsFolders, setDiscogsFolders] = useState<DiscogsFolderDto[]>([]);
  const [discogsFolderId, setDiscogsFolderId] = useState('0');
  const [loadingDiscogsFolders, setLoadingDiscogsFolders] = useState(false);
  const [discogsMaxReleases, setDiscogsMaxReleases] = useState('15');
  const [discogsReleaseUrl, setDiscogsReleaseUrl] = useState('');

  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parseResult, setParseResult] = useState<TransferParseResultDto | null>(null);
  const [selectedParsedIndices, setSelectedParsedIndices] = useState<number[]>([]);

  // Target platform configuration
  const writableAccounts = useMemo(
    () => accounts.filter((a) => !isPublicOnlyAccount(a)),
    [accounts],
  );
  const readOnlyAccountsCount = accounts.length - writableAccounts.length;

  const [targetAccountId, setTargetAccountId] = useState('');
  const [targetPlaylistMode, setTargetPlaylistMode] = useState<TargetPlaylistMode>('existing');
  const [targetPlaylists, setTargetPlaylists] = useState<PlaylistSummary[]>([]);
  const [loadingTargetPlaylists, setLoadingTargetPlaylists] = useState(false);
  const [targetPlaylistId, setTargetPlaylistId] = useState('');
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [versionPolicy, setVersionPolicy] = useState<VersionPolicy>('PREFER_STUDIO');

  // Step 3: Match & Commit
  const [matching, setMatching] = useState(false);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [matchResult, setMatchResult] = useState<TransferMatchResultDto | null>(null);
  const [matchFilter, setMatchFilter] = useState<MatchFilter>('ALL');
  const [checkedMatchRows, setCheckedMatchRows] = useState<Record<number, boolean>>({});
  const [chosenCandidateIdx, setChosenCandidateIdx] = useState<Record<number, number>>({});
  const [committing, setCommitting] = useState(false);
  const [commitResult, setCommitResult] = useState<TransferCommitResultDto | null>(null);

  // Audio preview state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingPreviewUrl, setPlayingPreviewUrl] = useState<string | null>(null);

  // ==================== Export Tab State ====================
  const [exportSourceMode, setExportSourceMode] = useState<ExportSourceMode>('account');
  const [exportAccountId, setExportAccountId] = useState('');
  const [exportPlaylists, setExportPlaylists] = useState<PlaylistSummary[]>([]);
  const [loadingExportPlaylists, setLoadingExportPlaylists] = useState(false);
  const [exportPlaylistId, setExportPlaylistId] = useState('');

  const [exportLinkInput, setExportLinkInput] = useState('');
  const [exportParsingLink, setExportParsingLink] = useState(false);
  const [exportParsedResult, setExportParsedResult] = useState<TransferParseResultDto | null>(null);

  const [exportFormat, setExportFormat] = useState<TransferExportFormat>('m3u8');
  const [exportTextOrder, setExportTextOrder] = useState<TransferTextOrder>('title_artist');
  const [exportingDownload, setExportingDownload] = useState(false);
  const [exportingPreview, setExportingPreview] = useState(false);
  const [exportPreview, setExportPreview] = useState<TransferExportResultDto | null>(null);

  const targetPlaylistsSeqRef = useRef(0);
  const exportPlaylistsSeqRef = useRef(0);

  // Audio preview helpers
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

  // Load saved Discogs settings on mount
  const loadDiscogsSettings = useCallback(async () => {
    try {
      const s = await api.getDiscogsSettings();
      setDiscogsUsername(s.username || '');
      setDiscogsHasToken(Boolean(s.hasToken));
    } catch {
      // ignore initial load error
    }
  }, []);

  useEffect(() => {
    void loadDiscogsSettings();
  }, [loadDiscogsSettings]);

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

  // Sync default writable target account
  useEffect(() => {
    if (writableAccounts.length === 0) {
      setTargetAccountId('');
      return;
    }
    if (!targetAccountId || !writableAccounts.some((a) => a.id === targetAccountId)) {
      setTargetAccountId(writableAccounts[0]!.id);
    }
  }, [writableAccounts, targetAccountId]);

  // Sync default export account
  useEffect(() => {
    if (accounts.length === 0) {
      setExportAccountId('');
      return;
    }
    if (!exportAccountId || !accounts.some((a) => a.id === exportAccountId)) {
      setExportAccountId(accounts[0]!.id);
    }
  }, [accounts, exportAccountId]);

  const selectedExportAccount = useMemo(
    () => accounts.find((a) => a.id === exportAccountId) ?? null,
    [accounts, exportAccountId],
  );
  const isExportAccountPublicOnly = isPublicOnlyAccount(selectedExportAccount);

  // Load target playlists for Import tab
  const loadTargetPlaylists = useCallback(
    async (accId: string, preferredPlaylistId?: string) => {
      const seq = ++targetPlaylistsSeqRef.current;
      if (!accId) {
        setTargetPlaylists([]);
        setTargetPlaylistId('');
        setLoadingTargetPlaylists(false);
        return;
      }
      setLoadingTargetPlaylists(true);
      try {
        const pls = await api.getPlaylists(accId);
        if (seq !== targetPlaylistsSeqRef.current) return;
        setTargetPlaylists(pls);
        if (preferredPlaylistId && pls.some((p) => p.id === preferredPlaylistId)) {
          setTargetPlaylistId(preferredPlaylistId);
        } else {
          setTargetPlaylistId(pls[0]?.id ?? '');
        }
      } catch (err) {
        if (seq !== targetPlaylistsSeqRef.current) return;
        setTargetPlaylists([]);
        setTargetPlaylistId('');
        onNotify(
          err instanceof Error
            ? err.message
            : t('加载目标账号歌单失败', 'Failed to load target account playlists'),
          true,
        );
      } finally {
        if (seq === targetPlaylistsSeqRef.current) {
          setLoadingTargetPlaylists(false);
        }
      }
    },
    [onNotify, t],
  );

  useEffect(() => {
    if (!targetAccountId) {
      targetPlaylistsSeqRef.current += 1;
      setTargetPlaylists([]);
      setTargetPlaylistId('');
      setLoadingTargetPlaylists(false);
      return;
    }
    void loadTargetPlaylists(targetAccountId);
  }, [targetAccountId, loadTargetPlaylists]);

  // Load export playlists for Export tab
  const loadExportPlaylists = useCallback(
    async (accId: string) => {
      const seq = ++exportPlaylistsSeqRef.current;
      if (!accId) {
        setExportPlaylists([]);
        setExportPlaylistId('');
        setLoadingExportPlaylists(false);
        return;
      }
      setLoadingExportPlaylists(true);
      try {
        const pls = await api.getPlaylists(accId);
        if (seq !== exportPlaylistsSeqRef.current) return;
        setExportPlaylists(pls);
        setExportPlaylistId(pls[0]?.id ?? '');
      } catch (err) {
        if (seq !== exportPlaylistsSeqRef.current) return;
        setExportPlaylists([]);
        setExportPlaylistId('');
        onNotify(
          err instanceof Error
            ? err.message
            : t('加载导出账号歌单失败', 'Failed to load export account playlists'),
          true,
        );
      } finally {
        if (seq === exportPlaylistsSeqRef.current) {
          setLoadingExportPlaylists(false);
        }
      }
    },
    [onNotify, t],
  );

  useEffect(() => {
    if (activeTab !== 'export' || exportSourceMode !== 'account' || !exportAccountId) {
      return;
    }
    if (isExportAccountPublicOnly) {
      exportPlaylistsSeqRef.current += 1;
      setExportPlaylists([]);
      setExportPlaylistId('');
      setLoadingExportPlaylists(false);
      return;
    }
    void loadExportPlaylists(exportAccountId);
  }, [
    activeTab,
    exportSourceMode,
    exportAccountId,
    isExportAccountPublicOnly,
    loadExportPlaylists,
  ]);

  // Select options
  const fileFormatOptions = useMemo<SelectOption[]>(
    () => FILE_FORMAT_LABELS.map((item) => ({ value: item.value, label: t(item.zh, item.en) })),
    [t],
  );

  const textOrderOptions = useMemo<SelectOption[]>(
    () => TEXT_ORDER_LABELS.map((item) => ({ value: item.value, label: t(item.zh, item.en) })),
    [t],
  );

  const versionPolicyOptions = useMemo<SelectOption[]>(
    () => VERSION_POLICY_LABELS.map((item) => ({ value: item.value, label: t(item.zh, item.en) })),
    [t],
  );

  const discogsMaxReleasesOptions = useMemo<SelectOption[]>(
    () =>
      DISCOGS_MAX_RELEASES_LABELS.map((item) => ({
        value: item.value,
        label: t(item.zh, item.en),
      })),
    [t],
  );

  const writableAccountOptions = useMemo<SelectOption[]>(
    () =>
      writableAccounts.map((acc) => ({
        value: acc.id,
        label: `${getPlatformLabel(acc.platform, isEn)} · ${acc.displayName}`,
        icon: <PlatformLogo platform={acc.platform} className="size-3.5" />,
        badge: acc.healthStatus !== 'ACTIVE' ? t('异常', 'Error') : undefined,
      })),
    [writableAccounts, isEn, t],
  );

  const allAccountOptions = useMemo<SelectOption[]>(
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

  const targetPlaylistOptions = useMemo<SelectOption[]>(
    () =>
      targetPlaylists.map((pl) => ({
        value: pl.id,
        label: pl.name,
        badge:
          pl.trackCount !== undefined
            ? t(`${pl.trackCount} 首`, `${pl.trackCount} tracks`)
            : undefined,
      })),
    [targetPlaylists, t],
  );

  const exportPlaylistOptions = useMemo<SelectOption[]>(
    () =>
      exportPlaylists.map((pl) => ({
        value: pl.id,
        label: pl.name,
        badge:
          pl.trackCount !== undefined
            ? t(`${pl.trackCount} 首`, `${pl.trackCount} tracks`)
            : undefined,
      })),
    [exportPlaylists, t],
  );

  const discogsFolderOptions = useMemo<SelectOption[]>(() => {
    if (discogsFolders.length === 0) {
      return [{ value: '0', label: t('全部收藏 (All)', 'All Releases') }];
    }
    return discogsFolders.map((f) => ({
      value: String(f.id),
      label: f.id === 0 ? t(`${f.name} (全部收藏)`, `${f.name} (All)`) : f.name,
      badge: t(`${f.count} 张`, `${f.count} items`),
    }));
  }, [discogsFolders, t]);

  // ==================== File Upload Handlers ====================
  const handleFileLoaded = async (file: File) => {
    try {
      const text = await file.text();
      setFileName(file.name);
      setFileSize(file.size);
      setFileContent(text);
      setParseError(null);
      setTextAreaExpanded(false);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : t('读取本地文件失败', 'Failed to read local file'),
        true,
      );
    }
  };

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void handleFileLoaded(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleFileLoaded(file);
    }
  };

  // ==================== Step 1: Parse Handlers ====================
  const applyParseResult = (res: TransferParseResultDto) => {
    stopPreviewAudio();
    setParseResult(res);
    setSelectedParsedIndices(res.tracks.map((track) => track.index));
    setNewPlaylistName(res.playlistName || t('导入歌单', 'Imported Playlist'));
    setMatchResult(null);
    setMatchError(null);
    setCommitResult(null);
    setCheckedMatchRows({});
    setChosenCandidateIdx({});
    setMatchFilter('ALL');
  };

  const handleParseFile = async () => {
    if (!fileContent.trim()) {
      onNotify(
        t(
          '请先选择本地歌单文件或粘贴曲目文本',
          'Please select a local playlist file or paste track text first',
        ),
        true,
      );
      return;
    }
    setParsing(true);
    setParseError(null);
    try {
      const res = await api.parseTransferFile({
        content: fileContent,
        fileName: fileName || undefined,
        format: fileFormat,
        textOrder: importTextOrder,
      });
      applyParseResult(res);
      onNotify(
        t(
          `解析成功：共识别 ${res.tracks.length} 首曲目（${res.detectedFormat.toUpperCase()}）`,
          `Parsed ${res.tracks.length} tracks (${res.detectedFormat.toUpperCase()})`,
        ),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setParseError(msg);
      onNotify(msg, true);
    } finally {
      setParsing(false);
    }
  };

  const handleParseShareLink = async () => {
    if (!shareLinkInput.trim()) {
      onNotify(
        t(
          '请先粘贴音乐 App 分享口令或公开歌单链接',
          'Please paste a music app share message or public playlist URL first',
        ),
        true,
      );
      return;
    }
    setParsing(true);
    setParseError(null);
    try {
      const res = await api.parseTransferLink(shareLinkInput.trim());
      applyParseResult(res);
      onNotify(
        t(
          `公开歌单解析成功：「${res.playlistName}」共 ${res.tracks.length} 首曲目`,
          `Parsed public playlist "${res.playlistName}" (${res.tracks.length} tracks)`,
        ),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setParseError(msg);
      onNotify(msg, true);
    } finally {
      setParsing(false);
    }
  };

  const handleSaveDiscogsSettings = async () => {
    setSavingDiscogsSettings(true);
    try {
      await api.saveDiscogsSettings({
        username: discogsUsername.trim(),
        token: discogsToken.trim() || undefined,
      });
      const fresh = await api.getDiscogsSettings();
      setDiscogsUsername(fresh.username || '');
      setDiscogsHasToken(Boolean(fresh.hasToken));
      setDiscogsToken('');
      onNotify(t('Discogs 账号配置已加密保存', 'Discogs credentials encrypted and saved'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingDiscogsSettings(false);
    }
  };

  const handleClearDiscogsToken = async () => {
    setClearingDiscogsToken(true);
    try {
      await api.saveDiscogsSettings({
        username: discogsUsername.trim(),
        clearToken: true,
      });
      const fresh = await api.getDiscogsSettings();
      setDiscogsUsername(fresh.username || '');
      setDiscogsHasToken(Boolean(fresh.hasToken));
      setDiscogsToken('');
      onNotify(t('已清除本地保存的 Discogs Token', 'Cleared locally saved Discogs Token'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setClearingDiscogsToken(false);
    }
  };

  const handleLoadDiscogsFolders = async () => {
    if (!discogsUsername.trim()) {
      onNotify(
        t(
          '请先填写 Discogs 用户名后再加载目录',
          'Please enter your Discogs username before loading folders',
        ),
        true,
      );
      return;
    }
    setLoadingDiscogsFolders(true);
    setParseError(null);
    try {
      const res = await api.listDiscogsFolders({
        username: discogsUsername.trim(),
        token: discogsToken.trim() || undefined,
      });
      setDiscogsFolders(res.folders);
      if (res.folders.length > 0 && !res.folders.some((f) => String(f.id) === discogsFolderId)) {
        setDiscogsFolderId(String(res.folders[0]!.id));
      }
      onNotify(
        t(
          `已加载 ${res.folders.length} 个 Discogs 收藏目录`,
          `Loaded ${res.folders.length} Discogs folders`,
        ),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setParseError(msg);
      onNotify(msg, true);
    } finally {
      setLoadingDiscogsFolders(false);
    }
  };

  const handleParseDiscogs = async () => {
    if (discogsSource === 'release') {
      if (!discogsReleaseUrl.trim()) {
        onNotify(
          t(
            '请输入 Discogs 唱片或 Master 链接 / ID',
            'Please enter a Discogs Release or Master URL / ID',
          ),
          true,
        );
        return;
      }
    } else if (!discogsUsername.trim()) {
      onNotify(t('请先输入 Discogs 用户名', 'Please enter a Discogs username first'), true);
      return;
    }

    setParsing(true);
    setParseError(null);
    try {
      const parsedMax = Number(discogsMaxReleases) || 15;
      const parsedFolderId = Number(discogsFolderId);
      const res = await api.parseDiscogs({
        source: discogsSource,
        username: discogsSource === 'release' ? undefined : discogsUsername.trim(),
        token: discogsToken.trim() || undefined,
        folderId:
          discogsSource === 'collection' && !Number.isNaN(parsedFolderId)
            ? parsedFolderId
            : undefined,
        releaseUrl: discogsSource === 'release' ? discogsReleaseUrl.trim() : undefined,
        maxReleases: discogsSource === 'release' ? undefined : parsedMax,
      });
      applyParseResult(res);
      onNotify(
        t(
          `Discogs 唱片曲目解析成功：「${res.playlistName}」共 ${res.tracks.length} 首曲目`,
          `Parsed Discogs tracks: "${res.playlistName}" (${res.tracks.length} tracks)`,
        ),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setParseError(msg);
      onNotify(msg, true);
    } finally {
      setParsing(false);
    }
  };

  // ==================== Step 2: Parsed Selection & Match ====================
  const selectedParsedSet = useMemo(() => new Set(selectedParsedIndices), [selectedParsedIndices]);
  const selectedParsedTracks = useMemo<ParsedTransferTrack[]>(() => {
    if (!parseResult) return [];
    return parseResult.tracks.filter((track) => selectedParsedSet.has(track.index));
  }, [parseResult, selectedParsedSet]);

  const allParsedSelected =
    Boolean(parseResult) &&
    parseResult!.tracks.length > 0 &&
    selectedParsedIndices.length === parseResult!.tracks.length;

  const toggleAllParsed = () => {
    if (!parseResult) return;
    if (allParsedSelected) {
      setSelectedParsedIndices([]);
    } else {
      setSelectedParsedIndices(parseResult.tracks.map((track) => track.index));
    }
  };

  const toggleOneParsed = (idx: number) => {
    setSelectedParsedIndices((prev) =>
      prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx],
    );
  };

  const handleJumpToExportParsed = () => {
    if (!parseResult || parseResult.tracks.length === 0) return;
    stopPreviewAudio();
    setExportParsedResult({
      ...parseResult,
      tracks: selectedParsedTracks.length > 0 ? selectedParsedTracks : parseResult.tracks,
    });
    setExportSourceMode('parsed');
    setExportPreview(null);
    setActiveTab('export');
  };

  const handleStartMatch = async () => {
    if (!targetAccountId) {
      onNotify(
        t(
          '请先选择具备写入权限的目标平台账号',
          'Please select a writable target platform account first',
        ),
        true,
      );
      return;
    }
    if (targetPlaylistMode === 'existing' && !targetPlaylistId) {
      onNotify(
        t(
          '请选择要写入的已有目标歌单，或切换为新建目标歌单',
          'Please select an existing target playlist or switch to creating a new playlist',
        ),
        true,
      );
      return;
    }
    if (targetPlaylistMode === 'new' && !newPlaylistName.trim()) {
      onNotify(
        t('请输入新建目标歌单的名称', 'Please enter a name for the new target playlist'),
        true,
      );
      return;
    }
    if (selectedParsedTracks.length === 0) {
      onNotify(
        t('请至少勾选 1 首解析曲目进行匹配', 'Please select at least 1 parsed track to match'),
        true,
      );
      return;
    }
    if (selectedParsedTracks.length > 500) {
      onNotify(
        t(
          '单次智能匹配最多支持 500 首曲目，请分批勾选后再试',
          'Smart matching supports up to 500 tracks per batch. Please select fewer tracks and try again.',
        ),
        true,
      );
      return;
    }

    stopPreviewAudio();
    setMatching(true);
    setMatchError(null);
    setCommitResult(null);
    try {
      const res = await api.matchTransferTracks({
        targetAccountId,
        targetPlaylistId: targetPlaylistMode === 'existing' ? targetPlaylistId : undefined,
        tracks: selectedParsedTracks,
        versionPolicy,
      });
      setMatchResult(res);
      setMatchFilter('ALL');

      const nextChecked: Record<number, boolean> = {};
      const nextChosen: Record<number, number> = {};
      res.items.forEach((item, rowIdx) => {
        const initIdx = getInitialCandidateIndex(item);
        if (initIdx >= 0) {
          nextChosen[rowIdx] = initIdx;
        }
        nextChecked[rowIdx] = item.status === 'MATCHED' && Boolean(getActiveCandidate(item, initIdx));
      });
      setCheckedMatchRows(nextChecked);
      setChosenCandidateIdx(nextChosen);

      const mbZh =
        res.musicBrainzEnrichedCount && res.musicBrainzEnrichedCount > 0
          ? `（MusicBrainz 补全 ISRC ${res.musicBrainzEnrichedCount} 首）`
          : '';
      const mbEn =
        res.musicBrainzEnrichedCount && res.musicBrainzEnrichedCount > 0
          ? ` (MusicBrainz ISRC enriched: ${res.musicBrainzEnrichedCount})`
          : '';
      onNotify(
        t(
          `智能匹配完成：成功 ${res.summary.matched} 首，已存在 ${res.summary.alreadyExists} 首，待确认 ${res.summary.needsReview} 首，未找到 ${res.summary.notFound} 首${mbZh}`,
          `Match complete: ${res.summary.matched} matched, ${res.summary.alreadyExists} existing, ${res.summary.needsReview} to review, ${res.summary.notFound} not found${mbEn}`,
        ),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setMatchError(msg);
      onNotify(msg, true);
    } finally {
      setMatching(false);
    }
  };

  // ==================== Step 3: Commit ====================
  const selectedCommitTrackIds = useMemo(() => {
    if (!matchResult) return [];
    const ids: string[] = [];
    const seen = new Set<string>();
    matchResult.items.forEach((item, rowIdx) => {
      if (!checkedMatchRows[rowIdx]) return;
      const cand = getActiveCandidate(item, chosenCandidateIdx[rowIdx]);
      if (!cand?.track.trackId) return;
      if (!seen.has(cand.track.trackId)) {
        seen.add(cand.track.trackId);
        ids.push(cand.track.trackId);
      }
    });
    return ids;
  }, [matchResult, checkedMatchRows, chosenCandidateIdx]);

  const filteredMatchEntries = useMemo(() => {
    if (!matchResult) return [];
    return matchResult.items
      .map((item, rowIdx) => ({ item, rowIdx }))
      .filter(({ item }) => matchFilter === 'ALL' || item.status === matchFilter);
  }, [matchResult, matchFilter]);

  const handleSelectCandidateForRow = (rowIdx: number, candIndexStr: string) => {
    const idx = Number(candIndexStr);
    if (Number.isNaN(idx)) return;
    setChosenCandidateIdx((prev) => ({ ...prev, [rowIdx]: idx }));
    const item = matchResult?.items[rowIdx];
    const picked = item?.candidates[idx];
    if (picked && !picked.alreadyInTargetPlaylist) {
      setCheckedMatchRows((prev) => ({ ...prev, [rowIdx]: true }));
    }
  };

  const handleSelectAllMatchable = () => {
    if (!matchResult) return;
    const next: Record<number, boolean> = {};
    matchResult.items.forEach((item, rowIdx) => {
      const cand = getActiveCandidate(item, chosenCandidateIdx[rowIdx]);
      const alreadyExists =
        item.status === 'ALREADY_EXISTS' || Boolean(cand?.alreadyInTargetPlaylist);
      next[rowIdx] = Boolean(cand) && !alreadyExists;
    });
    setCheckedMatchRows(next);
  };

  const handleClearMatchSelections = () => {
    setCheckedMatchRows({});
  };

  const handleCommitTracks = async () => {
    if (!matchResult) return;
    if (selectedCommitTrackIds.length === 0) {
      onNotify(t('请先勾选至少 1 首匹配曲目', 'Please select at least 1 matched track'), true);
      return;
    }
    if (targetPlaylistMode === 'existing' && !targetPlaylistId) {
      onNotify(t('请先选择目标歌单', 'Please select a target playlist first'), true);
      return;
    }
    if (targetPlaylistMode === 'new' && !newPlaylistName.trim()) {
      onNotify(t('请输入新建歌单名称', 'Please enter a new playlist name'), true);
      return;
    }

    stopPreviewAudio();
    setCommitting(true);
    try {
      const res = await api.commitTransferTracks({
        targetAccountId: matchResult.targetAccountId,
        targetPlaylistId: targetPlaylistMode === 'existing' ? targetPlaylistId : undefined,
        createPlaylistName: targetPlaylistMode === 'new' ? newPlaylistName.trim() : undefined,
        trackIds: selectedCommitTrackIds,
      });

      // Refresh-before-toast: reload target playlists so counts & new playlists are up to date
      await loadTargetPlaylists(
        matchResult.targetAccountId,
        res.createdPlaylist ? res.targetPlaylistId : targetPlaylistId || res.targetPlaylistId,
      );
      if (res.createdPlaylist) {
        setTargetPlaylistMode('existing');
      }
      setCommitResult(res);
      onNotify(res.message);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setCommitting(false);
    }
  };

  // ==================== Export Tab Handlers ====================
  const handleParseExportLink = async () => {
    if (!exportLinkInput.trim()) {
      onNotify(
        t(
          '请先粘贴公开歌单分享链接或口令',
          'Please paste a public playlist share URL or text first',
        ),
        true,
      );
      return;
    }
    setExportParsingLink(true);
    setExportPreview(null);
    try {
      const res = await api.parseTransferLink(exportLinkInput.trim());
      setExportParsedResult(res);
      onNotify(
        t(
          `链接解析成功：「${res.playlistName}」共 ${res.tracks.length} 首曲目`,
          `Parsed link: "${res.playlistName}" (${res.tracks.length} tracks)`,
        ),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setExportParsingLink(false);
    }
  };

  const buildExportRequest = () => {
    if (exportSourceMode === 'account') {
      const trimmedPlaylistId = exportPlaylistId.trim();
      if (!exportAccountId || !trimmedPlaylistId) {
        onNotify(
          isExportAccountPublicOnly
            ? t(
                '请先输入要导出的公开歌单 ID 或链接',
                'Please enter a public playlist ID or URL to export',
              )
            : t('请先选择导出账号与歌单', 'Please select an account and playlist to export'),
          true,
        );
        return null;
      }
      const pl = exportPlaylists.find((p) => p.id === trimmedPlaylistId);
      return {
        format: exportFormat,
        textOrder: exportFormat === 'txt' ? exportTextOrder : undefined,
        accountId: exportAccountId,
        playlistId: trimmedPlaylistId,
        playlistName: pl?.name,
      };
    }

    const parsed = exportParsedResult;
    if (!parsed || parsed.tracks.length === 0) {
      onNotify(
        exportSourceMode === 'link'
          ? t('请先解析公开分享链接后再导出', 'Please parse the public share link before exporting')
          : t('当前暂无可导出的已解析曲目清单', 'No parsed track list available to export'),
        true,
      );
      return null;
    }
    return {
      format: exportFormat,
      textOrder: exportFormat === 'txt' ? exportTextOrder : undefined,
      playlistName: parsed.playlistName,
      tracks: parsed.tracks,
    };
  };

  const handleExportAction = async (mode: 'download' | 'preview') => {
    const req = buildExportRequest();
    if (!req) return;
    if (mode === 'download') {
      setExportingDownload(true);
    } else {
      setExportingPreview(true);
    }
    try {
      const res = await api.exportTransferPlaylist(req);
      setExportPreview(res);
      if (mode === 'download') {
        triggerFileDownload(res);
        onNotify(
          t(
            `已生成并下载「${res.fileName}」（共 ${res.trackCount} 首曲目）`,
            `Generated and downloaded "${res.fileName}" (${res.trackCount} tracks)`,
          ),
        );
      } else {
        onNotify(
          t(
            `已生成导出预览（共 ${res.trackCount} 首曲目）`,
            `Generated export preview (${res.trackCount} tracks)`,
          ),
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      if (mode === 'download') {
        setExportingDownload(false);
      } else {
        setExportingPreview(false);
      }
    }
  };

  const handleCopyPreview = async () => {
    if (!exportPreview?.content) return;
    try {
      await navigator.clipboard.writeText(exportPreview.content);
      onNotify(
        t(
          `已复制全部导出内容（${exportPreview.trackCount} 首）到剪贴板`,
          `Copied all exported content (${exportPreview.trackCount} tracks) to clipboard`,
        ),
      );
    } catch {
      onNotify(
        t('浏览器剪贴板写入失败，请手动选中复制', 'Failed to write to clipboard. Please copy manually.'),
        true,
      );
    }
  };

  const previewLines = useMemo(() => {
    if (!exportPreview) return { text: '', totalLines: 0, truncated: false };
    const cleanContent = exportPreview.content.replace(/^\uFEFF/, '');
    const lines = cleanContent.split(/\r?\n/);
    const maxLines = 30;
    const truncated = lines.length > maxLines;
    return {
      text: lines.slice(0, maxLines).join('\n'),
      totalLines: lines.length,
      truncated,
    };
  }, [exportPreview]);

  const pastedLineCount = useMemo(() => {
    if (!fileContent.trim()) return 0;
    return fileContent
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean).length;
  }, [fileContent]);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('歌单导入与导出', 'Playlist Import & Export')}
        description={t(
          '支持导入 M3U8 / CSV / 纯文本歌单、各大音乐 App 公开分享链接与 Discogs 黑胶 / CD 实体唱片库并智能匹配写入任意平台，或将歌单导出为通用格式。',
          'Import M3U8 / CSV / plain text playlists, public music app share links, or Discogs vinyl/CD libraries with smart cross-platform matching, or export playlists to universal formats.',
        )}
      />

      {/* Top 2-Tab Switcher (matching SettingsPage & DeadTracksPage tab style) */}
      <div>
        <div
          role="tablist"
          aria-label={t('歌单导入导出视图切换', 'Playlist import and export views')}
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 w-full sm:w-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'import'}
            onClick={() => setActiveTab('import')}
            className={cn(
              'flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg text-[13px] font-medium transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40',
              activeTab === 'import'
                ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs ring-1 ring-slate-200/80 dark:ring-zinc-700'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200 hover:bg-white/60 dark:hover:bg-zinc-800/50',
            )}
          >
            <Upload
              className={cn(
                'size-4 shrink-0',
                activeTab === 'import'
                  ? 'text-blue-600 dark:text-blue-400'
                  : 'text-slate-400 dark:text-zinc-500',
              )}
            />
            <span>{t('歌单导入', 'Import Playlist')}</span>
            {parseResult && (
              <span className="text-[10.5px] font-mono px-1.5 py-0.5 rounded-full leading-none bg-blue-50 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300">
                {parseResult.tracks.length}
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'export'}
            onClick={() => {
              stopPreviewAudio();
              setActiveTab('export');
            }}
            className={cn(
              'flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg text-[13px] font-medium transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40',
              activeTab === 'export'
                ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs ring-1 ring-slate-200/80 dark:ring-zinc-700'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200 hover:bg-white/60 dark:hover:bg-zinc-800/50',
            )}
          >
            <Download
              className={cn(
                'size-4 shrink-0',
                activeTab === 'export'
                  ? 'text-blue-600 dark:text-blue-400'
                  : 'text-slate-400 dark:text-zinc-500',
              )}
            />
            <span>{t('歌单导出', 'Export Playlist')}</span>
          </button>
        </div>
      </div>

      {/* ====================================================================
          TAB 1: PLAYLIST IMPORT
         ==================================================================== */}
      {activeTab === 'import' && (
        <div className="space-y-6">
          {/* Step 1: Select Import Source */}
          <Card>
            <CardHeader
              title={t('步骤 1 · 选择导入来源', 'Step 1 · Choose Import Source')}
              description={t(
                '上传本地播放列表文件、粘贴各大音乐 App 的公开歌单分享链接，或导入 Discogs 实体唱片库。',
                'Upload a local playlist file, paste a public share link from major music apps, or import from Discogs.',
              )}
              icon={<FileUp className="size-4" />}
            />
            <CardBody className="space-y-5">
              {/* Sub-mode cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {(
                  [
                    {
                      value: 'file' as ImportSourceMode,
                      title: t('上传歌单文件', 'Upload Playlist File'),
                      desc: t(
                        '支持 M3U8 / CSV / TXT 与纯文本曲目清单，自动识别列头与分隔符。',
                        'Supports M3U8 / CSV / TXT and plain text tracklists with automatic header and delimiter detection.',
                      ),
                      icon: <FileText className="size-3.5" />,
                    },
                    {
                      value: 'link' as ImportSourceMode,
                      title: t('粘贴公开分享链接', 'Paste Public Share Link'),
                      desc: t(
                        '支持各大音乐 App 分享链接，可直接粘贴带中文文案的分享口令。',
                        'Supports public share links from major music apps, including full copied share messages.',
                      ),
                      icon: <Link2 className="size-3.5" />,
                    },
                    {
                      value: 'discogs' as ImportSourceMode,
                      title: t('Discogs 实体唱片库', 'Discogs Vinyl / CD Library'),
                      desc: t(
                        '导入黑胶 / CD 收藏、心愿单或单张唱片曲目',
                        'Import vinyl/CD collections, wantlists, or individual releases',
                      ),
                      icon: (
                        <img
                          src={discogsPng}
                          alt="Discogs"
                          draggable={false}
                          className="size-4 rounded-[20%] object-cover select-none"
                        />
                      ),
                    },
                  ] as const
                ).map((opt) => {
                  const active = importMode === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setImportMode(opt.value);
                        setParseError(null);
                      }}
                      className={cn(
                        'p-3.5 rounded-xl border text-left flex flex-col gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40',
                        active
                          ? 'border-blue-500 dark:border-blue-400 bg-blue-50/50 dark:bg-blue-950/30 ring-1 ring-blue-500/25'
                          : 'border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-slate-300 dark:hover:border-zinc-700',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2 w-full">
                        <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-zinc-100">
                          <span
                            className={cn(
                              'size-7 rounded-lg inline-grid place-items-center shrink-0',
                              active
                                ? 'bg-blue-100 dark:bg-blue-950/70 text-blue-600 dark:text-blue-400'
                                : 'bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400',
                            )}
                          >
                            {opt.icon}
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

              {/* File / Text Mode */}
              {importMode === 'file' && (
                <div className="space-y-4">
                  {/* Drag-and-drop zone */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDraggingFile(true);
                    }}
                    onDragLeave={() => setDraggingFile(false)}
                    onDrop={handleDrop}
                    onClick={() => fileInputRef.current?.click()}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        fileInputRef.current?.click();
                      }
                    }}
                    className={cn(
                      'rounded-xl border-2 border-dashed p-5 text-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40',
                      draggingFile
                        ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30'
                        : 'border-slate-200 dark:border-zinc-700 bg-slate-50/60 dark:bg-zinc-950/40 hover:border-slate-300 dark:hover:border-zinc-600',
                    )}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".m3u8,.m3u,.csv,.tsv,.txt"
                      onChange={handleFileInputChange}
                      className="hidden"
                    />

                    {fileName ? (
                      <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                        <div className="size-9 rounded-lg bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 grid place-items-center shrink-0">
                          <FileText className="size-4" />
                        </div>
                        <div className="text-left min-w-0">
                          <div className="text-xs font-medium text-slate-900 dark:text-zinc-100 truncate">
                            {fileName}
                          </div>
                          <div className="text-[11.5px] text-slate-500 dark:text-zinc-400 font-mono">
                            {fileSize !== null ? `${formatBytes(fileSize)} · ` : ''}
                            {t(
                              `共 ${pastedLineCount} 行有效内容`,
                              `${pastedLineCount} non-empty lines`,
                            )}
                          </div>
                        </div>
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={(e) => {
                            e.stopPropagation();
                            setFileName('');
                            setFileSize(null);
                            setFileContent('');
                            setTextAreaExpanded(true);
                          }}
                        >
                          <X className="size-3.5" />
                          {t('清除文件', 'Remove File')}
                        </Button>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center gap-2">
                        <div className="size-10 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400 grid place-items-center">
                          <Upload className="size-4" />
                        </div>
                        <div className="space-y-0.5">
                          <p className="text-xs font-medium text-slate-800 dark:text-zinc-200">
                            {t(
                              '拖拽文件到此处，或点击选择本地歌单文件',
                              'Drag and drop a file here, or click to select a local playlist file',
                            )}
                          </p>
                          <p className="text-[11.5px] text-slate-500 dark:text-zinc-400">
                            {t(
                              '支持 .m3u8、.m3u、.csv、.tsv、.txt 格式',
                              'Supports .m3u8, .m3u, .csv, .tsv, .txt formats',
                            )}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Expandable Textarea for direct paste / inspection */}
                  <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/40 dark:bg-zinc-950/30 overflow-hidden">
                    <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 border-b border-slate-200/70 dark:border-zinc-800">
                      <button
                        type="button"
                        onClick={() => setTextAreaExpanded((v) => !v)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-zinc-300 cursor-pointer"
                      >
                        {textAreaExpanded ? (
                          <ChevronUp className="size-3.5 text-slate-400" />
                        ) : (
                          <ChevronDown className="size-3.5 text-slate-400" />
                        )}
                        <span>
                          {t(
                            '直接粘贴多行歌单文本 / 查看已载入内容',
                            'Paste tracklist text directly / Inspect loaded content',
                          )}
                        </span>
                        {pastedLineCount > 0 && (
                          <Pill tone="neutral" mono>
                            {t(`${pastedLineCount} 行`, `${pastedLineCount} lines`)}
                          </Pill>
                        )}
                      </button>

                      {fileContent && (
                        <button
                          type="button"
                          onClick={() => {
                            setFileContent('');
                            setFileName('');
                            setFileSize(null);
                          }}
                          className="text-xs text-slate-400 dark:text-zinc-500 hover:text-slate-700 dark:hover:text-zinc-300 cursor-pointer"
                        >
                          {t('清空内容', 'Clear')}
                        </button>
                      )}
                    </div>

                    {textAreaExpanded && (
                      <div className="p-3">
                        <Textarea
                          mono
                          rows={6}
                          value={fileContent}
                          onChange={(e) => setFileContent(e.target.value)}
                          placeholder={t(
                            '可直接粘贴 M3U8、CSV 或纯文本曲目清单，例如：\n1. 晴天 - 周杰伦\n2. 稻香 - 周杰伦\n3. 富士山下 - 陈奕迅',
                            'Paste M3U8, CSV, or a plain text tracklist here, e.g.:\n1. Bohemian Rhapsody - Queen\n2. Hotel California - Eagles\n3. Yellow - Coldplay',
                          )}
                        />
                      </div>
                    )}
                  </div>

                  {/* Format & Text Order Controls */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <FormField
                      label={t('解析格式', 'Parse Format')}
                      htmlFor="transfer-file-format"
                      help={t(
                        '默认自动识别 M3U8 / CSV / 纯文本，也可手动强制指定。',
                        'Auto-detects M3U8 / CSV / plain text by default, or specify manually.',
                      )}
                    >
                      <Select
                        id="transfer-file-format"
                        value={fileFormat}
                        options={fileFormatOptions}
                        onValueChange={(val) => setFileFormat(val as TransferFileFormat)}
                      />
                    </FormField>

                    <FormField
                      label={t('纯文本字段顺序', 'Plain Text Field Order')}
                      htmlFor="transfer-text-order"
                      help={t(
                        '当使用纯文本（如「晴天 - 周杰伦」）解析时生效。',
                        'Applied when parsing plain text lines such as "Title - Artist".',
                      )}
                    >
                      <Select
                        id="transfer-text-order"
                        value={importTextOrder}
                        options={textOrderOptions}
                        onValueChange={(val) => setImportTextOrder(val as TransferTextOrder)}
                      />
                    </FormField>
                  </div>

                  <div className="flex items-center justify-end pt-1">
                    <Button
                      variant="primary"
                      size="md"
                      loading={parsing}
                      disabled={!fileContent.trim()}
                      onClick={() => void handleParseFile()}
                    >
                      {!parsing && <Sparkles className="size-4" />}
                      {parsing ? t('正在解析...', 'Parsing...') : t('解析歌单清单', 'Parse Tracklist')}
                    </Button>
                  </div>
                </div>
              )}

              {/* Share Link Mode */}
              {importMode === 'link' && (
                <div className="space-y-4">
                  {/* Supported Platform Badges */}
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs text-slate-500 dark:text-zinc-400">
                      {t('支持平台：', 'Supported:')}
                    </span>
                    {CORE_PLATFORMS.map((p) => (
                      <span
                        key={p}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-zinc-800 text-slate-700 dark:text-zinc-300"
                      >
                        <PlatformLogo platform={p} className="size-3.5" />
                        <span>{getPlatformLabel(p, isEn)}</span>
                      </span>
                    ))}
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-zinc-800 text-slate-700 dark:text-zinc-300">
                      <PlatformLogo platform="qishui" className="size-3.5" />
                      <span>{t('汽水音乐', 'Qishui Music')}</span>
                    </span>
                  </div>

                  <FormField
                    label={t('分享链接或手机 App 分享口令', 'Share URL or Mobile App Share Text')}
                    htmlFor="transfer-share-link"
                    help={t(
                      'QQ 音乐、网易云音乐、YouTube Music、Spotify、Apple Music、Tidal、Deezer、Qobuz 与汽水音乐公开歌单支持链接解析；可直接粘贴整段带中文文案的分享文本。',
                      'Supports public playlists from QQ Music, NetEase Music, YouTube Music, Spotify, Apple Music, Tidal, Deezer, Qobuz, and Qishui Music. You can paste full copied share messages directly.',
                    )}
                  >
                    <Textarea
                      id="transfer-share-link"
                      rows={3}
                      value={shareLinkInput}
                      onChange={(e) => setShareLinkInput(e.target.value)}
                      placeholder={t(
                        '粘贴完整分享口令或公开歌单链接，例如：分享歌单《华语经典》 https://y.qq.com/n/ryqq/playlist/...',
                        'Paste a share message or public playlist URL, e.g. https://open.spotify.com/playlist/...',
                      )}
                    />
                  </FormField>

                  <div className="flex items-center justify-end gap-2">
                    {shareLinkInput && (
                      <Button
                        variant="ghost"
                        size="md"
                        disabled={parsing}
                        onClick={() => setShareLinkInput('')}
                      >
                        {t('清空', 'Clear')}
                      </Button>
                    )}
                    <Button
                      variant="primary"
                      size="md"
                      loading={parsing}
                      disabled={!shareLinkInput.trim()}
                      onClick={() => void handleParseShareLink()}
                    >
                      {!parsing && <Link2 className="size-4" />}
                      {parsing
                        ? t('正在解析公开歌单...', 'Parsing Public Playlist...')
                        : t('解析公开歌单', 'Parse Public Playlist')}
                    </Button>
                  </div>
                </div>
              )}

              {/* Discogs Physical Vinyl / CD Collection Mode */}
              {importMode === 'discogs' && (
                <div className="space-y-4">
                  {/* Sub-mode pills & saved token indicator */}
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div
                      role="tablist"
                      aria-label={t('Discogs 导入类型', 'Discogs import source')}
                      className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-zinc-950 border border-slate-200/80 dark:border-zinc-800"
                    >
                      {(
                        [
                          {
                            value: 'collection' as DiscogsSource,
                            label: t('个人收藏 (Collection)', 'Collection'),
                          },
                          {
                            value: 'wantlist' as DiscogsSource,
                            label: t('心愿单 (Wantlist)', 'Wantlist'),
                          },
                          {
                            value: 'release' as DiscogsSource,
                            label: t('单张唱片 / 专辑链接', 'Single Release / Master'),
                          },
                        ] as const
                      ).map((tab) => {
                        const active = discogsSource === tab.value;
                        return (
                          <button
                            key={tab.value}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            onClick={() => {
                              setDiscogsSource(tab.value);
                              setParseError(null);
                            }}
                            className={cn(
                              'px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40',
                              active
                                ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs ring-1 ring-slate-200/80 dark:ring-zinc-700'
                                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200',
                            )}
                          >
                            {tab.label}
                          </button>
                        );
                      })}
                    </div>

                    {discogsHasToken && (
                      <Pill tone="success">
                        <KeyRound className="size-3" />
                        {t('已保存加密 Token', 'Encrypted Token Saved')}
                      </Pill>
                    )}
                  </div>

                  {discogsSource === 'release' ? (
                    <div className="space-y-3">
                      <FormField
                        label={t('Discogs 唱片或 Master 链接 / ID', 'Discogs Release or Master URL / ID')}
                        htmlFor="transfer-discogs-release"
                        help={t(
                          '支持 Discogs Release 链接、Master 专辑链接或纯数字 Release ID，自动展开唱片所有 A/B 面与分轨曲目。',
                          'Supports Discogs Release URLs, Master album URLs, or numeric Release IDs. Automatically expands all vinyl sides and tracklists.',
                        )}
                      >
                        <Input
                          id="transfer-discogs-release"
                          mono
                          value={discogsReleaseUrl}
                          onChange={(e) => setDiscogsReleaseUrl(e.target.value)}
                          placeholder="https://www.discogs.com/release/..."
                        />
                      </FormField>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <FormField
                          label={t('Discogs 用户名', 'Discogs Username')}
                          htmlFor="transfer-discogs-username"
                          help={t(
                            '填写你的 Discogs 账号用户名（区分大小写不敏感）。',
                            'Enter your Discogs username (case-insensitive).',
                          )}
                        >
                          <Input
                            id="transfer-discogs-username"
                            mono
                            value={discogsUsername}
                            onChange={(e) => setDiscogsUsername(e.target.value)}
                            placeholder="your_discogs_username"
                          />
                        </FormField>

                        <FormField
                          label={t('Personal Access Token（可选）', 'Personal Access Token (Optional)')}
                          htmlFor="transfer-discogs-token"
                          action={
                            <div className="flex items-center gap-1.5">
                              <Button
                                variant="ghost"
                                size="xs"
                                loading={savingDiscogsSettings}
                                disabled={clearingDiscogsToken}
                                onClick={() => void handleSaveDiscogsSettings()}
                                className="text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300"
                              >
                                {!savingDiscogsSettings && <Save className="size-3" />}
                                {t('保存账号配置', 'Save Credentials')}
                              </Button>
                              {discogsHasToken && (
                                <Button
                                  variant="ghost"
                                  size="xs"
                                  loading={clearingDiscogsToken}
                                  disabled={savingDiscogsSettings}
                                  onClick={() => void handleClearDiscogsToken()}
                                  className="text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300"
                                >
                                  {!clearingDiscogsToken && <Trash2 className="size-3" />}
                                  {t('清除已存 Token', 'Clear Token')}
                                </Button>
                              )}
                            </div>
                          }
                          help={t(
                            '公开收藏无需 Token；读取私有收藏或提升 API 速率限制建议在 Discogs Developer 设置中生成并保存 Token。',
                            'Optional for public collections. Generate and save a token in Discogs Developer settings to read private collections or raise API rate limits.',
                          )}
                        >
                          <Input
                            id="transfer-discogs-token"
                            type="password"
                            mono
                            value={discogsToken}
                            onChange={(e) => setDiscogsToken(e.target.value)}
                            placeholder={
                              discogsHasToken
                                ? t(
                                    '已保存加密 Token，留空将沿用已存凭证',
                                    'Encrypted token saved; leave blank to keep existing',
                                  )
                                : t(
                                    '公开收藏无需填写，私有收藏与高速解析建议填写 Token',
                                    'Optional for public collections; recommended for private/faster parsing',
                                  )
                            }
                          />
                        </FormField>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {discogsSource === 'collection' && (
                          <FormField
                            label={t('收藏目录 (Folder)', 'Collection Folder')}
                            htmlFor="transfer-discogs-folder"
                            action={
                              <Button
                                variant="ghost"
                                size="xs"
                                loading={loadingDiscogsFolders}
                                disabled={!discogsUsername.trim()}
                                onClick={() => void handleLoadDiscogsFolders()}
                                className="text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300"
                              >
                                {!loadingDiscogsFolders && <FolderOpen className="size-3" />}
                                {t('加载目录', 'Load Folders')}
                              </Button>
                            }
                            help={
                              discogsFolders.length > 0
                                ? t(
                                    `已加载 ${discogsFolders.length} 个收藏目录，可按分类筛选导出。`,
                                    `Loaded ${discogsFolders.length} folders. Filter by folder to import.`,
                                  )
                                : t(
                                    '默认读取全部收藏，点击「加载目录」可选择自定义分类文件夹。',
                                    'Reads all releases by default. Click "Load Folders" to pick a custom folder.',
                                  )
                            }
                          >
                            <Select
                              id="transfer-discogs-folder"
                              value={discogsFolderId}
                              options={discogsFolderOptions}
                              onValueChange={(val) => setDiscogsFolderId(val)}
                              disabled={loadingDiscogsFolders || parsing}
                            />
                          </FormField>
                        )}

                        <FormField
                          label={t('单次解析唱片上限', 'Max Releases per Parse')}
                          htmlFor="transfer-discogs-max-releases"
                          help={t(
                            '每张黑胶 / CD 唱片会自动展开全部曲目，单次建议 15 张以内以便高效匹配。',
                            'Each vinyl/CD release expands into all its tracks. Up to 15 releases per batch is recommended.',
                          )}
                        >
                          <Select
                            id="transfer-discogs-max-releases"
                            value={discogsMaxReleases}
                            options={discogsMaxReleasesOptions}
                            onValueChange={(val) => setDiscogsMaxReleases(val)}
                            disabled={parsing}
                          />
                        </FormField>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-1">
                    {discogsSource === 'release' && discogsReleaseUrl && (
                      <Button
                        variant="ghost"
                        size="md"
                        disabled={parsing}
                        onClick={() => setDiscogsReleaseUrl('')}
                      >
                        {t('清空', 'Clear')}
                      </Button>
                    )}
                    <Button
                      variant="primary"
                      size="md"
                      loading={parsing}
                      disabled={
                        discogsSource === 'release'
                          ? !discogsReleaseUrl.trim()
                          : !discogsUsername.trim()
                      }
                      onClick={() => void handleParseDiscogs()}
                    >
                      {!parsing && (
                        <img
                          src={discogsPng}
                          alt=""
                          aria-hidden="true"
                          draggable={false}
                          className="size-4 rounded-[20%] object-cover select-none"
                        />
                      )}
                      {parsing
                        ? t('正在解析 Discogs 唱片曲目...', 'Parsing Discogs Tracks...')
                        : t('解析 Discogs 唱片曲目', 'Parse Discogs Tracks')}
                    </Button>
                  </div>
                </div>
              )}

              {parseError && (
                <AlertBanner
                  tone="error"
                  title={t('解析失败', 'Parse Failed')}
                  description={parseError}
                />
              )}
            </CardBody>
          </Card>

          {/* Step 2: Preview Parsed Tracks & Configure Target */}
          {parseResult && (
            <div className="space-y-6">
              <Card>
                <CardHeader
                  title={
                    <span className="inline-flex items-center gap-2 flex-wrap">
                      <span>{t('步骤 2 · 解析清单预览', 'Step 2 · Parsed Tracklist Preview')}</span>
                      <span className="font-normal text-slate-500 dark:text-zinc-400">
                        {t(`「${parseResult.playlistName}」`, `"${parseResult.playlistName}"`)}
                      </span>
                    </span>
                  }
                  description={t(
                    '勾选需要匹配并导入目标平台的曲目，也可直接将当前解析清单导出为通用文件格式。',
                    'Select tracks to match and import to your target platform, or export the parsed tracklist directly.',
                  )}
                  action={
                    <div className="flex items-center gap-2 flex-wrap">
                      <Pill tone="info" mono>
                        {parseResult.detectedFormat.toUpperCase()}
                      </Pill>
                      {isCorePlatform(parseResult.detectedPlatform) ? (
                        <PlatformBadge platform={parseResult.detectedPlatform} />
                      ) : parseResult.detectedPlatform === 'qishui' ? (
                        <span className="inline-flex items-center gap-1.5 pl-1 pr-2 py-0.5 text-[11.5px] font-medium rounded-full whitespace-nowrap shrink-0 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                          <PlatformLogo platform="qishui" className="size-3.5" />
                          {t('汽水音乐', 'Qishui Music')}
                        </span>
                      ) : parseResult.detectedPlatform === 'discogs' ? (
                        <span className="inline-flex items-center gap-1.5 pl-1 pr-2 py-0.5 text-[11.5px] font-medium rounded-full whitespace-nowrap shrink-0 bg-slate-100 text-slate-800 dark:bg-zinc-800 dark:text-zinc-200">
                          <img
                            src={discogsPng}
                            alt="Discogs"
                            draggable={false}
                            className="size-3.5 rounded-[20%] object-cover select-none"
                          />
                          Discogs
                        </span>
                      ) : null}
                      <Pill tone="neutral" mono>
                        {t(`共 ${parseResult.tracks.length} 首`, `${parseResult.tracks.length} tracks`)}
                      </Pill>
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={handleJumpToExportParsed}
                      >
                        <Download className="size-3.5" />
                        {t('导出当前解析清单', 'Export Parsed List')}
                      </Button>
                    </div>
                  }
                />

                <CardBody className="space-y-4">
                  {parseResult.warnings.length > 0 && (
                    <AlertBanner
                      tone="warning"
                      title={t(
                        `解析过程中产生 ${parseResult.warnings.length} 条提示`,
                        `${parseResult.warnings.length} warnings during parsing`,
                      )}
                    >
                      <ul className="mt-1 list-disc list-inside text-xs text-slate-600 dark:text-zinc-400 space-y-0.5">
                        {parseResult.warnings.slice(0, 6).map((w, i) => (
                          <li key={i}>{w}</li>
                        ))}
                        {parseResult.warnings.length > 6 && (
                          <li>
                            {t(
                              `其余 ${parseResult.warnings.length - 6} 条提示已省略`,
                              `${parseResult.warnings.length - 6} more warnings omitted`,
                            )}
                          </li>
                        )}
                      </ul>
                    </AlertBanner>
                  )}

                  {parseResult.tracks.length === 0 ? (
                    <EmptyState
                      compact
                      icon={<Music2 className="size-5" />}
                      title={t('未从输入内容中识别到有效曲目', 'No valid tracks found in input')}
                      description={t(
                        '请检查文件格式或切换纯文本字段顺序后重新解析。',
                        'Check the file format or switch the plain text field order and try parsing again.',
                      )}
                    />
                  ) : (
                    <>
                      {/* Selection toolbar */}
                      <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
                        <div className="flex items-center gap-3">
                          <label className="inline-flex items-center gap-2 font-medium text-slate-700 dark:text-zinc-300 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={allParsedSelected}
                              onChange={toggleAllParsed}
                              className="rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500 cursor-pointer"
                            />
                            <span>
                              {t(
                                `全选（${parseResult.tracks.length}）`,
                                `Select all (${parseResult.tracks.length})`,
                              )}
                            </span>
                          </label>
                          {selectedParsedIndices.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setSelectedParsedIndices([])}
                              className="text-slate-400 dark:text-zinc-500 hover:text-slate-700 dark:hover:text-zinc-300 cursor-pointer"
                            >
                              {t('清空选择', 'Clear selection')}
                            </button>
                          )}
                        </div>
                        <Pill tone={selectedParsedIndices.length > 500 ? 'warning' : 'info'} mono>
                          {t(
                            `已选 ${selectedParsedIndices.length} / ${parseResult.tracks.length} 首`,
                            `${selectedParsedIndices.length} / ${parseResult.tracks.length} selected`,
                          )}
                        </Pill>
                      </div>

                      {selectedParsedIndices.length > 500 && (
                        <AlertBanner
                          tone="warning"
                          description={t(
                            '单次智能匹配最多支持 500 首曲目，请将勾选数量控制在 500 首以内分批写入。',
                            'Smart matching supports up to 500 tracks per batch. Keep your selection at or under 500 tracks.',
                          )}
                        />
                      )}

                      {/* Scrollable Preview Table */}
                      <div className="rounded-xl border border-slate-200 dark:border-zinc-800 overflow-hidden">
                        <div className="max-h-80 overflow-y-auto overflow-x-auto">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-zinc-950 border-b border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400">
                              <tr>
                                <th className="py-2.5 pl-3.5 pr-2 w-9">
                                  <span className="sr-only">{t('选择', 'Select')}</span>
                                </th>
                                <th className="py-2.5 px-2 w-10 font-mono font-medium">#</th>
                                <th className="py-2.5 px-2.5 font-medium">{t('曲名', 'Title')}</th>
                                <th className="py-2.5 px-2.5 font-medium">{t('歌手', 'Artist')}</th>
                                <th className="py-2.5 px-2.5 font-medium hidden md:table-cell">
                                  {t('专辑', 'Album')}
                                </th>
                                <th className="py-2.5 px-2.5 font-medium w-16 text-right">
                                  {t('时长', 'Duration')}
                                </th>
                                <th className="py-2.5 pl-2.5 pr-3.5 font-medium hidden lg:table-cell w-32">
                                  ISRC
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200/80 dark:divide-zinc-800/80 bg-white dark:bg-zinc-900">
                              {parseResult.tracks.map((track) => {
                                const checked = selectedParsedSet.has(track.index);
                                return (
                                  <tr
                                    key={`${track.index}-${track.title}`}
                                    onClick={() => toggleOneParsed(track.index)}
                                    className={cn(
                                      'cursor-pointer transition-colors',
                                      checked
                                        ? 'bg-blue-50/30 dark:bg-blue-950/15 hover:bg-blue-50/60 dark:hover:bg-blue-950/25'
                                        : 'hover:bg-slate-50 dark:hover:bg-zinc-800/40 opacity-65',
                                    )}
                                  >
                                    <td
                                      className="py-2 pl-3.5 pr-2"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => toggleOneParsed(track.index)}
                                        aria-label={t(`选择 ${track.title}`, `Select ${track.title}`)}
                                        className="rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                      />
                                    </td>
                                    <td className="py-2 px-2 font-mono text-slate-400 dark:text-zinc-500">
                                      {track.index + 1}
                                    </td>
                                    <td className="py-2 px-2.5 font-medium text-slate-900 dark:text-zinc-100 max-w-[240px] truncate">
                                      {track.title}
                                    </td>
                                    <td className="py-2 px-2.5 text-slate-600 dark:text-zinc-300 max-w-[200px] truncate">
                                      {track.artists.join(' / ') || t('未知歌手', 'Unknown Artist')}
                                    </td>
                                    <td className="py-2 px-2.5 text-slate-500 dark:text-zinc-400 max-w-[180px] truncate hidden md:table-cell">
                                      {track.album || '-'}
                                    </td>
                                    <td className="py-2 px-2.5 font-mono text-slate-400 dark:text-zinc-500 text-right">
                                      {track.durationMs ? formatDuration(track.durationMs) : '--:--'}
                                    </td>
                                    <td className="py-2 pl-2.5 pr-3.5 font-mono text-[11px] text-slate-400 dark:text-zinc-500 hidden lg:table-cell">
                                      {track.isrc || '-'}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </>
                  )}
                </CardBody>
              </Card>

              {/* Target Platform Configuration Card */}
              {parseResult.tracks.length > 0 && (
                <Card>
                  <CardHeader
                    title={t('配置写入目标平台', 'Configure Target Platform')}
                    description={t(
                      '选择目标平台账号、目标歌单与版本偏好，开始智能检索匹配并自动检查歌单去重。',
                      'Choose a target account, playlist, and version preference to run smart matching with automatic deduplication.',
                    )}
                  />
                  <CardBody className="space-y-4">
                    {writableAccounts.length === 0 ? (
                      <AlertBanner
                        tone="warning"
                        title={t('暂无可写入的平台账号', 'No writable platform accounts')}
                        description={
                          readOnlyAccountsCount > 0
                            ? t(
                                `当前绑定的 ${readOnlyAccountsCount} 个账号均为仅公开读取（public_only）模式，无法写入歌单。请先在「账号授权」中绑定已登录的可写入账号。`,
                                `All ${readOnlyAccountsCount} connected accounts are public read-only and cannot write to playlists. Connect a writable account under "Accounts" first.`,
                              )
                            : t(
                                '请先在「账号授权」页面绑定至少一个具备写入权限的音乐平台账号。',
                                'Please connect at least one writable music platform account on the "Accounts" page first.',
                              )
                        }
                      />
                    ) : (
                      <>
                        {readOnlyAccountsCount > 0 && (
                          <AlertBanner
                            tone="info"
                            description={t(
                              `已自动隐藏 ${readOnlyAccountsCount} 个仅公开读取（public_only）账号，下方仅展示支持写入歌单的已授权账号。`,
                              `Hidden ${readOnlyAccountsCount} read-only account(s). Only authorized writable accounts are shown below.`,
                            )}
                          />
                        )}

                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                          <FormField
                            label={t('目标平台账号', 'Target Account')}
                            htmlFor="transfer-target-account"
                          >
                            <Select
                              id="transfer-target-account"
                              value={targetAccountId}
                              options={writableAccountOptions}
                              placeholder={t('请选择目标平台账号...', 'Select a target account...')}
                              onValueChange={(val) => {
                                stopPreviewAudio();
                                setTargetAccountId(val);
                                setMatchResult(null);
                                setCheckedMatchRows({});
                                setChosenCandidateIdx({});
                                setCommitResult(null);
                              }}
                              disabled={matching || committing}
                            />
                          </FormField>

                          <FormField
                            label={t('版本策略', 'Version Policy')}
                            htmlFor="transfer-version-policy"
                          >
                            <Select
                              id="transfer-version-policy"
                              value={versionPolicy}
                              options={versionPolicyOptions}
                              onValueChange={(val) => setVersionPolicy(val as VersionPolicy)}
                              disabled={matching || committing}
                            />
                          </FormField>
                        </div>

                        <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-950/40 p-4 space-y-3.5">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                              {t('目标歌单方式', 'Target Playlist Mode')}
                            </span>
                            <SegmentedControl<TargetPlaylistMode>
                              value={targetPlaylistMode}
                              onChange={(val) => {
                                if (val === targetPlaylistMode) return;
                                stopPreviewAudio();
                                setTargetPlaylistMode(val);
                                setMatchResult(null);
                                setCheckedMatchRows({});
                                setChosenCandidateIdx({});
                                setCommitResult(null);
                              }}
                              options={[
                                { value: 'existing', label: t('写入已有歌单', 'Existing Playlist') },
                                { value: 'new', label: t('新建目标歌单', 'Create New Playlist') },
                              ]}
                            />
                          </div>

                          {targetPlaylistMode === 'existing' ? (
                            <FormField
                              label={t('选择已有歌单', 'Select Existing Playlist')}
                              htmlFor="transfer-target-playlist"
                              action={
                                <button
                                  type="button"
                                  disabled={loadingTargetPlaylists || !targetAccountId}
                                  onClick={() =>
                                    void loadTargetPlaylists(targetAccountId, targetPlaylistId)
                                  }
                                  className="inline-flex items-center gap-1 h-6 px-1.5 rounded-md text-xs font-medium text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                                >
                                  <RefreshCw
                                    className={cn(
                                      'size-3',
                                      loadingTargetPlaylists && 'animate-spin',
                                    )}
                                  />
                                  {t('刷新歌单', 'Refresh')}
                                </button>
                              }
                              help={
                                loadingTargetPlaylists
                                  ? t('正在加载目标账号下的歌单...', 'Loading playlists from target account...')
                                  : targetPlaylists.length === 0
                                    ? t(
                                        '该账号暂无已有歌单，可切换为「新建目标歌单」。',
                                        'No existing playlists in this account. Switch to "Create New Playlist".',
                                      )
                                    : t(
                                        '智能匹配阶段将自动读取该歌单已有曲目，提前标出重复歌曲。',
                                        'Smart matching automatically checks existing tracks in this playlist to flag duplicates.',
                                      )
                              }
                            >
                              <Select
                                id="transfer-target-playlist"
                                value={targetPlaylistId}
                                options={targetPlaylistOptions}
                                placeholder={
                                  loadingTargetPlaylists
                                    ? t('加载歌单中...', 'Loading playlists...')
                                    : t('请选择目标歌单...', 'Select target playlist...')
                                }
                                onValueChange={(val) => {
                                  setTargetPlaylistId(val);
                                  setMatchResult(null);
                                  setCommitResult(null);
                                }}
                                disabled={
                                  matching ||
                                  committing ||
                                  loadingTargetPlaylists ||
                                  targetPlaylists.length === 0
                                }
                              />
                            </FormField>
                          ) : (
                            <FormField
                              label={t('新建歌单名称', 'New Playlist Name')}
                              htmlFor="transfer-new-playlist-name"
                              help={t(
                                '将在确认写入时自动在目标平台创建此歌单并写入所选曲目。',
                                'This playlist will be created on the target platform when you commit the selected tracks.',
                              )}
                            >
                              <Input
                                id="transfer-new-playlist-name"
                                value={newPlaylistName}
                                onChange={(e) => setNewPlaylistName(e.target.value)}
                                placeholder={t('输入新歌单名称...', 'Enter new playlist name...')}
                                maxLength={100}
                                disabled={matching || committing}
                              />
                            </FormField>
                          )}
                        </div>
                      </>
                    )}

                    {matchError && (
                      <AlertBanner
                        tone="error"
                        title={t('智能匹配失败', 'Smart Match Failed')}
                        description={matchError}
                      />
                    )}
                  </CardBody>

                  {writableAccounts.length > 0 && (
                    <CardFooter className="justify-between flex-wrap">
                      <span className="text-xs text-slate-500 dark:text-zinc-400">
                        {t(
                          `将对已勾选的 ${selectedParsedTracks.length} 首曲目执行跨平台智能检索预览（暂不写入）`,
                          `Will run cross-platform match preview for ${selectedParsedTracks.length} selected track(s) without writing yet`,
                        )}
                      </span>
                      <Button
                        variant="primary"
                        size="md"
                        loading={matching}
                        disabled={
                          committing ||
                          selectedParsedTracks.length === 0 ||
                          selectedParsedTracks.length > 500 ||
                          !targetAccountId ||
                          (targetPlaylistMode === 'existing' && !targetPlaylistId) ||
                          (targetPlaylistMode === 'new' && !newPlaylistName.trim())
                        }
                        onClick={() => void handleStartMatch()}
                      >
                        {!matching && <Sparkles className="size-4" />}
                        {matching
                          ? t('正在智能匹配...', 'Matching...')
                          : t('开始智能匹配预览', 'Preview Smart Match')}
                      </Button>
                    </CardFooter>
                  )}
                </Card>
              )}
            </div>
          )}

          {/* Step 3: Match Result Confirmation & One-Click Commit */}
          {matchResult && (
            <Card>
              <CardHeader
                title={
                  <span className="inline-flex items-center gap-2 flex-wrap">
                    <span>{t('步骤 3 · 匹配结果确认与一键写入', 'Step 3 · Review Matches & Commit')}</span>
                    <PlatformBadge platform={matchResult.targetPlatform} />
                    {matchResult.aiMode && matchResult.aiMode !== 'disabled' && (
                      <Pill tone="info">
                        <Sparkles className="size-3" />
                        {t(
                          `AI 辅助鉴别 · 介入 ${matchResult.aiUsedCount ?? 0} 首`,
                          `AI Rerank · ${matchResult.aiUsedCount ?? 0} tracks`,
                        )}
                      </Pill>
                    )}
                    {matchResult.musicBrainzEnrichedCount !== undefined &&
                      matchResult.musicBrainzEnrichedCount > 0 && (
                        <Pill tone="success">
                          <img
                            src={musicBrainzSvg}
                            alt="MusicBrainz"
                            draggable={false}
                            className="size-3.5 object-contain select-none"
                          />
                          {t(
                            `MusicBrainz 补全 ISRC: ${matchResult.musicBrainzEnrichedCount} 首`,
                            `MusicBrainz ISRC Enriched: ${matchResult.musicBrainzEnrichedCount}`,
                          )}
                        </Pill>
                      )}
                  </span>
                }
                description={t(
                  '可逐条核对匹配结果、试听 30 秒片段或切换其他候选版本，确认无误后一键写入目标歌单。',
                  'Review matched tracks, preview 30s audio clips, or pick alternative candidates before committing to your target playlist.',
                )}
                action={
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <Pill tone="success" mono>
                      {t(`匹配成功 ${matchResult.summary.matched}`, `Matched ${matchResult.summary.matched}`)}
                    </Pill>
                    <Pill tone="info" mono>
                      {t(
                        `目标已存在 ${matchResult.summary.alreadyExists}`,
                        `Existing ${matchResult.summary.alreadyExists}`,
                      )}
                    </Pill>
                    <Pill tone="warning" mono>
                      {t(
                        `待确认 ${matchResult.summary.needsReview}`,
                        `Review ${matchResult.summary.needsReview}`,
                      )}
                    </Pill>
                    <Pill tone="error" mono>
                      {t(
                        `未找到 ${matchResult.summary.notFound}`,
                        `Not Found ${matchResult.summary.notFound}`,
                      )}
                    </Pill>
                  </div>
                }
              />

              <CardBody className="space-y-4">
                {commitResult && (
                  <AlertBanner
                    tone="success"
                    title={commitResult.message}
                    description={t(
                      `目标歌单「${commitResult.targetPlaylistName}」：成功写入 ${commitResult.addedCount} 首${
                        commitResult.skippedExistingCount > 0
                          ? `，自动跳过已存在 ${commitResult.skippedExistingCount} 首`
                          : ''
                      }${commitResult.createdPlaylist ? '（已自动新建歌单）' : ''}。`,
                      `Target playlist "${commitResult.targetPlaylistName}": added ${commitResult.addedCount} track(s)${
                        commitResult.skippedExistingCount > 0
                          ? `, skipped ${commitResult.skippedExistingCount} existing`
                          : ''
                      }${commitResult.createdPlaylist ? ' (new playlist created)' : ''}.`,
                    )}
                  />
                )}

                {/* Filter & Batch Select Toolbar */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {(
                      [
                        {
                          value: 'ALL' as MatchFilter,
                          label: t(
                            `全部 ${matchResult.summary.total}`,
                            `All ${matchResult.summary.total}`,
                          ),
                        },
                        {
                          value: 'MATCHED' as MatchFilter,
                          label: t(
                            `匹配成功 ${matchResult.summary.matched}`,
                            `Matched ${matchResult.summary.matched}`,
                          ),
                        },
                        {
                          value: 'NEEDS_REVIEW' as MatchFilter,
                          label: t(
                            `待确认 ${matchResult.summary.needsReview}`,
                            `Needs Review ${matchResult.summary.needsReview}`,
                          ),
                        },
                        {
                          value: 'ALREADY_EXISTS' as MatchFilter,
                          label: t(
                            `目标已存在 ${matchResult.summary.alreadyExists}`,
                            `Already Exists ${matchResult.summary.alreadyExists}`,
                          ),
                        },
                        {
                          value: 'NOT_FOUND' as MatchFilter,
                          label: t(
                            `未找到 ${matchResult.summary.notFound}`,
                            `Not Found ${matchResult.summary.notFound}`,
                          ),
                        },
                      ] as const
                    ).map((f) => {
                      const active = matchFilter === f.value;
                      return (
                        <button
                          key={f.value}
                          type="button"
                          onClick={() => setMatchFilter(f.value)}
                          className={cn(
                            'px-2.5 py-1 rounded-full text-xs font-medium cursor-pointer transition-colors',
                            active
                              ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700',
                          )}
                        >
                          {f.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Button variant="secondary" size="xs" onClick={handleSelectAllMatchable}>
                      {t('全选可写入', 'Select All Writable')}
                    </Button>
                    <Button variant="ghost" size="xs" onClick={handleClearMatchSelections}>
                      {t('清空勾选', 'Clear Selection')}
                    </Button>
                  </div>
                </div>

                {/* Match Result Rows */}
                {filteredMatchEntries.length === 0 ? (
                  <EmptyState
                    compact
                    icon={<Music2 className="size-5" />}
                    title={t('该筛选条件下暂无匹配记录', 'No match records under current filter')}
                  />
                ) : (
                  <div className="rounded-xl border border-slate-200 dark:border-zinc-800 divide-y divide-slate-200 dark:divide-zinc-800 overflow-hidden">
                    {filteredMatchEntries.map(({ item, rowIdx }) => {
                      const activeCand = getActiveCandidate(item, chosenCandidateIdx[rowIdx]);
                      const isChecked = Boolean(checkedMatchRows[rowIdx]);
                      const statusEntry = MATCH_STATUS_META[item.status];
                      const isAlreadyInTarget =
                        item.status === 'ALREADY_EXISTS' ||
                        Boolean(activeCand?.alreadyInTargetPlaylist);
                      const isPlaying =
                        Boolean(activeCand?.track.previewUrl) &&
                        playingPreviewUrl === activeCand?.track.previewUrl;

                      const candidateOptions: SelectOption[] = item.candidates.map((c, cIdx) => {
                        const pct = Math.round(c.score * 100);
                        const verEntry = VERSION_SHORT_LABELS[c.versionType];
                        const ver = verEntry ? t(verEntry.zh, verEntry.en) : c.versionType;
                        const dur = c.track.durationMs ? ` · ${formatDuration(c.track.durationMs)}` : '';
                        return {
                          value: String(cIdx),
                          label: `${c.track.title} - ${c.track.artists.join(' / ') || t('未知歌手', 'Unknown Artist')} (${ver}${dur})`,
                          badge: c.alreadyInTargetPlaylist
                            ? t(`已存在 ${pct}%`, `Exists ${pct}%`)
                            : `${pct}%`,
                        };
                      });

                      const selectedIdxStr = String(
                        chosenCandidateIdx[rowIdx] ?? getInitialCandidateIndex(item),
                      );

                      return (
                        <div
                          key={`${item.input.index}-${rowIdx}`}
                          className={cn(
                            'p-3.5 sm:px-4 space-y-2.5 transition-colors',
                            isChecked
                              ? 'bg-blue-50/25 dark:bg-blue-950/15'
                              : 'bg-white dark:bg-zinc-900',
                          )}
                        >
                          <div className="flex flex-col lg:flex-row lg:items-center gap-3">
                            {/* Left: Checkbox + Source Parsed Track */}
                            <div className="flex items-start gap-2.5 min-w-0 lg:w-[40%] shrink-0">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                disabled={!activeCand || committing}
                                onChange={() =>
                                  setCheckedMatchRows((prev) => ({
                                    ...prev,
                                    [rowIdx]: !prev[rowIdx],
                                  }))
                                }
                                aria-label={t(
                                  `勾选写入 ${item.input.title}`,
                                  `Select ${item.input.title} to write`,
                                )}
                                className="mt-1 rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500 cursor-pointer disabled:cursor-not-allowed shrink-0"
                              />
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-[11px] font-mono text-slate-400 dark:text-zinc-500">
                                    #{item.input.index + 1}
                                  </span>
                                  <span className="text-[13px] font-medium text-slate-900 dark:text-zinc-100 break-words">
                                    {item.input.title}
                                  </span>
                                  <Pill tone={statusEntry.tone}>
                                    {t(statusEntry.zh, statusEntry.en)}
                                  </Pill>
                                </div>
                                <div className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                                  {item.input.artists.join(' / ') || t('未知歌手', 'Unknown Artist')}
                                  {item.input.album ? ` · ${item.input.album}` : ''}
                                  {item.input.durationMs
                                    ? ` · ${formatDuration(item.input.durationMs)}`
                                    : ''}
                                </div>
                              </div>
                            </div>

                            {/* Arrow */}
                            <div className="hidden lg:flex items-center justify-center shrink-0 text-slate-300 dark:text-zinc-700">
                              <ArrowRight className="size-4" />
                            </div>

                            {/* Right: Matched Target Track */}
                            <div className="min-w-0 flex-1 pl-6 lg:pl-0">
                              {activeCand ? (
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                                  <div className="min-w-0 flex-1 space-y-1">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="text-[13px] font-medium text-slate-900 dark:text-zinc-100 break-words">
                                        {activeCand.track.title}
                                      </span>
                                      <Pill tone={getScoreTone(activeCand.score)} mono>
                                        {Math.round(activeCand.score * 100)}%
                                      </Pill>
                                      {item.aiReranked && (
                                        <Pill tone="info">
                                          <Sparkles className="size-3" />
                                          AI
                                        </Pill>
                                      )}
                                      <VersionBadge version={activeCand.versionType} />
                                      {isAlreadyInTarget && (
                                        <Pill tone="success">
                                          {t('目标已存在', 'Already Exists')}
                                        </Pill>
                                      )}
                                      {activeCand.track.durationMs ? (
                                        <span className="text-[11.5px] font-mono text-slate-400 dark:text-zinc-500">
                                          {formatDuration(activeCand.track.durationMs)}
                                        </span>
                                      ) : null}
                                      <TrackOpenLinks track={activeCand.track} compact />
                                    </div>
                                    <div className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                                      {activeCand.track.artists.join(' / ') ||
                                        t('未知歌手', 'Unknown Artist')}
                                      {activeCand.track.album ? ` · ${activeCand.track.album}` : ''}
                                    </div>
                                    {item.reason && (
                                      <div className="text-[11.5px] text-slate-400 dark:text-zinc-500">
                                        {localizeMatchReason(item.reason, isEn)}
                                      </div>
                                    )}
                                  </div>

                                  {activeCand.track.previewUrl && (
                                    <Button
                                      variant="secondary"
                                      size="xs"
                                      onClick={() =>
                                        togglePreviewAudio(activeCand.track.previewUrl!)
                                      }
                                      title={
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
                                </div>
                              ) : (
                                <div className="flex items-center gap-1.5 flex-wrap text-xs text-slate-400 dark:text-zinc-500">
                                  {item.aiReranked && (
                                    <Pill tone="info">
                                      <Sparkles className="size-3" />
                                      AI
                                    </Pill>
                                  )}
                                  <span>
                                    {item.reason ||
                                      t(
                                        '目标平台未找到可匹配曲目',
                                        'No matching track found on target platform',
                                      )}
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Candidate Switcher when multiple candidates exist */}
                          {item.candidates.length > 1 && (
                            <div className="pl-6 lg:pl-[calc(40%+1.75rem)] flex flex-col sm:flex-row sm:items-center gap-2">
                              <span className="text-[11.5px] text-slate-500 dark:text-zinc-400 shrink-0">
                                {t(
                                  `切换候选版本（共 ${item.candidates.length} 个）：`,
                                  `Switch candidate (${item.candidates.length} options):`,
                                )}
                              </span>
                              <div className="flex-1 min-w-0 max-w-xl">
                                <Select
                                  size="sm"
                                  value={selectedIdxStr}
                                  options={candidateOptions}
                                  onValueChange={(val) =>
                                    handleSelectCandidateForRow(rowIdx, val)
                                  }
                                  disabled={committing}
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardBody>

              <CardFooter className="justify-between flex-wrap">
                <div className="text-xs text-slate-500 dark:text-zinc-400">
                  {isEn ? (
                    <>
                      Selected{' '}
                      <span className="font-mono font-semibold text-slate-900 dark:text-zinc-100">
                        {selectedCommitTrackIds.length}
                      </span>{' '}
                      unique track(s)
                      {targetPlaylistMode === 'new' && newPlaylistName.trim()
                        ? `, will create playlist "${newPlaylistName.trim()}"`
                        : ''}
                    </>
                  ) : (
                    <>
                      已勾选{' '}
                      <span className="font-mono font-semibold text-slate-900 dark:text-zinc-100">
                        {selectedCommitTrackIds.length}
                      </span>{' '}
                      首去重曲目
                      {targetPlaylistMode === 'new' && newPlaylistName.trim()
                        ? `，将新建歌单「${newPlaylistName.trim()}」`
                        : ''}
                    </>
                  )}
                </div>
                <Button
                  variant="primary"
                  size="md"
                  loading={committing}
                  disabled={selectedCommitTrackIds.length === 0}
                  onClick={() => void handleCommitTracks()}
                >
                  {!committing &&
                    (targetPlaylistMode === 'new' ? (
                      <Plus className="size-4" />
                    ) : (
                      <CheckCircle2 className="size-4" />
                    ))}
                  {committing
                    ? t('正在写入目标歌单...', 'Writing to Target Playlist...')
                    : t(
                        `一键写入已选 ${selectedCommitTrackIds.length} 首到目标歌单`,
                        `Write ${selectedCommitTrackIds.length} Selected Track(s)`,
                      )}
                </Button>
              </CardFooter>
            </Card>
          )}
        </div>
      )}

      {/* ====================================================================
          TAB 2: PLAYLIST EXPORT
         ==================================================================== */}
      {activeTab === 'export' && (
        <div className="max-w-4xl space-y-6">
          <Card>
            <CardHeader
              title={t('选择导出歌单来源', 'Select Export Source')}
              description={t(
                '可将任意已绑定平台歌单或公开分享链接快速导出为 M3U8、CSV 或纯文本清单。',
                'Export any connected platform playlist or public share link to M3U8, CSV, or plain text.',
              )}
              icon={<Download className="size-4" />}
            />
            <CardBody className="space-y-5">
              {/* Source Mode Selector Cards */}
              <div
                className={cn(
                  'grid grid-cols-1 gap-3',
                  exportParsedResult ? 'sm:grid-cols-3' : 'sm:grid-cols-2',
                )}
              >
                {(
                  [
                    {
                      value: 'account' as ExportSourceMode,
                      title: t('从已绑定平台歌单导出', 'From Connected Account'),
                      desc: t(
                        '读取已接入账号的歌单曲目并一键导出（支持只读账号）。',
                        'Read tracks from any connected account playlist and export (supports read-only accounts).',
                      ),
                      icon: ListMusic,
                    },
                    {
                      value: 'link' as ExportSourceMode,
                      title: t('从公开分享链接直接导出', 'From Public Share Link'),
                      desc: t(
                        '无需绑定账号，粘贴公开歌单链接解析后直接导出文件。',
                        'No account required. Paste a public playlist link to parse and export directly.',
                      ),
                      icon: Link2,
                    },
                    ...(exportParsedResult
                      ? [
                          {
                            value: 'parsed' as ExportSourceMode,
                            title: t('导出已解析清单', 'Export Parsed List'),
                            desc: t(
                              `「${exportParsedResult.playlistName}」共 ${exportParsedResult.tracks.length} 首曲目。`,
                              `"${exportParsedResult.playlistName}" (${exportParsedResult.tracks.length} tracks).`,
                            ),
                            icon: FileText,
                          },
                        ]
                      : []),
                  ] as const
                ).map((opt) => {
                  const Icon = opt.icon;
                  const active = exportSourceMode === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setExportSourceMode(opt.value);
                        setExportPreview(null);
                      }}
                      className={cn(
                        'p-3.5 rounded-xl border text-left flex flex-col gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40',
                        active
                          ? 'border-blue-500 dark:border-blue-400 bg-blue-50/50 dark:bg-blue-950/30 ring-1 ring-blue-500/25'
                          : 'border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-slate-300 dark:hover:border-zinc-700',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2 w-full">
                        <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-zinc-100">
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

              {/* Export Source Form */}
              {exportSourceMode === 'account' && (
                <>
                  {accounts.length === 0 ? (
                    <AlertBanner
                      tone="warning"
                      title={t('尚未绑定任何音乐平台账号', 'No music platform accounts connected')}
                      description={t(
                        '你可以先在「账号授权」页面绑定账号，或切换为「从公开分享链接直接导出」。',
                        'Connect an account on the "Accounts" page, or switch to "From Public Share Link".',
                      )}
                    />
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <FormField label={t('选择平台账号', 'Select Account')} htmlFor="export-account">
                        <Select
                          id="export-account"
                          value={exportAccountId}
                          options={allAccountOptions}
                          placeholder={t('请选择平台账号...', 'Select a platform account...')}
                          onValueChange={(val) => {
                            setExportAccountId(val);
                            setExportPreview(null);
                          }}
                        />
                      </FormField>

                      {isExportAccountPublicOnly ? (
                        <FormField
                          label={t('公开歌单 ID 或链接', 'Public Playlist ID or URL')}
                          htmlFor="export-playlist-input"
                          help={t(
                            '只读账号不支持自动拉取歌单列表，请粘贴该平台公开歌单 ID 或分享链接导出。',
                            'Read-only accounts cannot list playlists automatically. Paste a public playlist ID or share URL to export.',
                          )}
                        >
                          <Input
                            id="export-playlist-input"
                            mono
                            value={exportPlaylistId}
                            onChange={(e) => {
                              setExportPlaylistId(e.target.value);
                              setExportPreview(null);
                            }}
                            placeholder={t(
                              '粘贴该平台公开歌单 ID 或链接',
                              'Paste public playlist ID or URL',
                            )}
                          />
                        </FormField>
                      ) : (
                        <FormField
                          label={t('选择要导出的歌单', 'Select Playlist to Export')}
                          htmlFor="export-playlist"
                          action={
                            <button
                              type="button"
                              disabled={loadingExportPlaylists || !exportAccountId}
                              onClick={() => void loadExportPlaylists(exportAccountId)}
                              className="inline-flex items-center gap-1 h-6 px-1.5 rounded-md text-xs font-medium text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                            >
                              <RefreshCw
                                className={cn('size-3', loadingExportPlaylists && 'animate-spin')}
                              />
                              {t('刷新', 'Refresh')}
                            </button>
                          }
                          help={
                            loadingExportPlaylists
                              ? t('正在拉取歌单列表...', 'Loading playlists...')
                              : exportAccountId && exportPlaylists.length === 0
                                ? t('该账号暂无可读取的歌单', 'No readable playlists in this account')
                                : undefined
                          }
                        >
                          <Select
                            id="export-playlist"
                            value={exportPlaylistId}
                            options={exportPlaylistOptions}
                            placeholder={
                              loadingExportPlaylists
                                ? t('加载歌单中...', 'Loading playlists...')
                                : t('请选择歌单...', 'Select a playlist...')
                            }
                            onValueChange={(val) => {
                              setExportPlaylistId(val);
                              setExportPreview(null);
                            }}
                            disabled={loadingExportPlaylists || exportPlaylists.length === 0}
                          />
                        </FormField>
                      )}
                    </div>
                  )}
                </>
              )}

              {exportSourceMode === 'link' && (
                <div className="space-y-3">
                  <FormField
                    label={t(
                      '粘贴公开歌单分享链接或 App 分享文本',
                      'Paste Public Playlist URL or App Share Text',
                    )}
                    htmlFor="export-share-link"
                    help={t(
                      '先解析公开链接提取歌单与曲目列表，再选择下方任意格式生成文件。',
                      'Parse the public link first to extract tracks, then choose an export format below.',
                    )}
                  >
                    <Textarea
                      id="export-share-link"
                      rows={3}
                      value={exportLinkInput}
                      onChange={(e) => setExportLinkInput(e.target.value)}
                      placeholder={t(
                        '粘贴 QQ 音乐 / 网易云 / Spotify / Apple Music / YouTube Music / Tidal / Deezer / Qobuz / 汽水音乐公开歌单分享链接...',
                        'Paste a public playlist share URL from QQ Music / NetEase / Spotify / Apple Music / YouTube Music / Tidal / Deezer / Qobuz / Qishui...',
                      )}
                    />
                  </FormField>

                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    {exportParsedResult ? (
                      <div className="inline-flex items-center gap-2 flex-wrap text-xs">
                        <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span className="font-medium text-slate-900 dark:text-zinc-100">
                          {t(
                            `已解析：「${exportParsedResult.playlistName}」`,
                            `Parsed: "${exportParsedResult.playlistName}"`,
                          )}
                        </span>
                        <Pill tone="info" mono>
                          {t(
                            `${exportParsedResult.tracks.length} 首`,
                            `${exportParsedResult.tracks.length} tracks`,
                          )}
                        </Pill>
                      </div>
                    ) : (
                      <span className="text-xs text-slate-400 dark:text-zinc-500">
                        {t(
                          '请先点击右侧按钮解析链接',
                          'Click the button on the right to parse the link first',
                        )}
                      </span>
                    )}

                    <Button
                      variant="secondary"
                      size="sm"
                      loading={exportParsingLink}
                      disabled={!exportLinkInput.trim()}
                      onClick={() => void handleParseExportLink()}
                    >
                      {!exportParsingLink && <Link2 className="size-3.5" />}
                      {exportParsingLink
                        ? t('解析中...', 'Parsing...')
                        : t('解析公开链接', 'Parse Public Link')}
                    </Button>
                  </div>
                </div>
              )}

              {exportSourceMode === 'parsed' && exportParsedResult && (
                <AlertBanner
                  tone="info"
                  title={t(
                    `当前已载入解析清单「${exportParsedResult.playlistName}」`,
                    `Loaded parsed tracklist "${exportParsedResult.playlistName}"`,
                  )}
                  description={t(
                    `共包含 ${exportParsedResult.tracks.length} 首曲目，可直接选择下方任意通用格式导出或预览。`,
                    `Contains ${exportParsedResult.tracks.length} tracks. Choose any format below to export or preview.`,
                  )}
                />
              )}

              {/* Format Selector Cards */}
              <section className="space-y-3 pt-2 border-t border-slate-200/80 dark:border-zinc-800">
                <div className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                  {t('选择导出格式', 'Choose Export Format')}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {EXPORT_FORMAT_CARDS.map((card) => {
                    const Icon = card.icon;
                    const active = exportFormat === card.value;
                    return (
                      <button
                        key={card.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setExportFormat(card.value);
                          setExportPreview(null);
                        }}
                        className={cn(
                          'p-3.5 rounded-xl border text-left flex flex-col gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40',
                          active
                            ? 'border-blue-500 dark:border-blue-400 bg-blue-50/50 dark:bg-blue-950/30 ring-1 ring-blue-500/25'
                            : 'border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-slate-300 dark:hover:border-zinc-700',
                        )}
                      >
                        <div className="flex items-center justify-between gap-2 w-full">
                          <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-zinc-100">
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
                            {t(card.titleZh, card.titleEn)}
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
                          {t(card.descZh, card.descEn)}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {exportFormat === 'txt' && (
                  <div className="max-w-xs pt-1">
                    <FormField
                      label={t('纯文本每行格式', 'Plain Text Line Format')}
                      htmlFor="export-text-order"
                    >
                      <Select
                        id="export-text-order"
                        value={exportTextOrder}
                        options={textOrderOptions}
                        onValueChange={(val) => {
                          setExportTextOrder(val as TransferTextOrder);
                          setExportPreview(null);
                        }}
                      />
                    </FormField>
                  </div>
                )}
              </section>
            </CardBody>

            <CardFooter className="justify-between flex-wrap">
              <span className="text-xs text-slate-400 dark:text-zinc-500">
                {t(
                  '导出文件全程本地生成，不上传至任何第三方服务器',
                  'Export files are generated locally and never uploaded to third-party servers',
                )}
              </span>
              <div className="flex items-center gap-2 flex-wrap">
                <Button
                  variant="secondary"
                  size="md"
                  loading={exportingPreview}
                  disabled={
                    exportingDownload ||
                    (exportSourceMode === 'account' &&
                      (!exportAccountId || !exportPlaylistId.trim())) ||
                    (exportSourceMode !== 'account' && !exportParsedResult)
                  }
                  onClick={() => void handleExportAction('preview')}
                >
                  {!exportingPreview && <Eye className="size-4" />}
                  {t('预览导出内容', 'Preview Export')}
                </Button>
                <Button
                  variant="primary"
                  size="md"
                  loading={exportingDownload}
                  disabled={
                    exportingPreview ||
                    (exportSourceMode === 'account' &&
                      (!exportAccountId || !exportPlaylistId.trim())) ||
                    (exportSourceMode !== 'account' && !exportParsedResult)
                  }
                  onClick={() => void handleExportAction('download')}
                >
                  {!exportingDownload && <Download className="size-4" />}
                  {exportingDownload
                    ? t('正在生成...', 'Generating...')
                    : t('生成并下载文件', 'Generate & Download')}
                </Button>
              </div>
            </CardFooter>
          </Card>

          {/* Export Content Preview Box */}
          {exportPreview && (
            <Card>
              <CardHeader
                title={
                  <span className="inline-flex items-center gap-2 flex-wrap">
                    <span>{t('导出内容预览', 'Export Preview')}</span>
                    <span className="font-mono text-xs font-normal text-slate-500 dark:text-zinc-400">
                      {exportPreview.fileName}
                    </span>
                  </span>
                }
                description={
                  previewLines.truncated
                    ? t(
                        `展示前 30 行（共 ${previewLines.totalLines} 行，含 ${exportPreview.trackCount} 首曲目）。`,
                        `Showing first 30 of ${previewLines.totalLines} lines (${exportPreview.trackCount} tracks).`,
                      )
                    : t(
                        `共 ${previewLines.totalLines} 行，含 ${exportPreview.trackCount} 首曲目。`,
                        `${previewLines.totalLines} lines total (${exportPreview.trackCount} tracks).`,
                      )
                }
                action={
                  <div className="flex items-center gap-2">
                    <Button variant="secondary" size="xs" onClick={() => void handleCopyPreview()}>
                      <Copy className="size-3.5" />
                      {t('一键复制', 'Copy All')}
                    </Button>
                    <Button
                      variant="primary"
                      size="xs"
                      onClick={() => {
                        triggerFileDownload(exportPreview);
                        onNotify(
                          t(
                            `已下载「${exportPreview.fileName}」`,
                            `Downloaded "${exportPreview.fileName}"`,
                          ),
                        );
                      }}
                    >
                      <Download className="size-3.5" />
                      {t('下载文件', 'Download File')}
                    </Button>
                  </div>
                }
              />
              <CardBody>
                <pre className="rounded-xl bg-slate-950 text-slate-100 dark:bg-zinc-950 border border-slate-800 dark:border-zinc-800 p-4 text-xs font-mono leading-relaxed overflow-x-auto max-h-96 overflow-y-auto whitespace-pre">
                  {previewLines.text}
                </pre>
              </CardBody>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
