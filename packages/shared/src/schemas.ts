import { z } from 'zod';

export const PlatformSchema = z.enum([
  'qqmusic',
  'netease',
  'spotify',
  'apple_music',
  'youtube_music',
]);
export type Platform = z.infer<typeof PlatformSchema>;

export const AuthHealthStatusSchema = z.enum(['ACTIVE', 'EXPIRED', 'RATE_LIMITED', 'UNVERIFIED']);
export type AuthHealthStatus = z.infer<typeof AuthHealthStatusSchema>;

export const SyncModeSchema = z.enum(['APPEND_ONLY', 'MIRROR', 'BIDIRECTIONAL']);
export type SyncMode = z.infer<typeof SyncModeSchema>;

export const VersionPolicySchema = z.enum([
  'KEEP_ORIGINAL',
  'PREFER_STUDIO',
  'PREFER_LIVE',
  'STRICT_STUDIO',
  'STRICT_LIVE',
]);
export type VersionPolicy = z.infer<typeof VersionPolicySchema>;

export const TrackVersionTypeSchema = z.enum([
  'STUDIO',
  'LIVE',
  'ACOUSTIC',
  'REMIX',
  'INSTRUMENTAL',
  'UNKNOWN',
]);
export type TrackVersionType = z.infer<typeof TrackVersionTypeSchema>;

export const ClassifierSourceSchema = z.enum(['RULE', 'MUSICBRAINZ', 'LLM', 'MANUAL']);
export type ClassifierSource = z.infer<typeof ClassifierSourceSchema>;

export const MappingStatusSchema = z.enum([
  'SYNCED',
  'DEGRADED',
  'NEEDS_REVIEW',
  'NOT_FOUND',
  'IGNORED',
]);
export type MappingStatus = z.infer<typeof MappingStatusSchema>;

export const ReviewReasonSchema = z.enum([
  'LOW_CONFIDENCE',
  'VERSION_DEGRADED',
  'STRICT_MISMATCH',
  'NOT_FOUND',
]);
export type ReviewReason = z.infer<typeof ReviewReasonSchema>;

export const SyncRunStatusSchema = z.enum(['RUNNING', 'SUCCESS', 'PARTIAL', 'FAILED']);
export type SyncRunStatus = z.infer<typeof SyncRunStatusSchema>;

export const AiProviderModeSchema = z.enum(['disabled', 'ollama', 'openai_compatible']);
export type AiProviderMode = z.infer<typeof AiProviderModeSchema>;

export const CanonicalTrackSchema = z.object({
  platform: PlatformSchema,
  trackId: z.string(),
  title: z.string(),
  localizedTitles: z.record(z.string()).optional(),
  subtitle: z.string().optional(),
  artists: z.array(z.string()),
  album: z.string().optional(),
  releaseDate: z.string().optional(),
  durationMs: z.number().int().nonnegative().optional(),
  isrc: z.string().optional(),
  previewUrl: z.string().optional(),
  coverUrl: z.string().optional(),
  externalUrl: z.string().optional(),
  isExplicit: z.boolean().optional(),
  versionType: TrackVersionTypeSchema.optional(),
  versionConfidence: z.number().min(0).max(1).optional(),
  classifierSource: ClassifierSourceSchema.optional(),
});
export type CanonicalTrack = z.infer<typeof CanonicalTrackSchema>;

export const MatchCandidateSchema = z.object({
  track: CanonicalTrackSchema,
  score: z.number().min(0).max(1),
  versionType: TrackVersionTypeSchema,
  classifierSource: ClassifierSourceSchema,
  reason: z.string(),
});
export type MatchCandidate = z.infer<typeof MatchCandidateSchema>;

export const AiSettingsSchema = z.object({
  mode: AiProviderModeSchema,
  baseUrl: z.string().default('http://127.0.0.1:11434/v1'),
  apiKey: z.string().optional(),
  model: z.string().default('qwen2.5:3b'),
  hasApiKey: z.boolean().optional(),
});
export type AiSettings = z.infer<typeof AiSettingsSchema>;

export const NotificationProviderSchema = z.enum(['webhook', 'telegram', 'bark']);
export type NotificationProvider = z.infer<typeof NotificationProviderSchema>;

export const NotificationSettingsSchema = z.object({
  enabled: z.boolean().default(false),
  provider: NotificationProviderSchema.default('webhook'),
  webhookUrl: z.string().optional(),
  telegramBotToken: z.string().optional(),
  telegramChatId: z.string().optional(),
  hasTelegramBotToken: z.boolean().optional(),
  barkUrl: z.string().optional(),
  onSyncFinished: z.boolean().default(true),
  onlyNotifyWhenChanged: z.boolean().default(true),
  onAuthExpired: z.boolean().default(true),
  onSyncError: z.boolean().default(true),
});
export type NotificationSettings = z.infer<typeof NotificationSettingsSchema>;

export const CreatePlaylistSchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().max(300).optional(),
  isPublic: z.boolean().optional().default(false),
});

export const CreateQQMusicAccountSchema = z.object({
  displayName: z.string().min(1).max(80),
  mode: z.enum(['public_only', 'cookie']),
  cookie: z.string().optional(),
  uin: z.string().optional(),
});

export const CreateNetEaseAccountSchema = z.object({
  displayName: z.string().min(1).max(80),
  mode: z.enum(['public_only', 'cookie']),
  cookie: z.string().optional(),
  userId: z.string().optional(),
});

export const CreateSpotifyAccountSchema = z.object({
  displayName: z.string().min(1).max(80),
  clientId: z.string().min(8),
  redirectUri: z.string().url().optional(),
  webSearchToken: z.string().optional(),
});

export const UpdateSpotifyWebTokenSchema = z.object({
  webSearchToken: z.string(),
});

export const CreateAppleMusicAccountSchema = z.object({
  displayName: z.string().min(1).max(80),
  authMode: z.enum(['web_token', 'developer_token']).default('web_token'),
  developerToken: z.string().min(10),
  mediaUserToken: z.string().min(10),
  storefront: z.string().min(2).max(5).default('cn'),
  preferredLocale: z.string().default('zh-Hans-CN'),
});

export const CreateYouTubeMusicAccountSchema = z.object({
  displayName: z.string().min(1).max(80),
  mode: z.enum(['public_only', 'cookie']),
  cookieOrCurl: z.string().optional(),
  authUser: z.string().max(10).optional(),
  region: z.string().min(2).max(5).default('US'),
  language: z.string().default('zh-CN'),
});

export const CreateSyncRuleSchema = z.object({
  name: z.string().min(1).max(100),
  sourceAccountId: z.string().min(1),
  sourcePlaylistId: z.string().min(1),
  sourcePlaylistName: z.string().max(150).nullable().optional(),
  targetAccountId: z.string().min(1),
  targetPlaylistId: z.string().min(1),
  targetPlaylistName: z.string().max(150).nullable().optional(),
  syncMode: SyncModeSchema.default('APPEND_ONLY'),
  versionPolicy: VersionPolicySchema.default('PREFER_STUDIO'),
  pollIntervalMinutes: z.number().int().min(5).max(1440).default(30),
  enabled: z.boolean().default(true),
  notes: z.string().max(500).nullable().optional(),
  skipInstrumental: z.boolean().default(false),
  skipRemix: z.boolean().default(false),
  excludeKeywords: z.string().max(1000).nullable().optional(),
  deleteCircuitRatio: z.number().int().min(10).max(100).default(30),
  notFoundRetryDays: z.number().int().min(1).max(90).default(7),
});

export const UpdateSyncRuleSchema = CreateSyncRuleSchema.partial().extend({
  resetMappingsOnEndpointChange: z.boolean().optional(),
});

export const ResetRuleStateSchema = z.object({
  mode: z.enum(['unmatched', 'snapshots', 'all']),
});

export const ResyncMissingTracksSchema = z.object({
  mode: z.enum(['restore_mapped', 'reset_and_resync']).default('restore_mapped'),
  sourceTrackIds: z.array(z.string().min(1)).optional(),
});

export const RemoveDiffTracksSchema = z.object({
  side: z.enum(['SOURCE', 'TARGET']),
  trackIds: z.array(z.string().min(1)).min(1),
  keepOne: z.boolean().optional().default(false),
  keepOneTrackIds: z.array(z.string().min(1)).optional(),
});

export const CopyDiffTracksSchema = z.object({
  sourceSide: z.enum(['SOURCE', 'TARGET']),
  tracks: z.array(CanonicalTrackSchema).min(1),
  destAccountId: z.string().min(1),
  destPlaylistId: z.string().min(1),
  removeAfterCopy: z.boolean().optional().default(false),
});

export const ResolveReviewSchema = z.object({
  action: z.enum(['select_candidate', 'manual_track', 'ignore']),
  targetTrackId: z.string().optional(),
  candidateIndex: z.number().int().min(0).optional(),
  customTrack: CanonicalTrackSchema.optional(),
});

export const BatchResolveReviewsSchema = z.object({
  reviewIds: z.array(z.string().min(1)).min(1).max(200),
  action: z.enum(['select_top_candidate', 'ignore']),
});

export const LlmRerankOutputSchema = z.object({
  sourceVersion: TrackVersionTypeSchema,
  selectedCandidateIndex: z.number().int().min(-1),
  confidence: z.number().min(0).max(1),
  isTranslationMatch: z.boolean().default(false),
  reason: z.string(),
  candidateVersions: z.array(
    z.object({
      index: z.number().int().min(0),
      versionType: TrackVersionTypeSchema,
      isCoverOrKaraoke: z.boolean().default(false),
    }),
  ),
});
export type LlmRerankOutput = z.infer<typeof LlmRerankOutputSchema>;
