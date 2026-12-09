import { useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, ArrowRight, Eye, EyeOff, Loader2, Lock, Moon, Sun } from 'lucide-react';
import type { AuthStatusDto } from '@tunesync/shared';
import { api } from '../api';
import tunesyncLogo from '../assets/tunesync-logo.svg';
import { cn } from './ui';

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
    <div
      className={cn(
        'relative min-h-screen overflow-hidden select-none flex flex-col justify-between text-white transition-colors duration-500',
        isDark
          ? 'bg-gradient-to-br from-[#020617] via-[#071a38] to-[#041022]'
          : 'bg-gradient-to-br from-[#0c316e] via-[#175fc2] to-[#0e7490]',
      )}
    >
      {/* Rich Sculpted Animated Ocean-Aurora Wallpaper (Cobalt / Azure / Cyan / Teal — strictly zero purple) */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        {/* Drifting Luminous Aurora Orbs */}
        <div
          className={cn(
            'animate-lockscreen-a absolute -top-[16%] -left-[10%] h-[62vw] w-[62vw] max-h-[720px] max-w-[720px] rounded-full blur-[120px]',
            isDark ? 'bg-blue-600/35' : 'bg-sky-300/45',
          )}
        />
        <div
          className={cn(
            'animate-lockscreen-b absolute -bottom-[24%] -right-[12%] h-[64vw] w-[64vw] max-h-[760px] max-w-[760px] rounded-full blur-[130px]',
            isDark ? 'bg-cyan-500/28' : 'bg-cyan-300/50',
          )}
        />
        <div
          className={cn(
            'animate-lockscreen-c absolute top-[32%] left-[48%] -translate-x-1/2 h-[42vw] w-[42vw] max-h-[500px] max-w-[500px] rounded-full blur-[110px]',
            isDark ? 'bg-sky-500/22' : 'bg-blue-400/40',
          )}
        />
        <div
          className={cn(
            'animate-lockscreen-a absolute bottom-[12%] left-[8%] h-[34vw] w-[34vw] max-h-[420px] max-w-[420px] rounded-full blur-[105px]',
            isDark ? 'bg-teal-500/20' : 'bg-teal-300/35',
          )}
        />

        {/* Sculpted Layered Liquid Silk Waves (gives real depth & refraction behind frosted glass) */}
        <svg
          viewBox="0 0 1440 900"
          preserveAspectRatio="none"
          className="animate-lockscreen-wave absolute inset-0 h-full w-[108%] -left-[4%] opacity-75 dark:opacity-55"
        >
          <defs>
            <linearGradient id="ts-wave-1" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#38BDF8" stopOpacity={isDark ? '0.26' : '0.38'} />
              <stop offset="52%" stopColor="#2563EB" stopOpacity={isDark ? '0.20' : '0.32'} />
              <stop offset="100%" stopColor="#06B6D4" stopOpacity={isDark ? '0.18' : '0.28'} />
            </linearGradient>
            <linearGradient id="ts-wave-2" x1="100%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#7DD3FC" stopOpacity={isDark ? '0.18' : '0.34'} />
              <stop offset="55%" stopColor="#0EA5E9" stopOpacity={isDark ? '0.16' : '0.26'} />
              <stop offset="100%" stopColor="#1E3A8A" stopOpacity={isDark ? '0.35' : '0.30'} />
            </linearGradient>
            <linearGradient id="ts-wave-3" x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#2DD4BF" stopOpacity={isDark ? '0.16' : '0.26'} />
              <stop offset="100%" stopColor="#60A5FA" stopOpacity={isDark ? '0.12' : '0.22'} />
            </linearGradient>
          </defs>
          <path
            d="M0,520 C260,390 470,640 760,510 C1020,390 1230,490 1440,390 L1440,900 L0,900 Z"
            fill="url(#ts-wave-1)"
          />
          <path
            d="M0,640 C310,520 560,740 890,610 C1140,510 1300,620 1440,560 L1440,900 L0,900 Z"
            fill="url(#ts-wave-2)"
          />
          <path
            d="M0,260 C290,340 530,170 840,260 C1110,340 1290,210 1440,240 L1440,0 L0,0 Z"
            fill="url(#ts-wave-3)"
          />
        </svg>

        {/* Subtle Top Vignette for Crisp White Clock Readability */}
        <div className="absolute inset-0 bg-gradient-to-b from-slate-950/20 via-transparent to-slate-950/35" />
      </div>

      {/* Authentic macOS-Style Translucent Top Menu Bar */}
      <header className="relative z-10 flex items-center justify-between px-5 sm:px-7 pt-3.5 sm:pt-4">
        <div className="inline-flex items-center gap-2 text-xs font-medium text-white/85 drop-shadow-2xs">
          <Lock className="size-3.5 text-sky-200" />
          <span className="tracking-tight">Tunesync</span>
          <span className="text-white/40">·</span>
          <span className="text-white/70 font-normal">安全锁定</span>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label="切换深浅色壁纸"
          title={isDark ? '切换晴空蓝壁纸' : '切换极夜蓝壁纸'}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-white/14 hover:bg-white/24 backdrop-blur-xl border border-white/20 text-xs font-medium text-white/90 transition-colors cursor-pointer"
        >
          {isDark ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
          <span className="hidden sm:inline">{isDark ? '晴空' : '极夜'}</span>
        </button>
      </header>

      {/* Main Lock Screen Layout */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-between py-6 sm:py-10 px-4">
        {/* Hero Lock Screen Date & Clock */}
        <div className="flex flex-col items-center text-center mt-4 sm:mt-8 space-y-1.5">
          <div className="text-[15px] sm:text-[17px] font-medium tracking-wide text-white/85 drop-shadow-[0_2px_10px_rgba(2,10,28,0.28)]">
            {date}
          </div>
          <div className="text-[76px] sm:text-[102px] leading-[0.96] font-semibold tracking-[-0.04em] tabular-nums text-white/95 drop-shadow-[0_10px_36px_rgba(2,10,28,0.34)]">
            {time}
          </div>
        </div>

        {/* Lower-Center Frosted Glass Unlock Card */}
        <div className="w-full max-w-[348px] my-auto pt-8 sm:pt-10">
          <div className="relative rounded-[28px] bg-white/15 dark:bg-slate-950/38 backdrop-blur-2xl border border-white/30 dark:border-white/15 shadow-[0_28px_70px_-16px_rgba(2,10,28,0.55)] px-6 py-7 flex flex-col items-center space-y-5 overflow-hidden">
            {/* Specular Glass Top Rim Highlight */}
            <div
              className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-white/70 to-transparent"
              aria-hidden="true"
            />

            {/* Pure Floating Squircle App Icon (NO circle wrapper!) */}
            <div className="flex flex-col items-center space-y-2.5">
              <div className="relative">
                <div
                  className="pointer-events-none absolute -inset-3 rounded-3xl bg-sky-400/35 blur-xl"
                  aria-hidden="true"
                />
                <img
                  src={tunesyncLogo}
                  alt="Tunesync"
                  className="relative size-[64px] object-contain drop-shadow-[0_14px_26px_rgba(2,12,34,0.45)] select-none"
                  draggable={false}
                />
              </div>
              <div className="text-center space-y-0.5">
                <h1 className="text-[17px] font-semibold tracking-tight text-white">
                  Tunesync
                </h1>
                <p className="text-xs text-white/70">输入访问密码以解锁工作台</p>
              </div>
            </div>

            {/* Frosted Glass Password Input Capsule */}
            <form onSubmit={handleSubmit} className="w-full space-y-3">
              <div
                key={shakeKey}
                className={cn(
                  'relative flex items-center rounded-full bg-black/20 dark:bg-white/10 backdrop-blur-xl border border-white/25 transition-all focus-within:bg-black/28 dark:focus-within:bg-white/15 focus-within:border-white/60 focus-within:ring-4 focus-within:ring-white/15',
                  shakeKey > 0 && error && 'animate-lockscreen-shake',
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
                  placeholder="输入访问密码"
                  aria-label="访问密码"
                  className="w-full h-11 pl-4 pr-20 bg-transparent text-sm text-white placeholder:text-white/55 focus:outline-none select-text"
                  required
                />

                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? '隐藏密码' : '显示密码'}
                  className="absolute right-11 size-7 rounded-full grid place-items-center text-white/60 hover:text-white transition-colors cursor-pointer"
                >
                  {showPassword ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                </button>

                <button
                  type="submit"
                  disabled={!password || submitting}
                  aria-label="解锁进入"
                  title="回车或点击解锁"
                  className={cn(
                    'absolute right-1.5 size-8 rounded-full grid place-items-center transition-all',
                    password && !submitting
                      ? 'bg-white text-blue-700 hover:bg-sky-50 shadow-md cursor-pointer'
                      : 'bg-white/15 text-white/40 cursor-not-allowed',
                  )}
                >
                  {submitting ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <ArrowRight className="size-4" />
                  )}
                </button>
              </div>

              {error && (
                <div
                  role="alert"
                  className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-2xl bg-rose-500/25 backdrop-blur-md border border-rose-300/40 text-xs font-medium text-rose-100 text-center"
                >
                  <AlertCircle className="size-3.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex items-center justify-center pt-0.5">
                <label className="inline-flex items-center gap-2 text-xs text-white/75 hover:text-white/95 transition-colors cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="size-3.5 rounded border-white/40 bg-white/15 text-blue-500 focus:ring-white/40"
                  />
                  <span>保持登录 30 天</span>
                </label>
              </div>
            </form>
          </div>
        </div>
      </main>

      {/* Bottom Whisper Footer */}
      <footer className="relative z-10 pb-4 sm:pb-5 px-4 text-center">
        <p className="text-[11px] text-white/55">
          本地 AES-256-GCM 加密 · 忘记密码可通过环境变量{' '}
          <span className="font-mono text-white/75">TUNESYNC_PASSWORD</span> 重置
        </p>
      </footer>
    </div>
  );
}
