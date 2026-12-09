import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Download,
  History,
  RefreshCw,
  Search,
  Terminal,
  Trash2,
} from 'lucide-react';
import type {
  MappingStatus,
  SyncProgressEvent,
  SyncRuleDto,
  SyncRunDto,
  SyncRunStatus,
  TrackMappingDto,
} from '@tunesync/shared';
import { api } from '../api';
import {
  formatDuration,
  MappingStatusBadge,
  PlatformBadge,
  VersionBadge,
} from '../components/Badges';
import { TrackOpenLinks } from '../components/TrackOpenLinks';
import {
  Button,
  Card,
  CardHeader,
  EmptyState,
  Input,
  PageHeader,
  Pill,
  SegmentedControl,
  Select,
  StatusDot,
  type SemanticTone,
} from '../components/ui';

interface Props {
  rules: SyncRuleDto[];
  runs: SyncRunDto[];
  events: SyncProgressEvent[];
  onClearEvents: () => void;
  onRefreshRuns: () => Promise<void>;
}

type HistorySubTab = 'tracks' | 'runs';

const RUN_STATUS_META: Record<
  SyncRunStatus,
  { label: string; tone: SemanticTone; pulse?: boolean }
> = {
  SUCCESS: { label: '完成', tone: 'success' },
  PARTIAL: { label: '部分完成', tone: 'warning' },
  FAILED: { label: '失败', tone: 'error' },
  RUNNING: { label: '同步中', tone: 'info', pulse: true },
};

function formatElapsed(startedAt: number, finishedAt: number | null): string {
  if (!finishedAt || finishedAt < startedAt) return '进行中';
  const sec = Math.max(1, Math.round((finishedAt - startedAt) / 1000));
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${s}s`;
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

function PaginationBar({
  page,
  totalPages,
  pageSize,
  total,
  loading,
  onPageChange,
  onPageSizeChange,
}: {
  page: number;
  totalPages: number;
  pageSize: number;
  total: number;
  loading?: boolean;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange: (nextSize: number) => void;
}) {
  if (total === 0) return null;
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, total);
  const pageNumbers = buildPageNumbers(page, totalPages);

  return (
    <div className="px-4 py-3 sm:px-5 border-t border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-center gap-3 flex-wrap text-xs text-slate-500 dark:text-zinc-400">
        <span className="font-mono">
          第 {start}–{end} 条 · 共 {total} 条
        </span>
        <div className="w-28">
          <Select
            size="sm"
            value={String(pageSize)}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
          >
            <option value="20">20 条 / 页</option>
            <option value="50">50 条 / 页</option>
            <option value="100">100 条 / 页</option>
          </Select>
        </div>
      </div>

      <div className="flex items-center gap-1 flex-wrap">
        <Button
          variant="secondary"
          size="xs"
          disabled={loading || page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft className="size-3.5" />
          上一页
        </Button>

        <div className="flex items-center gap-1 mx-0.5">
          {pageNumbers.map((item, idx) =>
            item === 'ellipsis' ? (
              <span
                key={`ellipsis-${idx}`}
                className="px-1.5 text-xs text-slate-400 dark:text-zinc-500 select-none"
              >
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                disabled={loading}
                onClick={() => onPageChange(item)}
                className={`min-w-7 h-7 px-2 rounded-md text-xs font-mono transition-colors cursor-pointer disabled:opacity-50 ${
                  item === page
                    ? 'bg-blue-600 text-white font-medium shadow-2xs'
                    : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-200/70 dark:hover:bg-zinc-800'
                }`}
              >
                {item}
              </button>
            ),
          )}
        </div>

        <Button
          variant="secondary"
          size="xs"
          disabled={loading || page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          下一页
          <ChevronRight className="size-3.5" />
        </Button>
      </div>
    </div>
  );
}

export function HistoryPage({ rules, runs, events, onClearEvents, onRefreshRuns }: Props) {
  const [subTab, setSubTab] = useState<HistorySubTab>('tracks');
  const [ruleFilter, setRuleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [searchText, setSearchText] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [mappings, setMappings] = useState<TrackMappingDto[]>([]);
  const [totalMappings, setTotalMappings] = useState(0);
  const [totalMappingPages, setTotalMappingPages] = useState(1);
  const [trackPage, setTrackPage] = useState(1);
  const [trackPageSize, setTrackPageSize] = useState(20);
  const [runsPage, setRunsPage] = useState(1);
  const [runsPageSize, setRunsPageSize] = useState(20);
  const [exporting, setExporting] = useState(false);
  const [loading, setLoading] = useState(false);
  const [showTerminal, setShowTerminal] = useState(events.length > 0);
  const logContainerRef = useRef<HTMLDivElement | null>(null);
  const lastLiveReloadRef = useRef<number>(0);

  // Debounce search text & reset page to 1 when filters change
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchText.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchText]);

  useEffect(() => {
    setTrackPage(1);
  }, [ruleFilter, statusFilter, debouncedSearch, trackPageSize]);

  useEffect(() => {
    setRunsPage(1);
  }, [ruleFilter, runsPageSize]);

  const loadMappings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getMappingsPage({
        ruleId: ruleFilter || undefined,
        status: statusFilter || undefined,
        q: debouncedSearch || undefined,
        page: trackPage,
        pageSize: trackPageSize,
      });
      setMappings(res.items);
      setTotalMappings(res.total);
      setTotalMappingPages(res.totalPages);
      if (res.page !== trackPage) {
        setTrackPage(res.page);
      }
    } catch {
      // ignore transient error
    } finally {
      setLoading(false);
    }
  }, [ruleFilter, statusFilter, debouncedSearch, trackPage, trackPageSize]);

  useEffect(() => {
    loadMappings();
  }, [loadMappings]);

  // Refresh track mappings live during sync (throttled 3s) and immediately when sync finishes
  useEffect(() => {
    const last = events[events.length - 1];
    if (!last) return;
    const now = Date.now();
    if (last.type === 'sync_finished' || last.type === 'sync_error') {
      lastLiveReloadRef.current = now;
      loadMappings();
    } else if (last.type === 'track_processed' && now - lastLiveReloadRef.current >= 3000) {
      lastLiveReloadRef.current = now;
      loadMappings();
    }
  }, [events, loadMappings]);

  // Keep live terminal scrolled to bottom on new events
  useEffect(() => {
    const el = logContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [events, showTerminal]);

  const filteredRuns = ruleFilter ? runs.filter((r) => r.ruleId === ruleFilter) : runs;
  const totalRunsPages = Math.max(1, Math.ceil(filteredRuns.length / runsPageSize));
  const safeRunsPage = Math.min(runsPage, totalRunsPages);
  const pagedRuns = filteredRuns.slice(
    (safeRunsPage - 1) * runsPageSize,
    safeRunsPage * runsPageSize,
  );
  const ruleMap = new Map(rules.map((r) => [r.id, r]));

  const downloadFile = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const fetchAllFilteredForExport = async (): Promise<TrackMappingDto[]> => {
    setExporting(true);
    try {
      return await api.getMappings({
        ruleId: ruleFilter || undefined,
        status: statusFilter || undefined,
        q: debouncedSearch || undefined,
        limit: 5000,
      });
    } finally {
      setExporting(false);
    }
  };

  const handleExportCsv = async () => {
    const allItems = await fetchAllFilteredForExport();
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const header = [
      '规则',
      '源歌名',
      '源歌手',
      '源版本',
      '状态',
      '匹配度',
      '目标平台',
      '目标歌名',
      '目标歌手',
      '目标版本',
      '判定说明',
      '同步时间',
    ].join(',');
    const lines = allItems.map((m) =>
      [
        m.ruleName,
        m.sourceTrack.title,
        m.sourceTrack.artists.join(' / '),
        m.sourceTrack.versionType ?? '',
        m.status,
        m.matchScore > 0 ? `${Math.round(m.matchScore * 100)}%` : '',
        m.targetTrack?.platform ?? ruleMap.get(m.ruleId)?.targetPlatform ?? '',
        m.targetTrack?.title ?? '',
        m.targetTrack?.artists.join(' / ') ?? '',
        m.targetTrack?.versionType ?? '',
        m.matchReason ?? '',
        new Date(m.lastSyncedAt).toLocaleString('zh-CN'),
      ]
        .map(esc)
        .join(','),
    );
    downloadFile(
      `tunesync-mappings-${new Date().toISOString().slice(0, 10)}.csv`,
      '\uFEFF' + [header, ...lines].join('\n'),
      'text/csv;charset=utf-8',
    );
  };

  const handleExportMissingMarkdown = async () => {
    const allItems = await fetchAllFilteredForExport();
    const missing = allItems.filter(
      (m) => m.status === 'NOT_FOUND' || m.status === 'NEEDS_REVIEW',
    );
    const targetList = missing.length > 0 ? missing : allItems;
    const md = [
      `# Tunesync 未匹配 / 待确认曲目清单 (${new Date().toLocaleDateString('zh-CN')})`,
      '',
      `共 ${targetList.length} 首曲目：`,
      '',
      '| 歌名 | 歌手 | 专辑 | 状态 | 规则 | 判定说明 |',
      '| :--- | :--- | :--- | :--- | :--- | :--- |',
      ...targetList.map(
        (m) =>
          `| ${m.sourceTrack.title.replace(/\|/g, '\\|')} | ${m.sourceTrack.artists
            .join(' / ')
            .replace(/\|/g, '\\|')} | ${(m.sourceTrack.album ?? '').replace(/\|/g, '\\|')} | ${
            m.status
          } | ${m.ruleName.replace(/\|/g, '\\|')} | ${(m.matchReason ?? '').replace(/\|/g, '\\|')} |`,
      ),
    ].join('\n');
    downloadFile(
      `tunesync-missing-${new Date().toISOString().slice(0, 10)}.md`,
      md,
      'text/markdown;charset=utf-8',
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="同步记录"
        description="按曲目明细或执行批次追溯每一次同步结果、Live/录音室版本匹配依据与实时日志。"
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowTerminal((v) => !v)}
            >
              <Terminal className="size-3.5" />
              {showTerminal ? '收起实时日志' : `实时日志${events.length > 0 ? ` (${events.length})` : ''}`}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              loading={loading}
              onClick={() => {
                loadMappings();
                onRefreshRuns();
              }}
            >
              {!loading && <RefreshCw className="size-3.5" />}
              刷新记录
            </Button>
          </div>
        }
      />

      {/* Collapsible Real-Time SSE Log Terminal (Chronological: oldest -> newest, auto-scrolls bottom) */}
      {showTerminal && (
        <div className="rounded-xl bg-slate-900 dark:bg-zinc-950 border border-slate-800 dark:border-zinc-800 text-slate-200 overflow-hidden flex flex-col shadow-xs">
          <div className="bg-slate-950/60 dark:bg-zinc-900/80 border-b border-slate-800 dark:border-zinc-800 px-4 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Terminal className="size-3.5 text-slate-400 shrink-0" />
              <span className="text-xs font-medium text-slate-100">
                实时同步日志（按时间顺序，最新在底部）
              </span>
              <span className="text-[11px] font-mono text-slate-400">{events.length} 条</span>
            </div>
            {events.length > 0 && (
              <button
                type="button"
                onClick={onClearEvents}
                className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-100 cursor-pointer"
              >
                <Trash2 className="size-3" />
                清空
              </button>
            )}
          </div>
          <div
            ref={logContainerRef}
            className="max-h-56 overflow-y-auto px-4 py-3 space-y-1.5 text-xs font-mono"
          >
            {events.length === 0 ? (
              <div className="text-slate-400">等待同步事件触发...</div>
            ) : (
              events.map((ev, idx) => (
                <div key={`${ev.timestamp}-${idx}`} className="leading-relaxed break-words">
                  <span className="text-slate-500">
                    [{new Date(ev.timestamp).toLocaleTimeString('zh-CN')}]
                  </span>{' '}
                  {ev.processed !== undefined && ev.total !== undefined && (
                    <span className="text-blue-400">
                      ({ev.processed}/{ev.total}){' '}
                    </span>
                  )}
                  <span
                    className={
                      ev.type === 'sync_error'
                        ? 'text-rose-400'
                        : ev.type === 'sync_finished'
                          ? 'text-emerald-400'
                          : 'text-slate-200'
                    }
                  >
                    {ev.message}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Main Card with Sub-Tab Switcher + Filter Toolbar */}
      <Card className="overflow-hidden">
        <CardHeader
          title={
            subTab === 'tracks'
              ? `曲目同步明细（${totalMappings}）`
              : `执行批次记录（${filteredRuns.length}）`
          }
          description={
            subTab === 'tracks'
              ? '展示已写入、版本降级、待审核及未找到的逐曲映射详情'
              : '展示每次定时或手动同步的汇总统计、耗时与限流提示'
          }
          action={
            <div className="flex items-center gap-2 flex-wrap">
              {subTab === 'tracks' && totalMappings > 0 && (
                <>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={exporting}
                    onClick={handleExportCsv}
                  >
                    <Download className="size-3.5" />
                    导出 CSV
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={exporting}
                    onClick={handleExportMissingMarkdown}
                  >
                    <Download className="size-3.5" />
                    导出未匹配清单
                  </Button>
                </>
              )}
              <SegmentedControl<HistorySubTab>
                value={subTab}
                onChange={setSubTab}
                options={[
                  { value: 'tracks', label: '曲目明细' },
                  { value: 'runs', label: '执行批次' },
                ]}
              />
            </div>
          }
        />

        {/* Filters */}
        <div className="px-4 py-3 sm:px-5 border-b border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60 grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-4">
            <Select size="sm" value={ruleFilter} onChange={(e) => setRuleFilter(e.target.value)}>
              <option value="">全部同步规则</option>
              {rules.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
          </div>

          {subTab === 'tracks' && (
            <>
              <div className="sm:col-span-3">
                <Select
                  size="sm"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                >
                  <option value="">全部状态</option>
                  <option value="SYNCED">精确命中 (SYNCED)</option>
                  <option value="DEGRADED">版本降级 (DEGRADED)</option>
                  <option value="NEEDS_REVIEW">待人工确认 (NEEDS_REVIEW)</option>
                  <option value="NOT_FOUND">未找到/无版权 (NOT_FOUND)</option>
                  <option value="IGNORED">已忽略 (IGNORED)</option>
                </Select>
              </div>
              <div className="sm:col-span-5 relative">
                <Search className="size-3.5 text-slate-400 dark:text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  size="sm"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="搜索歌名、歌手或判定依据..."
                  className="pl-8"
                />
              </div>
            </>
          )}
        </div>

        {/* Sub-Tab 1: Per-Track Sync Mappings */}
        {subTab === 'tracks' && (
          <>
            {mappings.length === 0 ? (
              <EmptyState
                compact
                icon={<History className="size-4" />}
                title="暂无符合条件的曲目同步记录"
                description="触发一次歌单同步后，每首歌的匹配结果与版本判定依据都会记录在这里。"
              />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-zinc-950/60 border-b border-slate-200 dark:border-zinc-800">
                        <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                          源曲目
                        </th>
                      <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                        目标匹配结果
                      </th>
                      <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                        状态 / 匹配度
                      </th>
                      <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                        判定说明
                      </th>
                      <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 text-right whitespace-nowrap">
                        同步时间
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-zinc-800">
                    {mappings.map((m) => {
                      const rule = ruleMap.get(m.ruleId);
                      const targetPlatform = m.targetTrack?.platform ?? rule?.targetPlatform;
                      return (
                        <tr key={m.id} className="hover:bg-slate-50 dark:hover:bg-zinc-800/50">
                          <td className="px-4 py-3 align-top max-w-[260px]">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[13px] font-medium text-slate-900 dark:text-zinc-100 break-words">
                                {m.sourceTrack.title}
                              </span>
                              <VersionBadge version={m.sourceTrack.versionType} />
                              <TrackOpenLinks track={m.sourceTrack} compact />
                            </div>
                            <div className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 truncate">
                              {m.sourceTrack.artists.join(' / ')}
                              {m.sourceTrack.album ? ` · ${m.sourceTrack.album}` : ''}
                            </div>
                            <div className="flex items-center gap-1.5 mt-1.5">
                              <PlatformBadge platform={m.sourceTrack.platform} />
                              <span className="text-[11px] text-slate-400 dark:text-zinc-500 truncate">
                                {m.ruleName}
                              </span>
                            </div>
                          </td>

                          <td className="px-4 py-3 align-top max-w-[280px]">
                            {m.targetTrack ? (
                              <div className="space-y-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <ArrowRight className="size-3 text-slate-400 dark:text-zinc-500 shrink-0" />
                                  <span className="text-[13px] font-medium text-slate-900 dark:text-zinc-100 break-words">
                                    {m.targetTrack.title}
                                  </span>
                                  <VersionBadge version={m.targetTrack.versionType} />
                                  <TrackOpenLinks track={m.targetTrack} compact />
                                </div>
                                <div className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                                  {m.targetTrack.artists.join(' / ')} ·{' '}
                                  <span className="font-mono">
                                    {formatDuration(m.targetTrack.durationMs)}
                                  </span>
                                </div>
                                {targetPlatform && (
                                  <div className="flex items-center gap-1.5 pt-0.5">
                                    <PlatformBadge platform={targetPlatform} />
                                    {rule?.targetPlaylistName && (
                                      <span className="text-[11px] text-slate-400 dark:text-zinc-500 truncate">
                                        {rule.targetPlaylistName}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="space-y-1.5">
                                <span className="text-xs text-slate-400 dark:text-zinc-500">
                                  未匹配到目标曲目
                                </span>
                                {targetPlatform && (
                                  <div className="flex items-center gap-1.5">
                                    <PlatformBadge platform={targetPlatform} />
                                    {rule?.targetPlaylistName && (
                                      <span className="text-[11px] text-slate-400 dark:text-zinc-500 truncate">
                                        {rule.targetPlaylistName}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}
                          </td>

                          <td className="px-4 py-3 align-top whitespace-nowrap">
                            <div className="flex flex-col items-start gap-1">
                              <MappingStatusBadge status={m.status as MappingStatus} />
                              {m.matchScore > 0 && (
                                <Pill tone="neutral" mono>
                                  {(m.matchScore * 100).toFixed(0)}%
                                </Pill>
                              )}
                            </div>
                          </td>

                          <td className="px-4 py-3 align-top max-w-[300px]">
                            <p className="text-xs text-slate-600 dark:text-zinc-400 leading-relaxed break-words">
                              {m.matchReason || '-'}
                            </p>
                          </td>

                          <td className="px-4 py-3 align-top text-right text-xs text-slate-500 dark:text-zinc-400 font-mono whitespace-nowrap">
                            {new Date(m.lastSyncedAt).toLocaleString('zh-CN')}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <PaginationBar
                page={trackPage}
                totalPages={totalMappingPages}
                pageSize={trackPageSize}
                total={totalMappings}
                loading={loading}
                onPageChange={setTrackPage}
                onPageSizeChange={setTrackPageSize}
              />
              </>
            )}
          </>
        )}

        {/* Sub-Tab 2: Execution Runs */}
        {subTab === 'runs' && (
          <>
            {filteredRuns.length === 0 ? (
              <EmptyState
                compact
                icon={<History className="size-4" />}
                title="暂无同步执行记录"
                description="在「同步规则」页触发同步后，历史批次统计会展示在这里。"
              />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-zinc-950/60 border-b border-slate-200 dark:border-zinc-800">
                        <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                          规则
                        </th>
                      <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                        状态
                      </th>
                      <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 text-right whitespace-nowrap">
                        新增
                      </th>
                      <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 text-right whitespace-nowrap">
                        移除
                      </th>
                      <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 text-right whitespace-nowrap">
                        降级
                      </th>
                      <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 text-right whitespace-nowrap">
                        待审
                      </th>
                      <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 text-right whitespace-nowrap">
                        未找到
                      </th>
                      <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 text-right whitespace-nowrap">
                        耗时
                      </th>
                      <th className="px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-zinc-400 text-right whitespace-nowrap">
                        开始时间
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-zinc-800">
                    {pagedRuns.map((run) => {
                      const statusCfg = RUN_STATUS_META[run.status];
                      const rule = ruleMap.get(run.ruleId);
                      return (
                        <tr key={run.id} className="hover:bg-slate-50 dark:hover:bg-zinc-800/50">
                          <td className="px-4 py-3 align-top max-w-[300px]">
                            <div className="text-[13px] font-medium text-slate-900 dark:text-zinc-100 truncate">
                              {run.ruleName ?? run.ruleId}
                            </div>
                            {rule && (() => {
                              const isMultiSource = (rule.sources?.length ?? 1) > 1;
                              const uniqueSourcePlatforms = isMultiSource
                                ? [...new Set(rule.sources!.map((s) => s.platform))]
                                : [rule.sourcePlatform];
                              return (
                                <div className="flex items-center gap-1.5 flex-wrap mt-1">
                                  {isMultiSource ? (
                                    <>
                                      <span className="inline-flex items-center gap-1 flex-wrap">
                                        {uniqueSourcePlatforms.map((platform) => (
                                          <PlatformBadge key={platform} platform={platform} />
                                        ))}
                                      </span>
                                      <Pill tone="info" mono>
                                        {rule.sources!.length}→1
                                      </Pill>
                                    </>
                                  ) : (
                                    <PlatformBadge platform={rule.sourcePlatform} />
                                  )}
                                  <span className="inline-flex items-center gap-1.5 shrink-0">
                                    {rule.syncMode === 'BIDIRECTIONAL' ? (
                                      <ArrowLeftRight className="size-3 text-blue-600 dark:text-blue-400 shrink-0" />
                                    ) : (
                                      <ArrowRight className="size-3 text-slate-400 dark:text-zinc-500 shrink-0" />
                                    )}
                                    <PlatformBadge platform={rule.targetPlatform} />
                                  </span>
                                </div>
                              );
                            })()}
                            {run.errorMessage && (
                              <div className="text-xs text-rose-600 dark:text-rose-400 mt-1 break-words leading-relaxed">
                                {run.errorMessage}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 align-top whitespace-nowrap">
                            <StatusDot
                              tone={statusCfg.tone}
                              pulse={statusCfg.pulse}
                              label={statusCfg.label}
                            />
                          </td>
                          <td className="px-4 py-3 align-top text-right text-[13px] font-medium text-slate-900 dark:text-zinc-100 font-mono">
                            {run.addedCount > 0 ? `+${run.addedCount}` : '0'}
                          </td>
                          <td className="px-4 py-3 align-top text-right text-xs text-slate-500 dark:text-zinc-400 font-mono">
                            {run.removedCount ? `-${run.removedCount}` : '0'}
                          </td>
                          <td className="px-4 py-3 align-top text-right text-xs text-slate-500 dark:text-zinc-400 font-mono">
                            {run.degradedCount}
                          </td>
                          <td className="px-4 py-3 align-top text-right text-xs text-slate-500 dark:text-zinc-400 font-mono">
                            {run.reviewCount}
                          </td>
                          <td className="px-4 py-3 align-top text-right text-xs text-slate-500 dark:text-zinc-400 font-mono">
                            {run.notFoundCount}
                          </td>
                          <td className="px-4 py-3 align-top text-right text-xs text-slate-500 dark:text-zinc-400 font-mono whitespace-nowrap">
                            {formatElapsed(run.startedAt, run.finishedAt)}
                          </td>
                          <td className="px-4 py-3 align-top text-right text-xs text-slate-500 dark:text-zinc-400 font-mono whitespace-nowrap">
                            {new Date(run.startedAt).toLocaleString('zh-CN')}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <PaginationBar
                page={safeRunsPage}
                totalPages={totalRunsPages}
                pageSize={runsPageSize}
                total={filteredRuns.length}
                onPageChange={setRunsPage}
                onPageSizeChange={setRunsPageSize}
              />
              </>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
