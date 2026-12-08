import { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Download,
  Eye,
  FolderPlus,
  GitCompareArrows,
  ListMusic,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DryRunResultDto,
  PlatformAccountDto,
  PlaylistSummary,
  RuleDiffDto,
  SyncMode,
  SyncRuleDto,
  VersionPolicy,
} from '@tunesync/shared';
import { api } from '../api';
import {
  formatDuration,
  MappingStatusBadge,
  PlatformBadge,
  SYNC_MODE_LABELS,
  SyncModeBadge,
  VERSION_POLICY_LABELS,
  VersionBadge,
} from '../components/Badges';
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
  cn,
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
  return trimmed;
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
  const [sourcePlaylistId, setSourcePlaylistId] = useState('');
  const [sourcePlaylists, setSourcePlaylists] = useState<PlaylistSummary[]>([]);

  // Supports 1 source -> 1 or N target platforms in a single creation flow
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

  const [diffLoadingId, setDiffLoadingId] = useState<string | null>(null);
  const [diffResult, setDiffResult] = useState<RuleDiffDto | null>(null);
  const [diffTab, setDiffTab] = useState<'onlyInSource' | 'onlyInTarget'>('onlyInSource');
  const [diffSearch, setDiffSearch] = useState('');

  // Edit rule modal state
  const [editingRule, setEditingRule] = useState<SyncRuleDto | null>(null);
  const [editName, setEditName] = useState('');
  const [editSyncMode, setEditSyncMode] = useState<SyncMode>('APPEND_ONLY');
  const [editVersionPolicy, setEditVersionPolicy] = useState<VersionPolicy>('PREFER_STUDIO');
  const [editPollInterval, setEditPollInterval] = useState(30);
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    if (!sourceAccountId) {
      setSourcePlaylists([]);
      return;
    }
    api
      .getPlaylists(sourceAccountId)
      .then(setSourcePlaylists)
      .catch(() => setSourcePlaylists([]));
  }, [sourceAccountId]);

  const ensureTargetPlaylists = (accountId: string) => {
    if (!accountId || playlistsByAccount[accountId]) return;
    api
      .getPlaylists(accountId)
      .then((list) => {
        setPlaylistsByAccount((prev) => ({
          ...prev,
          [accountId]: list.filter((p) => p.editable !== false),
        }));
      })
      .catch(() => {
        setPlaylistsByAccount((prev) => ({ ...prev, [accountId]: [] }));
      });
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

    const srcAcc = accounts.find((a) => a.id === sourceAccountId);
    const normSrcId = normalizePlaylistInput(srcAcc?.platform, sourcePlaylistId);
    for (const slot of validTargets) {
      const dstAcc = accounts.find((a) => a.id === slot.accountId);
      const normDstId = normalizePlaylistInput(dstAcc?.platform, slot.playlistId);
      if (slot.accountId === sourceAccountId && normSrcId && normSrcId === normDstId) {
        onNotify('源歌单与目标歌单不能完全相同，请更换目标账号或目标歌单', true);
        return;
      }
    }

    setSubmitting(true);
    try {
      const srcName = sourcePlaylists.find((p) => p.id === sourcePlaylistId)?.name;
      for (const slot of validTargets) {
        const dstPlaylists = playlistsByAccount[slot.accountId] ?? [];
        const dstName = dstPlaylists.find((p) => p.id === slot.playlistId)?.name;
        const dstAcc = accounts.find((a) => a.id === slot.accountId);
        const ruleName =
          validTargets.length === 1 && name.trim()
            ? name.trim()
            : name.trim()
              ? `${name.trim()} (${dstAcc?.displayName ?? dstName ?? slot.playlistId})`
              : `${srcName ?? sourcePlaylistId} → ${dstName ?? slot.playlistId}`;

        await api.createRule({
          name: ruleName,
          sourceAccountId,
          sourcePlaylistId: sourcePlaylistId.trim(),
          sourcePlaylistName: srcName,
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
      setTargets([{ key: `target-${Date.now()}`, accountId: '', playlistId: '' }]);
      onNotify(
        validTargets.length > 1
          ? `已创建 ${validTargets.length} 条多平台联动同步规则`
          : '同步规则创建成功',
      );
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  };

  const openEditModal = (rule: SyncRuleDto) => {
    setEditingRule(rule);
    setEditName(rule.name);
    setEditSyncMode(rule.syncMode);
    setEditVersionPolicy(rule.versionPolicy);
    setEditPollInterval(rule.pollIntervalMinutes);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRule) return;
    setSavingEdit(true);
    try {
      await api.updateRule(editingRule.id, {
        name: editName.trim() || editingRule.name,
        syncMode: editSyncMode,
        versionPolicy: editVersionPolicy,
        pollIntervalMinutes: editPollInterval,
      });
      onNotify('同步规则已更新');
      setEditingRule(null);
      await onRefresh();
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

  const handleOpenDiff = async (ruleId: string) => {
    setDiffLoadingId(ruleId);
    try {
      const res = await api.getRuleDiff(ruleId);
      setDiffResult(res);
      setDiffTab(
        res.onlyInSource.length === 0 && res.onlyInTarget.length > 0
          ? 'onlyInTarget'
          : 'onlyInSource',
      );
      setDiffSearch('');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setDiffLoadingId(null);
    }
  };

  const handleExportDiffMarkdown = (diff: RuleDiffDto) => {
    const md = [
      `# 歌单差异对比：${diff.ruleName}`,
      '',
      `- 源歌单（${diff.sourcePlaylistName}）：${diff.sourceCount} 首`,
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
      onNotify(`已删除规则 ${rule.name}`);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const enabledCount = rules.filter((r) => r.enabled).length;
  const selectedSourceAcc = accounts.find((a) => a.id === sourceAccountId);
  const normSourcePlId = normalizePlaylistInput(selectedSourceAcc?.platform, sourcePlaylistId);
  const hasSelfSyncTarget = Boolean(
    sourceAccountId &&
      normSourcePlId &&
      targets.some((t) => {
        if (t.accountId !== sourceAccountId) return false;
        const dstAcc = accounts.find((a) => a.id === t.accountId);
        return normalizePlaylistInput(dstAcc?.platform, t.playlistId) === normSourcePlId;
      }),
  );
  const isSourceReadOnlyBidirectional =
    syncMode === 'BIDIRECTIONAL' &&
    selectedSourceAcc?.platform === 'qqmusic' &&
    selectedSourceAcc.authMode === 'public_only';
  const hasAppleDeleteSide =
    (syncMode === 'MIRROR' || syncMode === 'BIDIRECTIONAL') &&
    (targets.some((t) => accounts.find((a) => a.id === t.accountId)?.platform === 'apple_music') ||
      (syncMode === 'BIDIRECTIONAL' && selectedSourceAcc?.platform === 'apple_music'));

  return (
    <div className="space-y-6">
      <PageHeader
        title="同步规则"
        description="支持单向只增（APPEND_ONLY）、主从镜像（MIRROR）与三方快照双向同步（BIDIRECTIONAL），并支持 1 个源歌单扇出到多个目标平台。"
        actions={
          rules.length > 0 ? (
            <div className="flex items-center gap-2">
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
            </div>
          ) : undefined
        }
      />

      {/* Create Rule Form */}
      <form onSubmit={handleCreate}>
        <Card>
          <CardHeader
            title="新建歌单同步规则"
            description="选择源歌单与 1 个或多个目标歌单，支持快捷新建目标歌单、配置同步模式与 Live / Studio 版本偏好。"
            action={<SyncModeBadge mode={syncMode} />}
          />

          <CardBody className="space-y-5">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
              {/* Source Panel */}
              <div className="rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 p-4 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="size-5 rounded-md bg-slate-200 dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 text-[11px] font-medium font-mono inline-grid place-items-center shrink-0">
                      1
                    </span>
                    <span className="text-sm font-medium text-slate-900 dark:text-zinc-100 truncate">
                      源歌单（主库）
                    </span>
                  </div>
                  <span className="text-xs text-slate-500 dark:text-zinc-400 shrink-0">
                    只读来源
                  </span>
                </div>

                <FormField label="源平台账号" htmlFor="rule-source-account">
                  <Select
                    id="rule-source-account"
                    value={sourceAccountId}
                    onChange={(e) => {
                      setSourceAccountId(e.target.value);
                      setSourcePlaylistId('');
                    }}
                    required
                  >
                    <option value="">请选择源账号...</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        [{a.platform}] {a.displayName} {a.storefront ? `(${a.storefront})` : ''}
                      </option>
                    ))}
                  </Select>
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
                  label="歌单 ID / QQ 音乐公开歌单链接"
                  htmlFor="rule-source-playlist-id"
                >
                  <Input
                    id="rule-source-playlist-id"
                    mono
                    value={sourcePlaylistId}
                    onChange={(e) => setSourcePlaylistId(e.target.value)}
                    required
                    placeholder="粘贴歌单 ID 或 https://y.qq.com/n/ryqq/playlist/..."
                  />
                </FormField>
              </div>

              {/* Targets Panel (supports 1 -> N multi-platform fan-out!) */}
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
                            {idx + 2}
                          </span>
                          <span className="text-sm font-medium text-slate-900 dark:text-zinc-100 truncate">
                            目标歌单{targets.length > 1 ? ` #${idx + 1}` : ''}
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

                      <FormField label="目标平台账号" htmlFor={`target-acc-${slot.key}`}>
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
                        >
                          <option value="">请选择目标账号...</option>
                          {accounts.map((a) => (
                            <option key={a.id} value={a.id}>
                              [{a.platform}] {a.displayName}{' '}
                              {a.storefront ? `(${a.storefront})` : ''}
                            </option>
                          ))}
                        </Select>
                      </FormField>

                      {slotPlaylists.length > 0 && (
                        <FormField label="选择可编辑目标歌单" htmlFor={`target-pl-${slot.key}`}>
                          <Select
                            id={`target-pl-${slot.key}`}
                            value={slot.playlistId}
                            onChange={(e) =>
                              updateTargetSlot(slot.key, { playlistId: e.target.value })
                            }
                          >
                            <option value="">请选择目标歌单...</option>
                            {slotPlaylists.map((p) => {
                              const isSameAsSource =
                                slot.accountId === sourceAccountId &&
                                Boolean(normSourcePlId) &&
                                p.id === normSourcePlId;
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

                      <FormField label="目标歌单 ID" htmlFor={`target-pl-id-${slot.key}`}>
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

                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={addTargetSlot}
                  className="w-full"
                >
                  <Plus className="size-3.5" />
                  添加更多目标平台（一对多同步）
                </Button>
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
                description="当前选中的源账号为 QQ 音乐「公开歌单只读模式」，无法将目标歌单的歌曲反向写回 QQ 音乐。请先在「账号授权」使用 Cookie 模式绑定 QQ 音乐，或改用单向/镜像模式。"
              />
            )}

            {hasAppleDeleteSide && (
              <AlertBanner
                tone="info"
                title="Apple Music 删曲说明"
                description="Apple Music 歌单删曲将通过网页版内部接口仅从当前歌单移除对应曲目（不会删除资料库原曲），请确保使用浏览器 Web Token 模式。"
              />
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 pt-1">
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
                label="同步模式"
                htmlFor="rule-sync-mode"
                help={SYNC_MODE_LABELS[syncMode].desc}
              >
                <Select
                  id="rule-sync-mode"
                  value={syncMode}
                  onChange={(e) => setSyncMode(e.target.value as SyncMode)}
                >
                  {(Object.keys(SYNC_MODE_LABELS) as SyncMode[]).map((k) => (
                    <option key={k} value={k}>
                      {SYNC_MODE_LABELS[k].label}
                    </option>
                  ))}
                </Select>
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
                help="范围 5–1440 分钟，按周期扫描源歌单增量。"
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
                  : '创建同步规则'}
            </Button>
          </CardFooter>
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
              const isSyncing = busyRuleId === rule.id || Boolean(rule.isRunning);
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
                      <PlatformBadge platform={rule.sourcePlatform} />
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
                      <SyncModeBadge mode={rule.syncMode} />
                      <Pill tone="info">{VERSION_POLICY_LABELS[rule.versionPolicy].label}</Pill>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-zinc-400">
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
                    </div>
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
      <Modal
        open={Boolean(editingRule)}
        onClose={() => setEditingRule(null)}
        size="md"
        title="编辑同步规则"
        description={
          editingRule
            ? `${editingRule.sourcePlaylistName || editingRule.sourcePlaylistId} → ${editingRule.targetPlaylistName || editingRule.targetPlaylistId}`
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
            >
              {savingEdit ? '保存中...' : '保存修改'}
            </Button>
          </>
        }
      >
        <form id="edit-rule-form" onSubmit={handleSaveEdit} className="space-y-4">
          <FormField label="规则名称" htmlFor="edit-rule-name">
            <Input
              id="edit-rule-name"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              required
            />
          </FormField>

          <FormField
            label="同步模式"
            htmlFor="edit-rule-sync-mode"
            help={SYNC_MODE_LABELS[editSyncMode].desc}
          >
            <Select
              id="edit-rule-sync-mode"
              value={editSyncMode}
              onChange={(e) => setEditSyncMode(e.target.value as SyncMode)}
            >
              {(Object.keys(SYNC_MODE_LABELS) as SyncMode[]).map((k) => (
                <option key={k} value={k}>
                  {SYNC_MODE_LABELS[k].label}
                </option>
              ))}
            </Select>
          </FormField>

          {(editingRule?.targetPlatform === 'apple_music' ||
            (editingRule?.sourcePlatform === 'apple_music' &&
              editSyncMode === 'BIDIRECTIONAL')) &&
            (editSyncMode === 'MIRROR' || editSyncMode === 'BIDIRECTIONAL') && (
              <AlertBanner
                tone="info"
                title="Apple Music 删曲说明"
                description="将通过 Apple Music 网页版接口仅从当前歌单移除曲目（不删除整个资料库），请确保使用浏览器 Web Token 模式。"
              />
            )}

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

          <FormField label="后台轮询周期（分钟）" htmlFor="edit-rule-poll">
            <Input
              id="edit-rule-poll"
              type="number"
              mono
              min={5}
              max={1440}
              value={editPollInterval}
              onChange={(e) => setEditPollInterval(Number(e.target.value))}
            />
          </FormField>
        </form>
      </Modal>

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
          const activeList =
            diffTab === 'onlyInSource' ? diffResult.onlyInSource : diffResult.onlyInTarget;
          const q = diffSearch.trim().toLowerCase();
          const visibleList = q
            ? activeList.filter((item) =>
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
            : activeList;

          return (
            <div className="space-y-4">
              {/* KPI Strip */}
              <div className="flex flex-wrap items-baseline gap-x-8 gap-y-3 border-b border-slate-200 dark:border-zinc-800 pb-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-zinc-400">
                    <PlatformBadge platform={diffResult.sourcePlatform} />
                    <span>源歌单</span>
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
              </div>

              {/* Filter & Tab Toolbar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <SegmentedControl<'onlyInSource' | 'onlyInTarget'>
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
                  ]}
                />

                <div className="relative w-full sm:w-64">
                  <Search className="size-3.5 text-slate-400 dark:text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <Input
                    size="sm"
                    value={diffSearch}
                    onChange={(e) => setDiffSearch(e.target.value)}
                    placeholder="搜索差异歌名或歌手..."
                    className="pl-8"
                  />
                </div>
              </div>

              {/* Diff Table */}
              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 overflow-hidden bg-white dark:bg-zinc-900">
                <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-zinc-950/60 border-b border-slate-200 dark:border-zinc-800 sticky top-0 z-10">
                        <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                          曲目
                        </th>
                        <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                          状态
                        </th>
                        <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                          差异说明
                        </th>
                        <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 text-right whitespace-nowrap">
                          时长
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-zinc-800">
                      {visibleList.length === 0 ? (
                        <tr>
                          <td
                            colSpan={4}
                            className="px-4 py-8 text-center text-xs text-slate-500 dark:text-zinc-400"
                          >
                            {activeList.length === 0
                              ? diffTab === 'onlyInSource'
                                ? '源歌单曲目已全部存在于目标歌单中！'
                                : '目标歌单没有多余曲目！'
                              : '无符合搜索条件的差异曲目。'}
                          </td>
                        </tr>
                      ) : (
                        visibleList.map((item, idx) => (
                          <tr
                            key={`${item.track.trackId}-${idx}`}
                            className="hover:bg-slate-50 dark:hover:bg-zinc-800/50 align-top"
                          >
                            <td className="px-4 py-3 min-w-[220px]">
                              <div className="text-[13px] font-medium text-slate-900 dark:text-zinc-100 break-words">
                                {item.track.title}
                              </div>
                              <div className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 truncate max-w-[300px]">
                                {item.track.artists.join(' / ')}
                                {item.track.album ? ` · ${item.track.album}` : ''}
                              </div>
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              {item.mappingStatus && item.mappingStatus !== 'UNSYNCED' ? (
                                <MappingStatusBadge status={item.mappingStatus} />
                              ) : (
                                <Pill tone="neutral">未同步</Pill>
                              )}
                            </td>
                            <td className="px-4 py-3 text-xs text-slate-500 dark:text-zinc-400 max-w-[320px] break-words leading-relaxed">
                              {item.note || item.matchReason || '—'}
                            </td>
                            <td className="px-4 py-3 text-right text-xs text-slate-500 dark:text-zinc-400 font-mono whitespace-nowrap">
                              {formatDuration(item.track.durationMs)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Dry Run Preview Modal */}
      <Modal
        open={Boolean(dryRunResult)}
        onClose={() => setDryRunResult(null)}
        size="xl"
        title="试运行匹配预览 (Dry Run)"
        description={
          dryRunResult
            ? `未修改目标歌单。源歌单共 ${dryRunResult.totalSourceTracks} 首，本次抽样预览 ${dryRunResult.items.length} 首待新增曲目的匹配结果${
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
