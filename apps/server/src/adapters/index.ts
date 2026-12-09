import type { Platform } from '@tunesync/shared';
import type { MusicPlatformAdapter, PlatformCredentials } from './base.js';
import { QQMusicAdapter } from './qqmusic.js';
import { NetEaseAdapter } from './netease.js';
import { SpotifyAdapter } from './spotify.js';
import { AppleMusicAdapter } from './applemusic.js';
import { YouTubeMusicAdapter } from './youtubemusic.js';

export * from './base.js';
export * from './qqmusic.js';
export * from './netease.js';
export * from './spotify.js';
export * from './applemusic.js';
export * from './youtubemusic.js';

export class AdapterRegistry {
  private readonly adapters: Record<Platform, MusicPlatformAdapter<PlatformCredentials>>;

  constructor(
    overrides?: Partial<Record<Platform, MusicPlatformAdapter<PlatformCredentials>>>,
  ) {
    this.adapters = {
      qqmusic: (overrides?.qqmusic ?? new QQMusicAdapter()) as MusicPlatformAdapter<PlatformCredentials>,
      netease: (overrides?.netease ?? new NetEaseAdapter()) as MusicPlatformAdapter<PlatformCredentials>,
      spotify: (overrides?.spotify ?? new SpotifyAdapter()) as MusicPlatformAdapter<PlatformCredentials>,
      apple_music: (overrides?.apple_music ?? new AppleMusicAdapter()) as MusicPlatformAdapter<PlatformCredentials>,
      youtube_music: (overrides?.youtube_music ?? new YouTubeMusicAdapter()) as MusicPlatformAdapter<PlatformCredentials>,
    };
  }

  get(platform: Platform): MusicPlatformAdapter<PlatformCredentials> {
    return this.adapters[platform];
  }
}
