import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, CheckCircle2, Search, Trash2, XCircle } from 'lucide-react';
import type { CanonicalTrack, ReviewItemDto, SyncRuleDto } from '@tunesync/shared';
import { api } from '../api';
import { localizeMatchReason, useI18n } from '../lib/i18n';
import {
  formatDuration,
  PlatformBadge,
  VersionBadge,
} from '../components/Badges';
import { TrackOpenLinks } from '../components/TrackOpenLinks';
import {
  Button,
  Card,
  EmptyState,
  Input,
  PageHeader,
  Pill,
  Select,
  cn,
  type SemanticTone,
} from '../components/ui';

interface Props {
  reviews: ReviewItemDto[];
  rules: SyncRuleDto[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
}

const REASON_CONFIG = {
  LOW_CONFIDENCE: { zh: '匹配置信度偏低', en: 'Low Confidence', tone: 'info' },
  VERSION_DEGRADED: {
    zh: '版本已降级（可替换）',
    en: 'Version Degraded (Replaceable)',
    tone: 'warning',
  },
  STRICT_MISMATCH: {
    zh: '严格模式版本不符',
    en: 'Strict Version Mismatch',
    tone: 'warning',
  },
  NOT_FOUND: { zh: '未找到 / 无版权', en: 'Not Found / Unavailable', tone: 'error' },
} as const satisfies Record<string, { zh: string; en: string; tone: SemanticTone }>;

type KnownReason = keyof typeof REASON_CONFIG;

function getScoreTone(score: number): SemanticTone {
  if (score >= 0.8) return 'success';
  if (score >= 0.6) return 'info';
  return 'warning';
}

export function ReviewsPage({ reviews, rules, onRefresh, onNotify }: Props) {
  const { t, isEn } = useI18n();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [minApprovePct, setMinApprovePct] = useState<number>(80);
  const [batchBusyAction, setBatchBusyAction] = useState<
    'select_top_candidate' | 'approve_threshold' | 'ignore' | null
  >(null);
  const lastClickedIndexRef = useRef<number | null>(null);
  const selectAllCheckboxRef = useRef<HTMLInputElement | null>(null);
  const [ruleFilter, setRuleFilter] = useState('');
  const [reasonFilter, setReasonFilter] = useState('');
  const [searchText, setSearchText] = useState('');
  const [searchOpenFor, setSearchOpenFor] = useState<string | null>(null);
  const [manualQuery, setManualQuery] = useState('');
  const [manualResults, setManualResults] = useState<CanonicalTrack[]>([]);
  const [manualSearchedFor, setManualSearchedFor] = useState<string | null>(null);
  const [manualError, setManualError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);

  const ruleMap = new Map(rules.map((r) => [r.id, r]));

  const countByRule = new Map<string, number>();
  for (const r of reviews) {
    countByRule.set(r.ruleId, (countByRule.get(r.ruleId) ?? 0) + 1);
  }

  const ruleOptions: Array<{ id: string; name: string; count: number }> = [];
  const seenRuleIds = new Set<string>();
  for (const r of rules) {
    seenRuleIds.add(r.id);
    ruleOptions.push({ id: r.id, name: r.name, count: countByRule.get(r.id) ?? 0 });
  }
  for (const rev of reviews) {
    if (!seenRuleIds.has(rev.ruleId)) {
      seenRuleIds.add(rev.ruleId);
      ruleOptions.push({
        id: rev.ruleId,
        name: rev.ruleName,
        count: countByRule.get(rev.ruleId) ?? 0,
      });
    }
  }

  const queryLower = searchText.trim().toLowerCase();
  const filteredReviews = reviews.filter((item) => {
    if (ruleFilter && item.ruleId !== ruleFilter) return false;
    if (reasonFilter && item.reason !== reasonFilter) return false;
    if (queryLower) {
      const hay = [
        item.sourceTrack.title,
        ...item.sourceTrack.artists,
        item.sourceTrack.album ?? '',
        item.ruleName,
        item.matchReason ?? '',
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(queryLower)) return false;
    }
    return true;
  });

  // Auto-prune selections that are no longer in the review queue
  useEffect(() => {
    const validIds = new Set(reviews.map((r) => r.id));
    setSelectedIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [reviews]);

  const selectedSet = new Set(selectedIds);
  const filteredIds = filteredReviews.map((r) => r.id);
  const selectedInFiltered = filteredReviews.filter((r) => selectedSet.has(r.id));
  const selectedWithCandidateIds = selectedInFiltered
    .filter((r) => r.candidates.length > 0)
    .map((r) => r.id);
  const withCandidateFilteredIds = filteredReviews
    .filter((r) => r.candidates.length > 0)
    .map((r) => r.id);
  const highScoreFilteredIds = filteredReviews
    .filter(
      (r) =>
        r.candidates.length > 0 && Math.round((r.candidates[0]?.score ?? 0) * 100) >= minApprovePct,
    )
    .map((r) => r.id);
  const noCandidateFilteredIds = filteredReviews
    .filter((r) => r.candidates.length === 0)
    .map((r) => r.id);
  const allFilteredSelected =
    filteredIds.length > 0 && selectedInFiltered.length === filteredIds.length;
  const someFilteredSelected =
    selectedInFiltered.length > 0 && selectedInFiltered.length < filteredIds.length;

  useEffect(() => {
    if (selectAllCheckboxRef.current) {
      selectAllCheckboxRef.current.indeterminate = someFilteredSelected;
    }
  }, [someFilteredSelected]);

  const toggleSelectItem = (id: string, index: number, shiftKey: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const willSelect = !next.has(id);
      if (shiftKey && lastClickedIndexRef.current !== null) {
        const start = Math.min(lastClickedIndexRef.current, index);
        const end = Math.max(lastClickedIndexRef.current, index);
        for (let i = start; i <= end; i++) {
          const itemId = filteredReviews[i]?.id;
          if (!itemId) continue;
          if (willSelect) next.add(itemId);
          else next.delete(itemId);
        }
      } else {
        if (willSelect) next.add(id);
        else next.delete(id);
      }
      return [...next];
    });
    lastClickedIndexRef.current = index;
  };

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      const filteredSet = new Set(filteredIds);
      setSelectedIds((prev) => prev.filter((id) => !filteredSet.has(id)));
    } else {
      setSelectedIds((prev) => [...new Set([...prev, ...filteredIds])]);
    }
  };

  const runBatchResolve = async (
    targetIds: string[],
    action: 'select_top_candidate' | 'ignore',
    busyKey: 'select_top_candidate' | 'approve_threshold' | 'ignore',
    messages: {
      zhAction: string;
      enSuccess: (count: number) => string;
      enPartial: (succeeded: number, failed: number, firstErr: string) => string;
    },
  ) => {
    setBatchBusyAction(busyKey);
    try {
      let totalSucceeded = 0;
      let totalFailed = 0;
      const allErrors: Array<{ id: string; error: string }> = [];

      // Chunk into batches of 200 to stay within API batch limit
      for (let i = 0; i < targetIds.length; i += 200) {
        const chunk = targetIds.slice(i, i + 200);
        const res = await api.batchResolveReviews({ reviewIds: chunk, action });
        totalSucceeded += res.succeeded;
        totalFailed += res.failed;
        allErrors.push(...res.errors);
      }

      const failedSet = new Set(allErrors.map((e) => e.id));
      setSelectedIds((prev) => {
        const remaining = prev.filter((id) => !targetIds.includes(id) || failedSet.has(id));
        if (busyKey === 'approve_threshold' && failedSet.size > 0) {
          return [...new Set([...remaining, ...failedSet])];
        }
        return remaining;
      });
      await onRefresh();
      if (totalFailed === 0) {
        onNotify(
          t(
            `已${messages.zhAction} ${totalSucceeded} 首曲目`,
            messages.enSuccess(totalSucceeded),
          ),
        );
      } else {
        const firstErrZh = allErrors[0]?.error ? `（首个失败原因：${allErrors[0].error}）` : '';
        const firstErrEn = allErrors[0]?.error ? ` (first error: ${allErrors[0].error})` : '';
        onNotify(
          t(
            `${messages.zhAction}完成：成功 ${totalSucceeded} 首，失败 ${totalFailed} 首${firstErrZh}`,
            messages.enPartial(totalSucceeded, totalFailed, firstErrEn),
          ),
          totalSucceeded === 0,
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBatchBusyAction(null);
    }
  };

  const handleBatchResolve = async (action: 'select_top_candidate' | 'ignore') => {
    const targetIds =
      action === 'select_top_candidate'
        ? selectedWithCandidateIds
        : selectedInFiltered.map((r) => r.id);
    if (targetIds.length === 0) return;

    const confirmMsg =
      action === 'ignore'
        ? t(
            `确定批量忽略选中的 ${targetIds.length} 首待审核曲目吗？后续同步将自动跳过这些曲目。`,
            `Ignore ${targetIds.length} selected review ${targetIds.length === 1 ? 'track' : 'tracks'}? Future syncs will skip them automatically.`,
          )
        : t(
            `确定批量采纳所选 ${targetIds.length} 首曲目的第 1 顺位候选并写入目标歌单吗？`,
            `Approve the #1 candidate for ${targetIds.length} selected ${targetIds.length === 1 ? 'track' : 'tracks'} and add to the target playlist?`,
          );
    if (!confirm(confirmMsg)) return;

    await runBatchResolve(
      targetIds,
      action,
      action,
      action === 'ignore'
        ? {
            zhAction: '批量忽略',
            enSuccess: (n) => `Ignored ${n} ${n === 1 ? 'track' : 'tracks'}`,
            enPartial: (ok, fail, err) =>
              `Batch ignore finished: ${ok} succeeded, ${fail} failed${err}`,
          }
        : {
            zhAction: '批量采纳首选并写入',
            enSuccess: (n) =>
              `Approved and added top candidate for ${n} ${n === 1 ? 'track' : 'tracks'}`,
            enPartial: (ok, fail, err) =>
              `Batch approve finished: ${ok} succeeded, ${fail} failed${err}`,
          },
    );
  };

  const handleApproveByThreshold = async () => {
    if (highScoreFilteredIds.length === 0) return;
    const isFiltered = Boolean(ruleFilter || reasonFilter || searchText.trim());
    const scopeHintZh = isFiltered ? '当前筛选列表中' : '待审核列表中';
    const scopeHintEn = isFiltered ? 'in the current filtered list' : 'in the review queue';
    const confirmMsg = t(
      `确定一键批准${scopeHintZh}匹配度 ≥ ${minApprovePct}% 的这 ${highScoreFilteredIds.length} 首曲目吗？\n\n将自动采纳每首的第 1 顺位候选并写入目标歌单（适合歌名与歌手一致、仅版本不同的条目）。`,
      `Approve all ${highScoreFilteredIds.length} ${highScoreFilteredIds.length === 1 ? 'track' : 'tracks'} ${scopeHintEn} with match score ≥ ${minApprovePct}%?\n\nThis will select the #1 candidate for each track and add it to the target playlist (ideal when title and artist match and only the version differs).`,
    );
    if (!confirm(confirmMsg)) return;

    await runBatchResolve(
      highScoreFilteredIds,
      'select_top_candidate',
      'approve_threshold',
      {
        zhAction: `一键批准 ≥${minApprovePct}% 并写入`,
        enSuccess: (n) =>
          `Approved and added ${n} ${n === 1 ? 'track' : 'tracks'} (≥${minApprovePct}%)`,
        enPartial: (ok, fail, err) =>
          `Approve ≥${minApprovePct}% finished: ${ok} succeeded, ${fail} failed${err}`,
      },
    );
  };

  const handleSelectCandidate = async (reviewId: string, candidateIndex: number) => {
    setBusyId(reviewId);
    try {
      await api.resolveReview(reviewId, { action: 'select_candidate', candidateIndex });
      await onRefresh();
      onNotify(t('已写入目标歌单并完成审核', 'Added to target playlist and marked resolved'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  };

  const handleManualPick = async (reviewId: string, track: CanonicalTrack) => {
    setBusyId(reviewId);
    try {
      await api.resolveReview(reviewId, { action: 'manual_track', customTrack: track });
      setSearchOpenFor(null);
      setManualResults([]);
      setManualSearchedFor(null);
      setManualError(null);
      await onRefresh();
      onNotify(
        t(
          `已手动选定「${track.title}」并写入目标歌单`,
          `Manually selected "${track.title}" and added to target playlist`,
        ),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  };

  const handleIgnore = async (reviewId: string) => {
    setBusyId(reviewId);
    try {
      await api.resolveReview(reviewId, { action: 'ignore' });
      await onRefresh();
      onNotify(t('已标记忽略，后续同步将跳过该曲目', 'Marked as ignored; future syncs will skip this track'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  };

  const handleClearAll = async () => {
    const activeRuleName = ruleFilter ? ruleMap.get(ruleFilter)?.name : null;
    const scopeLabelZh = activeRuleName ? `规则「${activeRuleName}」的` : '全部';
    const scopeLabelEn = activeRuleName
      ? `the review queue for rule "${activeRuleName}"`
      : 'the entire review queue';
    if (
      !confirm(
        t(
          `确定清空${scopeLabelZh}待审核队列并重置对应未匹配曲目的状态？\n\n• 已成功同步的曲目不受影响\n• 下次同步时将使用当前模型（如本地小模型）重新识别并匹配这些曲目`,
          `Clear ${scopeLabelEn} and reset unmatched track statuses?\n\n• Successfully synced tracks will not be affected\n• On the next sync, these tracks will be re-matched using the current model`,
        ),
      )
    ) {
      return;
    }
    setClearing(true);
    try {
      const res = await api.clearReviews('reset_for_resync', ruleFilter || undefined);
      await onRefresh();
      onNotify(
        t(
          `已清空 ${res.clearedReviews} 条待审核记录（重置 ${res.resetMappings} 首曲目待重新匹配）`,
          `Cleared ${res.clearedReviews} review ${res.clearedReviews === 1 ? 'item' : 'items'} (reset ${res.resetMappings} ${res.resetMappings === 1 ? 'track' : 'tracks'} for re-matching)`,
        ),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setClearing(false);
    }
  };

  const handleManualSearch = async (item: ReviewItemDto) => {
    const rule = ruleMap.get(item.ruleId);
    if (!rule) {
      onNotify(
        t(
          '未找到该审核项关联的同步规则，无法执行目标库搜索',
          'Sync rule not found for this review item; unable to search target catalog',
        ),
        true,
      );
      return;
    }
    if (!manualQuery.trim()) return;
    const searchAccountId =
      item.direction === 'REVERSE' ? rule.sourceAccountId : rule.targetAccountId;
    setSearching(true);
    setManualError(null);
    setManualSearchedFor(null);
    try {
      const tracks = await api.searchAccountTracks(searchAccountId, manualQuery.trim());
      setManualResults(tracks);
      setManualSearchedFor(item.id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setManualResults([]);
      setManualError(msg);
      onNotify(msg, true);
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('审核队列', 'Review Queue')}
        description={t(
          '对跨区翻译疑难、版本降级或严格模式未命中的歌曲，可一键选定候选或手动搜索目标曲库替换。',
          'Resolve cross-region translations, degraded versions, or strict-mode misses by picking a candidate or searching the target catalog manually.',
        )}
        actions={
          reviews.length > 0 ? (
            <div className="flex items-center gap-2">
              <Pill tone="warning" mono>
                {ruleFilter || reasonFilter || searchText
                  ? t(
                      `显示 ${filteredReviews.length} / ${reviews.length} 项`,
                      `Showing ${filteredReviews.length} / ${reviews.length}`,
                    )
                  : t(`待审核 ${reviews.length} 项`, `${reviews.length} pending`)}
              </Pill>
              <Button
                variant="danger-soft"
                size="sm"
                loading={clearing}
                onClick={handleClearAll}
              >
                {!clearing && <Trash2 className="size-3.5" />}
                {clearing
                  ? t('清空中...', 'Clearing...')
                  : ruleFilter
                    ? t('清空当前规则并重匹配', 'Clear Rule & Re-match')
                    : t('清空队列并允许重匹配', 'Clear Queue & Re-match')}
              </Button>
            </div>
          ) : (
            <Pill tone="success">{t('队列已清空', 'Queue Clear')}</Pill>
          )
        }
      />

      {reviews.length > 0 && (
        <Card className="px-4 py-3 sm:px-5">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-4">
              <Select
                size="sm"
                value={ruleFilter}
                onChange={(e) => setRuleFilter(e.target.value)}
              >
                <option value="">
                  {t(`全部同步规则（${reviews.length}）`, `All sync rules (${reviews.length})`)}
                </option>
                {ruleOptions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {t(`${r.name}（${r.count}）`, `${r.name} (${r.count})`)}
                  </option>
                ))}
              </Select>
            </div>
            <div className="sm:col-span-3">
              <Select
                size="sm"
                value={reasonFilter}
                onChange={(e) => setReasonFilter(e.target.value)}
              >
                <option value="">{t('全部待审原因', 'All reasons')}</option>
                <option value="LOW_CONFIDENCE">
                  {t(REASON_CONFIG.LOW_CONFIDENCE.zh, REASON_CONFIG.LOW_CONFIDENCE.en)}
                </option>
                <option value="VERSION_DEGRADED">
                  {t(REASON_CONFIG.VERSION_DEGRADED.zh, REASON_CONFIG.VERSION_DEGRADED.en)}
                </option>
                <option value="STRICT_MISMATCH">
                  {t(REASON_CONFIG.STRICT_MISMATCH.zh, REASON_CONFIG.STRICT_MISMATCH.en)}
                </option>
                <option value="NOT_FOUND">
                  {t(REASON_CONFIG.NOT_FOUND.zh, REASON_CONFIG.NOT_FOUND.en)}
                </option>
              </Select>
            </div>
            <div className="sm:col-span-5 relative">
              <Search className="size-3.5 text-slate-400 dark:text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                size="sm"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder={t(
                  '搜索歌名、歌手或判定说明...',
                  'Search title, artist, or match note...',
                )}
                className="pl-8"
              />
            </div>
          </div>

          {/* Batch Selection & Actions Bar */}
          {filteredReviews.length > 0 && (
            <div className="mt-3 pt-3 border-t border-slate-200/80 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 flex-wrap">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-zinc-300 cursor-pointer select-none">
                  <input
                    ref={selectAllCheckboxRef}
                    type="checkbox"
                    checked={allFilteredSelected}
                    onChange={toggleSelectAllFiltered}
                    disabled={batchBusyAction !== null}
                    className="rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500 cursor-pointer"
                  />
                  <span>
                    {t(
                      `全选当前列表（${filteredReviews.length}）`,
                      `Select all (${filteredReviews.length})`,
                    )}
                  </span>
                </label>

                {highScoreFilteredIds.length > 0 && (
                  <button
                    type="button"
                    disabled={batchBusyAction !== null}
                    onClick={() => setSelectedIds(highScoreFilteredIds)}
                    className="text-[11.5px] px-2 py-1 rounded-md border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 hover:border-emerald-300 dark:hover:border-emerald-700 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {t(
                      `选中 ≥${minApprovePct}%（${highScoreFilteredIds.length}）`,
                      `Select ≥${minApprovePct}% (${highScoreFilteredIds.length})`,
                    )}
                  </button>
                )}

                {withCandidateFilteredIds.length > 0 && (
                  <button
                    type="button"
                    disabled={batchBusyAction !== null}
                    onClick={() => setSelectedIds(withCandidateFilteredIds)}
                    className="text-[11.5px] px-2 py-1 rounded-md border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 text-slate-600 dark:text-zinc-300 hover:border-blue-300 dark:hover:border-blue-700 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {t(
                      `选中有候选（${withCandidateFilteredIds.length}）`,
                      `With candidates (${withCandidateFilteredIds.length})`,
                    )}
                  </button>
                )}

                {noCandidateFilteredIds.length > 0 && (
                  <button
                    type="button"
                    disabled={batchBusyAction !== null}
                    onClick={() => setSelectedIds(noCandidateFilteredIds)}
                    className="text-[11.5px] px-2 py-1 rounded-md border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 text-slate-600 dark:text-zinc-300 hover:border-blue-300 dark:hover:border-blue-700 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {t(
                      `选中无候选（${noCandidateFilteredIds.length}）`,
                      `No candidates (${noCandidateFilteredIds.length})`,
                    )}
                  </button>
                )}

                {selectedInFiltered.length > 0 && (
                  <button
                    type="button"
                    disabled={batchBusyAction !== null}
                    onClick={() => setSelectedIds([])}
                    className="text-[11.5px] text-slate-400 dark:text-zinc-500 hover:text-slate-700 dark:hover:text-zinc-300 cursor-pointer disabled:opacity-50"
                  >
                    {t('取消选择', 'Clear selection')}
                  </button>
                )}
              </div>

              {selectedInFiltered.length > 0 ? (
                <div className="flex items-center gap-2 flex-wrap">
                  <Pill tone="info" mono>
                    {t(`已选 ${selectedInFiltered.length} 项`, `${selectedInFiltered.length} selected`)}
                  </Pill>
                  {selectedWithCandidateIds.length > 0 && (
                    <Button
                      variant="primary"
                      size="xs"
                      loading={batchBusyAction === 'select_top_candidate'}
                      disabled={batchBusyAction !== null && batchBusyAction !== 'select_top_candidate'}
                      onClick={() => handleBatchResolve('select_top_candidate')}
                    >
                      {batchBusyAction !== 'select_top_candidate' && <Check className="size-3.5" />}
                      {batchBusyAction === 'select_top_candidate'
                        ? t('批量写入中...', 'Approving...')
                        : t(
                            `批量写入首选 (${selectedWithCandidateIds.length})`,
                            `Approve Top (${selectedWithCandidateIds.length})`,
                          )}
                    </Button>
                  )}
                  <Button
                    variant="danger-soft"
                    size="xs"
                    loading={batchBusyAction === 'ignore'}
                    disabled={batchBusyAction !== null && batchBusyAction !== 'ignore'}
                    onClick={() => handleBatchResolve('ignore')}
                  >
                    {batchBusyAction !== 'ignore' && <XCircle className="size-3.5" />}
                    {batchBusyAction === 'ignore'
                      ? t('批量忽略中...', 'Ignoring...')
                      : t(
                          `批量忽略 (${selectedInFiltered.length})`,
                          `Ignore (${selectedInFiltered.length})`,
                        )}
                  </Button>
                </div>
              ) : (
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="w-[120px]">
                    <Select
                      size="sm"
                      value={String(minApprovePct)}
                      onChange={(e) => setMinApprovePct(Number(e.target.value) || 80)}
                      disabled={batchBusyAction !== null}
                      aria-label={t('一键批准匹配度阈值', 'Auto-approve match score threshold')}
                    >
                      <option value="90">{t('匹配度 ≥ 90%', 'Score ≥ 90%')}</option>
                      <option value="85">{t('匹配度 ≥ 85%', 'Score ≥ 85%')}</option>
                      <option value="80">{t('匹配度 ≥ 80%', 'Score ≥ 80%')}</option>
                      <option value="75">{t('匹配度 ≥ 75%', 'Score ≥ 75%')}</option>
                    </Select>
                  </div>
                  <Button
                    variant="primary"
                    size="xs"
                    loading={batchBusyAction === 'approve_threshold'}
                    disabled={
                      highScoreFilteredIds.length === 0 ||
                      (batchBusyAction !== null && batchBusyAction !== 'approve_threshold')
                    }
                    onClick={handleApproveByThreshold}
                    title={t(
                      `一键采纳当前列表中首选匹配度 ≥ ${minApprovePct}% 的全部条目并写入目标歌单`,
                      `Approve all items in the current list whose top candidate scores ≥ ${minApprovePct}% and add them to the target playlist`,
                    )}
                  >
                    {batchBusyAction !== 'approve_threshold' && <Check className="size-3.5" />}
                    {batchBusyAction === 'approve_threshold'
                      ? t('批量批准中...', 'Approving...')
                      : t(
                          `一键批准 ≥${minApprovePct}% (${highScoreFilteredIds.length})`,
                          `Approve ≥${minApprovePct}% (${highScoreFilteredIds.length})`,
                        )}
                  </Button>
                </div>
              )}
            </div>
          )}
        </Card>
      )}

      {reviews.length === 0 ? (
        <EmptyState
          icon={<CheckCircle2 className="size-5" />}
          title={t('审核队列已清空', 'Review queue is empty')}
          description={t(
            '所有同步曲目均已精确匹配或处理完毕，无需人工介入。',
            'All synced tracks have been matched or resolved. No manual review needed.',
          )}
        />
      ) : filteredReviews.length === 0 ? (
        <EmptyState
          compact
          icon={<Search className="size-5" />}
          title={t('当前筛选条件下暂无待审核曲目', 'No matching review items')}
          description={t(
            '尝试切换同步规则、待审原因或清空搜索关键词。',
            'Try changing the sync rule, review reason, or clearing the search query.',
          )}
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setRuleFilter('');
                setReasonFilter('');
                setSearchText('');
              }}
            >
              {t('重置筛选', 'Reset Filters')}
            </Button>
          }
        />
      ) : (
        <div className="space-y-4">
          {filteredReviews.map((item, itemIdx) => {
            const reasonCfg =
              item.reason in REASON_CONFIG ? REASON_CONFIG[item.reason as KnownReason] : undefined;
            const reasonMeta = reasonCfg
              ? { label: t(reasonCfg.zh, reasonCfg.en), tone: reasonCfg.tone }
              : {
                  label: item.reason,
                  tone: 'warning' as SemanticTone,
                };
            const rule = ruleMap.get(item.ruleId);
            const targetPlatform =
              item.direction === 'REVERSE' ? rule?.sourcePlatform : rule?.targetPlatform;
            const targetPlaylistName =
              item.direction === 'REVERSE' ? rule?.sourcePlaylistName : rule?.targetPlaylistName;
            const isSearchOpen = searchOpenFor === item.id;
            const isBusy = busyId === item.id || batchBusyAction !== null;
            const isSelected = selectedSet.has(item.id);

            return (
              <Card
                key={item.id}
                className={cn(
                  'transition-colors',
                  isSelected &&
                    'border-blue-400/80 dark:border-blue-500/70 ring-1 ring-blue-500/15',
                )}
              >
                {/* Item Header */}
                <div className="px-4 py-3 sm:px-5 border-b border-slate-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 flex-wrap min-w-0">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      disabled={batchBusyAction !== null}
                      onChange={() => {}}
                      onClick={(e) => toggleSelectItem(item.id, itemIdx, e.shiftKey)}
                      aria-label={t(`选择 ${item.sourceTrack.title}`, `Select ${item.sourceTrack.title}`)}
                      className="rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                    />
                    <span className="text-sm font-medium text-slate-900 dark:text-zinc-100 truncate">
                      {item.ruleName}
                    </span>
                    <PlatformBadge platform={item.sourceTrack.platform} />
                    {targetPlatform && (
                      <>
                        <ArrowRight className="size-3 text-slate-400 dark:text-zinc-500 shrink-0" />
                        <PlatformBadge platform={targetPlatform} />
                      </>
                    )}
                    {item.direction === 'REVERSE' && (
                      <Pill tone="info">{t('反向 B→A', 'Reverse B→A')}</Pill>
                    )}
                    <Pill tone={reasonMeta.tone}>{reasonMeta.label}</Pill>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        if (isSearchOpen) {
                          setSearchOpenFor(null);
                          setManualSearchedFor(null);
                          setManualError(null);
                        } else {
                          setSearchOpenFor(item.id);
                          setManualQuery(
                            `${item.sourceTrack.title} ${item.sourceTrack.artists[0] ?? ''}`,
                          );
                          setManualResults([]);
                          setManualSearchedFor(null);
                          setManualError(null);
                        }
                      }}
                    >
                      <Search className="size-3.5" />
                      {isSearchOpen
                        ? t('收起手动搜索', 'Hide Search')
                        : t('手动搜索目标库', 'Search Target')}
                    </Button>

                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={isBusy}
                      onClick={() => handleIgnore(item.id)}
                      className="text-slate-500 dark:text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                    >
                      <XCircle className="size-3.5" />
                      {t('忽略此曲', 'Ignore')}
                    </Button>
                  </div>
                </div>

                {/* Item Body */}
                <div className="p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
                  {/* Source Track Panel */}
                  <div className="lg:col-span-4 rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 p-4 flex flex-col justify-between gap-3">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-medium text-slate-500 dark:text-zinc-400">
                            {t('源曲目', 'Source Track')}
                          </span>
                          <PlatformBadge platform={item.sourceTrack.platform} />
                          <VersionBadge version={item.sourceTrack.versionType} />
                        </div>
                        <TrackOpenLinks track={item.sourceTrack} />
                      </div>

                      <div className="space-y-1">
                        <div className="text-sm font-medium text-slate-900 dark:text-zinc-100 break-words">
                          {item.sourceTrack.title}
                        </div>
                        {item.sourceTrack.subtitle && (
                          <div className="text-xs text-amber-600 dark:text-amber-400">
                            {item.sourceTrack.subtitle}
                          </div>
                        )}
                        <div className="text-[13px] text-slate-600 dark:text-zinc-300">
                          {item.sourceTrack.artists.join(' / ')}
                        </div>
                      </div>

                      <dl className="pt-2.5 border-t border-slate-200 dark:border-zinc-800 space-y-1.5 text-xs">
                        <div className="flex items-baseline justify-between gap-3">
                          <dt className="text-slate-400 dark:text-zinc-500 shrink-0">
                            {t('专辑', 'Album')}
                          </dt>
                          <dd className="text-slate-700 dark:text-zinc-300 text-right truncate">
                            {item.sourceTrack.album ?? t('未知', 'Unknown')}
                          </dd>
                        </div>
                        <div className="flex items-baseline justify-between gap-3">
                          <dt className="text-slate-400 dark:text-zinc-500 shrink-0">
                            {t('时长', 'Duration')}
                          </dt>
                          <dd className="font-mono text-slate-700 dark:text-zinc-300">
                            {formatDuration(item.sourceTrack.durationMs)}
                          </dd>
                        </div>
                        {item.sourceTrack.isrc && (
                          <div className="flex items-baseline justify-between gap-3">
                            <dt className="text-slate-400 dark:text-zinc-500 shrink-0">ISRC</dt>
                            <dd className="font-mono text-slate-700 dark:text-zinc-300">
                              {item.sourceTrack.isrc}
                            </dd>
                          </div>
                        )}
                      </dl>
                    </div>

                    {item.matchReason && (
                      <div className="pt-2.5 border-t border-slate-200 dark:border-zinc-800 text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
                        <span className="text-slate-400 dark:text-zinc-500">
                          {t('判定说明：', 'Match note: ')}
                        </span>
                        {localizeMatchReason(item.matchReason, isEn)}
                      </div>
                    )}
                  </div>

                  {/* Candidates & Manual Search */}
                  <div className="lg:col-span-8 min-w-0 space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 flex-wrap min-w-0">
                        <span className="text-xs font-medium text-slate-500 dark:text-zinc-400">
                          {t('目标平台', 'Target')}
                        </span>
                        {targetPlatform && <PlatformBadge platform={targetPlatform} />}
                        {targetPlaylistName && (
                          <span className="text-xs text-slate-400 dark:text-zinc-500 truncate">
                            {targetPlaylistName}
                          </span>
                        )}
                        <span className="text-xs font-medium text-slate-500 dark:text-zinc-400">
                          {t(
                            `· Top 候选（${item.candidates.length}）`,
                            `· Top Candidates (${item.candidates.length})`,
                          )}
                        </span>
                      </div>
                    </div>

                    {item.candidates.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950/60 px-4 py-6 text-center text-xs text-slate-500 dark:text-zinc-400">
                        {t(
                          '自动检索无候选，请点击右上角「手动搜索目标库」输入英文译名或原名检索。',
                          'No automatic candidates found. Click "Search Target" above to search by English title, original title, or artist.',
                        )}
                      </div>
                    ) : (
                      <div className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 divide-y divide-slate-200 dark:divide-zinc-800 overflow-hidden">
                        {item.candidates.map((cand, idx) => (
                          <div
                            key={`${cand.track.trackId}-${idx}`}
                            className="px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-zinc-800/50"
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[13px] font-medium text-slate-900 dark:text-zinc-100 break-words">
                                  {cand.track.title}
                                </span>
                                <VersionBadge version={cand.versionType} />
                                <Pill tone={getScoreTone(cand.score)} mono>
                                  {t(
                                    `匹配度 ${(cand.score * 100).toFixed(0)}%`,
                                    `Match ${(cand.score * 100).toFixed(0)}%`,
                                  )}
                                </Pill>
                                <span className="text-[11.5px] text-slate-400 dark:text-zinc-500 font-mono">
                                  {formatDuration(cand.track.durationMs)}
                                </span>
                              </div>
                              <div className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                                {cand.track.artists.join(' / ')}
                                {cand.track.album ? ` · ${cand.track.album}` : ''}
                              </div>
                              {cand.reason && (
                                <div className="text-[11.5px] text-slate-400 dark:text-zinc-500 leading-relaxed">
                                  {localizeMatchReason(cand.reason, isEn)}
                                </div>
                              )}
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <TrackOpenLinks track={cand.track} />
                              <Button
                                variant="secondary"
                                size="sm"
                                disabled={isBusy}
                                onClick={() => handleSelectCandidate(item.id, idx)}
                              >
                                <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                                {t('选定并写入', 'Select & Add')}
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Inline Manual Search Panel */}
                    {isSearchOpen && (
                      <div className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 p-3.5 space-y-3">
                        <div className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                          {t('手动搜索目标平台曲库', 'Search Target Platform Catalog')}
                        </div>
                        <div className="flex items-center gap-2">
                          <Input
                            size="sm"
                            value={manualQuery}
                            onChange={(e) => {
                              setManualQuery(e.target.value);
                              if (manualSearchedFor === item.id) setManualSearchedFor(null);
                              if (manualError) setManualError(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleManualSearch(item);
                              }
                            }}
                            placeholder={t(
                              '输入英文译名、拼音或原歌名搜索目标平台...',
                              'Search by English title, romanization, or original title...',
                            )}
                          />
                          <Button
                            variant="primary"
                            size="sm"
                            loading={searching}
                            onClick={() => handleManualSearch(item)}
                          >
                            {!searching && <Search className="size-3.5" />}
                            {searching ? t('搜索中...', 'Searching...') : t('搜索', 'Search')}
                          </Button>
                        </div>

                        {manualError && (
                          <div className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                            {t('搜索失败：', 'Search failed: ')}
                            {manualError}
                          </div>
                        )}

                        {!searching &&
                          !manualError &&
                          manualSearchedFor === item.id &&
                          manualResults.length === 0 && (
                            <div className="rounded-lg border border-dashed border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-3 text-center text-xs text-slate-500 dark:text-zinc-400">
                              {t(
                                '未在目标平台搜到相关曲目，可尝试精简关键词（例如只输入歌名，或切换繁/简体、中/英文歌手名）。',
                                'No matching tracks found on the target platform. Try shortening keywords (e.g., title only, or alternate artist name).',
                              )}
                            </div>
                          )}

                        {manualResults.length > 0 && (
                          <div className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 divide-y divide-slate-200 dark:divide-zinc-800 max-h-60 overflow-y-auto">
                            {manualResults.map((track) => (
                              <div
                                key={track.trackId}
                                className="px-3 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-zinc-800/50"
                              >
                                <div className="min-w-0 flex-1 space-y-0.5">
                                  <div className="text-[13px] font-medium text-slate-900 dark:text-zinc-100 truncate">
                                    {track.title}
                                  </div>
                                  <div className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                                    {track.artists.join(' / ')} ·{' '}
                                    {track.album ?? t('未知专辑', 'Unknown Album')} ·{' '}
                                    <span className="font-mono">
                                      {formatDuration(track.durationMs)}
                                    </span>
                                  </div>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <TrackOpenLinks track={track} />
                                  <Button
                                    variant="secondary"
                                    size="xs"
                                    disabled={isBusy}
                                    onClick={() => handleManualPick(item.id, track)}
                                  >
                                    <Check className="size-3 text-emerald-600 dark:text-emerald-400" />
                                    {t('写入', 'Add')}
                                  </Button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
