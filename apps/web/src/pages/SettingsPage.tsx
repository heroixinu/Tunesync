import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  Bell,
  Bot,
  Check,
  Clock,
  Cpu,
  DatabaseBackup,
  Download,
  Eye,
  EyeOff,
  FileJson,
  KeyRound,
  Lock,
  LogOut,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Unlock,
  Upload,
  Webhook,
} from 'lucide-react';
import type {
  AiProviderMode,
  AiSettings,
  AuthStatusDto,
  BackupImportResultDto,
  MusicBrainzSettings,
  MusicBrainzTestResultDto,
  NotificationProvider,
  NotificationSettings,
  TunesyncBackupPayload,
  TunesyncEncryptedBackup,
} from '@tunesync/shared';
import musicBrainzSvg from '../assets/musicbrainz.svg';
import { api } from '../api';
import { AutoBackupSection } from '../components/AutoBackupSection';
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
  Pill,
  Select,
  Switch,
  cn,
} from '../components/ui';

interface Props {
  initialSettings: AiSettings | null;
  initialNotificationSettings: NotificationSettings | null;
  authStatus: AuthStatusDto | null;
  onAuthStatusChange: (status: AuthStatusDto) => void;
  onSaved: (saved: AiSettings) => void;
  onNotificationSaved: (saved: NotificationSettings) => void;
  onRefreshAll: () => Promise<void>;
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
  onMissingTracks: false,
  missingTrackWebhookUrl: '',
};

const DEFAULT_MUSICBRAINZ: MusicBrainzSettings = {
  enabled: false,
  enrichMissingIsrc: true,
  assistVersionClassification: true,
};

type SettingsTab = 'ai' | 'notifications' | 'security' | 'backup' | 'auto-backup';

const SETTINGS_TAB_STORAGE_KEY = 'tunesync_settings_tab';

export function SettingsPage({
  initialSettings,
  initialNotificationSettings,
  authStatus,
  onAuthStatusChange,
  onSaved,
  onNotificationSaved,
  onRefreshAll,
  onNotify,
}: Props) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(() => {
    if (typeof window === 'undefined') return 'ai';
    const saved = window.sessionStorage.getItem(SETTINGS_TAB_STORAGE_KEY);
    if (
      saved === 'ai' ||
      saved === 'notifications' ||
      saved === 'security' ||
      saved === 'backup' ||
      saved === 'auto-backup'
    ) {
      return saved;
    }
    return 'ai';
  });

  const handleSelectTab = (tab: SettingsTab) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(SETTINGS_TAB_STORAGE_KEY, tab);
    }
  };

  // Password Security State
  const [secAction, setSecAction] = useState<'change' | 'disable'>('change');
  const [secCurrentPwd, setSecCurrentPwd] = useState('');
  const [secNewPwd, setSecNewPwd] = useState('');
  const [secConfirmPwd, setSecConfirmPwd] = useState('');
  const [savingSec, setSavingSec] = useState(false);
  const [loggingOutAll, setLoggingOutAll] = useState(false);

  // Backup & Import State
  const [exportIncludeCreds, setExportIncludeCreds] = useState(false);
  const [exportIncludeHistory, setExportIncludeHistory] = useState(false);
  const [exportEncrypt, setExportEncrypt] = useState(false);
  const [exportPassphrase, setExportPassphrase] = useState('');
  const [showExportPassphrase, setShowExportPassphrase] = useState(false);
  const [exportingBackup, setExportingBackup] = useState(false);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [pendingBackup, setPendingBackup] = useState<{
    fileName: string;
    payload: TunesyncBackupPayload;
  } | null>(null);
  const [pendingEncryptedBackup, setPendingEncryptedBackup] = useState<{
    fileName: string;
    envelope: TunesyncEncryptedBackup;
  } | null>(null);
  const [decryptPassphrase, setDecryptPassphrase] = useState('');
  const [showDecryptPassphrase, setShowDecryptPassphrase] = useState(false);
  const [decryptingBackup, setDecryptingBackup] = useState(false);
  const [decryptError, setDecryptError] = useState<string | null>(null);
  const [backupParseError, setBackupParseError] = useState<string | null>(null);
  const [importingBackup, setImportingBackup] = useState(false);
  const [importResult, setImportResult] = useState<BackupImportResultDto | null>(null);
  const [draggingFile, setDraggingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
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

  // MusicBrainz Open Metadata Settings State
  const [mbLoaded, setMbLoaded] = useState(false);
  const [mbSettings, setMbSettings] = useState<MusicBrainzSettings>(DEFAULT_MUSICBRAINZ);
  const [savingMb, setSavingMb] = useState(false);
  const [testingMb, setTestingMb] = useState(false);
  const [mbTestResult, setMbTestResult] = useState<MusicBrainzTestResultDto | null>(null);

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
  const [testingMissingWebhook, setTestingMissingWebhook] = useState(false);
  const [missingWebhookTestResult, setMissingWebhookTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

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

  useEffect(() => {
    let active = true;
    api
      .getMusicBrainzSettings()
      .then((s) => {
        if (!active) return;
        setMbSettings({ ...DEFAULT_MUSICBRAINZ, ...s });
        setMbLoaded(true);
      })
      .catch(() => {
        if (active) setMbLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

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

  const handleSaveMusicBrainz = async (e: FormEvent) => {
    e.preventDefault();
    setSavingMb(true);
    try {
      await api.saveMusicBrainzSettings(mbSettings);
      const refreshed = await api.getMusicBrainzSettings();
      setMbSettings({ ...DEFAULT_MUSICBRAINZ, ...refreshed });
      onNotify('MusicBrainz 开放元数据配置已保存');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingMb(false);
    }
  };

  const handleTestMusicBrainz = async () => {
    setTestingMb(true);
    setMbTestResult(null);
    try {
      const res = await api.testMusicBrainzSettings();
      setMbTestResult(res);
    } catch (err) {
      setMbTestResult({
        ok: false,
        latencyMs: 0,
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTestingMb(false);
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

  const handleTestMissingWebhook = async () => {
    setTestingMissingWebhook(true);
    setMissingWebhookTestResult(null);
    try {
      const res = await api.testMissingTrackWebhook(notif);
      setMissingWebhookTestResult({ ok: res.ok, message: res.message });
    } catch (err) {
      setMissingWebhookTestResult({
        ok: false,
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTestingMissingWebhook(false);
    }
  };

  const handleSelectBackupFile = async (file: File) => {
    setBackupParseError(null);
    setDecryptError(null);
    setImportResult(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      if (
        parsed &&
        parsed.format === 'tunesync-backup-encrypted' &&
        parsed.version === 1 &&
        parsed.algorithm === 'aes-256-gcm' &&
        typeof parsed.ciphertext === 'string' &&
        typeof parsed.salt === 'string' &&
        typeof parsed.iv === 'string' &&
        typeof parsed.authTag === 'string'
      ) {
        setPendingBackup(null);
        setPendingEncryptedBackup({
          fileName: file.name,
          envelope: parsed as unknown as TunesyncEncryptedBackup,
        });
        setDecryptPassphrase('');
        setShowDecryptPassphrase(false);
        return;
      }
      if (
        parsed &&
        parsed.format === 'tunesync-backup' &&
        parsed.version === 1 &&
        Array.isArray(parsed.accounts) &&
        Array.isArray(parsed.rules)
      ) {
        setPendingEncryptedBackup(null);
        setDecryptPassphrase('');
        setPendingBackup({
          fileName: file.name,
          payload: parsed as unknown as TunesyncBackupPayload,
        });
        return;
      }
      throw new Error('文件不是有效的 Tunesync v1 明文或加密备份格式');
    } catch (err) {
      setPendingBackup(null);
      setPendingEncryptedBackup(null);
      setBackupParseError(err instanceof Error ? err.message : '解析 JSON 文件失败');
    }
  };

  const handleDecryptPendingBackup = async () => {
    if (!pendingEncryptedBackup) return;
    if (!decryptPassphrase.trim()) {
      setDecryptError('请输入备份解密口令');
      return;
    }
    setDecryptingBackup(true);
    setDecryptError(null);
    try {
      const { payload } = await api.decryptBackup(
        pendingEncryptedBackup.envelope,
        decryptPassphrase,
      );
      setPendingBackup({
        fileName: pendingEncryptedBackup.fileName,
        payload,
      });
      setPendingEncryptedBackup(null);
      setDecryptPassphrase('');
      setShowDecryptPassphrase(false);
    } catch (err) {
      setDecryptError(err instanceof Error ? err.message : String(err));
    } finally {
      setDecryptingBackup(false);
    }
  };

  const settingsTabs: Array<{
    id: SettingsTab;
    label: string;
    icon: typeof Sparkles;
    dotTone?: 'blue' | 'emerald';
  }> = [
    {
      id: 'ai',
      label: 'AI 与元数据',
      icon: Sparkles,
      dotTone:
        (loaded && settings.mode !== 'disabled') || (mbLoaded && mbSettings.enabled)
          ? 'blue'
          : undefined,
    },
    {
      id: 'notifications',
      label: '消息通知',
      icon: Bell,
      dotTone: notifLoaded && notif.enabled ? 'emerald' : undefined,
    },
    {
      id: 'security',
      label: '访问安全',
      icon: ShieldCheck,
      dotTone: authStatus?.enabled ? 'emerald' : undefined,
    },
    {
      id: 'backup',
      label: '导入导出',
      icon: DatabaseBackup,
    },
    {
      id: 'auto-backup',
      label: '定时备份',
      icon: Clock,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="系统设置"
        description="集中管理 AI 曲目鉴别模型、消息通知、公有云访问安全、手动备份迁移与定时自动归档。"
      />

      {/* Settings Navigation Tabs */}
      <div className="max-w-3xl">
        <div
          role="tablist"
          aria-label="系统设置分类"
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 w-full sm:w-auto"
        >
          {settingsTabs.map((tab) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => handleSelectTab(tab.id)}
                className={cn(
                  'flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg text-[13px] font-medium transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40',
                  selected
                    ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs ring-1 ring-slate-200/80 dark:ring-zinc-700'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200 hover:bg-white/60 dark:hover:bg-zinc-800/50',
                )}
              >
                <Icon
                  className={cn(
                    'size-4 shrink-0',
                    selected
                      ? 'text-blue-600 dark:text-blue-400'
                      : 'text-slate-400 dark:text-zinc-500',
                  )}
                />
                <span>{tab.label}</span>
                {tab.dotTone && (
                  <span
                    className={cn(
                      'size-1.5 rounded-full shrink-0',
                      tab.dotTone === 'emerald'
                        ? 'bg-emerald-500 dark:bg-emerald-400'
                        : 'bg-blue-500 dark:bg-blue-400',
                    )}
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="max-w-3xl space-y-6">
        {/* Tab 1: Pluggable AI Engine & Open Metadata */}
        {activeTab === 'ai' && (
          <div className="space-y-6">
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

          <form onSubmit={handleSaveMusicBrainz}>
            <Card>
              <CardHeader
                icon={
                  <img
                    src={musicBrainzSvg}
                    alt="MusicBrainz"
                    draggable={false}
                    className="size-5 object-contain select-none"
                  />
                }
                title="MusicBrainz 开放元数据增强"
                description="对接免费开源的 MusicBrainz WS/2 数据库，无需 API Key，自动限速 1 次/秒"
                action={
                  <Pill tone={mbLoaded && mbSettings.enabled ? 'success' : 'neutral'}>
                    {mbLoaded && mbSettings.enabled ? '已启用' : '未启用'}
                  </Pill>
                }
              />

              <CardBody className="space-y-4">
                <div className="divide-y divide-slate-200 dark:divide-zinc-800 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/40 dark:bg-zinc-950/30">
                  <div className="p-3.5 sm:px-4 flex items-center justify-between gap-4">
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-[13px] font-medium text-slate-900 dark:text-zinc-100">
                        启用 MusicBrainz 元数据增强
                      </div>
                      <p className="text-xs text-slate-500 dark:text-zinc-400">
                        开启后可在歌单导入匹配与同步流程中自动查询开源录音元数据，查询结果将在本地缓存以减少重复请求。
                      </p>
                    </div>
                    <Switch
                      checked={mbLoaded && mbSettings.enabled}
                      disabled={!mbLoaded}
                      ariaLabel="启用 MusicBrainz 元数据增强"
                      onChange={(nextEnabled) =>
                        setMbSettings((prev) => ({ ...prev, enabled: nextEnabled }))
                      }
                    />
                  </div>

                  <div
                    className={cn(
                      'p-3.5 sm:px-4 flex items-center justify-between gap-4 transition-opacity',
                      (!mbLoaded || !mbSettings.enabled) && 'opacity-55',
                    )}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-[13px] font-medium text-slate-900 dark:text-zinc-100">
                        自动补全缺失 ISRC
                      </div>
                      <p className="text-xs text-slate-500 dark:text-zinc-400">
                        对缺少 ISRC 编码的来源曲目（如 Discogs 实体唱片或纯文本歌单）自动检索补全，显著提升跨平台精确匹配率。
                      </p>
                    </div>
                    <Switch
                      checked={mbLoaded && mbSettings.enrichMissingIsrc}
                      disabled={!mbLoaded || !mbSettings.enabled}
                      ariaLabel="自动补全缺失 ISRC"
                      onChange={(next) =>
                        setMbSettings((prev) => ({ ...prev, enrichMissingIsrc: next }))
                      }
                    />
                  </div>

                  <div
                    className={cn(
                      'p-3.5 sm:px-4 flex items-center justify-between gap-4 transition-opacity',
                      (!mbLoaded || !mbSettings.enabled) && 'opacity-55',
                    )}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-[13px] font-medium text-slate-900 dark:text-zinc-100">
                        辅助鉴别录音室 / 现场版本
                      </div>
                      <p className="text-xs text-slate-500 dark:text-zinc-400">
                        当本地规则置信度不足时，结合 MusicBrainz 录音标签与发行类型辅助区分 Studio / Live / Acoustic / Remix 版本。
                      </p>
                    </div>
                    <Switch
                      checked={mbLoaded && mbSettings.assistVersionClassification}
                      disabled={!mbLoaded || !mbSettings.enabled}
                      ariaLabel="辅助鉴别录音室 / 现场版本"
                      onChange={(next) =>
                        setMbSettings((prev) => ({ ...prev, assistVersionClassification: next }))
                      }
                    />
                  </div>
                </div>

                {mbTestResult && (
                  <AlertBanner
                    tone={mbTestResult.ok ? 'success' : 'error'}
                    title={mbTestResult.ok ? 'MusicBrainz 连接测试通过' : 'MusicBrainz 连接测试失败'}
                    description={mbTestResult.message}
                  >
                    {(mbTestResult.latencyMs > 0 || mbTestResult.sampleMbid) && (
                      <div className="mt-1.5 flex items-center gap-2 flex-wrap text-[11.5px] text-slate-600 dark:text-zinc-300">
                        {mbTestResult.latencyMs > 0 && (
                          <Pill tone="neutral" mono>
                            延迟 {mbTestResult.latencyMs} ms
                          </Pill>
                        )}
                        {mbTestResult.sampleMbid && (
                          <span className="inline-flex items-center gap-1 font-mono text-[11px] px-2 py-0.5 rounded-md bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200">
                            样本 MBID: {mbTestResult.sampleMbid}
                          </span>
                        )}
                      </div>
                    )}
                  </AlertBanner>
                )}
              </CardBody>

              <CardFooter>
                <Button
                  variant="secondary"
                  loading={testingMb}
                  onClick={() => void handleTestMusicBrainz()}
                >
                  {testingMb ? '正在测试连接...' : '测试连接'}
                </Button>
                <Button type="submit" variant="primary" loading={savingMb} disabled={!mbLoaded}>
                  {savingMb ? '保存中...' : '保存配置'}
                </Button>
              </CardFooter>
            </Card>
          </form>
          </div>
        )}

        {/* Tab 2: Notification Push Settings */}
        {activeTab === 'notifications' && (
          <form onSubmit={handleSaveNotif}>
          <Card>
            <CardHeader
              title="消息通知推送"
              description="在后台同步完成、失败或平台 Cookie / Token 过期时主动推送提醒。"
              action={
                <Switch
                  checked={notifLoaded && notif.enabled}
                  disabled={!notifLoaded}
                  label={notifLoaded && notif.enabled ? '已启用' : '已关闭'}
                  ariaLabel="启用或关闭消息通知推送"
                  onChange={(nextEnabled) => {
                    setNotifDirty(true);
                    setNotif((prev) => ({ ...prev, enabled: nextEnabled }));
                  }}
                />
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

              {/* Missing Tracks Automation Webhook (Lossless Local Library Loop) */}
              <div className="pt-4 border-t border-slate-200 dark:border-zinc-800 space-y-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs font-medium text-slate-800 dark:text-zinc-200">
                      缺失曲目自动化 Webhook（配合本地无损曲库）
                    </div>
                    <div className="text-[11.5px] text-slate-500 dark:text-zinc-400">
                      同步发现目标平台缺失曲目时发送提醒 / 触发 Webhook
                    </div>
                  </div>
                  <Switch
                    checked={notifLoaded && Boolean(notif.onMissingTracks)}
                    disabled={!notifLoaded}
                    ariaLabel="同步发现目标平台缺失曲目时发送提醒或触发 Webhook"
                    onChange={(next) => {
                      setNotifDirty(true);
                      setMissingWebhookTestResult(null);
                      setNotif((prev) => ({ ...prev, onMissingTracks: next }));
                    }}
                  />
                </div>

                <FormField
                  label="专用缺曲 Webhook 地址（可选）"
                  htmlFor="notif-missing-webhook-url"
                  action={
                    <Button
                      type="button"
                      variant="secondary"
                      size="xs"
                      loading={testingMissingWebhook}
                      onClick={handleTestMissingWebhook}
                    >
                      {!testingMissingWebhook && <Webhook className="size-3" />}
                      {testingMissingWebhook ? '测试中...' : '测试缺曲 Webhook'}
                    </Button>
                  }
                  help="留空时仅沿用上方通知渠道；填写后每次出现新缺失曲目将直接 POST 结构化 JSON 至该地址。"
                >
                  <Input
                    id="notif-missing-webhook-url"
                    mono
                    value={notif.missingTrackWebhookUrl ?? ''}
                    onChange={(e) => {
                      setNotifDirty(true);
                      setMissingWebhookTestResult(null);
                      setNotif({ ...notif, missingTrackWebhookUrl: e.target.value });
                    }}
                    placeholder="https://n8n.example.com/webhook/tunesync-missing"
                  />
                </FormField>

                {missingWebhookTestResult && (
                  <AlertBanner
                    tone={missingWebhookTestResult.ok ? 'success' : 'error'}
                    title={
                      missingWebhookTestResult.ok
                        ? '缺曲 Webhook 测试已发送'
                        : '缺曲 Webhook 测试失败'
                    }
                    description={missingWebhookTestResult.message}
                  />
                )}

                <div className="rounded-xl border border-blue-200/70 dark:border-blue-900/60 bg-blue-50/50 dark:bg-blue-950/25 px-3.5 py-3 text-xs leading-relaxed text-slate-600 dark:text-zinc-300 space-y-1.5">
                  <div className="font-medium text-slate-800 dark:text-zinc-100">
                    无损曲库闭环工作流说明
                  </div>
                  <p>
                    1. 当同步至 Navidrome / Jellyfin / Plex 命中缺失曲目（
                    <code className="font-mono text-[11px] px-1 py-0.5 rounded bg-white/80 dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-700 text-blue-700 dark:text-blue-300">
                      NOT_FOUND
                    </code>
                    ）时，Tunesync 会向专用 Webhook 推送结构化的{' '}
                    <code className="font-mono text-[11px] px-1 py-0.5 rounded bg-white/80 dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-700 text-blue-700 dark:text-blue-300">
                      tunesync.tracks_missing
                    </code>{' '}
                    JSON 清单（含歌名、歌手、专辑、时长与 ISRC）。
                  </p>
                  <p>
                    2. 外部工具（如 n8n / Home Assistant / 自建脚本）将无损音频入库后，调用{' '}
                    <code className="font-mono text-[11px] px-1 py-0.5 rounded bg-white/80 dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-700 text-slate-800 dark:text-zinc-200">
                      POST /api/accounts/&lt;账号ID&gt;/retry-not-found
                    </code>{' '}
                    （或在账号页点击「扫库并回补缺曲」），即可立即触发媒体库扫描并将新入库曲目自动回补进歌单。
                  </p>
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
        )}

        {/* Tab 3: Access Password & Public Cloud Security Card */}
        {activeTab === 'security' && (
          <Card>
          <CardHeader
            title="访问密码与公有云安全"
            description="部署在公有云 VPS、Docker 或公网反向代理时，开启访问密码以保护你的音乐账号凭证、歌单与同步接口。"
            action={
              authStatus?.enabled ? (
                <Pill tone="success">
                  <ShieldCheck className="size-3" />
                  {authStatus.managedByEnv ? '环境变量强制保护' : '密码保护已开启'}
                </Pill>
              ) : (
                <Pill tone="warning">
                  <Lock className="size-3" />
                  未开启（仅建议本机访问）
                </Pill>
              )
            }
          />
          <CardBody className="space-y-5">
            {authStatus?.managedByEnv ? (
              <div className="space-y-3">
                <AlertBanner
                  tone="info"
                  title="当前由环境变量 TUNESYNC_PASSWORD 强制管理"
                  description="服务端已通过启动环境变量开启全局访问密码保护，所有 API 与实时日志流均需通过 HttpOnly 加密会话验证。如需修改或关闭，请调整环境变量后重启服务。"
                />
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    loading={loggingOutAll}
                    onClick={async () => {
                      if (!confirm('确定使所有设备的登录会话立即失效吗？（当前浏览器也将退回登录页）')) {
                        return;
                      }
                      setLoggingOutAll(true);
                      try {
                        await api.logoutAll();
                        onAuthStatusChange({
                          ...authStatus,
                          authenticated: false,
                        });
                      } catch (err) {
                        onNotify(err instanceof Error ? err.message : String(err), true);
                      } finally {
                        setLoggingOutAll(false);
                      }
                    }}
                  >
                    {!loggingOutAll && <LogOut className="size-3.5" />}
                    退出所有已登录设备
                  </Button>
                </div>
              </div>
            ) : !authStatus?.enabled ? (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (secNewPwd.trim().length < 6) {
                    onNotify('访问密码至少需要 6 位字符', true);
                    return;
                  }
                  if (secNewPwd !== secConfirmPwd) {
                    onNotify('两次输入的新密码不一致', true);
                    return;
                  }
                  setSavingSec(true);
                  try {
                    const res = await api.configureAuth({
                      action: 'enable',
                      newPassword: secNewPwd.trim(),
                    });
                    setSecNewPwd('');
                    setSecConfirmPwd('');
                    onAuthStatusChange(res.status);
                    onNotify(res.message);
                  } catch (err) {
                    onNotify(err instanceof Error ? err.message : String(err), true);
                  } finally {
                    setSavingSec(false);
                  }
                }}
                className="space-y-4"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField
                    label="设置访问密码"
                    htmlFor="sec-enable-pwd"
                    help="至少 6 位，使用 scrypt 不可逆加盐哈希加密保存。"
                  >
                    <Input
                      id="sec-enable-pwd"
                      type="password"
                      autoComplete="new-password"
                      value={secNewPwd}
                      onChange={(e) => setSecNewPwd(e.target.value)}
                      placeholder="输入高强度访问密码..."
                      required
                    />
                  </FormField>
                  <FormField label="确认访问密码" htmlFor="sec-enable-confirm">
                    <Input
                      id="sec-enable-confirm"
                      type="password"
                      autoComplete="new-password"
                      value={secConfirmPwd}
                      onChange={(e) => setSecConfirmPwd(e.target.value)}
                      placeholder="再次输入以确认..."
                      required
                    />
                  </FormField>
                </div>
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <span className="text-[11.5px] text-slate-500 dark:text-zinc-400">
                    开启后当前浏览器会自动保持登录，新访客必须通过密码验证才可访问界面与 API。
                  </span>
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    loading={savingSec}
                    disabled={!secNewPwd || !secConfirmPwd}
                  >
                    {!savingSec && <Lock className="size-3.5" />}
                    {savingSec ? '开启中...' : '开启访问密码保护'}
                  </Button>
                </div>
              </form>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="inline-flex rounded-lg border border-slate-200 dark:border-zinc-800 p-0.5 bg-slate-50 dark:bg-zinc-950">
                    <button
                      type="button"
                      onClick={() => setSecAction('change')}
                      className={cn(
                        'px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer',
                        secAction === 'change'
                          ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-2xs'
                          : 'text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200',
                      )}
                    >
                      修改访问密码
                    </button>
                    <button
                      type="button"
                      onClick={() => setSecAction('disable')}
                      className={cn(
                        'px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer',
                        secAction === 'disable'
                          ? 'bg-white dark:bg-zinc-800 text-rose-600 dark:text-rose-400 shadow-2xs'
                          : 'text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200',
                      )}
                    >
                      关闭密码保护
                    </button>
                  </div>

                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    loading={loggingOutAll}
                    onClick={async () => {
                      if (
                        !confirm(
                          '确定使所有已登录设备的会话立即失效吗？（包含当前浏览器，将退回登录页）',
                        )
                      ) {
                        return;
                      }
                      setLoggingOutAll(true);
                      try {
                        await api.logoutAll();
                        onAuthStatusChange({
                          ...authStatus,
                          authenticated: false,
                        });
                      } catch (err) {
                        onNotify(err instanceof Error ? err.message : String(err), true);
                      } finally {
                        setLoggingOutAll(false);
                      }
                    }}
                  >
                    {!loggingOutAll && <LogOut className="size-3" />}
                    退出全部设备
                  </Button>
                </div>

                {secAction === 'change' ? (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (secNewPwd.trim().length < 6) {
                        onNotify('新密码至少需要 6 位字符', true);
                        return;
                      }
                      if (secNewPwd !== secConfirmPwd) {
                        onNotify('两次输入的新密码不一致', true);
                        return;
                      }
                      setSavingSec(true);
                      try {
                        const res = await api.configureAuth({
                          action: 'change',
                          currentPassword: secCurrentPwd,
                          newPassword: secNewPwd.trim(),
                        });
                        setSecCurrentPwd('');
                        setSecNewPwd('');
                        setSecConfirmPwd('');
                        onAuthStatusChange(res.status);
                        onNotify(res.message);
                      } catch (err) {
                        onNotify(err instanceof Error ? err.message : String(err), true);
                      } finally {
                        setSavingSec(false);
                      }
                    }}
                    className="space-y-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <FormField label="当前密码" htmlFor="sec-cur-pwd">
                        <Input
                          id="sec-cur-pwd"
                          type="password"
                          autoComplete="current-password"
                          value={secCurrentPwd}
                          onChange={(e) => setSecCurrentPwd(e.target.value)}
                          placeholder="输入当前密码"
                          required
                        />
                      </FormField>
                      <FormField label="新密码（至少 6 位）" htmlFor="sec-new-pwd">
                        <Input
                          id="sec-new-pwd"
                          type="password"
                          autoComplete="new-password"
                          value={secNewPwd}
                          onChange={(e) => setSecNewPwd(e.target.value)}
                          placeholder="输入新密码"
                          required
                        />
                      </FormField>
                      <FormField label="确认新密码" htmlFor="sec-confirm-pwd">
                        <Input
                          id="sec-confirm-pwd"
                          type="password"
                          autoComplete="new-password"
                          value={secConfirmPwd}
                          onChange={(e) => setSecConfirmPwd(e.target.value)}
                          placeholder="再次输入新密码"
                          required
                        />
                      </FormField>
                    </div>
                    <div className="flex justify-end">
                      <Button
                        type="submit"
                        variant="primary"
                        size="sm"
                        loading={savingSec}
                        disabled={!secCurrentPwd || !secNewPwd || !secConfirmPwd}
                      >
                        {savingSec ? '更新中...' : '更新访问密码'}
                      </Button>
                    </div>
                  </form>
                ) : (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (
                        !confirm(
                          '确定关闭访问密码保护吗？如果当前服务暴露在公网，关闭后任何人均可直接访问。',
                        )
                      ) {
                        return;
                      }
                      setSavingSec(true);
                      try {
                        const res = await api.configureAuth({
                          action: 'disable',
                          currentPassword: secCurrentPwd,
                        });
                        setSecCurrentPwd('');
                        onAuthStatusChange(res.status);
                        onNotify(res.message);
                      } catch (err) {
                        onNotify(err instanceof Error ? err.message : String(err), true);
                      } finally {
                        setSavingSec(false);
                      }
                    }}
                    className="space-y-3"
                  >
                    <FormField
                      label="验证当前密码后关闭保护"
                      htmlFor="sec-disable-pwd"
                      help="仅建议在纯本地 127.0.0.1 或受信内网环境关闭。"
                    >
                      <div className="flex items-center gap-2.5">
                        <Input
                          id="sec-disable-pwd"
                          type="password"
                          autoComplete="current-password"
                          value={secCurrentPwd}
                          onChange={(e) => setSecCurrentPwd(e.target.value)}
                          placeholder="输入当前访问密码..."
                          required
                        />
                        <Button
                          type="submit"
                          variant="danger-soft"
                          size="sm"
                          loading={savingSec}
                          disabled={!secCurrentPwd}
                          className="shrink-0"
                        >
                          {savingSec ? '关闭中...' : '确认关闭保护'}
                        </Button>
                      </div>
                    </FormField>
                  </form>
                )}
              </div>
            )}

            {/* Public Cloud Deployment Tips */}
            <div className="rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-zinc-800 px-3.5 py-3 text-[11.5px] text-slate-600 dark:text-zinc-400 space-y-1.5 leading-relaxed">
              <div className="font-medium text-slate-700 dark:text-zinc-300">
                公有云 / VPS / Docker 部署安全建议
              </div>
              <ul className="list-disc pl-4 space-y-1">
                <li>
                  启动时可设置环境变量{' '}
                  <code className="font-mono text-slate-800 dark:text-zinc-200">
                    HOST=0.0.0.0 TUNESYNC_PASSWORD=你的强密码
                  </code>
                  ，首次启动即自动锁定公网访问（同时可作为忘记密码时的重置方式）。
                </li>
                <li>
                  建议前置 HTTPS 反向代理（Nginx / Caddy / Cloudflare Tunnel），系统会自动识别{' '}
                  <code className="font-mono text-slate-800 dark:text-zinc-200">
                    X-Forwarded-Proto: https
                  </code>{' '}
                  并为会话 Cookie 开启 <code className="font-mono">Secure</code> 标记。
                </li>
                <li>
                  已内置防爆破限流：单 IP 在 15 分钟内连续输错 8 次将自动临时锁定。
                </li>
              </ul>
            </div>
          </CardBody>
        </Card>
        )}

        {/* Tab 4: Manual Backup & Import Card */}
        {activeTab === 'backup' && (
          <Card>
          <CardHeader
            title="配置与映射数据备份 / 导入"
            description="一键导出账号配置、同步规则、曲目映射、歌单基准快照、待审队列及 AI/通知设置，支持跨设备迁移或本地灾难恢复。"
            action={
              <Pill tone="info">
                <DatabaseBackup className="size-3" />
                JSON v1
              </Pill>
            }
          />
          <CardBody className="space-y-6">
            {/* Export Section */}
            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60 p-4 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-[13.5px] font-medium text-slate-900 dark:text-zinc-100 flex items-center gap-2">
                    <Download className="size-4 text-blue-600 dark:text-blue-400" />
                    一键导出备份
                  </div>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">
                    导出标准 JSON 文件（跨机器导入时会自动使用目标设备的本地 AES-256-GCM 密钥重新加密）。
                  </p>
                </div>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  loading={exportingBackup}
                  onClick={async () => {
                    if (exportEncrypt && exportPassphrase.length < 6) {
                      onNotify('加密备份口令至少需要 6 位字符', true);
                      return;
                    }
                    setExportingBackup(true);
                    try {
                      const exported = exportEncrypt
                        ? await api.exportBackupEncrypted({
                            includeCredentials: exportIncludeCreds,
                            includeHistory: exportIncludeHistory,
                            passphrase: exportPassphrase,
                          })
                        : await api.exportBackup({
                            includeCredentials: exportIncludeCreds,
                            includeHistory: exportIncludeHistory,
                          });
                      const stamp = new Date(exported.exportedAt)
                        .toISOString()
                        .replace(/[-:]/g, '')
                        .replace(/\.\d+Z$/, '')
                        .replace('T', '-');
                      const isEncrypted = exported.format === 'tunesync-backup-encrypted';
                      const fileName = `tunesync-backup-${exportIncludeCreds ? 'full' : 'safe'}-${stamp}${isEncrypted ? '.enc' : ''}.json`;
                      const blob = new Blob([JSON.stringify(exported, null, 2)], {
                        type: 'application/json;charset=utf-8',
                      });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = fileName;
                      document.body.appendChild(a);
                      a.click();
                      a.remove();
                      URL.revokeObjectURL(url);
                      if (isEncrypted) {
                        const s = exported.summary;
                        const detail = s
                          ? `（${s.accounts} 个账号、${s.rules} 条规则、${s.mappings} 条映射，AES-256-GCM 已加密）`
                          : '（AES-256-GCM 已加密）';
                        onNotify(`已导出加密备份「${fileName}」${detail}`);
                      } else {
                        onNotify(
                          `已导出备份「${fileName}」（${exported.accounts.length} 个账号、${exported.rules.length} 条规则、${exported.mappings.length} 条映射）`,
                        );
                      }
                    } catch (err) {
                      onNotify(err instanceof Error ? err.message : String(err), true);
                    } finally {
                      setExportingBackup(false);
                    }
                  }}
                >
                  {!exportingBackup &&
                    (exportEncrypt ? <Lock className="size-3.5" /> : <Download className="size-3.5" />)}
                  {exportingBackup
                    ? '正在打包...'
                    : exportEncrypt
                      ? '导出加密备份 (.enc.json)'
                      : '一键导出 JSON 备份'}
                </Button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-200/80 dark:border-zinc-800 text-xs text-slate-600 dark:text-zinc-300">
                <label className="flex items-start gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={exportIncludeCreds}
                    onChange={(e) => setExportIncludeCreds(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500"
                  />
                  <span>
                    <span className="font-medium text-slate-800 dark:text-zinc-200">
                      包含账号登录凭证与 API Key
                    </span>
                    <span className="block text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                      默认关闭（脱敏导出）；整机/NAS 迁移时可勾选实现免重新登录。
                    </span>
                  </span>
                </label>
                <label className="flex items-start gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={exportIncludeHistory}
                    onChange={(e) => setExportIncludeHistory(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500"
                  />
                  <span>
                    <span className="font-medium text-slate-800 dark:text-zinc-200">
                      包含同步执行历史记录
                    </span>
                    <span className="block text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                      保留历次同步运行日志（默认不导出以减小备份体积）。
                    </span>
                  </span>
                </label>
                <label className="flex items-start gap-2 cursor-pointer select-none sm:col-span-2 pt-1">
                  <input
                    type="checkbox"
                    checked={exportEncrypt}
                    onChange={(e) => {
                      setExportEncrypt(e.target.checked);
                      if (!e.target.checked) {
                        setExportPassphrase('');
                        setShowExportPassphrase(false);
                      }
                    }}
                    className="mt-0.5 rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500"
                  />
                  <span>
                    <span className="font-medium text-slate-800 dark:text-zinc-200">
                      使用自定义口令加密备份（AES-256-GCM）
                    </span>
                    <span className="block text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                      使用 scrypt + AES-256-GCM 独立口令加密输出为 .enc.json，可安全存放至网盘或 NAS。
                    </span>
                  </span>
                </label>
              </div>

              {exportEncrypt && (
                <FormField
                  label="备份加密口令（至少 6 位）"
                  htmlFor="manual-export-passphrase"
                  help="请牢记该口令，恢复或预览加密备份文件时必须提供完全一致的口令。"
                >
                  <div className="relative max-w-md">
                    <Input
                      id="manual-export-passphrase"
                      type={showExportPassphrase ? 'text' : 'password'}
                      autoComplete="new-password"
                      mono
                      value={exportPassphrase}
                      onChange={(e) => setExportPassphrase(e.target.value)}
                      placeholder="输入至少 6 位加密口令..."
                      className="pr-9"
                    />
                    <button
                      type="button"
                      onClick={() => setShowExportPassphrase((v) => !v)}
                      aria-label={showExportPassphrase ? '隐藏口令' : '显示口令'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:text-zinc-500 dark:hover:text-zinc-200 cursor-pointer"
                    >
                      {showExportPassphrase ? (
                        <EyeOff className="size-4" />
                      ) : (
                        <Eye className="size-4" />
                      )}
                    </button>
                  </div>
                </FormField>
              )}

              {exportIncludeCreds && exportEncrypt && (
                <AlertBanner
                  tone="success"
                  icon={<ShieldCheck className="size-5" />}
                  title="登录凭证将通过 AES-256-GCM 加密保护"
                  description="备份中的所有平台 Cookie、OAuth Token 与 API Key 将随配置整体密文封装为 .enc.json 文件，可安全保存于网盘、NAS 或公有云备份目录。"
                />
              )}

              {exportIncludeCreds && !exportEncrypt && (
                <AlertBanner
                  tone="warning"
                  title="注意：即将导出明文登录凭证"
                  description="该备份文件将包含音乐平台 Cookie / OAuth Token 与 API Key，请仅保存在个人受信任介质中，切勿上传到公开仓库或分享给他人。"
                />
              )}
            </div>

            {/* Import Section */}
            <div className="space-y-4">
              <div className="space-y-1">
                <div className="text-[13.5px] font-medium text-slate-900 dark:text-zinc-100 flex items-center gap-2">
                  <Upload className="size-4 text-blue-600 dark:text-blue-400" />
                  从备份文件导入
                </div>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  支持明文 <span className="font-mono">.json</span> 与加密{' '}
                  <span className="font-mono">.enc.json</span> 备份文件，先预览明细再确认导入（导入过程使用 SQLite 原子事务，不会产生半成品状态）。
                </p>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json,.enc.json"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  await handleSelectBackupFile(file);
                }}
              />

              <div
                role="button"
                tabIndex={0}
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDraggingFile(true);
                }}
                onDragLeave={() => setDraggingFile(false)}
                onDrop={async (e) => {
                  e.preventDefault();
                  setDraggingFile(false);
                  const file = e.dataTransfer.files?.[0];
                  if (!file) return;
                  await handleSelectBackupFile(file);
                }}
                className={cn(
                  'rounded-xl border-2 border-dashed p-5 text-center transition-colors cursor-pointer',
                  draggingFile
                    ? 'border-blue-500 bg-blue-50/60 dark:bg-blue-950/30'
                    : 'border-slate-200 dark:border-zinc-800 hover:border-blue-400 dark:hover:border-blue-600 bg-slate-50/40 dark:bg-zinc-950/40',
                )}
              >
                <FileJson className="size-6 mx-auto text-slate-400 dark:text-zinc-500 mb-2" />
                <div className="text-xs font-medium text-slate-700 dark:text-zinc-200">
                  点击选择备份文件，或将 <span className="font-mono">.json</span> /{' '}
                  <span className="font-mono">.enc.json</span> 文件拖放到此处
                </div>
                <div className="text-[11px] text-slate-400 dark:text-zinc-500 mt-1">
                  支持最大 50 MB 的明文或 AES-256-GCM 加密备份文件
                </div>
              </div>

              {backupParseError && (
                <AlertBanner
                  tone="error"
                  title="备份文件解析失败"
                  description={backupParseError}
                />
              )}

              {pendingEncryptedBackup && (
                <div className="rounded-xl border border-blue-200 dark:border-blue-900/70 bg-blue-50/40 dark:bg-blue-950/20 p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0 flex-wrap">
                      <KeyRound className="size-4 text-blue-600 dark:text-blue-400 shrink-0" />
                      <span className="text-xs font-medium text-slate-900 dark:text-zinc-100 truncate font-mono">
                        {pendingEncryptedBackup.fileName}
                      </span>
                      <Pill tone="info">
                        <Lock className="size-3" />
                        AES-256-GCM 加密备份
                      </Pill>
                      <Pill
                        tone={
                          pendingEncryptedBackup.envelope.includeCredentials ? 'warning' : 'neutral'
                        }
                      >
                        {pendingEncryptedBackup.envelope.includeCredentials
                          ? '含登录凭证'
                          : '安全脱敏备份'}
                      </Pill>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-mono text-slate-500 dark:text-zinc-400">
                        导出于 {new Date(pendingEncryptedBackup.envelope.exportedAt).toLocaleString()}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setPendingEncryptedBackup(null);
                          setDecryptPassphrase('');
                          setDecryptError(null);
                        }}
                        className="text-[11px] text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 cursor-pointer"
                      >
                        移除
                      </button>
                    </div>
                  </div>

                  {pendingEncryptedBackup.envelope.summary && (
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                      {[
                        { label: '平台账号', value: pendingEncryptedBackup.envelope.summary.accounts },
                        { label: '同步规则', value: pendingEncryptedBackup.envelope.summary.rules },
                        { label: '曲目映射', value: pendingEncryptedBackup.envelope.summary.mappings },
                        { label: '基准快照', value: pendingEncryptedBackup.envelope.summary.snapshots },
                        { label: '待审队列', value: pendingEncryptedBackup.envelope.summary.reviews },
                        { label: '曲库缓存', value: pendingEncryptedBackup.envelope.summary.trackCache },
                      ].map((stat) => (
                        <div
                          key={stat.label}
                          className="rounded-lg bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 px-2.5 py-2 text-center"
                        >
                          <div className="text-sm font-semibold font-mono text-slate-900 dark:text-zinc-100">
                            {stat.value}
                          </div>
                          <div className="text-[10.5px] text-slate-500 dark:text-zinc-400 mt-0.5">
                            {stat.label}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <FormField
                    label="输入解密口令以解锁预览"
                    htmlFor="manual-import-decrypt-passphrase"
                    error={decryptError ?? undefined}
                  >
                    <div className="flex items-center gap-2.5 flex-col sm:flex-row">
                      <div className="relative w-full">
                        <Input
                          id="manual-import-decrypt-passphrase"
                          type={showDecryptPassphrase ? 'text' : 'password'}
                          autoComplete="current-password"
                          mono
                          value={decryptPassphrase}
                          onChange={(e) => {
                            setDecryptPassphrase(e.target.value);
                            if (decryptError) setDecryptError(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && decryptPassphrase.trim() && !decryptingBackup) {
                              e.preventDefault();
                              void handleDecryptPendingBackup();
                            }
                          }}
                          placeholder="输入加密此备份时使用的口令..."
                          className="pr-9"
                        />
                        <button
                          type="button"
                          onClick={() => setShowDecryptPassphrase((v) => !v)}
                          aria-label={showDecryptPassphrase ? '隐藏口令' : '显示口令'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:text-zinc-500 dark:hover:text-zinc-200 cursor-pointer"
                        >
                          {showDecryptPassphrase ? (
                            <EyeOff className="size-4" />
                          ) : (
                            <Eye className="size-4" />
                          )}
                        </button>
                      </div>
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        loading={decryptingBackup}
                        disabled={!decryptPassphrase.trim()}
                        onClick={handleDecryptPendingBackup}
                        className="shrink-0 w-full sm:w-auto"
                      >
                        {!decryptingBackup && <Unlock className="size-3.5" />}
                        {decryptingBackup ? '正在解密...' : '解密并预览'}
                      </Button>
                    </div>
                  </FormField>
                </div>
              )}

              {pendingBackup && (
                <div className="rounded-xl border border-blue-200 dark:border-blue-900/70 bg-blue-50/40 dark:bg-blue-950/20 p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <FileJson className="size-4 text-blue-600 dark:text-blue-400 shrink-0" />
                      <span className="text-xs font-medium text-slate-900 dark:text-zinc-100 truncate font-mono">
                        {pendingBackup.fileName}
                      </span>
                      <Pill tone={pendingBackup.payload.includeCredentials ? 'warning' : 'info'}>
                        {pendingBackup.payload.includeCredentials
                          ? '含登录凭证'
                          : '安全脱敏备份'}
                      </Pill>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-mono text-slate-500 dark:text-zinc-400">
                        导出于 {new Date(pendingBackup.payload.exportedAt).toLocaleString()}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPendingBackup(null)}
                        className="text-[11px] text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 cursor-pointer"
                      >
                        移除
                      </button>
                    </div>
                  </div>

                  {/* Preview Counts */}
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                    {[
                      { label: '平台账号', value: pendingBackup.payload.accounts.length },
                      { label: '同步规则', value: pendingBackup.payload.rules.length },
                      { label: '曲目映射', value: pendingBackup.payload.mappings.length },
                      { label: '基准快照', value: pendingBackup.payload.snapshots.length },
                      { label: '待审队列', value: pendingBackup.payload.reviews.length },
                      { label: '曲库缓存', value: pendingBackup.payload.trackCatalogCache.length },
                    ].map((stat) => (
                      <div
                        key={stat.label}
                        className="rounded-lg bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 px-2.5 py-2 text-center"
                      >
                        <div className="text-sm font-semibold font-mono text-slate-900 dark:text-zinc-100">
                          {stat.value}
                        </div>
                        <div className="text-[10.5px] text-slate-500 dark:text-zinc-400 mt-0.5">
                          {stat.label}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Import Mode Selector Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setImportMode('merge')}
                      className={cn(
                        'rounded-xl border p-3 text-left transition-all cursor-pointer',
                        importMode === 'merge'
                          ? 'border-blue-500 bg-white dark:bg-zinc-900 ring-1 ring-blue-500/20'
                          : 'border-slate-200 dark:border-zinc-800 bg-white/60 dark:bg-zinc-900/50 hover:border-slate-300 dark:hover:border-zinc-700',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-slate-900 dark:text-zinc-100">
                          合并导入（推荐）
                        </span>
                        <Pill tone="success">保留现有数据</Pill>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1 leading-relaxed">
                        按 ID 合并写入规则、映射与快照；若导入脱敏备份，自动保留本地已绑定账号的有效登录凭证。
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setImportMode('replace')}
                      className={cn(
                        'rounded-xl border p-3 text-left transition-all cursor-pointer',
                        importMode === 'replace'
                          ? 'border-rose-500 bg-white dark:bg-zinc-900 ring-1 ring-rose-500/20'
                          : 'border-slate-200 dark:border-zinc-800 bg-white/60 dark:bg-zinc-900/50 hover:border-slate-300 dark:hover:border-zinc-700',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-slate-900 dark:text-zinc-100 flex items-center gap-1">
                          <ShieldAlert className="size-3.5 text-rose-500" />
                          覆盖恢复
                        </span>
                        <Pill tone="error">清空后还原</Pill>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1 leading-relaxed">
                        清空本地全部账号、规则、映射与快照后按备份完整还原（适用于新环境整机恢复）。
                      </p>
                    </button>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={importingBackup}
                      onClick={() => setPendingBackup(null)}
                    >
                      取消
                    </Button>
                    <Button
                      type="button"
                      variant={importMode === 'replace' ? 'danger-soft' : 'primary'}
                      size="sm"
                      loading={importingBackup}
                      onClick={async () => {
                        if (!pendingBackup) return;
                        if (
                          importMode === 'replace' &&
                          !confirm(
                            '确定以「覆盖恢复」模式导入吗？\n\n本地现有的全部账号、同步规则、曲目映射与快照将被清空并替换为该备份文件内容。',
                          )
                        ) {
                          return;
                        }
                        setImportingBackup(true);
                        try {
                          const res = await api.importBackup({
                            mode: importMode,
                            backup: pendingBackup.payload,
                          });
                          setImportResult(res);
                          setPendingBackup(null);
                          await onRefreshAll();
                          onNotify(res.message);
                        } catch (err) {
                          onNotify(err instanceof Error ? err.message : String(err), true);
                        } finally {
                          setImportingBackup(false);
                        }
                      }}
                    >
                      {!importingBackup && <Upload className="size-3.5" />}
                      {importingBackup
                        ? '正在导入...'
                        : importMode === 'replace'
                          ? '确认覆盖恢复'
                          : '确认合并导入'}
                    </Button>
                  </div>
                </div>
              )}

              {importResult && (
                <AlertBanner
                  tone={importResult.accountsNeedingReauth > 0 ? 'warning' : 'success'}
                  title="备份导入完成"
                  description={importResult.message}
                />
              )}
            </div>
          </CardBody>
        </Card>
        )}

        {/* Tab 5: Scheduled Auto-Backup Card */}
        {activeTab === 'auto-backup' && (
          <AutoBackupSection onRefreshAll={onRefreshAll} onNotify={onNotify} />
        )}
      </div>
    </div>
  );
}
