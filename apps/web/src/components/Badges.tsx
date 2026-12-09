import type {
  AuthHealthStatus,
  MappingStatus,
  Platform,
  SyncMode,
  SyncRunStatus,
  TrackVersionType,
  VersionPolicy,
} from '@tunesync/shared';
import { useI18n } from '../lib/i18n';
import { Pill, StatusDot, type SemanticTone } from './ui';
import { PlatformLogo } from './PlatformLogos';

export const PLATFORM_LABELS: Record<Platform, string> = {
  qqmusic: 'QQ 音乐',
  netease: '网易云音乐',
  spotify: 'Spotify',
  apple_music: 'Apple Music',
  youtube_music: 'YouTube Music',
  tidal: 'Tidal',
  deezer: 'Deezer',
  qobuz: 'Qobuz',
  navidrome: 'Navidrome',
  jellyfin: 'Jellyfin',
  plex: 'Plex',
};

export const PLATFORM_LABELS_EN: Record<Platform, string> = {
  qqmusic: 'QQ Music',
  netease: 'NetEase Music',
  spotify: 'Spotify',
  apple_music: 'Apple Music',
  youtube_music: 'YouTube Music',
  tidal: 'Tidal',
  deezer: 'Deezer',
  qobuz: 'Qobuz',
  navidrome: 'Navidrome',
  jellyfin: 'Jellyfin',
  plex: 'Plex',
};

export function getPlatformLabel(platform: Platform, isEn: boolean): string {
  return isEn ? PLATFORM_LABELS_EN[platform] : PLATFORM_LABELS[platform];
}

export const SYNC_MODE_LABELS: Record<SyncMode, { label: string; desc: string }> = {
  APPEND_ONLY: {
    label: '单向只增',
    desc: '只将源歌单新增曲目追加到目标歌单，永不删除目标歌单已有歌曲',
  },
  MIRROR: {
    label: '主从镜像',
    desc: '源歌单删歌时同步移除目标歌单中由本工具写入的对应曲目（带 30% 安全熔断保护）',
  },
  BIDIRECTIONAL: {
    label: '双向同步',
    desc: '两端歌单新增与删除互相同步（基于三方快照差分，带双端 30% 防误删熔断）',
  },
};

export const SYNC_MODE_LABELS_EN: Record<SyncMode, { label: string; desc: string }> = {
  APPEND_ONLY: {
    label: 'Append Only',
    desc: 'Only appends newly added source tracks to the target playlist without ever deleting existing tracks',
  },
  MIRROR: {
    label: 'Mirror',
    desc: 'Removes tracks added by Tunesync from target when deleted from source (with 30% circuit breaker)',
  },
  BIDIRECTIONAL: {
    label: 'Bidirectional',
    desc: 'Syncs additions and removals in both directions using 3-way snapshot diffing (with 30% circuit breaker)',
  },
};

export function SyncModeBadge({ mode }: { mode: SyncMode }) {
  const { isEn } = useI18n();
  const tone: SemanticTone =
    mode === 'BIDIRECTIONAL' ? 'info' : mode === 'MIRROR' ? 'warning' : 'neutral';
  const labels = isEn ? SYNC_MODE_LABELS_EN : SYNC_MODE_LABELS;
  return <Pill tone={tone}>{labels[mode]?.label ?? mode}</Pill>;
}

export const VERSION_POLICY_LABELS: Record<VersionPolicy, { label: string; desc: string }> = {
  PREFER_STUDIO: {
    label: '优先录音室版',
    desc: '优先匹配录音室原版；找不到时降级为现场版并在审核页提示',
  },
  PREFER_LIVE: {
    label: '优先现场版',
    desc: '优先匹配 Live / 演唱会版；找不到时降级为录音室版',
  },
  KEEP_ORIGINAL: {
    label: '保持原版本',
    desc: '源歌单是 Live 就匹配 Live，是 Studio 就匹配 Studio',
  },
  STRICT_STUDIO: {
    label: '严格录音室版',
    desc: '仅自动写入录音室版；找不到则进入人工审核队列',
  },
  STRICT_LIVE: {
    label: '严格现场版',
    desc: '仅自动写入现场版；找不到则进入人工审核队列',
  },
};

export const VERSION_POLICY_LABELS_EN: Record<VersionPolicy, { label: string; desc: string }> = {
  PREFER_STUDIO: {
    label: 'Prefer Studio',
    desc: 'Matches studio recordings first; falls back to live versions and flags for review',
  },
  PREFER_LIVE: {
    label: 'Prefer Live',
    desc: 'Matches live/concert versions first; falls back to studio versions when unavailable',
  },
  KEEP_ORIGINAL: {
    label: 'Keep Original',
    desc: 'Matches live tracks to live versions and studio tracks to studio versions',
  },
  STRICT_STUDIO: {
    label: 'Strict Studio',
    desc: 'Only writes studio versions automatically; sends unmatched tracks to review queue',
  },
  STRICT_LIVE: {
    label: 'Strict Live',
    desc: 'Only writes live versions automatically; sends unmatched tracks to review queue',
  },
};

export function getVersionPolicyLabel(policy: VersionPolicy, isEn: boolean): string {
  const labels = isEn ? VERSION_POLICY_LABELS_EN : VERSION_POLICY_LABELS;
  return labels[policy]?.label ?? policy;
}

const PLATFORM_PILL_STYLES: Record<Platform, string> = {
  qqmusic: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  netease: 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300',
  spotify: 'bg-green-50 text-green-700 dark:bg-green-950/50 dark:text-green-300',
  apple_music: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
  youtube_music: 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300',
  tidal: 'bg-slate-100 text-slate-700 dark:bg-zinc-800 dark:text-zinc-200',
  deezer: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
  qobuz: 'bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300',
  navidrome: 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300',
  jellyfin: 'bg-cyan-50 text-cyan-700 dark:bg-cyan-950/50 dark:text-cyan-300',
  plex: 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
};

export function PlatformBadge({ platform }: { platform: Platform }) {
  const { isEn } = useI18n();
  return (
    <span
      className={`inline-flex items-center gap-1.5 pl-1 pr-2 py-0.5 text-[11.5px] font-medium rounded-full whitespace-nowrap shrink-0 ${PLATFORM_PILL_STYLES[platform]}`}
    >
      <PlatformLogo platform={platform} className="size-3.5" />
      {getPlatformLabel(platform, isEn)}
    </span>
  );
}

const VERSION_STYLES: Record<
  TrackVersionType,
  { zh: string; en: string; className: string }
> = {
  STUDIO: {
    zh: '录音室',
    en: 'Studio',
    className: 'bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300',
  },
  LIVE: {
    zh: '现场 Live',
    en: 'Live',
    className: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300',
  },
  ACOUSTIC: {
    zh: '不插电',
    en: 'Acoustic',
    className: 'bg-teal-50 text-teal-700 dark:bg-teal-950/50 dark:text-teal-300',
  },
  REMIX: {
    zh: 'Remix',
    en: 'Remix',
    className: 'bg-cyan-50 text-cyan-700 dark:bg-cyan-950/50 dark:text-cyan-300',
  },
  INSTRUMENTAL: {
    zh: '伴奏',
    en: 'Instrumental',
    className: 'bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-300',
  },
  UNKNOWN: {
    zh: '未知版本',
    en: 'Unknown',
    className: 'bg-slate-100 text-slate-500 dark:bg-zinc-800 dark:text-zinc-400',
  },
};

export function VersionBadge({ version }: { version?: TrackVersionType }) {
  const { t } = useI18n();
  const cfg = VERSION_STYLES[version ?? 'UNKNOWN'];
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-[11.5px] font-medium rounded-md whitespace-nowrap shrink-0 ${cfg.className}`}
    >
      {t(cfg.zh, cfg.en)}
    </span>
  );
}

export function HealthBadge({ status }: { status: AuthHealthStatus }) {
  const { t } = useI18n();
  const map: Record<AuthHealthStatus, { zh: string; en: string; tone: SemanticTone }> = {
    ACTIVE: { zh: '正常', en: 'Active', tone: 'success' },
    EXPIRED: { zh: '已过期 / 未授权', en: 'Expired', tone: 'error' },
    RATE_LIMITED: { zh: '限流中', en: 'Rate Limited', tone: 'warning' },
    UNVERIFIED: { zh: '待验证', en: 'Unverified', tone: 'neutral' },
  };
  const cfg = map[status];
  return <StatusDot tone={cfg.tone} label={t(cfg.zh, cfg.en)} />;
}

export function MappingStatusBadge({ status }: { status: MappingStatus }) {
  const { t } = useI18n();
  const map: Record<MappingStatus, { zh: string; en: string; tone: SemanticTone }> = {
    SYNCED: { zh: '精确命中', en: 'Synced', tone: 'success' },
    DEGRADED: { zh: '版本降级', en: 'Degraded', tone: 'warning' },
    NEEDS_REVIEW: { zh: '待人工确认', en: 'Needs Review', tone: 'info' },
    NOT_FOUND: { zh: '未找到 / 无版权', en: 'Not Found', tone: 'error' },
    IGNORED: { zh: '已忽略', en: 'Ignored', tone: 'neutral' },
  };
  const cfg = map[status];
  return <Pill tone={cfg.tone}>{t(cfg.zh, cfg.en)}</Pill>;
}

export function RunStatusBadge({
  status,
  className,
}: {
  status: SyncRunStatus;
  className?: string;
}) {
  const { t } = useI18n();
  const map: Record<
    SyncRunStatus,
    { zh: string; en: string; tone: SemanticTone; pulse?: boolean }
  > = {
    SUCCESS: { zh: '完成', en: 'Success', tone: 'success' },
    PARTIAL: { zh: '部分完成', en: 'Partial', tone: 'warning' },
    FAILED: { zh: '失败', en: 'Failed', tone: 'error' },
    RUNNING: { zh: '同步中', en: 'Running', tone: 'info', pulse: true },
  };
  const cfg = map[status];
  return (
    <StatusDot
      tone={cfg.tone}
      pulse={cfg.pulse}
      label={t(cfg.zh, cfg.en)}
      className={className}
    />
  );
}

export function formatDuration(ms?: number): string {
  if (!ms || ms <= 0) return '--:--';
  const totalSec = Math.round(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
