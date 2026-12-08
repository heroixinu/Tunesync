import { useEffect, useState } from 'react';
import { ArrowRight, Eye, ListMusic, Play, Plus, Trash2 } from 'lucide-react';
import type {
  DryRunResultDto,
  PlatformAccountDto,
  PlaylistSummary,
  SyncRuleDto,
  VersionPolicy,
} from '@tunesync/shared';
import { api } from '../api';
import {
  MappingStatusBadge,
  PlatformBadge,
  VERSION_POLICY_LABELS,
  VersionBadge,
} from '../components/Badges';
import {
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
  StatusDot,
  cn,
} from '../components/ui';

interface Props {
  accounts: PlatformAccountDto[];
  rules: SyncRuleDto[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
  onSyncRule: (ruleId: string) => void;
  busyRuleId: string | null;
}

export function RulesPage({
  accounts,
  rules,
  onRefresh,
  onNotify,
  onSyncRule,
  busyRuleId,
}: Props) {
  const [name, setName] = useState('');
  const [sourceAccountId, setSourceAccountId] = useState('');
  const [sourcePlaylistId, setSourcePlaylistId] = useState('');
  const [sourcePlaylists, setSourcePlaylists] = useState<PlaylistSummary[]>([]);
  const [targetAccountId, setTargetAccountId] = useState('');
  const [targetPlaylistId, setTargetPlaylistId] = useState('');
  const [targetPlaylists, setTargetPlaylists] = useState<PlaylistSummary[]>([]);
  const [versionPolicy, setVersionPolicy] = useState<VersionPolicy>('PREFER_STUDIO');
  const [pollIntervalMinutes, setPollIntervalMinutes] = useState(30);
  const [submitting, setSubmitting] = useState(false);

  const [dryRunLoadingId, setDryRunLoadingId] = useState<string | null>(null);
  const [dryRunResult, setDryRunResult] = useState<DryRunResultDto | null>(null);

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

  useEffect(() => {
    if (!targetAccountId) {
      setTargetPlaylists([]);
      return;
    }
    api
      .getPlaylists(targetAccountId)
      .then((list) => setTargetPlaylists(list.filter((p) => p.editable !== false)))
      .catch(() => setTargetPlaylists([]));
  }, [targetAccountId]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const srcName = sourcePlaylists.find((p) => p.id === sourcePlaylistId)?.name;
      const dstName = targetPlaylists.find((p) => p.id === targetPlaylistId)?.name;
      await api.createRule({
        name: name.trim() || `${srcName ?? sourcePlaylistId} → ${dstName ?? targetPlaylistId}`,
        sourceAccountId,
        sourcePlaylistId: sourcePlaylistId.trim(),
        sourcePlaylistName: srcName,
        targetAccountId,
        targetPlaylistId: targetPlaylistId.trim(),
        targetPlaylistName: dstName,
        versionPolicy,
        pollIntervalMinutes,
        enabled: true,
      });
      setName('');
      setSourcePlaylistId('');
      setTargetPlaylistId('');
      onNotify('同步规则创建成功');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDryRun = async (ruleId: string) => {
    setDryRunLoadingId(ruleId);
    try {
      const res = await api.dryRunRule(ruleId, 30);
      setDryRunResult(res);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setDryRunLoadingId(null);
    }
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

  return (
    <div className="space-y-6">
      <PageHeader
        title="同步规则"
        description="配置跨平台单向只增歌单同步任务与定时调度，源歌单新增曲目将自动追加到目标歌单，不会删除目标现有曲目。"
        actions={
          rules.length > 0 ? (
            <Pill tone="neutral" mono>
              已启用 {enabledCount} / {rules.length}
            </Pill>
          ) : undefined
        }
      />

      {/* Create Rule Form */}
      <form onSubmit={handleCreate}>
        <Card>
          <CardHeader
            title="新建歌单同步规则"
            description="选择源歌单与可写目标歌单，并指定 Live / Studio 版本偏好与定时轮询周期。"
            action={<Pill tone="info">单向只增</Pill>}
          />

          <CardBody className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Source Panel */}
              <div className="rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 p-4 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="size-5 rounded-md bg-slate-200 dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 text-[11px] font-medium font-mono inline-grid place-items-center shrink-0">
                      1
                    </span>
                    <span className="text-sm font-medium text-slate-900 dark:text-zinc-100 truncate">
                      源歌单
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

              {/* Target Panel */}
              <div className="rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 p-4 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="size-5 rounded-md bg-slate-200 dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 text-[11px] font-medium font-mono inline-grid place-items-center shrink-0">
                      2
                    </span>
                    <span className="text-sm font-medium text-slate-900 dark:text-zinc-100 truncate">
                      目标歌单
                    </span>
                  </div>
                  <span className="text-xs text-slate-500 dark:text-zinc-400 shrink-0">
                    追加写入
                  </span>
                </div>

                <FormField label="目标平台账号" htmlFor="rule-target-account">
                  <Select
                    id="rule-target-account"
                    value={targetAccountId}
                    onChange={(e) => {
                      setTargetAccountId(e.target.value);
                      setTargetPlaylistId('');
                    }}
                    required
                  >
                    <option value="">请选择目标账号...</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        [{a.platform}] {a.displayName} {a.storefront ? `(${a.storefront})` : ''}
                      </option>
                    ))}
                  </Select>
                </FormField>

                {targetPlaylists.length > 0 && (
                  <FormField label="选择可编辑目标歌单" htmlFor="rule-target-playlist-select">
                    <Select
                      id="rule-target-playlist-select"
                      value={targetPlaylistId}
                      onChange={(e) => setTargetPlaylistId(e.target.value)}
                    >
                      <option value="">请选择目标歌单...</option>
                      {targetPlaylists.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} {p.trackCount !== undefined ? `(${p.trackCount} 首)` : ''}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                )}

                <FormField label="目标歌单 ID" htmlFor="rule-target-playlist-id">
                  <Input
                    id="rule-target-playlist-id"
                    mono
                    value={targetPlaylistId}
                    onChange={(e) => setTargetPlaylistId(e.target.value)}
                    required
                    placeholder="Spotify Playlist ID 或 Apple Music p.xxxxxx"
                  />
                </FormField>
              </div>
            </div>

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
                  placeholder="例如：华语最爱 → Apple Music"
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
            <Button type="submit" variant="primary" loading={submitting}>
              {!submitting && <Plus className="size-4" />}
              {submitting ? '创建中...' : '创建同步规则'}
            </Button>
          </CardFooter>
        </Card>
      </form>

      {/* Configured Rules List */}
      {rules.length === 0 ? (
        <EmptyState
          icon={<ListMusic className="size-5" />}
          title="尚未创建同步规则"
          description="连接源平台与目标平台账号后，可在上方表单创建单向只增歌单同步规则。"
        />
      ) : (
        <Card>
          <CardHeader
            title="已配置规则"
            description="支持启停定时轮询、试运行预览匹配结果或立即执行增量同步。"
            action={
              <Pill tone="neutral" mono>
                {rules.length} 条
              </Pill>
            }
          />

          <div className="divide-y divide-slate-200 dark:divide-zinc-800">
            {rules.map((rule) => {
              const isDryRunning = dryRunLoadingId === rule.id;
              const isSyncing = busyRuleId === rule.id;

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
                      <ArrowRight
                        className="size-3.5 text-slate-400 dark:text-zinc-500 shrink-0"
                        aria-hidden="true"
                      />
                      <PlatformBadge platform={rule.targetPlatform} />
                      <Pill tone="info">{VERSION_POLICY_LABELS[rule.versionPolicy].label}</Pill>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-zinc-400">
                      <span className="min-w-0 truncate">
                        源歌单：
                        <span className="font-mono text-slate-700 dark:text-zinc-200">
                          {rule.sourcePlaylistName || rule.sourcePlaylistId}
                        </span>
                      </span>
                      <span className="min-w-0 truncate">
                        目标歌单：
                        <span className="font-mono text-slate-700 dark:text-zinc-200">
                          {rule.targetPlaylistName || rule.targetPlaylistId}
                        </span>
                      </span>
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
                      loading={isDryRunning}
                      onClick={() => handleDryRun(rule.id)}
                    >
                      {!isDryRunning && <Eye className="size-3.5" />}
                      {isDryRunning ? '预览中...' : '试运行预览'}
                    </Button>

                    <Button
                      variant="secondary"
                      size="sm"
                      loading={isSyncing}
                      onClick={() => onSyncRule(rule.id)}
                    >
                      {!isSyncing && (
                        <Play className="size-3.5 text-blue-600 dark:text-blue-400" />
                      )}
                      {isSyncing ? '同步中...' : '立即同步'}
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

      {/* Dry Run Preview Modal */}
      <Modal
        open={Boolean(dryRunResult)}
        onClose={() => setDryRunResult(null)}
        size="xl"
        title="试运行匹配预览 (Dry Run)"
        description={
          dryRunResult
            ? `未修改目标歌单。源歌单共 ${dryRunResult.totalSourceTracks} 首，本次抽样预览 ${dryRunResult.items.length} 首曲目的跨平台匹配结果。`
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
            </div>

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
                          源歌单暂无可预览曲目。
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
