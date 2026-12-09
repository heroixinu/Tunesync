import type { Platform } from '@tunesync/shared';
import spotifySvg from '../assets/spotify.svg';
import appleMusicSvg from '../assets/applemusic.svg';
import qqMusicSvg from '../assets/qqmusic.svg';
import neteaseSvg from '../assets/netease.svg';
import youtubeMusicSvg from '../assets/youtubemusic.svg';
import tidalPng from '../assets/tidal.png';
import deezerPng from '../assets/deezer.png';
import qobuzPng from '../assets/qobuz.png';
import qishuiPng from '../assets/qishui.png';
import navidromePng from '../assets/navidrome.png';
import jellyfinSvg from '../assets/jellyfin.svg';
import plexSvg from '../assets/plex.svg';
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
  tidal: { src: tidalPng, alt: 'Tidal', rounded: true },
  deezer: { src: deezerPng, alt: 'Deezer', rounded: true },
  qobuz: { src: qobuzPng, alt: 'Qobuz', rounded: true },
  navidrome: { src: navidromePng, alt: 'Navidrome' },
  jellyfin: { src: jellyfinSvg, alt: 'Jellyfin' },
  plex: { src: plexSvg, alt: 'Plex' },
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
