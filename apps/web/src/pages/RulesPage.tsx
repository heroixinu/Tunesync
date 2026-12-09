import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Eye,
  FolderOutput,
  FolderPlus,
  GitCompareArrows,
  Layers,
  ListMusic,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  isLocalMediaPlatform,
  type CanonicalTrack,
  type DryRunResultDto,
  type PlatformAccountDto,
  type PlaylistSummary,
  type RuleDiffDto,
  type RuleDiffDuplicateItem,
  type RuleSourceInput,
  type SyncMode,
  type SyncRuleDto,
  type VersionPolicy,
} from '@tunesync/shared';
import { api } from '../api';
import {
  formatDuration,
  getPlatformLabel,
  getVersionPolicyLabel,
  MappingStatusBadge,
  PlatformBadge,
  SYNC_MODE_LABELS,
  SYNC_MODE_LABELS_EN,
  SyncModeBadge,
  VERSION_POLICY_LABELS,
  VERSION_POLICY_LABELS_EN,
  VersionBadge,
} from '../components/Badges';
import { useI18n } from '../lib/i18n';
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
  SegmentedControl,
  Select,
  StatusDot,
  Textarea,
  cn,
  type SelectOption,
} from '../components/ui';

interface Props {
  accounts: PlatformAccountDto[];
  rules: SyncRuleDto[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
  onSyncRule: (ruleId: string) => void;
  onCancelSyncRule: (ruleId: string) => void;
  onSyncAllRules: () => void;
  syncingAll: boolean;
  busyRuleId: string | null;
}

interface TargetSlot {
  key: string;
  accountId: string;
  playlistId: string;
}

interface ExtraSourceSlot {
  key: string;
  accountId: string;
  playlistId: string;
  playlistName?: string;
}

function normalizePlaylistInput(platform: string | undefined, raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (platform === 'qqmusic') {
    const m =
      trimmed.match(/playlist\/(\d+)/i) ??
      trimmed.match(/[?&](?:id|disstid|tid)=(\d+)/i) ??
      trimmed.match(/^(\d+)$/);
    return m?.[1] ?? trimmed;
  }
  if (platform === 'netease') {
    const m =
      trimmed.match(/[?&]id=(\d+)/i) ??
      trimmed.match(/playlist\/(\d+)/i) ??
      trimmed.match(/^(\d+)$/);
    return m?.[1] ?? trimmed;
  }
  if (platform === 'youtube_music') {
    const listMatch = trimmed.match(/[?&]list=([A-Za-z0-9_-]+)/);
    if (listMatch?.[1]) {
      return listMatch[1].startsWith('VL') && listMatch[1].length > 2
        ? listMatch[1].slice(2)
        : listMatch[1];
    }
    const browseMatch = trimmed.match(/\/browse\/(VL[A-Za-z0-9_-]+)/);
    if (browseMatch?.[1]) return browseMatch[1].slice(2);
    if (trimmed.startsWith('VL') && trimmed.length > 2) return trimmed.slice(2);
    return trimmed;
  }
  if (platform === 'tidal') {
    const m =
      trimmed.match(/playlist\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i) ??
      trimmed.match(/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i);
    return m?.[1] ?? trimmed;
  }
  if (platform === 'deezer') {
    const m = trimmed.match(/playlist\/(\d+)/i) ?? trimmed.match(/^(\d+)$/);
    return m?.[1] ?? trimmed;
  }
  if (platform === 'qobuz') {
    const m = trimmed.match(/playlist\/(\d+)/i) ?? trimmed.match(/^(\d+)$/);
    return m?.[1] ?? trimmed;
  }
  return trimmed;
}

function isPublicOnlyAccount(acc: PlatformAccountDto | undefined): boolean {
  return Boolean(
    acc &&
      (acc.platform === 'qqmusic' ||
        acc.platform === 'netease' ||
        acc.platform === 'youtube_music' ||
        acc.platform === 'deezer') &&
      acc.authMode === 'public_only',
  );
}

export function RulesPage({
  accounts,
  rules,
  onRefresh,
  onNotify,
  onSyncRule,
  onCancelSyncRule,
  onSyncAllRules,
  syncingAll,
  busyRuleId,
}: Props) {
  const { t, isEn, locale } = useI18n();
  const syncModeLabels = isEn ? SYNC_MODE_LABELS_EN : SYNC_MODE_LABELS;
  const versionPolicyLabels = isEn ? VERSION_POLICY_LABELS_EN : VERSION_POLICY_LABELS;

  const [name, setName] = useState('');
  const [sourceAccountId, setSourceAccountId] = useState('');

  const renderSyncModeCards = (
    value: SyncMode,
    onChange: (next: SyncMode) => void,
  ) => (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
      {(
        [
          {
            mode: 'APPEND_ONLY' as SyncMode,
            tag: t('安全推荐', 'Recommended'),
            icon: <ArrowRight className="size-4" />,
            desc: t(
              '只将源歌单新增曲目追加到目标歌单，永不删歌，支持一对多平台同步。',
              'Only appends newly added source tracks to the target playlist. Never deletes tracks; supports 1-to-N fan-out.',
            ),
          },
          {
            mode: 'MIRROR' as SyncMode,
            tag: t('同步删曲', 'Sync Removals'),
            icon: <RefreshCw className="size-3.5" />,
            desc: t(
              '源歌单新增或删歌时同步更新目标歌单，自带 30% 防误删熔断保护。',
              'Mirrors additions and removals from source to target, with a 30% deletion circuit breaker.',
            ),
          },
          {
            mode: 'BIDIRECTIONAL' as SyncMode,
            tag: t('两端互通', 'Two-Way'),
            icon: <ArrowLeftRight className="size-4" />,
            desc: t(
              '两端歌单互相同步新增与删除，基于三方快照差分防循环与误删。',
              'Syncs additions and removals in both directions using 3-way snapshot diffing to prevent loops and accidental deletes.',
            ),
          },
        ] as const
      ).map((item) => {
        const active = value === item.mode;
        return (
          <button
            key={item.mode}
            type="button"
            onClick={() => onChange(item.mode)}
            className={cn(
              'rounded-xl border p-3.5 text-left transition-all cursor-pointer flex flex-col gap-1.5',
              active
                ? 'border-blue-500 dark:border-blue-400 bg-blue-50/50 dark:bg-blue-950/25 ring-1 ring-blue-500/20'
                : 'border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950 hover:border-slate-300 dark:hover:border-zinc-700 hover:bg-white dark:hover:bg-zinc-900/80',
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={cn(
                    'size-6 rounded-lg grid place-items-center shrink-0',
                    active
                      ? 'bg-blue-600 text-white dark:bg-blue-500'
                      : 'bg-slate-200/80 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300',
                  )}
                >
                  {item.icon}
                </span>
                <span className="text-[13px] font-medium text-slate-900 dark:text-zinc-100 truncate">
                  {syncModeLabels[item.mode].label}
                </span>
              </div>
              <span
                className={cn(
                  'text-[10.5px] px-1.5 py-0.5 rounded-md shrink-0 font-medium',
                  active
                    ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/60 dark:text-blue-300'
                    : 'bg-slate-200/70 text-slate-500 dark:bg-zinc-800 dark:text-zinc-400',
                )}
              >
                {item.tag}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
              {item.desc}
            </p>
          </button>
        );
      })}
    </div>
  );

  const buildAccountSelectOptions = (placeholder: string): SelectOption[] => [
    { value: '', label: placeholder },
    ...accounts.map((a) => ({
      value: a.id,
      label: a.displayName,
      icon: <PlatformLogo platform={a.platform} className="size-4" />,
      badge: a.storefront?.toUpperCase() || undefined,
    })),
  ];
  const [sourcePlaylistId, setSourcePlaylistId] = useState('');
  const [sourcePlaylists, setSourcePlaylists] = useState<PlaylistSummary[]>([]);
  const [extraSourceSlots, setExtraSourceSlots] = useState<ExtraSourceSlot[]>([]);
  const [sourcePlaylistsByAccount, setSourcePlaylistsByAccount] = useState<
    Record<string, PlaylistSummary[]>
  >({});

  // Collapse create-rule form by default whenever at least 1 rule already exists
  const [createOpen, setCreateOpen] = useState(() => rules.length === 0);
  const userToggledCreateRef = useRef(false);

  useEffect(() => {
    if (rules.length === 0) {
      setCreateOpen(true);
      userToggledCreateRef.current = false;
    } else if (!userToggledCreateRef.current) {
      setCreateOpen(false);
    }
  }, [rules.length]);

  const toggleCreateForm = () => {
    userToggledCreateRef.current = true;
    setCreateOpen((prev) => !prev);
  };

  // Supports 1 source -> 1 or N target platforms, or N sources -> 1 target aggregation
  const [targets, setTargets] = useState<TargetSlot[]>([
    { key: 'target-0', accountId: '', playlistId: '' },
  ]);
  const [playlistsByAccount, setPlaylistsByAccount] = useState<Record<string, PlaylistSummary[]>>(
    {},
  );
  const [creatingPlaylistKey, setCreatingPlaylistKey] = useState<string | null>(null);

  const [syncMode, setSyncMode] = useState<SyncMode>('APPEND_ONLY');
  const [versionPolicy, setVersionPolicy] = useState<VersionPolicy>('PREFER_STUDIO');
  const [pollIntervalMinutes, setPollIntervalMinutes] = useState(30);
  const [submitting, setSubmitting] = useState(false);

  const [dryRunLoadingId, setDryRunLoadingId] = useState<string | null>(null);
  const [dryRunResult, setDryRunResult] = useState<DryRunResultDto | null>(null);
  const [retryingNotFoundRuleId, setRetryingNotFoundRuleId] = useState<string | null>(null);

  const [diffLoadingId, setDiffLoadingId] = useState<string | null>(null);
  const [diffResult, setDiffResult] = useState<RuleDiffDto | null>(null);
  const [diffTab, setDiffTab] = useState<'onlyInSource' | 'onlyInTarget' | 'duplicates'>(
    'onlyInSource',
  );
  const [diffSearch, setDiffSearch] = useState('');
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>([]);
  const [selectedTargetIds, setSelectedTargetIds] = useState<string[]>([]);
  const [selectedDupKeys, setSelectedDupKeys] = useState<string[]>([]);
  const [resyncingMissingMode, setResyncingMissingMode] = useState<
    'restore_mapped' | 'reset_and_resync' | null
  >(null);
  const [copyingToSourceKey, setCopyingToSourceKey] = useState<string | null>(null);
  const [removingDiffKey, setRemovingDiffKey] = useState<string | null>(null);

  // Copy/move diff tracks to another playlist modal state
  const [copyModalPayload, setCopyModalPayload] = useState<{
    ruleId: string;
    sourceSide: 'SOURCE' | 'TARGET';
    tracks: CanonicalTrack[];
  } | null>(null);
  const [copyDestAccountId, setCopyDestAccountId] = useState('');
  const [copyDestPlaylistId, setCopyDestPlaylistId] = useState('');
  const [copyDestPlaylists, setCopyDestPlaylists] = useState<PlaylistSummary[]>([]);
  const [copyRemoveAfter, setCopyRemoveAfter] = useState(false);
  const [copyCreatingPlaylist, setCopyCreatingPlaylist] = useState(false);
  const [copySubmitting, setCopySubmitting] = useState(false);

  useEffect(() => {
    if (!copyModalPayload || !copyDestAccountId) {
      setCopyDestPlaylists([]);
      return;
    }
    let active = true;
    api
      .getPlaylists(copyDestAccountId)
      .then((list) => {
        if (active) setCopyDestPlaylists(list.filter((p) => p.editable !== false));
      })
      .catch(() => {
        if (active) setCopyDestPlaylists([]);
      });
    return () => {
      active = false;
    };
  }, [copyModalPayload, copyDestAccountId]);

  // Edit rule modal state
  const [editingRule, setEditingRule] = useState<SyncRuleDto | null>(null);
  const [editTab, setEditTab] = useState<'basic' | 'endpoints' | 'advanced'>('basic');
  const [editName, setEditName] = useState('');
  const [editEnabled, setEditEnabled] = useState(true);
  const [editSyncMode, setEditSyncMode] = useState<SyncMode>('APPEND_ONLY');
  const [editVersionPolicy, setEditVersionPolicy] = useState<VersionPolicy>('PREFER_STUDIO');
  const [editPollInterval, setEditPollInterval] = useState(30);
  const [editNotes, setEditNotes] = useState('');
  const [editSourceAccountId, setEditSourceAccountId] = useState('');
  const [editSourcePlaylistId, setEditSourcePlaylistId] = useState('');
  const [editSourcePlaylistName, setEditSourcePlaylistName] = useState('');
  const [editSourcePlaylists, setEditSourcePlaylists] = useState<PlaylistSummary[]>([]);
  const [editExtraSourceSlots, setEditExtraSourceSlots] = useState<ExtraSourceSlot[]>([]);
  const [editTargetAccountId, setEditTargetAccountId] = useState('');
  const [editTargetPlaylistId, setEditTargetPlaylistId] = useState('');
  const [editTargetPlaylistName, setEditTargetPlaylistName] = useState('');
  const [editTargetPlaylists, setEditTargetPlaylists] = useState<PlaylistSummary[]>([]);
  const [editCreatingTargetPlaylist, setEditCreatingTargetPlaylist] = useState(false);
  const [editSkipInstrumental, setEditSkipInstrumental] = useState(false);
  const [editSkipRemix, setEditSkipRemix] = useState(false);
  const [editExcludeKeywords, setEditExcludeKeywords] = useState('');
  const [editDeleteCircuitRatio, setEditDeleteCircuitRatio] = useState(30);
  const [editNotFoundRetryDays, setEditNotFoundRetryDays] = useState(7);
  const [editResetMappingsOnEndpointChange, setEditResetMappingsOnEndpointChange] = useState(true);
  const [savingEdit, setSavingEdit] = useState(false);
  const [resettingStateMode, setResettingStateMode] = useState<
    'unmatched' | 'snapshots' | 'all' | null
  >(null);

  useEffect(() => {
    if (!editingRule || !editSourceAccountId) {
      setEditSourcePlaylists([]);
      return;
    }
    let active = true;
    api
      .getPlaylists(editSourceAccountId)
      .then((list) => {
        if (active) setEditSourcePlaylists(list);
      })
      .catch(() => {
        if (active) setEditSourcePlaylists([]);
      });
    return () => {
      active = false;
    };
  }, [editingRule, editSourceAccountId]);

  useEffect(() => {
    if (!editingRule || !editTargetAccountId) {
      setEditTargetPlaylists([]);
      return;
    }
    let active = true;
    api
      .getPlaylists(editTargetAccountId)
      .then((list) => {
        if (active) setEditTargetPlaylists(list.filter((p) => p.editable !== false));
      })
      .catch(() => {
        if (active) setEditTargetPlaylists([]);
      });
    return () => {
      active = false;
    };
  }, [editingRule, editTargetAccountId]);

  useEffect(() => {
    if (!sourceAccountId) {
      setSourcePlaylists([]);
      return;
    }
    let active = true;
    api
      .getPlaylists(sourceAccountId)
      .then((list) => {
        if (active) setSourcePlaylists(list);
      })
      .catch(() => {
        if (active) setSourcePlaylists([]);
      });
    return () => {
      active = false;
    };
  }, [sourceAccountId]);

  const ensureSourcePlaylists = (accountId: string) => {
    if (!accountId || (sourcePlaylistsByAccount[accountId]?.length ?? 0) > 0) return;
    api
      .getPlaylists(accountId)
      .then((list) => {
        setSourcePlaylistsByAccount((prev) => ({
          ...prev,
          [accountId]: list,
        }));
      })
      .catch(() => {
        // Do not cache failed fetches as empty so retrying/reselecting recovers
      });
  };

  const ensureTargetPlaylists = (accountId: string) => {
    if (!accountId || (playlistsByAccount[accountId]?.length ?? 0) > 0) return;
    api
      .getPlaylists(accountId)
      .then((list) => {
        setPlaylistsByAccount((prev) => ({
          ...prev,
          [accountId]: list.filter((p) => p.editable !== false),
        }));
      })
      .catch(() => {
        // Do not cache failed fetches as empty so retrying/reselecting recovers
      });
  };

  const handleCreateSyncModeChange = (next: SyncMode) => {
    setSyncMode(next);
    if (next === 'BIDIRECTIONAL' && extraSourceSlots.length > 0) {
      setExtraSourceSlots([]);
      onNotify(
        t(
          '双向同步仅支持 1 ↔ 1，已自动清空附加源歌单',
          'Bidirectional sync only supports 1 ↔ 1; extra source playlists were cleared',
        ),
      );
    }
  };

  const addExtraSourceSlot = () => {
    if (syncMode === 'BIDIRECTIONAL' || targets.length > 1 || extraSourceSlots.length >= 9) return;
    setExtraSourceSlots((prev) => [
      ...prev,
      { key: `extra-src-${Date.now()}-${prev.length}`, accountId: '', playlistId: '' },
    ]);
  };

  const updateExtraSourceSlot = (key: string, patch: Partial<ExtraSourceSlot>) => {
    setExtraSourceSlots((prev) => prev.map((s) => (s.key === key ? { ...s, ...patch } : s)));
    if (patch.accountId) {
      ensureSourcePlaylists(patch.accountId);
    }
  };

  const removeExtraSourceSlot = (key: string) => {
    setExtraSourceSlots((prev) => prev.filter((s) => s.key !== key));
  };

  const handleEditSyncModeChange = (next: SyncMode) => {
    setEditSyncMode(next);
    if (next === 'BIDIRECTIONAL' && editExtraSourceSlots.length > 0) {
      setEditExtraSourceSlots([]);
      onNotify(
        t(
          '双向同步仅支持 1 ↔ 1，已自动清空附加源歌单',
          'Bidirectional sync only supports 1 ↔ 1; extra source playlists were cleared',
        ),
      );
    }
  };

  const addEditExtraSourceSlot = () => {
    if (editSyncMode === 'BIDIRECTIONAL' || editExtraSourceSlots.length >= 9) return;
    setEditExtraSourceSlots((prev) => [
      ...prev,
      {
        key: `edit-extra-${Date.now()}-${prev.length}`,
        accountId: '',
        playlistId: '',
        playlistName: '',
      },
    ]);
  };

  const updateEditExtraSourceSlot = (key: string, patch: Partial<ExtraSourceSlot>) => {
    setEditExtraSourceSlots((prev) => prev.map((s) => (s.key === key ? { ...s, ...patch } : s)));
    if (patch.accountId) {
      ensureSourcePlaylists(patch.accountId);
    }
  };

  const removeEditExtraSourceSlot = (key: string) => {
    setEditExtraSourceSlots((prev) => prev.filter((s) => s.key !== key));
  };

  const updateTargetSlot = (key: string, patch: Partial<TargetSlot>) => {
    setTargets((prev) => prev.map((t) => (t.key === key ? { ...t, ...patch } : t)));
    if (patch.accountId) {
      ensureTargetPlaylists(patch.accountId);
    }
  };

  const addTargetSlot = () => {
    setTargets((prev) => [
      ...prev,
      { key: `target-${Date.now()}-${prev.length}`, accountId: '', playlistId: '' },
    ]);
  };

  const removeTargetSlot = (key: string) => {
    setTargets((prev) => (prev.length > 1 ? prev.filter((t) => t.key !== key) : prev));
  };

  const handleQuickCreatePlaylist = async (slot: TargetSlot) => {
    if (!slot.accountId) {
      onNotify(t('请先选择目标平台账号', 'Please select a target platform account first'), true);
      return;
    }
    const srcName = sourcePlaylists.find((p) => p.id === sourcePlaylistId)?.name;
    const defaultName = srcName || name.trim() || t('Tunesync 同步歌单', 'Tunesync Synced Playlist');
    const playlistName = window.prompt(
      t('请输入新建目标歌单的名称：', 'Enter a name for the new target playlist:'),
      defaultName,
    );
    if (!playlistName?.trim()) return;

    setCreatingPlaylistKey(slot.key);
    try {
      const created = await api.createPlaylist(slot.accountId, {
        name: playlistName.trim(),
        description: 'Synced by Tunesync',
        isPublic: false,
      });
      setPlaylistsByAccount((prev) => ({
        ...prev,
        [slot.accountId]: [created, ...(prev[slot.accountId] ?? [])],
      }));
      updateTargetSlot(slot.key, { playlistId: created.id });
      onNotify(
        t(
          `已新建目标歌单「${created.name}」并自动选中`,
          `Created and selected target playlist "${created.name}"`,
        ),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setCreatingPlaylistKey(null);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const validTargets = targets.filter((slot) => slot.accountId && slot.playlistId.trim());
    if (validTargets.length === 0) {
      onNotify(
        t(
          '请至少填写一个完整的目标平台与目标歌单 ID',
          'Please fill in at least one complete target account and playlist ID',
        ),
        true,
      );
      return;
    }

    if (
      syncMode !== 'BIDIRECTIONAL' &&
      extraSourceSlots.some((s) => !s.accountId || !s.playlistId.trim())
    ) {
      onNotify(
        t(
          '请完整填写所有附加源歌单的账号与歌单 ID，或先移除空白项',
          'Please complete all extra source accounts and playlist IDs, or remove empty slots',
        ),
        true,
      );
      return;
    }

    const activeExtraSources = syncMode === 'BIDIRECTIONAL' ? [] : extraSourceSlots;
    const allSources = [
      { accountId: sourceAccountId, playlistId: sourcePlaylistId },
      ...activeExtraSources.map((s) => ({ accountId: s.accountId, playlistId: s.playlistId })),
    ];

    for (const src of allSources) {
      const srcAcc = accounts.find((a) => a.id === src.accountId);
      const normSrcId = normalizePlaylistInput(srcAcc?.platform, src.playlistId);
      for (const slot of validTargets) {
        const dstAcc = accounts.find((a) => a.id === slot.accountId);
        const normDstId = normalizePlaylistInput(dstAcc?.platform, slot.playlistId);
        if (slot.accountId === src.accountId && normSrcId && normSrcId === normDstId) {
          onNotify(
            t(
              '源歌单与目标歌单不能完全相同，请更换目标账号或目标歌单',
              'Source and target playlists cannot be identical; please choose another account or playlist',
            ),
            true,
          );
          return;
        }
      }
    }

    const extraSourcesPayload: RuleSourceInput[] = activeExtraSources
      .filter((s) => s.accountId && s.playlistId.trim())
      .map((s) => {
        const pls = sourcePlaylistsByAccount[s.accountId] ?? [];
        const trimmedId = s.playlistId.trim();
        const matched = pls.find((p) => p.id === trimmedId);
        return {
          accountId: s.accountId,
          playlistId: trimmedId,
          playlistName: matched?.name ?? s.playlistName ?? null,
        };
      });

    setSubmitting(true);
    try {
      const srcName = sourcePlaylists.find((p) => p.id === sourcePlaylistId)?.name;
      for (const slot of validTargets) {
        const dstPlaylists = playlistsByAccount[slot.accountId] ?? [];
        const dstName = dstPlaylists.find((p) => p.id === slot.playlistId)?.name;
        const dstAcc = accounts.find((a) => a.id === slot.accountId);
        const autoSourceLabel =
          extraSourcesPayload.length > 0
            ? t(
                `${srcName ?? sourcePlaylistId} 等 ${1 + extraSourcesPayload.length} 源`,
                `${srcName ?? sourcePlaylistId} + ${extraSourcesPayload.length} more`,
              )
            : srcName ?? sourcePlaylistId;
        const ruleName =
          validTargets.length === 1 && name.trim()
            ? name.trim()
            : name.trim()
              ? `${name.trim()} (${dstAcc?.displayName ?? dstName ?? slot.playlistId})`
              : `${autoSourceLabel} → ${dstName ?? slot.playlistId}`;

        await api.createRule({
          name: ruleName,
          sourceAccountId,
          sourcePlaylistId: sourcePlaylistId.trim(),
          sourcePlaylistName: srcName,
          extraSources: extraSourcesPayload.length > 0 ? extraSourcesPayload : undefined,
          targetAccountId: slot.accountId,
          targetPlaylistId: slot.playlistId.trim(),
          targetPlaylistName: dstName,
          syncMode,
          versionPolicy,
          pollIntervalMinutes,
          enabled: true,
        });
      }

      setName('');
      setSourcePlaylistId('');
      setExtraSourceSlots([]);
      setTargets([{ key: `target-${Date.now()}`, accountId: '', playlistId: '' }]);
      userToggledCreateRef.current = true;
      setCreateOpen(false);
      await onRefresh();
      onNotify(
        validTargets.length > 1
          ? t(
              `已创建 ${validTargets.length} 条多平台联动同步规则`,
              `Created ${validTargets.length} multi-platform sync rules`,
            )
          : extraSourcesPayload.length > 0
            ? t(
                `已创建多源聚合规则（${1 + extraSourcesPayload.length} → 1）`,
                `Created multi-source aggregation rule (${1 + extraSourcesPayload.length} → 1)`,
              )
            : t('同步规则创建成功', 'Sync rule created'),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  };

  const openEditModal = (rule: SyncRuleDto) => {
    setEditingRule(rule);
    setEditTab('basic');
    setEditName(rule.name);
    setEditEnabled(rule.enabled);
    setEditSyncMode(rule.syncMode);
    setEditVersionPolicy(rule.versionPolicy);
    setEditPollInterval(rule.pollIntervalMinutes);
    setEditNotes(rule.notes ?? '');
    setEditSourceAccountId(rule.sourceAccountId);
    setEditSourcePlaylistId(rule.sourcePlaylistId);
    setEditSourcePlaylistName(rule.sourcePlaylistName ?? '');
    const initialExtras: ExtraSourceSlot[] = (rule.extraSources ?? []).map((src, i) => ({
      key: `edit-extra-${Date.now()}-${i}`,
      accountId: src.accountId,
      playlistId: src.playlistId,
      playlistName: src.playlistName ?? '',
    }));
    setEditExtraSourceSlots(initialExtras);
    for (const src of initialExtras) {
      if (src.accountId) ensureSourcePlaylists(src.accountId);
    }
    setEditTargetAccountId(rule.targetAccountId);
    setEditTargetPlaylistId(rule.targetPlaylistId);
    setEditTargetPlaylistName(rule.targetPlaylistName ?? '');
    setEditSkipInstrumental(Boolean(rule.skipInstrumental));
    setEditSkipRemix(Boolean(rule.skipRemix));
    setEditExcludeKeywords(rule.excludeKeywords ?? '');
    setEditDeleteCircuitRatio(rule.deleteCircuitRatio ?? 30);
    setEditNotFoundRetryDays(rule.notFoundRetryDays ?? 7);
    setEditResetMappingsOnEndpointChange(true);
  };

  const handleSwapEditEndpoints = () => {
    setEditSourceAccountId(editTargetAccountId);
    setEditSourcePlaylistId(editTargetPlaylistId);
    setEditSourcePlaylistName(editTargetPlaylistName);
    setEditTargetAccountId(editSourceAccountId);
    setEditTargetPlaylistId(editSourcePlaylistId);
    setEditTargetPlaylistName(editSourcePlaylistName);
  };

  const handleCreateEditTargetPlaylist = async () => {
    if (!editTargetAccountId) {
      onNotify(t('请先选择目标平台账号', 'Please select a target platform account first'), true);
      return;
    }
    const defaultName =
      editSourcePlaylistName.trim() ||
      editName.trim() ||
      t('Tunesync 同步歌单', 'Tunesync Synced Playlist');
    const playlistName = window.prompt(
      t('请输入新建目标歌单的名称：', 'Enter a name for the new target playlist:'),
      defaultName,
    );
    if (!playlistName?.trim()) return;

    setEditCreatingTargetPlaylist(true);
    try {
      const created = await api.createPlaylist(editTargetAccountId, {
        name: playlistName.trim(),
        description: 'Synced by Tunesync',
        isPublic: false,
      });
      setEditTargetPlaylists((prev) => [created, ...prev]);
      setEditTargetPlaylistId(created.id);
      setEditTargetPlaylistName(created.name);
      onNotify(
        t(
          `已新建目标歌单「${created.name}」并自动选中`,
          `Created and selected target playlist "${created.name}"`,
        ),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setEditCreatingTargetPlaylist(false);
    }
  };

  const handleResetRuleState = async (mode: 'unmatched' | 'snapshots' | 'all') => {
    if (!editingRule) return;
    const confirmMessages: Record<'unmatched' | 'snapshots' | 'all', string> = {
      unmatched: t(
        '确定重置本规则的未找到、待审核及已忽略记录吗？已成功同步的曲目不受影响，下次同步将重新搜索匹配这些曲目。',
        'Reset not-found, pending review, and ignored mappings for this rule? Already synced tracks are unaffected and these tracks will be re-searched on the next sync.',
      ),
      snapshots: t(
        '确定重建本规则的源/目标基准快照吗？不会删除歌单里的歌曲，下次同步将重新记录当前两端曲目状态。',
        'Rebuild source/target baseline snapshots for this rule? No playlist tracks will be deleted; the next sync will record the current state of both sides.',
      ),
      all: t(
        '确定清空本规则的全部曲目映射与快照吗？不会删除任何歌单里的歌曲，下次同步将全量重新对账。',
        'Clear all track mappings and snapshots for this rule? No playlist tracks will be deleted; the next sync will run a full reconciliation.',
      ),
    };
    if (!confirm(confirmMessages[mode])) return;

    setResettingStateMode(mode);
    try {
      const res = await api.resetRuleState(editingRule.id, mode);
      const summary =
        mode === 'snapshots'
          ? t(
              `已清理 ${res.deletedSnapshots} 份基准快照`,
              `Cleared ${res.deletedSnapshots} baseline snapshot(s)`,
            )
          : t(
              `已清理 ${res.deletedMappings} 条映射记录${
                res.deletedSnapshots > 0 ? `、${res.deletedSnapshots} 份快照` : ''
              }`,
              `Cleared ${res.deletedMappings} mapping(s)${
                res.deletedSnapshots > 0 ? ` and ${res.deletedSnapshots} snapshot(s)` : ''
              }`,
            );
      await onRefresh();
      onNotify(
        t(`${summary}，下次同步生效`, `${summary}. Changes will take effect on the next sync.`),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setResettingStateMode(null);
    }
  };

  const handleCloneRule = (rule: SyncRuleDto) => {
    setName(t(`${rule.name} (副本)`, `${rule.name} (Copy)`));
    setSourceAccountId(rule.sourceAccountId);
    setSourcePlaylistId(rule.sourcePlaylistId);
    if (rule.extraSources && rule.extraSources.length > 0 && rule.syncMode !== 'BIDIRECTIONAL') {
      const clonedExtras: ExtraSourceSlot[] = rule.extraSources.map((src, i) => ({
        key: `extra-clone-${Date.now()}-${i}`,
        accountId: src.accountId,
        playlistId: src.playlistId,
        playlistName: src.playlistName ?? undefined,
      }));
      setExtraSourceSlots(clonedExtras);
      for (const src of clonedExtras) {
        if (src.accountId) ensureSourcePlaylists(src.accountId);
      }
    } else {
      setExtraSourceSlots([]);
    }
    setTargets([
      {
        key: `target-clone-${Date.now()}`,
        accountId: rule.targetAccountId,
        playlistId: rule.targetPlaylistId,
      },
    ]);
    ensureTargetPlaylists(rule.targetAccountId);
    setSyncMode(rule.syncMode);
    setVersionPolicy(rule.versionPolicy);
    setPollIntervalMinutes(rule.pollIntervalMinutes);
    onNotify(
      t(
        `已将「${rule.name}」配置填充至新建表单，请修改目标或源歌单后创建`,
        `Loaded "${rule.name}" into the create form. Update the source or target playlist before creating.`,
      ),
    );
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRule) return;

    const trimmedSrcPl = editSourcePlaylistId.trim();
    const trimmedDstPl = editTargetPlaylistId.trim();
    if (!editSourceAccountId || !trimmedSrcPl || !editTargetAccountId || !trimmedDstPl) {
      onNotify(
        t(
          '请完整填写源账号、源歌单 ID 与目标账号、目标歌单 ID',
          'Please fill in source account, source playlist ID, target account, and target playlist ID',
        ),
        true,
      );
      return;
    }

    const activeEditExtras = editSyncMode === 'BIDIRECTIONAL' ? [] : editExtraSourceSlots;
    if (activeEditExtras.some((s) => !s.accountId || !s.playlistId.trim())) {
      onNotify(
        t(
          '请完整填写所有附加源歌单的账号与歌单 ID，或先移除空白项',
          'Please complete all extra source accounts and playlist IDs, or remove empty slots',
        ),
        true,
      );
      return;
    }

    const editDstAcc = accounts.find((a) => a.id === editTargetAccountId);
    const normDstPl = normalizePlaylistInput(editDstAcc?.platform, trimmedDstPl);
    const allEditSources = [
      { accountId: editSourceAccountId, playlistId: trimmedSrcPl },
      ...activeEditExtras.map((s) => ({ accountId: s.accountId, playlistId: s.playlistId.trim() })),
    ];
    for (const src of allEditSources) {
      const srcAcc = accounts.find((a) => a.id === src.accountId);
      const normSrcPl = normalizePlaylistInput(srcAcc?.platform, src.playlistId);
      if (src.accountId === editTargetAccountId && normSrcPl && normSrcPl === normDstPl) {
        onNotify(
          t(
            '源歌单与目标歌单不能完全相同，请更换账号或歌单',
            'Source and target playlists cannot be identical; please choose another account or playlist',
          ),
          true,
        );
        return;
      }
    }

    const editExtraSourcesPayload: RuleSourceInput[] = activeEditExtras
      .filter((s) => s.accountId && s.playlistId.trim())
      .map((s) => {
        const pls = sourcePlaylistsByAccount[s.accountId] ?? [];
        const trimmedId = s.playlistId.trim();
        const matched = pls.find((p) => p.id === trimmedId);
        return {
          accountId: s.accountId,
          playlistId: trimmedId,
          playlistName: s.playlistName?.trim() || matched?.name || null,
        };
      });

    const prevExtraSig = (editingRule.extraSources ?? [])
      .map((s) => `${s.accountId}:${s.playlistId.trim()}`)
      .join('|');
    const nextExtraSig = editExtraSourcesPayload
      .map((s) => `${s.accountId}:${s.playlistId.trim()}`)
      .join('|');

    const endpointsChanged =
      editSourceAccountId !== editingRule.sourceAccountId ||
      editTargetAccountId !== editingRule.targetAccountId ||
      trimmedSrcPl !== editingRule.sourcePlaylistId.trim() ||
      trimmedDstPl !== editingRule.targetPlaylistId.trim() ||
      prevExtraSig !== nextExtraSig;

    setSavingEdit(true);
    try {
      await api.updateRule(editingRule.id, {
        name: editName.trim() || editingRule.name,
        enabled: editEnabled,
        sourceAccountId: editSourceAccountId,
        sourcePlaylistId: trimmedSrcPl,
        sourcePlaylistName: editSourcePlaylistName.trim() || null,
        extraSources: editExtraSourcesPayload,
        targetAccountId: editTargetAccountId,
        targetPlaylistId: trimmedDstPl,
        targetPlaylistName: editTargetPlaylistName.trim() || null,
        syncMode: editSyncMode,
        versionPolicy: editVersionPolicy,
        pollIntervalMinutes: Math.min(Math.max(Number(editPollInterval) || 30, 5), 1440),
        notes: editNotes.trim() || null,
        skipInstrumental: editSkipInstrumental,
        skipRemix: editSkipRemix,
        excludeKeywords: editExcludeKeywords.trim() || null,
        deleteCircuitRatio: Math.min(Math.max(Number(editDeleteCircuitRatio) || 30, 10), 100),
        notFoundRetryDays: Math.min(Math.max(Number(editNotFoundRetryDays) || 7, 1), 90),
        resetMappingsOnEndpointChange: endpointsChanged
          ? editResetMappingsOnEndpointChange
          : undefined,
      });
      await onRefresh();
      setEditingRule(null);
      onNotify(
        endpointsChanged
          ? t(
              '同步规则已更新，并已自动重置旧歌单快照以防误删',
              'Sync rule updated; old playlist snapshots were reset automatically to prevent accidental deletions',
            )
          : t('同步规则已更新', 'Sync rule updated'),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDryRun = async (ruleId: string) => {
    setDryRunLoadingId(ruleId);
    try {
      const res = await api.dryRunRule(ruleId, 30);
      setDryRunResult(res);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setDryRunLoadingId(null);
    }
  };

  const handleRetryRuleNotFound = async (rule: SyncRuleDto) => {
    setRetryingNotFoundRuleId(rule.id);
    try {
      const res = await api.retryRuleNotFound(rule.id, {
        triggerLibraryScan: isLocalMediaPlatform(rule.targetPlatform),
      });
      await onRefresh();
      onNotify(res.message);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setRetryingNotFoundRuleId(null);
    }
  };

  const handleOpenDiff = async (ruleId: string, keepTab = false) => {
    setDiffLoadingId(ruleId);
    try {
      const res = await api.getRuleDiff(ruleId);
      setDiffResult(res);
      if (!keepTab) {
        const dupCount =
          (res.duplicateInTarget?.length ?? 0) + (res.duplicateInSource?.length ?? 0);
        setDiffTab(
          res.onlyInSource.length > 0
            ? 'onlyInSource'
            : res.onlyInTarget.length > 0
              ? 'onlyInTarget'
              : dupCount > 0
                ? 'duplicates'
                : 'onlyInSource',
        );
        setDiffSearch('');
      }
      setSelectedSourceIds([]);
      setSelectedTargetIds([]);
      setSelectedDupKeys([]);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setDiffLoadingId(null);
    }
  };

  const handleResyncMissing = async (
    mode: 'restore_mapped' | 'reset_and_resync',
    sourceTrackIds?: string[],
  ) => {
    if (!diffResult) return;
    const targetIds =
      sourceTrackIds && sourceTrackIds.length > 0
        ? sourceTrackIds
        : selectedSourceIds.length > 0
          ? selectedSourceIds
          : undefined;
    if (
      mode === 'reset_and_resync' &&
      !confirm(
        targetIds
          ? t(
              `确定清除所选 ${targetIds.length} 首曲目的旧映射并立即重新搜索匹配同步吗？`,
              `Clear old mappings for ${targetIds.length} selected track(s) and immediately re-search and sync?`,
            )
          : t(
              '确定清除全部缺失曲目的旧映射并立即重新搜索匹配同步吗？',
              'Clear old mappings for all missing tracks and immediately re-search and sync?',
            ),
      )
    ) {
      return;
    }
    setResyncingMissingMode(mode);
    try {
      const res = await api.resyncMissingDiffTracks(diffResult.ruleId, {
        mode,
        sourceTrackIds: targetIds,
      });
      if (mode === 'reset_and_resync') {
        const rid = diffResult.ruleId;
        setDiffResult(null);
        await onRefresh();
        onNotify(res.message);
        onSyncRule(rid);
      } else {
        await handleOpenDiff(diffResult.ruleId, true);
        onNotify(res.message);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setResyncingMissingMode(null);
    }
  };

  const handleRemoveDiffTracks = async (
    side: 'SOURCE' | 'TARGET',
    trackIds: string[],
    hasSameIdDuplicate = false,
    busyKey = 'batch',
    keepOne = false,
  ) => {
    if (!diffResult || trackIds.length === 0) return;
    const sideLabel =
      side === 'SOURCE' ? t('源歌单', 'source playlist') : t('目标歌单', 'target playlist');
    const confirmText = keepOne
      ? t(
          `确定对${sideLabel}中这 ${trackIds.length} 首同 ID 重复曲目执行去重吗？（将移除多余副本并安全保留 1 首）`,
          `Deduplicate these ${trackIds.length} same-ID duplicate track(s) in the ${sideLabel}? (Extra copies will be removed while safely keeping 1 copy.)`,
        )
      : t(
          `确定从${sideLabel}中移除这 ${trackIds.length} 首曲目吗？（不会删除你的资料库原曲）${
            hasSameIdDuplicate
              ? '\n\n⚠️ 注意：所选条目中包含「同 ID 重复项」，建议点击单行「去重」以保留 1 首。'
              : ''
          }`,
          `Remove these ${trackIds.length} track(s) from the ${sideLabel}? (Your library tracks will not be deleted.)${
            hasSameIdDuplicate
              ? '\n\nWarning: Selection includes same-ID duplicates. Consider clicking "Dedup" on individual rows to keep 1 copy.'
              : ''
          }`,
        );
    if (!confirm(confirmText)) {
      return;
    }
    setRemovingDiffKey(busyKey);
    try {
      const res = await api.removeDiffTracks(diffResult.ruleId, { side, trackIds, keepOne });
      await handleOpenDiff(diffResult.ruleId, true);
      onNotify(res.message);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setRemovingDiffKey(null);
    }
  };

  const handleDeduplicateItems = async (
    side: 'SOURCE' | 'TARGET',
    items: RuleDiffDuplicateItem[],
    busyKey: string,
  ) => {
    if (!diffResult || items.length === 0) return;
    const sameIdIds = [
      ...new Set(items.filter((x) => x.sameTrackIdDuplicate).map((x) => x.track.trackId)),
    ];
    const diffIdIds = [
      ...new Set(items.filter((x) => !x.sameTrackIdDuplicate).map((x) => x.track.trackId)),
    ];
    const allIds = [...new Set([...sameIdIds, ...diffIdIds])];
    if (allIds.length === 0) return;

    const sideLabel =
      side === 'SOURCE' ? t('源歌单', 'source playlist') : t('目标歌单', 'target playlist');
    let confirmText = '';
    if (sameIdIds.length > 0 && diffIdIds.length === 0) {
      confirmText = t(
        `确定对${sideLabel}中这 ${sameIdIds.length} 首同 ID 重复曲目执行去重吗？（将移除多余条目并安全保留 1 首）`,
        `Deduplicate these ${sameIdIds.length} same-ID duplicate track(s) in the ${sideLabel}? (Extra entries will be removed while safely keeping 1 copy.)`,
      );
    } else if (diffIdIds.length > 0 && sameIdIds.length === 0) {
      confirmText = t(
        `确定对${sideLabel}中这 ${diffIdIds.length} 条重复/多版本副本执行去重吗？（将移除所选多余副本，保留本侧主版本，不会删除你的资料库原曲）`,
        `Deduplicate these ${diffIdIds.length} duplicate/alternate edition track(s) in the ${sideLabel}? (Selected extra copies will be removed while keeping the primary version; library tracks are not deleted.)`,
      );
    } else {
      confirmText = t(
        `确定对${sideLabel}中这 ${allIds.length} 条重复副本执行去重吗？\n\n` +
          `• 同 ID 重复（${sameIdIds.length} 首）：安全保留 1 首\n` +
          `• 多版本 / 不同专辑副本（${diffIdIds.length} 首）：移除所选副本，保留本侧主版本`,
        `Deduplicate these ${allIds.length} duplicate item(s) in the ${sideLabel}?\n\n` +
          `• Same-ID duplicates (${sameIdIds.length}): safely keep 1 copy\n` +
          `• Alternate editions (${diffIdIds.length}): remove selected copies and keep the primary version`,
      );
    }

    if (!confirm(confirmText)) {
      return;
    }

    setRemovingDiffKey(busyKey);
    try {
      const res = await api.removeDiffTracks(diffResult.ruleId, {
        side,
        trackIds: allIds,
        keepOne: diffIdIds.length === 0,
        keepOneTrackIds: sameIdIds.length > 0 ? sameIdIds : undefined,
      });
      setSelectedDupKeys([]);
      await handleOpenDiff(diffResult.ruleId, true);
      onNotify(res.message);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setRemovingDiffKey(null);
    }
  };

  const openCopyModal = (sourceSide: 'SOURCE' | 'TARGET', tracks: CanonicalTrack[]) => {
    if (!diffResult || tracks.length === 0) return;
    const defaultAccId =
      sourceSide === 'TARGET' ? diffResult.targetAccountId : diffResult.sourceAccountId;
    setCopyModalPayload({ ruleId: diffResult.ruleId, sourceSide, tracks });
    setCopyDestAccountId(defaultAccId);
    setCopyDestPlaylistId('');
    setCopyRemoveAfter(false);
  };

  const handleCreateCopyDestPlaylist = async () => {
    if (!copyDestAccountId) {
      onNotify(t('请先选择目标平台账号', 'Please select a target platform account first'), true);
      return;
    }
    const defaultName = diffResult
      ? t(`${diffResult.ruleName} - 备用/多版本`, `${diffResult.ruleName} - Backup / Alternates`)
      : t('Tunesync 转存歌单', 'Tunesync Copied Playlist');
    const playlistName = window.prompt(
      t('请输入新建目标歌单的名称：', 'Enter a name for the new target playlist:'),
      defaultName,
    );
    if (!playlistName?.trim()) return;

    setCopyCreatingPlaylist(true);
    try {
      const created = await api.createPlaylist(copyDestAccountId, {
        name: playlistName.trim(),
        description: 'Copied by Tunesync',
        isPublic: false,
      });
      setCopyDestPlaylists((prev) => [created, ...prev]);
      setCopyDestPlaylistId(created.id);
      onNotify(
        t(
          `已新建歌单「${created.name}」并自动选中`,
          `Created and selected playlist "${created.name}"`,
        ),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setCopyCreatingPlaylist(false);
    }
  };

  const handleCopyOnlyInTargetToSource = async (tracks: CanonicalTrack[], busyKey = 'batch') => {
    if (!diffResult || tracks.length === 0) return;
    const isMultiSource = (diffResult.sources?.length ?? 1) > 1;
    const srcLabel = isMultiSource
      ? t('主源歌单', 'primary source playlist')
      : t('源歌单', 'source playlist');
    const srcAcc = accounts.find((a) => a.id === diffResult.sourceAccountId);
    if (isPublicOnlyAccount(srcAcc)) {
      const pName = srcAcc
        ? getPlatformLabel(srcAcc.platform, isEn)
        : t('当前平台', 'this platform');
      onNotify(
        t(
          `${srcLabel}账号为 ${pName}「公开歌单只读模式」，无法写入歌单。请先在「账号授权」使用完整读写模式绑定 ${pName}。`,
          `The ${srcLabel} account is in ${pName} "Public Read-Only Mode" and cannot write to playlists. Please connect ${pName} with full read/write access in Accounts first.`,
        ),
        true,
      );
      return;
    }
    const crossHint =
      diffResult.sourcePlatform !== diffResult.targetPlatform
        ? t(
            '（跨平台将自动搜索匹配对应曲目后写入）',
            ' (Cross-platform tracks will be matched automatically before adding.)',
          )
        : '';
    if (
      !confirm(
        t(
          `确定将这 ${tracks.length} 首曲目批量转存到${srcLabel}「${diffResult.sourcePlaylistName}」吗？${crossHint}`,
          `Copy these ${tracks.length} track(s) to the ${srcLabel} "${diffResult.sourcePlaylistName}"?${crossHint}`,
        ),
      )
    ) {
      return;
    }
    setCopyingToSourceKey(busyKey);
    try {
      const res = await api.copyDiffTracks(diffResult.ruleId, {
        sourceSide: 'TARGET',
        tracks,
        destAccountId: diffResult.sourceAccountId,
        destPlaylistId: diffResult.sourcePlaylistId,
        removeAfterCopy: false,
      });
      await handleOpenDiff(diffResult.ruleId, true);
      onNotify(res.message);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setCopyingToSourceKey(null);
    }
  };

  const handleConfirmCopyToPlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!copyModalPayload) return;
    if (!copyDestAccountId || !copyDestPlaylistId.trim()) {
      onNotify(
        t('请选择转存目标账号与歌单', 'Please select a destination account and playlist'),
        true,
      );
      return;
    }
    setCopySubmitting(true);
    try {
      const res = await api.copyDiffTracks(copyModalPayload.ruleId, {
        sourceSide: copyModalPayload.sourceSide,
        tracks: copyModalPayload.tracks,
        destAccountId: copyDestAccountId,
        destPlaylistId: copyDestPlaylistId.trim(),
        removeAfterCopy: copyRemoveAfter,
      });
      const rid = copyModalPayload.ruleId;
      const shouldRefreshDiff = copyRemoveAfter && res.removedFromOriginCount > 0;
      setCopyModalPayload(null);
      if (shouldRefreshDiff) {
        await handleOpenDiff(rid, true);
      }
      onNotify(res.message);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setCopySubmitting(false);
    }
  };

  const handleExportDiffMarkdown = (diff: RuleDiffDto) => {
    const isMultiSource = (diff.sources?.length ?? 1) > 1;
    const sourceLine = isMultiSource
      ? t(
          `- 多源汇聚（${diff.sources!.length} 个来源：${diff.sources!
            .map((s) => s.playlistName || s.playlistId)
            .join(' + ')}）：合并去重后 ${diff.sourceCount} 首${
            (diff.crossSourceDedupCount ?? 0) > 0
              ? `（跨源去重 ${diff.crossSourceDedupCount} 首）`
              : ''
          }`,
          `- Multi-source aggregation (${diff.sources!.length} sources: ${diff.sources!
            .map((s) => s.playlistName || s.playlistId)
            .join(' + ')}): ${diff.sourceCount} track(s) after merging${
            (diff.crossSourceDedupCount ?? 0) > 0
              ? ` (${diff.crossSourceDedupCount} cross-source duplicates removed)`
              : ''
          }`,
        )
      : t(
          `- 源歌单（${diff.sourcePlaylistName}）：${diff.sourceCount} 首`,
          `- Source playlist (${diff.sourcePlaylistName}): ${diff.sourceCount} track(s)`,
        );

    const md = [
      t(`# 歌单差异对比：${diff.ruleName}`, `# Playlist Diff Report: ${diff.ruleName}`),
      '',
      sourceLine,
      t(
        `- 目标歌单（${diff.targetPlaylistName}）：${diff.targetCount} 首`,
        `- Target playlist (${diff.targetPlaylistName}): ${diff.targetCount} track(s)`,
      ),
      t(`- 两端共有：${diff.matchedCount} 首`, `- Matched on both sides: ${diff.matchedCount}`),
      t(
        `- 仅源歌单有：${diff.onlyInSource.length} 首`,
        `- Only in source: ${diff.onlyInSource.length}`,
      ),
      t(
        `- 仅目标歌单有：${diff.onlyInTarget.length} 首`,
        `- Only in target: ${diff.onlyInTarget.length}`,
      ),
      '',
      t(
        `## 仅源歌单有（${diff.onlyInSource.length}）`,
        `## Only in Source (${diff.onlyInSource.length})`,
      ),
      '',
      t('| 歌名 | 歌手 | 专辑 | 状态 | 说明 |', '| Title | Artists | Album | Status | Notes |'),
      '| :--- | :--- | :--- | :--- | :--- |',
      ...diff.onlyInSource.map(
        (item) =>
          `| ${item.track.title.replace(/\|/g, '\\|')} | ${item.track.artists
            .join(' / ')
            .replace(/\|/g, '\\|')} | ${(item.track.album ?? '').replace(/\|/g, '\\|')} | ${
            item.mappingStatus ?? 'UNSYNCED'
          } | ${(item.note ?? item.matchReason ?? '').replace(/\|/g, '\\|')} |`,
      ),
      '',
      t(
        `## 仅目标歌单有（${diff.onlyInTarget.length}）`,
        `## Only in Target (${diff.onlyInTarget.length})`,
      ),
      '',
      t('| 歌名 | 歌手 | 专辑 | 说明 |', '| Title | Artists | Album | Notes |'),
      '| :--- | :--- | :--- | :--- |',
      ...diff.onlyInTarget.map(
        (item) =>
          `| ${item.track.title.replace(/\|/g, '\\|')} | ${item.track.artists
            .join(' / ')
            .replace(/\|/g, '\\|')} | ${(item.track.album ?? '').replace(/\|/g, '\\|')} | ${(
            item.note ??
            item.matchReason ??
            ''
          ).replace(/\|/g, '\\|')} |`,
      ),
    ].join('\n');

    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tunesync-diff-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleToggle = async (rule: SyncRuleDto) => {
    try {
      await api.updateRule(rule.id, { enabled: !rule.enabled });
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleDelete = async (rule: SyncRuleDto) => {
    if (
      !confirm(
        t(`确定删除同步规则「${rule.name}」？`, `Delete sync rule "${rule.name}"?`),
      )
    )
      return;
    try {
      await api.deleteRule(rule.id);
      await onRefresh();
      onNotify(t(`已删除规则 ${rule.name}`, `Deleted rule "${rule.name}"`));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const enabledCount = rules.filter((r) => r.enabled).length;
  const selectedSourceAcc = accounts.find((a) => a.id === sourceAccountId);
  const normSourcePlId = normalizePlaylistInput(selectedSourceAcc?.platform, sourcePlaylistId);
  const activeCreateSources = [
    { accountId: sourceAccountId, normId: normSourcePlId },
    ...(syncMode === 'BIDIRECTIONAL'
      ? []
      : extraSourceSlots.map((s) => {
          const acc = accounts.find((a) => a.id === s.accountId);
          return {
            accountId: s.accountId,
            normId: normalizePlaylistInput(acc?.platform, s.playlistId),
          };
        })),
  ];
  const hasSelfSyncTarget = activeCreateSources.some(
    (src) =>
      Boolean(src.accountId && src.normId) &&
      targets.some((t) => {
        if (t.accountId !== src.accountId) return false;
        const dstAcc = accounts.find((a) => a.id === t.accountId);
        return normalizePlaylistInput(dstAcc?.platform, t.playlistId) === src.normId;
      }),
  );
  const isSourceReadOnlyBidirectional =
    syncMode === 'BIDIRECTIONAL' && isPublicOnlyAccount(selectedSourceAcc);
  const hasReadOnlyTarget = targets.some((t) =>
    isPublicOnlyAccount(accounts.find((a) => a.id === t.accountId)),
  );
  const hasAppleDeleteSide =
    (syncMode === 'MIRROR' || syncMode === 'BIDIRECTIONAL') &&
    (targets.some((t) => accounts.find((a) => a.id === t.accountId)?.platform === 'apple_music') ||
      (syncMode === 'BIDIRECTIONAL' && selectedSourceAcc?.platform === 'apple_music'));

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('同步规则', 'Sync Rules')}
        description={t(
          '支持单向只增（APPEND_ONLY）、主从镜像（MIRROR）与三方快照双向同步（BIDIRECTIONAL），并支持 1→N 多目标扇出及 N→1 多源聚合自动跨源去重。',
          'Supports Append Only (APPEND_ONLY), Mirror (MIRROR), and 3-way snapshot Bidirectional (BIDIRECTIONAL) sync, plus 1→N multi-target fan-out and N→1 multi-source aggregation with automatic deduplication.',
        )}
        actions={
          rules.length > 0 ? (
            <div className="flex items-center gap-2 flex-wrap">
              <Pill tone="neutral" mono>
                {t(`已启用 ${enabledCount} / ${rules.length}`, `Active ${enabledCount} / ${rules.length}`)}
              </Pill>
              {rules.length > 1 && (
                <Button
                  variant="secondary"
                  size="sm"
                  loading={syncingAll}
                  onClick={onSyncAllRules}
                >
                  {!syncingAll && <Play className="size-3.5 text-blue-600 dark:text-blue-400" />}
                  {syncingAll ? t('批量同步中...', 'Syncing all...') : t('一键同步全部', 'Sync All')}
                </Button>
              )}
              <Button
                type="button"
                variant={createOpen ? 'secondary' : 'primary'}
                size="sm"
                onClick={toggleCreateForm}
              >
                {createOpen ? (
                  <>
                    <ChevronUp className="size-3.5" />
                    {t('收起新建表单', 'Hide Form')}
                  </>
                ) : (
                  <>
                    <Plus className="size-3.5" />
                    {t('新建同步规则', 'New Sync Rule')}
                  </>
                )}
              </Button>
            </div>
          ) : undefined
        }
      />

      {/* Create Rule Form (collapsed by default when rules already exist) */}
      <form onSubmit={handleCreate}>
        <Card>
          <div
            role={rules.length > 0 ? 'button' : undefined}
            tabIndex={rules.length > 0 ? 0 : undefined}
            onClick={rules.length > 0 ? toggleCreateForm : undefined}
            onKeyDown={
              rules.length > 0
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      toggleCreateForm();
                    }
                  }
                : undefined
            }
            aria-expanded={createOpen}
            className={cn(
              'px-5 py-4 flex items-center justify-between gap-4',
              createOpen ? 'rounded-t-[11px]' : 'rounded-[11px]',
              rules.length > 0 &&
                'cursor-pointer select-none hover:bg-slate-50/80 dark:hover:bg-zinc-800/40 transition-colors',
            )}
          >
            <div className="min-w-0 space-y-0.5">
              <h2 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100">
                {t('新建歌单同步规则', 'New Playlist Sync Rule')}
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                {t(
                  '先选择同步模式，再配置来源与目标歌单，支持快捷新建目标歌单及 Live / Studio 版本偏好。',
                  'Choose a sync mode, configure source and target playlists, and set your Live / Studio version preference.',
                )}
              </p>
            </div>
            <div className="flex items-center gap-2.5 shrink-0 min-h-6">
              {createOpen && <SyncModeBadge mode={syncMode} />}
              {rules.length > 0 && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-zinc-400">
                  {createOpen ? (
                    <>
                      {t('收起', 'Collapse')}
                      <ChevronUp className="size-4" />
                    </>
                  ) : (
                    <>
                      {t('展开配置', 'Expand')}
                      <ChevronDown className="size-4" />
                    </>
                  )}
                </span>
              )}
            </div>
          </div>

          {createOpen && (
          <div className="border-t border-slate-200 dark:border-zinc-800">
          <CardBody className="space-y-5">
            {/* Step 1: Sync Mode Selector */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="size-5 rounded-md bg-slate-200 dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 text-[11px] font-medium font-mono inline-grid place-items-center shrink-0">
                    1
                  </span>
                  <span className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                    {t('选择同步模式', 'Select Sync Mode')}
                  </span>
                </div>
                <span className="text-xs text-slate-500 dark:text-zinc-400">
                  {t('决定歌单的同步方向与删曲策略', 'Controls sync direction and track removal behavior')}
                </span>
              </div>

              {renderSyncModeCards(syncMode, handleCreateSyncModeChange)}
            </div>

            {/* Step 2 & 3: Source & Target Playlists */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
              {/* Source / Peer A Panel (supports N -> 1 multi-source aggregation) */}
              <div className="space-y-3">
                <div className="rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 p-4 space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="size-5 rounded-md bg-slate-200 dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 text-[11px] font-medium font-mono inline-grid place-items-center shrink-0">
                        2
                      </span>
                      <span className="text-sm font-medium text-slate-900 dark:text-zinc-100 truncate">
                        {syncMode === 'BIDIRECTIONAL'
                          ? t('歌单 A（双向端点）', 'Playlist A (Bidirectional Peer)')
                          : extraSourceSlots.length > 0
                            ? t('主源歌单 #1', 'Primary Source #1')
                            : t('源歌单（主库）', 'Source Playlist')}
                      </span>
                    </div>
                    <span className="text-xs text-slate-500 dark:text-zinc-400 shrink-0">
                      {syncMode === 'BIDIRECTIONAL'
                        ? t('双向读写', 'Read / Write')
                        : t('只读来源', 'Read-only Source')}
                    </span>
                  </div>

                  <FormField
                    label={
                      syncMode === 'BIDIRECTIONAL'
                        ? t('端点 A 平台账号', 'Peer A Account')
                        : t('源平台账号', 'Source Account')
                    }
                    htmlFor="rule-source-account"
                  >
                    <Select
                      id="rule-source-account"
                      value={sourceAccountId}
                      onChange={(e) => {
                        setSourceAccountId(e.target.value);
                        setSourcePlaylistId('');
                      }}
                      required
                      options={buildAccountSelectOptions(
                        syncMode === 'BIDIRECTIONAL'
                          ? t('请选择端点 A 账号...', 'Select Peer A account...')
                          : t('请选择源账号...', 'Select source account...'),
                      )}
                    />
                  </FormField>

                  {sourcePlaylists.length > 0 && (
                    <FormField
                      label={t('选择账号歌单', 'Select Playlist')}
                      htmlFor="rule-source-playlist-select"
                    >
                      <Select
                        id="rule-source-playlist-select"
                        value={sourcePlaylistId}
                        onChange={(e) => setSourcePlaylistId(e.target.value)}
                      >
                        <option value="">
                          {t('从列表选择或下方手填 ID...', 'Choose from list or enter ID below...')}
                        </option>
                        {sourcePlaylists.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}{' '}
                            {p.trackCount !== undefined
                              ? t(`(${p.trackCount} 首)`, `(${p.trackCount} tracks)`)
                              : ''}
                          </option>
                        ))}
                      </Select>
                    </FormField>
                  )}

                  <FormField
                    label={t('歌单 ID / 公开歌单链接', 'Playlist ID / Public URL')}
                    htmlFor="rule-source-playlist-id"
                  >
                    <Input
                      id="rule-source-playlist-id"
                      mono
                      value={sourcePlaylistId}
                      onChange={(e) => setSourcePlaylistId(e.target.value)}
                      required
                      placeholder={t(
                        '粘贴歌单 ID 或 QQ 音乐 / 网易云 / YouTube Music / Deezer / Tidal / Qobuz 歌单链接',
                        'Paste playlist ID or QQ Music / NetEase / YouTube Music / Deezer / Tidal / Qobuz playlist URL',
                      )}
                    />
                  </FormField>
                </div>

                {/* Extra Sources (N -> 1 Aggregation) */}
                {syncMode !== 'BIDIRECTIONAL' &&
                  extraSourceSlots.map((slot, idx) => {
                    const slotAcc = accounts.find((a) => a.id === slot.accountId);
                    const isPublicOnly = isPublicOnlyAccount(slotAcc);
                    const slotPlaylists = sourcePlaylistsByAccount[slot.accountId] ?? [];

                    return (
                      <div
                        key={slot.key}
                        className="rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 p-4 space-y-3.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="size-5 rounded-md bg-blue-100 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 text-[11px] font-medium font-mono inline-grid place-items-center shrink-0">
                              +{idx + 1}
                            </span>
                            <span className="text-sm font-medium text-slate-900 dark:text-zinc-100 truncate">
                              {t(`附加源歌单 #${idx + 2}`, `Extra Source #${idx + 2}`)}
                            </span>
                            {slotAcc && <PlatformBadge platform={slotAcc.platform} />}
                          </div>
                          <Button
                            variant="ghost"
                            size="xs"
                            iconOnly
                            onClick={() => removeExtraSourceSlot(slot.key)}
                            aria-label={t('移除附加源歌单', 'Remove extra source playlist')}
                            title={t('移除该附加源歌单', 'Remove this extra source playlist')}
                          >
                            <X className="size-3.5" />
                          </Button>
                        </div>

                        <FormField
                          label={t('附加源平台账号', 'Extra Source Account')}
                          htmlFor={`extra-src-acc-${slot.key}`}
                        >
                          <Select
                            id={`extra-src-acc-${slot.key}`}
                            value={slot.accountId}
                            onChange={(e) =>
                              updateExtraSourceSlot(slot.key, {
                                accountId: e.target.value,
                                playlistId: '',
                                playlistName: undefined,
                              })
                            }
                            required
                            options={buildAccountSelectOptions(
                              t('请选择附加源账号...', 'Select extra source account...'),
                            )}
                          />
                        </FormField>

                        {!isPublicOnly && slotPlaylists.length > 0 && (
                          <FormField
                            label={t('选择账号歌单', 'Select Playlist')}
                            htmlFor={`extra-src-pl-${slot.key}`}
                          >
                            <Select
                              id={`extra-src-pl-${slot.key}`}
                              value={slot.playlistId}
                              onChange={(e) => {
                                const plId = e.target.value;
                                const matched = slotPlaylists.find((p) => p.id === plId);
                                updateExtraSourceSlot(slot.key, {
                                  playlistId: plId,
                                  playlistName: matched?.name,
                                });
                              }}
                            >
                              <option value="">
                                {t('从列表选择或下方手填 ID...', 'Choose from list or enter ID below...')}
                              </option>
                              {slotPlaylists.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name}
                                  {p.trackCount !== undefined
                                    ? t(` (${p.trackCount} 首)`, ` (${p.trackCount} tracks)`)
                                    : ''}
                                </option>
                              ))}
                            </Select>
                          </FormField>
                        )}

                        <FormField
                          label={
                            isPublicOnly
                              ? t('公开歌单链接 / ID', 'Public Playlist URL / ID')
                              : t('歌单 ID / 公开歌单链接', 'Playlist ID / Public URL')
                          }
                          htmlFor={`extra-src-pl-id-${slot.key}`}
                          help={
                            isPublicOnly
                              ? t(
                                  '公开歌单只读模式：直接粘贴公开歌单链接或 ID 即可读取曲目。',
                                  'Public read-only mode: paste any public playlist URL or ID to read tracks.',
                                )
                              : undefined
                          }
                        >
                          <Input
                            id={`extra-src-pl-id-${slot.key}`}
                            mono
                            value={slot.playlistId}
                            onChange={(e) =>
                              updateExtraSourceSlot(slot.key, { playlistId: e.target.value })
                            }
                            required
                            placeholder={
                              isPublicOnly
                                ? t('粘贴公开歌单链接或歌单 ID', 'Paste public playlist URL or ID')
                                : t('粘贴歌单 ID 或公开歌单链接', 'Paste playlist ID or public URL')
                            }
                          />
                        </FormField>
                      </div>
                    );
                  })}

                {syncMode !== 'BIDIRECTIONAL' && extraSourceSlots.length > 0 && (
                  <div className="rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 px-3.5 py-2.5 flex items-start gap-2 text-xs text-blue-800 dark:text-blue-200 leading-relaxed">
                    <Layers className="size-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                    <span>
                      {t(
                        `多源聚合（${1 + extraSourceSlots.length} → 1）：自动跨源去重后汇聚写入同一个目标总歌单`,
                        `Multi-source aggregation (${1 + extraSourceSlots.length} → 1): deduplicates across sources and writes into a single target playlist`,
                      )}
                    </span>
                  </div>
                )}

                {syncMode !== 'BIDIRECTIONAL' ? (
                  <div className="space-y-1.5">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={targets.length > 1 || extraSourceSlots.length >= 9}
                      onClick={addExtraSourceSlot}
                      className="w-full"
                    >
                      <Plus className="size-3.5" />
                      {t('添加更多源歌单（多源聚合 N→1）', 'Add Another Source (Aggregation N→1)')}
                    </Button>
                    {targets.length > 1 && (
                      <p className="text-[11.5px] text-slate-500 dark:text-zinc-400 px-1">
                        {t(
                          `多目标扇出（1→${targets.length}）与多源聚合（N→1）不可同时启用，请先保留 1 个目标歌单。`,
                          `Multi-target fan-out (1→${targets.length}) and multi-source aggregation (N→1) cannot be combined; keep only 1 target playlist first.`,
                        )}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-[11.5px] text-slate-500 dark:text-zinc-400 px-1">
                    {t(
                      '双向同步仅支持 1 ↔ 1 对等同步，不支持多源聚合。',
                      'Bidirectional sync only supports 1 ↔ 1 pairing and does not support multi-source aggregation.',
                    )}
                  </p>
                )}
              </div>

              {/* Targets / Peer B Panel (supports 1 -> N multi-platform fan-out!) */}
              <div className="space-y-3">
                {targets.map((slot, idx) => {
                  const slotPlaylists = playlistsByAccount[slot.accountId] ?? [];
                  const isCreating = creatingPlaylistKey === slot.key;

                  return (
                    <div
                      key={slot.key}
                      className="rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 p-4 space-y-3.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="size-5 rounded-md bg-slate-200 dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 text-[11px] font-medium font-mono inline-grid place-items-center shrink-0">
                            {idx + 3}
                          </span>
                          <span className="text-sm font-medium text-slate-900 dark:text-zinc-100 truncate">
                            {syncMode === 'BIDIRECTIONAL'
                              ? t('歌单 B（双向端点）', 'Playlist B (Bidirectional Peer)')
                              : extraSourceSlots.length > 0
                                ? t('目标总歌单（汇聚写入）', 'Combined Target Playlist')
                                : t('目标歌单', 'Target Playlist')}
                            {targets.length > 1 ? ` #${idx + 1}` : ''}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {slot.accountId && (
                            <Button
                              variant="ghost"
                              size="xs"
                              loading={isCreating}
                              onClick={() => handleQuickCreatePlaylist(slot)}
                              className="text-blue-600 dark:text-blue-400"
                            >
                              {!isCreating && <FolderPlus className="size-3.5" />}
                              {t('新建歌单', 'New Playlist')}
                            </Button>
                          )}
                          {targets.length > 1 && (
                            <Button
                              variant="ghost"
                              size="xs"
                              iconOnly
                              onClick={() => removeTargetSlot(slot.key)}
                              aria-label={t('移除该目标', 'Remove this target')}
                            >
                              <X className="size-3.5" />
                            </Button>
                          )}
                        </div>
                      </div>

                      <FormField
                        label={
                          syncMode === 'BIDIRECTIONAL'
                            ? t('端点 B 平台账号', 'Peer B Account')
                            : t('目标平台账号', 'Target Account')
                        }
                        htmlFor={`target-acc-${slot.key}`}
                      >
                        <Select
                          id={`target-acc-${slot.key}`}
                          value={slot.accountId}
                          onChange={(e) =>
                            updateTargetSlot(slot.key, {
                              accountId: e.target.value,
                              playlistId: '',
                            })
                          }
                          required
                          options={buildAccountSelectOptions(
                            syncMode === 'BIDIRECTIONAL'
                              ? t('请选择端点 B 账号...', 'Select Peer B account...')
                              : t('请选择目标账号...', 'Select target account...'),
                          )}
                        />
                      </FormField>

                      {slotPlaylists.length > 0 && (
                        <FormField
                          label={
                            syncMode === 'BIDIRECTIONAL'
                              ? t('选择可编辑歌单', 'Select Editable Playlist')
                              : t('选择可编辑目标歌单', 'Select Editable Target Playlist')
                          }
                          htmlFor={`target-pl-${slot.key}`}
                        >
                          <Select
                            id={`target-pl-${slot.key}`}
                            value={slot.playlistId}
                            onChange={(e) =>
                              updateTargetSlot(slot.key, { playlistId: e.target.value })
                            }
                          >
                            <option value="">{t('请选择歌单...', 'Select a playlist...')}</option>
                            {slotPlaylists.map((p) => {
                              const isSameAsSource = activeCreateSources.some(
                                (src) =>
                                  Boolean(src.accountId && src.normId) &&
                                  slot.accountId === src.accountId &&
                                  p.id === src.normId,
                              );
                              return (
                                <option key={p.id} value={p.id} disabled={isSameAsSource}>
                                  {p.name}
                                  {p.trackCount !== undefined
                                    ? t(` (${p.trackCount} 首)`, ` (${p.trackCount} tracks)`)
                                    : ''}
                                  {isSameAsSource
                                    ? t('（与源歌单相同）', ' (Same as source)')
                                    : ''}
                                </option>
                              );
                            })}
                          </Select>
                        </FormField>
                      )}

                      <FormField
                        label={
                          syncMode === 'BIDIRECTIONAL'
                            ? t('歌单 ID', 'Playlist ID')
                            : t('目标歌单 ID', 'Target Playlist ID')
                        }
                        htmlFor={`target-pl-id-${slot.key}`}
                      >
                        <Input
                          id={`target-pl-id-${slot.key}`}
                          mono
                          value={slot.playlistId}
                          onChange={(e) =>
                            updateTargetSlot(slot.key, { playlistId: e.target.value })
                          }
                          required
                          placeholder={t(
                            'Spotify Playlist ID 或 Apple Music p.xxxxxx',
                            'Spotify Playlist ID or Apple Music p.xxxxxx',
                          )}
                        />
                      </FormField>
                    </div>
                  );
                })}

                {extraSourceSlots.length === 0 ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={addTargetSlot}
                    className="w-full"
                  >
                    <Plus className="size-3.5" />
                    {syncMode === 'BIDIRECTIONAL'
                      ? t(
                          '添加更多双向端点（批量创建多条双向规则）',
                          'Add Another Bidirectional Peer (Batch Create)',
                        )
                      : t('添加更多目标平台（一对多同步）', 'Add Another Target (1-to-N Fan-out)')}
                  </Button>
                ) : (
                  <p className="text-[11.5px] text-slate-500 dark:text-zinc-400 px-1">
                    {t(
                      '多源聚合（N→1）模式固定汇聚写入同一个目标总歌单。',
                      'Multi-source aggregation (N→1) always writes into a single combined target playlist.',
                    )}
                  </p>
                )}
              </div>
            </div>

            {hasSelfSyncTarget && (
              <AlertBanner
                tone="error"
                title={t('源歌单与目标歌单完全相同', 'Source and target playlists are identical')}
                description={t(
                  '不能将同一个账号的同一个歌单同步给自己，请更换目标平台账号或选择其他目标歌单。',
                  'A playlist cannot be synced to itself on the same account. Please choose another account or target playlist.',
                )}
              />
            )}

            {isSourceReadOnlyBidirectional && (
              <AlertBanner
                tone="warning"
                title={t(
                  '双向同步需要源账号具备写入权限',
                  'Bidirectional sync requires write access on the source account',
                )}
                description={t(
                  `当前选中的源账号为 ${selectedSourceAcc ? getPlatformLabel(selectedSourceAcc.platform, isEn) : '当前平台'}「公开歌单只读模式」，无法将目标歌单的歌曲反向写回。请先在「账号授权」切换为完整读写模式，或改用单向/镜像模式。`,
                  `The selected source account uses ${selectedSourceAcc ? getPlatformLabel(selectedSourceAcc.platform, isEn) : 'this platform'} "Public Read-Only Mode" and cannot write tracks back from the target. Switch to full read/write auth in Accounts, or use Append Only / Mirror mode.`,
                )}
              />
            )}

            {hasReadOnlyTarget && (
              <AlertBanner
                tone="warning"
                title={t(
                  '目标账号为公开歌单只读模式',
                  'Target account is in public read-only mode',
                )}
                description={t(
                  '公开歌单只读模式仅支持读取，无法写入目标歌单。如需写入，请在「账号授权」改用 Cookie 或 Access Token 完整读写模式。',
                  'Public read-only mode cannot write to target playlists. Switch to Cookie or Access Token full read/write mode in Accounts.',
                )}
              />
            )}

            {hasAppleDeleteSide && (
              <AlertBanner
                tone="info"
                title={t('Apple Music 删曲说明', 'Apple Music Track Removal Note')}
                description={t(
                  'Apple Music 歌单删曲将通过网页版内部接口仅从当前歌单移除对应曲目（不会删除资料库原曲），请确保使用浏览器 Web Token 模式。',
                  'Removing tracks from Apple Music playlists uses the web API to remove entries only from the playlist (not your library). Make sure Web Token auth is used.',
                )}
              />
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
              <FormField
                label={t('规则名称（可选）', 'Rule Name (Optional)')}
                htmlFor="rule-name"
                help={t(
                  '留空时将自动使用源歌单与目标歌单名称组合。',
                  'Defaults to a combination of source and target playlist names if left blank.',
                )}
              >
                <Input
                  id="rule-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t('例如：华语最爱', 'e.g. Daily Favorites')}
                />
              </FormField>

              <FormField
                label={t('版本偏好策略 (Live / Studio)', 'Version Policy (Live / Studio)')}
                htmlFor="rule-version-policy"
                help={versionPolicyLabels[versionPolicy].desc}
              >
                <Select
                  id="rule-version-policy"
                  value={versionPolicy}
                  onChange={(e) => setVersionPolicy(e.target.value as VersionPolicy)}
                >
                  {(Object.keys(VERSION_POLICY_LABELS) as VersionPolicy[]).map((k) => (
                    <option key={k} value={k}>
                      {getVersionPolicyLabel(k, isEn)}
                    </option>
                  ))}
                </Select>
              </FormField>

              <FormField
                label={t('后台轮询周期（分钟）', 'Polling Interval (Minutes)')}
                htmlFor="rule-poll-interval"
                help={t(
                  '范围 5–1440 分钟，按周期扫描歌单增量变化。',
                  'Range 5-1440 minutes. Scans playlists periodically for incremental changes.',
                )}
              >
                <Input
                  id="rule-poll-interval"
                  type="number"
                  mono
                  min={5}
                  max={1440}
                  value={pollIntervalMinutes}
                  onChange={(e) => setPollIntervalMinutes(Number(e.target.value))}
                />
              </FormField>
            </div>
          </CardBody>

          <CardFooter>
            <Button type="submit" variant="primary" loading={submitting} disabled={hasSelfSyncTarget}>
              {!submitting && <Plus className="size-4" />}
              {submitting
                ? t('创建中...', 'Creating...')
                : targets.length > 1
                  ? t(`批量创建 ${targets.length} 条规则`, `Create ${targets.length} Rules`)
                  : extraSourceSlots.length > 0 && syncMode !== 'BIDIRECTIONAL'
                    ? t(
                        `创建多源聚合规则 (${1 + extraSourceSlots.length}→1)`,
                        `Create Aggregation Rule (${1 + extraSourceSlots.length}→1)`,
                      )
                    : t('创建同步规则', 'Create Sync Rule')}
            </Button>
          </CardFooter>
          </div>
          )}
        </Card>
      </form>

      {/* Configured Rules List */}
      {rules.length === 0 ? (
        <EmptyState
          icon={<ListMusic className="size-5" />}
          title={t('尚未创建同步规则', 'No sync rules yet')}
          description={t(
            '连接源平台与目标平台账号后，可在上方表单创建歌单同步规则。',
            'Connect your source and target accounts, then create your first playlist sync rule above.',
          )}
        />
      ) : (
        <Card>
          <CardHeader
            title={t('已配置规则', 'Configured Rules')}
            description={t(
              '支持编辑模式与策略、启停定时轮询、试运行预览、立即同步及运行中随时停止。',
              'Edit modes and policies, toggle scheduled polling, run dry-run previews, sync now, or stop in-progress runs.',
            )}
            action={
              <Pill tone="neutral" mono>
                {t(`${rules.length} 条`, `${rules.length} rules`)}
              </Pill>
            }
          />

          <div className="divide-y divide-slate-200 dark:divide-zinc-800">
            {rules.map((rule) => {
              const isDryRunning = dryRunLoadingId === rule.id;
              const isDiffLoading = diffLoadingId === rule.id;
              const isRetryingNotFound = retryingNotFoundRuleId === rule.id;
              const isSyncing = busyRuleId === rule.id || Boolean(rule.isRunning);
              const isMultiSource = (rule.sources?.length ?? 1) > 1;
              const uniqueSourcePlatforms = isMultiSource
                ? [...new Set(rule.sources!.map((s) => s.platform))]
                : [rule.sourcePlatform];
              const hasCounts =
                rule.sourceTrackCount != null && rule.targetTrackCount != null;
              const countGap = hasCounts
                ? rule.sourceTrackCount! - rule.targetTrackCount!
                : null;

              return (
                <div
                  key={rule.id}
                  className="px-4 py-4 sm:px-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between hover:bg-slate-50 dark:hover:bg-zinc-800/50"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium text-slate-900 dark:text-zinc-100 truncate">
                        {rule.name}
                      </span>
                      {isMultiSource ? (
                        <>
                          <span className="inline-flex items-center gap-1 flex-wrap">
                            {uniqueSourcePlatforms.map((platform) => (
                              <PlatformBadge key={platform} platform={platform} />
                            ))}
                          </span>
                          <Pill tone="info" mono>
                            {t(
                              `多源聚合 · ${rule.sources!.length}→1`,
                              `Multi-source · ${rule.sources!.length}→1`,
                            )}
                          </Pill>
                        </>
                      ) : (
                        <PlatformBadge platform={rule.sourcePlatform} />
                      )}
                      <span className="inline-flex items-center gap-1.5 shrink-0">
                        {rule.syncMode === 'BIDIRECTIONAL' ? (
                          <ArrowLeftRight
                            className="size-3.5 text-blue-600 dark:text-blue-400 shrink-0"
                            aria-hidden="true"
                          />
                        ) : (
                          <ArrowRight
                            className="size-3.5 text-slate-400 dark:text-zinc-500 shrink-0"
                            aria-hidden="true"
                          />
                        )}
                        <PlatformBadge platform={rule.targetPlatform} />
                      </span>
                      <SyncModeBadge mode={rule.syncMode} />
                      <Pill tone="info">{getVersionPolicyLabel(rule.versionPolicy, isEn)}</Pill>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-zinc-400">
                      {isMultiSource ? (
                        <span
                          className="min-w-0 truncate max-w-2xl"
                          title={rule.sources!
                            .map((s) => s.playlistName || s.playlistId)
                            .join(' + ')}
                        >
                          {t(`多源汇聚（${rule.sources!.length} 个）：`, `Sources (${rule.sources!.length}): `)}
                          <span className="font-mono text-slate-700 dark:text-zinc-200">
                            {rule.sources!
                              .map((s) => s.playlistName || s.playlistId)
                              .join(' + ')}
                          </span>
                          {rule.sourceTrackCount != null && (
                            <span className="ml-1 font-mono text-slate-900 dark:text-zinc-100 font-medium">
                              {t(`(合并 ${rule.sourceTrackCount} 首)`, `(${rule.sourceTrackCount} merged)`)}
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="min-w-0 truncate">
                          {t('源歌单：', 'Source: ')}
                          <span className="font-mono text-slate-700 dark:text-zinc-200">
                            {rule.sourcePlaylistName || rule.sourcePlaylistId}
                          </span>
                          {rule.sourceTrackCount != null && (
                            <span className="ml-1 font-mono text-slate-900 dark:text-zinc-100 font-medium">
                              {t(`(${rule.sourceTrackCount} 首)`, `(${rule.sourceTrackCount} tracks)`)}
                            </span>
                          )}
                        </span>
                      )}
                      <span className="min-w-0 truncate">
                        {t('目标歌单：', 'Target: ')}
                        <span className="font-mono text-slate-700 dark:text-zinc-200">
                          {rule.targetPlaylistName || rule.targetPlaylistId}
                        </span>
                        {rule.targetTrackCount != null && (
                          <span className="ml-1 font-mono text-slate-900 dark:text-zinc-100 font-medium">
                            {t(`(${rule.targetTrackCount} 首)`, `(${rule.targetTrackCount} tracks)`)}
                          </span>
                        )}
                      </span>
                      {hasCounts && (
                        <Pill tone={countGap === 0 ? 'success' : 'warning'} mono>
                          {countGap === 0
                            ? t('曲目数一致', 'In Sync')
                            : countGap! > 0
                              ? t(`源多 ${countGap} 首`, `Source +${countGap}`)
                              : t(`目标多 ${Math.abs(countGap!)} 首`, `Target +${Math.abs(countGap!)}`)}
                        </Pill>
                      )}
                      <span className="font-mono whitespace-nowrap">
                        {t(
                          `每 ${rule.pollIntervalMinutes} 分钟轮询`,
                          `Every ${rule.pollIntervalMinutes}m`,
                        )}
                      </span>
                      {rule.skipInstrumental && (
                        <Pill tone="neutral">{t('跳过伴奏', 'Skip Instrumental')}</Pill>
                      )}
                      {rule.skipRemix && (
                        <Pill tone="neutral">{t('跳过 Remix', 'Skip Remix')}</Pill>
                      )}
                      {rule.excludeKeywords?.trim() && (
                        <Pill tone="neutral">{t('关键词过滤', 'Keyword Filter')}</Pill>
                      )}
                      {(rule.syncMode === 'MIRROR' || rule.syncMode === 'BIDIRECTIONAL') &&
                        rule.deleteCircuitRatio != null &&
                        rule.deleteCircuitRatio !== 30 && (
                          <Pill tone="neutral" mono>
                            {t(`熔断 ${rule.deleteCircuitRatio}%`, `Breaker ${rule.deleteCircuitRatio}%`)}
                          </Pill>
                        )}
                    </div>
                    {rule.notes?.trim() && (
                      <div className="text-xs text-slate-400 dark:text-zinc-500 truncate max-w-2xl">
                        {t('备注：', 'Notes: ')}
                        {rule.notes}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 flex-wrap shrink-0">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={rule.enabled}
                      onClick={() => handleToggle(rule)}
                      className={cn(
                        'inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40',
                        rule.enabled
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-950'
                          : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100',
                      )}
                      title={
                        rule.enabled
                          ? t('点击暂停定时轮询', 'Click to pause scheduled polling')
                          : t('点击启用定时轮询', 'Click to enable scheduled polling')
                      }
                    >
                      <span
                        className={cn(
                          'size-1.5 rounded-full shrink-0',
                          rule.enabled ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-zinc-500',
                        )}
                        aria-hidden="true"
                      />
                      {rule.enabled ? t('定时已启用', 'Schedule On') : t('定时已暂停', 'Paused')}
                    </button>

                    <Button
                      variant="secondary"
                      size="sm"
                      loading={isDiffLoading}
                      onClick={() => handleOpenDiff(rule.id)}
                    >
                      {!isDiffLoading && <GitCompareArrows className="size-3.5" />}
                      {isDiffLoading ? t('拉取中...', 'Loading...') : t('对比差异', 'Diff')}
                    </Button>

                    <Button
                      variant="secondary"
                      size="sm"
                      loading={isDryRunning}
                      onClick={() => handleDryRun(rule.id)}
                    >
                      {!isDryRunning && <Eye className="size-3.5" />}
                      {isDryRunning ? t('预览中...', 'Previewing...') : t('试运行预览', 'Dry Run')}
                    </Button>

                    <Button
                      variant="secondary"
                      size="sm"
                      loading={isRetryingNotFound}
                      disabled={isSyncing || isRetryingNotFound}
                      onClick={() => handleRetryRuleNotFound(rule)}
                      title={
                        isLocalMediaPlatform(rule.targetPlatform)
                          ? t(
                              '触发本地媒体库扫描、跳过重试冷却并立即回补缺失曲目',
                              'Trigger local library scan, bypass retry cooldown, and backfill missing tracks now',
                            )
                          : t(
                              '跳过重试冷却期并立即重新匹配缺失曲目',
                              'Bypass retry cooldown and re-match missing tracks now',
                            )
                      }
                    >
                      {!isRetryingNotFound && (
                        <RotateCcw className="size-3.5 text-sky-600 dark:text-sky-400" />
                      )}
                      {isRetryingNotFound ? t('回补中...', 'Retrying...') : t('回补缺曲', 'Backfill')}
                    </Button>

                    {isSyncing ? (
                      <Button
                        variant="danger-soft"
                        size="sm"
                        onClick={() => onCancelSyncRule(rule.id)}
                      >
                        <Square className="size-3 fill-current" />
                        {t('停止同步', 'Stop Sync')}
                      </Button>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => onSyncRule(rule.id)}
                      >
                        <Play className="size-3.5 text-blue-600 dark:text-blue-400" />
                        {t('立即同步', 'Sync Now')}
                      </Button>
                    )}

                    <Button
                      variant="ghost"
                      size="sm"
                      iconOnly
                      onClick={() => handleCloneRule(rule)}
                      aria-label={t(`复制规则 ${rule.name}`, `Duplicate rule ${rule.name}`)}
                      title={t('复制为新规则', 'Duplicate as new rule')}
                    >
                      <Copy className="size-3.5" />
                    </Button>

                    <Button
                      variant="ghost"
                      size="sm"
                      iconOnly
                      onClick={() => openEditModal(rule)}
                      aria-label={t(`编辑规则 ${rule.name}`, `Edit rule ${rule.name}`)}
                      title={t('编辑规则', 'Edit rule')}
                    >
                      <Pencil className="size-3.5" />
                    </Button>

                    <Button
                      variant="ghost"
                      size="sm"
                      iconOnly
                      onClick={() => handleDelete(rule)}
                      aria-label={t(`删除规则 ${rule.name}`, `Delete rule ${rule.name}`)}
                      title={t('删除规则', 'Delete rule')}
                      className="text-slate-400 dark:text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Edit Rule Modal */}
      {(() => {
        const editSrcAcc = accounts.find((a) => a.id === editSourceAccountId);
        const editDstAcc = accounts.find((a) => a.id === editTargetAccountId);
        const editNormSrcPl = normalizePlaylistInput(editSrcAcc?.platform, editSourcePlaylistId);
        const editNormDstPl = normalizePlaylistInput(editDstAcc?.platform, editTargetPlaylistId);
        const activeEditExtras = editSyncMode === 'BIDIRECTIONAL' ? [] : editExtraSourceSlots;
        const allEditNormalizedSources = [
          { accountId: editSourceAccountId, normId: editNormSrcPl },
          ...activeEditExtras.map((s) => {
            const acc = accounts.find((a) => a.id === s.accountId);
            return {
              accountId: s.accountId,
              normId: normalizePlaylistInput(acc?.platform, s.playlistId),
            };
          }),
        ];
        const editHasSelfSync = Boolean(
          editTargetAccountId &&
            editNormDstPl &&
            allEditNormalizedSources.some(
              (src) =>
                Boolean(src.accountId && src.normId) &&
                src.accountId === editTargetAccountId &&
                src.normId === editNormDstPl,
            ),
        );
        const prevExtraSig = (editingRule?.extraSources ?? [])
          .map((s) => `${s.accountId}:${s.playlistId.trim()}`)
          .join('|');
        const nextExtraSig = activeEditExtras
          .filter((s) => s.accountId && s.playlistId.trim())
          .map((s) => `${s.accountId}:${s.playlistId.trim()}`)
          .join('|');
        const editEndpointsChanged = Boolean(
          editingRule &&
            (editSourceAccountId !== editingRule.sourceAccountId ||
              editTargetAccountId !== editingRule.targetAccountId ||
              editSourcePlaylistId.trim() !== editingRule.sourcePlaylistId.trim() ||
              editTargetPlaylistId.trim() !== editingRule.targetPlaylistId.trim() ||
              prevExtraSig !== nextExtraSig),
        );
        const editSourcePlatforms = [
          ...new Set(
            [
              editSrcAcc?.platform,
              ...activeEditExtras.map((s) => accounts.find((a) => a.id === s.accountId)?.platform),
            ].filter((p): p is NonNullable<typeof p> => Boolean(p)),
          ),
        ];
        const editSourceReadOnlyBi =
          editSyncMode === 'BIDIRECTIONAL' && isPublicOnlyAccount(editSrcAcc);
        const editHasAppleDelete =
          (editSyncMode === 'MIRROR' || editSyncMode === 'BIDIRECTIONAL') &&
          (editDstAcc?.platform === 'apple_music' ||
            (editSyncMode === 'BIDIRECTIONAL' && editSrcAcc?.platform === 'apple_music'));

        return (
          <Modal
            open={Boolean(editingRule)}
            onClose={() => setEditingRule(null)}
            size="xl"
            title={t('编辑同步规则', 'Edit Sync Rule')}
            description={
              editingRule
                ? t(
                    '编辑规则配置、源与目标歌单、曲目过滤条件、安全熔断参数及维护状态。',
                    'Edit rule settings, source/target playlists, track filters, safety circuit breaker parameters, and maintenance state.',
                  )
                : undefined
            }
            footer={
              <>
                <Button variant="secondary" onClick={() => setEditingRule(null)}>
                  {t('取消', 'Cancel')}
                </Button>
                <Button
                  type="submit"
                  form="edit-rule-form"
                  variant="primary"
                  loading={savingEdit}
                  disabled={editHasSelfSync}
                >
                  {savingEdit ? t('保存中...', 'Saving...') : t('保存修改', 'Save Changes')}
                </Button>
              </>
            }
          >
            <form id="edit-rule-form" onSubmit={handleSaveEdit} className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <SegmentedControl<'basic' | 'endpoints' | 'advanced'>
                  value={editTab}
                  onChange={setEditTab}
                  options={[
                    { value: 'basic', label: t('基础与策略', 'General & Policy') },
                    { value: 'endpoints', label: t('源与目标歌单', 'Source & Target') },
                    { value: 'advanced', label: t('过滤、安全与维护', 'Filters, Safety & Reset') },
                  ]}
                />
                {editingRule && (
                  <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
                    {editSourcePlatforms.map((platform) => (
                      <PlatformBadge key={platform} platform={platform} />
                    ))}
                    {activeEditExtras.length > 0 && (
                      <Pill tone="info" mono>
                        {t(
                          `多源聚合 · ${1 + activeEditExtras.length}→1`,
                          `Multi-source · ${1 + activeEditExtras.length}→1`,
                        )}
                      </Pill>
                    )}
                    {editSyncMode === 'BIDIRECTIONAL' ? (
                      <ArrowLeftRight className="size-3.5 text-blue-600 dark:text-blue-400" />
                    ) : (
                      <ArrowRight className="size-3.5 text-slate-400 dark:text-zinc-500" />
                    )}
                    {editDstAcc && <PlatformBadge platform={editDstAcc.platform} />}
                  </div>
                )}
              </div>

              {editHasSelfSync && (
                <AlertBanner
                  tone="error"
                  title={t('源歌单与目标歌单完全相同', 'Source and target playlists are identical')}
                  description={t(
                    '不能将同一个账号的同一个歌单同步给自己，请在「源与目标歌单」页签更换账号或歌单。',
                    'A playlist cannot be synced to itself on the same account. Change the account or playlist in the "Source & Target" tab.',
                  )}
                />
              )}

              {/* Tab 1: Basic & Strategy */}
              {editTab === 'basic' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
                    <div className="md:col-span-2">
                      <FormField label={t('规则名称', 'Rule Name')} htmlFor="edit-rule-name">
                        <Input
                          id="edit-rule-name"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          required
                          placeholder={t('例如：华语最爱', 'e.g. Daily Favorites')}
                        />
                      </FormField>
                    </div>

                    <FormField label={t('定时轮询开关', 'Scheduled Polling')} htmlFor="edit-rule-enabled">
                      <button
                        id="edit-rule-enabled"
                        type="button"
                        role="switch"
                        aria-checked={editEnabled}
                        onClick={() => setEditEnabled((v) => !v)}
                        className={cn(
                          'w-full h-9 px-3 rounded-lg border text-xs font-medium flex items-center justify-between transition-colors',
                          editEnabled
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-400'
                            : 'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-400',
                        )}
                      >
                        <span className="flex items-center gap-2">
                          <span
                            className={cn(
                              'size-2 rounded-full',
                              editEnabled ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-zinc-500',
                            )}
                          />
                          {editEnabled
                            ? t('已启用定时自动同步', 'Scheduled sync enabled')
                            : t('已暂停定时轮询', 'Scheduled sync paused')}
                        </span>
                        <span className="text-[11px] opacity-75">{t('点击切换', 'Toggle')}</span>
                      </button>
                    </FormField>
                  </div>

                  <div className="space-y-4">
                    <FormField label={t('同步模式', 'Sync Mode')}>
                      {renderSyncModeCards(editSyncMode, handleEditSyncModeChange)}
                    </FormField>

                    <FormField
                      label={t('版本偏好策略 (Live / Studio)', 'Version Policy (Live / Studio)')}
                      htmlFor="edit-rule-version-policy"
                      help={versionPolicyLabels[editVersionPolicy].desc}
                    >
                      <Select
                        id="edit-rule-version-policy"
                        value={editVersionPolicy}
                        onChange={(e) => setEditVersionPolicy(e.target.value as VersionPolicy)}
                      >
                        {(Object.keys(VERSION_POLICY_LABELS) as VersionPolicy[]).map((k) => (
                          <option key={k} value={k}>
                            {getVersionPolicyLabel(k, isEn)}
                          </option>
                        ))}
                      </Select>
                    </FormField>
                  </div>

                  {editSourceReadOnlyBi && (
                    <AlertBanner
                      tone="warning"
                      title={t(
                        '双向同步需要源账号具备写入权限',
                        'Bidirectional sync requires write access on the source account',
                      )}
                      description={t(
                        `当前源账号为 ${editSrcAcc ? getPlatformLabel(editSrcAcc.platform, isEn) : '当前平台'}公开只读模式，无法执行 B → A 反向写入。请在「账号授权」使用 Cookie 模式绑定或改用单向/镜像模式。`,
                        `The source account uses ${editSrcAcc ? getPlatformLabel(editSrcAcc.platform, isEn) : 'this platform'} public read-only mode and cannot write B → A. Connect with Cookie mode in Accounts or use Append Only / Mirror mode.`,
                      )}
                    />
                  )}

                  {editHasAppleDelete && (
                    <AlertBanner
                      tone="info"
                      title={t('Apple Music 删曲说明', 'Apple Music Track Removal Note')}
                      description={t(
                        '将通过 Apple Music 网页版接口仅从当前歌单移除曲目（不删除整个资料库），请确保使用浏览器 Web Token 模式。',
                        'Removes tracks only from this Apple Music playlist via the web API (your library stays untouched). Make sure Web Token auth is used.',
                      )}
                    />
                  )}

                  <FormField
                    label={t('后台轮询周期（分钟）', 'Polling Interval (Minutes)')}
                    htmlFor="edit-rule-poll"
                    help={t(
                      '范围 5–1440 分钟，按周期扫描歌单增量变化。',
                      'Range 5-1440 minutes. Scans playlists periodically for incremental changes.',
                    )}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="w-32">
                        <Input
                          id="edit-rule-poll"
                          type="number"
                          mono
                          min={5}
                          max={1440}
                          value={editPollInterval}
                          onChange={(e) => setEditPollInterval(Number(e.target.value))}
                        />
                      </div>
                      {[
                        { label: t('15 分钟', '15m'), value: 15 },
                        { label: t('30 分钟', '30m'), value: 30 },
                        { label: t('1 小时', '1h'), value: 60 },
                        { label: t('6 小时', '6h'), value: 360 },
                        { label: t('24 小时', '24h'), value: 1440 },
                      ].map((preset) => (
                        <button
                          key={preset.value}
                          type="button"
                          onClick={() => setEditPollInterval(preset.value)}
                          className={cn(
                            'h-8 px-2.5 rounded-md text-xs font-medium border transition-colors',
                            editPollInterval === preset.value
                              ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-300 dark:border-blue-800 text-blue-700 dark:text-blue-400'
                              : 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-400 hover:bg-slate-50 dark:hover:bg-zinc-800',
                          )}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </FormField>

                  <FormField
                    label={t('规则备注（可选）', 'Notes (Optional)')}
                    htmlFor="edit-rule-notes"
                    help={t(
                      '记录该歌单的同步用途、维护约定等，会显示在规则列表中。',
                      'Record the purpose or maintenance notes for this rule. Shown in the rules list.',
                    )}
                  >
                    <Textarea
                      id="edit-rule-notes"
                      rows={2}
                      value={editNotes}
                      onChange={(e) => setEditNotes(e.target.value)}
                      placeholder={t(
                        '例如：日常通勤主歌单，以 QQ 音乐为准，排除纯伴奏',
                        'e.g. Daily commute playlist, QQ Music as source of truth, skip instrumentals',
                      )}
                    />
                  </FormField>
                </div>
              )}

              {/* Tab 2: Source & Target Playlists */}
              {editTab === 'endpoints' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-slate-500 dark:text-zinc-400">
                      {t(
                        '可随时更换源/目标平台账号、歌单 ID、附加多源歌单或自定义显示名称。',
                        'Change source/target accounts, playlist IDs, extra source playlists, or custom display names anytime.',
                      )}
                    </span>
                    <Button
                      type="button"
                      variant="secondary"
                      size="xs"
                      disabled={activeEditExtras.length > 0}
                      title={
                        activeEditExtras.length > 0
                          ? t(
                              '多源聚合规则不支持直接互换源与目标',
                              'Multi-source aggregation rules cannot swap source and target directly',
                            )
                          : t('互换源与目标方向', 'Swap source and target direction')
                      }
                      onClick={handleSwapEditEndpoints}
                    >
                      <ArrowLeftRight className="size-3.5" />
                      {t('互换源与目标方向', 'Swap Direction')}
                    </Button>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                    {/* Edit Source Panel + Extra Sources */}
                    <div className="space-y-3">
                      <div className="rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 p-4 space-y-3.5">
                        <div className="flex items-center justify-between gap-2 min-h-7">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                              {activeEditExtras.length > 0
                                ? t('主源歌单 #1', 'Primary Source #1')
                                : t('源歌单', 'Source Playlist')}
                            </span>
                            {editSrcAcc && <PlatformBadge platform={editSrcAcc.platform} />}
                          </div>
                        </div>

                        <FormField label={t('源平台账号', 'Source Account')} htmlFor="edit-src-account">
                          <Select
                            id="edit-src-account"
                            value={editSourceAccountId}
                            onChange={(e) => {
                              setEditSourceAccountId(e.target.value);
                              setEditSourcePlaylistId('');
                              setEditSourcePlaylistName('');
                            }}
                            required
                            options={buildAccountSelectOptions(
                              t('请选择源账号...', 'Select source account...'),
                            )}
                          />
                        </FormField>

                        {editSourcePlaylists.length > 0 && (
                          <FormField
                            label={t('从账号歌单选择', 'Select from Account Playlists')}
                            htmlFor="edit-src-playlist-select"
                          >
                            <Select
                              id="edit-src-playlist-select"
                              value={editSourcePlaylistId}
                              onChange={(e) => {
                                const plId = e.target.value;
                                setEditSourcePlaylistId(plId);
                                const matched = editSourcePlaylists.find((p) => p.id === plId);
                                if (matched) setEditSourcePlaylistName(matched.name);
                              }}
                            >
                              <option value="">
                                {t('从列表选择或下方手填 ID...', 'Choose from list or enter ID below...')}
                              </option>
                              {editSourcePlaylists.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name}
                                  {p.trackCount !== undefined
                                    ? t(` (${p.trackCount} 首)`, ` (${p.trackCount} tracks)`)
                                    : ''}
                                </option>
                              ))}
                            </Select>
                          </FormField>
                        )}

                        <FormField
                          label={t('源歌单 ID / 链接', 'Source Playlist ID / URL')}
                          htmlFor="edit-src-playlist-id"
                        >
                          <Input
                            id="edit-src-playlist-id"
                            mono
                            value={editSourcePlaylistId}
                            onChange={(e) => setEditSourcePlaylistId(e.target.value)}
                            required
                            placeholder={t('歌单 ID 或公开链接', 'Playlist ID or public URL')}
                          />
                        </FormField>

                        <FormField
                          label={t('源歌单显示名称（可选）', 'Source Display Name (Optional)')}
                          htmlFor="edit-src-playlist-name"
                        >
                          <Input
                            id="edit-src-playlist-name"
                            value={editSourcePlaylistName}
                            onChange={(e) => setEditSourcePlaylistName(e.target.value)}
                            placeholder={t('留空则显示歌单 ID', 'Leave blank to show playlist ID')}
                          />
                        </FormField>
                      </div>

                      {editSyncMode !== 'BIDIRECTIONAL' &&
                        editExtraSourceSlots.map((slot, idx) => {
                          const slotAcc = accounts.find((a) => a.id === slot.accountId);
                          const isPublicOnly = isPublicOnlyAccount(slotAcc);
                          const slotPlaylists = sourcePlaylistsByAccount[slot.accountId] ?? [];

                          return (
                            <div
                              key={slot.key}
                              className="rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 p-4 space-y-3.5"
                            >
                              <div className="flex items-center justify-between gap-2 min-h-7">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="text-sm font-medium text-slate-900 dark:text-zinc-100 truncate">
                                    {t(`附加源歌单 #${idx + 2}`, `Extra Source #${idx + 2}`)}
                                  </span>
                                  {slotAcc && <PlatformBadge platform={slotAcc.platform} />}
                                </div>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="xs"
                                  iconOnly
                                  onClick={() => removeEditExtraSourceSlot(slot.key)}
                                  aria-label={t('移除附加源歌单', 'Remove extra source playlist')}
                                  title={t('移除该附加源歌单', 'Remove this extra source playlist')}
                                >
                                  <X className="size-3.5" />
                                </Button>
                              </div>

                              <FormField
                                label={t('附加源平台账号', 'Extra Source Account')}
                                htmlFor={`edit-extra-acc-${slot.key}`}
                              >
                                <Select
                                  id={`edit-extra-acc-${slot.key}`}
                                  value={slot.accountId}
                                  onChange={(e) =>
                                    updateEditExtraSourceSlot(slot.key, {
                                      accountId: e.target.value,
                                      playlistId: '',
                                      playlistName: '',
                                    })
                                  }
                                  required
                                  options={buildAccountSelectOptions(
                                    t('请选择附加源账号...', 'Select extra source account...'),
                                  )}
                                />
                              </FormField>

                              {!isPublicOnly && slotPlaylists.length > 0 && (
                                <FormField
                                  label={t('从账号歌单选择', 'Select from Account Playlists')}
                                  htmlFor={`edit-extra-pl-${slot.key}`}
                                >
                                  <Select
                                    id={`edit-extra-pl-${slot.key}`}
                                    value={slot.playlistId}
                                    onChange={(e) => {
                                      const plId = e.target.value;
                                      const matched = slotPlaylists.find((p) => p.id === plId);
                                      updateEditExtraSourceSlot(slot.key, {
                                        playlistId: plId,
                                        playlistName: matched?.name ?? slot.playlistName ?? '',
                                      });
                                    }}
                                  >
                                    <option value="">
                                      {t('从列表选择或下方手填 ID...', 'Choose from list or enter ID below...')}
                                    </option>
                                    {slotPlaylists.map((p) => (
                                      <option key={p.id} value={p.id}>
                                        {p.name}
                                        {p.trackCount !== undefined
                                          ? t(` (${p.trackCount} 首)`, ` (${p.trackCount} tracks)`)
                                          : ''}
                                      </option>
                                    ))}
                                  </Select>
                                </FormField>
                              )}

                              <FormField
                                label={
                                  isPublicOnly
                                    ? t('公开歌单链接 / ID', 'Public Playlist URL / ID')
                                    : t('源歌单 ID / 链接', 'Source Playlist ID / URL')
                                }
                                htmlFor={`edit-extra-pl-id-${slot.key}`}
                                help={
                                  isPublicOnly
                                    ? t(
                                        '公开歌单只读模式：直接粘贴公开歌单链接或 ID 即可。',
                                        'Public read-only mode: paste any public playlist URL or ID.',
                                      )
                                    : undefined
                                }
                              >
                                <Input
                                  id={`edit-extra-pl-id-${slot.key}`}
                                  mono
                                  value={slot.playlistId}
                                  onChange={(e) =>
                                    updateEditExtraSourceSlot(slot.key, {
                                      playlistId: e.target.value,
                                    })
                                  }
                                  required
                                  placeholder={
                                    isPublicOnly
                                      ? t('粘贴公开歌单链接或歌单 ID', 'Paste public playlist URL or ID')
                                      : t('歌单 ID 或公开链接', 'Playlist ID or public URL')
                                  }
                                />
                              </FormField>

                              <FormField
                                label={t('附加源显示名称（可选）', 'Extra Source Display Name (Optional)')}
                                htmlFor={`edit-extra-pl-name-${slot.key}`}
                              >
                                <Input
                                  id={`edit-extra-pl-name-${slot.key}`}
                                  value={slot.playlistName ?? ''}
                                  onChange={(e) =>
                                    updateEditExtraSourceSlot(slot.key, {
                                      playlistName: e.target.value,
                                    })
                                  }
                                  placeholder={t(
                                    '留空则自动使用歌单名称或 ID',
                                    'Leave blank to use playlist name or ID',
                                  )}
                                />
                              </FormField>
                            </div>
                          );
                        })}

                      {editSyncMode !== 'BIDIRECTIONAL' && editExtraSourceSlots.length > 0 && (
                        <div className="rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 px-3.5 py-2.5 flex items-start gap-2 text-xs text-blue-800 dark:text-blue-200 leading-relaxed">
                          <Layers className="size-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                          <span>
                            {t(
                              `多源聚合（${1 + editExtraSourceSlots.length} → 1）：自动跨源去重后汇聚写入同一个目标总歌单`,
                              `Multi-source aggregation (${1 + editExtraSourceSlots.length} → 1): deduplicates across sources and writes into a single target playlist`,
                            )}
                          </span>
                        </div>
                      )}

                      {editSyncMode !== 'BIDIRECTIONAL' ? (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={editExtraSourceSlots.length >= 9}
                          onClick={addEditExtraSourceSlot}
                          className="w-full"
                        >
                          <Plus className="size-3.5" />
                          {t('添加更多源歌单（多源聚合 N→1）', 'Add Another Source (Aggregation N→1)')}
                        </Button>
                      ) : (
                        <p className="text-[11.5px] text-slate-500 dark:text-zinc-400 px-1">
                          {t(
                            '双向同步仅支持 1 ↔ 1 端点同步，不支持多源聚合。',
                            'Bidirectional sync only supports 1 ↔ 1 endpoints and does not support multi-source aggregation.',
                          )}
                        </p>
                      )}
                    </div>

                    {/* Edit Target Panel */}
                    <div className="rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 p-4 space-y-3.5">
                      <div className="flex items-center justify-between gap-2 min-h-7">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                            {t('目标歌单', 'Target Playlist')}
                          </span>
                          {editDstAcc && <PlatformBadge platform={editDstAcc.platform} />}
                        </div>
                        {editTargetAccountId && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            loading={editCreatingTargetPlaylist}
                            onClick={handleCreateEditTargetPlaylist}
                            className="text-blue-600 dark:text-blue-400"
                          >
                            {!editCreatingTargetPlaylist && <FolderPlus className="size-3.5" />}
                            {t('新建歌单', 'New Playlist')}
                          </Button>
                        )}
                      </div>

                      <FormField label={t('目标平台账号', 'Target Account')} htmlFor="edit-dst-account">
                        <Select
                          id="edit-dst-account"
                          value={editTargetAccountId}
                          onChange={(e) => {
                            setEditTargetAccountId(e.target.value);
                            setEditTargetPlaylistId('');
                            setEditTargetPlaylistName('');
                          }}
                          required
                          options={buildAccountSelectOptions(
                            t('请选择目标账号...', 'Select target account...'),
                          )}
                        />
                      </FormField>

                      {editTargetPlaylists.length > 0 && (
                        <FormField
                          label={t('从可编辑歌单选择', 'Select Editable Playlist')}
                          htmlFor="edit-dst-playlist-select"
                        >
                          <Select
                            id="edit-dst-playlist-select"
                            value={editTargetPlaylistId}
                            onChange={(e) => {
                              const plId = e.target.value;
                              setEditTargetPlaylistId(plId);
                              const matched = editTargetPlaylists.find((p) => p.id === plId);
                              if (matched) setEditTargetPlaylistName(matched.name);
                            }}
                          >
                            <option value="">
                              {t('请选择目标歌单...', 'Select target playlist...')}
                            </option>
                            {editTargetPlaylists.map((p) => {
                              const isSame = allEditNormalizedSources.some(
                                (src) =>
                                  Boolean(src.accountId && src.normId) &&
                                  editTargetAccountId === src.accountId &&
                                  p.id === src.normId,
                              );
                              return (
                                <option key={p.id} value={p.id} disabled={isSame}>
                                  {p.name}
                                  {p.trackCount !== undefined
                                    ? t(` (${p.trackCount} 首)`, ` (${p.trackCount} tracks)`)
                                    : ''}
                                  {isSame ? t('（与源歌单相同）', ' (Same as source)') : ''}
                                </option>
                              );
                            })}
                          </Select>
                        </FormField>
                      )}

                      <FormField
                        label={t('目标歌单 ID', 'Target Playlist ID')}
                        htmlFor="edit-dst-playlist-id"
                      >
                        <Input
                          id="edit-dst-playlist-id"
                          mono
                          value={editTargetPlaylistId}
                          onChange={(e) => setEditTargetPlaylistId(e.target.value)}
                          required
                          placeholder={t(
                            'Spotify Playlist ID 或 Apple Music p.xxxxxx',
                            'Spotify Playlist ID or Apple Music p.xxxxxx',
                          )}
                        />
                      </FormField>

                      <FormField
                        label={t('目标歌单显示名称（可选）', 'Target Display Name (Optional)')}
                        htmlFor="edit-dst-playlist-name"
                      >
                        <Input
                          id="edit-dst-playlist-name"
                          value={editTargetPlaylistName}
                          onChange={(e) => setEditTargetPlaylistName(e.target.value)}
                          placeholder={t('留空则显示歌单 ID', 'Leave blank to show playlist ID')}
                        />
                      </FormField>
                    </div>
                  </div>

                  {editEndpointsChanged && (
                    <div className="rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 p-3.5 space-y-2">
                      <div className="text-xs font-medium text-blue-900 dark:text-blue-200">
                        {t('检测到源或目标歌单已变更', 'Source or target playlist changed')}
                      </div>
                      <p className="text-xs text-blue-800/90 dark:text-blue-300/90 leading-relaxed">
                        {t(
                          '保存时系统将自动清理旧歌单快照（防止旧基线误触发镜像/双向删歌）。',
                          'Old playlist snapshots will be cleared on save to prevent stale baselines from triggering accidental deletions.',
                        )}
                      </p>
                      <label className="flex items-center gap-2 text-xs text-blue-900 dark:text-blue-200 cursor-pointer pt-0.5">
                        <input
                          type="checkbox"
                          checked={editResetMappingsOnEndpointChange}
                          onChange={(e) => setEditResetMappingsOnEndpointChange(e.target.checked)}
                          className="rounded border-blue-300 text-blue-600 focus:ring-blue-500"
                        />
                        <span>
                          {t(
                            '同时清空旧的曲目映射与待审核记录（推荐，让新歌单干净重新对账）',
                            'Also clear old track mappings and pending reviews (recommended for a clean re-sync)',
                          )}
                        </span>
                      </label>
                    </div>
                  )}
                </div>
              )}

              {/* Tab 3: Filters, Safety & Maintenance */}
              {editTab === 'advanced' && (
                <div className="space-y-5">
                  {/* Track Filter Options */}
                  <div className="rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 p-4 space-y-3.5">
                    <div>
                      <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                        {t('曲目过滤规则', 'Track Filters')}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                        {t(
                          '同步与试运行预览时自动跳过不符合条件的曲目（双向同步时两端均生效）。',
                          'Automatically skips filtered tracks during sync and dry-run previews (applies to both sides in bidirectional mode).',
                        )}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="flex items-start gap-2.5 p-3 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 cursor-pointer hover:border-slate-300 dark:hover:border-zinc-700">
                        <input
                          type="checkbox"
                          checked={editSkipInstrumental}
                          onChange={(e) => setEditSkipInstrumental(e.target.checked)}
                          className="mt-0.5 rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500"
                        />
                        <div className="space-y-0.5">
                          <div className="text-xs font-medium text-slate-900 dark:text-zinc-100">
                            {t('跳过纯音乐 / 伴奏', 'Skip Instrumental / Karaoke')}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                            {t(
                              '自动过滤标题包含伴奏、Instrumental、Karaoke 等标识的曲目',
                              'Filters out tracks tagged with Instrumental, Karaoke, or accompaniment keywords',
                            )}
                          </div>
                        </div>
                      </label>

                      <label className="flex items-start gap-2.5 p-3 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 cursor-pointer hover:border-slate-300 dark:hover:border-zinc-700">
                        <input
                          type="checkbox"
                          checked={editSkipRemix}
                          onChange={(e) => setEditSkipRemix(e.target.checked)}
                          className="mt-0.5 rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500"
                        />
                        <div className="space-y-0.5">
                          <div className="text-xs font-medium text-slate-900 dark:text-zinc-100">
                            {t('跳过 Remix / DJ 混音', 'Skip Remix / DJ Edits')}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                            {t(
                              '自动过滤 Remix、DJ 版、Mashup 等非原曲混音版本',
                              'Filters out Remix, DJ edit, and Mashup versions',
                            )}
                          </div>
                        </div>
                      </label>
                    </div>

                    <FormField
                      label={t('排除关键词黑名单（可选）', 'Excluded Keywords (Optional)')}
                      htmlFor="edit-exclude-keywords"
                      help={t(
                        '多个关键词用逗号或换行分隔，不区分大小写；命中歌名、歌手或专辑名时自动跳过。',
                        'Separate multiple keywords with commas or newlines (case-insensitive). Skips tracks matching title, artist, or album.',
                      )}
                    >
                      <Textarea
                        id="edit-exclude-keywords"
                        rows={2}
                        value={editExcludeKeywords}
                        onChange={(e) => setEditExcludeKeywords(e.target.value)}
                        placeholder={t(
                          '例如：铃声, DJ版, 翻唱, 广播剧',
                          'e.g. Ringtone, DJ Edit, Cover, Commentary',
                        )}
                      />
                    </FormField>
                  </div>

                  {/* Safety & Retry Parameters */}
                  <div className="rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 p-4 space-y-4">
                    <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                      {t('安全熔断与重试冷却', 'Safety Circuit Breaker & Retry Cooldown')}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <FormField
                        label={t('镜像 / 双向防误删熔断阈值（%）', 'Deletion Circuit Breaker Threshold (%)')}
                        htmlFor="edit-circuit-ratio"
                        help={t(
                          '单次待移除曲目 ≥ 5 首且超过已同步总数该比例时暂停删曲。设为 100% 仅保留空歌单保护。',
                          'Pauses deletions if ≥ 5 tracks exceed this ratio of synced tracks. Set to 100% to keep empty-playlist protection only.',
                        )}
                      >
                        <div className="space-y-2">
                          <Input
                            id="edit-circuit-ratio"
                            type="number"
                            mono
                            min={10}
                            max={100}
                            value={editDeleteCircuitRatio}
                            onChange={(e) => setEditDeleteCircuitRatio(Number(e.target.value))}
                          />
                          <div className="flex flex-wrap gap-1.5">
                            {[15, 30, 50, 80, 100].map((pct) => (
                              <button
                                key={pct}
                                type="button"
                                onClick={() => setEditDeleteCircuitRatio(pct)}
                                className={cn(
                                  'h-7 px-2 rounded text-[11px] font-mono border transition-colors',
                                  editDeleteCircuitRatio === pct
                                    ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-300 dark:border-blue-800 text-blue-700 dark:text-blue-400'
                                    : 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-400 hover:bg-slate-50 dark:hover:bg-zinc-800',
                                )}
                              >
                                {pct === 30
                                  ? t('30% 默认', '30% Default')
                                  : pct === 100
                                    ? '100%'
                                    : `${pct}%`}
                              </button>
                            ))}
                          </div>
                        </div>
                      </FormField>

                      <FormField
                        label={t('未找到曲目自动重试冷却（天）', 'Not-Found Retry Cooldown (Days)')}
                        htmlFor="edit-retry-days"
                        help={t(
                          '范围 1–90 天。未命中的曲目在冷却期内不会重复消耗搜索配额（手动「立即同步」仍会强制重试）。',
                          'Range 1-90 days. Unmatched tracks are not re-searched during cooldown (manual "Sync Now" still retries).',
                        )}
                      >
                        <div className="space-y-2">
                          <Input
                            id="edit-retry-days"
                            type="number"
                            mono
                            min={1}
                            max={90}
                            value={editNotFoundRetryDays}
                            onChange={(e) => setEditNotFoundRetryDays(Number(e.target.value))}
                          />
                          <div className="flex flex-wrap gap-1.5">
                            {[1, 3, 7, 14, 30].map((days) => (
                              <button
                                key={days}
                                type="button"
                                onClick={() => setEditNotFoundRetryDays(days)}
                                className={cn(
                                  'h-7 px-2 rounded text-[11px] font-mono border transition-colors',
                                  editNotFoundRetryDays === days
                                    ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-300 dark:border-blue-800 text-blue-700 dark:text-blue-400'
                                    : 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-400 hover:bg-slate-50 dark:hover:bg-zinc-800',
                                )}
                              >
                                {days === 7
                                  ? t('7天 默认', '7d Default')
                                  : t(`${days}天`, `${days}d`)}
                              </button>
                            ))}
                          </div>
                        </div>
                      </FormField>
                    </div>
                  </div>

                  {/* Rule Maintenance Actions */}
                  <div className="rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 p-4 space-y-3">
                    <div>
                      <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                        {t('规则同步状态维护', 'Sync State Maintenance')}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                        {t(
                          '以下操作仅清理 Tunesync 本地记录，绝不会删除音乐平台歌单中的任何歌曲。',
                          'These actions only reset local Tunesync records and never delete tracks from your playlists.',
                        )}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        loading={resettingStateMode === 'unmatched'}
                        onClick={() => handleResetRuleState('unmatched')}
                      >
                        {resettingStateMode !== 'unmatched' && <RotateCcw className="size-3.5" />}
                        {t('重置未命中与待审核（重搜）', 'Reset Unmatched & Pending')}
                      </Button>

                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        loading={resettingStateMode === 'snapshots'}
                        onClick={() => handleResetRuleState('snapshots')}
                      >
                        {resettingStateMode !== 'snapshots' && <RefreshCw className="size-3.5" />}
                        {t('重建快照基线', 'Rebuild Snapshots')}
                      </Button>

                      <Button
                        type="button"
                        variant="danger-soft"
                        size="sm"
                        loading={resettingStateMode === 'all'}
                        onClick={() => handleResetRuleState('all')}
                      >
                        {resettingStateMode !== 'all' && <Trash2 className="size-3.5" />}
                        {t('清空全部映射与快照', 'Clear All Mappings & Snapshots')}
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </form>
          </Modal>
        );
      })()}

      {/* Live Playlist Diff Modal */}
      <Modal
        open={Boolean(diffResult)}
        onClose={() => setDiffResult(null)}
        size="xl"
        title={
          diffResult
            ? t(
                `歌单差异实时对比 · ${diffResult.ruleName}`,
                `Live Playlist Diff · ${diffResult.ruleName}`,
              )
            : t('歌单差异对比', 'Playlist Diff')
        }
        description={
          diffResult
            ? t(
                `实时拉取两端歌单对比（对比时间：${new Date(diffResult.checkedAt).toLocaleTimeString(locale)}），不会修改任何歌单。`,
                `Live comparison fetched from both playlists at ${new Date(diffResult.checkedAt).toLocaleTimeString(locale)}. Read-only; no playlists were modified.`,
              )
            : undefined
        }
        footer={
          diffResult && (
            <>
              <Button
                variant="secondary"
                size="sm"
                loading={diffLoadingId === diffResult.ruleId}
                onClick={() => handleOpenDiff(diffResult.ruleId)}
              >
                {diffLoadingId !== diffResult.ruleId && <RefreshCw className="size-3.5" />}
                {t('重新拉取对比', 'Refresh Diff')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => handleExportDiffMarkdown(diffResult)}
              >
                <Download className="size-3.5" />
                {t('导出差异清单 (MD)', 'Export Diff (MD)')}
              </Button>
              <Button variant="primary" size="sm" onClick={() => setDiffResult(null)}>
                {t('关闭', 'Close')}
              </Button>
            </>
          )
        }
      >
        {diffResult && (() => {
          const allDuplicates: RuleDiffDuplicateItem[] = [
            ...(diffResult.duplicateInTarget ?? []),
            ...(diffResult.duplicateInSource ?? []),
          ];
          const missingItems = diffResult.onlyInSource.filter((item) => item.missingOnTarget);
          const q = diffSearch.trim().toLowerCase();

          const visibleSourceList = q
            ? diffResult.onlyInSource.filter((item) =>
                [
                  item.track.title,
                  ...item.track.artists,
                  item.track.album ?? '',
                  item.note ?? '',
                  item.matchReason ?? '',
                ]
                  .join(' ')
                  .toLowerCase()
                  .includes(q),
              )
            : diffResult.onlyInSource;

          const visibleTargetList = q
            ? diffResult.onlyInTarget.filter((item) =>
                [
                  item.track.title,
                  ...item.track.artists,
                  item.track.album ?? '',
                  item.note ?? '',
                  item.matchReason ?? '',
                ]
                  .join(' ')
                  .toLowerCase()
                  .includes(q),
              )
            : diffResult.onlyInTarget;

          const visibleDupList = q
            ? allDuplicates.filter((item) =>
                [
                  item.track.title,
                  ...item.track.artists,
                  item.track.album ?? '',
                  item.reason,
                  item.matchedCounterpart.title,
                  ...item.matchedCounterpart.artists,
                ]
                  .join(' ')
                  .toLowerCase()
                  .includes(q),
              )
            : allDuplicates;

          const visibleMissingIds = visibleSourceList
            .filter((x) => x.missingOnTarget)
            .map((x) => x.track.trackId);
          const allVisibleMissingSelected =
            visibleMissingIds.length > 0 &&
            visibleMissingIds.every((id) => selectedSourceIds.includes(id));

          const visibleTargetIds = visibleTargetList.map((x) => x.track.trackId);
          const allVisibleTargetSelected =
            visibleTargetIds.length > 0 &&
            visibleTargetIds.every((id) => selectedTargetIds.includes(id));
          const selectedTargetTracks = diffResult.onlyInTarget
            .filter((x) => selectedTargetIds.includes(x.track.trackId))
            .map((x) => x.track);
          const diffSourceAccount = accounts.find((a) => a.id === diffResult.sourceAccountId);
          const isDiffSourceReadOnly = isPublicOnlyAccount(diffSourceAccount);

          const makeDupKey = (item: RuleDiffDuplicateItem, idx: number) =>
            `${item.side}:${item.track.trackId}:${idx}`;
          const dupKeyMap = new Map<string, RuleDiffDuplicateItem>();
          visibleDupList.forEach((item, idx) => {
            dupKeyMap.set(makeDupKey(item, idx), item);
          });
          const allVisibleDupsSelected =
            visibleDupList.length > 0 &&
            visibleDupList.every((item, idx) => selectedDupKeys.includes(makeDupKey(item, idx)));

          const selectedDupItems = selectedDupKeys
            .map((k) => dupKeyMap.get(k))
            .filter((x): x is RuleDiffDuplicateItem => Boolean(x));
          const selectedDupTargetItems = selectedDupItems.filter((x) => x.side === 'TARGET');
          const selectedDupSourceItems = selectedDupItems.filter((x) => x.side === 'SOURCE');

          const isRefreshingDiff = diffLoadingId === diffResult.ruleId;
          const isMultiSourceDiff = (diffResult.sources?.length ?? 1) > 1;
          const diffSourceLabel = isMultiSourceDiff
            ? t('主源歌单', 'Primary Source')
            : t('源歌单', 'Source');

          return (
            <div className="space-y-4">
              {isRefreshingDiff && (
                <div className="rounded-lg border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/80 dark:bg-blue-950/30 px-3.5 py-2.5 flex items-center gap-2 text-xs text-blue-700 dark:text-blue-300">
                  <RefreshCw className="size-3.5 animate-spin shrink-0" />
                  <span>
                    {t(
                      '正在重新拉取两端歌单并刷新差异列表，请稍候…',
                      'Fetching both playlists and refreshing diff...',
                    )}
                  </span>
                </div>
              )}

              {/* Multi-source merged header */}
              {isMultiSourceDiff && diffResult.sources && (
                <div className="rounded-lg bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-900/60 px-3.5 py-2.5 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Pill tone="info" mono>
                      {t(
                        `${diffResult.sources.length} 个来源汇聚`,
                        `${diffResult.sources.length} Sources Merged`,
                      )}
                    </Pill>
                    {(diffResult.crossSourceDedupCount ?? 0) > 0 && (
                      <Pill tone="success" mono>
                        {t(
                          `跨源去重 ${diffResult.crossSourceDedupCount} 首`,
                          `${diffResult.crossSourceDedupCount} Cross-Source Deduped`,
                        )}
                      </Pill>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-zinc-300">
                    {diffResult.sources.map((src, i) => (
                      <span
                        key={`${src.accountId}-${src.playlistId}-${i}`}
                        className="inline-flex items-center gap-1.5 rounded-md bg-white/80 dark:bg-zinc-900/80 border border-slate-200/80 dark:border-zinc-800 px-2 py-0.5 text-[11.5px]"
                      >
                        <PlatformLogo platform={src.platform} className="size-3.5" />
                        <span className="truncate max-w-[180px]">
                          {src.playlistName || src.playlistId}
                        </span>
                        {i === 0 && (
                          <span className="text-[10px] text-blue-600 dark:text-blue-400 font-medium">
                            {t('主源', 'Primary')}
                          </span>
                        )}
                        {src.trackCount != null && (
                          <span className="font-mono text-slate-500 dark:text-zinc-400">
                            {t(`${src.trackCount} 首`, `${src.trackCount} tracks`)}
                          </span>
                        )}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* KPI Strip */}
              <div
                className={cn(
                  'space-y-4 transition-opacity',
                  isRefreshingDiff && 'opacity-60 pointer-events-none',
                )}
              >
              <div className="flex flex-wrap items-baseline gap-x-8 gap-y-3 border-b border-slate-200 dark:border-zinc-800 pb-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-zinc-400">
                    {isMultiSourceDiff && diffResult.sources ? (
                      <>
                        <span className="inline-flex items-center gap-1">
                          {[...new Set(diffResult.sources.map((s) => s.platform))].map((p) => (
                            <PlatformLogo key={p} platform={p} className="size-3.5" />
                          ))}
                        </span>
                        <span>
                          {t(
                            `多源合并（${diffResult.sources.length} 源）`,
                            `Merged (${diffResult.sources.length} sources)`,
                          )}
                        </span>
                      </>
                    ) : (
                      <>
                        <PlatformBadge platform={diffResult.sourcePlatform} />
                        <span>{t('源歌单', 'Source')}</span>
                      </>
                    )}
                  </div>
                  <div className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100 tabular-nums">
                    {diffResult.sourceCount}
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-zinc-400">
                    <PlatformBadge platform={diffResult.targetPlatform} />
                    <span>{t('目标歌单', 'Target')}</span>
                  </div>
                  <div className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100 tabular-nums">
                    {diffResult.targetCount}
                  </div>
                </div>

                <div className="space-y-1">
                  <StatusDot
                    tone="success"
                    label={
                      <span className="text-xs text-slate-500 dark:text-zinc-400">
                        {t('两端共有', 'Matched')}
                      </span>
                    }
                  />
                  <div className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100 tabular-nums">
                    {diffResult.matchedCount}
                  </div>
                </div>

                <div className="space-y-1">
                  <StatusDot
                    tone="warning"
                    label={
                      <span className="text-xs text-slate-500 dark:text-zinc-400">
                        {t('仅源歌单有', 'Only in Source')}
                      </span>
                    }
                  />
                  <div className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100 tabular-nums">
                    {diffResult.onlyInSource.length}
                  </div>
                </div>

                <div className="space-y-1">
                  <StatusDot
                    tone="info"
                    label={
                      <span className="text-xs text-slate-500 dark:text-zinc-400">
                        {t('仅目标歌单有', 'Only in Target')}
                      </span>
                    }
                  />
                  <div className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100 tabular-nums">
                    {diffResult.onlyInTarget.length}
                  </div>
                </div>

                {allDuplicates.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setDiffTab('duplicates')}
                    className="space-y-1 text-left group"
                    title={t(
                      '点击查看重复/多版本副本明细并清理或转存',
                      'View duplicate / alternate edition tracks to clean up or copy',
                    )}
                  >
                    <StatusDot
                      tone="neutral"
                      label={
                        <span className="text-xs text-slate-500 dark:text-zinc-400 group-hover:text-blue-600 dark:group-hover:text-blue-400">
                          {t('重复 / 多版本副本', 'Duplicates / Alternates')}
                        </span>
                      }
                    />
                    <div className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 tabular-nums">
                      {allDuplicates.length}
                    </div>
                  </button>
                )}
              </div>

              {/* Filter & Tab Toolbar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <SegmentedControl<'onlyInSource' | 'onlyInTarget' | 'duplicates'>
                  value={diffTab}
                  onChange={setDiffTab}
                  options={[
                    {
                      value: 'onlyInSource',
                      label: t(
                        `仅源歌单有（${diffResult.onlyInSource.length}）`,
                        `Only in Source (${diffResult.onlyInSource.length})`,
                      ),
                    },
                    {
                      value: 'onlyInTarget',
                      label: t(
                        `仅目标歌单有（${diffResult.onlyInTarget.length}）`,
                        `Only in Target (${diffResult.onlyInTarget.length})`,
                      ),
                    },
                    {
                      value: 'duplicates',
                      label: t(
                        `重复/多版本副本（${allDuplicates.length}）`,
                        `Duplicates (${allDuplicates.length})`,
                      ),
                    },
                  ]}
                />

                <div className="relative w-full sm:w-64">
                  <Search className="size-3.5 text-slate-400 dark:text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <Input
                    size="sm"
                    value={diffSearch}
                    onChange={(e) => setDiffSearch(e.target.value)}
                    placeholder={t(
                      '搜索歌名、歌手、专辑或原因...',
                      'Search title, artist, album, or reason...',
                    )}
                    className="pl-8"
                  />
                </div>
              </div>

              {/* Action Bar for Tab 1: Missing-on-target batch resync */}
              {diffTab === 'onlyInSource' && missingItems.length > 0 && (
                <div className="rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs text-blue-900 dark:text-blue-200 leading-relaxed">
                    {isEn ? (
                      <>
                        Detected{' '}
                        <span className="font-mono font-semibold">{missingItems.length}</span>{' '}
                        previously synced track(s) that are no longer in the target playlist.
                        Restore them instantly using saved mappings, or clear old mappings and
                        re-search.
                      </>
                    ) : (
                      <>
                        检测到{' '}
                        <span className="font-mono font-semibold">{missingItems.length}</span>{' '}
                        首「曾已同步但目标歌单已不存在」的曲目。可直接复用已记录的映射 ID
                        极速补回目标歌单，或清除旧映射重新搜索匹配。
                      </>
                    )}
                  </div>
                  <div className="flex items-center gap-2 flex-wrap shrink-0">
                    <Button
                      size="xs"
                      variant="primary"
                      loading={resyncingMissingMode === 'restore_mapped'}
                      onClick={() => handleResyncMissing('restore_mapped')}
                    >
                      {resyncingMissingMode !== 'restore_mapped' && (
                        <Play className="size-3" />
                      )}
                      {selectedSourceIds.length > 0
                        ? t(
                            `补回已选 (${selectedSourceIds.length})`,
                            `Restore Selected (${selectedSourceIds.length})`,
                          )
                        : t(
                            `一键补回缺失 (${missingItems.length})`,
                            `Restore Missing (${missingItems.length})`,
                          )}
                    </Button>
                    <Button
                      size="xs"
                      variant="secondary"
                      loading={resyncingMissingMode === 'reset_and_resync'}
                      onClick={() => handleResyncMissing('reset_and_resync')}
                    >
                      {resyncingMissingMode !== 'reset_and_resync' && (
                        <RotateCcw className="size-3" />
                      )}
                      {selectedSourceIds.length > 0
                        ? t(
                            `重置已选并重搜 (${selectedSourceIds.length})`,
                            `Reset & Re-search (${selectedSourceIds.length})`,
                          )
                        : t('重置旧映射并重搜', 'Reset & Re-search All')}
                    </Button>
                  </div>
                </div>
              )}

              {/* Action Bar for Tab 2: Only-in-target batch copy to source / other playlist */}
              {diffTab === 'onlyInTarget' && diffResult.onlyInTarget.length > 0 && (
                <div className="rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs text-blue-900 dark:text-blue-200 leading-relaxed">
                    {isDiffSourceReadOnly ? (
                      <>
                        {t(
                          `${diffSourceLabel}账号为 ${diffSourceAccount ? getPlatformLabel(diffSourceAccount.platform, isEn) : '当前平台'}只读模式，无法直接写回${diffSourceLabel}（改用 Cookie 模式后可一键写回）；你仍可将曲目转存到其他可写歌单。`,
                          `The ${diffSourceLabel} account uses ${diffSourceAccount ? getPlatformLabel(diffSourceAccount.platform, isEn) : 'this platform'} read-only mode and cannot write back directly (switch to Cookie mode to enable). You can still copy tracks to another writable playlist.`,
                        )}
                      </>
                    ) : isEn ? (
                      <>
                        Target playlist has{' '}
                        <span className="font-mono font-semibold">
                          {diffResult.onlyInTarget.length}
                        </span>{' '}
                        track(s) not present in{' '}
                        {isMultiSourceDiff ? 'the merged sources' : 'the source playlist'}. Select
                        specific tracks or copy all to {diffSourceLabel} "
                        {diffResult.sourcePlaylistName}" (cross-platform tracks are matched and
                        mapped automatically).
                      </>
                    ) : (
                      <>
                        目标歌单有{' '}
                        <span className="font-mono font-semibold">
                          {diffResult.onlyInTarget.length}
                        </span>{' '}
                        首{isMultiSourceDiff ? '多源合并列表中' : '源歌单'}没有的曲目。可勾选部分或直接一键批量转存到{diffSourceLabel}「
                        {diffResult.sourcePlaylistName}」（跨平台将自动匹配写入并记录映射）。
                      </>
                    )}
                  </div>
                  <div className="flex items-center gap-2 flex-wrap shrink-0">
                    <Button
                      size="xs"
                      variant="primary"
                      disabled={isDiffSourceReadOnly}
                      loading={copyingToSourceKey === 'batch'}
                      onClick={() =>
                        handleCopyOnlyInTargetToSource(
                          selectedTargetTracks.length > 0
                            ? selectedTargetTracks
                            : visibleTargetList.map((x) => x.track),
                          'batch',
                        )
                      }
                    >
                      {copyingToSourceKey !== 'batch' && <ArrowLeftRight className="size-3" />}
                      {selectedTargetTracks.length > 0
                        ? t(
                            `转存已选到${diffSourceLabel} (${selectedTargetTracks.length})`,
                            `Copy Selected to ${diffSourceLabel} (${selectedTargetTracks.length})`,
                          )
                        : t(
                            `一键转存到${diffSourceLabel} (${visibleTargetList.length})`,
                            `Copy All to ${diffSourceLabel} (${visibleTargetList.length})`,
                          )}
                    </Button>
                    <Button
                      size="xs"
                      variant="secondary"
                      onClick={() =>
                        openCopyModal(
                          'TARGET',
                          selectedTargetTracks.length > 0
                            ? selectedTargetTracks
                            : visibleTargetList.map((x) => x.track),
                        )
                      }
                    >
                      <FolderOutput className="size-3" />
                      {selectedTargetTracks.length > 0
                        ? t(
                            `转存已选到其他歌单 (${selectedTargetTracks.length})`,
                            `Copy Selected Elsewhere (${selectedTargetTracks.length})`,
                          )
                        : t('转存到其他歌单', 'Copy to Another Playlist')}
                    </Button>
                    {selectedTargetTracks.length > 0 && (
                      <Button
                        size="xs"
                        variant="danger-soft"
                        loading={removingDiffKey === 'batch-only-target'}
                        onClick={() =>
                          handleRemoveDiffTracks(
                            'TARGET',
                            selectedTargetTracks.map((track) => track.trackId),
                            false,
                            'batch-only-target',
                          )
                        }
                      >
                        {removingDiffKey !== 'batch-only-target' && <Trash2 className="size-3" />}
                        {t(
                          `删除已选 (${selectedTargetTracks.length})`,
                          `Remove Selected (${selectedTargetTracks.length})`,
                        )}
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {/* Action Bar for Tab 3: Duplicate / alternate edition batch actions */}
              {diffTab === 'duplicates' && allDuplicates.length > 0 && (() => {
                const targetDups = diffResult.duplicateInTarget ?? [];
                const sourceDups = diffResult.duplicateInSource ?? [];
                const sameIdTargetDups = targetDups.filter((x) => x.sameTrackIdDuplicate);
                const sameIdSourceDups = sourceDups.filter((x) => x.sameTrackIdDuplicate);
                return (
                  <div className="rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-xs text-slate-600 dark:text-zinc-400 leading-relaxed">
                      {t(
                        '以下曲目已存在于另一端歌单，属于同曲的不同专辑版本或重复条目（不计入缺失差异）。可按原因核对后一键去重（自动保留主版本，同 ID 重复项安全留 1 首）或先转存备份。',
                        'These tracks already exist on the other side as alternate album editions or duplicate entries (excluded from missing diff). Review and deduplicate (keeps the primary version; same-ID duplicates safely keep 1 copy) or back them up first.',
                      )}
                    </div>
                    <div className="flex items-center gap-2 flex-wrap shrink-0">
                      {selectedDupItems.length === 0 && (
                        <>
                          {sameIdTargetDups.length > 0 &&
                            sameIdTargetDups.length < targetDups.length && (
                              <Button
                                size="xs"
                                variant="primary"
                                loading={removingDiffKey === 'dedup-same-id-target'}
                                onClick={() =>
                                  handleDeduplicateItems(
                                    'TARGET',
                                    sameIdTargetDups,
                                    'dedup-same-id-target',
                                  )
                                }
                              >
                                {removingDiffKey !== 'dedup-same-id-target' && (
                                  <RotateCcw className="size-3" />
                                )}
                                {t(
                                  `去重目标同 ID（留 1 首 · ${sameIdTargetDups.length}）`,
                                  `Dedup Target Same-ID (Keep 1 · ${sameIdTargetDups.length})`,
                                )}
                              </Button>
                            )}
                          {targetDups.length > 0 && (
                            <Button
                              size="xs"
                              variant={
                                sameIdTargetDups.length > 0 &&
                                sameIdTargetDups.length < targetDups.length
                                  ? 'secondary'
                                  : 'primary'
                              }
                              loading={removingDiffKey === 'dedup-all-target'}
                              onClick={() =>
                                handleDeduplicateItems('TARGET', targetDups, 'dedup-all-target')
                              }
                            >
                              {removingDiffKey !== 'dedup-all-target' && (
                                <RotateCcw className="size-3" />
                              )}
                              {sameIdTargetDups.length === targetDups.length
                                ? t(
                                    `一键去重目标副本（留 1 首 · ${targetDups.length}）`,
                                    `Dedup All Target (Keep 1 · ${targetDups.length})`,
                                  )
                                : t(
                                    `一键去重目标副本 (${targetDups.length})`,
                                    `Dedup All Target (${targetDups.length})`,
                                  )}
                            </Button>
                          )}
                          {sameIdSourceDups.length > 0 &&
                            sameIdSourceDups.length < sourceDups.length && (
                              <Button
                                size="xs"
                                variant={targetDups.length === 0 ? 'primary' : 'secondary'}
                                loading={removingDiffKey === 'dedup-same-id-source'}
                                onClick={() =>
                                  handleDeduplicateItems(
                                    'SOURCE',
                                    sameIdSourceDups,
                                    'dedup-same-id-source',
                                  )
                                }
                              >
                                {removingDiffKey !== 'dedup-same-id-source' && (
                                  <RotateCcw className="size-3" />
                                )}
                                {t(
                                  `去重源同 ID（留 1 首 · ${sameIdSourceDups.length}）`,
                                  `Dedup Source Same-ID (Keep 1 · ${sameIdSourceDups.length})`,
                                )}
                              </Button>
                            )}
                          {sourceDups.length > 0 && (
                            <Button
                              size="xs"
                              variant={
                                targetDups.length === 0 &&
                                !(
                                  sameIdSourceDups.length > 0 &&
                                  sameIdSourceDups.length < sourceDups.length
                                )
                                  ? 'primary'
                                  : 'secondary'
                              }
                              loading={removingDiffKey === 'dedup-all-source'}
                              onClick={() =>
                                handleDeduplicateItems('SOURCE', sourceDups, 'dedup-all-source')
                              }
                            >
                              {removingDiffKey !== 'dedup-all-source' && (
                                <RotateCcw className="size-3" />
                              )}
                              {sameIdSourceDups.length === sourceDups.length
                                ? t(
                                    `一键去重源副本（留 1 首 · ${sourceDups.length}）`,
                                    `Dedup All Source (Keep 1 · ${sourceDups.length})`,
                                  )
                                : t(
                                    `一键去重源副本 (${sourceDups.length})`,
                                    `Dedup All Source (${sourceDups.length})`,
                                  )}
                            </Button>
                          )}
                        </>
                      )}
                      {selectedDupTargetItems.length > 0 && (
                        <>
                          <Button
                            size="xs"
                            variant="secondary"
                            onClick={() =>
                              openCopyModal(
                                'TARGET',
                                selectedDupTargetItems.map((x) => x.track),
                              )
                            }
                          >
                            <FolderOutput className="size-3" />
                            {t(
                              `转存已选目标副本 (${selectedDupTargetItems.length})`,
                              `Copy Selected Target (${selectedDupTargetItems.length})`,
                            )}
                          </Button>
                          <Button
                            size="xs"
                            variant="primary"
                            loading={removingDiffKey === 'batch-target-dedup'}
                            onClick={() =>
                              handleDeduplicateItems(
                                'TARGET',
                                selectedDupTargetItems,
                                'batch-target-dedup',
                              )
                            }
                          >
                            {removingDiffKey !== 'batch-target-dedup' && (
                              <RotateCcw className="size-3" />
                            )}
                            {selectedDupTargetItems.every((x) => x.sameTrackIdDuplicate)
                              ? t(
                                  `去重已选目标副本（留 1 首 · ${selectedDupTargetItems.length}）`,
                                  `Dedup Selected Target (Keep 1 · ${selectedDupTargetItems.length})`,
                                )
                              : t(
                                  `去重已选目标副本 (${selectedDupTargetItems.length})`,
                                  `Dedup Selected Target (${selectedDupTargetItems.length})`,
                                )}
                          </Button>
                        </>
                      )}
                      {selectedDupSourceItems.length > 0 && (
                        <>
                          <Button
                            size="xs"
                            variant="secondary"
                            onClick={() =>
                              openCopyModal(
                                'SOURCE',
                                selectedDupSourceItems.map((x) => x.track),
                              )
                            }
                          >
                            <FolderOutput className="size-3" />
                            {t(
                              `转存已选源副本 (${selectedDupSourceItems.length})`,
                              `Copy Selected Source (${selectedDupSourceItems.length})`,
                            )}
                          </Button>
                          <Button
                            size="xs"
                            variant="primary"
                            loading={removingDiffKey === 'batch-source-dedup'}
                            onClick={() =>
                              handleDeduplicateItems(
                                'SOURCE',
                                selectedDupSourceItems,
                                'batch-source-dedup',
                              )
                            }
                          >
                            {removingDiffKey !== 'batch-source-dedup' && (
                              <RotateCcw className="size-3" />
                            )}
                            {selectedDupSourceItems.every((x) => x.sameTrackIdDuplicate)
                              ? t(
                                  `去重已选源副本（留 1 首 · ${selectedDupSourceItems.length}）`,
                                  `Dedup Selected Source (Keep 1 · ${selectedDupSourceItems.length})`,
                                )
                              : t(
                                  `去重已选源副本 (${selectedDupSourceItems.length})`,
                                  `Dedup Selected Source (${selectedDupSourceItems.length})`,
                                )}
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Diff Table */}
              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 overflow-hidden bg-white dark:bg-zinc-900">
                <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
                  {diffTab === 'onlyInSource' && (
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-zinc-950/60 border-b border-slate-200 dark:border-zinc-800 sticky top-0 z-10">
                          <th className="pl-4 pr-2 py-2.5 w-8">
                            {visibleMissingIds.length > 0 && (
                              <input
                                type="checkbox"
                                checked={allVisibleMissingSelected}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedSourceIds((prev) => [
                                      ...new Set([...prev, ...visibleMissingIds]),
                                    ]);
                                  } else {
                                    setSelectedSourceIds((prev) =>
                                      prev.filter((id) => !visibleMissingIds.includes(id)),
                                    );
                                  }
                                }}
                                aria-label={t('全选目标端缺失曲目', 'Select all missing target tracks')}
                                className="rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500"
                              />
                            )}
                          </th>
                          <th className="px-3 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                            {t('曲目', 'Track')}
                          </th>
                          <th className="px-3 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                            {t('状态', 'Status')}
                          </th>
                          <th className="px-3 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                            {t('差异说明', 'Details')}
                          </th>
                          <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 text-right whitespace-nowrap">
                            {t('操作 / 时长', 'Action / Duration')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-zinc-800">
                        {visibleSourceList.length === 0 ? (
                          <tr>
                            <td
                              colSpan={5}
                              className="px-4 py-8 text-center text-xs text-slate-500 dark:text-zinc-400"
                            >
                              {diffResult.onlyInSource.length === 0
                                ? t(
                                    '源歌单曲目已全部存在于目标歌单中！',
                                    'All source tracks are already present in the target playlist!',
                                  )
                                : t('无符合搜索条件的差异曲目。', 'No matching tracks found.')}
                            </td>
                          </tr>
                        ) : (
                          visibleSourceList.map((item, idx) => {
                            const checked = selectedSourceIds.includes(item.track.trackId);
                            return (
                              <tr
                                key={`${item.track.trackId}-${idx}`}
                                className="hover:bg-slate-50 dark:hover:bg-zinc-800/50 align-top"
                              >
                                <td className="pl-4 pr-2 py-3">
                                  {item.missingOnTarget && (
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={(e) => {
                                        const id = item.track.trackId;
                                        setSelectedSourceIds((prev) =>
                                          e.target.checked
                                            ? [...new Set([...prev, id])]
                                            : prev.filter((x) => x !== id),
                                        );
                                      }}
                                      aria-label={t(`选择 ${item.track.title}`, `Select ${item.track.title}`)}
                                      className="mt-0.5 rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500"
                                    />
                                  )}
                                </td>
                                <td className="px-3 py-3 min-w-[200px]">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="text-[13px] font-medium text-slate-900 dark:text-zinc-100 break-words">
                                      {item.track.title}
                                    </span>
                                    <TrackOpenLinks track={item.track} compact />
                                  </div>
                                  <div className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 truncate max-w-[260px]">
                                    {item.track.artists.join(' / ')}
                                    {item.track.album ? ` · ${item.track.album}` : ''}
                                  </div>
                                </td>
                                <td className="px-3 py-3 whitespace-nowrap">
                                  {item.mappingStatus && item.mappingStatus !== 'UNSYNCED' ? (
                                    <MappingStatusBadge status={item.mappingStatus} />
                                  ) : (
                                    <Pill tone="neutral">{t('未同步', 'Unsynced')}</Pill>
                                  )}
                                </td>
                                <td className="px-3 py-3 text-xs text-slate-500 dark:text-zinc-400 max-w-[280px] break-words leading-relaxed">
                                  {item.note || item.matchReason || '-'}
                                </td>
                                <td className="px-4 py-3 text-right whitespace-nowrap">
                                  <div className="flex items-center justify-end gap-2">
                                    {item.missingOnTarget && (
                                      <Button
                                        size="xs"
                                        variant="secondary"
                                        disabled={resyncingMissingMode !== null}
                                        onClick={() =>
                                          handleResyncMissing('restore_mapped', [
                                            item.track.trackId,
                                          ])
                                        }
                                      >
                                        <Play className="size-3 text-blue-600 dark:text-blue-400" />
                                        {t('补回', 'Restore')}
                                      </Button>
                                    )}
                                    <span className="text-xs text-slate-500 dark:text-zinc-400 font-mono">
                                      {formatDuration(item.track.durationMs)}
                                    </span>
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  )}

                  {diffTab === 'onlyInTarget' && (
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-zinc-950/60 border-b border-slate-200 dark:border-zinc-800 sticky top-0 z-10">
                          <th className="pl-4 pr-2 py-2.5 w-8">
                            {visibleTargetIds.length > 0 && (
                              <input
                                type="checkbox"
                                checked={allVisibleTargetSelected}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedTargetIds((prev) => [
                                      ...new Set([...prev, ...visibleTargetIds]),
                                    ]);
                                  } else {
                                    setSelectedTargetIds((prev) =>
                                      prev.filter((id) => !visibleTargetIds.includes(id)),
                                    );
                                  }
                                }}
                                aria-label={t(
                                  '全选当前仅目标歌单有的曲目',
                                  'Select all target-only tracks',
                                )}
                                className="rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500"
                              />
                            )}
                          </th>
                          <th className="px-3 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                            {t('曲目', 'Track')}
                          </th>
                          <th className="px-3 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                            {t('状态', 'Status')}
                          </th>
                          <th className="px-3 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                            {t('差异说明', 'Details')}
                          </th>
                          <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 text-right whitespace-nowrap">
                            {t('操作', 'Actions')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-zinc-800">
                        {visibleTargetList.length === 0 ? (
                          <tr>
                            <td
                              colSpan={5}
                              className="px-4 py-8 text-center text-xs text-slate-500 dark:text-zinc-400"
                            >
                              {diffResult.onlyInTarget.length === 0
                                ? t('目标歌单没有多余曲目！', 'No extra tracks in the target playlist!')
                                : t('无符合搜索条件的差异曲目。', 'No matching tracks found.')}
                            </td>
                          </tr>
                        ) : (
                          visibleTargetList.map((item, idx) => {
                            const rowKey = `onlyT-${item.track.trackId}-${idx}`;
                            const checked = selectedTargetIds.includes(item.track.trackId);
                            return (
                              <tr
                                key={rowKey}
                                className="hover:bg-slate-50 dark:hover:bg-zinc-800/50 align-top"
                              >
                                <td className="pl-4 pr-2 py-3">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) => {
                                      const id = item.track.trackId;
                                      setSelectedTargetIds((prev) =>
                                        e.target.checked
                                          ? [...new Set([...prev, id])]
                                          : prev.filter((x) => x !== id),
                                      );
                                    }}
                                    aria-label={t(`选择 ${item.track.title}`, `Select ${item.track.title}`)}
                                    className="mt-0.5 rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500"
                                  />
                                </td>
                                <td className="px-3 py-3 min-w-[200px]">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="text-[13px] font-medium text-slate-900 dark:text-zinc-100 break-words">
                                      {item.track.title}
                                    </span>
                                    <TrackOpenLinks track={item.track} compact />
                                  </div>
                                  <div className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 truncate max-w-[260px]">
                                    {item.track.artists.join(' / ')}
                                    {item.track.album ? ` · ${item.track.album}` : ''}
                                  </div>
                                </td>
                                <td className="px-3 py-3 whitespace-nowrap">
                                  {item.mappingStatus && item.mappingStatus !== 'UNSYNCED' ? (
                                    <MappingStatusBadge status={item.mappingStatus} />
                                  ) : (
                                    <Pill tone="neutral">{t('目标独有', 'Target Only')}</Pill>
                                  )}
                                </td>
                                <td className="px-3 py-3 text-xs text-slate-500 dark:text-zinc-400 max-w-[240px] break-words leading-relaxed">
                                  {item.note || item.matchReason || '-'}
                                </td>
                                <td className="px-4 py-3 text-right whitespace-nowrap">
                                  <div className="flex items-center justify-end gap-1.5">
                                    {!isDiffSourceReadOnly && (
                                      <Button
                                        size="xs"
                                        variant="secondary"
                                        loading={copyingToSourceKey === rowKey}
                                        onClick={() =>
                                          handleCopyOnlyInTargetToSource([item.track], rowKey)
                                        }
                                        title={t(
                                          `转存到${diffSourceLabel}「${diffResult.sourcePlaylistName}」`,
                                          `Copy to ${diffSourceLabel} "${diffResult.sourcePlaylistName}"`,
                                        )}
                                      >
                                        {copyingToSourceKey !== rowKey && (
                                          <ArrowLeftRight className="size-3 text-blue-600 dark:text-blue-400" />
                                        )}
                                        {isMultiSourceDiff
                                          ? t('转存至主源', 'To Primary')
                                          : t('转存至源', 'To Source')}
                                      </Button>
                                    )}
                                    <Button
                                      size="xs"
                                      variant="ghost"
                                      onClick={() => openCopyModal('TARGET', [item.track])}
                                      title={t('转存到其他任意歌单', 'Copy to another playlist')}
                                    >
                                      <FolderOutput className="size-3" />
                                      {t('其他', 'Other')}
                                    </Button>
                                    <Button
                                      size="xs"
                                      variant="ghost"
                                      loading={removingDiffKey === rowKey}
                                      onClick={() =>
                                        handleRemoveDiffTracks(
                                          'TARGET',
                                          [item.track.trackId],
                                          false,
                                          rowKey,
                                        )
                                      }
                                      className="text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                                      title={t('从目标歌单移除', 'Remove from target playlist')}
                                    >
                                      {removingDiffKey !== rowKey && <Trash2 className="size-3" />}
                                      {t('删除', 'Remove')}
                                    </Button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  )}

                  {diffTab === 'duplicates' && (
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-zinc-950/60 border-b border-slate-200 dark:border-zinc-800 sticky top-0 z-10">
                          <th className="pl-4 pr-2 py-2.5 w-8">
                            {visibleDupList.length > 0 && (
                              <input
                                type="checkbox"
                                checked={allVisibleDupsSelected}
                                onChange={(e) => {
                                  const allKeys = visibleDupList.map((item, idx) =>
                                    makeDupKey(item, idx),
                                  );
                                  if (e.target.checked) {
                                    setSelectedDupKeys((prev) => [
                                      ...new Set([...prev, ...allKeys]),
                                    ]);
                                  } else {
                                    setSelectedDupKeys((prev) =>
                                      prev.filter((k) => !allKeys.includes(k)),
                                    );
                                  }
                                }}
                                aria-label={t('全选当前显示的重复副本', 'Select all visible duplicates')}
                                className="rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500"
                              />
                            )}
                          </th>
                          <th className="px-3 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                            {t('副本曲目', 'Duplicate Track')}
                          </th>
                          <th className="px-3 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                            {t('判定为重复 / 多版本的原因', 'Reason')}
                          </th>
                          <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 text-right whitespace-nowrap">
                            {t('操作', 'Actions')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-zinc-800">
                        {visibleDupList.length === 0 ? (
                          <tr>
                            <td
                              colSpan={4}
                              className="px-4 py-8 text-center text-xs text-slate-500 dark:text-zinc-400"
                            >
                              {allDuplicates.length === 0
                                ? t(
                                    '两端歌单均未检测到重复或多版本副本。',
                                    'No duplicates or alternate editions detected on either side.',
                                  )
                                : t('无符合搜索条件的重复副本。', 'No matching duplicates found.')}
                            </td>
                          </tr>
                        ) : (
                          visibleDupList.map((item, idx) => {
                            const key = makeDupKey(item, idx);
                            const checked = selectedDupKeys.includes(key);
                            return (
                              <tr
                                key={key}
                                className="hover:bg-slate-50 dark:hover:bg-zinc-800/50 align-top"
                              >
                                <td className="pl-4 pr-2 py-3">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) => {
                                      setSelectedDupKeys((prev) =>
                                        e.target.checked
                                          ? [...new Set([...prev, key])]
                                          : prev.filter((k) => k !== key),
                                      );
                                    }}
                                    aria-label={t(
                                      `选择副本 ${item.track.title}`,
                                      `Select duplicate ${item.track.title}`,
                                    )}
                                    className="mt-0.5 rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500"
                                  />
                                </td>
                                <td className="px-3 py-3 min-w-[210px]">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="text-[13px] font-medium text-slate-900 dark:text-zinc-100 break-words">
                                      {item.track.title}
                                    </span>
                                    <TrackOpenLinks track={item.track} compact />
                                    <Pill tone={item.side === 'TARGET' ? 'info' : 'warning'}>
                                      {item.side === 'TARGET'
                                        ? t('目标歌单', 'Target')
                                        : t('源歌单', 'Source')}
                                    </Pill>
                                    {item.sameTrackIdDuplicate && (
                                      <Pill tone="error">{t('同 ID 重复', 'Same ID')}</Pill>
                                    )}
                                  </div>
                                  <div className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 truncate max-w-[260px]">
                                    {item.track.artists.join(' / ')}
                                    {item.track.album ? ` · ${item.track.album}` : ''}
                                  </div>
                                </td>
                                <td className="px-3 py-3 text-xs text-slate-600 dark:text-zinc-300 max-w-[340px] break-words leading-relaxed">
                                  <div>{item.reason}</div>
                                  <div className="text-[11px] text-slate-400 dark:text-zinc-500 mt-1">
                                    {t('对应曲目：', 'Matched track: ')}
                                    {item.matchedCounterpart.title} -{' '}
                                    {item.matchedCounterpart.artists.join(' / ')}
                                    {item.primarySameSideTrack && !item.sameTrackIdDuplicate
                                      ? t(
                                          ` · 本侧保留版：${item.primarySameSideTrack.title}${
                                            item.primarySameSideTrack.album
                                              ? `（${item.primarySameSideTrack.album}）`
                                              : ''
                                          }`,
                                          ` · Kept on this side: ${item.primarySameSideTrack.title}${
                                            item.primarySameSideTrack.album
                                              ? ` (${item.primarySameSideTrack.album})`
                                              : ''
                                          }`,
                                        )
                                      : ''}
                                  </div>
                                </td>
                                <td className="px-4 py-3 text-right whitespace-nowrap">
                                  <div className="flex items-center justify-end gap-1.5">
                                    <Button
                                      size="xs"
                                      variant="secondary"
                                      onClick={() => openCopyModal(item.side, [item.track])}
                                    >
                                      <FolderOutput className="size-3" />
                                      {t('转存', 'Copy')}
                                    </Button>
                                    <Button
                                      size="xs"
                                      variant="secondary"
                                      loading={removingDiffKey === key}
                                      onClick={() =>
                                        handleDeduplicateItems(item.side, [item], key)
                                      }
                                      title={
                                        item.sameTrackIdDuplicate
                                          ? t(
                                              '移除多余同 ID 重复项并安全保留 1 首',
                                              'Remove extra same-ID duplicates and safely keep 1 copy',
                                            )
                                          : item.primarySameSideTrack
                                            ? t(
                                                `移除此多余副本，保留本侧主版本「${item.primarySameSideTrack.title}」`,
                                                `Remove this extra copy and keep "${item.primarySameSideTrack.title}"`,
                                              )
                                            : t('从该歌单移除此重复副本', 'Remove this duplicate from playlist')
                                      }
                                    >
                                      {removingDiffKey !== key && (
                                        <RotateCcw className="size-3 text-blue-600 dark:text-blue-400" />
                                      )}
                                      {item.sameTrackIdDuplicate
                                        ? t('去重(留1首)', 'Dedup (Keep 1)')
                                        : t('去重', 'Dedup')}
                                    </Button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Copy / Move Diff Tracks to Another Playlist Modal */}
      {(() => {
        const originAcc = copyModalPayload
          ? accounts.find(
              (a) =>
                a.id ===
                (copyModalPayload.sourceSide === 'TARGET'
                  ? diffResult?.targetAccountId
                  : diffResult?.sourceAccountId),
            )
          : undefined;
        const destAcc = accounts.find((a) => a.id === copyDestAccountId);
        const isCrossPlatform = Boolean(
          originAcc && destAcc && originAcc.platform !== destAcc.platform,
        );

        return (
          <Modal
            open={Boolean(copyModalPayload)}
            onClose={() => setCopyModalPayload(null)}
            size="md"
            title={t('同步 / 转存到另一个歌单', 'Copy / Move to Another Playlist')}
            description={
              copyModalPayload
                ? t(
                    `准备将 ${copyModalPayload.tracks.length} 首曲目写入指定歌单（例如备用歌单、收藏合集或其他平台歌单）。`,
                    `Ready to write ${copyModalPayload.tracks.length} track(s) to another playlist (e.g. a backup playlist, collection, or another platform).`,
                  )
                : undefined
            }
            footer={
              <>
                <Button variant="secondary" onClick={() => setCopyModalPayload(null)}>
                  {t('取消', 'Cancel')}
                </Button>
                <Button
                  type="submit"
                  form="copy-diff-tracks-form"
                  variant="primary"
                  loading={copySubmitting}
                  disabled={!copyDestAccountId || !copyDestPlaylistId.trim()}
                >
                  {copySubmitting
                    ? t('转存中...', 'Copying...')
                    : copyRemoveAfter
                      ? t('转存并从原歌单移除', 'Copy & Remove from Origin')
                      : t('开始转存', 'Start Copy')}
                </Button>
              </>
            }
          >
            {copyModalPayload && (
              <form
                id="copy-diff-tracks-form"
                onSubmit={handleConfirmCopyToPlaylist}
                className="space-y-4"
              >
                <div className="rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 px-3 py-2.5 text-xs text-slate-600 dark:text-zinc-300 space-y-1">
                  <div className="font-medium text-slate-900 dark:text-zinc-100">
                    {t(
                      `已选曲目（${copyModalPayload.tracks.length} 首）`,
                      `Selected Tracks (${copyModalPayload.tracks.length})`,
                    )}
                  </div>
                  <div className="text-slate-500 dark:text-zinc-400 line-clamp-2">
                    {copyModalPayload.tracks
                      .slice(0, 5)
                      .map((track) => `${track.title} - ${track.artists.join('/')}`)
                      .join(t('；', '; '))}
                    {copyModalPayload.tracks.length > 5
                      ? t(
                          ` 等共 ${copyModalPayload.tracks.length} 首`,
                          ` (${copyModalPayload.tracks.length} total)`,
                        )
                      : ''}
                  </div>
                </div>

                <FormField label={t('转存目标账号', 'Destination Account')} htmlFor="copy-dest-account">
                  <Select
                    id="copy-dest-account"
                    value={copyDestAccountId}
                    onChange={(e) => {
                      setCopyDestAccountId(e.target.value);
                      setCopyDestPlaylistId('');
                    }}
                    required
                    options={buildAccountSelectOptions(
                      t('请选择目标平台账号...', 'Select destination account...'),
                    )}
                  />
                </FormField>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                      {t('选择目标歌单', 'Select Destination Playlist')}
                    </span>
                    {copyDestAccountId && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        loading={copyCreatingPlaylist}
                        onClick={handleCreateCopyDestPlaylist}
                        className="text-blue-600 dark:text-blue-400"
                      >
                        {!copyCreatingPlaylist && <FolderPlus className="size-3.5" />}
                        {t('新建歌单', 'New Playlist')}
                      </Button>
                    )}
                  </div>

                  {copyDestPlaylists.length > 0 && (
                    <Select
                      id="copy-dest-playlist-select"
                      value={copyDestPlaylistId}
                      onChange={(e) => setCopyDestPlaylistId(e.target.value)}
                    >
                      <option value="">
                        {t('从账号歌单选择...', 'Select from account playlists...')}
                      </option>
                      {copyDestPlaylists.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                          {p.trackCount !== undefined
                            ? t(` (${p.trackCount} 首)`, ` (${p.trackCount} tracks)`)
                            : ''}
                        </option>
                      ))}
                    </Select>
                  )}

                  <Input
                    id="copy-dest-playlist-id"
                    mono
                    value={copyDestPlaylistId}
                    onChange={(e) => setCopyDestPlaylistId(e.target.value)}
                    required
                    placeholder={t('或直接输入目标歌单 ID', 'Or enter destination playlist ID')}
                  />
                </div>

                {isCrossPlatform && (
                  <AlertBanner
                    tone="info"
                    title={t('跨平台转存模式', 'Cross-Platform Copy Mode')}
                    description={t(
                      '当前目标账号与曲目来源属于不同平台，系统将自动使用本规则的版本偏好与匹配引擎搜索对应曲目后写入。',
                      'The destination account is on a different platform. Tracks will be matched automatically using this rule\'s version policy before writing.',
                    )}
                  />
                )}

                <label className="flex items-start gap-2.5 p-3 rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={copyRemoveAfter}
                    onChange={(e) => setCopyRemoveAfter(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500"
                  />
                  <div className="space-y-0.5">
                    <div className="text-xs font-medium text-slate-900 dark:text-zinc-100">
                      {t('转存成功后从原歌单移除（移动）', 'Remove from origin playlist after copying (Move)')}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                      {t(
                        '仅移除成功写入或目标歌单已存在的曲目；跨平台未找到的曲目不会被误删。',
                        'Only removes tracks that were successfully copied or already exist in the destination; unmatched cross-platform tracks are kept.',
                      )}
                    </div>
                  </div>
                </label>
              </form>
            )}
          </Modal>
        );
      })()}

      {/* Dry Run Preview Modal */}
      <Modal
        open={Boolean(dryRunResult)}
        onClose={() => setDryRunResult(null)}
        size="xl"
        title={t('试运行匹配预览 (Dry Run)', 'Dry Run Match Preview')}
        description={
          dryRunResult
            ? t(
                `未修改目标歌单。${
                  (dryRunResult.sourceBreakdown?.length ?? 0) > 1
                    ? `多源合并去重后共 ${dryRunResult.totalSourceTracks} 首`
                    : `源歌单共 ${dryRunResult.totalSourceTracks} 首`
                }，本次抽样预览 ${dryRunResult.items.length} 首待新增曲目的匹配结果${
                  dryRunResult.summary.toRemove
                    ? `，另检测到 ${dryRunResult.summary.toRemove} 首镜像待移除曲目`
                    : ''
                }。`,
                `No changes made to the target playlist. ${
                  (dryRunResult.sourceBreakdown?.length ?? 0) > 1
                    ? `${dryRunResult.totalSourceTracks} merged source track(s)`
                    : `${dryRunResult.totalSourceTracks} source track(s)`
                }; previewing ${dryRunResult.items.length} pending addition(s)${
                  dryRunResult.summary.toRemove
                    ? ` and ${dryRunResult.summary.toRemove} mirror removal(s)`
                    : ''
                }.`,
              )
            : undefined
        }
        footer={
          <Button variant="secondary" onClick={() => setDryRunResult(null)}>
            {t('关闭预览', 'Close Preview')}
          </Button>
        }
      >
        {dryRunResult && (
          <div className="space-y-4">
            {/* Multi-Source Breakdown & Cross-Source Dedup Summary */}
            {((dryRunResult.crossSourceDedupCount ?? 0) > 0 ||
              (dryRunResult.sourceBreakdown && dryRunResult.sourceBreakdown.length > 1)) && (
              <div className="rounded-lg bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-900/60 px-3.5 py-2.5 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  {dryRunResult.sourceBreakdown && dryRunResult.sourceBreakdown.length > 1 && (
                    <Pill tone="info" mono>
                      {t(
                        `多源聚合 · ${dryRunResult.sourceBreakdown.length}→1`,
                        `Multi-source · ${dryRunResult.sourceBreakdown.length}→1`,
                      )}
                    </Pill>
                  )}
                  {(dryRunResult.crossSourceDedupCount ?? 0) > 0 && (
                    <Pill tone="success" mono>
                      {t(
                        `跨源去重 ${dryRunResult.crossSourceDedupCount} 首`,
                        `${dryRunResult.crossSourceDedupCount} Cross-Source Deduped`,
                      )}
                    </Pill>
                  )}
                </div>
                {dryRunResult.sourceBreakdown && dryRunResult.sourceBreakdown.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-zinc-300">
                    {dryRunResult.sourceBreakdown.map((src, i) => (
                      <span
                        key={`${src.accountId}-${src.playlistId}-${i}`}
                        className="inline-flex items-center gap-1.5 rounded-md bg-white/80 dark:bg-zinc-900/80 border border-slate-200/80 dark:border-zinc-800 px-2 py-0.5 text-[11.5px]"
                      >
                        <PlatformLogo platform={src.platform} className="size-3.5" />
                        <span className="truncate max-w-[160px]">
                          {src.playlistName || src.playlistId}
                        </span>
                        <span className="font-mono text-slate-500 dark:text-zinc-400">
                          {t(`${src.rawCount} 首`, `${src.rawCount} tracks`)}
                        </span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Summary KPI Strip */}
            <div className="flex flex-wrap items-baseline gap-x-8 gap-y-3 border-b border-slate-200 dark:border-zinc-800 pb-4">
              <div className="space-y-1">
                <div className="text-xs text-slate-500 dark:text-zinc-400">
                  {t('本次预览', 'Previewed')}
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100 tabular-nums">
                    {dryRunResult.items.length}
                  </span>
                  <span className="text-xs text-slate-500 dark:text-zinc-400 font-mono">
                    {t(`/ ${dryRunResult.totalSourceTracks} 首`, `/ ${dryRunResult.totalSourceTracks}`)}
                  </span>
                </div>
              </div>

              <div className="space-y-1">
                <StatusDot
                  tone="success"
                  label={
                    <span className="text-xs text-slate-500 dark:text-zinc-400">
                      {t('精确命中', 'Synced')}
                    </span>
                  }
                />
                <div className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100 tabular-nums">
                  {dryRunResult.summary.synced}
                </div>
              </div>

              <div className="space-y-1">
                <StatusDot
                  tone="warning"
                  label={
                    <span className="text-xs text-slate-500 dark:text-zinc-400">
                      {t('版本降级', 'Degraded')}
                    </span>
                  }
                />
                <div className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100 tabular-nums">
                  {dryRunResult.summary.degraded}
                </div>
              </div>

              <div className="space-y-1">
                <StatusDot
                  tone="info"
                  label={
                    <span className="text-xs text-slate-500 dark:text-zinc-400">
                      {t('待人工确认', 'Needs Review')}
                    </span>
                  }
                />
                <div className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100 tabular-nums">
                  {dryRunResult.summary.needsReview}
                </div>
              </div>

              <div className="space-y-1">
                <StatusDot
                  tone="error"
                  label={
                    <span className="text-xs text-slate-500 dark:text-zinc-400">
                      {t('未找到', 'Not Found')}
                    </span>
                  }
                />
                <div className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100 tabular-nums">
                  {dryRunResult.summary.notFound}
                </div>
              </div>

              {Boolean(dryRunResult.summary.toRemove) && (
                <div className="space-y-1">
                  <StatusDot
                    tone="error"
                    label={
                      <span className="text-xs text-slate-500 dark:text-zinc-400">
                        {t('镜像待移除', 'To Remove')}
                      </span>
                    }
                  />
                  <div className="text-2xl font-semibold tracking-tight text-rose-600 dark:text-rose-400 tabular-nums">
                    -{dryRunResult.summary.toRemove}
                  </div>
                </div>
              )}
            </div>

            {dryRunResult.toRemoveTracks && dryRunResult.toRemoveTracks.length > 0 && (
              <AlertBanner
                tone="warning"
                title={t(
                  `镜像模式将从目标歌单移除以下 ${dryRunResult.toRemoveTracks.length} 首（源歌单已删除）`,
                  `Mirror mode will remove ${dryRunResult.toRemoveTracks.length} track(s) from the target playlist (deleted from source)`,
                )}
                description={dryRunResult.toRemoveTracks
                  .map((track) => `${track.title} - ${track.artists.join('/')}`)
                  .join(t('；', '; '))}
              />
            )}

            {/* Preview Table */}
            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 overflow-hidden bg-white dark:bg-zinc-900">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-zinc-950/60 border-b border-slate-200 dark:border-zinc-800">
                      <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                        {t('源曲目', 'Source Track')}
                      </th>
                      <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                        {t('匹配状态', 'Match Status')}
                      </th>
                      <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                        {t('目标候选', 'Target Candidate')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-zinc-800">
                    {dryRunResult.items.length === 0 ? (
                      <tr>
                        <td
                          colSpan={3}
                          className="px-4 py-8 text-center text-xs text-slate-500 dark:text-zinc-400"
                        >
                          {t('源歌单暂无待新增曲目。', 'No pending source tracks to add.')}
                        </td>
                      </tr>
                    ) : (
                      dryRunResult.items.map((item, idx) => (
                        <tr
                          key={`${item.sourceTrack.trackId}-${idx}`}
                          className="hover:bg-slate-50 dark:hover:bg-zinc-800/50 align-top"
                        >
                          <td className="px-4 py-3 min-w-[200px]">
                            <div className="space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[13px] font-medium text-slate-900 dark:text-zinc-100">
                                  {item.sourceTrack.title}
                                </span>
                                <VersionBadge version={item.sourceVersion} />
                              </div>
                              <div className="text-xs text-slate-500 dark:text-zinc-400">
                                {item.sourceTrack.artists.join(' / ')}
                                {item.sourceTrack.album ? ` · ${item.sourceTrack.album}` : ''}
                              </div>
                            </div>
                          </td>

                          <td className="px-4 py-3 whitespace-nowrap">
                            <div className="flex flex-col items-start gap-1">
                              <MappingStatusBadge status={item.status} />
                              {item.alreadyInTarget && (
                                <span className="text-[11px] text-slate-400 dark:text-zinc-500">
                                  {t('目标已存在（跳过）', 'Already in target (skipped)')}
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="px-4 py-3 min-w-[240px]">
                            <div className="space-y-1">
                              {item.selectedCandidate ? (
                                <>
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-[13px] font-medium text-slate-900 dark:text-zinc-100">
                                      {item.selectedCandidate.track.title}
                                    </span>
                                    <VersionBadge version={item.selectedCandidate.versionType} />
                                    <Pill tone="info" mono>
                                      {(item.selectedCandidate.score * 100).toFixed(0)}%
                                    </Pill>
                                  </div>
                                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                                    {item.selectedCandidate.track.artists.join(' / ')}
                                    {item.selectedCandidate.track.album
                                      ? ` · ${item.selectedCandidate.track.album}`
                                      : ''}
                                  </div>
                                </>
                              ) : (
                                <div className="text-xs font-medium text-rose-600 dark:text-rose-400">
                                  {t('未自动选定候选', 'No candidate auto-selected')}
                                </div>
                              )}
                              {item.reason && (
                                <div className="text-[11.5px] text-slate-400 dark:text-zinc-500 leading-relaxed">
                                  {item.reason}
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
