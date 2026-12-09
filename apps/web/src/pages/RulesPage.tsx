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
  MappingStatusBadge,
  PLATFORM_LABELS,
  PlatformBadge,
  SYNC_MODE_LABELS,
  SyncModeBadge,
  VERSION_POLICY_LABELS,
  VersionBadge,
} from '../components/Badges';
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
            tag: '安全推荐',
            icon: <ArrowRight className="size-4" />,
            desc: '只将源歌单新增曲目追加到目标歌单，永不删歌，支持一对多平台同步。',
          },
          {
            mode: 'MIRROR' as SyncMode,
            tag: '同步删曲',
            icon: <RefreshCw className="size-3.5" />,
            desc: '源歌单新增或删歌时同步更新目标歌单，自带 30% 防误删熔断保护。',
          },
          {
            mode: 'BIDIRECTIONAL' as SyncMode,
            tag: '两端互通',
            icon: <ArrowLeftRight className="size-4" />,
            desc: '两端歌单互相同步新增与删除，基于三方快照差分防循环与误删。',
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
                  {SYNC_MODE_LABELS[item.mode].label}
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
      onNotify('双向同步仅支持 1 ↔ 1，已自动清空附加源歌单');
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
      onNotify('双向同步仅支持 1 ↔ 1，已自动清空附加源歌单');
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
      onNotify('请先选择目标平台账号', true);
      return;
    }
    const srcName = sourcePlaylists.find((p) => p.id === sourcePlaylistId)?.name;
    const defaultName = srcName || name.trim() || 'Tunesync 同步歌单';
    const playlistName = window.prompt('请输入新建目标歌单的名称：', defaultName);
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
      onNotify(`已新建目标歌单「${created.name}」并自动选中`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setCreatingPlaylistKey(null);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const validTargets = targets.filter((t) => t.accountId && t.playlistId.trim());
    if (validTargets.length === 0) {
      onNotify('请至少填写一个完整的目标平台与目标歌单 ID', true);
      return;
    }

    if (
      syncMode !== 'BIDIRECTIONAL' &&
      extraSourceSlots.some((s) => !s.accountId || !s.playlistId.trim())
    ) {
      onNotify('请完整填写所有附加源歌单的账号与歌单 ID，或先移除空白项', true);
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
          onNotify('源歌单与目标歌单不能完全相同，请更换目标账号或目标歌单', true);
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
            ? `${srcName ?? sourcePlaylistId} 等 ${1 + extraSourcesPayload.length} 源`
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
          ? `已创建 ${validTargets.length} 条多平台联动同步规则`
          : extraSourcesPayload.length > 0
            ? `已创建多源聚合规则（${1 + extraSourcesPayload.length} → 1）`
            : '同步规则创建成功',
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
      onNotify('请先选择目标平台账号', true);
      return;
    }
    const defaultName = editSourcePlaylistName.trim() || editName.trim() || 'Tunesync 同步歌单';
    const playlistName = window.prompt('请输入新建目标歌单的名称：', defaultName);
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
      onNotify(`已新建目标歌单「${created.name}」并自动选中`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setEditCreatingTargetPlaylist(false);
    }
  };

  const handleResetRuleState = async (mode: 'unmatched' | 'snapshots' | 'all') => {
    if (!editingRule) return;
    const confirmMessages: Record<'unmatched' | 'snapshots' | 'all', string> = {
      unmatched:
        '确定重置本规则的未找到、待审核及已忽略记录吗？已成功同步的曲目不受影响，下次同步将重新搜索匹配这些曲目。',
      snapshots:
        '确定重建本规则的源/目标基准快照吗？不会删除歌单里的歌曲，下次同步将重新记录当前两端曲目状态。',
      all: '确定清空本规则的全部曲目映射与快照吗？不会删除任何歌单里的歌曲，下次同步将全量重新对账。',
    };
    if (!confirm(confirmMessages[mode])) return;

    setResettingStateMode(mode);
    try {
      const res = await api.resetRuleState(editingRule.id, mode);
      const summary =
        mode === 'snapshots'
          ? `已清理 ${res.deletedSnapshots} 份基准快照`
          : `已清理 ${res.deletedMappings} 条映射记录${
              res.deletedSnapshots > 0 ? `、${res.deletedSnapshots} 份快照` : ''
            }`;
      await onRefresh();
      onNotify(`${summary}，下次同步生效`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setResettingStateMode(null);
    }
  };

  const handleCloneRule = (rule: SyncRuleDto) => {
    setName(`${rule.name} (副本)`);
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
    onNotify(`已将「${rule.name}」配置填充至新建表单，请修改目标或源歌单后创建`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRule) return;

    const trimmedSrcPl = editSourcePlaylistId.trim();
    const trimmedDstPl = editTargetPlaylistId.trim();
    if (!editSourceAccountId || !trimmedSrcPl || !editTargetAccountId || !trimmedDstPl) {
      onNotify('请完整填写源账号、源歌单 ID 与目标账号、目标歌单 ID', true);
      return;
    }

    const activeEditExtras = editSyncMode === 'BIDIRECTIONAL' ? [] : editExtraSourceSlots;
    if (activeEditExtras.some((s) => !s.accountId || !s.playlistId.trim())) {
      onNotify('请完整填写所有附加源歌单的账号与歌单 ID，或先移除空白项', true);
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
        onNotify('源歌单与目标歌单不能完全相同，请更换账号或歌单', true);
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
          ? '同步规则已更新，并已自动重置旧歌单快照以防误删'
          : '同步规则已更新',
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
        `确定清除${targetIds ? `所选 ${targetIds.length} 首` : '全部缺失'}曲目的旧映射并立即重新搜索匹配同步吗？`,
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
    const sideLabel = side === 'SOURCE' ? '源歌单' : '目标歌单';
    const confirmText = keepOne
      ? `确定对${sideLabel}中这 ${trackIds.length} 首同 ID 重复曲目执行去重吗？（将移除多余副本并安全保留 1 首）`
      : `确定从${sideLabel}中移除这 ${trackIds.length} 首曲目吗？（不会删除你的资料库原曲）${
          hasSameIdDuplicate
            ? '\n\n⚠️ 注意：所选条目中包含「同 ID 重复项」，建议点击单行「去重」以保留 1 首。'
            : ''
        }`;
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

    const sideLabel = side === 'SOURCE' ? '源歌单' : '目标歌单';
    let confirmText = '';
    if (sameIdIds.length > 0 && diffIdIds.length === 0) {
      confirmText = `确定对${sideLabel}中这 ${sameIdIds.length} 首同 ID 重复曲目执行去重吗？（将移除多余条目并安全保留 1 首）`;
    } else if (diffIdIds.length > 0 && sameIdIds.length === 0) {
      confirmText = `确定对${sideLabel}中这 ${diffIdIds.length} 条重复/多版本副本执行去重吗？（将移除所选多余副本，保留本侧主版本，不会删除你的资料库原曲）`;
    } else {
      confirmText =
        `确定对${sideLabel}中这 ${allIds.length} 条重复副本执行去重吗？\n\n` +
        `• 同 ID 重复（${sameIdIds.length} 首）：安全保留 1 首\n` +
        `• 多版本 / 不同专辑副本（${diffIdIds.length} 首）：移除所选副本，保留本侧主版本`;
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
      onNotify('请先选择目标平台账号', true);
      return;
    }
    const defaultName = diffResult
      ? `${diffResult.ruleName} - 备用/多版本`
      : 'Tunesync 转存歌单';
    const playlistName = window.prompt('请输入新建目标歌单的名称：', defaultName);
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
      onNotify(`已新建歌单「${created.name}」并自动选中`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setCopyCreatingPlaylist(false);
    }
  };

  const handleCopyOnlyInTargetToSource = async (tracks: CanonicalTrack[], busyKey = 'batch') => {
    if (!diffResult || tracks.length === 0) return;
    const isMultiSource = (diffResult.sources?.length ?? 1) > 1;
    const srcLabel = isMultiSource ? '主源歌单' : '源歌单';
    const srcAcc = accounts.find((a) => a.id === diffResult.sourceAccountId);
    if (isPublicOnlyAccount(srcAcc)) {
      const pName = srcAcc ? PLATFORM_LABELS[srcAcc.platform] : '当前平台';
      onNotify(
        `${srcLabel}账号为 ${pName}「公开歌单只读模式」，无法写入歌单。请先在「账号授权」使用完整读写模式绑定 ${pName}。`,
        true,
      );
      return;
    }
    const crossHint =
      diffResult.sourcePlatform !== diffResult.targetPlatform
        ? '（跨平台将自动搜索匹配对应曲目后写入）'
        : '';
    if (
      !confirm(
        `确定将这 ${tracks.length} 首曲目批量转存到${srcLabel}「${diffResult.sourcePlaylistName}」吗？${crossHint}`,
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
      onNotify('请选择转存目标账号与歌单', true);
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
      ? `- 多源汇聚（${diff.sources!.length} 个来源：${diff.sources!
          .map((s) => s.playlistName || s.playlistId)
          .join(' + ')}）：合并去重后 ${diff.sourceCount} 首${
          (diff.crossSourceDedupCount ?? 0) > 0
            ? `（跨源去重 ${diff.crossSourceDedupCount} 首）`
            : ''
        }`
      : `- 源歌单（${diff.sourcePlaylistName}）：${diff.sourceCount} 首`;

    const md = [
      `# 歌单差异对比：${diff.ruleName}`,
      '',
      sourceLine,
      `- 目标歌单（${diff.targetPlaylistName}）：${diff.targetCount} 首`,
      `- 两端共有：${diff.matchedCount} 首`,
      `- 仅源歌单有：${diff.onlyInSource.length} 首`,
      `- 仅目标歌单有：${diff.onlyInTarget.length} 首`,
      '',
      `## 仅源歌单有（${diff.onlyInSource.length}）`,
      '',
      '| 歌名 | 歌手 | 专辑 | 状态 | 说明 |',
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
      `## 仅目标歌单有（${diff.onlyInTarget.length}）`,
      '',
      '| 歌名 | 歌手 | 专辑 | 说明 |',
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
    if (!confirm(`确定删除同步规则「${rule.name}」？`)) return;
    try {
      await api.deleteRule(rule.id);
      await onRefresh();
      onNotify(`已删除规则 ${rule.name}`);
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
        title="同步规则"
        description="支持单向只增（APPEND_ONLY）、主从镜像（MIRROR）与三方快照双向同步（BIDIRECTIONAL），并支持 1→N 多目标扇出及 N→1 多源聚合自动跨源去重。"
        actions={
          rules.length > 0 ? (
            <div className="flex items-center gap-2 flex-wrap">
              <Pill tone="neutral" mono>
                已启用 {enabledCount} / {rules.length}
              </Pill>
              {rules.length > 1 && (
                <Button
                  variant="secondary"
                  size="sm"
                  loading={syncingAll}
                  onClick={onSyncAllRules}
                >
                  {!syncingAll && <Play className="size-3.5 text-blue-600 dark:text-blue-400" />}
                  {syncingAll ? '批量同步中...' : '一键同步全部'}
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
                    收起新建表单
                  </>
                ) : (
                  <>
                    <Plus className="size-3.5" />
                    新建同步规则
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
                新建歌单同步规则
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                先选择同步模式，再配置来源与目标歌单，支持快捷新建目标歌单及 Live / Studio 版本偏好。
              </p>
            </div>
            <div className="flex items-center gap-2.5 shrink-0 min-h-6">
              {createOpen && <SyncModeBadge mode={syncMode} />}
              {rules.length > 0 && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-zinc-400">
                  {createOpen ? (
                    <>
                      收起
                      <ChevronUp className="size-4" />
                    </>
                  ) : (
                    <>
                      展开配置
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
                    选择同步模式
                  </span>
                </div>
                <span className="text-xs text-slate-500 dark:text-zinc-400">
                  决定歌单的同步方向与删曲策略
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
                          ? '歌单 A（双向端点）'
                          : extraSourceSlots.length > 0
                            ? '主源歌单 #1'
                            : '源歌单（主库）'}
                      </span>
                    </div>
                    <span className="text-xs text-slate-500 dark:text-zinc-400 shrink-0">
                      {syncMode === 'BIDIRECTIONAL' ? '双向读写' : '只读来源'}
                    </span>
                  </div>

                  <FormField
                    label={syncMode === 'BIDIRECTIONAL' ? '端点 A 平台账号' : '源平台账号'}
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
                        syncMode === 'BIDIRECTIONAL' ? '请选择端点 A 账号...' : '请选择源账号...',
                      )}
                    />
                  </FormField>

                  {sourcePlaylists.length > 0 && (
                    <FormField label="选择账号歌单" htmlFor="rule-source-playlist-select">
                      <Select
                        id="rule-source-playlist-select"
                        value={sourcePlaylistId}
                        onChange={(e) => setSourcePlaylistId(e.target.value)}
                      >
                        <option value="">从列表选择或下方手填 ID...</option>
                        {sourcePlaylists.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} {p.trackCount !== undefined ? `(${p.trackCount} 首)` : ''}
                          </option>
                        ))}
                      </Select>
                    </FormField>
                  )}

                  <FormField
                    label="歌单 ID / 公开歌单链接"
                    htmlFor="rule-source-playlist-id"
                  >
                    <Input
                      id="rule-source-playlist-id"
                      mono
                      value={sourcePlaylistId}
                      onChange={(e) => setSourcePlaylistId(e.target.value)}
                      required
                      placeholder="粘贴歌单 ID 或 QQ 音乐 / 网易云 / YouTube Music / Deezer / Tidal / Qobuz 歌单链接"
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
                              附加源歌单 #{idx + 2}
                            </span>
                            {slotAcc && <PlatformBadge platform={slotAcc.platform} />}
                          </div>
                          <Button
                            variant="ghost"
                            size="xs"
                            iconOnly
                            onClick={() => removeExtraSourceSlot(slot.key)}
                            aria-label="移除附加源歌单"
                            title="移除该附加源歌单"
                          >
                            <X className="size-3.5" />
                          </Button>
                        </div>

                        <FormField label="附加源平台账号" htmlFor={`extra-src-acc-${slot.key}`}>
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
                            options={buildAccountSelectOptions('请选择附加源账号...')}
                          />
                        </FormField>

                        {!isPublicOnly && slotPlaylists.length > 0 && (
                          <FormField label="选择账号歌单" htmlFor={`extra-src-pl-${slot.key}`}>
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
                              <option value="">从列表选择或下方手填 ID...</option>
                              {slotPlaylists.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name}
                                  {p.trackCount !== undefined ? ` (${p.trackCount} 首)` : ''}
                                </option>
                              ))}
                            </Select>
                          </FormField>
                        )}

                        <FormField
                          label={isPublicOnly ? '公开歌单链接 / ID' : '歌单 ID / 公开歌单链接'}
                          htmlFor={`extra-src-pl-id-${slot.key}`}
                          help={
                            isPublicOnly
                              ? '公开歌单只读模式：直接粘贴公开歌单链接或 ID 即可读取曲目。'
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
                                ? '粘贴公开歌单链接或歌单 ID'
                                : '粘贴歌单 ID 或公开歌单链接'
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
                      多源聚合（{1 + extraSourceSlots.length} → 1）：自动跨源去重后汇聚写入同一个目标总歌单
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
                      添加更多源歌单（多源聚合 N→1）
                    </Button>
                    {targets.length > 1 && (
                      <p className="text-[11.5px] text-slate-500 dark:text-zinc-400 px-1">
                        多目标扇出（1→{targets.length}）与多源聚合（N→1）不可同时启用，请先保留 1 个目标歌单。
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-[11.5px] text-slate-500 dark:text-zinc-400 px-1">
                    双向同步仅支持 1 ↔ 1 对等同步，不支持多源聚合。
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
                              ? '歌单 B（双向端点）'
                              : extraSourceSlots.length > 0
                                ? '目标总歌单（汇聚写入）'
                                : '目标歌单'}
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
                              新建歌单
                            </Button>
                          )}
                          {targets.length > 1 && (
                            <Button
                              variant="ghost"
                              size="xs"
                              iconOnly
                              onClick={() => removeTargetSlot(slot.key)}
                              aria-label="移除该目标"
                            >
                              <X className="size-3.5" />
                            </Button>
                          )}
                        </div>
                      </div>

                      <FormField
                        label={syncMode === 'BIDIRECTIONAL' ? '端点 B 平台账号' : '目标平台账号'}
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
                              ? '请选择端点 B 账号...'
                              : '请选择目标账号...',
                          )}
                        />
                      </FormField>

                      {slotPlaylists.length > 0 && (
                        <FormField
                          label={
                            syncMode === 'BIDIRECTIONAL' ? '选择可编辑歌单' : '选择可编辑目标歌单'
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
                            <option value="">请选择歌单...</option>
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
                                  {p.trackCount !== undefined ? ` (${p.trackCount} 首)` : ''}
                                  {isSameAsSource ? '（与源歌单相同）' : ''}
                                </option>
                              );
                            })}
                          </Select>
                        </FormField>
                      )}

                      <FormField
                        label={syncMode === 'BIDIRECTIONAL' ? '歌单 ID' : '目标歌单 ID'}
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
                          placeholder="Spotify Playlist ID 或 Apple Music p.xxxxxx"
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
                      ? '添加更多双向端点（批量创建多条双向规则）'
                      : '添加更多目标平台（一对多同步）'}
                  </Button>
                ) : (
                  <p className="text-[11.5px] text-slate-500 dark:text-zinc-400 px-1">
                    多源聚合（N→1）模式固定汇聚写入同一个目标总歌单。
                  </p>
                )}
              </div>
            </div>

            {hasSelfSyncTarget && (
              <AlertBanner
                tone="error"
                title="源歌单与目标歌单完全相同"
                description="不能将同一个账号的同一个歌单同步给自己，请更换目标平台账号或选择其他目标歌单。"
              />
            )}

            {isSourceReadOnlyBidirectional && (
              <AlertBanner
                tone="warning"
                title="双向同步需要源账号具备写入权限"
                description={`当前选中的源账号为 ${selectedSourceAcc ? PLATFORM_LABELS[selectedSourceAcc.platform] : '当前平台'}「公开歌单只读模式」，无法将目标歌单的歌曲反向写回。请先在「账号授权」切换为完整读写模式，或改用单向/镜像模式。`}
              />
            )}

            {hasReadOnlyTarget && (
              <AlertBanner
                tone="warning"
                title="目标账号为公开歌单只读模式"
                description="公开歌单只读模式仅支持读取，无法写入目标歌单。如需写入，请在「账号授权」改用 Cookie 或 Access Token 完整读写模式。"
              />
            )}

            {hasAppleDeleteSide && (
              <AlertBanner
                tone="info"
                title="Apple Music 删曲说明"
                description="Apple Music 歌单删曲将通过网页版内部接口仅从当前歌单移除对应曲目（不会删除资料库原曲），请确保使用浏览器 Web Token 模式。"
              />
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
              <FormField
                label="规则名称（可选）"
                htmlFor="rule-name"
                help="留空时将自动使用源歌单与目标歌单名称组合。"
              >
                <Input
                  id="rule-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="例如：华语最爱"
                />
              </FormField>

              <FormField
                label="版本偏好策略 (Live / Studio)"
                htmlFor="rule-version-policy"
                help={VERSION_POLICY_LABELS[versionPolicy].desc}
              >
                <Select
                  id="rule-version-policy"
                  value={versionPolicy}
                  onChange={(e) => setVersionPolicy(e.target.value as VersionPolicy)}
                >
                  {(Object.keys(VERSION_POLICY_LABELS) as VersionPolicy[]).map((k) => (
                    <option key={k} value={k}>
                      {VERSION_POLICY_LABELS[k].label}
                    </option>
                  ))}
                </Select>
              </FormField>

              <FormField
                label="后台轮询周期（分钟）"
                htmlFor="rule-poll-interval"
                help="范围 5–1440 分钟，按周期扫描歌单增量变化。"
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
                ? '创建中...'
                : targets.length > 1
                  ? `批量创建 ${targets.length} 条规则`
                  : extraSourceSlots.length > 0 && syncMode !== 'BIDIRECTIONAL'
                    ? `创建多源聚合规则 (${1 + extraSourceSlots.length}→1)`
                    : '创建同步规则'}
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
          title="尚未创建同步规则"
          description="连接源平台与目标平台账号后，可在上方表单创建歌单同步规则。"
        />
      ) : (
        <Card>
          <CardHeader
            title="已配置规则"
            description="支持编辑模式与策略、启停定时轮询、试运行预览、立即同步及运行中随时停止。"
            action={
              <Pill tone="neutral" mono>
                {rules.length} 条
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
                            多源聚合 · {rule.sources!.length}→1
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
                      <Pill tone="info">{VERSION_POLICY_LABELS[rule.versionPolicy].label}</Pill>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-zinc-400">
                      {isMultiSource ? (
                        <span
                          className="min-w-0 truncate max-w-2xl"
                          title={rule.sources!
                            .map((s) => s.playlistName || s.playlistId)
                            .join(' + ')}
                        >
                          多源汇聚（{rule.sources!.length} 个）：
                          <span className="font-mono text-slate-700 dark:text-zinc-200">
                            {rule.sources!
                              .map((s) => s.playlistName || s.playlistId)
                              .join(' + ')}
                          </span>
                          {rule.sourceTrackCount != null && (
                            <span className="ml-1 font-mono text-slate-900 dark:text-zinc-100 font-medium">
                              (合并 {rule.sourceTrackCount} 首)
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="min-w-0 truncate">
                          源歌单：
                          <span className="font-mono text-slate-700 dark:text-zinc-200">
                            {rule.sourcePlaylistName || rule.sourcePlaylistId}
                          </span>
                          {rule.sourceTrackCount != null && (
                            <span className="ml-1 font-mono text-slate-900 dark:text-zinc-100 font-medium">
                              ({rule.sourceTrackCount} 首)
                            </span>
                          )}
                        </span>
                      )}
                      <span className="min-w-0 truncate">
                        目标歌单：
                        <span className="font-mono text-slate-700 dark:text-zinc-200">
                          {rule.targetPlaylistName || rule.targetPlaylistId}
                        </span>
                        {rule.targetTrackCount != null && (
                          <span className="ml-1 font-mono text-slate-900 dark:text-zinc-100 font-medium">
                            ({rule.targetTrackCount} 首)
                          </span>
                        )}
                      </span>
                      {hasCounts && (
                        <Pill tone={countGap === 0 ? 'success' : 'warning'} mono>
                          {countGap === 0
                            ? '曲目数一致'
                            : countGap! > 0
                              ? `源多 ${countGap} 首`
                              : `目标多 ${Math.abs(countGap!)} 首`}
                        </Pill>
                      )}
                      <span className="font-mono whitespace-nowrap">
                        每 {rule.pollIntervalMinutes} 分钟轮询
                      </span>
                      {rule.skipInstrumental && <Pill tone="neutral">跳过伴奏</Pill>}
                      {rule.skipRemix && <Pill tone="neutral">跳过 Remix</Pill>}
                      {rule.excludeKeywords?.trim() && <Pill tone="neutral">关键词过滤</Pill>}
                      {(rule.syncMode === 'MIRROR' || rule.syncMode === 'BIDIRECTIONAL') &&
                        rule.deleteCircuitRatio != null &&
                        rule.deleteCircuitRatio !== 30 && (
                          <Pill tone="neutral" mono>
                            熔断 {rule.deleteCircuitRatio}%
                          </Pill>
                        )}
                    </div>
                    {rule.notes?.trim() && (
                      <div className="text-xs text-slate-400 dark:text-zinc-500 truncate max-w-2xl">
                        备注：{rule.notes}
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
                      title={rule.enabled ? '点击暂停定时轮询' : '点击启用定时轮询'}
                    >
                      <span
                        className={cn(
                          'size-1.5 rounded-full shrink-0',
                          rule.enabled ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-zinc-500',
                        )}
                        aria-hidden="true"
                      />
                      {rule.enabled ? '定时已启用' : '定时已暂停'}
                    </button>

                    <Button
                      variant="secondary"
                      size="sm"
                      loading={isDiffLoading}
                      onClick={() => handleOpenDiff(rule.id)}
                    >
                      {!isDiffLoading && <GitCompareArrows className="size-3.5" />}
                      {isDiffLoading ? '拉取中...' : '对比差异'}
                    </Button>

                    <Button
                      variant="secondary"
                      size="sm"
                      loading={isDryRunning}
                      onClick={() => handleDryRun(rule.id)}
                    >
                      {!isDryRunning && <Eye className="size-3.5" />}
                      {isDryRunning ? '预览中...' : '试运行预览'}
                    </Button>

                    <Button
                      variant="secondary"
                      size="sm"
                      loading={isRetryingNotFound}
                      disabled={isSyncing || isRetryingNotFound}
                      onClick={() => handleRetryRuleNotFound(rule)}
                      title={
                        isLocalMediaPlatform(rule.targetPlatform)
                          ? '触发本地媒体库扫描、跳过重试冷却并立即回补缺失曲目'
                          : '跳过重试冷却期并立即重新匹配缺失曲目'
                      }
                    >
                      {!isRetryingNotFound && (
                        <RotateCcw className="size-3.5 text-sky-600 dark:text-sky-400" />
                      )}
                      {isRetryingNotFound ? '回补中...' : '回补缺曲'}
                    </Button>

                    {isSyncing ? (
                      <Button
                        variant="danger-soft"
                        size="sm"
                        onClick={() => onCancelSyncRule(rule.id)}
                      >
                        <Square className="size-3 fill-current" />
                        停止同步
                      </Button>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => onSyncRule(rule.id)}
                      >
                        <Play className="size-3.5 text-blue-600 dark:text-blue-400" />
                        立即同步
                      </Button>
                    )}

                    <Button
                      variant="ghost"
                      size="sm"
                      iconOnly
                      onClick={() => handleCloneRule(rule)}
                      aria-label={`复制规则 ${rule.name}`}
                      title="复制为新规则"
                    >
                      <Copy className="size-3.5" />
                    </Button>

                    <Button
                      variant="ghost"
                      size="sm"
                      iconOnly
                      onClick={() => openEditModal(rule)}
                      aria-label={`编辑规则 ${rule.name}`}
                      title="编辑规则"
                    >
                      <Pencil className="size-3.5" />
                    </Button>

                    <Button
                      variant="ghost"
                      size="sm"
                      iconOnly
                      onClick={() => handleDelete(rule)}
                      aria-label={`删除规则 ${rule.name}`}
                      title="删除规则"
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
            title="编辑同步规则"
            description={
              editingRule
                ? `编辑规则配置、源与目标歌单、曲目过滤条件、安全熔断参数及维护状态。`
                : undefined
            }
            footer={
              <>
                <Button variant="secondary" onClick={() => setEditingRule(null)}>
                  取消
                </Button>
                <Button
                  type="submit"
                  form="edit-rule-form"
                  variant="primary"
                  loading={savingEdit}
                  disabled={editHasSelfSync}
                >
                  {savingEdit ? '保存中...' : '保存修改'}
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
                    { value: 'basic', label: '基础与策略' },
                    { value: 'endpoints', label: '源与目标歌单' },
                    { value: 'advanced', label: '过滤、安全与维护' },
                  ]}
                />
                {editingRule && (
                  <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
                    {editSourcePlatforms.map((platform) => (
                      <PlatformBadge key={platform} platform={platform} />
                    ))}
                    {activeEditExtras.length > 0 && (
                      <Pill tone="info" mono>
                        多源聚合 · {1 + activeEditExtras.length}→1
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
                  title="源歌单与目标歌单完全相同"
                  description="不能将同一个账号的同一个歌单同步给自己，请在「源与目标歌单」页签更换账号或歌单。"
                />
              )}

              {/* Tab 1: Basic & Strategy */}
              {editTab === 'basic' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
                    <div className="md:col-span-2">
                      <FormField label="规则名称" htmlFor="edit-rule-name">
                        <Input
                          id="edit-rule-name"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          required
                          placeholder="例如：华语最爱"
                        />
                      </FormField>
                    </div>

                    <FormField label="定时轮询开关" htmlFor="edit-rule-enabled">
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
                          {editEnabled ? '已启用定时自动同步' : '已暂停定时轮询'}
                        </span>
                        <span className="text-[11px] opacity-75">点击切换</span>
                      </button>
                    </FormField>
                  </div>

                  <div className="space-y-4">
                    <FormField label="同步模式">
                      {renderSyncModeCards(editSyncMode, handleEditSyncModeChange)}
                    </FormField>

                    <FormField
                      label="版本偏好策略 (Live / Studio)"
                      htmlFor="edit-rule-version-policy"
                      help={VERSION_POLICY_LABELS[editVersionPolicy].desc}
                    >
                      <Select
                        id="edit-rule-version-policy"
                        value={editVersionPolicy}
                        onChange={(e) => setEditVersionPolicy(e.target.value as VersionPolicy)}
                      >
                        {(Object.keys(VERSION_POLICY_LABELS) as VersionPolicy[]).map((k) => (
                          <option key={k} value={k}>
                            {VERSION_POLICY_LABELS[k].label}
                          </option>
                        ))}
                      </Select>
                    </FormField>
                  </div>

                  {editSourceReadOnlyBi && (
                    <AlertBanner
                      tone="warning"
                      title="双向同步需要源账号具备写入权限"
                      description={`当前源账号为 ${editSrcAcc ? PLATFORM_LABELS[editSrcAcc.platform] : '当前平台'}公开只读模式，无法执行 B → A 反向写入。请在「账号授权」使用 Cookie 模式绑定或改用单向/镜像模式。`}
                    />
                  )}

                  {editHasAppleDelete && (
                    <AlertBanner
                      tone="info"
                      title="Apple Music 删曲说明"
                      description="将通过 Apple Music 网页版接口仅从当前歌单移除曲目（不删除整个资料库），请确保使用浏览器 Web Token 模式。"
                    />
                  )}

                  <FormField
                    label="后台轮询周期（分钟）"
                    htmlFor="edit-rule-poll"
                    help="范围 5–1440 分钟，按周期扫描歌单增量变化。"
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
                        { label: '15 分钟', value: 15 },
                        { label: '30 分钟', value: 30 },
                        { label: '1 小时', value: 60 },
                        { label: '6 小时', value: 360 },
                        { label: '24 小时', value: 1440 },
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
                    label="规则备注（可选）"
                    htmlFor="edit-rule-notes"
                    help="记录该歌单的同步用途、维护约定等，会显示在规则列表中。"
                  >
                    <Textarea
                      id="edit-rule-notes"
                      rows={2}
                      value={editNotes}
                      onChange={(e) => setEditNotes(e.target.value)}
                      placeholder="例如：日常通勤主歌单，以 QQ 音乐为准，排除纯伴奏"
                    />
                  </FormField>
                </div>
              )}

              {/* Tab 2: Source & Target Playlists */}
              {editTab === 'endpoints' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-slate-500 dark:text-zinc-400">
                      可随时更换源/目标平台账号、歌单 ID、附加多源歌单或自定义显示名称。
                    </span>
                    <Button
                      type="button"
                      variant="secondary"
                      size="xs"
                      disabled={activeEditExtras.length > 0}
                      title={
                        activeEditExtras.length > 0
                          ? '多源聚合规则不支持直接互换源与目标'
                          : '互换源与目标方向'
                      }
                      onClick={handleSwapEditEndpoints}
                    >
                      <ArrowLeftRight className="size-3.5" />
                      互换源与目标方向
                    </Button>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                    {/* Edit Source Panel + Extra Sources */}
                    <div className="space-y-3">
                      <div className="rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 p-4 space-y-3.5">
                        <div className="flex items-center justify-between gap-2 min-h-7">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                              {activeEditExtras.length > 0 ? '主源歌单 #1' : '源歌单'}
                            </span>
                            {editSrcAcc && <PlatformBadge platform={editSrcAcc.platform} />}
                          </div>
                        </div>

                        <FormField label="源平台账号" htmlFor="edit-src-account">
                          <Select
                            id="edit-src-account"
                            value={editSourceAccountId}
                            onChange={(e) => {
                              setEditSourceAccountId(e.target.value);
                              setEditSourcePlaylistId('');
                              setEditSourcePlaylistName('');
                            }}
                            required
                            options={buildAccountSelectOptions('请选择源账号...')}
                          />
                        </FormField>

                        {editSourcePlaylists.length > 0 && (
                          <FormField label="从账号歌单选择" htmlFor="edit-src-playlist-select">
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
                              <option value="">从列表选择或下方手填 ID...</option>
                              {editSourcePlaylists.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name}
                                  {p.trackCount !== undefined ? ` (${p.trackCount} 首)` : ''}
                                </option>
                              ))}
                            </Select>
                          </FormField>
                        )}

                        <FormField label="源歌单 ID / 链接" htmlFor="edit-src-playlist-id">
                          <Input
                            id="edit-src-playlist-id"
                            mono
                            value={editSourcePlaylistId}
                            onChange={(e) => setEditSourcePlaylistId(e.target.value)}
                            required
                            placeholder="歌单 ID 或公开链接"
                          />
                        </FormField>

                        <FormField label="源歌单显示名称（可选）" htmlFor="edit-src-playlist-name">
                          <Input
                            id="edit-src-playlist-name"
                            value={editSourcePlaylistName}
                            onChange={(e) => setEditSourcePlaylistName(e.target.value)}
                            placeholder="留空则显示歌单 ID"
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
                                    附加源歌单 #{idx + 2}
                                  </span>
                                  {slotAcc && <PlatformBadge platform={slotAcc.platform} />}
                                </div>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="xs"
                                  iconOnly
                                  onClick={() => removeEditExtraSourceSlot(slot.key)}
                                  aria-label="移除附加源歌单"
                                  title="移除该附加源歌单"
                                >
                                  <X className="size-3.5" />
                                </Button>
                              </div>

                              <FormField
                                label="附加源平台账号"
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
                                  options={buildAccountSelectOptions('请选择附加源账号...')}
                                />
                              </FormField>

                              {!isPublicOnly && slotPlaylists.length > 0 && (
                                <FormField
                                  label="从账号歌单选择"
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
                                    <option value="">从列表选择或下方手填 ID...</option>
                                    {slotPlaylists.map((p) => (
                                      <option key={p.id} value={p.id}>
                                        {p.name}
                                        {p.trackCount !== undefined ? ` (${p.trackCount} 首)` : ''}
                                      </option>
                                    ))}
                                  </Select>
                                </FormField>
                              )}

                              <FormField
                                label={isPublicOnly ? '公开歌单链接 / ID' : '源歌单 ID / 链接'}
                                htmlFor={`edit-extra-pl-id-${slot.key}`}
                                help={
                                  isPublicOnly
                                    ? '公开歌单只读模式：直接粘贴公开歌单链接或 ID 即可。'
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
                                      ? '粘贴公开歌单链接或歌单 ID'
                                      : '歌单 ID 或公开链接'
                                  }
                                />
                              </FormField>

                              <FormField
                                label="附加源显示名称（可选）"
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
                                  placeholder="留空则自动使用歌单名称或 ID"
                                />
                              </FormField>
                            </div>
                          );
                        })}

                      {editSyncMode !== 'BIDIRECTIONAL' && editExtraSourceSlots.length > 0 && (
                        <div className="rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 px-3.5 py-2.5 flex items-start gap-2 text-xs text-blue-800 dark:text-blue-200 leading-relaxed">
                          <Layers className="size-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                          <span>
                            多源聚合（{1 + editExtraSourceSlots.length} → 1）：自动跨源去重后汇聚写入同一个目标总歌单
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
                          添加更多源歌单（多源聚合 N→1）
                        </Button>
                      ) : (
                        <p className="text-[11.5px] text-slate-500 dark:text-zinc-400 px-1">
                          双向同步仅支持 1 ↔ 1 端点同步，不支持多源聚合。
                        </p>
                      )}
                    </div>

                    {/* Edit Target Panel */}
                    <div className="rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 p-4 space-y-3.5">
                      <div className="flex items-center justify-between gap-2 min-h-7">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                            目标歌单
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
                            新建歌单
                          </Button>
                        )}
                      </div>

                      <FormField label="目标平台账号" htmlFor="edit-dst-account">
                        <Select
                          id="edit-dst-account"
                          value={editTargetAccountId}
                          onChange={(e) => {
                            setEditTargetAccountId(e.target.value);
                            setEditTargetPlaylistId('');
                            setEditTargetPlaylistName('');
                          }}
                          required
                          options={buildAccountSelectOptions('请选择目标账号...')}
                        />
                      </FormField>

                      {editTargetPlaylists.length > 0 && (
                        <FormField label="从可编辑歌单选择" htmlFor="edit-dst-playlist-select">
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
                            <option value="">请选择目标歌单...</option>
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
                                  {p.trackCount !== undefined ? ` (${p.trackCount} 首)` : ''}
                                  {isSame ? '（与源歌单相同）' : ''}
                                </option>
                              );
                            })}
                          </Select>
                        </FormField>
                      )}

                      <FormField label="目标歌单 ID" htmlFor="edit-dst-playlist-id">
                        <Input
                          id="edit-dst-playlist-id"
                          mono
                          value={editTargetPlaylistId}
                          onChange={(e) => setEditTargetPlaylistId(e.target.value)}
                          required
                          placeholder="Spotify Playlist ID 或 Apple Music p.xxxxxx"
                        />
                      </FormField>

                      <FormField label="目标歌单显示名称（可选）" htmlFor="edit-dst-playlist-name">
                        <Input
                          id="edit-dst-playlist-name"
                          value={editTargetPlaylistName}
                          onChange={(e) => setEditTargetPlaylistName(e.target.value)}
                          placeholder="留空则显示歌单 ID"
                        />
                      </FormField>
                    </div>
                  </div>

                  {editEndpointsChanged && (
                    <div className="rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 p-3.5 space-y-2">
                      <div className="text-xs font-medium text-blue-900 dark:text-blue-200">
                        检测到源或目标歌单已变更
                      </div>
                      <p className="text-xs text-blue-800/90 dark:text-blue-300/90 leading-relaxed">
                        保存时系统将自动清理旧歌单快照（防止旧基线误触发镜像/双向删歌）。
                      </p>
                      <label className="flex items-center gap-2 text-xs text-blue-900 dark:text-blue-200 cursor-pointer pt-0.5">
                        <input
                          type="checkbox"
                          checked={editResetMappingsOnEndpointChange}
                          onChange={(e) => setEditResetMappingsOnEndpointChange(e.target.checked)}
                          className="rounded border-blue-300 text-blue-600 focus:ring-blue-500"
                        />
                        <span>同时清空旧的曲目映射与待审核记录（推荐，让新歌单干净重新对账）</span>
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
                        曲目过滤规则
                      </div>
                      <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                        同步与试运行预览时自动跳过不符合条件的曲目（双向同步时两端均生效）。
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
                            跳过纯音乐 / 伴奏
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                            自动过滤标题包含伴奏、Instrumental、Karaoke 等标识的曲目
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
                            跳过 Remix / DJ 混音
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                            自动过滤 Remix、DJ 版、Mashup 等非原曲混音版本
                          </div>
                        </div>
                      </label>
                    </div>

                    <FormField
                      label="排除关键词黑名单（可选）"
                      htmlFor="edit-exclude-keywords"
                      help="多个关键词用逗号或换行分隔，不区分大小写；命中歌名、歌手或专辑名时自动跳过。"
                    >
                      <Textarea
                        id="edit-exclude-keywords"
                        rows={2}
                        value={editExcludeKeywords}
                        onChange={(e) => setEditExcludeKeywords(e.target.value)}
                        placeholder="例如：铃声, DJ版, 翻唱, 广播剧"
                      />
                    </FormField>
                  </div>

                  {/* Safety & Retry Parameters */}
                  <div className="rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 p-4 space-y-4">
                    <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                      安全熔断与重试冷却
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <FormField
                        label="镜像 / 双向防误删熔断阈值（%）"
                        htmlFor="edit-circuit-ratio"
                        help="单次待移除曲目 ≥ 5 首且超过已同步总数该比例时暂停删曲。设为 100% 仅保留空歌单保护。"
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
                                {pct === 30 ? '30% 默认' : pct === 100 ? '100%' : `${pct}%`}
                              </button>
                            ))}
                          </div>
                        </div>
                      </FormField>

                      <FormField
                        label="未找到曲目自动重试冷却（天）"
                        htmlFor="edit-retry-days"
                        help="范围 1–90 天。未命中的曲目在冷却期内不会重复消耗搜索配额（手动「立即同步」仍会强制重试）。"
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
                                {days === 7 ? '7天 默认' : `${days}天`}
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
                        规则同步状态维护
                      </div>
                      <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                        以下操作仅清理 Tunesync 本地记录，绝不会删除音乐平台歌单中的任何歌曲。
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
                        重置未命中与待审核（重搜）
                      </Button>

                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        loading={resettingStateMode === 'snapshots'}
                        onClick={() => handleResetRuleState('snapshots')}
                      >
                        {resettingStateMode !== 'snapshots' && <RefreshCw className="size-3.5" />}
                        重建快照基线
                      </Button>

                      <Button
                        type="button"
                        variant="danger-soft"
                        size="sm"
                        loading={resettingStateMode === 'all'}
                        onClick={() => handleResetRuleState('all')}
                      >
                        {resettingStateMode !== 'all' && <Trash2 className="size-3.5" />}
                        清空全部映射与快照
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
        title={diffResult ? `歌单差异实时对比 · ${diffResult.ruleName}` : '歌单差异对比'}
        description={
          diffResult
            ? `实时拉取两端歌单对比（对比时间：${new Date(diffResult.checkedAt).toLocaleTimeString('zh-CN')}），不会修改任何歌单。`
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
                重新拉取对比
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => handleExportDiffMarkdown(diffResult)}
              >
                <Download className="size-3.5" />
                导出差异清单 (MD)
              </Button>
              <Button variant="primary" size="sm" onClick={() => setDiffResult(null)}>
                关闭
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
          const diffSourceLabel = isMultiSourceDiff ? '主源歌单' : '源歌单';

          return (
            <div className="space-y-4">
              {isRefreshingDiff && (
                <div className="rounded-lg border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/80 dark:bg-blue-950/30 px-3.5 py-2.5 flex items-center gap-2 text-xs text-blue-700 dark:text-blue-300">
                  <RefreshCw className="size-3.5 animate-spin shrink-0" />
                  <span>正在重新拉取两端歌单并刷新差异列表，请稍候…</span>
                </div>
              )}

              {/* Multi-source merged header */}
              {isMultiSourceDiff && diffResult.sources && (
                <div className="rounded-lg bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-900/60 px-3.5 py-2.5 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Pill tone="info" mono>
                      {diffResult.sources.length} 个来源汇聚
                    </Pill>
                    {(diffResult.crossSourceDedupCount ?? 0) > 0 && (
                      <Pill tone="success" mono>
                        跨源去重 {diffResult.crossSourceDedupCount} 首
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
                            主源
                          </span>
                        )}
                        {src.trackCount != null && (
                          <span className="font-mono text-slate-500 dark:text-zinc-400">
                            {src.trackCount} 首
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
                        <span>多源合并（{diffResult.sources.length} 源）</span>
                      </>
                    ) : (
                      <>
                        <PlatformBadge platform={diffResult.sourcePlatform} />
                        <span>源歌单</span>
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
                    <span>目标歌单</span>
                  </div>
                  <div className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100 tabular-nums">
                    {diffResult.targetCount}
                  </div>
                </div>

                <div className="space-y-1">
                  <StatusDot
                    tone="success"
                    label={<span className="text-xs text-slate-500 dark:text-zinc-400">两端共有</span>}
                  />
                  <div className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100 tabular-nums">
                    {diffResult.matchedCount}
                  </div>
                </div>

                <div className="space-y-1">
                  <StatusDot
                    tone="warning"
                    label={<span className="text-xs text-slate-500 dark:text-zinc-400">仅源歌单有</span>}
                  />
                  <div className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100 tabular-nums">
                    {diffResult.onlyInSource.length}
                  </div>
                </div>

                <div className="space-y-1">
                  <StatusDot
                    tone="info"
                    label={<span className="text-xs text-slate-500 dark:text-zinc-400">仅目标歌单有</span>}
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
                    title="点击查看重复/多版本副本明细并清理或转存"
                  >
                    <StatusDot
                      tone="neutral"
                      label={
                        <span className="text-xs text-slate-500 dark:text-zinc-400 group-hover:text-blue-600 dark:group-hover:text-blue-400">
                          重复 / 多版本副本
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
                      label: `仅源歌单有（${diffResult.onlyInSource.length}）`,
                    },
                    {
                      value: 'onlyInTarget',
                      label: `仅目标歌单有（${diffResult.onlyInTarget.length}）`,
                    },
                    {
                      value: 'duplicates',
                      label: `重复/多版本副本（${allDuplicates.length}）`,
                    },
                  ]}
                />

                <div className="relative w-full sm:w-64">
                  <Search className="size-3.5 text-slate-400 dark:text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <Input
                    size="sm"
                    value={diffSearch}
                    onChange={(e) => setDiffSearch(e.target.value)}
                    placeholder="搜索歌名、歌手、专辑或原因..."
                    className="pl-8"
                  />
                </div>
              </div>

              {/* Action Bar for Tab 1: Missing-on-target batch resync */}
              {diffTab === 'onlyInSource' && missingItems.length > 0 && (
                <div className="rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs text-blue-900 dark:text-blue-200 leading-relaxed">
                    检测到{' '}
                    <span className="font-mono font-semibold">{missingItems.length}</span>{' '}
                    首「曾已同步但目标歌单已不存在」的曲目。可直接复用已记录的映射 ID
                    极速补回目标歌单，或清除旧映射重新搜索匹配。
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
                        ? `补回已选 (${selectedSourceIds.length})`
                        : `一键补回缺失 (${missingItems.length})`}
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
                        ? `重置已选并重搜 (${selectedSourceIds.length})`
                        : '重置旧映射并重搜'}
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
                        {diffSourceLabel}账号为 {diffSourceAccount ? PLATFORM_LABELS[diffSourceAccount.platform] : '当前平台'}只读模式，无法直接写回{diffSourceLabel}（改用 Cookie 模式后可一键写回）；你仍可将曲目转存到其他可写歌单。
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
                        ? `转存已选到${diffSourceLabel} (${selectedTargetTracks.length})`
                        : `一键转存到${diffSourceLabel} (${visibleTargetList.length})`}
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
                        ? `转存已选到其他歌单 (${selectedTargetTracks.length})`
                        : '转存到其他歌单'}
                    </Button>
                    {selectedTargetTracks.length > 0 && (
                      <Button
                        size="xs"
                        variant="danger-soft"
                        loading={removingDiffKey === 'batch-only-target'}
                        onClick={() =>
                          handleRemoveDiffTracks(
                            'TARGET',
                            selectedTargetTracks.map((t) => t.trackId),
                            false,
                            'batch-only-target',
                          )
                        }
                      >
                        {removingDiffKey !== 'batch-only-target' && <Trash2 className="size-3" />}
                        删除已选 ({selectedTargetTracks.length})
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
                      以下曲目已存在于另一端歌单，属于同曲的不同专辑版本或重复条目（不计入缺失差异）。可按原因核对后一键去重（自动保留主版本，同 ID 重复项安全留 1 首）或先转存备份。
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
                                去重目标同 ID（留 1 首 · {sameIdTargetDups.length}）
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
                                ? `一键去重目标副本（留 1 首 · ${targetDups.length}）`
                                : `一键去重目标副本 (${targetDups.length})`}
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
                                去重源同 ID（留 1 首 · {sameIdSourceDups.length}）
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
                                ? `一键去重源副本（留 1 首 · ${sourceDups.length}）`
                                : `一键去重源副本 (${sourceDups.length})`}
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
                            转存已选目标副本 ({selectedDupTargetItems.length})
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
                              ? `去重已选目标副本（留 1 首 · ${selectedDupTargetItems.length}）`
                              : `去重已选目标副本 (${selectedDupTargetItems.length})`}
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
                            转存已选源副本 ({selectedDupSourceItems.length})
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
                              ? `去重已选源副本（留 1 首 · ${selectedDupSourceItems.length}）`
                              : `去重已选源副本 (${selectedDupSourceItems.length})`}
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
                                aria-label="全选目标端缺失曲目"
                                className="rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500"
                              />
                            )}
                          </th>
                          <th className="px-3 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                            曲目
                          </th>
                          <th className="px-3 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                            状态
                          </th>
                          <th className="px-3 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                            差异说明
                          </th>
                          <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 text-right whitespace-nowrap">
                            操作 / 时长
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
                                ? '源歌单曲目已全部存在于目标歌单中！'
                                : '无符合搜索条件的差异曲目。'}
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
                                      aria-label={`选择 ${item.track.title}`}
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
                                    <Pill tone="neutral">未同步</Pill>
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
                                        补回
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
                                aria-label="全选当前仅目标歌单有的曲目"
                                className="rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500"
                              />
                            )}
                          </th>
                          <th className="px-3 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                            曲目
                          </th>
                          <th className="px-3 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                            状态
                          </th>
                          <th className="px-3 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                            差异说明
                          </th>
                          <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 text-right whitespace-nowrap">
                            操作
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
                                ? '目标歌单没有多余曲目！'
                                : '无符合搜索条件的差异曲目。'}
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
                                    aria-label={`选择 ${item.track.title}`}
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
                                    <Pill tone="neutral">目标独有</Pill>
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
                                        title={`转存到${diffSourceLabel}「${diffResult.sourcePlaylistName}」`}
                                      >
                                        {copyingToSourceKey !== rowKey && (
                                          <ArrowLeftRight className="size-3 text-blue-600 dark:text-blue-400" />
                                        )}
                                        {isMultiSourceDiff ? '转存至主源' : '转存至源'}
                                      </Button>
                                    )}
                                    <Button
                                      size="xs"
                                      variant="ghost"
                                      onClick={() => openCopyModal('TARGET', [item.track])}
                                      title="转存到其他任意歌单"
                                    >
                                      <FolderOutput className="size-3" />
                                      其他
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
                                      title="从目标歌单移除"
                                    >
                                      {removingDiffKey !== rowKey && <Trash2 className="size-3" />}
                                      删除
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
                                aria-label="全选当前显示的重复副本"
                                className="rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500"
                              />
                            )}
                          </th>
                          <th className="px-3 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                            副本曲目
                          </th>
                          <th className="px-3 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                            判定为重复 / 多版本的原因
                          </th>
                          <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 text-right whitespace-nowrap">
                            操作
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
                                ? '两端歌单均未检测到重复或多版本副本。'
                                : '无符合搜索条件的重复副本。'}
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
                                    aria-label={`选择副本 ${item.track.title}`}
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
                                      {item.side === 'TARGET' ? '目标歌单' : '源歌单'}
                                    </Pill>
                                    {item.sameTrackIdDuplicate && (
                                      <Pill tone="error">同 ID 重复</Pill>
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
                                    对应曲目：{item.matchedCounterpart.title} -{' '}
                                    {item.matchedCounterpart.artists.join(' / ')}
                                    {item.primarySameSideTrack && !item.sameTrackIdDuplicate
                                      ? ` · 本侧保留版：${item.primarySameSideTrack.title}${
                                          item.primarySameSideTrack.album
                                            ? `（${item.primarySameSideTrack.album}）`
                                            : ''
                                        }`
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
                                      转存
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
                                          ? '移除多余同 ID 重复项并安全保留 1 首'
                                          : item.primarySameSideTrack
                                            ? `移除此多余副本，保留本侧主版本「${item.primarySameSideTrack.title}」`
                                            : '从该歌单移除此重复副本'
                                      }
                                    >
                                      {removingDiffKey !== key && (
                                        <RotateCcw className="size-3 text-blue-600 dark:text-blue-400" />
                                      )}
                                      {item.sameTrackIdDuplicate ? '去重(留1首)' : '去重'}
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
            title="同步 / 转存到另一个歌单"
            description={
              copyModalPayload
                ? `准备将 ${copyModalPayload.tracks.length} 首曲目写入指定歌单（例如备用歌单、收藏合集或其他平台歌单）。`
                : undefined
            }
            footer={
              <>
                <Button variant="secondary" onClick={() => setCopyModalPayload(null)}>
                  取消
                </Button>
                <Button
                  type="submit"
                  form="copy-diff-tracks-form"
                  variant="primary"
                  loading={copySubmitting}
                  disabled={!copyDestAccountId || !copyDestPlaylistId.trim()}
                >
                  {copySubmitting
                    ? '转存中...'
                    : copyRemoveAfter
                      ? '转存并从原歌单移除'
                      : '开始转存'}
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
                    已选曲目（{copyModalPayload.tracks.length} 首）
                  </div>
                  <div className="text-slate-500 dark:text-zinc-400 line-clamp-2">
                    {copyModalPayload.tracks
                      .slice(0, 5)
                      .map((t) => `${t.title} - ${t.artists.join('/')}`)
                      .join('；')}
                    {copyModalPayload.tracks.length > 5
                      ? ` 等共 ${copyModalPayload.tracks.length} 首`
                      : ''}
                  </div>
                </div>

                <FormField label="转存目标账号" htmlFor="copy-dest-account">
                  <Select
                    id="copy-dest-account"
                    value={copyDestAccountId}
                    onChange={(e) => {
                      setCopyDestAccountId(e.target.value);
                      setCopyDestPlaylistId('');
                    }}
                    required
                    options={buildAccountSelectOptions('请选择目标平台账号...')}
                  />
                </FormField>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                      选择目标歌单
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
                        新建歌单
                      </Button>
                    )}
                  </div>

                  {copyDestPlaylists.length > 0 && (
                    <Select
                      id="copy-dest-playlist-select"
                      value={copyDestPlaylistId}
                      onChange={(e) => setCopyDestPlaylistId(e.target.value)}
                    >
                      <option value="">从账号歌单选择...</option>
                      {copyDestPlaylists.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                          {p.trackCount !== undefined ? ` (${p.trackCount} 首)` : ''}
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
                    placeholder="或直接输入目标歌单 ID"
                  />
                </div>

                {isCrossPlatform && (
                  <AlertBanner
                    tone="info"
                    title="跨平台转存模式"
                    description="当前目标账号与曲目来源属于不同平台，系统将自动使用本规则的版本偏好与匹配引擎搜索对应曲目后写入。"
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
                      转存成功后从原歌单移除（移动）
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                      仅移除成功写入或目标歌单已存在的曲目；跨平台未找到的曲目不会被误删。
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
        title="试运行匹配预览 (Dry Run)"
        description={
          dryRunResult
            ? `未修改目标歌单。${
                (dryRunResult.sourceBreakdown?.length ?? 0) > 1
                  ? `多源合并去重后共 ${dryRunResult.totalSourceTracks} 首`
                  : `源歌单共 ${dryRunResult.totalSourceTracks} 首`
              }，本次抽样预览 ${dryRunResult.items.length} 首待新增曲目的匹配结果${
                dryRunResult.summary.toRemove
                  ? `，另检测到 ${dryRunResult.summary.toRemove} 首镜像待移除曲目`
                  : ''
              }。`
            : undefined
        }
        footer={
          <Button variant="secondary" onClick={() => setDryRunResult(null)}>
            关闭预览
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
                      多源聚合 · {dryRunResult.sourceBreakdown.length}→1
                    </Pill>
                  )}
                  {(dryRunResult.crossSourceDedupCount ?? 0) > 0 && (
                    <Pill tone="success" mono>
                      跨源去重 {dryRunResult.crossSourceDedupCount} 首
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
                          {src.rawCount} 首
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
                <div className="text-xs text-slate-500 dark:text-zinc-400">本次预览</div>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100 tabular-nums">
                    {dryRunResult.items.length}
                  </span>
                  <span className="text-xs text-slate-500 dark:text-zinc-400 font-mono">
                    / {dryRunResult.totalSourceTracks} 首
                  </span>
                </div>
              </div>

              <div className="space-y-1">
                <StatusDot
                  tone="success"
                  label={<span className="text-xs text-slate-500 dark:text-zinc-400">精确命中</span>}
                />
                <div className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100 tabular-nums">
                  {dryRunResult.summary.synced}
                </div>
              </div>

              <div className="space-y-1">
                <StatusDot
                  tone="warning"
                  label={<span className="text-xs text-slate-500 dark:text-zinc-400">版本降级</span>}
                />
                <div className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100 tabular-nums">
                  {dryRunResult.summary.degraded}
                </div>
              </div>

              <div className="space-y-1">
                <StatusDot
                  tone="info"
                  label={
                    <span className="text-xs text-slate-500 dark:text-zinc-400">待人工确认</span>
                  }
                />
                <div className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100 tabular-nums">
                  {dryRunResult.summary.needsReview}
                </div>
              </div>

              <div className="space-y-1">
                <StatusDot
                  tone="error"
                  label={<span className="text-xs text-slate-500 dark:text-zinc-400">未找到</span>}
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
                      <span className="text-xs text-slate-500 dark:text-zinc-400">镜像待移除</span>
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
                title={`镜像模式将从目标歌单移除以下 ${dryRunResult.toRemoveTracks.length} 首（源歌单已删除）`}
                description={dryRunResult.toRemoveTracks
                  .map((t) => `${t.title} - ${t.artists.join('/')}`)
                  .join('；')}
              />
            )}

            {/* Preview Table */}
            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 overflow-hidden bg-white dark:bg-zinc-900">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-zinc-950/60 border-b border-slate-200 dark:border-zinc-800">
                      <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                        源曲目
                      </th>
                      <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                        匹配状态
                      </th>
                      <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                        目标候选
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
                          源歌单暂无待新增曲目。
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
                                  目标已存在（跳过）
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
                                  未自动选定候选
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
