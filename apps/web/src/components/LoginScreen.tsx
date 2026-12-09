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
    <div className="relative min-h-screen overflow-hidden select-none flex flex-col justify-between bg-gradient-to-br from-sky-100 via-blue-50 to-cyan-100 dark:from-slate-950 dark:via-[#071426] dark:to-zinc-950 text-slate-900 dark:text-zinc-100">
      {/* Animated Ambient Aurora Wallpaper (strictly Cobalt / Sky / Cyan / Teal — zero purple) */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        {/* Orb 1: Electric Cobalt Top-Left */}
        <div className="animate-lockscreen-a absolute -top-[18%] -left-[12%] h-[58vw] w-[58vw] max-h-[680px] max-w-[680px] rounded-full bg-blue-500/28 dark:bg-blue-600/30 blur-[110px]" />
        {/* Orb 2: Arctic Cyan Bottom-Right */}
        <div className="animate-lockscreen-b absolute -bottom-[20%] -right-[10%] h-[56vw] w-[56vw] max-h-[660px] max-w-[660px] rounded-full bg-cyan-400/32 dark:bg-cyan-500/25 blur-[115px]" />
        {/* Orb 3: Soft Ocean Sky Center-Right */}
        <div className="animate-lockscreen-c absolute top-[26%] right-[16%] h-[38vw] w-[38vw] max-h-[460px] max-w-[460px] rounded-full bg-sky-400/25 dark:bg-sky-500/20 blur-[95px]" />
        {/* Orb 4: Subtle Emerald-Teal Bottom-Left Accent */}
        <div className="animate-lockscreen-a absolute bottom-[8%] left-[12%] h-[30vw] w-[30vw] max-h-[380px] max-w-[380px] rounded-full bg-teal-300/25 dark:bg-teal-500/15 blur-[95px]" />

        {/* Subtle Concentric Orbital Rings (echoing the Cobalt Orbital Tune brand mark) */}
        <div className="absolute inset-0 flex items-center justify-center opacity-40 dark:opacity-25">
          <div className="animate-lockscreen-orbit relative size-[620px] sm:size-[820px] rounded-full border border-blue-500/15 dark:border-sky-300/10">
            <span className="absolute -top-1 left-1/2 -translate-x-1/2 size-2 rounded-full bg-blue-500/45 dark:bg-cyan-300/50 blur-[1px]" />
            <div className="absolute inset-16 sm:inset-24 rounded-full border border-cyan-500/15 dark:border-blue-300/10" />
            <div className="absolute inset-32 sm:inset-48 rounded-full border border-dashed border-sky-500/15 dark:border-cyan-300/10" />
          </div>
        </div>

        {/* Soft Frosted Glass Light Veil */}
        <div className="absolute inset-0 bg-white/15 dark:bg-slate-950/25 backdrop-blur-[2px]" />
      </div>

      {/* Top OS-style Status Strip */}
      <header className="relative z-10 flex items-center justify-between px-5 sm:px-8 pt-4 sm:pt-5">
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/55 dark:bg-white/10 backdrop-blur-xl border border-white/60 dark:border-white/12 shadow-2xs text-xs font-medium text-slate-700 dark:text-zinc-200">
          <Lock className="size-3 text-blue-600 dark:text-sky-400" />
          <span>Tunesync</span>
          <span className="text-slate-400 dark:text-zinc-500">·</span>
          <span className="text-[11px] text-slate-500 dark:text-zinc-400">安全锁定</span>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label="切换深浅色主题"
          title={theme === 'dark' ? '切换浅色锁屏' : '切换深色锁屏'}
          className="size-9 rounded-full grid place-items-center bg-white/55 dark:bg-white/10 hover:bg-white/80 dark:hover:bg-white/20 backdrop-blur-xl border border-white/60 dark:border-white/12 text-slate-700 dark:text-zinc-200 shadow-2xs transition-colors cursor-pointer"
        >
          {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </button>
      </header>

      {/* Main Lock Screen Layout: Clock Hero (top-middle) + Frosted Unlock Capsule (bottom-middle) */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-between py-8 sm:py-12 px-4">
        {/* Lock Screen Live Date & Clock */}
        <div className="flex flex-col items-center text-center mt-2 sm:mt-6 space-y-1.5">
          <div className="text-sm sm:text-base font-medium tracking-wide text-slate-700/90 dark:text-sky-100/80 drop-shadow-2xs">
            {date}
          </div>
          <div className="text-[68px] sm:text-[88px] leading-none font-light tracking-[-0.03em] tabular-nums text-slate-900/90 dark:text-white drop-shadow-sm">
            {time}
          </div>
        </div>

        {/* Center-Lower Frosted Glass Unlock Panel */}
        <div className="w-full max-w-[340px] flex flex-col items-center space-y-4 my-auto pt-8 sm:pt-12">
          {/* Frosted Glass Avatar Medallion */}
          <div className="flex flex-col items-center space-y-2.5">
            <div className="relative size-[76px] rounded-full p-1.5 bg-white/55 dark:bg-white/12 backdrop-blur-2xl border border-white/75 dark:border-white/20 shadow-[0_14px_40px_-10px_rgba(37,99,235,0.35)]">
              <img
                src={tunesyncLogo}
                alt="Tunesync"
                className="size-full rounded-full object-contain select-none"
                draggable={false}
              />
            </div>
            <div className="text-center space-y-0.5">
              <h1 className="text-[17px] font-semibold tracking-tight text-slate-900 dark:text-white">
                Tunesync
              </h1>
              <p className="text-xs text-slate-600/90 dark:text-sky-100/70">
                输入访问密码以解锁工作台
              </p>
            </div>
          </div>

          {/* macOS-Style Frosted Glass Password Pill */}
          <form onSubmit={handleSubmit} className="w-full space-y-3">
            <div
              key={shakeKey}
              className={cn(
                'relative flex items-center rounded-full bg-white/65 dark:bg-zinc-900/55 backdrop-blur-2xl border border-white/80 dark:border-white/18 shadow-[0_12px_36px_-12px_rgba(15,23,42,0.22)] dark:shadow-[0_16px_42px_-12px_rgba(0,0,0,0.65)] transition-all focus-within:bg-white/80 dark:focus-within:bg-zinc-900/70 focus-within:border-blue-400/80 dark:focus-within:border-sky-400/50 focus-within:ring-4 focus-within:ring-blue-500/15',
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
                placeholder="输入密码"
                aria-label="访问密码"
                className="w-full h-11 pl-4 pr-20 bg-transparent text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-400 focus:outline-none select-text"
                required
              />

              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? '隐藏密码' : '显示密码'}
                className="absolute right-11 size-7 rounded-full grid place-items-center text-slate-400 hover:text-slate-700 dark:text-zinc-400 dark:hover:text-zinc-100 transition-colors cursor-pointer"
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
                    ? 'bg-blue-600 hover:bg-blue-500 text-white shadow-sm cursor-pointer'
                    : 'bg-slate-200/80 dark:bg-white/10 text-slate-400 dark:text-zinc-500 cursor-not-allowed',
                )}
              >
                {submitting ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <ArrowRight className="size-4" />
                )}
              </button>
            </div>

            {/* Frosted Error Pill */}
            {error && (
              <div
                role="alert"
                className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-2xl bg-rose-500/15 dark:bg-rose-500/20 backdrop-blur-xl border border-rose-400/40 dark:border-rose-400/30 text-xs font-medium text-rose-700 dark:text-rose-200 text-center"
              >
                <AlertCircle className="size-3.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Quiet Remember-Me Toggle */}
            <div className="flex items-center justify-center pt-0.5">
              <label className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/40 dark:bg-white/8 backdrop-blur-xl border border-white/50 dark:border-white/10 text-[11.5px] text-slate-600 dark:text-zinc-300 cursor-pointer hover:bg-white/60 dark:hover:bg-white/12 transition-colors">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="size-3.5 rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500"
                />
                <span>保持登录 30 天</span>
              </label>
            </div>
          </form>
        </div>
      </main>

      {/* Bottom Whisper Footer */}
      <footer className="relative z-10 pb-5 px-4 text-center">
        <p className="text-[11px] text-slate-500/90 dark:text-sky-100/45">
          本地 AES-256-GCM 加密 · 忘记密码可通过环境变量{' '}
          <span className="font-mono text-slate-700 dark:text-sky-200/70">TUNESYNC_PASSWORD</span>{' '}
          重置
        </p>
      </footer>
    </div>
  );
}
