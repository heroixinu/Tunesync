import type {
  CanonicalTrack,
  PreferredCreator,
  VideoMatchOptions,
  VideoMinQuality,
} from '@tunesync/shared';
import { toSimplifiedChinese } from './classifier/rules.js';

/**
 * Known official record labels, music publishers, and verified official audio channels
 * on Bilibili and YouTube (e.g. Sony Music China, Warner Music, Universal Music, VEVO, - Topic, THE FIRST TAKE).
 */
const OFFICIAL_LABEL_PATTERNS: RegExp[] = [
  /索尼音乐|sony\s*music/i,
  /华纳音乐|warner\s*music/i,
  /环球音乐|universal\s*music/i,
  /滚石唱片|rock\s*records/i,
  /相信音乐|b'?in\s*music/i,
  /杰威尔音乐|jvr\s*music/i,
  /太合音乐|taihe\s*music/i,
  /英皇娱乐|eeg\s*music/i,
  /海蝶音乐|ocean\s*butterflies/i,
  /福茂唱片|linfair\s*records/i,
  /华研国际|him\s*international/i,
  /亚神音乐|asia\s*muse/i,
  /摩登天空|modern\s*sky/i,
  /网易云音乐|qq音乐/i,
  /avex|lantis|sacra\s*music|aniplex|toho\s*animation|universal\s*music\s*japan/i,
  /smtown|jyp\s*entertainment|hybe\s*labels|yg\s*entertainment|1thek|stone\s*music/i,
  /the\s*first\s*take|tiny\s*desk|colorsxstudios|vevo$/i,
  /\s-\s*topic$/i,
  /official\s*artist|官方音乐|唱片公司|音乐工作室/i,
];

export const CURATED_BILIBILI_CREATOR_PRESETS: PreferredCreator[] = [
  { id: '486906719', name: '索尼音乐中国', platform: 'bilibili', isOfficial: true },
  { id: '2046693818', name: '华纳音乐中国', platform: 'bilibili', isOfficial: true },
  { id: '669334488', name: '环球音乐中国', platform: 'bilibili', isOfficial: true },
  { id: '1745584728', name: '杰威尔音乐', platform: 'bilibili', isOfficial: true },
  { id: '1736485735', name: '相信音乐', platform: 'bilibili', isOfficial: true },
  { id: '1503606217', name: '滚石唱片', platform: 'bilibili', isOfficial: true },
  { id: '361412587', name: '华研国际音乐', platform: 'bilibili', isOfficial: true },
  { id: '37791459', name: '太合音乐', platform: 'bilibili', isOfficial: true },
  { id: '58722507', name: '摩登天空modernsky', platform: 'bilibili', isOfficial: true },
  { id: '607217518', name: '网易云音乐', platform: 'bilibili', isOfficial: true },
  { id: '518888859', name: '酷狗音乐', platform: 'bilibili', isOfficial: true },
  { id: '1299267158', name: 'THE FIRST TAKE', platform: 'bilibili', isOfficial: true },
  { id: '1074051227', name: 'avex爱贝克思', platform: 'bilibili', isOfficial: true },
  { id: '489004577', name: 'Aniplex_Official', platform: 'bilibili', isOfficial: true },
  { id: '3493085782739496', name: 'SMTOWN', platform: 'bilibili', isOfficial: true },
  { id: '1822650474', name: 'YG_FAMILY', platform: 'bilibili', isOfficial: true },
  { id: '229733301', name: '音乐私藏馆', platform: 'bilibili', isOfficial: false },
];

export const CURATED_YOUTUBE_CREATOR_PRESETS: PreferredCreator[] = [
  { id: 'UC9zY_E8mcAo_Oq772LEZq8Q', name: 'THE FIRST TAKE', platform: 'youtube', isOfficial: true },
  { id: 'UC7nrQB0dRxdQpH8-y8glEDw', name: 'NPR Music', platform: 'youtube', isOfficial: true },
  { id: 'UC2Qw1dzXDBAZPwS7zm37g8g', name: 'COLORS', platform: 'youtube', isOfficial: true },
  { id: 'UC8CU5nVhCQIdAGrFFp4loOQ', name: '杰威爾音樂 JVR Music Official', platform: 'youtube', isOfficial: true },
  { id: 'UCtUQA2wDnwI1WWiKkkb58Og', name: '相信音樂BinMusic', platform: 'youtube', isOfficial: true },
  { id: 'UCuC2nNms1mKaJ4JuIPpDTTQ', name: '滾石唱片 ROCK RECORDS', platform: 'youtube', isOfficial: true },
  { id: 'UCdI8evszfZvyAl2UVCypkTA', name: 'Sony Music Entertainment', platform: 'youtube', isOfficial: true },
  { id: 'UCe4LM_eKc9ywRmVuBm5pjQg', name: 'Warner Music Group', platform: 'youtube', isOfficial: true },
  { id: 'UCU4qlPNKbtQxH3KEiy4_aIA', name: 'Universal Music Group', platform: 'youtube', isOfficial: true },
  { id: 'UCdVD0MsYecQaIE5Ru-pOIQQ', name: 'SMTOWN', platform: 'youtube', isOfficial: true },
  { id: 'UC3IZKseVpdzPSBaWxBxundA', name: 'HYBE LABELS', platform: 'youtube', isOfficial: true },
  { id: 'UCFPb0Vc0Cjd3MpDOlHPQoPQ', name: 'avex', platform: 'youtube', isOfficial: true },
];

export function isOfficialMusicChannel(channelName?: string, officialTitle?: string): boolean {
  const combined = `${channelName ?? ''} ${officialTitle ?? ''}`.trim();
  if (!combined) return false;
  const simp = toSimplifiedChinese(combined);
  return OFFICIAL_LABEL_PATTERNS.some((re) => re.test(simp));
}

function normalizeCreatorName(raw: string): string {
  return toSimplifiedChinese(raw)
    .toLowerCase()
    .replace(/^@/, '')
    .replace(/[\s\-_·•|丨/\\()\[\]（）【】]+/g, '')
    .trim();
}

export function findPreferredCreatorMatch(
  candidate: CanonicalTrack,
  preferredCreators: PreferredCreator[],
): { creator: PreferredCreator; rank: number } | null {
  if (!preferredCreators.length) return null;
  const candId = candidate.channelId?.trim().toLowerCase();
  const candNameRaw = candidate.channelName || candidate.artists[0] || '';
  const candNameNorm = normalizeCreatorName(candNameRaw);

  for (let i = 0; i < preferredCreators.length; i++) {
    const creator = preferredCreators[i]!;
    if (creator.id && candId && creator.id.trim().toLowerCase() === candId) {
      return { creator, rank: i };
    }
    const prefNorm = normalizeCreatorName(creator.name);
    if (!prefNorm || !candNameNorm) continue;
    if (
      candNameNorm === prefNorm ||
      (prefNorm.length >= 3 && (candNameNorm.includes(prefNorm) || prefNorm.includes(candNameNorm)))
    ) {
      return { creator, rank: i };
    }
  }
  return null;
}

export function matchesPreferredCreator(
  candidate: CanonicalTrack,
  preferredCreators: PreferredCreator[],
): PreferredCreator | null {
  return findPreferredCreatorMatch(candidate, preferredCreators)?.creator ?? null;
}

const VIDEO_STUDIO_SIGNALS =
  /hi-?res|无损|flac|杜比|全景声|官方音源|official\s*audio|纯享|原版|歌词版|lyrics?|动态歌词|高音质|录音室|studio|topic/i;
const VIDEO_MV_SIGNALS =
  /\bmv\b|官方\s*mv|official\s*(music\s*)?video|music\s*video|4k\s*修复|高清\s*mv|官方完整版/i;
const VIDEO_LIVE_SIGNALS =
  /\blive\b|现场|演唱会|音乐节|concert|unplugged|first\s*take|tiny\s*desk|声生不息|歌手\d*|天赐的声音|音综|舞台/i;
const VIDEO_NOISE_SIGNALS =
  /翻唱|cover\b|钢琴版|钢琴弹奏|piano\s*cover|吉他教学|吉他谱|教程|tutorial|伴奏|karaoke|ktv|鬼畜|reaction|反应|解说|乐评|盘点|合集|歌单|串烧|medley|1\s*hour|一小时|循环|slowed|reverb|sped\s*up|nightcore|8d\s*audio|降调|升调|remix|dj版|舞曲|二创|mad\b|amv\b|剪辑|饭拍/i;
const VIDEO_RERECORDING_SIGNALS =
  /录音棚大声听|百万.*录音棚|录音棚试听|录音棚实录|棚内实录|音箱实录|音响实录|音箱播放|音箱录播|外放实录|云试听|人头录音|双耳录音|声场实录|器材试音|发烧试音|耳机试听|车载试听|桌面音响|桌面音箱|再收音|airpods\s*试听/i;
const RERECORDING_CREATOR_PATTERNS = /jlrs[-_\s]*leofm/i;

export function checkVideoQualityGate(
  track: Pick<CanonicalTrack, 'videoWidth' | 'videoHeight' | 'videoHasHd'>,
  minQuality: VideoMinQuality = 'HD_720P',
): { passed: boolean; reason?: string; resolutionLabel?: string } {
  if (minQuality === 'ANY') return { passed: true };

  const w = track.videoWidth;
  const h = track.videoHeight;
  const hasDim = typeof w === 'number' && w > 0 && typeof h === 'number' && h > 0;
  const resLabel = hasDim ? `${w}×${h}` : undefined;

  if (hasDim) {
    const shortEdge = Math.min(w, h);
    const longEdge = Math.max(w, h);
    if (minQuality === 'FHD_1080P') {
      const ok = Boolean(track.videoHasHd) || shortEdge >= 1000 || longEdge >= 1900;
      if (!ok) {
        return {
          passed: false,
          resolutionLabel: resLabel,
          reason: `画质/音质过低 (${resLabel})，低于最低标准 1080P`,
        };
      }
      return { passed: true, resolutionLabel: resLabel };
    }

    // HD_720P (default): filters out 240p/360p/480p low-bitrate rips (e.g. 320x218, 640x360, 854x480)
    const ok = Boolean(track.videoHasHd) || shortEdge >= 700 || longEdge >= 1260;
    if (!ok) {
      return {
        passed: false,
        resolutionLabel: resLabel,
        reason: `画质/音质过低 (${resLabel})，低于最低标准 720P`,
      };
    }
    return { passed: true, resolutionLabel: resLabel };
  }

  // Fallback when only videoHasHd boolean is known (e.g. YouTube SD vs HD/4K badge)
  if (track.videoHasHd === false) {
    return {
      passed: false,
      reason:
        minQuality === 'FHD_1080P'
          ? '非高清低清视频（无 HD/4K 标识），低于最低标准 1080P'
          : '非高清低清视频（无 HD 标识），低于最低标准 720P',
    };
  }

  return { passed: true };
}

function formatSecLabel(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export interface VideoScoreAdjustment {
  delta: number;
  rejectedByStrictCreators: boolean;
  rejectedByBlockedCreator: boolean;
  rejectedByDurationMismatch: boolean;
  preferredRank: number | null;
  reasons: string[];
}

/**
 * Evaluates a Bilibili / YouTube video candidate against the rule's VideoMatchOptions.
 */
export function evaluateVideoCandidate(
  source: CanonicalTrack,
  candidate: CanonicalTrack,
  options?: VideoMatchOptions | null,
): VideoScoreAdjustment {
  const opts: Required<VideoMatchOptions> = {
    contentMode: options?.contentMode ?? 'STUDIO_AUDIO',
    preferOfficialLabels: options?.preferOfficialLabels ?? true,
    preferredCreators: options?.preferredCreators ?? [],
    blockedCreators: options?.blockedCreators ?? [],
    strictCreatorsOnly: options?.strictCreatorsOnly ?? false,
    preferSinglePart: options?.preferSinglePart ?? true,
    minQuality: options?.minQuality ?? 'HD_720P',
  };

  let delta = 0;
  const reasons: string[] = [];
  const titleText = toSimplifiedChinese(`${candidate.title} ${candidate.subtitle ?? ''}`);
  const channelText = toSimplifiedChinese(candidate.channelName ?? candidate.artists[0] ?? '');

  // 0) Creator / channel blacklist hard exclusion (takes precedence over everything)
  const blockedMatch = findPreferredCreatorMatch(candidate, opts.blockedCreators);
  if (blockedMatch) {
    return {
      delta: -1.0,
      rejectedByStrictCreators: false,
      rejectedByBlockedCreator: true,
      rejectedByDurationMismatch: false,
      preferredRank: null,
      reasons: [`命中屏蔽 UP 主/频道黑名单: ${blockedMatch.creator.name}`],
    };
  }

  // 1) Preferred creator match (ordered priority #1 > #2 > #3...) / strict whitelist enforcement
  const creatorMatch = findPreferredCreatorMatch(candidate, opts.preferredCreators);
  if (creatorMatch) {
    const rankBonuses = [0.26, 0.21, 0.17, 0.13];
    const bonus =
      creatorMatch.rank < rankBonuses.length
        ? rankBonuses[creatorMatch.rank]!
        : Math.max(0.08, 0.13 - (creatorMatch.rank - 3) * 0.02);
    delta += bonus;
    reasons.push(`偏好创作者 #${creatorMatch.rank + 1} 命中: ${creatorMatch.creator.name}`);
  } else if (opts.strictCreatorsOnly && opts.preferredCreators.length > 0) {
    return {
      delta: -0.9,
      rejectedByStrictCreators: true,
      rejectedByBlockedCreator: false,
      rejectedByDurationMismatch: false,
      preferredRank: null,
      reasons: ['未命中指定偏好 UP 主/频道白名单'],
    };
  }

  // 2) Official record label / verified artist channel priority
  const official =
    Boolean(candidate.isOfficialChannel) || isOfficialMusicChannel(candidate.channelName);
  if (opts.preferOfficialLabels && official) {
    delta += 0.12;
    reasons.push('官方版权方/认证频道');
  }

  // 3) Single-part video preference (avoid 20-part full album compilations on Bilibili)
  if (opts.preferSinglePart && candidate.videoPartsCount && candidate.videoPartsCount > 1) {
    delta -= candidate.videoPartsCount >= 5 ? 0.18 : 0.08;
    reasons.push(`多P合集(${candidate.videoPartsCount}P)`);
  }

  // 4) Strict mode-aware duration guard against storyline MVs with extra segments, compilations, and short clips
  if (source.durationMs && candidate.durationMs && source.durationMs > 30_000) {
    const srcSec = source.durationMs / 1000;
    const candSec = candidate.durationMs / 1000;
    const signedDiffSec = Math.round(candSec - srcSec);
    const absDiffSec = Math.abs(signedDiffSec);
    const ratio = candSec / srcSec;
    const diffSign = signedDiffSec >= 0 ? `+${signedDiffSec}` : `${signedDiffSec}`;

    let maxOverSec: number;
    let maxUnderSec: number;
    let maxRatio: number;
    let minRatio: number;

    if (opts.contentMode === 'STUDIO_AUDIO') {
      // Pure listening mode: reject MVs with >18s storyline/dialogue/extra segments or cut clips
      maxOverSec = 18;
      maxUnderSec = 18;
      maxRatio = 1.25;
      minRatio = 0.8;
    } else if (opts.contentMode === 'OFFICIAL_MV') {
      // Official MVs legitimately include brief intros/credits, but reject long drama/compilations
      maxOverSec = 60;
      maxUnderSec = 25;
      maxRatio = 1.6;
      minRatio = 0.65;
    } else if (opts.contentMode === 'LIVE_PERFORMANCE') {
      // Live performances may include MC/applause/extended solos
      maxOverSec = 120;
      maxUnderSec = 35;
      maxRatio = 1.9;
      minRatio = 0.6;
    } else {
      maxOverSec = 60;
      maxUnderSec = 30;
      maxRatio = 1.55;
      minRatio = 0.65;
    }

    if (
      signedDiffSec > maxOverSec ||
      -signedDiffSec > maxUnderSec ||
      ratio > maxRatio ||
      ratio < minRatio
    ) {
      const hint =
        signedDiffSec > 0 ? '疑似夹杂剧情/其他片段或合集' : '疑似剪辑/切片/非完整版';
      return {
        delta: -0.95,
        rejectedByStrictCreators: false,
        rejectedByBlockedCreator: false,
        rejectedByDurationMismatch: true,
        preferredRank: creatorMatch?.rank ?? null,
        reasons: [
          `视频时长偏差过大 (${formatSecLabel(candSec)} vs 原曲 ${formatSecLabel(srcSec)}，相差 ${diffSign} 秒，${hint})`,
        ],
      };
    }

    if (absDiffSec <= 6) {
      delta += 0.08;
    } else if (absDiffSec <= 12) {
      delta += 0.04;
    } else if (opts.contentMode === 'OFFICIAL_MV' && absDiffSec > 30) {
      delta -= 0.08;
      reasons.push(`MV含较长前奏/尾声(${diffSign}秒)`);
    }
  }

  // 5) Content mode alignment
  const isAcousticRerecording =
    VIDEO_RERECORDING_SIGNALS.test(titleText) || RERECORDING_CREATOR_PATTERNS.test(channelText);
  // Speaker/studio acoustic re-recordings (e.g. JLRS-LeoFM "在百万豪装录音棚大声听...【Hi-res】")
  // are NOT direct digital studio masters, so do not award the direct-audio Hi-Res bonus.
  const hasStudio =
    (!isAcousticRerecording && VIDEO_STUDIO_SIGNALS.test(titleText)) || /topic$/i.test(channelText);
  const hasMv = VIDEO_MV_SIGNALS.test(titleText);
  const hasLive = VIDEO_LIVE_SIGNALS.test(titleText) || /first\s*take/i.test(channelText);
  const hasNoise = VIDEO_NOISE_SIGNALS.test(titleText);

  if (opts.contentMode === 'STUDIO_AUDIO') {
    if (hasStudio) {
      delta += 0.08;
      reasons.push('高音质/官方音源');
    }
    if (hasMv) delta += 0.02;
    if (isAcousticRerecording && !creatorMatch) {
      delta -= 0.18;
      reasons.push('音箱/录音棚再收音降权');
    }
    if (hasLive) {
      delta -= 0.12;
      reasons.push('现场版与纯享偏好不符');
    }
    if (hasNoise) {
      delta -= 0.26;
      reasons.push('疑似翻唱/二创/教学');
    }
  } else if (opts.contentMode === 'OFFICIAL_MV') {
    if (hasMv) {
      delta += 0.14;
      reasons.push('官方MV命中');
    }
    if (isAcousticRerecording && !creatorMatch) {
      delta -= 0.16;
      reasons.push('音箱/录音棚再收音降权');
    }
    if (hasLive) delta -= 0.1;
    if (hasNoise) delta -= 0.24;
  } else if (opts.contentMode === 'LIVE_PERFORMANCE') {
    if (hasLive) {
      delta += 0.15;
      reasons.push('Live现场命中');
    } else if (hasMv) {
      delta -= 0.08;
    }
    if (hasNoise) delta -= 0.22;
  } else {
    // ANY mode: still slightly penalize obvious non-song spam like tutorials/reactions/1-hour loops
    if (/吉他教学|教程|tutorial|鬼畜|reaction|解说|1\s*hour|一小时|合集|串烧/i.test(titleText)) {
      delta -= 0.22;
      reasons.push('疑似非歌曲视频');
    }
    if (isAcousticRerecording && !creatorMatch) {
      delta -= 0.08;
      reasons.push('音箱/录音棚再收音降权');
    }
  }

  return {
    delta,
    rejectedByStrictCreators: false,
    rejectedByBlockedCreator: false,
    rejectedByDurationMismatch: false,
    preferredRank: creatorMatch?.rank ?? null,
    reasons,
  };
}

/**
 * Cleans a noisy Bilibili / YouTube video title into structured song title + artist(s)
 * when syncing in reverse (from Bilibili / YouTube playlists back to music streaming platforms).
 *
 * Examples:
 * - "【Hi-Res无损】周杰伦 - 晴天 4K60帧 歌词版 MV" -> { title: "晴天", artists: ["周杰伦"] }
 * - "【音乐私藏馆】林俊杰《修炼爱情》无损音质 纯享版" -> { title: "修炼爱情", artists: ["林俊杰"] }
 * - "Adele - Hello (Official Music Video)" -> { title: "Hello", artists: ["Adele"] }
 */
export function cleanVideoTrackForMusicSync(track: CanonicalTrack): CanonicalTrack {
  let raw = (track.title || '').trim();
  if (!raw) return track;

  // 1) Strip leading/trailing video decoration tags in 【...】 / [...] / (...)
  const tagPattern =
    /[\(\[（【][^)\]）】]*(?:hi-?res|无损|flac|4k|8k|60\s*fps|60帧|1080p|hdr|杜比|全景声|官方|official|music\s*video|mv|audio|lyrics?|动态歌词|歌词版|纯享|高音质|hd|hq|音乐私藏馆|jlrs|leofm|索尼音乐|华纳音乐|环球音乐|滚石唱片|相信音乐|完整版|高清|修复|中日字幕|中英字幕|双语字幕|音质|原盘)[^)\]）】]*[\)\]）】]/gi;
  raw = raw.replace(tagPattern, ' ');

  // Remove common trailing video noise phrases after pipe or spaces
  raw = raw
    .replace(/\s*[|｜/]\s*(?:官方|official|mv|music\s*video|lyrics?|歌词|无损|hi-?res|纯享|4k|hd|高音质).*$/i, '')
    .replace(/\s+(?:4k\s*60帧|60帧|4k\s*60fps|hi-?res|无损音质|无损|歌词版|纯享版|官方\s*mv|official\s*music\s*video|official\s*audio|official\s*video|music\s*video|lyrics?\s*video)(?:\s+.*)?$/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  let parsedTitle = raw;
  let parsedArtists = [...track.artists];
  const channelLooksLikeUploader =
    Boolean(track.channelName) &&
    (isOfficialMusicChannel(track.channelName) ||
      /私藏|电台|fm|music|音乐|唱片|搬运|分享|曲库|live|studio|精选/i.test(track.channelName || ''));

  // 2) Extract Artist《Song Title》 pattern (very common on Bilibili)
  const bookQuoteMatch = /^([^《》\-|｜]{1,40})\s*《([^《》]+)》/.exec(raw);
  if (bookQuoteMatch?.[1] && bookQuoteMatch[2]) {
    const artistPart = bookQuoteMatch[1].replace(/[【】\[\]()（）]/g, '').trim();
    parsedTitle = bookQuoteMatch[2].trim();
    if (artistPart) {
      parsedArtists = artistPart
        .split(/[/&、,，]+/)
        .map((s) => s.trim())
        .filter(Boolean);
    }
  } else {
    // 3) Extract "Artist - Title" or "Title - Artist" split by dash
    const dashMatch = /^(.+?)\s*[-\u2013\u2014－]\s*(.+)$/.exec(raw);
    if (dashMatch?.[1] && dashMatch[2]) {
      const left = dashMatch[1].replace(/[《》「」]/g, '').trim();
      const right = dashMatch[2].replace(/[《》「」]/g, '').trim();
      if (left && right) {
        // Usually "Artist - Song" on both YouTube and Bilibili
        parsedArtists = left
          .split(/[/&、,，]+|\s+(?:feat\.?|ft\.?|x|×)\s+/i)
          .map((s) => s.trim())
          .filter(Boolean);
        parsedTitle = right;
      }
    } else {
      // Remove stray 《...》 wrappers
      parsedTitle = raw.replace(/^《(.+)》$/, '$1').trim();
      if (channelLooksLikeUploader && parsedArtists.length === 1 && parsedArtists[0] === track.channelName) {
        parsedArtists = [];
      }
    }
  }

  // Strip "- Topic" suffix from YouTube auto-generated artist channel names
  parsedArtists = parsedArtists
    .map((a) => a.replace(/\s*-\s*Topic$/i, '').trim())
    .filter(Boolean);

  return {
    ...track,
    title: parsedTitle || track.title,
    artists: parsedArtists.length > 0 ? parsedArtists : track.artists,
  };
}
