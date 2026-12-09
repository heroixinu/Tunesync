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
import { useI18n } from '../lib/i18n';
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

const BASE_MINUTE_VALUES = ['00', '15', '30', '45'];

interface WebdavPreset {
  id: string;
  labelZh: string;
  labelEn: string;
  urlPlaceholder: string;
  sampleUrl: string;
  defaultSubfolder: string;
  hintZh: string;
  hintEn: string;
}

const WEBDAV_PRESETS: WebdavPreset[] = [
  {
    id: 'jianguoyun',
    labelZh: '坚果云',
    labelEn: 'Jianguoyun',
    urlPlaceholder: 'https://dav.jianguoyun.com/dav/',
    sampleUrl: 'https://dav.jianguoyun.com/dav/',
    defaultSubfolder: 'TunesyncBackups',
    hintZh:
      '坚果云需在「账户信息 > 安全选项 > 第三方应用管理」中生成独立应用密码，请勿使用登录密码。',
    hintEn:
      'For Jianguoyun, generate a dedicated app password under "Account Info > Security > Third-Party Apps" instead of using your login password.',
  },
  {
    id: 'alist',
    labelZh: 'Alist',
    labelEn: 'Alist',
    urlPlaceholder: 'http://127.0.0.1:5244/dav/',
    sampleUrl: 'http://127.0.0.1:5244/dav/',
    defaultSubfolder: 'tunesync-backups',
    hintZh:
      'Alist 默认 WebDAV 入口为 /dav/，请在 Alist 用户管理中为该账号开启 WebDAV 写入与删除权限。',
    hintEn:
      'Alist defaults to /dav/ for WebDAV. Enable WebDAV write and delete permissions for this user in Alist User Management.',
  },
  {
    id: 'synology',
    labelZh: '群晖 NAS',
    labelEn: 'Synology NAS',
    urlPlaceholder: 'https://your-nas.local:5006/',
    sampleUrl: 'https://your-nas.local:5006/',
    defaultSubfolder: 'backups/tunesync',
    hintZh: '群晖需在套件中心安装并启用 WebDAV Server（默认 HTTPS 端口 5006，HTTP 端口 5005）。',
    hintEn:
      'Install and enable WebDAV Server in Synology Package Center (default HTTPS port 5006, HTTP port 5005).',
  },
  {
    id: 'fnos',
    labelZh: '飞牛 NAS',
    labelEn: 'fnOS NAS',
    urlPlaceholder: 'http://fnos.local:5005/',
    sampleUrl: 'http://fnos.local:5005/',
    defaultSubfolder: 'tunesync-backups',
    hintZh:
      '飞牛 fnOS 可在「系统设置 > 文件共享协议 > WebDAV」中启用服务并确认端口与目录读写权限。',
    hintEn:
      'Enable WebDAV in fnOS under "System Settings > File Sharing > WebDAV" and verify the port and directory read/write permissions.',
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
  const { t } = useI18n();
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

  const hourOptions = useMemo<SelectOption[]>(
    () =>
      Array.from({ length: 24 }, (_, idx) => {
        const val = String(idx).padStart(2, '0');
        return { value: val, label: t(`${val} 时`, `${val}h`) };
      }),
    [t],
  );

  const dayOfWeekOptions = useMemo<SelectOption[]>(
    () => [
      { value: '0', label: t('每周日', 'Every Sunday') },
      { value: '1', label: t('每周一', 'Every Monday') },
      { value: '2', label: t('每周二', 'Every Tuesday') },
      { value: '3', label: t('每周三', 'Every Wednesday') },
      { value: '4', label: t('每周四', 'Every Thursday') },
      { value: '5', label: t('每周五', 'Every Friday') },
      { value: '6', label: t('每周六', 'Every Saturday') },
    ],
    [t],
  );

  const minuteOptions = useMemo<SelectOption[]>(() => {
    const set = new Set(BASE_MINUTE_VALUES);
    set.add(minute);
    return Array.from(set)
      .sort()
      .map((val) => ({ value: val, label: t(`${val} 分`, `${val}m`) }));
  }, [minute, t]);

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
      onNotify(
        t('加密口令至少需要 6 位字符', 'Encryption passphrase must be at least 6 characters'),
        true,
      );
      return;
    }
    const willHavePassphrase =
      rawPass.length >= 6 ||
      (Boolean(form.hasEncryptionPassphrase) && !form.clearEncryptionPassphrase);
    if (form.encryptionEnabled && !willHavePassphrase) {
      onNotify(
        t(
          '启用备份文件加密时，请先设置至少 6 位的加密口令',
          'Set an encryption passphrase of at least 6 characters before enabling encryption',
        ),
        true,
      );
      return;
    }
    if (form.enabled && !form.localEnabled && !form.webdavEnabled) {
      onNotify(
        t(
          '请至少开启「本地滚动备份」或「WebDAV 自动上传」其中一项',
          'Enable at least one destination: Local Rolling Backup or WebDAV Auto-Upload',
        ),
        true,
      );
      return;
    }

    setSaving(true);
    try {
      const savedStatus = await api.saveAutoBackupSettings(buildSubmitPayload());
      applyServerStatus(savedStatus, true);
      setWebdavTestResult(null);
      onNotify(t('定时自动备份设置已保存', 'Scheduled auto-backup settings saved'));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSaving(false);
    }
  };

  const handleTestWebdav = async () => {
    if (!form.webdavUrl.trim()) {
      setWebdavTestResult({
        ok: false,
        message: t('请先填写 WebDAV 服务器地址', 'Please enter a WebDAV server URL first'),
      });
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
        if (res.run.localPath) parts.push(t('本地归档成功', 'saved locally'));
        if (res.run.webdavUploaded) parts.push(t('WebDAV 上传成功', 'uploaded to WebDAV'));
        onNotify(
          t(
            `手动备份完成：${res.run.fileName}（${formatBytes(res.run.sizeBytes)}${parts.length ? `，${parts.join('，')}` : ''}）`,
            `Manual backup completed: ${res.run.fileName} (${formatBytes(res.run.sizeBytes)}${parts.length ? `, ${parts.join(', ')}` : ''})`,
          ),
        );
      } else if (res.run.status === 'PARTIAL') {
        onNotify(
          t(
            `备份部分完成：${res.run.errorMessage ?? '部分目标写入失败，请查看执行记录'}`,
            `Backup partially completed: ${res.run.errorMessage ?? 'Some targets failed; check run history'}`,
          ),
          true,
        );
      } else {
        onNotify(
          t(
            `备份失败：${res.run.errorMessage ?? '请检查配置与执行记录'}`,
            `Backup failed: ${res.run.errorMessage ?? 'Check configuration and run history'}`,
          ),
          true,
        );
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
    if (
      !confirm(
        t(
          `确定删除本地备份归档「${file.fileName}」吗？此操作不可撤销。`,
          `Delete local backup archive "${file.fileName}"? This action cannot be undone.`,
        ),
      )
    ) {
      return;
    }
    setDeletingFileName(file.fileName);
    try {
      const res = await api.deleteLocalBackup(file.fileName);
      setStatus((prev) => (prev ? { ...prev, localFiles: res.localFiles } : prev));
      onNotify(
        t(`已删除本地归档「${file.fileName}」`, `Deleted local archive "${file.fileName}"`),
      );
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
      onNotify(
        t(
          '该归档已加密，请输入解密口令',
          'This archive is encrypted. Please enter the decryption passphrase',
        ),
        true,
      );
      return;
    }
    if (
      restoreMode === 'replace' &&
      !confirm(
        t(
          `确定以「覆盖恢复」模式还原「${restoreTarget.fileName}」吗？\n\n本地现有的全部账号、同步规则、曲目映射与快照将被清空并替换为该归档内容。`,
          `Restore "${restoreTarget.fileName}" in Replace mode?\n\nAll existing local accounts, sync rules, track mappings, and snapshots will be cleared and replaced with this archive.`,
        ),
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
      return <Pill tone="neutral">{t('加载中...', 'Loading...')}</Pill>;
    }
    if (status?.settings.enabled) {
      return (
        <Pill tone="success">
          <CalendarClock className="size-3" />
          {status.nextRunAt
            ? t(
                `已开启 · 下次 ${formatShortDateTime(status.nextRunAt)}`,
                `Enabled · Next ${formatShortDateTime(status.nextRunAt)}`,
              )
            : t('已开启', 'Enabled')}
        </Pill>
      );
    }
    return <Pill tone="neutral">{t('未开启', 'Disabled')}</Pill>;
  }, [loading, status, t]);

  const renderRunStatusPill = (runStatus: AutoBackupRunRecord['status']) => {
    if (runStatus === 'SUCCESS') return <Pill tone="success">{t('成功', 'Success')}</Pill>;
    if (runStatus === 'PARTIAL') return <Pill tone="warning">{t('部分失败', 'Partial')}</Pill>;
    return <Pill tone="error">{t('失败', 'Failed')}</Pill>;
  };

  return (
    <>
      <Card>
        <CardHeader
          title={t('定时自动备份与远程留档', 'Scheduled Auto-Backup & Remote Archive')}
          description={t(
            '支持按天或按周自动备份到本地滚动目录及 WebDAV 网盘，可启用独立口令加密。',
            'Automatically back up daily or weekly to a local rolling folder and WebDAV storage, with optional passphrase encryption.',
          )}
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
                {runningNow || status?.running
                  ? t('备份中...', 'Backing up...')
                  : t('立即备份', 'Back Up Now')}
              </Button>
            </div>
          }
        />

        <form onSubmit={handleSave}>
          <CardBody className="space-y-6">
            {loadError && (
              <AlertBanner
                tone="error"
                title={t('加载自动备份状态失败', 'Failed to load auto-backup status')}
                description={loadError}
                action={
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    onClick={() => void loadStatus(true).catch(() => {})}
                  >
                    {t('重试', 'Retry')}
                  </Button>
                }
              />
            )}

            {/* Section A: Scheduled Plan */}
            <section className="space-y-4">
              <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-slate-700 dark:text-zinc-300">
                <CalendarClock className="size-3.5 text-blue-600 dark:text-blue-400" />
                {t('定时计划', 'Schedule')}
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/50 p-4 space-y-4">
                <ToggleSwitch
                  checked={form.enabled}
                  onChange={(enabled) => updateForm({ enabled })}
                  label={t('启用定时自动备份', 'Enable scheduled auto-backup')}
                  description={t(
                    '按设定周期在后台自动导出快照并写入已启用的存储目标。',
                    'Automatically export snapshots in the background on schedule and write them to enabled targets.',
                  )}
                />

                {/* Frequency Selector Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200/80 dark:border-zinc-800">
                  {(
                    [
                      {
                        value: 'daily' as AutoBackupFrequency,
                        title: t('每天自动备份', 'Daily Backup'),
                        desc: t(
                          '每日定时执行一次全量配置与曲目映射归档，适合高频同步场景。',
                          'Run a full configuration and track-mapping archive every day. Ideal for frequent syncs.',
                        ),
                        icon: CalendarClock,
                      },
                      {
                        value: 'weekly' as AutoBackupFrequency,
                        title: t('每周自动备份', 'Weekly Backup'),
                        desc: t(
                          '每周固定日期定时归档，兼顾存储占用与长期灾备留档。',
                          'Archive on a fixed day each week, balancing storage usage with long-term recovery.',
                        ),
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
                    <FormField label={t('每周执行日', 'Day of Week')} htmlFor="autobackup-dow">
                      <Select
                        id="autobackup-dow"
                        value={String(form.dayOfWeek)}
                        options={dayOfWeekOptions}
                        onValueChange={(val) => updateForm({ dayOfWeek: Number(val) })}
                      />
                    </FormField>
                  )}

                  <FormField label={t('执行小时', 'Hour')} htmlFor="autobackup-hour">
                    <Select
                      id="autobackup-hour"
                      mono
                      value={hour}
                      options={hourOptions}
                      onValueChange={(nextHour) =>
                        updateForm({ timeOfDay: `${nextHour}:${minute}` })
                      }
                    />
                  </FormField>

                  <FormField label={t('执行分钟', 'Minute')} htmlFor="autobackup-minute">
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
                    {t('备份内容与通知选项', 'Backup Contents & Notifications')}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-slate-600 dark:text-zinc-300">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={form.includeCredentials}
                        onChange={(e) => updateForm({ includeCredentials: e.target.checked })}
                        className="rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500"
                      />
                      {t('包含账号登录凭证与 API Key', 'Include account credentials & API keys')}
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={form.includeHistory}
                        onChange={(e) => updateForm({ includeHistory: e.target.checked })}
                        className="rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500"
                      />
                      {t('包含同步执行历史记录', 'Include sync run history')}
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={form.notifyOnFailure}
                        onChange={(e) => updateForm({ notifyOnFailure: e.target.checked })}
                        className="rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500"
                      />
                      {t('备份失败时发送通知', 'Notify on backup failure')}
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={form.notifyOnSuccess}
                        onChange={(e) => updateForm({ notifyOnSuccess: e.target.checked })}
                        className="rounded border-slate-300 dark:border-zinc-600 text-blue-600 focus:ring-blue-500"
                      />
                      {t('备份成功时也发送通知', 'Also notify on backup success')}
                    </label>
                  </div>
                </div>

                {form.includeCredentials && !form.encryptionEnabled && (
                  <AlertBanner
                    tone="warning"
                    title={t('建议同时开启独立口令加密', 'Passphrase encryption recommended')}
                    description={t(
                      '已勾选包含登录凭证与 API Key，未加密的备份文件会以明文保存凭证。若开启 WebDAV 上传或跨设备留档，强烈建议在下方启用 AES-256-GCM 文件加密。',
                      'Credentials and API keys are stored in plaintext when encryption is off. If using WebDAV upload or cross-device storage, strongly consider enabling AES-256-GCM encryption below.',
                    )}
                  />
                )}
              </div>
            </section>

            {/* Section B: Passphrase Encryption */}
            <section className="space-y-4 pt-5 border-t border-slate-200 dark:border-zinc-800">
              <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-slate-700 dark:text-zinc-300">
                <KeyRound className="size-3.5 text-blue-600 dark:text-blue-400" />
                {t('独立口令加密（scrypt + AES-256-GCM）', 'Passphrase Encryption (scrypt + AES-256-GCM)')}
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/50 p-4 space-y-4">
                <ToggleSwitch
                  checked={form.encryptionEnabled}
                  onChange={(encryptionEnabled) => updateForm({ encryptionEnabled })}
                  label={t('启用备份文件加密', 'Encrypt backup files')}
                  description={t(
                    '使用独立自定义口令派生密钥并对整份备份执行认证加密，输出为 .enc.json 文件。',
                    'Derive a key from your custom passphrase and apply authenticated encryption to output a .enc.json file.',
                  )}
                />

                {form.encryptionEnabled && (
                  <div className="space-y-3 pt-2 border-t border-slate-200/80 dark:border-zinc-800">
                    <FormField
                      label={t('备份加密口令', 'Encryption Passphrase')}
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
                            {t('清除口令', 'Clear')}
                          </Button>
                        ) : form.clearEncryptionPassphrase ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            onClick={() => updateForm({ clearEncryptionPassphrase: false })}
                          >
                            {t('撤销清除', 'Undo Clear')}
                          </Button>
                        ) : undefined
                      }
                      help={
                        form.clearEncryptionPassphrase
                          ? t(
                              '已标记清除旧口令，请输入新口令或先关闭加密后再保存。',
                              'Marked to clear the existing passphrase. Enter a new passphrase or disable encryption before saving.',
                            )
                          : form.hasEncryptionPassphrase
                            ? t(
                                '当前已在服务端加密保存口令，留空则继续沿用原口令；输入新内容将覆盖原口令。',
                                'Passphrase is saved encrypted on the server. Leave blank to keep it, or enter a new one to overwrite.',
                              )
                            : t(
                                '至少 6 位字符。请妥善保管该口令，跨机器还原加密备份时必须输入同一口令。',
                                'At least 6 characters. Keep this passphrase safe; it is required to restore encrypted backups on another machine.',
                              )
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
                              ? t(
                                  '已配置加密口令（留空保持不变）',
                                  'Passphrase configured (leave blank to keep)',
                                )
                              : t(
                                  '请输入至少 6 位自定义加密口令...',
                                  'Enter a custom passphrase (min 6 chars)...',
                                )
                          }
                          className="pr-9"
                        />
                        <button
                          type="button"
                          onClick={() => setShowEncPassphrase((v) => !v)}
                          aria-label={
                            showEncPassphrase
                              ? t('隐藏口令', 'Hide passphrase')
                              : t('显示口令', 'Show passphrase')
                          }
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
                      title={t('安全存放于网盘与公有云', 'Safe for Cloud Drives & Public Storage')}
                      description={t(
                        '加密后的 .enc.json 文件采用 scrypt 密钥派生与 AES-256-GCM 认证加密，即使包含音乐平台凭证与 API Key，也可安心存放在坚果云、Alist、群晖/飞牛 NAS 或公有云存储中。',
                        'Encrypted .enc.json archives use scrypt key derivation and AES-256-GCM authenticated encryption, keeping them safe on Jianguoyun, Alist, Synology/fnOS NAS, or cloud drives even when credentials are included.',
                      )}
                    />
                  </div>
                )}
              </div>
            </section>

            {/* Section C: Local Rolling Archive */}
            <section className="space-y-4 pt-5 border-t border-slate-200 dark:border-zinc-800">
              <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-slate-700 dark:text-zinc-300">
                <HardDrive className="size-3.5 text-blue-600 dark:text-blue-400" />
                {t('本地滚动留档', 'Local Rolling Archive')}
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/50 p-4 space-y-4">
                <ToggleSwitch
                  checked={form.localEnabled}
                  onChange={(localEnabled) => updateForm({ localEnabled })}
                  label={t('启用本地滚动备份', 'Enable local rolling backup')}
                  description={t(
                    '自动写入本地目录并按保留份数滚动清理过期备份，支持在页面直接下载或一键还原。',
                    'Automatically write backups to a local directory and prune older archives by retention count. Supports direct download and one-click restore.',
                  )}
                />

                {form.localEnabled && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-200/80 dark:border-zinc-800">
                    <FormField
                      label={t('本地备份目录', 'Local Backup Directory')}
                      htmlFor="autobackup-local-dir"
                      className="sm:col-span-2"
                      help={
                        status?.resolvedLocalDir
                          ? t(
                              `留空使用默认目录：${status.resolvedLocalDir}`,
                              `Leave blank for default: ${status.resolvedLocalDir}`,
                            )
                          : t(
                              '留空将使用数据目录下的 backups 子目录。',
                              'Leave blank to use the backups subfolder in the data directory.',
                            )
                      }
                    >
                      <Input
                        id="autobackup-local-dir"
                        mono
                        value={form.localDir}
                        onChange={(e) => updateForm({ localDir: e.target.value })}
                        placeholder={
                          status?.resolvedLocalDir
                            ? t(
                                `默认：${status.resolvedLocalDir}`,
                                `Default: ${status.resolvedLocalDir}`,
                              )
                            : t('默认：data/backups', 'Default: data/backups')
                        }
                      />
                    </FormField>

                    <FormField
                      label={t('保留最近份数', 'Retention Count')}
                      htmlFor="autobackup-local-retention"
                      help={t(
                        '范围 1~100 份，超出自动清理最早归档。',
                        'Range 1 to 100; oldest archives are automatically pruned.',
                      )}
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
                {t('WebDAV 远程同步', 'WebDAV Remote Sync')}
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/50 p-4 space-y-4">
                <ToggleSwitch
                  checked={form.webdavEnabled}
                  onChange={(webdavEnabled) => updateForm({ webdavEnabled })}
                  label={t('启用 WebDAV 自动上传', 'Enable WebDAV auto-upload')}
                  description={t(
                    '每次自动或手动备份完成后同步上传到兼容 WebDAV 的网盘或私有 NAS，并自动按份数滚动清理远端旧归档。',
                    'Upload every scheduled or manual backup to a WebDAV cloud drive or NAS and automatically prune older remote archives.',
                  )}
                />

                {form.webdavEnabled && (
                  <div className="space-y-4 pt-2 border-t border-slate-200/80 dark:border-zinc-800">
                    {/* Quick Preset Chips */}
                    <div className="space-y-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                          {t('常用服务端预设：', 'Server presets:')}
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
                              {t(preset.labelZh, preset.labelEn)}
                            </button>
                          );
                        })}
                      </div>
                      {activePreset && (
                        <p className="text-[11.5px] leading-relaxed text-slate-500 dark:text-zinc-400">
                          {t(activePreset.hintZh, activePreset.hintEn)}
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <FormField
                        label={t('WebDAV 地址 (URL)', 'WebDAV URL')}
                        htmlFor="autobackup-webdav-url"
                        className="sm:col-span-2"
                        help={t(
                          '填写 WebDAV 根地址或目标目录地址（支持 HTTP / HTTPS）。',
                          'Enter the WebDAV root or target directory URL (HTTP / HTTPS).',
                        )}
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
                        label={t('远端目录（可选）', 'Remote Subfolder (Optional)')}
                        htmlFor="autobackup-webdav-dir"
                        help={t(
                          '自动在远端创建子目录，留空则直存根路径。',
                          'Created automatically on remote; leave blank to save at root.',
                        )}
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
                      <FormField label={t('用户名', 'Username')} htmlFor="autobackup-webdav-user">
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
                        label={t('密码 / 应用密码', 'Password / App Password')}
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
                              {t('清除', 'Clear')}
                            </Button>
                          ) : form.clearWebdavPassword ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              onClick={() => updateForm({ clearWebdavPassword: false })}
                            >
                              {t('撤销清除', 'Undo Clear')}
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
                                ? t(
                                    '已配置密码，留空保持不变',
                                    'Password saved (leave blank to keep)',
                                  )
                                : t('输入 WebDAV 密码...', 'Enter WebDAV password...')
                            }
                            className="pr-9"
                          />
                          <button
                            type="button"
                            onClick={() => setShowWebdavPassword((v) => !v)}
                            aria-label={
                              showWebdavPassword
                                ? t('隐藏密码', 'Hide password')
                                : t('显示密码', 'Show password')
                            }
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
                        label={t('远端保留份数', 'Remote Retention')}
                        htmlFor="autobackup-webdav-retention"
                        help={t('范围 1~100 份。', 'Range: 1 to 100 archives.')}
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
                        {t(
                          '密码仅在服务端使用本地主密钥加密保存，不会回传浏览器。',
                          'Passwords are encrypted on the server with the local master key and never sent back to the browser.',
                        )}
                      </span>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        loading={testingWebdav}
                        onClick={handleTestWebdav}
                      >
                        {!testingWebdav && <Wifi className="size-3.5" />}
                        {testingWebdav
                          ? t('测试连接中...', 'Testing...')
                          : t('测试 WebDAV 连接', 'Test WebDAV Connection')}
                      </Button>
                    </div>

                    {webdavTestResult && (
                      <AlertBanner
                        tone={webdavTestResult.ok ? 'success' : 'error'}
                        title={
                          webdavTestResult.ok
                            ? t('WebDAV 连接测试通过', 'WebDAV connection succeeded')
                            : t('WebDAV 连接测试失败', 'WebDAV connection failed')
                        }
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
              {dirty
                ? t('有未保存的自动备份配置更改', 'Unsaved auto-backup changes')
                : t('保存后定时任务将立即生效', 'Schedule takes effect immediately after saving')}
            </span>
            <Button type="submit" variant="primary" loading={saving} disabled={loading}>
              {saving
                ? t('保存中...', 'Saving...')
                : t('保存自动备份设置', 'Save Auto-Backup Settings')}
            </Button>
          </CardFooter>
        </form>

        {/* Section E: Local Rolling Archive List */}
        <div className="border-t border-slate-200 dark:border-zinc-800 p-4 sm:p-5 space-y-3.5">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="space-y-0.5 min-w-0">
              <div className="text-[13.5px] font-medium text-slate-900 dark:text-zinc-100 flex items-center gap-2">
                <FolderArchive className="size-4 text-blue-600 dark:text-blue-400 shrink-0" />
                {t('本地备份归档列表（滚动留档）', 'Local Backup Archives (Rolling)')}
                <Pill tone="neutral" mono>
                  {t(`${localFiles.length} 份`, `${localFiles.length}`)}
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
              {t('刷新列表', 'Refresh')}
            </Button>
          </div>

          {localFiles.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-950/40 px-4 py-6 text-center space-y-1">
              <Archive className="size-5 mx-auto text-slate-400 dark:text-zinc-500" />
              <div className="text-xs font-medium text-slate-600 dark:text-zinc-300">
                {t('暂无本地备份归档', 'No local backup archives yet')}
              </div>
              <p className="text-[11.5px] text-slate-400 dark:text-zinc-500">
                {t(
                  '点击右上角「立即备份」或开启定时计划后，本地滚动归档将在此列出。',
                  'Click "Back Up Now" above or enable a schedule to see local archives listed here.',
                )}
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
                          {t('加密', 'Encrypted')}
                        </Pill>
                      )}
                      {file.includeCredentials && (
                        <Pill tone="warning">{t('含凭证', 'With Credentials')}</Pill>
                      )}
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
                      {t('下载', 'Download')}
                    </a>
                    <Button
                      type="button"
                      variant="secondary"
                      size="xs"
                      onClick={() => openRestoreModal(file)}
                    >
                      <RotateCcw className="size-3" />
                      {t('一键还原', 'Restore')}
                    </Button>
                    <Button
                      type="button"
                      variant="danger-soft"
                      size="xs"
                      loading={deletingFileName === file.fileName}
                      onClick={() => handleDeleteLocalFile(file)}
                    >
                      {deletingFileName !== file.fileName && <Trash2 className="size-3" />}
                      {t('删除', 'Delete')}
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
              {t('最近备份执行记录', 'Recent Backup Runs')}
              {history.length > 0 && (
                <Pill tone="neutral" mono>
                  {t(`${history.length} 条`, `${history.length}`)}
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
                    {t('收起记录', 'Collapse')}
                  </>
                ) : (
                  <>
                    <ChevronDown className="size-3" />
                    {t(`展开全部 ${history.length} 条`, `Show all ${history.length}`)}
                  </>
                )}
              </Button>
            )}
          </div>

          {history.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-950/40 px-4 py-5 text-center text-xs text-slate-400 dark:text-zinc-500">
              {t('暂无自动或手动备份执行记录。', 'No scheduled or manual backup runs yet.')}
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
                      <Pill tone="neutral">
                        {run.trigger === 'SCHEDULED'
                          ? t('定时', 'Scheduled')
                          : t('手动', 'Manual')}
                      </Pill>
                      {renderRunStatusPill(run.status)}
                      {run.encrypted && (
                        <Pill tone="info">
                          <Lock className="size-2.5" />
                          {t('加密', 'Encrypted')}
                        </Pill>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                      {run.localPath ? (
                        <Pill tone="success">
                          <HardDrive className="size-2.5" />
                          {t('本地已存', 'Saved locally')}
                          {run.localPrunedCount > 0
                            ? t(` · 清理 ${run.localPrunedCount}`, ` · Pruned ${run.localPrunedCount}`)
                            : ''}
                        </Pill>
                      ) : (
                        <Pill tone="neutral">{t('未写本地', 'Local skipped')}</Pill>
                      )}

                      {run.webdavUploaded ? (
                        <Pill tone="success">
                          <Cloud className="size-2.5" />
                          {t('WebDAV 已传', 'WebDAV uploaded')}
                          {run.webdavPrunedCount > 0
                            ? t(` · 清理 ${run.webdavPrunedCount}`, ` · Pruned ${run.webdavPrunedCount}`)
                            : ''}
                        </Pill>
                      ) : run.webdavRemoteUrl ? (
                        <Pill tone="error">
                          <Cloud className="size-2.5" />
                          {t('WebDAV 失败', 'WebDAV failed')}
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
        title={t('从本地归档一键还原', 'Restore from Local Archive')}
        description={t(
          '选择还原方式并确认，系统将通过 SQLite 原子事务安全写入数据。',
          'Choose a restore mode and confirm. Changes are applied safely inside an atomic SQLite transaction.',
        )}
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
              {t('取消', 'Cancel')}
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
                ? t('正在还原...', 'Restoring...')
                : restoreMode === 'replace'
                  ? t('确认覆盖恢复', 'Confirm Replace Restore')
                  : t('确认合并还原', 'Confirm Merge Restore')}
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
                    {t('AES-256-GCM 加密', 'AES-256-GCM Encrypted')}
                  </Pill>
                )}
                {restoreTarget.includeCredentials && (
                  <Pill tone="warning">{t('含登录凭证', 'Includes Credentials')}</Pill>
                )}
              </div>
              <div className="text-[11.5px] font-mono text-slate-500 dark:text-zinc-400">
                {t(
                  `大小 ${formatBytes(restoreTarget.sizeBytes)} · 生成于 ${formatFullDateTime(restoreTarget.modifiedAt)}`,
                  `Size ${formatBytes(restoreTarget.sizeBytes)} · Created ${formatFullDateTime(restoreTarget.modifiedAt)}`,
                )}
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
                    {t('合并还原（推荐）', 'Merge Restore (Recommended)')}
                  </span>
                  <Pill tone="success">{t('保留现有数据', 'Keeps existing data')}</Pill>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1 leading-relaxed">
                  {t(
                    '按 ID 合并写入账号、规则、映射与快照；脱敏归档自动保留本地有效登录凭证。',
                    'Merges accounts, rules, mappings, and snapshots by ID; sanitized archives keep your local credentials intact.',
                  )}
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
                    {t('覆盖恢复', 'Replace Restore')}
                  </span>
                  <Pill tone="error">{t('清空后还原', 'Clears existing data')}</Pill>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1 leading-relaxed">
                  {t(
                    '清空本地全部账号、规则、映射与快照后，按该归档内容完整回滚。',
                    'Clears all local accounts, rules, mappings, and snapshots, then restores completely from this archive.',
                  )}
                </p>
              </button>
            </div>

            {restoreTarget.encrypted && (
              <FormField
                label={t('备份解密口令', 'Decryption Passphrase')}
                htmlFor="restore-local-passphrase"
                help={t(
                  '该本地归档使用 AES-256-GCM 加密，请输入备份时设置的加密口令。',
                  'This archive is encrypted with AES-256-GCM. Enter the passphrase set when creating the backup.',
                )}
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
                    placeholder={t('输入加密口令...', 'Enter encryption passphrase...')}
                    className="pr-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRestorePassphrase((v) => !v)}
                    aria-label={
                      showRestorePassphrase
                        ? t('隐藏口令', 'Hide passphrase')
                        : t('显示口令', 'Show passphrase')
                    }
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
