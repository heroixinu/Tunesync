import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  BarChart3,
  CheckCircle2,
  CheckSquare,
  ChevronRight,
  Disc3,
  History,
  Languages,
  LayoutDashboard,
  ListMusic,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Settings,
  ShieldAlert,
  Sun,
  Users,
  X,
} from 'lucide-react';
import type {
  AiSettings,
  AuthStatusDto,
  DeadTrackMonitorStatusDto,
  NotificationSettings,
  Platform,
  PlatformAccountDto,
  ReviewItemDto,
  SyncProgressEvent,
  SyncRuleDto,
  SyncRunDto,
} from '@tunesync/shared';
import { api } from './api';
import { useTheme } from './lib/theme';
import { useI18n } from './lib/i18n';
import { Button, StatusDot, cn } from './components/ui';
import { PlatformLogo } from './components/PlatformLogos';
import { getPlatformLabel } from './components/Badges';
import { LoginScreen } from './components/LoginScreen';
import tunesyncLogoSvg from './assets/tunesync-logo.svg';
import { DashboardPage } from './pages/DashboardPage';
import { LibraryPage } from './pages/LibraryPage';
import { InsightsPage } from './pages/InsightsPage';
import { AccountsPage } from './pages/AccountsPage';
import { RulesPage } from './pages/RulesPage';
import { HistoryPage } from './pages/HistoryPage';
import { ReviewsPage } from './pages/ReviewsPage';
import { DeadTracksPage } from './pages/DeadTracksPage';
import { PlaylistTransferPage } from './pages/PlaylistTransferPage';
import { SettingsPage } from './pages/SettingsPage';

type Tab =
  | 'dashboard'
  | 'library'
  | 'insights'
  | 'accounts'
  | 'rules'
  | 'history'
  | 'reviews'
  | 'dead-tracks'
  | 'transfer'
  | 'settings';
type SseStatus = 'connecting' | 'connected' | 'stale';

interface NavItem {
  id: Tab;
  label: string;
  icon: typeof LayoutDashboard;
  badge?: number;
  attention?: boolean;
}

interface NavGroup {
  id: string;
  label: string;
  items: NavItem[];
}

const SIDEBAR_STORAGE_KEY = 'tunesync:sidebar-collapsed';

const TAB_PATHS: Record<Tab, string> = {
  dashboard: '/',
  library: '/library',
  insights: '/insights',
  rules: '/rules',
  history: '/history',
  reviews: '/reviews',
  'dead-tracks': '/dead-tracks',
  transfer: '/transfer',
  accounts: '/accounts',
  settings: '/settings',
};

function resolveTabFromLocation(pathname: string, search: string): Tab {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  if (cleanPath === '/library') return 'library';
  if (cleanPath === '/insights') return 'insights';
  if (cleanPath === '/rules') return 'rules';
  if (cleanPath === '/history') return 'history';
  if (cleanPath === '/reviews') return 'reviews';
  if (cleanPath === '/dead-tracks') return 'dead-tracks';
  if (cleanPath === '/transfer') return 'transfer';
  if (cleanPath === '/accounts') return 'accounts';
  if (cleanPath === '/settings') return 'settings';
  if (cleanPath === '/dashboard') return 'dashboard';

  // Backwards compatibility for legacy ?tab=... query links
  const param = new URLSearchParams(search).get('tab');
  if (
    param === 'dashboard' ||
    param === 'library' ||
    param === 'insights' ||
    param === 'accounts' ||
    param === 'rules' ||
    param === 'history' ||
    param === 'reviews' ||
    param === 'dead-tracks' ||
    param === 'transfer' ||
    param === 'settings'
  ) {
    return param;
  }
  return 'dashboard';
}

function readSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function App() {
  const [tab, setTab] = useState<Tab>(() =>
    resolveTabFromLocation(window.location.pathname, window.location.search),
  );

  const { theme, toggleTheme } = useTheme();
  const { isEn, toggleLocale, t } = useI18n();
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(readSidebarCollapsed);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [accounts, setAccounts] = useState<PlatformAccountDto[]>([]);
  const [rules, setRules] = useState<SyncRuleDto[]>([]);
  const [runs, setRuns] = useState<SyncRunDto[]>([]);
  const [reviews, setReviews] = useState<ReviewItemDto[]>([]);
  const [deadTrackStatus, setDeadTrackStatus] = useState<DeadTrackMonitorStatusDto | null>(null);
  const [aiSettings, setAiSettings] = useState<AiSettings | null>(null);
  const [notificationSettings, setNotificationSettings] = useState<NotificationSettings | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [authStatus, setAuthStatus] = useState<AuthStatusDto | null>(null);
  const [events, setEvents] = useState<SyncProgressEvent[]>([]);
  const [busyRuleId, setBusyRuleId] = useState<string | null>(null);
  const [syncingAll, setSyncingAll] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [sseStatus, setSseStatus] = useState<SseStatus>('connecting');
  const [toast, setToast] = useState<{ msg: string; isError: boolean } | null>(null);

  const lastSseAtRef = useRef<number>(0);
  const lastLiveRefreshRef = useRef<number>(0);
  const toastTimerRef = useRef<number | null>(null);
  const tRef = useRef(t);
  tRef.current = t;

  const notify = useCallback((msg: string, isError = false) => {
    setToast({ msg, isError });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
      toastTimerRef.current = null;
    }, 4500);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const refreshDeadTrackBadge = useCallback(async (nextStatus?: DeadTrackMonitorStatusDto) => {
    if (nextStatus) {
      setDeadTrackStatus(nextStatus);
      return;
    }
    const status = await api.getDeadTrackStatus().catch(() => null);
    if (status) setDeadTrackStatus(status);
  }, []);

  const refreshAll = useCallback(
    async (options: { silent?: boolean } = {}) => {
      if (!options.silent) setRefreshing(true);
      try {
        const [accs, rls, rns, revs, ai, notif, deadStatus] = await Promise.all([
          api.getAccounts(),
          api.getRules(),
          api.getRuns(),
          api.getReviews(false),
          api.getAiSettings().catch(() => null),
          api.getNotificationSettings().catch(() => null),
          api.getDeadTrackStatus().catch(() => null),
        ]);
        setAccounts(accs);
        setRules(rls);
        setRuns(rns);
        setReviews(revs);
        if (ai) setAiSettings(ai);
        if (notif) setNotificationSettings(notif);
        if (deadStatus) setDeadTrackStatus(deadStatus);
      } catch (err) {
        if (!options.silent) {
          notify(
            err instanceof Error
              ? err.message
              : tRef.current('加载数据失败', 'Failed to load data'),
            true,
          );
        }
      } finally {
        if (!options.silent) setRefreshing(false);
      }
    },
    [notify],
  );

  const isUnlocked = authChecked && (!authStatus?.enabled || authStatus.authenticated);

  useEffect(() => {
    let active = true;
    api
      .getAuthStatus()
      .then((status) => {
        if (!active) return;
        setAuthStatus(status);
        setAuthChecked(true);
      })
      .catch(() => {
        if (!active) return;
        setAuthStatus({
          enabled: false,
          authenticated: true,
          managedByEnv: false,
          hasPassword: false,
        });
        setAuthChecked(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onAuthRequired = () => {
      setAuthStatus((prev) => ({
        enabled: true,
        authenticated: false,
        managedByEnv: prev?.managedByEnv ?? false,
        hasPassword: true,
      }));
    };
    window.addEventListener('tunesync:auth-required', onAuthRequired);
    return () => window.removeEventListener('tunesync:auth-required', onAuthRequired);
  }, []);

  useEffect(() => {
    if (!isUnlocked) return;
    refreshAll();
    const params = new URLSearchParams(window.location.search);
    if (params.get('spotify_connected') === '1') {
      notify(tRef.current('Spotify PKCE 授权成功！', 'Spotify PKCE authorization succeeded!'));
      setTab('accounts');
      window.history.replaceState({}, '', TAB_PATHS.accounts);
    } else if (params.get('spotify_error')) {
      const errMsg = params.get('spotify_error') ?? '';
      notify(
        tRef.current(`Spotify 授权失败: ${errMsg}`, `Spotify authorization failed: ${errMsg}`),
        true,
      );
      setTab('accounts');
      window.history.replaceState({}, '', TAB_PATHS.accounts);
    } else if (params.get('tidal_connected') === '1') {
      notify(tRef.current('Tidal OAuth 2.0 授权成功！', 'Tidal OAuth 2.0 authorization succeeded!'));
      setTab('accounts');
      window.history.replaceState({}, '', TAB_PATHS.accounts);
    } else if (params.get('tidal_error')) {
      const errMsg = params.get('tidal_error') ?? '';
      notify(
        tRef.current(`Tidal 授权失败: ${errMsg}`, `Tidal authorization failed: ${errMsg}`),
        true,
      );
      setTab('accounts');
      window.history.replaceState({}, '', TAB_PATHS.accounts);
    } else {
      // Normalize legacy /?tab=xxx or unknown paths to canonical route path
      const canonical = TAB_PATHS[resolveTabFromLocation(window.location.pathname, window.location.search)];
      if (window.location.pathname !== canonical || params.has('tab')) {
        window.history.replaceState({}, '', canonical);
      }
    }
  }, [isUnlocked, refreshAll, notify]);

  useEffect(() => {
    const onPopState = () => {
      setTab(resolveTabFromLocation(window.location.pathname, window.location.search));
      setMobileNavOpen(false);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Auto-refresh silently when switching pages or returning to the browser tab
  useEffect(() => {
    if (!isUnlocked) return;
    refreshAll({ silent: true });
  }, [isUnlocked, tab, refreshAll]);

  useEffect(() => {
    if (!isUnlocked) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        refreshAll({ silent: true });
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [isUnlocked, refreshAll]);

  useEffect(() => {
    if (!isUnlocked) return;
    const unsubscribe = api.subscribeProgress((event) => {
      const now = Date.now();
      lastSseAtRef.current = now;
      setSseStatus('connected');
      if (event.type === 'heartbeat') {
        if (event.message === 'connected') {
          refreshAll({ silent: true });
        }
        return;
      }
      // Append chronologically so newest log lines appear at the bottom like a standard terminal
      setEvents((prev) => [...prev, event].slice(-200));

      if (event.type === 'sync_finished' || event.type === 'sync_error' || event.type === 'sync_started') {
        lastLiveRefreshRef.current = now;
        refreshAll({ silent: true });
      } else if (event.type === 'track_processed' && now - lastLiveRefreshRef.current >= 3000) {
        // Throttled live refresh every 3s during long syncs so Review Queue & counts update in real time
        lastLiveRefreshRef.current = now;
        refreshAll({ silent: true });
      }
    });

    const timer = window.setInterval(() => {
      if (lastSseAtRef.current > 0 && Date.now() - lastSseAtRef.current > 45_000) {
        setSseStatus('stale');
      }
    }, 10_000);

    return () => {
      unsubscribe();
      window.clearInterval(timer);
    };
  }, [isUnlocked, refreshAll]);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileNavOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileNavOpen]);

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage write errors
      }
      return next;
    });
  };

  const handleNavigate = useCallback((nextTab: Tab) => {
    setTab(nextTab);
    setMobileNavOpen(false);
    const nextPath = TAB_PATHS[nextTab];
    if (window.location.pathname !== nextPath || window.location.search) {
      window.history.pushState({}, '', nextPath);
    }
  }, []);

  const handleLinkClick = useCallback(
    (e: React.MouseEvent<HTMLAnchorElement>, nextTab: Tab) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
        return;
      }
      e.preventDefault();
      handleNavigate(nextTab);
    },
    [handleNavigate],
  );

  const handleSyncRule = async (ruleId: string) => {
    setBusyRuleId(ruleId);
    try {
      const run = await api.syncRule(ruleId, true);
      await refreshAll();
      notify(
        t(
          `同步完成：新增 ${run.addedCount} 首${
            run.removedCount ? `，移除 ${run.removedCount} 首` : ''
          }，降级 ${run.degradedCount}，待审 ${run.reviewCount}，未找到 ${run.notFoundCount}`,
          `Sync completed: +${run.addedCount} added${
            run.removedCount ? `, -${run.removedCount} removed` : ''
          }, ${run.degradedCount} degraded, ${run.reviewCount} review, ${run.notFoundCount} not found`,
        ),
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyRuleId(null);
    }
  };

  const handleCancelSyncRule = async (ruleId: string) => {
    try {
      const res = await api.cancelSyncRule(ruleId);
      notify(res.message);
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleSyncAllRules = async () => {
    setSyncingAll(true);
    try {
      const res = await api.syncAllRules();
      await refreshAll();
      notify(
        t(
          `多规则批量同步完成：执行 ${res.started} 条规则${res.skipped > 0 ? `，跳过 ${res.skipped} 条` : ''}`,
          `Batch sync completed: ran ${res.started} rule${res.started === 1 ? '' : 's'}${res.skipped > 0 ? `, skipped ${res.skipped}` : ''}`,
        ),
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSyncingAll(false);
    }
  };

  const deadTrackOpenCount = deadTrackStatus?.summary.open ?? 0;

  const navGroups: NavGroup[] = [
    {
      id: 'workspace',
      label: t('工作台', 'Workspace'),
      items: [
        { id: 'dashboard', label: t('总览', 'Overview'), icon: LayoutDashboard },
        {
          id: 'rules',
          label: t('同步规则', 'Sync Rules'),
          icon: ListMusic,
          badge: rules.length || undefined,
        },
        {
          id: 'history',
          label: t('同步记录', 'History'),
          icon: History,
          badge: runs.length || undefined,
        },
        {
          id: 'reviews',
          label: t('审核队列', 'Review Queue'),
          icon: CheckSquare,
          badge: reviews.length || undefined,
          attention: reviews.length > 0,
        },
      ],
    },
    {
      id: 'library',
      label: t('曲库', 'Library'),
      items: [
        { id: 'library', label: t('我的曲库', 'My Library'), icon: Disc3 },
        { id: 'insights', label: t('曲库洞察', 'Insights'), icon: BarChart3 },
        {
          id: 'dead-tracks',
          label: t('曲库巡检', 'Dead Tracks'),
          icon: ShieldAlert,
          badge: deadTrackOpenCount > 0 ? deadTrackOpenCount : undefined,
          attention: deadTrackOpenCount > 0,
        },
        { id: 'transfer', label: t('导入导出', 'Import & Export'), icon: ArrowLeftRight },
      ],
    },
    {
      id: 'config',
      label: t('配置', 'Configuration'),
      items: [
        {
          id: 'accounts',
          label: t('账号授权', 'Accounts'),
          icon: Users,
          badge: accounts.length || undefined,
        },
        { id: 'settings', label: t('系统设置', 'Settings'), icon: Settings },
      ],
    },
  ];

  const allNavItems = navGroups.flatMap((g) => g.items);
  const currentNav = allNavItems.find((i) => i.id === tab) ?? allNavItems[0]!;
  const activeAccountsCount = accounts.filter((a) => a.healthStatus === 'ACTIVE').length;

  useEffect(() => {
    document.title = `${currentNav.label} · Tunesync`;
  }, [currentNav.label]);

  const renderNavContent = (collapsed: boolean) => (
    <>
      <div
        className={cn(
          'min-h-14 pt-3 pb-2 flex items-center gap-2.5 shrink-0',
          collapsed ? 'px-3 justify-center' : 'px-4 justify-between',
        )}
      >
        <a
          href={TAB_PATHS.dashboard}
          onClick={(e) => handleLinkClick(e, 'dashboard')}
          className="flex items-center gap-2.5 min-w-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 rounded-lg"
          title={t('Tunesync 总览', 'Tunesync Overview')}
        >
          <img
            src={tunesyncLogoSvg}
            alt="Tunesync"
            className="size-8 shrink-0 select-none"
          />
          {!collapsed && (
            <span className="min-w-0">
              <span className="block text-[15px] font-semibold tracking-tight text-slate-900 dark:text-zinc-100 leading-tight truncate">
                Tunesync
              </span>
              <span className="block text-[11px] text-slate-500 dark:text-zinc-400 truncate mt-0.5">
                {t('本地跨平台歌单同步', 'Local cross-platform sync')}
              </span>
            </span>
          )}
        </a>

        {!collapsed && mobileNavOpen && (
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            className="lg:hidden"
            onClick={() => setMobileNavOpen(false)}
            aria-label={t('关闭导航菜单', 'Close navigation menu')}
          >
            <X className="size-4" />
          </Button>
        )}
      </div>

      <nav
        aria-label={t('主导航', 'Primary navigation')}
        className={cn(
          'flex-1 min-h-0 min-w-0 overflow-y-auto py-2 space-y-5',
          collapsed ? 'px-2.5' : 'px-3',
        )}
      >
        {navGroups.map((group) => (
          <div key={group.id} className="space-y-1">
            {!collapsed && (
              <div className="px-2.5 pb-1 text-xs font-medium text-slate-400 dark:text-zinc-500">
                {group.label}
              </div>
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <a
                    key={item.id}
                    href={TAB_PATHS[item.id]}
                    onClick={(e) => handleLinkClick(e, item.id)}
                    aria-current={active ? 'page' : undefined}
                    title={collapsed ? item.label : undefined}
                    className={cn(
                      'w-full flex items-center rounded-lg text-[13px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40',
                      collapsed
                        ? 'justify-center p-2 relative'
                        : 'justify-between gap-2.5 px-2.5 py-1.5',
                      active
                        ? 'bg-slate-200/80 dark:bg-zinc-800 text-slate-900 dark:text-zinc-100'
                        : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-200/50 dark:hover:bg-zinc-800/60',
                    )}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={cn(
                          'size-4 shrink-0',
                          active
                            ? 'text-slate-900 dark:text-zinc-100'
                            : 'text-slate-500 dark:text-zinc-400',
                        )}
                      />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </span>

                    {!collapsed && item.badge !== undefined && (
                      <span
                        className={cn(
                          'text-[10.5px] px-1.5 py-0.5 rounded-full font-mono shrink-0 leading-none',
                          item.attention
                            ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300'
                            : 'bg-white/80 dark:bg-zinc-900/80 text-slate-500 dark:text-zinc-400',
                        )}
                      >
                        {item.badge}
                      </span>
                    )}

                    {collapsed && item.attention && (
                      <span
                        className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-amber-500"
                        aria-hidden="true"
                      />
                    )}
                  </a>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className={cn('p-3 shrink-0', collapsed && 'flex justify-center')}>
        {(() => {
          const enabledRulesCount = rules.filter((r) => r.enabled).length;
          const runningCount = rules.filter((r) => r.isRunning).length || (busyRuleId ? 1 : 0);
          const allHealthy = accounts.length > 0 && activeAccountsCount === accounts.length;
          const statusTone =
            runningCount > 0
              ? 'info'
              : accounts.length === 0
                ? 'neutral'
                : allHealthy
                  ? 'success'
                  : 'warning';
          const statusTitle =
            runningCount > 0
              ? t('同步执行中', 'Syncing')
              : accounts.length === 0
                ? t('待接入账号', 'No Accounts')
                : allHealthy
                  ? t('同步引擎就绪', 'Engine Ready')
                  : t('账号凭证待检查', 'Check Credentials');

          if (collapsed) {
            return (
              <div
                className="size-9 rounded-lg bg-slate-200/70 dark:bg-zinc-800 grid place-items-center"
                title={t(
                  `${statusTitle} · 账号正常 ${activeAccountsCount}/${accounts.length} · 启用规则 ${enabledRulesCount}/${rules.length}`,
                  `${statusTitle} · Accounts ${activeAccountsCount}/${accounts.length} active · Rules ${enabledRulesCount}/${rules.length} enabled`,
                )}
              >
                <span
                  className={cn(
                    'size-2 rounded-full',
                    statusTone === 'info'
                      ? 'bg-blue-500 animate-pulse'
                      : statusTone === 'success'
                        ? 'bg-emerald-500'
                        : statusTone === 'warning'
                          ? 'bg-amber-500'
                          : 'bg-slate-400 dark:bg-zinc-500',
                  )}
                />
              </div>
            );
          }

          const platforms: Platform[] = [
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

          const connectedPlatforms = platforms.filter((platform) =>
            accounts.some((a) => a.platform === platform),
          );

          return (
            <div className="rounded-xl bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 px-3 py-2.5 space-y-2.5 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={cn(
                      'size-2 rounded-full shrink-0',
                      statusTone === 'info'
                        ? 'bg-blue-500 animate-pulse'
                        : statusTone === 'success'
                          ? 'bg-emerald-500'
                          : statusTone === 'warning'
                            ? 'bg-amber-500'
                            : 'bg-slate-400 dark:bg-zinc-500',
                    )}
                    aria-hidden="true"
                  />
                  <span className="text-xs font-medium text-slate-900 dark:text-zinc-100 truncate">
                    {statusTitle}
                  </span>
                </div>
                <span
                  className={cn(
                    'text-[10.5px] font-mono shrink-0 px-1.5 py-0.5 rounded-md leading-none',
                    runningCount > 0
                      ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                      : 'bg-slate-100 text-slate-500 dark:bg-zinc-800 dark:text-zinc-400',
                  )}
                >
                  {runningCount > 0
                    ? t(`运行中 ${runningCount}`, `${runningCount} running`)
                    : t(`规则 ${enabledRulesCount}/${rules.length}`, `Rules ${enabledRulesCount}/${rules.length}`)}
                </span>
              </div>

              <a
                href={TAB_PATHS.accounts}
                onClick={(e) => handleLinkClick(e, 'accounts')}
                className="block w-full text-left pt-2 border-t border-slate-100 dark:border-zinc-800/80 space-y-2 group cursor-pointer"
                title={t('点击管理已连接平台账号', 'Click to manage connected platform accounts')}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500 dark:text-zinc-400 group-hover:text-slate-700 dark:group-hover:text-zinc-300 transition-colors">
                    {t('已连平台', 'Connected')}
                  </span>
                  <span
                    className={cn(
                      'text-[11px] font-mono shrink-0',
                      allHealthy
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : accounts.length > 0
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-slate-400 dark:text-zinc-500',
                    )}
                  >
                    {accounts.length > 0
                      ? t(
                          `${activeAccountsCount}/${accounts.length} 正常`,
                          `${activeAccountsCount}/${accounts.length} active`,
                        )
                      : t('去连接 →', 'Connect →')}
                  </span>
                </div>

                {connectedPlatforms.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {connectedPlatforms.map((platform) => {
                      const matched = accounts.filter((a) => a.platform === platform);
                      const healthy = matched.every((a) => a.healthStatus === 'ACTIVE');
                      const platformLabel = getPlatformLabel(platform, isEn);
                      const tip = healthy
                        ? t(
                            `${platformLabel}（${matched.length}）：正常`,
                            `${platformLabel} (${matched.length}): Active`,
                          )
                        : t(
                            `${platformLabel}（${matched.length}）：凭证异常`,
                            `${platformLabel} (${matched.length}): Credential issue`,
                          );
                      return (
                        <div
                          key={platform}
                          title={tip}
                          className="relative size-6 rounded-md grid place-items-center border bg-slate-50 dark:bg-zinc-800/70 border-slate-200/80 dark:border-zinc-700/80"
                        >
                          <PlatformLogo platform={platform} className="size-3.5" />
                          <span
                            className={cn(
                              'absolute -top-0.5 -right-0.5 size-1.5 rounded-full ring-2 ring-white dark:ring-zinc-900',
                              healthy ? 'bg-emerald-500' : 'bg-amber-500',
                            )}
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </a>
            </div>
          );
        })()}
      </div>
    </>
  );

  const handleLogout = async () => {
    try {
      await api.logout();
    } finally {
      setAuthStatus((prev) =>
        prev
          ? { ...prev, authenticated: false }
          : { enabled: true, authenticated: false, managedByEnv: false, hasPassword: true },
      );
      setAccounts([]);
      setRules([]);
      setRuns([]);
      setReviews([]);
      setDeadTrackStatus(null);
      setEvents([]);
    }
  };

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-zinc-950 grid place-items-center">
        <div className="flex items-center gap-2.5 text-xs text-slate-500 dark:text-zinc-400">
          <RefreshCw className="size-4 animate-spin text-blue-600 dark:text-blue-400" />
          <span>{t('正在连接 Tunesync...', 'Connecting to Tunesync...')}</span>
        </div>
      </div>
    );
  }

  if (authStatus?.enabled && !authStatus.authenticated) {
    return (
      <LoginScreen
        theme={theme}
        onToggleTheme={toggleTheme}
        onAuthenticated={(nextStatus) => {
          setAuthStatus(nextStatus);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen flex bg-slate-100 dark:bg-zinc-950 text-slate-700 dark:text-zinc-300">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          'hidden lg:flex lg:flex-col shrink-0 bg-slate-100 dark:bg-zinc-950 sticky top-0 h-screen',
          sidebarCollapsed ? 'w-[68px]' : 'w-60 xl:w-64',
        )}
      >
        {renderNavContent(sidebarCollapsed)}
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <>
          <div
            className="fixed inset-0 z-40 bg-slate-950/40 backdrop-blur-[2px] lg:hidden"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside
            aria-label={t('移动端导航', 'Mobile navigation')}
            className="fixed inset-y-0 left-0 z-40 w-[264px] max-w-[82%] bg-slate-100 dark:bg-zinc-950 shadow-2xl flex flex-col lg:hidden"
          >
            {renderNavContent(false)}
          </aside>
        </>
      )}

      {/* Inset Workspace Canvas */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-slate-50 dark:bg-[#111114] lg:my-2 lg:mr-2 lg:rounded-2xl">
        {/* Sticky Translucent Topbar */}
        <header className="sticky top-0 z-30 min-h-[52px] lg:min-h-14 bg-slate-50/90 dark:bg-[#111114]/90 backdrop-blur-md flex items-center justify-between gap-2 px-4 py-2.5 lg:px-8 lg:rounded-t-2xl shrink-0 border-b border-slate-200/70 dark:border-zinc-800/70 lg:border-b-0">
          <div className="flex items-center gap-2 min-w-0">
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              className="lg:hidden"
              onClick={() => setMobileNavOpen(true)}
              aria-label={t('打开导航菜单', 'Open navigation menu')}
              title={t('打开菜单', 'Open menu')}
            >
              <Menu className="size-[18px]" />
            </Button>

            <Button
              variant="ghost"
              size="sm"
              iconOnly
              className="hidden lg:inline-flex"
              onClick={toggleSidebar}
              aria-label={
                sidebarCollapsed
                  ? t('展开侧边栏', 'Expand sidebar')
                  : t('收起侧边栏', 'Collapse sidebar')
              }
              title={
                sidebarCollapsed
                  ? t('展开侧边栏', 'Expand sidebar')
                  : t('收起侧边栏', 'Collapse sidebar')
              }
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="size-4" />
              ) : (
                <PanelLeftClose className="size-4" />
              )}
            </Button>

            <nav
              aria-label={t('当前位置', 'Breadcrumb')}
              className="flex items-center gap-1.5 min-w-0 text-[13px]"
            >
              <a
                href={TAB_PATHS.dashboard}
                onClick={(e) => handleLinkClick(e, 'dashboard')}
                className="hidden sm:inline text-slate-400 dark:text-zinc-500 hover:text-slate-900 dark:hover:text-zinc-100"
              >
                Tunesync
              </a>
              <ChevronRight className="size-3.5 text-slate-300 dark:text-zinc-600 hidden sm:inline shrink-0" />
              <span className="font-medium text-slate-900 dark:text-zinc-100 truncate">
                {currentNav.label}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {sseStatus === 'stale' && (
              <div
                className="inline-flex items-center px-2.5 h-8 rounded-lg bg-amber-50/90 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-900/60"
                title={t(
                  '本地实时事件流已断开，正在自动重连',
                  'Live SSE stream disconnected, reconnecting automatically',
                )}
              >
                <StatusDot
                  tone="warning"
                  pulse
                  label={
                    <span className="text-xs text-amber-700 dark:text-amber-300">
                      {t('服务重连中', 'Reconnecting')}
                    </span>
                  }
                />
              </div>
            )}

            <Button
              variant="ghost"
              size="sm"
              iconOnly
              onClick={() => refreshAll()}
              disabled={refreshing}
              aria-label={t('刷新数据', 'Refresh')}
              title={t('刷新数据', 'Refresh')}
            >
              <RefreshCw className={cn('size-4', refreshing && 'animate-spin')} />
            </Button>

            <Button
              variant="ghost"
              size="sm"
              onClick={toggleLocale}
              aria-label={isEn ? '切换为简体中文' : 'Switch to English'}
              title={isEn ? '切换为简体中文' : 'Switch to English'}
              className="h-8 px-2 gap-1.5 text-xs font-medium text-slate-600 dark:text-zinc-300"
            >
              <Languages className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{isEn ? 'EN' : '中文'}</span>
            </Button>

            <Button
              variant="ghost"
              size="sm"
              iconOnly
              onClick={toggleTheme}
              aria-label={
                theme === 'dark'
                  ? t('切换到亮色模式', 'Switch to light mode')
                  : t('切换到暗色模式', 'Switch to dark mode')
              }
              title={
                theme === 'dark'
                  ? t('切换到亮色模式', 'Switch to light mode')
                  : t('切换到暗色模式', 'Switch to dark mode')
              }
            >
              {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </Button>

            {authStatus?.enabled && (
              <Button
                variant="ghost"
                size="sm"
                iconOnly
                onClick={handleLogout}
                aria-label={t('锁屏退出', 'Lock')}
                title={t('锁屏退出', 'Lock')}
              >
                <LogOut className="size-4" />
              </Button>
            )}
          </div>
        </header>

        {/* Main Content Area */}
        <main className="px-4 py-5 sm:px-6 lg:px-9 lg:py-7 flex-1 min-h-0">
          <div className="w-full max-w-[90rem] mx-auto space-y-6 lg:space-y-8">
            {tab === 'dashboard' && (
              <DashboardPage
                accounts={accounts}
                rules={rules}
                runs={runs}
                reviews={reviews}
                events={events}
                onClearEvents={() => setEvents([])}
                onSyncRule={handleSyncRule}
                onCancelSyncRule={handleCancelSyncRule}
                onSyncAllRules={handleSyncAllRules}
                syncingAll={syncingAll}
                onNavigate={handleNavigate}
                busyRuleId={busyRuleId}
              />
            )}
            {tab === 'library' && <LibraryPage onNotify={notify} />}
            {tab === 'insights' && <InsightsPage onNotify={notify} />}
            {tab === 'accounts' && (
              <AccountsPage accounts={accounts} onRefresh={refreshAll} onNotify={notify} />
            )}
            {tab === 'rules' && (
              <RulesPage
                accounts={accounts}
                rules={rules}
                onRefresh={refreshAll}
                onNotify={notify}
                onSyncRule={handleSyncRule}
                onCancelSyncRule={handleCancelSyncRule}
                onSyncAllRules={handleSyncAllRules}
                syncingAll={syncingAll}
                busyRuleId={busyRuleId}
              />
            )}
            {tab === 'history' && (
              <HistoryPage
                rules={rules}
                runs={runs}
                events={events}
                onClearEvents={() => setEvents([])}
                onRefreshRuns={refreshAll}
              />
            )}
            {tab === 'reviews' && (
              <ReviewsPage
                reviews={reviews}
                rules={rules}
                onRefresh={refreshAll}
                onNotify={notify}
              />
            )}
            {tab === 'dead-tracks' && (
              <DeadTracksPage
                accounts={accounts}
                initialStatus={deadTrackStatus}
                onNotify={notify}
                onRefreshBadge={refreshDeadTrackBadge}
              />
            )}
            {tab === 'transfer' && (
              <PlaylistTransferPage accounts={accounts} onNotify={notify} />
            )}
            {tab === 'settings' && (
              <SettingsPage
                initialSettings={aiSettings}
                initialNotificationSettings={notificationSettings}
                authStatus={authStatus}
                onAuthStatusChange={(next) => setAuthStatus(next)}
                onSaved={(saved) => setAiSettings(saved)}
                onNotificationSaved={(saved) => setNotificationSettings(saved)}
                onRefreshAll={refreshAll}
                onNotify={notify}
              />
            )}
          </div>
        </main>
      </div>

      {/* Floating Toast */}
      {toast && (
        <div
          role={toast.isError ? 'alert' : 'status'}
          aria-live="polite"
          className="fixed top-16 right-4 z-50 max-w-sm w-[calc(100vw-2rem)] sm:w-auto"
        >
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 shadow-lg rounded-xl px-4 py-3 flex items-center gap-3">
            {toast.isError ? (
              <AlertCircle
                className="size-4 text-rose-600 dark:text-rose-400 shrink-0"
                aria-hidden="true"
              />
            ) : (
              <CheckCircle2
                className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0"
                aria-hidden="true"
              />
            )}
            <span className="text-[13px] font-medium text-slate-900 dark:text-zinc-100 flex-1 min-w-0 break-words">
              {toast.msg}
            </span>
            <Button
              variant="ghost"
              size="xs"
              iconOnly
              onClick={() => setToast(null)}
              aria-label={t('关闭通知', 'Dismiss notification')}
            >
              <X className="size-3.5" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
