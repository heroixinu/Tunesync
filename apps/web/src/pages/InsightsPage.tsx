import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Clock,
  Disc3,
  Layers,
  Mic2,
  PieChart,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import type {
  InsightsOverviewDto,
  InsightsRange,
  TrackVersionType,
} from '@tunesync/shared';
import { api } from '../api';
import { useI18n, type TranslationKey } from '../lib/i18n';
import { getPlatformLabel, PlatformBadge } from '../components/Badges';
import { PlatformLogo } from '../components/PlatformLogos';
import {
  AlertBanner,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  PageHeader,
  Pill,
  SegmentedControl,
  StatCard,
  cn,
} from '../components/ui';

interface InsightsPageProps {
  onNotify: (msg: string, isError?: boolean) => void;
}

interface VersionVisualMeta {
  key: TranslationKey;
  shortKey: TranslationKey;
  stroke: string;
  dotClass: string;
  badgeClass: string;
}

const VERSION_VISUALS: Record<TrackVersionType, VersionVisualMeta> = {
  STUDIO: {
    key: 'insights.version.STUDIO',
    shortKey: 'badges.version.STUDIO',
    stroke: '#2563eb',
    dotClass: 'bg-blue-600 dark:bg-blue-500',
    badgeClass: 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300',
  },
  LIVE: {
    key: 'insights.version.LIVE',
    shortKey: 'badges.version.LIVE',
    stroke: '#f59e0b',
    dotClass: 'bg-amber-500',
    badgeClass: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300',
  },
  ACOUSTIC: {
    key: 'insights.version.ACOUSTIC',
    shortKey: 'badges.version.ACOUSTIC',
    stroke: '#14b8a6',
    dotClass: 'bg-teal-500',
    badgeClass: 'bg-teal-50 text-teal-700 dark:bg-teal-950/50 dark:text-teal-300',
  },
  REMIX: {
    key: 'insights.version.REMIX',
    shortKey: 'badges.version.REMIX',
    stroke: '#0ea5e9',
    dotClass: 'bg-sky-500',
    badgeClass: 'bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300',
  },
  INSTRUMENTAL: {
    key: 'insights.version.INSTRUMENTAL',
    shortKey: 'badges.version.INSTRUMENTAL',
    stroke: '#10b981',
    dotClass: 'bg-emerald-500',
    badgeClass: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  },
  UNKNOWN: {
    key: 'insights.version.UNKNOWN',
    shortKey: 'badges.version.UNKNOWN',
    stroke: '#94a3b8',
    dotClass: 'bg-slate-400 dark:bg-zinc-500',
    badgeClass: 'bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-300',
  },
};

function formatDurationHuman(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0s';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const totalSec = ms / 1000;
  if (totalSec < 60) {
    return `${totalSec >= 10 ? Math.round(totalSec) : totalSec.toFixed(1)}s`;
  }
  const mins = Math.floor(totalSec / 60);
  const secs = Math.round(totalSec % 60);
  if (mins < 60) {
    return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  }
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hours}h ${remMins}m` : `${hours}h`;
}

function formatShortDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length === 3) {
    return `${parts[1]}-${parts[2]}`;
  }
  return isoDate;
}

function InsightsSkeleton() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div
            key={idx}
            className="h-28 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-5 space-y-3"
          >
            <div className="h-3 w-24 rounded bg-slate-200 dark:bg-zinc-800" />
            <div className="h-7 w-28 rounded bg-slate-200 dark:bg-zinc-800" />
            <div className="h-3 w-40 rounded bg-slate-100 dark:bg-zinc-800/70" />
          </div>
        ))}
      </div>
      <div className="h-56 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800" />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="h-72 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800" />
        <div className="h-72 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800" />
      </div>
    </div>
  );
}

export function InsightsPage({ onNotify }: InsightsPageProps) {
  const { t, locale, isEn } = useI18n();
  const [range, setRange] = useState<InsightsRange>('30d');
  const [data, setData] = useState<InsightsOverviewDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hoveredVersion, setHoveredVersion] = useState<TrackVersionType | null>(null);
  const [hoveredTrendIdx, setHoveredTrendIdx] = useState<number | null>(null);

  const loadInsights = useCallback(
    async (targetRange: InsightsRange, isManualRefresh = false) => {
      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await api.getInsightsOverview(targetRange);
        setData(res);
        setHoveredTrendIdx(null);
        if (isManualRefresh) {
          onNotify(t('insights.libraryInsightsRefreshed'));
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setError(message);
        if (isManualRefresh) {
          onNotify(
            t('insights.failedToRefreshInsights', { message }),
            true,
          );
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [onNotify, t],
  );

  useEffect(() => {
    void loadInsights(range, false);
  }, [range, loadInsights]);

  const rangeOptions = useMemo<Array<{ value: InsightsRange; label: string }>>(
    () => [
      { value: '7d', label: t('insights.n7Days') },
      { value: '30d', label: t('insights.n30Days') },
      { value: 'all', label: t('insights.allTime') },
    ],
    [t],
  );

  const rangeSubtitle = useMemo(() => {
    if (range === '7d') return t('insights.last7Days');
    if (range === '30d') return t('insights.last30Days');
    return t('insights.allTime2');
  }, [range, t]);

  const isEmptyLibrary = Boolean(
    data &&
      data.summary.totalCachedTracks === 0 &&
      data.summary.totalMappings === 0 &&
      data.summary.totalRunsInRange === 0 &&
      data.platformCoverage.length === 0,
  );

  const maxArtistTracks = useMemo(() => {
    if (!data || data.topArtists.length === 0) return 1;
    return Math.max(1, ...data.topArtists.map((a) => a.trackCount));
  }, [data]);

  const maxTotalGap = useMemo(() => {
    if (!data || data.copyrightGaps.length === 0) return 1;
    return Math.max(1, ...data.copyrightGaps.map((g) => g.totalGap));
  }, [data]);

  // Donut geometry for Version Distribution
  const donutGeometry = useMemo(() => {
    const radius = 64;
    const circumference = 2 * Math.PI * radius;
    const items = data?.versionDistribution ?? [];
    const total = items.reduce((acc, item) => acc + item.count, 0);
    let offset = 0;

    const segments = items
      .filter((item) => item.count > 0)
      .map((item) => {
        const fraction = total > 0 ? item.count / total : 0;
        const dashLength = fraction * circumference;
        const segment = {
          ...item,
          dashLength,
          dashOffset: -offset,
          visual: VERSION_VISUALS[item.versionType],
        };
        offset += dashLength;
        return segment;
      });

    return { radius, circumference, total, segments };
  }, [data]);

  const activeDonutItem = useMemo(() => {
    if (!hoveredVersion || !data) return null;
    return data.versionDistribution.find((item) => item.versionType === hoveredVersion) ?? null;
  }, [hoveredVersion, data]);

  // Activity Trend SVG chart metrics
  const trendChart = useMemo(() => {
    const points = data?.activityTrend ?? [];
    const width = 560;
    const height = 216;
    const padLeft = 38;
    const padRight = 16;
    const padTop = 18;
    const padBottom = 30;
    const plotWidth = width - padLeft - padRight;
    const plotHeight = height - padTop - padBottom;

    const maxAdded = Math.max(1, ...points.map((p) => p.addedTracks));
    const maxRuns = Math.max(1, ...points.map((p) => p.runs));
    const totalRuns = points.reduce((sum, p) => sum + p.runs, 0);
    const totalSuccess = points.reduce((sum, p) => sum + p.successRuns, 0);
    const totalFailed = points.reduce((sum, p) => sum + p.failedRuns, 0);

    let peakPoint = points[0] ?? null;
    for (const pt of points) {
      if (peakPoint && pt.addedTracks > peakPoint.addedTracks) {
        peakPoint = pt;
      }
    }

    const slotWidth = points.length > 0 ? plotWidth / points.length : plotWidth;
    const barWidth = Math.max(4, Math.min(26, slotWidth * 0.56));

    const plotted = points.map((pt, idx) => {
      const centerX = padLeft + slotWidth * idx + slotWidth / 2;
      const addedHeight = pt.addedTracks > 0 ? Math.max(3, (pt.addedTracks / maxAdded) * plotHeight) : 0;
      const barY = padTop + plotHeight - addedHeight;
      const runsY = padTop + plotHeight - (pt.runs / maxRuns) * plotHeight;
      return {
        ...pt,
        idx,
        centerX,
        barX: centerX - barWidth / 2,
        barY,
        barHeight: addedHeight,
        runsY,
      };
    });

    const linePath =
      plotted.length > 1
        ? plotted
            .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.centerX.toFixed(1)} ${pt.runsY.toFixed(1)}`)
            .join(' ')
        : '';

    const firstPlotted = plotted[0];
    const lastPlotted = plotted[plotted.length - 1];
    const areaPath =
      plotted.length > 1 && firstPlotted && lastPlotted
        ? `${linePath} L ${lastPlotted.centerX.toFixed(1)} ${(padTop + plotHeight).toFixed(1)} L ${firstPlotted.centerX.toFixed(1)} ${(padTop + plotHeight).toFixed(1)} Z`
        : '';

    const tickStep = points.length <= 7 ? 1 : points.length <= 14 ? 2 : 5;
    const labelIndices = new Set<number>();
    if (points.length > 0) {
      labelIndices.add(0);
      labelIndices.add(points.length - 1);
      for (let i = 0; i < points.length; i += tickStep) {
        if (points.length - 1 - i >= Math.max(1, Math.floor(tickStep / 2))) {
          labelIndices.add(i);
        }
      }
    }

    return {
      width,
      height,
      padLeft,
      padRight,
      padTop,
      padBottom,
      plotWidth,
      plotHeight,
      maxAdded,
      maxRuns,
      totalRuns,
      totalSuccess,
      totalFailed,
      peakPoint,
      slotWidth,
      barWidth,
      plotted,
      linePath,
      areaPath,
      labelIndices,
    };
  }, [data]);

  const activeTrendPoint =
    hoveredTrendIdx !== null && trendChart.plotted[hoveredTrendIdx]
      ? trendChart.plotted[hoveredTrendIdx]
      : null;

  const matchRateColorClass = useMemo(() => {
    if (!data || data.summary.totalMappings === 0) {
      return 'text-slate-900 dark:text-zinc-100';
    }
    if (data.summary.overallMatchRate >= 85) {
      return 'text-emerald-600 dark:text-emerald-400';
    }
    if (data.summary.overallMatchRate >= 65) {
      return 'text-blue-600 dark:text-blue-400';
    }
    return 'text-amber-600 dark:text-amber-400';
  }, [data]);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('insights.libraryInsights')}
        description={t('insights.crossPlatformCatalogCoverage')}
        actions={
          <>
            <SegmentedControl options={rangeOptions} value={range} onChange={setRange} />
            <Button
              variant="secondary"
              size="sm"
              loading={refreshing}
              onClick={() => void loadInsights(range, true)}
            >
              {!refreshing && <RefreshCw className="size-3.5" aria-hidden="true" />}
              {t('insights.refresh')}
            </Button>
          </>
        }
      />

      {error && (
        <AlertBanner
          tone="error"
          title={t('insights.failedToLoadLibrary')}
          description={error}
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void loadInsights(range, true)}
            >
              {t('common.retry')}
            </Button>
          }
        />
      )}

      {loading && !data ? (
        <InsightsSkeleton />
      ) : isEmptyLibrary ? (
        <EmptyState
          icon={<BarChart3 className="size-5" />}
          title={t('insights.noLibraryAnalyticsAvailable')}
          description={t('insights.connectYourMusicAccounts')}
          action={
            <Button
              variant="secondary"
              size="sm"
              loading={refreshing}
              onClick={() => void loadInsights(range, true)}
            >
              {!refreshing && <RefreshCw className="size-3.5" aria-hidden="true" />}
              {t('insights.refresh')}
            </Button>
          }
        />
      ) : data ? (
        <>
          {/* Top 4 KPI Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <StatCard
              label={t('insights.cachedLibraryTracks')}
              value={data.summary.totalCachedTracks.toLocaleString()}
              meta={t('insights.activeAccountsRules', { summaryActiveAccounts: data.summary.activeAccounts, summaryTotalAccounts: data.summary.totalAccounts, summaryEnabledRules: data.summary.enabledRules, summaryTotalRules: data.summary.totalRules })}
              icon={<Disc3 className="size-4 text-blue-600 dark:text-blue-400" />}
            />

            <StatCard
              label={t('insights.overallMatchRate')}
              value={
                <span className={matchRateColorClass}>
                  {data.summary.overallMatchRate.toFixed(1)}%
                </span>
              }
              meta={t('insights.exactDegradedReview', { summarySyncedMappings: data.summary.syncedMappings, summaryDegradedMappings: data.summary.degradedMappings, summaryReviewMappings: data.summary.reviewMappings })}
              icon={<CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />}
            />

            <StatCard
              label={t('insights.tracksAddedInRange')}
              value={`+${data.summary.totalAddedInRange.toLocaleString()}`}
              meta={t('insights.runsIn', { summaryTotalRunsInRange: data.summary.totalRunsInRange, rangeSubtitle })}
              icon={<TrendingUp className="size-4 text-sky-600 dark:text-sky-400" />}
            />

            <StatCard
              label={t('insights.avgSyncDuration')}
              value={formatDurationHuman(data.summary.avgRunDurationMs)}
              meta={
                <span
                  className={cn(
                    data.summary.openDeadTracks > 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-emerald-600 dark:text-emerald-400',
                  )}
                >
                  {t('insights.openDeadTracks', { summaryOpenDeadTracks: data.summary.openDeadTracks })}
                </span>
              }
              icon={<Clock className="size-4 text-amber-600 dark:text-amber-400" />}
            />
          </div>

          {/* Full-width Card: Cross-Platform Sync Coverage */}
          <Card className="overflow-hidden">
            <CardHeader
              icon={<Layers className="size-4" />}
              title={t('insights.crossPlatformSyncCoverage')}
              description={t('insights.cachedCatalogSizeAnd')}
              action={
                <div className="hidden md:flex items-center gap-3 text-[11.5px] text-slate-500 dark:text-zinc-400">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-emerald-500" />
                    {t('common.synced')}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-amber-500" />
                    {t('common.degraded2')}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-sky-500" />
                    {t('insights.review')}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-rose-500" />
                    {t('common.notFound')}
                  </span>
                </div>
              }
            />

            <CardBody className="space-y-4">
              {data.platformCoverage.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-zinc-400 text-center py-6">
                  {t('insights.noPlatformCoverageData')}
                </p>
              ) : (
                <div className="space-y-4">
                  {data.platformCoverage.map((row) => {
                    const effective =
                      row.synced + row.degraded + row.needsReview + row.notFound;
                    const syncedPct = effective > 0 ? (row.synced / effective) * 100 : 0;
                    const degradedPct = effective > 0 ? (row.degraded / effective) * 100 : 0;
                    const reviewPct = effective > 0 ? (row.needsReview / effective) * 100 : 0;
                    const notFoundPct = effective > 0 ? (row.notFound / effective) * 100 : 0;

                    return (
                      <div
                        key={row.platform}
                        className="rounded-xl border border-slate-200/80 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-950/40 p-3.5 sm:p-4 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 flex-wrap">
                            <span className="inline-flex items-center gap-2">
                              <PlatformLogo platform={row.platform} className="size-5" />
                              <span className="text-[13.5px] font-semibold text-slate-900 dark:text-zinc-100">
                                {getPlatformLabel(row.platform, isEn)}
                              </span>
                            </span>
                            <Pill tone="neutral" mono>
                              {t('insights.cached', { cachedTracksToLocaleString: row.cachedTracks.toLocaleString() })}
                            </Pill>
                            {row.openDeadTracks > 0 && (
                              <Pill tone="error" mono>
                                {t('insights.dead', { rowOpenDeadTracks: row.openDeadTracks })}
                              </Pill>
                            )}
                          </div>

                          <div className="flex items-baseline gap-2.5">
                            <span className="text-xs text-slate-500 dark:text-zinc-400 font-mono">
                              {t('insights.mapped', { rowTotalMappings: row.totalMappings })}
                            </span>
                            <span
                              className={cn(
                                'text-base font-semibold font-mono tabular-nums',
                                effective === 0
                                  ? 'text-slate-400 dark:text-zinc-500'
                                  : row.matchRate >= 85
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : row.matchRate >= 65
                                      ? 'text-blue-600 dark:text-blue-400'
                                      : 'text-amber-600 dark:text-amber-400',
                              )}
                            >
                              {effective > 0 ? `${row.matchRate.toFixed(1)}%` : '--'}
                            </span>
                          </div>
                        </div>

                        {/* Stacked Horizontal Progress Bar */}
                        {effective > 0 ? (
                          <div
                            className="h-2.5 w-full rounded-full bg-slate-200/80 dark:bg-zinc-800 overflow-hidden flex"
                            role="img"
                            aria-label={`${getPlatformLabel(row.platform, isEn)} ${row.matchRate.toFixed(1)}%`}
                          >
                            {syncedPct > 0 && (
                              <div
                                className="h-full bg-emerald-500 transition-all duration-500"
                                style={{ width: `${syncedPct}%` }}
                                title={`${t('common.synced')}: ${row.synced} (${syncedPct.toFixed(1)}%)`}
                              />
                            )}
                            {degradedPct > 0 && (
                              <div
                                className="h-full bg-amber-500 transition-all duration-500"
                                style={{ width: `${degradedPct}%` }}
                                title={`${t('common.degraded2')}: ${row.degraded} (${degradedPct.toFixed(1)}%)`}
                              />
                            )}
                            {reviewPct > 0 && (
                              <div
                                className="h-full bg-sky-500 transition-all duration-500"
                                style={{ width: `${reviewPct}%` }}
                                title={`${t('insights.needsReview')}: ${row.needsReview} (${reviewPct.toFixed(1)}%)`}
                              />
                            )}
                            {notFoundPct > 0 && (
                              <div
                                className="h-full bg-rose-500 transition-all duration-500"
                                style={{ width: `${notFoundPct}%` }}
                                title={`${t('common.notFound')}: ${row.notFound} (${notFoundPct.toFixed(1)}%)`}
                              />
                            )}
                          </div>
                        ) : (
                          <div className="h-2.5 w-full rounded-full bg-slate-200/60 dark:bg-zinc-800/80" />
                        )}

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] font-mono text-slate-600 dark:text-zinc-400">
                          {effective > 0 ? (
                            <>
                              <span className="inline-flex items-center gap-1.5">
                                <span className="size-2 rounded-full bg-emerald-500" />
                                {t('insights.synced')} {row.synced}
                              </span>
                              <span className="inline-flex items-center gap-1.5">
                                <span className="size-2 rounded-full bg-amber-500" />
                                {t('common.degraded')} {row.degraded}
                              </span>
                              <span className="inline-flex items-center gap-1.5">
                                <span className="size-2 rounded-full bg-sky-500" />
                                {t('common.review')} {row.needsReview}
                              </span>
                              <span className="inline-flex items-center gap-1.5">
                                <span className="size-2 rounded-full bg-rose-500" />
                                {t('common.notFound')} {row.notFound}
                              </span>
                            </>
                          ) : (
                            <span className="font-sans text-slate-400 dark:text-zinc-500">
                              {t('insights.currentlyUsedAsA')}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardBody>
          </Card>

          {/* Middle Two-Column Grid: Top 10 Artists & Version Distribution */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
            {/* Top 10 Artists */}
            <Card className="flex flex-col overflow-hidden">
              <CardHeader
                icon={<Mic2 className="size-4" />}
                title={t('insights.top10Artists')}
                description={t('insights.rankedByDeduplicatedCached')}
              />
              <CardBody className="flex-1 flex flex-col justify-center">
                {data.topArtists.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-zinc-400 text-center py-10">
                    {t('insights.noArtistDataCached')}
                  </p>
                ) : (
                  <div className="space-y-3">
                    {data.topArtists.map((artist, idx) => {
                      const pct = Math.max(5, (artist.trackCount / maxArtistTracks) * 100);
                      const rankClass =
                        idx === 0
                          ? 'bg-blue-600 text-white dark:bg-blue-500'
                          : idx === 1
                            ? 'bg-blue-500/85 text-white dark:bg-blue-500/80'
                            : idx === 2
                              ? 'bg-sky-500 text-white'
                              : 'bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-300';

                      return (
                        <div key={`${artist.artist}-${idx}`} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={cn(
                                  'size-5 rounded-md text-[11px] font-semibold font-mono grid place-items-center shrink-0',
                                  rankClass,
                                )}
                              >
                                {idx + 1}
                              </span>
                              <span
                                className="text-[13px] font-medium text-slate-900 dark:text-zinc-100 truncate"
                                title={artist.artist}
                              >
                                {artist.artist}
                              </span>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <div className="flex items-center gap-1">
                                {artist.platforms.slice(0, 4).map((platform) => (
                                  <span
                                    key={platform}
                                    title={getPlatformLabel(platform, isEn)}
                                    className="inline-flex items-center justify-center size-5 rounded-full bg-slate-100 dark:bg-zinc-800 p-0.5"
                                  >
                                    <PlatformLogo platform={platform} className="size-3.5" />
                                  </span>
                                ))}
                                {artist.platforms.length > 4 && (
                                  <span className="text-[10.5px] font-mono text-slate-500 dark:text-zinc-400">
                                    +{artist.platforms.length - 4}
                                  </span>
                                )}
                              </div>
                              <span className="text-xs font-mono font-medium text-slate-700 dark:text-zinc-200 min-w-[3.2rem] text-right tabular-nums">
                                {t('insights.trk', { artistTrackCount: artist.trackCount })}
                              </span>
                            </div>
                          </div>

                          <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-blue-600 to-sky-400 dark:from-blue-500 dark:to-sky-400 transition-all duration-500"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardBody>
            </Card>

            {/* Version Distribution (Studio vs Live) Donut Chart */}
            <Card className="flex flex-col overflow-hidden">
              <CardHeader
                icon={<PieChart className="size-4" />}
                title={t('insights.versionDistributionStudioVs')}
                description={t('insights.shareOfStudioLive')}
              />
              <CardBody className="flex-1 flex flex-col justify-center">
                {donutGeometry.total === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-zinc-400 text-center py-10">
                    {t('insights.noVersionClassificationData')}
                  </p>
                ) : (
                  <div className="flex flex-col sm:flex-row items-center gap-6">
                    {/* Crisp SVG Donut */}
                    <div className="relative size-44 shrink-0">
                      <svg
                        viewBox="0 0 180 180"
                        className="size-full -rotate-90"
                        role="img"
                        aria-label={t('insights.trackVersionDistributionDonut')}
                      >
                        <circle
                          cx="90"
                          cy="90"
                          r={donutGeometry.radius}
                          fill="none"
                          strokeWidth="20"
                          className="stroke-slate-100 dark:stroke-zinc-800"
                        />
                        {donutGeometry.segments.map((seg) => {
                          const isHovered = hoveredVersion === seg.versionType;
                          const isDimmed = hoveredVersion !== null && !isHovered;
                          return (
                            <circle
                              key={seg.versionType}
                              cx="90"
                              cy="90"
                              r={donutGeometry.radius}
                              fill="none"
                              stroke={seg.visual.stroke}
                              strokeWidth={isHovered ? 24 : 20}
                              strokeDasharray={`${seg.dashLength} ${donutGeometry.circumference}`}
                              strokeDashoffset={seg.dashOffset}
                              strokeLinecap="butt"
                              className="transition-all duration-200 cursor-pointer"
                              style={{ opacity: isDimmed ? 0.35 : 1 }}
                              onMouseEnter={() => setHoveredVersion(seg.versionType)}
                              onMouseLeave={() => setHoveredVersion(null)}
                            />
                          );
                        })}
                      </svg>

                      {/* Donut Center Readout */}
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-4">
                        {activeDonutItem ? (
                          <>
                            <span className="text-lg font-semibold font-mono text-slate-900 dark:text-zinc-100 tabular-nums">
                              {activeDonutItem.percentage.toFixed(1)}%
                            </span>
                            <span className="text-[11px] font-medium text-slate-600 dark:text-zinc-300 truncate max-w-full">
                              {t(VERSION_VISUALS[activeDonutItem.versionType].shortKey)}
                            </span>
                            <span className="text-[11px] font-mono text-slate-400 dark:text-zinc-500">
                              {activeDonutItem.count.toLocaleString()}
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="text-2xl font-semibold font-mono text-slate-900 dark:text-zinc-100 tabular-nums">
                              {donutGeometry.total.toLocaleString()}
                            </span>
                            <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                              {t('insights.totalTracks')}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Interactive Legend */}
                    <div className="flex-1 w-full space-y-2">
                      {data.versionDistribution.map((item) => {
                        const visual = VERSION_VISUALS[item.versionType];
                        const isHovered = hoveredVersion === item.versionType;
                        return (
                          <button
                            key={item.versionType}
                            type="button"
                            onMouseEnter={() => setHoveredVersion(item.versionType)}
                            onMouseLeave={() => setHoveredVersion(null)}
                            onFocus={() => setHoveredVersion(item.versionType)}
                            onBlur={() => setHoveredVersion(null)}
                            className={cn(
                              'w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left transition-colors',
                              isHovered
                                ? 'bg-slate-100 dark:bg-zinc-800/90'
                                : 'hover:bg-slate-50 dark:hover:bg-zinc-800/50',
                            )}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className={cn('size-2.5 rounded-full shrink-0', visual.dotClass)} />
                              <span className="text-xs font-medium text-slate-700 dark:text-zinc-200 truncate">
                                {t(visual.key)}
                              </span>
                            </div>
                            <div className="flex items-center gap-2.5 shrink-0 font-mono text-xs tabular-nums">
                              <span className="text-slate-900 dark:text-zinc-100 font-medium">
                                {item.count.toLocaleString()}
                              </span>
                              <span className="text-slate-500 dark:text-zinc-400 w-12 text-right">
                                {item.percentage.toFixed(1)}%
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </CardBody>
            </Card>
          </div>

          {/* Bottom Two-Column Grid: Sync Activity Trend & Copyright Gaps */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
            {/* Sync Activity & Duration Trend */}
            <Card className="flex flex-col overflow-hidden">
              <CardHeader
                icon={<Activity className="size-4" />}
                title={t('insights.syncActivityDurationTrend')}
                description={t('insights.barsRepresentDailyAdded')}
                action={
                  <Pill tone="info" mono>
                    {t('insights.avg')} {formatDurationHuman(data.summary.avgRunDurationMs)}
                  </Pill>
                }
              />

              <CardBody className="flex-1 flex flex-col justify-between gap-4">
                {trendChart.plotted.length === 0 ? (
                  <div className="flex-1 grid place-items-center py-10 text-xs text-slate-500 dark:text-zinc-400">
                    {t('insights.noSyncRunsRecorded')}
                  </div>
                ) : (
                  <>
                    {/* Dynamic Hover / Summary Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-zinc-950/60 border border-slate-200/70 dark:border-zinc-800 text-xs">
                      {activeTrendPoint ? (
                        <>
                          <div className="flex items-center gap-2 font-mono text-slate-900 dark:text-zinc-100 font-medium">
                            <span>{activeTrendPoint.date}</span>
                            <Pill tone="info" mono>
                              +{activeTrendPoint.addedTracks} {t('insights.added')}
                            </Pill>
                          </div>
                          <div className="flex items-center gap-3 font-mono text-slate-600 dark:text-zinc-400">
                            <span>
                              {t('insights.runs')} {activeTrendPoint.runs}
                              {activeTrendPoint.failedRuns > 0 && (
                                <span className="text-rose-600 dark:text-rose-400 ml-1">
                                  ({t('insights.fail')} {activeTrendPoint.failedRuns})
                                </span>
                              )}
                            </span>
                            <span>
                              {t('insights.avg2')} {formatDurationHuman(activeTrendPoint.avgDurationMs)}
                            </span>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="flex items-center gap-3 text-[11.5px] text-slate-600 dark:text-zinc-400">
                            <span className="inline-flex items-center gap-1.5">
                              <span className="size-2.5 rounded-xs bg-blue-500" />
                              {t('insights.addedTracks')}
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <span className="size-2.5 rounded-full bg-teal-500" />
                              {t('insights.syncRuns')}
                            </span>
                          </div>
                          <span className="text-[11.5px] text-slate-400 dark:text-zinc-500">
                            {t('insights.hoverChartForDaily')}
                          </span>
                        </>
                      )}
                    </div>

                    {/* Responsive SVG Bar + Area/Line Chart */}
                    <div className="w-full overflow-x-auto">
                      <svg
                        viewBox={`0 0 ${trendChart.width} ${trendChart.height}`}
                        className="w-full h-52 min-w-[320px] select-none"
                        role="img"
                        aria-label={t('insights.syncActivityTrendChart')}
                        onMouseLeave={() => setHoveredTrendIdx(null)}
                      >
                        <defs>
                          <linearGradient id="insightsRunsAreaGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#14b8a6" stopOpacity="0.22" />
                            <stop offset="100%" stopColor="#14b8a6" stopOpacity="0.01" />
                          </linearGradient>
                        </defs>

                        {/* Horizontal Gridlines & Y-Axis Ticks */}
                        {[0, 0.5, 1].map((ratio) => {
                          const y =
                            trendChart.padTop + trendChart.plotHeight * (1 - ratio);
                          const tickValue = Math.round(trendChart.maxAdded * ratio);
                          return (
                            <g key={ratio}>
                              <line
                                x1={trendChart.padLeft}
                                x2={trendChart.width - trendChart.padRight}
                                y1={y}
                                y2={y}
                                strokeDasharray={ratio === 0 ? undefined : '3 3'}
                                className="stroke-slate-200 dark:stroke-zinc-800"
                                strokeWidth="1"
                              />
                              <text
                                x={trendChart.padLeft - 6}
                                y={y + 3.5}
                                textAnchor="end"
                                className="fill-slate-400 dark:fill-zinc-500 text-[10px] font-mono"
                              >
                                {tickValue}
                              </text>
                            </g>
                          );
                        })}

                        {/* Subtle Area under Runs Curve */}
                        {trendChart.areaPath && (
                          <path d={trendChart.areaPath} fill="url(#insightsRunsAreaGrad)" />
                        )}

                        {/* Daily Bars for Added Tracks */}
                        {trendChart.plotted.map((pt) => {
                          const isHovered = hoveredTrendIdx === pt.idx;
                          return (
                            <g key={pt.date}>
                              {isHovered && (
                                <rect
                                  x={pt.centerX - trendChart.slotWidth / 2}
                                  y={trendChart.padTop}
                                  width={trendChart.slotWidth}
                                  height={trendChart.plotHeight}
                                  rx="4"
                                  className="fill-slate-200/50 dark:fill-zinc-800/60"
                                />
                              )}
                              {pt.barHeight > 0 && (
                                <rect
                                  x={pt.barX}
                                  y={pt.barY}
                                  width={trendChart.barWidth}
                                  height={pt.barHeight}
                                  rx="3"
                                  className={cn(
                                    'transition-colors duration-150',
                                    isHovered
                                      ? 'fill-blue-600 dark:fill-blue-400'
                                      : 'fill-blue-500/80 dark:fill-blue-500/75',
                                  )}
                                />
                              )}
                            </g>
                          );
                        })}

                        {/* Runs Line Overlay */}
                        {trendChart.linePath && (
                          <path
                            d={trendChart.linePath}
                            fill="none"
                            stroke="#14b8a6"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        )}

                        {/* Runs Dots + Interactive Hit Targets */}
                        {trendChart.plotted.map((pt) => {
                          const isHovered = hoveredTrendIdx === pt.idx;
                          return (
                            <g key={`hit-${pt.date}`}>
                              {(pt.runs > 0 || isHovered) && (
                                <circle
                                  cx={pt.centerX}
                                  cy={pt.runsY}
                                  r={isHovered ? 4.2 : 2.6}
                                  fill={pt.failedRuns > 0 ? '#f43f5e' : '#14b8a6'}
                                  className="stroke-white dark:stroke-zinc-900"
                                  strokeWidth="1.5"
                                />
                              )}
                              {trendChart.labelIndices.has(pt.idx) && (
                                <text
                                  x={pt.centerX}
                                  y={trendChart.height - 9}
                                  textAnchor="middle"
                                  className={cn(
                                    'text-[10px] font-mono',
                                    isHovered
                                      ? 'fill-slate-900 dark:fill-zinc-100 font-semibold'
                                      : 'fill-slate-400 dark:fill-zinc-500',
                                  )}
                                >
                                  {formatShortDate(pt.date)}
                                </text>
                              )}
                              <rect
                                x={pt.centerX - trendChart.slotWidth / 2}
                                y={trendChart.padTop}
                                width={trendChart.slotWidth}
                                height={trendChart.plotHeight + trendChart.padBottom}
                                fill="transparent"
                                className="cursor-pointer"
                                onMouseEnter={() => setHoveredTrendIdx(pt.idx)}
                              />
                            </g>
                          );
                        })}
                      </svg>
                    </div>

                    {/* Footer Summary Strip */}
                    <div className="pt-2 border-t border-slate-100 dark:border-zinc-800/80 flex flex-wrap items-center justify-between gap-2 text-[11.5px] font-mono text-slate-500 dark:text-zinc-400">
                      <span>
                        {t('common.success')} {trendChart.totalSuccess} / {t('common.failed')}{' '}
                        <span
                          className={
                            trendChart.totalFailed > 0
                              ? 'text-rose-600 dark:text-rose-400 font-medium'
                              : undefined
                          }
                        >
                          {trendChart.totalFailed}
                        </span>
                      </span>
                      {trendChart.peakPoint && trendChart.peakPoint.addedTracks > 0 && (
                        <span>
                          {t('insights.peak')}: {formatShortDate(trendChart.peakPoint.date)} (+
                          {trendChart.peakPoint.addedTracks})
                        </span>
                      )}
                    </div>
                  </>
                )}
              </CardBody>
            </Card>

            {/* Copyright Gaps & Dead Tracks */}
            <Card className="flex flex-col overflow-hidden">
              <CardHeader
                icon={<ShieldAlert className="size-4" />}
                title={t('insights.copyrightGapsDeadTracks')}
                description={t('insights.combinedBreakdownOfNot')}
              />

              <CardBody className="flex-1 flex flex-col justify-between gap-4">
                {data.copyrightGaps.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-center py-8 gap-2.5">
                    <div className="size-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 grid place-items-center">
                      <CheckCircle2 className="size-5" />
                    </div>
                    <p className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                      {t('insights.allPlatformsHealthyZero')}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-zinc-400 max-w-xs leading-relaxed">
                      {t('insights.noMissingGrayedOut')}
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Legend */}
                    <div className="flex flex-wrap items-center gap-3 text-[11.5px] text-slate-500 dark:text-zinc-400">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="size-2 rounded-full bg-rose-500" />
                        {t('insights.notFound')}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="size-2 rounded-full bg-amber-500" />
                        {t('insights.deadTracks')}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="size-2 rounded-full bg-sky-500" />
                        {t('insights.degraded')}
                      </span>
                    </div>

                    <div className="space-y-3.5">
                      {data.copyrightGaps.map((gap) => {
                        const rowWidthPct = Math.max(8, (gap.totalGap / maxTotalGap) * 100);
                        const notFoundShare =
                          gap.totalGap > 0 ? (gap.notFoundCount / gap.totalGap) * 100 : 0;
                        const deadShare =
                          gap.totalGap > 0 ? (gap.openDeadCount / gap.totalGap) * 100 : 0;
                        const degradedShare =
                          gap.totalGap > 0 ? (gap.degradedCount / gap.totalGap) * 100 : 0;

                        return (
                          <div
                            key={gap.platform}
                            className="rounded-xl border border-slate-200/80 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-950/40 p-3.5 space-y-2.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <PlatformBadge platform={gap.platform} />
                              <Pill
                                tone={
                                  gap.notFoundCount + gap.openDeadCount > 0 ? 'error' : 'warning'
                                }
                                mono
                              >
                                {t('insights.total', { gapTotalGap: gap.totalGap })}
                              </Pill>
                            </div>

                            {/* Severity Stacked Bar scaled relative to maxTotalGap */}
                            <div className="h-2.5 w-full rounded-full bg-slate-200/70 dark:bg-zinc-800 overflow-hidden">
                              <div
                                className="h-full flex rounded-full overflow-hidden transition-all duration-500"
                                style={{ width: `${rowWidthPct}%` }}
                              >
                                {notFoundShare > 0 && (
                                  <div
                                    className="h-full bg-rose-500"
                                    style={{ width: `${notFoundShare}%` }}
                                    title={`${t('common.notFound')}: ${gap.notFoundCount}`}
                                  />
                                )}
                                {deadShare > 0 && (
                                  <div
                                    className="h-full bg-amber-500"
                                    style={{ width: `${deadShare}%` }}
                                    title={`${t('insights.deadTracks2')}: ${gap.openDeadCount}`}
                                  />
                                )}
                                {degradedShare > 0 && (
                                  <div
                                    className="h-full bg-sky-500"
                                    style={{ width: `${degradedShare}%` }}
                                    title={`${t('insights.degraded2')}: ${gap.degradedCount}`}
                                  />
                                )}
                              </div>
                            </div>

                            <div className="grid grid-cols-3 gap-2 text-[11.5px] font-mono">
                              <div className="rounded-lg bg-white dark:bg-zinc-900 border border-slate-200/70 dark:border-zinc-800 px-2.5 py-1.5 flex items-center justify-between">
                                <span className="text-slate-500 dark:text-zinc-400 font-sans">
                                  {t('common.notFound')}
                                </span>
                                <span
                                  className={cn(
                                    'font-semibold tabular-nums',
                                    gap.notFoundCount > 0
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : 'text-slate-400 dark:text-zinc-500',
                                  )}
                                >
                                  {gap.notFoundCount}
                                </span>
                              </div>
                              <div className="rounded-lg bg-white dark:bg-zinc-900 border border-slate-200/70 dark:border-zinc-800 px-2.5 py-1.5 flex items-center justify-between">
                                <span className="text-slate-500 dark:text-zinc-400 font-sans">
                                  {t('insights.dead2')}
                                </span>
                                <span
                                  className={cn(
                                    'font-semibold tabular-nums',
                                    gap.openDeadCount > 0
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : 'text-slate-400 dark:text-zinc-500',
                                  )}
                                >
                                  {gap.openDeadCount}
                                </span>
                              </div>
                              <div className="rounded-lg bg-white dark:bg-zinc-900 border border-slate-200/70 dark:border-zinc-800 px-2.5 py-1.5 flex items-center justify-between">
                                <span className="text-slate-500 dark:text-zinc-400 font-sans">
                                  {t('common.degraded')}
                                </span>
                                <span
                                  className={cn(
                                    'font-semibold tabular-nums',
                                    gap.degradedCount > 0
                                      ? 'text-sky-600 dark:text-sky-400'
                                      : 'text-slate-400 dark:text-zinc-500',
                                  )}
                                >
                                  {gap.degradedCount}
                                </span>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </CardBody>
            </Card>
          </div>

          {/* Generated Timestamp Footer */}
          <div className="text-right text-[11.5px] font-mono text-slate-400 dark:text-zinc-500">
            {t('insights.generatedAt')}:{' '}
            {new Date(data.generatedAt).toLocaleString(locale === 'en-US' ? 'en-US' : 'zh-CN')}
          </div>
        </>
      ) : null}
    </div>
  );
}
