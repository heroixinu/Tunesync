import { useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, ArrowRight, Eye, EyeOff, Loader2, Moon, Sun } from 'lucide-react';
import type { AuthStatusDto } from '@tunesync/shared';
import { api } from '../api';
import tunesyncLogo from '../assets/tunesync-logo.svg';
import { Button, cn } from './ui';

interface Props {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onAuthenticated: (status: AuthStatusDto) => void;
}

const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

function formatClock(now: Date): { time: string; date: string } {
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const month = now.getMonth() + 1;
  const day = now.getDate();
  const weekday = WEEKDAYS[now.getDay()] ?? '';
  return {
    time: `${hh}:${mm}`,
    date: `${month}月${day}日 ${weekday}`,
  };
}

export function LoginScreen({ theme, onToggleTheme, onAuthenticated }: Props) {
  const [now, setNow] = useState<Date>(() => new Date());
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const { time, date } = formatClock(now);
  const isDark = theme === 'dark';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.login({ password, rememberMe });
      setPassword('');
      onAuthenticated(res.status);
    } catch (err) {
      setError(err instanceof Error ? err.message : '访问密码错误，请重试');
      setShakeKey((k) => k + 1);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative min-h-screen overflow-hidden select-none flex flex-col justify-between bg-slate-100 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100">
      {/* Cohesive Ambient Motion Backdrop (matches Tunesync slate/zinc canvas + Cobalt blue brand accent) */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        {/* Subtle Architectural Dot Grid (gives frosted glass crisp texture to refract) */}
        <div
          className="absolute inset-0 opacity-[0.45] dark:opacity-[0.22]"
          style={{
            backgroundImage: isDark
              ? 'radial-gradient(rgba(148,163,184,0.28) 1px, transparent 1px)'
              : 'radial-gradient(rgba(100,116,139,0.22) 1px, transparent 1px)',
            backgroundSize: '24px 24px',
          }}
        />

        {/* Animated Soft Cobalt & Sky Ambient Light Ribbons */}
        <div className="animate-lockscreen-a absolute -top-[18%] left-[12%] h-[520px] w-[520px] rounded-full bg-blue-500/20 dark:bg-blue-600/24 blur-[110px]" />
        <div className="animate-lockscreen-b absolute -bottom-[20%] right-[10%] h-[540px] w-[540px] rounded-full bg-sky-400/22 dark:bg-cyan-500/18 blur-[120px]" />
        <div className="animate-lockscreen-c absolute top-[38%] left-1/2 -translate-x-1/2 h-[360px] w-[580px] rounded-full bg-blue-400/15 dark:bg-blue-500/14 blur-[100px]" />

        {/* 3-Layer Seamless Flowing Water Waves (2 exact 1440px periods -> zero-seam infinite horizontal flow) */}
        <div className="absolute inset-x-0 bottom-0 h-[58vh] min-h-[340px] max-h-[620px] overflow-hidden">
          {/* Layer 1: Deep Slow Swell (flows left) */}
          <svg
            viewBox="0 0 2880 420"
            preserveAspectRatio="none"
            className="animate-water-slow absolute bottom-0 left-0 h-full w-[200%] will-change-transform"
          >
            <defs>
              <linearGradient id="ts-water-1" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#2563EB" stopOpacity={isDark ? '0.20' : '0.13'} />
                <stop offset="100%" stopColor="#0EA5E9" stopOpacity={isDark ? '0.07' : '0.05'} />
              </linearGradient>
            </defs>
            <path
              d="M0,120 C120,60 240,60 360,120 C480,180 600,180 720,120 C840,60 960,60 1080,120 C1200,180 1320,180 1440,120 C1560,60 1680,60 1800,120 C1920,180 2040,180 2160,120 C2280,60 2400,60 2520,120 C2640,180 2760,180 2880,120 L2880,420 L0,420 Z"
              fill="url(#ts-water-1)"
            />
            <path
              d="M0,120 C120,60 240,60 360,120 C480,180 600,180 720,120 C840,60 960,60 1080,120 C1200,180 1320,180 1440,120 C1560,60 1680,60 1800,120 C1920,180 2040,180 2160,120 C2280,60 2400,60 2520,120 C2640,180 2760,180 2880,120"
              fill="none"
              stroke={isDark ? 'rgba(125,211,252,0.16)' : 'rgba(255,255,255,0.55)'}
              strokeWidth="1.5"
            />
          </svg>

          {/* Layer 2: Counter-Flowing Mid Current (flows right for realistic liquid interference) */}
          <svg
            viewBox="0 0 2880 420"
            preserveAspectRatio="none"
            className="animate-water-mid absolute bottom-0 left-0 h-[86%] w-[200%] will-change-transform"
          >
            <defs>
              <linearGradient id="ts-water-2" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#0EA5E9" stopOpacity={isDark ? '0.18' : '0.14'} />
                <stop offset="50%" stopColor="#38BDF8" stopOpacity={isDark ? '0.14' : '0.11'} />
                <stop offset="100%" stopColor="#06B6D4" stopOpacity={isDark ? '0.12' : '0.09'} />
              </linearGradient>
            </defs>
            <path
              d="M0,145 C80,95 160,95 240,145 C320,195 400,195 480,145 C560,95 640,95 720,145 C800,195 880,195 960,145 C1040,95 1120,95 1200,145 C1280,195 1360,195 1440,145 C1520,95 1600,95 1680,145 C1760,195 1840,195 1920,145 C2000,95 2080,95 2160,145 C2240,195 2320,195 2400,145 C2480,95 2560,95 2640,145 C2720,195 2800,195 2880,145 L2880,420 L0,420 Z"
              fill="url(#ts-water-2)"
            />
            <path
              d="M0,145 C80,95 160,95 240,145 C320,195 400,195 480,145 C560,95 640,95 720,145 C800,195 880,195 960,145 C1040,95 1120,95 1200,145 C1280,195 1360,195 1440,145 C1520,95 1600,95 1680,145 C1760,195 1840,195 1920,145 C2000,95 2080,95 2160,145 C2240,195 2320,195 2400,145 C2480,95 2560,95 2640,145 C2720,195 2800,195 2880,145"
              fill="none"
              stroke={isDark ? 'rgba(56,189,248,0.18)' : 'rgba(255,255,255,0.65)'}
              strokeWidth="1.5"
            />
          </svg>

          {/* Layer 3: Gentle Foreground Surface Ripple (flows left) */}
          <svg
            viewBox="0 0 2880 420"
            preserveAspectRatio="none"
            className="animate-water-fast absolute bottom-0 left-0 h-[66%] w-[200%] will-change-transform"
          >
            <defs>
              <linearGradient id="ts-water-3" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#38BDF8" stopOpacity={isDark ? '0.15' : '0.13'} />
                <stop offset="100%" stopColor="#2563EB" stopOpacity={isDark ? '0.06' : '0.04'} />
              </linearGradient>
            </defs>
            <path
              d="M0,130 C120,185 240,185 360,130 C480,75 600,75 720,130 C840,185 960,185 1080,130 C1200,75 1320,75 1440,130 C1560,185 1680,185 1800,130 C1920,75 2040,75 2160,130 C2280,185 2400,185 2520,130 C2640,75 2760,75 2880,130 L2880,420 L0,420 Z"
              fill="url(#ts-water-3)"
            />
            <path
              d="M0,130 C120,185 240,185 360,130 C480,75 600,75 720,130 C840,185 960,185 1080,130 C1200,75 1320,75 1440,130 C1560,185 1680,185 1800,130 C1920,75 2040,75 2160,130 C2280,185 2400,185 2520,130 C2640,75 2760,75 2880,130"
              fill="none"
              stroke={isDark ? 'rgba(186,230,253,0.18)' : 'rgba(255,255,255,0.75)'}
              strokeWidth="1.25"
            />
          </svg>
        </div>
      </div>

      {/* Minimal Top-Right Theme Toggle (no redundant top-left breadcrumb) */}
      <header className="relative z-10 h-14 px-5 sm:px-8 flex items-center justify-end">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          iconOnly
          onClick={onToggleTheme}
          aria-label={isDark ? '切换到亮色模式' : '切换到暗色模式'}
          title={isDark ? '切换到亮色模式' : '切换到暗色模式'}
          className="bg-white/65 dark:bg-zinc-900/65 backdrop-blur-md border border-slate-200/80 dark:border-zinc-800 shadow-2xs"
        >
          {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </Button>
      </header>

      {/* Main Centered Lock Screen Workspace */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-4 py-6">
        <div className="w-full max-w-[380px] flex flex-col items-center space-y-7">
          {/* Lock Screen Clock & Date */}
          <div className="flex flex-col items-center text-center space-y-1">
            <div className="text-xs sm:text-[13px] font-medium text-slate-500 dark:text-zinc-400 tracking-wide">
              {date}
            </div>
            <div className="text-[64px] sm:text-[76px] leading-none font-semibold tracking-[-0.04em] tabular-nums text-slate-900 dark:text-zinc-50">
              {time}
            </div>
          </div>

          {/* Frosted Glass Unlock Card (same rounded-2xl / border grammar as Tunesync Cards) */}
          <div className="w-full rounded-2xl bg-white/72 dark:bg-zinc-900/72 backdrop-blur-2xl border border-white/80 dark:border-zinc-800/90 ring-1 ring-slate-900/[0.04] dark:ring-white/[0.04] shadow-[0_24px_60px_-20px_rgba(15,23,42,0.14)] dark:shadow-[0_28px_70px_-16px_rgba(0,0,0,0.65)] p-6 space-y-5">
            {/* Native Squircle Brand Header (matches Sidebar logo treatment, zero circle wrapper) */}
            <div className="flex items-center gap-3.5">
              <img
                src={tunesyncLogo}
                alt="Tunesync"
                className="size-11 shrink-0 object-contain drop-shadow-[0_6px_14px_rgba(37,99,235,0.28)] select-none"
                draggable={false}
              />
              <div className="min-w-0">
                <h1 className="text-[15px] font-semibold tracking-tight text-slate-900 dark:text-zinc-100 leading-tight">
                  Tunesync
                </h1>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                  输入访问密码以解锁控制台
                </p>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div
                key={shakeKey}
                className={cn(
                  'relative flex items-center overflow-hidden rounded-xl bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-700/80 shadow-2xs transition-all focus-within:border-blue-500/80 dark:focus-within:border-blue-400 focus-within:ring-2 focus-within:ring-blue-500/15',
                  shakeKey > 0 && error && 'animate-lockscreen-shake border-rose-400 dark:border-rose-500/80',
                )}
              >
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoFocus
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="请输入访问密码..."
                  aria-label="访问密码"
                  className="w-full h-10 pl-3.5 pr-20 rounded-xl bg-transparent text-[13.5px] text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none select-text"
                  required
                />

                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? '隐藏密码' : '显示密码'}
                  className="absolute right-10 size-7 rounded-lg grid place-items-center text-slate-400 hover:text-slate-700 dark:text-zinc-500 dark:hover:text-zinc-200 transition-colors cursor-pointer"
                >
                  {showPassword ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                </button>

                <button
                  type="submit"
                  disabled={!password || submitting}
                  aria-label="解锁进入"
                  title="回车或点击解锁"
                  className={cn(
                    'absolute right-1.5 size-7 rounded-lg grid place-items-center transition-all',
                    password && !submitting
                      ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-2xs cursor-pointer'
                      : 'bg-slate-100 dark:bg-zinc-800 text-slate-400 dark:text-zinc-500 cursor-not-allowed',
                  )}
                >
                  {submitting ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <ArrowRight className="size-3.5" />
                  )}
                </button>
              </div>

              {error && (
                <div
                  role="alert"
                  className="flex items-center gap-2 px-3 py-2 rounded-xl bg-rose-50/90 dark:bg-rose-950/50 border border-rose-200/80 dark:border-rose-900/70 text-xs text-rose-700 dark:text-rose-300"
                >
                  <AlertCircle className="size-3.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex items-center justify-between pt-0.5 text-xs text-slate-500 dark:text-zinc-400">
                <label className="inline-flex items-center gap-2 cursor-pointer hover:text-slate-700 dark:hover:text-zinc-200 transition-colors">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="size-3.5 rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500"
                  />
                  <span>保持登录 30 天</span>
                </label>
                <span className="text-[11px] font-mono text-slate-400 dark:text-zinc-500">
                  Enter 解锁
                </span>
              </div>
            </form>
          </div>
        </div>
      </main>

      {/* Bottom Whisper Footer */}
      <footer className="relative z-10 pb-5 px-4 text-center">
        <p className="text-[11px] text-slate-400 dark:text-zinc-500">
          本地 AES-256-GCM 加密 · 忘记密码可通过环境变量{' '}
          <span className="font-mono text-slate-600 dark:text-zinc-400">TUNESYNC_PASSWORD</span>{' '}
          重置
        </p>
      </footer>
    </div>
  );
}
