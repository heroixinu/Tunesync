import type { Platform } from '@tunesync/shared';
import spotifySvg from '../assets/spotify.svg';
import appleMusicSvg from '../assets/applemusic.svg';
import qqMusicSvg from '../assets/qqmusic.svg';
import neteaseSvg from '../assets/netease.svg';
import youtubeMusicSvg from '../assets/youtubemusic.svg';
import qishuiPng from '../assets/qishui.png';
import { cn } from './ui';

export type PlatformLogoKey = Platform | 'qishui';

interface PlatformLogoProps {
  platform: PlatformLogoKey;
  className?: string;
}

const PLATFORM_ASSETS: Record<PlatformLogoKey, { src: string; alt: string; rounded?: boolean }> = {
  spotify: { src: spotifySvg, alt: 'Spotify' },
  apple_music: { src: appleMusicSvg, alt: 'Apple Music' },
  qqmusic: { src: qqMusicSvg, alt: 'QQ 音乐' },
  netease: { src: neteaseSvg, alt: '网易云音乐' },
  youtube_music: { src: youtubeMusicSvg, alt: 'YouTube Music' },
  qishui: { src: qishuiPng, alt: '汽水音乐', rounded: true },
};

export function PlatformLogo({ platform, className }: PlatformLogoProps) {
  const { src, alt, rounded } = PLATFORM_ASSETS[platform];
  return (
    <img
      src={src}
      alt={alt}
      draggable={false}
      className={cn(
        'size-5 shrink-0 object-contain select-none',
        rounded && 'rounded-[22%] object-cover',
        className,
      )}
    />
  );
}
