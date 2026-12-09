import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Archive,
  CalendarClock,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  Download,
  Eye,
  EyeOff,
  FolderArchive,
  HardDrive,
  History,
  KeyRound,
  Lock,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Wifi,
} from 'lucide-react';
import type {
  AutoBackupFrequency,
  AutoBackupRunRecord,
  AutoBackupSettings,
  AutoBackupStatusDto,
  LocalBackupFileDto,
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
  Modal,
  Pill,
  Select,
  Switch,
  type SelectOption,
  cn,
} from './ui';

interface AutoBackupSectionProps {
  onRefreshAll: () => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
}

const DEFAULT_SETTINGS: AutoBackupSettings = {
  enabled: false,
  frequency: 'daily',
  timeOfDay: '03:00',
  dayOfWeek: 0,
  includeCredentials: false,
  includeHistory: false,
  localEnabled: true,
  localDir: '',
  localRetentionCount: 7,
  webdavEnabled: false,
  webdavUrl: '',
  webdavUsername: '',
  webdavPassword: '',
  clearWebdavPassword: false,
  hasWebdavPassword: false,
  webdavRemoteDir: '',
  webdavRetentionCount: 14,
  encryptionEnabled: false,
  encryptionPassphrase: '',
  clearEncryptionPassphrase: false,
  hasEncryptionPassphrase: false,
  notifyOnFailure: true,
  notifyOnSuccess: false,
};

const HOUR_OPTIONS: SelectOption[] = Array.from({ length: 24 }, (_, idx) => {
  const val = String(idx).padStart(2, '0');
  return { value: val, label: `${val} 时` };
});

const BASE_MINUTE_VALUES = ['00', '15', '30', '45'];

const DAY_OF_WEEK_OPTIONS: SelectOption[] = [
  { value: '0', label: '每周日' },
  { value: '1', label: '每周一' },
  { value: '2', label: '每周二' },
  { value: '3', label: '每周三' },
  { value: '4', label: '每周四' },
  { value: '5', label: '每周五' },
  { value: '6', label: '每周六' },
];

interface WebdavPreset {
  id: string;
  label: string;
  urlPlaceholder: string;
  sampleUrl: string;
  defaultSubfolder: string;
  hint: string;
}

const WEBDAV_PRESETS: WebdavPreset[] = [
  {
    id: 'jianguoyun',
    label: '坚果云',
    urlPlaceholder: 'https://dav.jianguoyun.com/dav/',
    sampleUrl: 'https://dav.jianguoyun.com/dav/',
    defaultSubfolder: 'TunesyncBackups',
    hint: '坚果云需在「账户信息 > 安全选项 > 第三方应用管理」中生成独立应用密码，请勿使用登录密码。',
  },
  {
    id: 'alist',
    label: 'Alist',
    urlPlaceholder: 'http://127.0.0.1:5244/dav/',
    sampleUrl: 'http://127.0.0.1:5244/dav/',
    defaultSubfolder: 'tunesync-backups',
    hint: 'Alist 默认 WebDAV 入口为 /dav/，请在 Alist 用户管理中为该账号开启 WebDAV 写入与删除权限。',
  },
  {
    id: 'synology',
    label: '群晖 NAS',
    urlPlaceholder: 'https://your-nas.local:5006/',
    sampleUrl: 'https://your-nas.local:5006/',
    defaultSubfolder: 'backups/tunesync',
    hint: '群晖需在套件中心安装并启用 WebDAV Server（默认 HTTPS 端口 5006，HTTP 端口 5005）。',
  },
  {
    id: 'fnos',
    label: '飞牛 NAS',
    urlPlaceholder: 'http://fnos.local:5005/',
    sampleUrl: 'http://fnos.local:5005/',
    defaultSubfolder: 'tunesync-backups',
    hint: '飞牛 fnOS 可在「系统设置 > 文件共享协议 > WebDAV」中启用服务并确认端口与目录读写权限。',
  },
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatShortDateTime(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function formatFullDateTime(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024;
    return `${kb >= 100 ? Math.round(kb) : kb.toFixed(1)} KB`;
  }
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(2)} MB`;
}

function parseTimeOfDay(timeOfDay: string): { hour: string; minute: string } {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(timeOfDay);
  if (!match) return { hour: '03', minute: '00' };
  return { hour: match[1]!, minute: match[2]! };
}

function ToggleSwitch({
  checked,
  onChange,
  label,
  description,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0 space-y-0.5">
        <div className="text-[13px] font-medium text-slate-900 dark:text-zinc-100">{label}</div>
        {description && (
          <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">{description}</p>
        )}
      </div>
      <Switch
        checked={checked}
        onChange={onChange}
        ariaLabel={label}
        disabled={disabled}
        className="mt-0.5"
      />
    </div>
  );
}

export function AutoBackupSection({ onRefreshAll, onNotify }: AutoBackupSectionProps) {
  const [status, setStatus] = useState<AutoBackupStatusDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  const [form, setForm] = useState<AutoBackupSettings>(DEFAULT_SETTINGS);
  const [showEncPassphrase, setShowEncPassphrase] = useState(false);
  const [showWebdavPassword, setShowWebdavPassword] = useState(false);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [runningNow, setRunningNow] = useState(false);
  const [testingWebdav, setTestingWebdav] = useState(false);
  const [webdavTestResult, setWebdavTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  // Local archive actions state
  const [refreshingFiles, setRefreshingFiles] = useState(false);
  const [deletingFileName, setDeletingFileName] = useState<string | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<LocalBackupFileDto | null>(null);
  const [restoreMode, setRestoreMode] = useState<'merge' | 'replace'>('merge');
  const [restorePassphrase, setRestorePassphrase] = useState('');
  const [showRestorePassphrase, setShowRestorePassphrase] = useState(false);
  const [restoring, setRestoring] = useState(false);

  // History expand state
  const [historyExpanded, setHistoryExpanded] = useState(false);

  const applyServerStatus = useCallback((next: AutoBackupStatusDto, syncForm: boolean) => {
    setStatus(next);
    setLoadError(null);
    if (syncForm) {
      setForm({
        ...DEFAULT_SETTINGS,
        ...next.settings,
        webdavPassword: '',
        clearWebdavPassword: false,
        encryptionPassphrase: '',
        clearEncryptionPassphrase: false,
      });
      setDirty(false);
    }
  }, []);

  const loadStatus = useCallback(
    async (syncForm = true) => {
      try {
        const res = await api.getAutoBackupStatus();
        applyServerStatus(res, syncForm);
        return res;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setLoadError(msg);
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [applyServerStatus],
  );

  useEffect(() => {
    void loadStatus(true).catch(() => {});
  }, [loadStatus]);

  const updateForm = (patch: Partial<AutoBackupSettings>) => {
    setDirty(true);
    setForm((prev) => ({ ...prev, ...patch }));
  };

  const { hour, minute } = useMemo(() => parseTimeOfDay(form.timeOfDay), [form.timeOfDay]);

  const minuteOptions = useMemo<SelectOption[]>(() => {
    const set = new Set(BASE_MINUTE_VALUES);
    set.add(minute);
    return Array.from(set)
      .sort()
      .map((val) => ({ value: val, label: `${val} 分` }));
  }, [minute]);

  const activePreset = useMemo(
    () => WEBDAV_PRESETS.find((p) => p.id === activePresetId) ?? null,
    [activePresetId],
  );

  const handleSelectPreset = (preset: WebdavPreset) => {
    setActivePresetId(preset.id);
    setWebdavTestResult(null);
    const currentUrl = form.webdavUrl.trim();
    const isPresetSample = WEBDAV_PRESETS.some((p) => p.sampleUrl === currentUrl);
    const patch: Partial<AutoBackupSettings> = {};
    if (!currentUrl || isPresetSample) {
      patch.webdavUrl = preset.sampleUrl;
    }
    if (!form.webdavRemoteDir.trim()) {
      patch.webdavRemoteDir = preset.defaultSubfolder;
    }
    if (Object.keys(patch).length > 0) {
      updateForm(patch);
    }
  };

  const buildSubmitPayload = (): AutoBackupSettings => {
    const rawEncPass = form.encryptionPassphrase ?? '';
    const rawWebdavPass = form.webdavPassword ?? '';
    return {
      ...form,
      localDir: form.localDir.trim(),
      localRetentionCount: Math.max(1, Math.min(100, Number(form.localRetentionCount) || 7)),
      webdavUrl: form.webdavUrl.trim(),
      webdavUsername: form.webdavUsername.trim(),
      webdavRemoteDir: form.webdavRemoteDir.trim(),
      webdavRetentionCount: Math.max(1, Math.min(100, Number(form.webdavRetentionCount) || 14)),
      webdavPassword: rawWebdavPass || undefined,
      clearWebdavPassword: form.clearWebdavPassword || undefined,
      encryptionPassphrase: rawEncPass || undefined,
      clearEncryptionPassphrase: form.clearEncryptionPassphrase || undefined,
    };
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    const rawPass = form.encryptionPassphrase ?? '';
    if (rawPass.length > 0 && rawPass.length < 6) {
      onNotify('加密口令至少需要 6 位字符', true);
      return;
    }
    const willHavePassphrase =
      rawPass.length >= 6 ||
      (Boolean(form.hasEncryptionPassphrase) && !form.clearEncryptionPassphrase);
    if (form.encryptionEnabled && !willHavePassphrase) {
      onNotify('启用备份文件加密时，请先设置至少 6 位的加密口令', true);
      return;
    }
    if (form.enabled && !form.localEnabled && !form.webdavEnabled) {
      onNotify('请至少开启「本地滚动备份」或「WebDAV 自动上传」其中一项', true);
      return;
    }

    setSaving(true);
    try {
      const savedStatus = await api.saveAutoBackupSettings(buildSubmitPayload());
      applyServerStatus(savedStatus, true);
      setWebdavTestResult(null);
      onNotify('定时自动备份设置已保存');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSaving(false);
    }
  };

  const handleTestWebdav = async () => {
    if (!form.webdavUrl.trim()) {
      setWebdavTestResult({ ok: false, message: '请先填写 WebDAV 服务器地址' });
      return;
    }
    setTestingWebdav(true);
    setWebdavTestResult(null);
    try {
      const res = await api.testWebdavConnection(buildSubmitPayload());
      setWebdavTestResult(res);
    } catch (err) {
      setWebdavTestResult({
        ok: false,
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTestingWebdav(false);
    }
  };

  const handleRunNow = async () => {
    setRunningNow(true);
    try {
      const res = await api.runAutoBackupNow();
      applyServerStatus(res.status, !dirty);
      if (res.run.status === 'SUCCESS') {
        const parts: string[] = [];
        if (res.run.localPath) parts.push('本地归档成功');
        if (res.run.webdavUploaded) parts.push('WebDAV 上传成功');
        onNotify(
          `手动备份完成：${res.run.fileName}（${formatBytes(res.run.sizeBytes)}${parts.length ? `，${parts.join('，')}` : ''}）`,
        );
      } else if (res.run.status === 'PARTIAL') {
        onNotify(
          `备份部分完成：${res.run.errorMessage ?? '部分目标写入失败，请查看执行记录'}`,
          true,
        );
      } else {
        onNotify(`备份失败：${res.run.errorMessage ?? '请检查配置与执行记录'}`, true);
      }
    } catch (err) {
      await loadStatus(!dirty).catch(() => {});
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setRunningNow(false);
    }
  };

  const handleRefreshFiles = async () => {
    setRefreshingFiles(true);
    try {
      await loadStatus(!dirty);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setRefreshingFiles(false);
    }
  };

  const handleDeleteLocalFile = async (file: LocalBackupFileDto) => {
    if (!confirm(`确定删除本地备份归档「${file.fileName}」吗？此操作不可撤销。`)) {
      return;
    }
    setDeletingFileName(file.fileName);
    try {
      const res = await api.deleteLocalBackup(file.fileName);
      setStatus((prev) => (prev ? { ...prev, localFiles: res.localFiles } : prev));
      onNotify(`已删除本地归档「${file.fileName}」`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setDeletingFileName(null);
    }
  };

  const openRestoreModal = (file: LocalBackupFileDto) => {
    setRestoreTarget(file);
    setRestoreMode('merge');
    setRestorePassphrase('');
    setShowRestorePassphrase(false);
  };

  const handleConfirmRestore = async () => {
    if (!restoreTarget) return;
    if (restoreTarget.encrypted && !restorePassphrase.trim()) {
      onNotify('该归档已加密，请输入解密口令', true);
      return;
    }
    if (
      restoreMode === 'replace' &&
      !confirm(
        `确定以「覆盖恢复」模式还原「${restoreTarget.fileName}」吗？\n\n本地现有的全部账号、同步规则、曲目映射与快照将被清空并替换为该归档内容。`,
      )
    ) {
      return;
    }

    setRestoring(true);
    try {
      const res = await api.restoreLocalBackup(restoreTarget.fileName, {
        mode: restoreMode,
        passphrase: restoreTarget.encrypted ? restorePassphrase : undefined,
      });
      setRestoreTarget(null);
      setRestorePassphrase('');
      await onRefreshAll();
      await loadStatus(true).catch(() => {});
      onNotify(res.message);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setRestoring(false);
    }
  };

  const localFiles = status?.localFiles ?? [];
  const history = status?.history ?? [];
  const visibleHistory = historyExpanded ? history : history.slice(0, 10);

  const statusPill = useMemo(() => {
    if (loading) {
      return <Pill tone="neutral">加载中...</Pill>;
    }
    if (status?.settings.enabled) {
      return (
        <Pill tone="success">
          <CalendarClock className="size-3" />
          {status.nextRunAt ? `已开启 · 下次 ${formatShortDateTime(status.nextRunAt)}` : '已开启'}
        </Pill>
      );
    }
    return <Pill tone="neutral">未开启</Pill>;
  }, [loading, status]);

  const renderRunStatusPill = (runStatus: AutoBackupRunRecord['status']) => {
    if (runStatus === 'SUCCESS') return <Pill tone="success">成功</Pill>;
    if (runStatus === 'PARTIAL') return <Pill tone="warning">部分失败</Pill>;
    return <Pill tone="error">失败</Pill>;
  };

  return (
    <>
      <Card>
        <CardHeader
          title="定时自动备份与远程留档"
          description="支持按天或按周自动备份到本地滚动目录及 WebDAV 网盘，可启用独立口令加密。"
          action={
            <div className="flex items-center gap-2 flex-wrap justify-end">
              {statusPill}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={runningNow || Boolean(status?.running)}
                disabled={loading}
                onClick={handleRunNow}
              >
                {!runningNow && !status?.running && <Play className="size-3.5" />}
                {runningNow || status?.running ? '备份中...' : '立即备份'}
              </Button>
            </div>
          }
        />

        <form onSubmit={handleSave}>
          <CardBody className="space-y-6">
            {loadError && (
              <AlertBanner
                tone="error"
                title="加载自动备份状态失败"
                description={loadError}
                action={
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    onClick={() => void loadStatus(true).catch(() => {})}
                  >
                    重试
                  </Button>
                }
              />
            )}

            {/* Section A: Scheduled Plan */}
            <section className="space-y-4">
              <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-slate-700 dark:text-zinc-300">
                <CalendarClock className="size-3.5 text-blue-600 dark:text-blue-400" />
                定时计划
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/50 p-4 space-y-4">
                <ToggleSwitch
                  checked={form.enabled}
                  onChange={(enabled) => updateForm({ enabled })}
                  label="启用定时自动备份"
                  description="按设定周期在后台自动导出快照并写入已启用的存储目标。"
                />

                {/* Frequency Selector Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200/80 dark:border-zinc-800">
                  {(
                    [
                      {
                        value: 'daily' as AutoBackupFrequency,
                        title: '每天自动备份',
                        desc: '每日定时执行一次全量配置与曲目映射归档，适合高频同步场景。',
                        icon: CalendarClock,
                      },
                      {
                        value: 'weekly' as AutoBackupFrequency,
                        title: '每周自动备份',
                        desc: '每周固定日期定时归档，兼顾存储占用与长期灾备留档。',
                        icon: CalendarDays,
                      },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    const active = form.frequency === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => updateForm({ frequency: opt.value })}
                        className={cn(
                          'p-3.5 rounded-xl border text-left flex flex-col gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40',
                          active
                            ? 'border-blue-500 dark:border-blue-400 bg-blue-50/50 dark:bg-blue-950/30 ring-1 ring-blue-500/25'
                            : 'border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-slate-300 dark:hover:border-zinc-700',
                        )}
                      >
                        <div className="flex items-center justify-between gap-2 w-full">
                          <span className="inline-flex items-center gap-2 text-xs font-medium text-slate-900 dark:text-zinc-100">
                            <span
                              className={cn(
                                'size-7 rounded-lg inline-grid place-items-center shrink-0',
                                active
                                  ? 'bg-blue-100 dark:bg-blue-950/70 text-blue-600 dark:text-blue-400'
                                  : 'bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400',
                              )}
                            >
                              <Icon className="size-3.5" />
                            </span>
                            {opt.title}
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
                        <p className="text-[11.5px] leading-relaxed text-slate-500 dark:text-zinc-400">
                          {opt.desc}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {/* Schedule Time & Day of Week */}
                <div
                  className={cn(
                    'grid grid-cols-1 gap-3',
                    form.frequency === 'weekly' ? 'sm:grid-cols-3' : 'sm:grid-cols-2',
                  )}
                >
                  {form.frequency === 'weekly' && (
                    <FormField label="每周执行日" htmlFor="autobackup-dow">
                      <Select
                        id="autobackup-dow"
                        value={String(form.dayOfWeek)}
                        options={DAY_OF_WEEK_OPTIONS}
                        onValueChange={(val) => updateForm({ dayOfWeek: Number(val) })}
                      />
                    </FormField>
                  )}

                  <FormField label="执行小时" htmlFor="autobackup-hour">
                    <Select
                      id="autobackup-hour"
                      mono
                      value={hour}
                      options={HOUR_OPTIONS}
                      onValueChange={(nextHour) =>
                        updateForm({ timeOfDay: `${nextHour}:${minute}` })
                      }
                    />
                  </FormField>

                  <FormField label="执行分钟" htmlFor="autobackup-minute">
                    <Select
                      id="autobackup-minute"
                      mono
                      value={minute}
                      options={minuteOptions}
                      onValueChange={(nextMin) =>
                        updateForm({ timeOfDay: `${hour}:${nextMin}` })
                      }
                    />
                  </FormField>
                </div>

                {/* Content & Notification Checkboxes */}
                <div className="pt-2 border-t border-slate-200/80 dark:border-zinc-800 space-y-2">
                  <div className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                    备份内容与通知选项
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-slate-600 dark:text-zinc-300">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={form.includeCredentials}
                        onChange={(e) => updateForm({ includeCredentials: e.target.checked })}
                        className="rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500"
                      />
                      包含账号登录凭证与 API Key
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={form.includeHistory}
                        onChange={(e) => updateForm({ includeHistory: e.target.checked })}
                        className="rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500"
                      />
                      包含同步执行历史记录
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={form.notifyOnFailure}
                        onChange={(e) => updateForm({ notifyOnFailure: e.target.checked })}
                        className="rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500"
                      />
                      备份失败时发送通知
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={form.notifyOnSuccess}
                        onChange={(e) => updateForm({ notifyOnSuccess: e.target.checked })}
                        className="rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500"
                      />
                      备份成功时也发送通知
                    </label>
                  </div>
                </div>

                {form.includeCredentials && !form.encryptionEnabled && (
                  <AlertBanner
                    tone="warning"
                    title="建议同时开启独立口令加密"
                    description="已勾选包含登录凭证与 API Key，未加密的备份文件会以明文保存凭证。若开启 WebDAV 上传或跨设备留档，强烈建议在下方启用 AES-256-GCM 文件加密。"
                  />
                )}
              </div>
            </section>

            {/* Section B: Passphrase Encryption */}
            <section className="space-y-4 pt-5 border-t border-slate-200 dark:border-zinc-800">
              <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-slate-700 dark:text-zinc-300">
                <KeyRound className="size-3.5 text-blue-600 dark:text-blue-400" />
                独立口令加密（scrypt + AES-256-GCM）
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/50 p-4 space-y-4">
                <ToggleSwitch
                  checked={form.encryptionEnabled}
                  onChange={(encryptionEnabled) => updateForm({ encryptionEnabled })}
                  label="启用备份文件加密"
                  description="使用独立自定义口令派生密钥并对整份备份执行认证加密，输出为 .enc.json 文件。"
                />

                {form.encryptionEnabled && (
                  <div className="space-y-3 pt-2 border-t border-slate-200/80 dark:border-zinc-800">
                    <FormField
                      label="备份加密口令"
                      htmlFor="autobackup-enc-passphrase"
                      action={
                        form.hasEncryptionPassphrase && !form.clearEncryptionPassphrase ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            className="text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300"
                            onClick={() =>
                              updateForm({
                                clearEncryptionPassphrase: true,
                                encryptionPassphrase: '',
                              })
                            }
                          >
                            清除口令
                          </Button>
                        ) : form.clearEncryptionPassphrase ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            onClick={() => updateForm({ clearEncryptionPassphrase: false })}
                          >
                            撤销清除
                          </Button>
                        ) : undefined
                      }
                      help={
                        form.clearEncryptionPassphrase
                          ? '已标记清除旧口令，请输入新口令或先关闭加密后再保存。'
                          : form.hasEncryptionPassphrase
                            ? '当前已在服务端加密保存口令，留空则继续沿用原口令；输入新内容将覆盖原口令。'
                            : '至少 6 位字符。请妥善保管该口令，跨机器还原加密备份时必须输入同一口令。'
                      }
                    >
                      <div className="relative">
                        <Input
                          id="autobackup-enc-passphrase"
                          type={showEncPassphrase ? 'text' : 'password'}
                          autoComplete="new-password"
                          mono
                          value={form.encryptionPassphrase ?? ''}
                          onChange={(e) =>
                            updateForm({
                              encryptionPassphrase: e.target.value,
                              clearEncryptionPassphrase: false,
                            })
                          }
                          placeholder={
                            form.hasEncryptionPassphrase && !form.clearEncryptionPassphrase
                              ? '已配置加密口令（留空保持不变）'
                              : '请输入至少 6 位自定义加密口令...'
                          }
                          className="pr-9"
                        />
                        <button
                          type="button"
                          onClick={() => setShowEncPassphrase((v) => !v)}
                          aria-label={showEncPassphrase ? '隐藏口令' : '显示口令'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:text-zinc-500 dark:hover:text-zinc-200 cursor-pointer"
                        >
                          {showEncPassphrase ? (
                            <EyeOff className="size-4" />
                          ) : (
                            <Eye className="size-4" />
                          )}
                        </button>
                      </div>
                    </FormField>

                    <AlertBanner
                      tone="info"
                      icon={<ShieldCheck className="size-5" />}
                      title="安全存放于网盘与公有云"
                      description="加密后的 .enc.json 文件采用 scrypt 密钥派生与 AES-256-GCM 认证加密，即使包含音乐平台凭证与 API Key，也可安心存放在坚果云、Alist、群晖/飞牛 NAS 或公有云存储中。"
                    />
                  </div>
                )}
              </div>
            </section>

            {/* Section C: Local Rolling Archive */}
            <section className="space-y-4 pt-5 border-t border-slate-200 dark:border-zinc-800">
              <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-slate-700 dark:text-zinc-300">
                <HardDrive className="size-3.5 text-blue-600 dark:text-blue-400" />
                本地滚动留档
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/50 p-4 space-y-4">
                <ToggleSwitch
                  checked={form.localEnabled}
                  onChange={(localEnabled) => updateForm({ localEnabled })}
                  label="启用本地滚动备份"
                  description="自动写入本地目录并按保留份数滚动清理过期备份，支持在页面直接下载或一键还原。"
                />

                {form.localEnabled && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-200/80 dark:border-zinc-800">
                    <FormField
                      label="本地备份目录"
                      htmlFor="autobackup-local-dir"
                      className="sm:col-span-2"
                      help={
                        status?.resolvedLocalDir
                          ? `留空使用默认目录：${status.resolvedLocalDir}`
                          : '留空将使用数据目录下的 backups 子目录。'
                      }
                    >
                      <Input
                        id="autobackup-local-dir"
                        mono
                        value={form.localDir}
                        onChange={(e) => updateForm({ localDir: e.target.value })}
                        placeholder={
                          status?.resolvedLocalDir
                            ? `默认：${status.resolvedLocalDir}`
                            : '默认：data/backups'
                        }
                      />
                    </FormField>

                    <FormField
                      label="保留最近份数"
                      htmlFor="autobackup-local-retention"
                      help="范围 1~100 份，超出自动清理最早归档。"
                    >
                      <Input
                        id="autobackup-local-retention"
                        type="number"
                        mono
                        min={1}
                        max={100}
                        value={form.localRetentionCount}
                        onChange={(e) =>
                          updateForm({
                            localRetentionCount: Math.max(
                              1,
                              Math.min(100, Number.parseInt(e.target.value || '1', 10) || 1),
                            ),
                          })
                        }
                      />
                    </FormField>
                  </div>
                )}
              </div>
            </section>

            {/* Section D: WebDAV Remote Sync */}
            <section className="space-y-4 pt-5 border-t border-slate-200 dark:border-zinc-800">
              <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-slate-700 dark:text-zinc-300">
                <Cloud className="size-3.5 text-blue-600 dark:text-blue-400" />
                WebDAV 远程同步
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/50 p-4 space-y-4">
                <ToggleSwitch
                  checked={form.webdavEnabled}
                  onChange={(webdavEnabled) => updateForm({ webdavEnabled })}
                  label="启用 WebDAV 自动上传"
                  description="每次自动或手动备份完成后同步上传到兼容 WebDAV 的网盘或私有 NAS，并自动按份数滚动清理远端旧归档。"
                />

                {form.webdavEnabled && (
                  <div className="space-y-4 pt-2 border-t border-slate-200/80 dark:border-zinc-800">
                    {/* Quick Preset Chips */}
                    <div className="space-y-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                          常用服务端预设：
                        </span>
                        {WEBDAV_PRESETS.map((preset) => {
                          const selected = activePresetId === preset.id;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => handleSelectPreset(preset)}
                              className={cn(
                                'px-2.5 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer',
                                selected
                                  ? 'border-blue-500 bg-blue-50 text-blue-700 dark:border-blue-400 dark:bg-blue-950/50 dark:text-blue-300'
                                  : 'border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-300 hover:border-slate-300 dark:hover:border-zinc-600',
                              )}
                            >
                              {preset.label}
                            </button>
                          );
                        })}
                      </div>
                      {activePreset && (
                        <p className="text-[11.5px] leading-relaxed text-slate-500 dark:text-zinc-400">
                          {activePreset.hint}
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <FormField
                        label="WebDAV 地址 (URL)"
                        htmlFor="autobackup-webdav-url"
                        className="sm:col-span-2"
                        help="填写 WebDAV 根地址或目标目录地址（支持 HTTP / HTTPS）。"
                      >
                        <Input
                          id="autobackup-webdav-url"
                          mono
                          value={form.webdavUrl}
                          onChange={(e) => {
                            setWebdavTestResult(null);
                            updateForm({ webdavUrl: e.target.value });
                          }}
                          placeholder={
                            activePreset?.urlPlaceholder ?? 'https://dav.jianguoyun.com/dav/'
                          }
                        />
                      </FormField>

                      <FormField
                        label="远端目录（可选）"
                        htmlFor="autobackup-webdav-dir"
                        help="自动在远端创建子目录，留空则直存根路径。"
                      >
                        <Input
                          id="autobackup-webdav-dir"
                          mono
                          value={form.webdavRemoteDir}
                          onChange={(e) => {
                            setWebdavTestResult(null);
                            updateForm({ webdavRemoteDir: e.target.value });
                          }}
                          placeholder={activePreset?.defaultSubfolder ?? 'TunesyncBackups'}
                        />
                      </FormField>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <FormField label="用户名" htmlFor="autobackup-webdav-user">
                        <Input
                          id="autobackup-webdav-user"
                          mono
                          autoComplete="username"
                          value={form.webdavUsername}
                          onChange={(e) => {
                            setWebdavTestResult(null);
                            updateForm({ webdavUsername: e.target.value });
                          }}
                          placeholder="user@example.com"
                        />
                      </FormField>

                      <FormField
                        label="密码 / 应用密码"
                        htmlFor="autobackup-webdav-pass"
                        action={
                          form.hasWebdavPassword && !form.clearWebdavPassword ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              className="text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300"
                              onClick={() =>
                                updateForm({
                                  clearWebdavPassword: true,
                                  webdavPassword: '',
                                })
                              }
                            >
                              清除
                            </Button>
                          ) : form.clearWebdavPassword ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              onClick={() => updateForm({ clearWebdavPassword: false })}
                            >
                              撤销清除
                            </Button>
                          ) : undefined
                        }
                      >
                        <div className="relative">
                          <Input
                            id="autobackup-webdav-pass"
                            type={showWebdavPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            mono
                            value={form.webdavPassword ?? ''}
                            onChange={(e) => {
                              setWebdavTestResult(null);
                              updateForm({
                                webdavPassword: e.target.value,
                                clearWebdavPassword: false,
                              });
                            }}
                            placeholder={
                              form.hasWebdavPassword && !form.clearWebdavPassword
                                ? '已配置密码，留空保持不变'
                                : '输入 WebDAV 密码...'
                            }
                            className="pr-9"
                          />
                          <button
                            type="button"
                            onClick={() => setShowWebdavPassword((v) => !v)}
                            aria-label={showWebdavPassword ? '隐藏密码' : '显示密码'}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:text-zinc-500 dark:hover:text-zinc-200 cursor-pointer"
                          >
                            {showWebdavPassword ? (
                              <EyeOff className="size-4" />
                            ) : (
                              <Eye className="size-4" />
                            )}
                          </button>
                        </div>
                      </FormField>

                      <FormField
                        label="远端保留份数"
                        htmlFor="autobackup-webdav-retention"
                        help="范围 1~100 份。"
                      >
                        <Input
                          id="autobackup-webdav-retention"
                          type="number"
                          mono
                          min={1}
                          max={100}
                          value={form.webdavRetentionCount}
                          onChange={(e) =>
                            updateForm({
                              webdavRetentionCount: Math.max(
                                1,
                                Math.min(100, Number.parseInt(e.target.value || '1', 10) || 1),
                              ),
                            })
                          }
                        />
                      </FormField>
                    </div>

                    <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
                      <span className="text-[11.5px] text-slate-500 dark:text-zinc-400">
                        密码仅在服务端使用本地主密钥加密保存，不会回传浏览器。
                      </span>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        loading={testingWebdav}
                        onClick={handleTestWebdav}
                      >
                        {!testingWebdav && <Wifi className="size-3.5" />}
                        {testingWebdav ? '测试连接中...' : '测试 WebDAV 连接'}
                      </Button>
                    </div>

                    {webdavTestResult && (
                      <AlertBanner
                        tone={webdavTestResult.ok ? 'success' : 'error'}
                        title={webdavTestResult.ok ? 'WebDAV 连接测试通过' : 'WebDAV 连接测试失败'}
                        description={webdavTestResult.message}
                      />
                    )}
                  </div>
                )}
              </div>
            </section>
          </CardBody>

          <CardFooter className="justify-between flex-wrap">
            <span className="text-xs text-slate-500 dark:text-zinc-400">
              {dirty ? '有未保存的自动备份配置更改' : '保存后定时任务将立即生效'}
            </span>
            <Button type="submit" variant="primary" loading={saving} disabled={loading}>
              {saving ? '保存中...' : '保存自动备份设置'}
            </Button>
          </CardFooter>
        </form>

        {/* Section E: Local Rolling Archive List */}
        <div className="border-t border-slate-200 dark:border-zinc-800 p-4 sm:p-5 space-y-3.5">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="space-y-0.5 min-w-0">
              <div className="text-[13.5px] font-medium text-slate-900 dark:text-zinc-100 flex items-center gap-2">
                <FolderArchive className="size-4 text-blue-600 dark:text-blue-400 shrink-0" />
                本地备份归档列表（滚动留档）
                <Pill tone="neutral" mono>
                  {localFiles.length} 份
                </Pill>
              </div>
              {status?.resolvedLocalDir && (
                <p className="text-[11.5px] font-mono text-slate-500 dark:text-zinc-400 truncate">
                  {status.resolvedLocalDir}
                </p>
              )}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              loading={refreshingFiles}
              onClick={handleRefreshFiles}
            >
              {!refreshingFiles && <RefreshCw className="size-3" />}
              刷新列表
            </Button>
          </div>

          {localFiles.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-950/40 px-4 py-6 text-center space-y-1">
              <Archive className="size-5 mx-auto text-slate-400 dark:text-zinc-500" />
              <div className="text-xs font-medium text-slate-600 dark:text-zinc-300">
                暂无本地备份归档
              </div>
              <p className="text-[11.5px] text-slate-400 dark:text-zinc-500">
                点击右上角「立即备份」或开启定时计划后，本地滚动归档将在此列出。
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200/80 dark:divide-zinc-800 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/40 overflow-hidden">
              {localFiles.map((file) => (
                <div
                  key={file.fileName}
                  className="px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-zinc-900/60"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-medium font-mono text-slate-900 dark:text-zinc-100 break-all">
                        {file.fileName}
                      </span>
                      {file.encrypted && (
                        <Pill tone="info">
                          <Lock className="size-2.5" />
                          加密
                        </Pill>
                      )}
                      {file.includeCredentials && <Pill tone="warning">含凭证</Pill>}
                    </div>
                    <div className="flex items-center gap-3 text-[11.5px] font-mono text-slate-500 dark:text-zinc-400">
                      <span>{formatBytes(file.sizeBytes)}</span>
                      <span>{formatFullDateTime(file.modifiedAt)}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <a
                      href={api.getLocalBackupDownloadUrl(file.fileName)}
                      download={file.fileName}
                      className="inline-flex items-center justify-center h-7 px-2 text-[11.5px] gap-1 rounded-md font-medium whitespace-nowrap bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 hover:border-slate-300 dark:hover:border-zinc-600 shadow-xs"
                    >
                      <Download className="size-3" />
                      下载
                    </a>
                    <Button
                      type="button"
                      variant="secondary"
                      size="xs"
                      onClick={() => openRestoreModal(file)}
                    >
                      <RotateCcw className="size-3" />
                      一键还原
                    </Button>
                    <Button
                      type="button"
                      variant="danger-soft"
                      size="xs"
                      loading={deletingFileName === file.fileName}
                      onClick={() => handleDeleteLocalFile(file)}
                    >
                      {deletingFileName !== file.fileName && <Trash2 className="size-3" />}
                      删除
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Section F: Recent Backup Run History */}
        <div className="border-t border-slate-200 dark:border-zinc-800 p-4 sm:p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[13.5px] font-medium text-slate-900 dark:text-zinc-100 flex items-center gap-2">
              <History className="size-4 text-blue-600 dark:text-blue-400 shrink-0" />
              最近备份执行记录
              {history.length > 0 && (
                <Pill tone="neutral" mono>
                  {history.length} 条
                </Pill>
              )}
            </div>
            {history.length > 10 && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => setHistoryExpanded((v) => !v)}
              >
                {historyExpanded ? (
                  <>
                    <ChevronUp className="size-3" />
                    收起记录
                  </>
                ) : (
                  <>
                    <ChevronDown className="size-3" />
                    展开全部 {history.length} 条
                  </>
                )}
              </Button>
            )}
          </div>

          {history.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-950/40 px-4 py-5 text-center text-xs text-slate-400 dark:text-zinc-500">
              暂无自动或手动备份执行记录。
            </div>
          ) : (
            <div className="divide-y divide-slate-200/80 dark:divide-zinc-800 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/40 overflow-hidden">
              {visibleHistory.map((run) => (
                <div key={run.id} className="px-3.5 py-2.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-mono text-slate-700 dark:text-zinc-200">
                        {formatFullDateTime(run.startedAt)}
                      </span>
                      <Pill tone="neutral">{run.trigger === 'SCHEDULED' ? '定时' : '手动'}</Pill>
                      {renderRunStatusPill(run.status)}
                      {run.encrypted && (
                        <Pill tone="info">
                          <Lock className="size-2.5" />
                          加密
                        </Pill>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                      {run.localPath ? (
                        <Pill tone="success">
                          <HardDrive className="size-2.5" />
                          本地已存
                          {run.localPrunedCount > 0 ? ` · 清理 ${run.localPrunedCount}` : ''}
                        </Pill>
                      ) : (
                        <Pill tone="neutral">未写本地</Pill>
                      )}

                      {run.webdavUploaded ? (
                        <Pill tone="success">
                          <Cloud className="size-2.5" />
                          WebDAV 已传
                          {run.webdavPrunedCount > 0 ? ` · 清理 ${run.webdavPrunedCount}` : ''}
                        </Pill>
                      ) : run.webdavRemoteUrl ? (
                        <Pill tone="error">
                          <Cloud className="size-2.5" />
                          WebDAV 失败
                        </Pill>
                      ) : null}

                      {run.sizeBytes > 0 && (
                        <span className="font-mono text-slate-500 dark:text-zinc-400 pl-1">
                          {formatBytes(run.sizeBytes)}
                        </span>
                      )}
                    </div>
                  </div>

                  {run.fileName && (
                    <div className="text-[11px] font-mono text-slate-500 dark:text-zinc-400 truncate">
                      {run.fileName}
                    </div>
                  )}

                  {run.errorMessage && (
                    <div className="text-xs text-rose-600 dark:text-rose-400 leading-relaxed break-words">
                      {run.errorMessage}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>

      {/* One-click Local Archive Restore Modal */}
      <Modal
        open={Boolean(restoreTarget)}
        onClose={() => {
          if (!restoring) {
            setRestoreTarget(null);
            setRestorePassphrase('');
          }
        }}
        title="从本地归档一键还原"
        description="选择还原方式并确认，系统将通过 SQLite 原子事务安全写入数据。"
        size="md"
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={restoring}
              onClick={() => {
                setRestoreTarget(null);
                setRestorePassphrase('');
              }}
            >
              取消
            </Button>
            <Button
              type="button"
              variant={restoreMode === 'replace' ? 'danger-soft' : 'primary'}
              size="sm"
              loading={restoring}
              disabled={Boolean(restoreTarget?.encrypted && !restorePassphrase.trim())}
              onClick={handleConfirmRestore}
            >
              {!restoring && <RotateCcw className="size-3.5" />}
              {restoring
                ? '正在还原...'
                : restoreMode === 'replace'
                  ? '确认覆盖恢复'
                  : '确认合并还原'}
            </Button>
          </>
        }
      >
        {restoreTarget && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 p-3.5 space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-medium font-mono text-slate-900 dark:text-zinc-100 break-all">
                  {restoreTarget.fileName}
                </span>
                {restoreTarget.encrypted && (
                  <Pill tone="info">
                    <Lock className="size-2.5" />
                    AES-256-GCM 加密
                  </Pill>
                )}
                {restoreTarget.includeCredentials && <Pill tone="warning">含登录凭证</Pill>}
              </div>
              <div className="text-[11.5px] font-mono text-slate-500 dark:text-zinc-400">
                大小 {formatBytes(restoreTarget.sizeBytes)} · 生成于{' '}
                {formatFullDateTime(restoreTarget.modifiedAt)}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setRestoreMode('merge')}
                className={cn(
                  'rounded-xl border p-3 text-left transition-all cursor-pointer',
                  restoreMode === 'merge'
                    ? 'border-blue-500 bg-blue-50/40 dark:bg-blue-950/20 ring-1 ring-blue-500/20'
                    : 'border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-slate-300 dark:hover:border-zinc-700',
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-900 dark:text-zinc-100">
                    合并还原（推荐）
                  </span>
                  <Pill tone="success">保留现有数据</Pill>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1 leading-relaxed">
                  按 ID 合并写入账号、规则、映射与快照；脱敏归档自动保留本地有效登录凭证。
                </p>
              </button>

              <button
                type="button"
                onClick={() => setRestoreMode('replace')}
                className={cn(
                  'rounded-xl border p-3 text-left transition-all cursor-pointer',
                  restoreMode === 'replace'
                    ? 'border-rose-500 bg-rose-50/40 dark:bg-rose-950/20 ring-1 ring-rose-500/20'
                    : 'border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-slate-300 dark:hover:border-zinc-700',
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
                  清空本地全部账号、规则、映射与快照后，按该归档内容完整回滚。
                </p>
              </button>
            </div>

            {restoreTarget.encrypted && (
              <FormField
                label="备份解密口令"
                htmlFor="restore-local-passphrase"
                help="该本地归档使用 AES-256-GCM 加密，请输入备份时设置的加密口令。"
              >
                <div className="relative">
                  <Input
                    id="restore-local-passphrase"
                    type={showRestorePassphrase ? 'text' : 'password'}
                    autoComplete="current-password"
                    mono
                    value={restorePassphrase}
                    onChange={(e) => setRestorePassphrase(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && restorePassphrase.trim() && !restoring) {
                        e.preventDefault();
                        void handleConfirmRestore();
                      }
                    }}
                    placeholder="输入加密口令..."
                    className="pr-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRestorePassphrase((v) => !v)}
                    aria-label={showRestorePassphrase ? '隐藏口令' : '显示口令'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:text-zinc-500 dark:hover:text-zinc-200 cursor-pointer"
                  >
                    {showRestorePassphrase ? (
                      <EyeOff className="size-4" />
                    ) : (
                      <Eye className="size-4" />
                    )}
                  </button>
                </div>
              </FormField>
            )}
          </div>
        )}
      </Modal>
    </>
  );
}
