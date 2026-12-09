import type {
  AuthHealthStatus,
  MappingStatus,
  Platform,
  SyncMode,
  TrackVersionType,
  VersionPolicy,
} from '@tunesync/shared';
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

export function SyncModeBadge({ mode }: { mode: SyncMode }) {
  const tone: SemanticTone =
    mode === 'BIDIRECTIONAL' ? 'info' : mode === 'MIRROR' ? 'warning' : 'neutral';
  return <Pill tone={tone}>{SYNC_MODE_LABELS[mode]?.label ?? mode}</Pill>;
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
  return (
    <span
      className={`inline-flex items-center gap-1.5 pl-1 pr-2 py-0.5 text-[11.5px] font-medium rounded-full whitespace-nowrap shrink-0 ${PLATFORM_PILL_STYLES[platform]}`}
    >
      <PlatformLogo platform={platform} className="size-3.5" />
      {PLATFORM_LABELS[platform]}
    </span>
  );
}

const VERSION_STYLES: Record<TrackVersionType, { label: string; className: string }> = {
  STUDIO: {
    label: '录音室',
    className: 'bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300',
  },
  LIVE: {
    label: '现场 Live',
    className: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300',
  },
  ACOUSTIC: {
    label: '不插电',
    className: 'bg-teal-50 text-teal-700 dark:bg-teal-950/50 dark:text-teal-300',
  },
  REMIX: {
    label: 'Remix',
    className: 'bg-cyan-50 text-cyan-700 dark:bg-cyan-950/50 dark:text-cyan-300',
  },
  INSTRUMENTAL: {
    label: '伴奏',
    className: 'bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-300',
  },
  UNKNOWN: {
    label: '未知版本',
    className: 'bg-slate-100 text-slate-500 dark:bg-zinc-800 dark:text-zinc-400',
  },
};

export function VersionBadge({ version }: { version?: TrackVersionType }) {
  const cfg = VERSION_STYLES[version ?? 'UNKNOWN'];
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-[11.5px] font-medium rounded-md whitespace-nowrap shrink-0 ${cfg.className}`}
    >
      {cfg.label}
    </span>
  );
}

export function HealthBadge({ status }: { status: AuthHealthStatus }) {
  const map: Record<AuthHealthStatus, { label: string; tone: SemanticTone }> = {
    ACTIVE: { label: '正常', tone: 'success' },
    EXPIRED: { label: '已过期 / 未授权', tone: 'error' },
    RATE_LIMITED: { label: '限流中', tone: 'warning' },
    UNVERIFIED: { label: '待验证', tone: 'neutral' },
  };
  const cfg = map[status];
  return <StatusDot tone={cfg.tone} label={cfg.label} />;
}

export function MappingStatusBadge({ status }: { status: MappingStatus }) {
  const map: Record<MappingStatus, { label: string; tone: SemanticTone }> = {
    SYNCED: { label: '精确命中', tone: 'success' },
    DEGRADED: { label: '版本降级', tone: 'warning' },
    NEEDS_REVIEW: { label: '待人工确认', tone: 'info' },
    NOT_FOUND: { label: '未找到 / 无版权', tone: 'error' },
    IGNORED: { label: '已忽略', tone: 'neutral' },
  };
  const cfg = map[status];
  return <Pill tone={cfg.tone}>{cfg.label}</Pill>;
}

export function formatDuration(ms?: number): string {
  if (!ms || ms <= 0) return '--:--';
  const totalSec = Math.round(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
