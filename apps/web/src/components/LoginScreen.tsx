import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, Lock, Moon, Sun } from 'lucide-react';
import type { AuthStatusDto } from '@tunesync/shared';
import { api } from '../api';
import tunesyncLogo from '../assets/tunesync-logo.svg';
import { AlertBanner, Button, Card, CardBody, FormField, Input } from './ui';

interface Props {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onAuthenticated: (status: AuthStatusDto) => void;
}

export function LoginScreen({ theme, onToggleTheme, onAuthenticated }: Props) {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.login({ password, rememberMe });
      setPassword('');
      onAuthenticated(res.status);
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败，请检查访问密码');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-zinc-950 flex flex-col items-center justify-center px-4 py-10 relative">
      <div className="absolute top-4 right-4">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          iconOnly
          onClick={onToggleTheme}
          aria-label="切换深浅色主题"
          title={theme === 'dark' ? '切换浅色模式' : '切换深色模式'}
        >
          {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </Button>
      </div>

      <div className="w-full max-w-[380px] space-y-6">
        <div className="flex flex-col items-center text-center space-y-3">
          <img
            src={tunesyncLogo}
            alt="Tunesync"
            className="size-12 rounded-2xl shadow-sm select-none"
            draggable={false}
          />
          <div className="space-y-1">
            <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
              Tunesync 访问验证
            </h1>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              当前实例已开启密码安全保护，请输入访问密码继续
            </p>
          </div>
        </div>

        <Card className="shadow-sm">
          <CardBody>
            <form onSubmit={handleSubmit} className="space-y-4">
              <FormField label="访问密码" htmlFor="login-password">
                <div className="relative">
                  <Input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoFocus
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="输入实例访问密码..."
                    className="pr-9"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? '隐藏密码' : '显示密码'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:text-zinc-500 dark:hover:text-zinc-300 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </FormField>

              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-zinc-400 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500"
                />
                <span>在此设备上保持登录 30 天（HttpOnly 加密会话）</span>
              </label>

              {error && <AlertBanner tone="error" title="验证未通过" description={error} />}

              <Button
                type="submit"
                variant="primary"
                className="w-full justify-center"
                loading={submitting}
                disabled={!password}
              >
                {!submitting && <Lock className="size-3.5" />}
                {submitting ? '验证中...' : '解锁进入'}
              </Button>
            </form>
          </CardBody>
        </Card>

        <p className="text-center text-[11px] text-slate-400 dark:text-zinc-500 leading-relaxed">
          所有音乐平台凭证均经本地 AES-256-GCM 加密保存。
          <br />
          如忘记密码，可通过环境变量 <span className="font-mono">TUNESYNC_PASSWORD</span> 重置。
        </p>
      </div>
    </div>
  );
}
