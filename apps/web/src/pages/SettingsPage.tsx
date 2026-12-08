import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Bell, Bot, Check, Cpu, RefreshCw, Send, Sparkles, Webhook } from 'lucide-react';
import type {
  AiProviderMode,
  AiSettings,
  NotificationProvider,
  NotificationSettings,
} from '@tunesync/shared';
import { api } from '../api';
import {
  AlertBanner,
  Button,
  Card,
  CardBody,
  CardFooter,
  CardHeader,
  FormField,
  Input,
  PageHeader,
  Select,
  cn,
} from '../components/ui';

interface Props {
  initialSettings: AiSettings | null;
  initialNotificationSettings: NotificationSettings | null;
  onSaved: (saved: AiSettings) => void;
  onNotificationSaved: (saved: NotificationSettings) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const MODE_OPTIONS: Array<{
  mode: AiProviderMode;
  title: string;
  icon: typeof Cpu;
  description: ReactNode;
}> = [
  {
    mode: 'disabled',
    title: '关闭 AI',
    icon: Cpu,
    description: '纯规则模式：仅使用 ISRC + 边界正则 + 歌手别名库，零外部调用。',
  },
  {
    mode: 'ollama',
    title: '本地小模型 Ollama',
    icon: Bot,
    description: (
      <>
        免费、离线隐私；推荐{' '}
        <span className="font-mono text-slate-700 dark:text-zinc-200">qwen2.5:3b</span> 或{' '}
        <span className="font-mono text-slate-700 dark:text-zinc-200">qwen2.5:7b</span>。
      </>
    ),
  },
  {
    mode: 'openai_compatible',
    title: 'OpenAI 兼容 API',
    icon: Sparkles,
    description: '支持 OpenAI、Gemini、DeepSeek 等任意兼容接口。',
  },
];

const NOTIF_PROVIDERS: Array<{
  provider: NotificationProvider;
  title: string;
  icon: typeof Bell;
  description: string;
}> = [
  {
    provider: 'webhook',
    title: '通用 Webhook',
    icon: Webhook,
    description: '自动适配飞书、钉钉、Discord、Slack 及自定义 JSON Webhook。',
  },
  {
    provider: 'telegram',
    title: 'Telegram Bot',
    icon: Send,
    description: '通过自建 Telegram 机器人即时推送同步汇总与异常告警。',
  },
  {
    provider: 'bark',
    title: 'Bark (iOS)',
    icon: Bell,
    description: '轻量级 iOS 推送通知，支持官方服务器或自建 Bark 节点。',
  },
];

const DEFAULT_NOTIF: NotificationSettings = {
  enabled: false,
  provider: 'webhook',
  webhookUrl: '',
  telegramBotToken: '',
  telegramChatId: '',
  hasTelegramBotToken: false,
  barkUrl: '',
  onSyncFinished: true,
  onlyNotifyWhenChanged: true,
  onAuthExpired: true,
  onSyncError: true,
};

export function SettingsPage({
  initialSettings,
  initialNotificationSettings,
  onSaved,
  onNotificationSaved,
  onNotify,
}: Props) {
  // AI Settings State
  const [loaded, setLoaded] = useState(Boolean(initialSettings));
  const [dirty, setDirty] = useState(false);
  const [settings, setSettings] = useState<AiSettings>(() =>
    initialSettings
      ? { ...initialSettings, apiKey: '' }
      : {
          mode: 'disabled',
          baseUrl: 'http://127.0.0.1:11434/v1',
          model: 'qwen2.5:3b',
          apiKey: '',
          hasApiKey: false,
        },
  );
  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const [discovering, setDiscovering] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  // Notification Settings State
  const [notifLoaded, setNotifLoaded] = useState(Boolean(initialNotificationSettings));
  const [notifDirty, setNotifDirty] = useState(false);
  const [notif, setNotif] = useState<NotificationSettings>(() =>
    initialNotificationSettings
      ? { ...DEFAULT_NOTIF, ...initialNotificationSettings, telegramBotToken: '' }
      : DEFAULT_NOTIF,
  );
  const [savingNotif, setSavingNotif] = useState(false);
  const [testingNotif, setTestingNotif] = useState(false);
  const [notifTestResult, setNotifTestResult] = useState<{ ok: boolean; message: string } | null>(
    null,
  );

  useEffect(() => {
    if (initialSettings && !dirty) {
      setSettings({ ...initialSettings, apiKey: '' });
      setLoaded(true);
    }
  }, [initialSettings, dirty]);

  useEffect(() => {
    if (initialSettings) return;
    let active = true;
    api
      .getAiSettings()
      .then((s) => {
        if (!active) return;
        setSettings({ ...s, apiKey: '' });
        onSaved(s);
        setLoaded(true);
      })
      .catch(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [initialSettings, onSaved]);

  useEffect(() => {
    if (initialNotificationSettings && !notifDirty) {
      setNotif({ ...DEFAULT_NOTIF, ...initialNotificationSettings, telegramBotToken: '' });
      setNotifLoaded(true);
    }
  }, [initialNotificationSettings, notifDirty]);

  useEffect(() => {
    if (initialNotificationSettings) return;
    let active = true;
    api
      .getNotificationSettings()
      .then((s) => {
        if (!active) return;
        setNotif({ ...DEFAULT_NOTIF, ...s, telegramBotToken: '' });
        onNotificationSaved(s);
        setNotifLoaded(true);
      })
      .catch(() => {
        if (active) setNotifLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [initialNotificationSettings, onNotificationSaved]);

  const selectMode = (mode: AiProviderMode) => {
    setDirty(true);
    setTestResult(null);
    if (mode === 'ollama') {
      setSettings((s) => ({
        ...s,
        mode,
        baseUrl:
          s.baseUrl && s.baseUrl.includes('11434') ? s.baseUrl : 'http://127.0.0.1:11434/v1',
        model: s.model || 'qwen2.5:3b',
      }));
    } else if (mode === 'openai_compatible') {
      setSettings((s) => ({
        ...s,
        mode,
        baseUrl:
          s.baseUrl && !s.baseUrl.includes('11434')
            ? s.baseUrl
            : 'https://api.openai.com/v1',
        model: s.model === 'qwen2.5:3b' ? 'gpt-4o-mini' : s.model,
      }));
    } else {
      setSettings((s) => ({ ...s, mode }));
    }
  };

  const handleDiscoverOllama = async () => {
    setDiscovering(true);
    try {
      const { models } = await api.listOllamaModels(settings.baseUrl);
      setOllamaModels(models);
      if (models.length > 0 && !models.includes(settings.model)) {
        setDirty(true);
        setSettings((s) => ({ ...s, model: models[0]! }));
      }
      onNotify(
        models.length > 0
          ? `发现 ${models.length} 个本机 Ollama 模型`
          : 'Ollama 已连接，但尚未拉取模型',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setDiscovering(false);
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const saved = await api.saveAiSettings(settings);
      setSettings({ ...saved, apiKey: '' });
      setDirty(false);
      onSaved(saved);
      onNotify('AI 鉴别引擎设置已保存');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api.testAiSettings(settings);
      setTestResult({ ok: res.ok, message: res.message });
    } catch (err) {
      setTestResult({ ok: false, message: err instanceof Error ? err.message : String(err) });
    } finally {
      setTesting(false);
    }
  };

  const handleSaveNotif = async (e: FormEvent) => {
    e.preventDefault();
    setSavingNotif(true);
    try {
      const saved = await api.saveNotificationSettings(notif);
      setNotif({ ...DEFAULT_NOTIF, ...saved, telegramBotToken: '' });
      setNotifDirty(false);
      onNotificationSaved(saved);
      onNotify('消息通知设置已保存');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingNotif(false);
    }
  };

  const handleTestNotif = async () => {
    setTestingNotif(true);
    setNotifTestResult(null);
    try {
      const res = await api.testNotificationSettings(notif);
      setNotifTestResult({ ok: res.ok, message: res.message });
    } catch (err) {
      setNotifTestResult({
        ok: false,
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTestingNotif(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI 与设置"
        description="配置离线/云端 AI 曲目鉴别模型，以及后台同步完成、异常与账号凭证过期的消息通知通道。"
      />

      <div className="max-w-3xl space-y-6">
        {/* Card 1: Pluggable AI Engine */}
        <form onSubmit={handleSave}>
          <Card>
            <CardHeader
              title="AI 曲目翻译与 Live / Studio 鉴别引擎"
              description="仅在 ISRC 与本地规则无法高置信度决断时按需触发，且判别结果永久缓存。"
            />

            <CardBody className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {MODE_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = loaded && settings.mode === opt.mode;

                  return (
                    <button
                      key={opt.mode}
                      type="button"
                      aria-pressed={active}
                      onClick={() => selectMode(opt.mode)}
                      className={cn(
                        'p-4 rounded-xl border text-left flex flex-col gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40',
                        active
                          ? 'border-blue-500 dark:border-blue-400 bg-blue-50/50 dark:bg-blue-950/30 ring-1 ring-blue-500/30'
                          : 'border-slate-200 dark:border-zinc-800 bg-slate-50/60 dark:bg-zinc-950/50 hover:bg-slate-50 dark:hover:bg-zinc-800/50 hover:border-slate-300 dark:hover:border-zinc-700',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2 w-full">
                        <span
                          className={cn(
                            'size-8 rounded-lg inline-grid place-items-center shrink-0',
                            active
                              ? 'bg-blue-100 dark:bg-blue-950/70 text-blue-600 dark:text-blue-400'
                              : 'bg-slate-200/70 dark:bg-zinc-800 text-slate-600 dark:text-zinc-400',
                          )}
                        >
                          <Icon className="size-4" />
                        </span>

                        <span
                          className={cn(
                            'size-4 rounded-full border inline-grid place-items-center shrink-0',
                            active
                              ? 'border-blue-600 dark:border-blue-500 bg-blue-600 dark:bg-blue-500 text-white'
                              : 'border-slate-300 dark:border-zinc-600 bg-white dark:bg-zinc-900',
                          )}
                          aria-hidden="true"
                        >
                          {active && <Check className="size-2.5" />}
                        </span>
                      </div>

                      <div className="space-y-1">
                        <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                          {opt.title}
                        </div>
                        <div className="text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
                          {opt.description}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {loaded && settings.mode !== 'disabled' && (
                <div className="space-y-4 pt-5 border-t border-slate-200 dark:border-zinc-800">
                  <FormField
                    label="API Base URL"
                    htmlFor="ai-base-url"
                    help={
                      settings.mode === 'ollama'
                        ? '本机运行填 http://127.0.0.1:11434/v1；Docker 部署填 http://host.docker.internal:11434/v1。'
                        : '填写兼容 OpenAI Chat Completions 协议的基础地址。'
                    }
                  >
                    <Input
                      id="ai-base-url"
                      mono
                      value={settings.baseUrl}
                      onChange={(e) => {
                        setDirty(true);
                        setSettings({ ...settings, baseUrl: e.target.value });
                      }}
                      required
                      placeholder={
                        settings.mode === 'ollama'
                          ? 'http://127.0.0.1:11434/v1'
                          : 'https://api.openai.com/v1'
                      }
                    />
                  </FormField>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <FormField
                      label="模型名称 (Model)"
                      htmlFor="ai-model"
                      action={
                        settings.mode === 'ollama' ? (
                          <Button
                            variant="ghost"
                            size="xs"
                            loading={discovering}
                            onClick={handleDiscoverOllama}
                            className="text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300"
                          >
                            {!discovering && <RefreshCw className="size-3" />}
                            拉取本机模型列表
                          </Button>
                        ) : undefined
                      }
                    >
                      {ollamaModels.length > 0 && settings.mode === 'ollama' ? (
                        <Select
                          id="ai-model"
                          mono
                          value={settings.model}
                          onChange={(e) => {
                            setDirty(true);
                            setSettings({ ...settings, model: e.target.value });
                          }}
                        >
                          {ollamaModels.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </Select>
                      ) : (
                        <Input
                          id="ai-model"
                          mono
                          value={settings.model}
                          onChange={(e) => {
                            setDirty(true);
                            setSettings({ ...settings, model: e.target.value });
                          }}
                          required
                          placeholder={settings.mode === 'ollama' ? 'qwen2.5:3b' : 'gpt-4o-mini'}
                        />
                      )}
                    </FormField>

                    {settings.mode === 'openai_compatible' && (
                      <FormField
                        label="API Key"
                        htmlFor="ai-api-key"
                        help={
                          settings.hasApiKey
                            ? '已加密保存，留空则保持不变。'
                            : '密钥仅在本地加密存储，不会上传至第三方。'
                        }
                      >
                        <Input
                          id="ai-api-key"
                          type="password"
                          mono
                          value={settings.apiKey ?? ''}
                          onChange={(e) => {
                            setDirty(true);
                            setSettings({ ...settings, apiKey: e.target.value });
                          }}
                          placeholder={settings.hasApiKey ? '••••••••••••' : 'sk-...'}
                        />
                      </FormField>
                    )}
                  </div>
                </div>
              )}

              {testResult && (
                <AlertBanner
                  tone={testResult.ok ? 'success' : 'error'}
                  title={testResult.ok ? '连接与判别测试通过' : '连接或判别测试失败'}
                  description={testResult.message}
                />
              )}
            </CardBody>

            <CardFooter>
              <Button variant="secondary" loading={testing} onClick={handleTest}>
                {testing ? '测试判别样本中...' : '实测翻译与 Live/Studio 鉴别'}
              </Button>
              <Button type="submit" variant="primary" loading={saving}>
                {saving ? '保存中...' : '保存 AI 设置'}
              </Button>
            </CardFooter>
          </Card>
        </form>

        {/* Card 2: Notification Push Settings */}
        <form onSubmit={handleSaveNotif}>
          <Card>
            <CardHeader
              title="消息通知推送"
              description="在后台同步完成、失败或平台 Cookie / Token 过期时主动推送提醒。"
              action={
                <button
                  type="button"
                  role="switch"
                  aria-checked={notifLoaded && notif.enabled}
                  onClick={() => {
                    setNotifDirty(true);
                    setNotif((prev) => ({ ...prev, enabled: !prev.enabled }));
                  }}
                  className={cn(
                    'inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-xs font-medium whitespace-nowrap',
                    notifLoaded && notif.enabled
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400'
                      : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-400',
                  )}
                >
                  <span
                    className={cn(
                      'size-1.5 rounded-full',
                      notifLoaded && notif.enabled
                        ? 'bg-emerald-500'
                        : 'bg-slate-400 dark:bg-zinc-500',
                    )}
                  />
                  {notifLoaded && notif.enabled ? '通知已启用' : '通知已关闭'}
                </button>
              }
            />

            <CardBody className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {NOTIF_PROVIDERS.map((opt) => {
                  const Icon = opt.icon;
                  const active = notifLoaded && notif.provider === opt.provider;
                  return (
                    <button
                      key={opt.provider}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setNotifDirty(true);
                        setNotifTestResult(null);
                        setNotif((prev) => ({ ...prev, provider: opt.provider }));
                      }}
                      className={cn(
                        'p-4 rounded-xl border text-left flex flex-col gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40',
                        active
                          ? 'border-blue-500 dark:border-blue-400 bg-blue-50/50 dark:bg-blue-950/30 ring-1 ring-blue-500/30'
                          : 'border-slate-200 dark:border-zinc-800 bg-slate-50/60 dark:bg-zinc-950/50 hover:bg-slate-50 dark:hover:bg-zinc-800/50 hover:border-slate-300 dark:hover:border-zinc-700',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2 w-full">
                        <span
                          className={cn(
                            'size-8 rounded-lg inline-grid place-items-center shrink-0',
                            active
                              ? 'bg-blue-100 dark:bg-blue-950/70 text-blue-600 dark:text-blue-400'
                              : 'bg-slate-200/70 dark:bg-zinc-800 text-slate-600 dark:text-zinc-400',
                          )}
                        >
                          <Icon className="size-4" />
                        </span>
                        <span
                          className={cn(
                            'size-4 rounded-full border inline-grid place-items-center shrink-0',
                            active
                              ? 'border-blue-600 dark:border-blue-500 bg-blue-600 dark:bg-blue-500 text-white'
                              : 'border-slate-300 dark:border-zinc-600 bg-white dark:bg-zinc-900',
                          )}
                        >
                          {active && <Check className="size-2.5" />}
                        </span>
                      </div>
                      <div className="space-y-1">
                        <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                          {opt.title}
                        </div>
                        <div className="text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
                          {opt.description}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {notifLoaded && notif.provider === 'webhook' && (
                <FormField
                  label="Webhook URL"
                  htmlFor="notif-webhook-url"
                  help="支持飞书、钉钉、Discord、Slack 机器人地址或任意 POST JSON 接收端。"
                >
                  <Input
                    id="notif-webhook-url"
                    mono
                    value={notif.webhookUrl ?? ''}
                    onChange={(e) => {
                      setNotifDirty(true);
                      setNotif({ ...notif, webhookUrl: e.target.value });
                    }}
                    placeholder="https://open.feishu.cn/open-apis/bot/v2/hook/..."
                  />
                </FormField>
              )}

              {notifLoaded && notif.provider === 'telegram' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <FormField
                    label="Bot Token"
                    htmlFor="notif-tg-token"
                    help={notif.hasTelegramBotToken ? '已加密保存，留空则保持不变。' : '通过 @BotFather 获取。'}
                  >
                    <Input
                      id="notif-tg-token"
                      type="password"
                      mono
                      value={notif.telegramBotToken ?? ''}
                      onChange={(e) => {
                        setNotifDirty(true);
                        setNotif({ ...notif, telegramBotToken: e.target.value });
                      }}
                      placeholder={notif.hasTelegramBotToken ? '••••••••••••' : '123456:ABC-DEF...'}
                    />
                  </FormField>
                  <FormField
                    label="Chat ID"
                    htmlFor="notif-tg-chat"
                    help="个人或群组的数字 Chat ID。"
                  >
                    <Input
                      id="notif-tg-chat"
                      mono
                      value={notif.telegramChatId ?? ''}
                      onChange={(e) => {
                        setNotifDirty(true);
                        setNotif({ ...notif, telegramChatId: e.target.value });
                      }}
                      placeholder="123456789"
                    />
                  </FormField>
                </div>
              )}

              {notifLoaded && notif.provider === 'bark' && (
                <FormField
                  label="Bark 推送 URL"
                  htmlFor="notif-bark-url"
                  help="填写包含 Device Key 的完整推送地址。"
                >
                  <Input
                    id="notif-bark-url"
                    mono
                    value={notif.barkUrl ?? ''}
                    onChange={(e) => {
                      setNotifDirty(true);
                      setNotif({ ...notif, barkUrl: e.target.value });
                    }}
                    placeholder="https://api.day.app/YOUR_DEVICE_KEY"
                  />
                </FormField>
              )}

              {/* Trigger Events */}
              <div className="pt-4 border-t border-slate-200 dark:border-zinc-800 space-y-2.5">
                <div className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                  推送触发时机
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-slate-600 dark:text-zinc-300">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={notif.onSyncFinished}
                      onChange={(e) => {
                        setNotifDirty(true);
                        setNotif({ ...notif, onSyncFinished: e.target.checked });
                      }}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    同步完成时发送汇总
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={notif.onlyNotifyWhenChanged}
                      onChange={(e) => {
                        setNotifDirty(true);
                        setNotif({ ...notif, onlyNotifyWhenChanged: e.target.checked });
                      }}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    仅在有新增/移除/待审时通知（避免刷屏）
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={notif.onAuthExpired}
                      onChange={(e) => {
                        setNotifDirty(true);
                        setNotif({ ...notif, onAuthExpired: e.target.checked });
                      }}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    账号 Cookie / Token 过期时告警
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={notif.onSyncError}
                      onChange={(e) => {
                        setNotifDirty(true);
                        setNotif({ ...notif, onSyncError: e.target.checked });
                      }}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    同步任务失败时告警
                  </label>
                </div>
              </div>

              {notifTestResult && (
                <AlertBanner
                  tone={notifTestResult.ok ? 'success' : 'error'}
                  title={notifTestResult.ok ? '测试通知已发送' : '测试通知发送失败'}
                  description={notifTestResult.message}
                />
              )}
            </CardBody>

            <CardFooter>
              <Button variant="secondary" loading={testingNotif} onClick={handleTestNotif}>
                {testingNotif ? '发送中...' : '发送测试通知'}
              </Button>
              <Button type="submit" variant="primary" loading={savingNotif}>
                {savingNotif ? '保存中...' : '保存通知设置'}
              </Button>
            </CardFooter>
          </Card>
        </form>
      </div>
    </div>
  );
}
