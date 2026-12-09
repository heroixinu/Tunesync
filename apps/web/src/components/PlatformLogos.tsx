import type { Platform } from '@tunesync/shared';
import spotifySvg from '../assets/spotify.svg';
import appleMusicSvg from '../assets/applemusic.svg';
import qqMusicSvg from '../assets/qqmusic.svg';
import neteaseSvg from '../assets/netease.svg';
import youtubeMusicSvg from '../assets/youtubemusic.svg';
import { cn } from './ui';

interface PlatformLogoProps {
  platform: Platform;
  className?: string;
}

const PLATFORM_ASSETS: Record<Platform, { src: string; alt: string }> = {
  spotify: { src: spotifySvg, alt: 'Spotify' },
  apple_music: { src: appleMusicSvg, alt: 'Apple Music' },
  qqmusic: { src: qqMusicSvg, alt: 'QQ 音乐' },
  netease: { src: neteaseSvg, alt: '网易云音乐' },
  youtube_music: { src: youtubeMusicSvg, alt: 'YouTube Music' },
};

export function PlatformLogo({ platform, className }: PlatformLogoProps) {
  const { src, alt } = PLATFORM_ASSETS[platform];
  return (
    <img
      src={src}
      alt={alt}
      draggable={false}
      className={cn('size-5 shrink-0 object-contain select-none', className)}
    />
  );
}
