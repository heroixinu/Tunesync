import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  SUPPORTED_LOCALES,
  translateKey,
  type Locale,
  type TranslationKey,
  type TranslationParams,
} from '../locales';

export { SUPPORTED_LOCALES, type Locale, type TranslationKey, type TranslationParams };

export const LOCALE_STORAGE_KEY = 'tunesync:locale';

export interface TranslateFn {
  (key: TranslationKey, params?: TranslationParams): string;
  (zh: string, en: string): string;
}

export interface I18nContextValue {
  locale: Locale;
  isEn: boolean;
  setLocale: (next: Locale) => void;
  toggleLocale: () => void;
  t: TranslateFn;
}

function readStoredLocale(): Locale {
  try {
    if (typeof window !== 'undefined') {
      const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
      if (stored === 'en-US' || stored === 'zh-CN') {
        return stored;
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return 'zh-CN';
}

function applyDocumentLang(locale: Locale): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = locale;
}

function makeTranslate(locale: Locale): TranslateFn {
  return ((first: string, second?: TranslationParams | string): string => {
    if (typeof second === 'string') {
      return locale === 'en-US' ? second : first;
    }
    return translateKey(locale, first as TranslationKey, second);
  }) as TranslateFn;
}

const defaultI18nContext: I18nContextValue = {
  locale: 'zh-CN',
  isEn: false,
  setLocale: () => {},
  toggleLocale: () => {},
  t: makeTranslate('zh-CN'),
};

const I18nContext = createContext<I18nContextValue>(defaultI18nContext);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(readStoredLocale);

  const setLocale = useCallback((next: Locale) => {
    applyDocumentLang(next);
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // Ignore storage write errors
    }
    setLocaleState(next);
  }, []);

  const toggleLocale = useCallback(() => {
    setLocaleState((prev) => {
      const next: Locale = prev === 'en-US' ? 'zh-CN' : 'en-US';
      applyDocumentLang(next);
      try {
        window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
      } catch {
        // Ignore storage write errors
      }
      return next;
    });
  }, []);

  useEffect(() => {
    applyDocumentLang(locale);
  }, [locale]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== LOCALE_STORAGE_KEY) return;
      const next: Locale = event.newValue === 'en-US' ? 'en-US' : 'zh-CN';
      applyDocumentLang(next);
      setLocaleState(next);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const t = useMemo<TranslateFn>(() => makeTranslate(locale), [locale]);

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      isEn: locale === 'en-US',
      setLocale,
      toggleLocale,
      t,
    }),
    [locale, setLocale, toggleLocale, t],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

/**
 * Translates structured Chinese backend match/classification notes into clean English
 * when `isEn` is true, covering both live responses and historical SQLite records.
 */
export function localizeMatchReason(
  raw: string | null | undefined,
  isEn: boolean,
): string {
  if (!raw) return '';
  if (!isEn) return raw;

  let text = raw;

  // High-level sentence & prefix templates
  text = text
    .replace(
      /目标平台未检索到相关曲目（可能因版权缺失或中英文艺名差异过大）/g,
      'No tracks found on target platform (possible missing copyright or localized artist mismatch)',
    )
    .replace(
      /目标平台候选结果均为伴奏\/混音\/翻唱，已过滤/g,
      'All target candidates were instrumental/remix/cover versions and filtered out',
    )
    .replace(/目标平台未找到匹配曲目/g, 'No matching track found on target platform')
    .replace(
      /目标歌单中已存在该曲目，跳过重复搜索与写入/g,
      'Already in target playlist; skipped duplicate search and write',
    )
    .replace(/目标歌单中已存在该曲目/g, 'Already in target playlist')
    .replace(/匹配结果已存在于目标歌单中/g, 'Matched track already exists in target playlist')
    .replace(/目标歌单中已存在匹配曲目（/g, 'Matched track already in target playlist (')
    .replace(
      /最高候选匹配度过低\s*\((\d+)%\)，疑似无版权或译名差异过大/g,
      'Top candidate score too low ($1%), possible missing copyright or naming mismatch',
    )
    .replace(
      /最高候选匹配度过低\s*\((\d+)%\)，未自动选中/g,
      'Top candidate score too low ($1%), not auto-selected',
    )
    .replace(
      /匹配置信度中等\s*\((\d+)%\)，建议人工确认（/g,
      'Medium match confidence ($1%), manual review recommended (',
    )
    .replace(
      /匹配度中等\s*\((\d+)%\)，建议人工确认版本/g,
      'Medium match score ($1%), manual version check recommended',
    )
    .replace(
      /未找到\s*([A-Z_]+)\s*版本，已降级匹配为\s*([A-Z_]+)（/g,
      'No $1 version found; downgraded to $2 (',
    )
    .replace(
      /严格模式要求\s*([A-Z_]+)，但最佳候选为\s*([A-Z_]+)（/g,
      'Strict mode requires $1, but best candidate is $2 (',
    )
    .replace(
      /AI 候选「([^」]+)」与源曲目「([^」]+)」歌名明显不同，已拦截防误匹配/g,
      'AI candidate "$1" differs clearly from source "$2"; blocked to prevent mismatch',
    )
    .replace(
      /AI 候选「([^」]+)」与源曲目歌名明显不同，已拦截防误匹配/g,
      'AI candidate "$1" differs clearly from source title; blocked to prevent mismatch',
    )
    .replace(
      /AI 候选「([^」]+)」为伴奏\/翻唱\/混音版本，已拦截防误匹配/g,
      'AI candidate "$1" is an instrumental/cover/remix version; blocked to prevent mismatch',
    )
    .replace(/AI 认为候选均不匹配：请人工核对/g, 'AI rejected all candidates: manual review needed')
    .replace(/AI 认为候选均不匹配：/g, 'AI rejected all candidates: ')
    .replace(/AI 判定为翻唱\/伴奏/g, 'AI flagged as cover/instrumental')
    .replace(/AI 精选：/g, 'AI Pick: ')
    .replace(/差异对比转存至源歌单/g, 'Copied from diff to source playlist')
    .replace(/差异对比转存至目标歌单/g, 'Copied from diff to target playlist')
    .replace(/差异对比直接补回/g, 'Restored from diff')
    .replace(
      /人工审核确认[（(]歌单中已存在，跳过重复写入[）)]/g,
      'Manually approved (already in playlist, skipped duplicate write)',
    )
    .replace(/人工审核确认并写入/g, 'Manually approved and synced')
    .replace(/人工审核确认（已存在目标歌单）/g, 'Manually approved (already in target playlist)')
    .replace(/人工审核确认/g, 'Manually approved')
    .replace(/用户手动忽略/g, 'Manually ignored')
    .replace(/批量清空并忽略/g, 'Batch cleared and ignored')
    .replace(/同平台曲目 ID 重复（/g, 'Duplicate track ID on same platform (')
    .replace(/ISRC 编码一致（/g, 'Matching ISRC (')
    .replace(/ISRC\s*精[确准]命中/g, 'Exact ISRC match')
    .replace(/映射等价图已确认为同一曲目（/g, 'Matched via equivalence graph (')
    .replace(/跨源元数据一致（/g, 'Cross-source metadata match (')
    // Metric fragments
    .replace(
      /疑似中英译名[（(]歌手\s*(\d+)%\s*\/\s*时长吻合[）)]/g,
      'Possible translated title (Artist $1% / Duration match)',
    )
    .replace(/疑似中英译名/g, 'Possible translated title')
    .replace(/时长吻合/g, 'Duration match')
    .replace(/标题\s*(\d+)%/g, 'Title $1%')
    .replace(/歌手\s*(\d+)%/g, 'Artist $1%')
    .replace(/疑似中英艺名差异/g, 'Possible localized artist name')
    .replace(/版本判定=([A-Z_]+)/g, 'Version=$1')
    .replace(/版本=([A-Z_]+)/g, 'Version=$1')
    .replace(/时长相近/g, 'Duration close')
    .replace(/时长差异较大/g, 'Duration differs')
    // Version classifier parenthetical explanations
    .replace(
      /无现场\/混音\/伴奏特征，默认归类为录音室版/g,
      'No live/remix/instrumental markers, classified as Studio',
    )
    .replace(
      /歌名本身含 Live 词汇，无现场专辑特征，判定为录音室版/g,
      'Title contains "Live" without live album markers, classified as Studio',
    )
    .replace(/标题\/副标题命中伴奏或纯音乐特征/g, 'Title/subtitle matches instrumental markers')
    .replace(
      /标题\/副标题命中 Remix \/ DJ \/ 加速变调特征/g,
      'Title/subtitle matches Remix/DJ/sped-up markers',
    )
    .replace(/标题或副标题包含明确的 Live \/ 现场标注/g, 'Title/subtitle contains explicit Live marker')
    .replace(
      /专辑名或副标题命中演唱会\/音乐节\/音综现场特征/g,
      'Album/subtitle matches concert/festival/live show markers',
    )
    .replace(
      /标题\/副标题命中不插电\/原声木吉他版本/g,
      'Title/subtitle matches acoustic/unplugged markers',
    )
    .replace(/命中录音室版\/重制原版标注/g, 'Matches studio/remastered original markers')
    .replace(/MusicBrainz 元数据判定/g, 'Classified via MusicBrainz metadata')
    // Common short AI pick / reject reasons
    .replace(/中文歌名匹配，且为录音室原版/g, 'Chinese title matched, original studio version')
    .replace(/歌名与歌手一致，且为录音室原版/g, 'Title & artist match, original studio version')
    .replace(/歌名匹配且为录音室原版/g, 'Title matched, original studio version')
    .replace(/简短中文理由/g, 'Best candidate selected by AI')
    // Normalize full-width parentheses/punctuation left over after substitutions
    .replace(/（/g, '(')
    .replace(/）/g, ')');

  // Replace any remaining free-form Chinese LLM reason fragments (both top-level and nested inside parentheses)
  if (/[\u4e00-\u9fff]/.test(text)) {
    text = text
      .replace(/AI rejected all candidates:\s*[^)]*[\u4e00-\u9fff][^)]*/g, (seg) => {
        if (/live/i.test(seg)) {
          return 'AI rejected all candidates: only Live or non-matching versions found';
        }
        if (/翻唱|伴奏|混音|remix/i.test(seg)) {
          return 'AI rejected all candidates: only cover/remix/unspecified versions found';
        }
        return 'AI rejected all candidates: no matching studio version found';
      })
      .replace(/AI Pick:\s*[^)]*[\u4e00-\u9fff][^)]*/g, 'AI Pick: best matching candidate selected');
  }

  return text;
}

/**
 * Localizes backend account health messages stored in SQLite into clean English when `isEn` is true.
 */
export function localizeHealthMessage(
  raw: string | null | undefined,
  isEn: boolean,
): string {
  if (!raw) return '';
  if (!isEn) return raw;

  return raw
    .replace(/已连接\s*Tidal\s*账号\s*[:：]\s*/g, 'Connected Tidal: ')
    .replace(/已连接\s*Qobuz\s*账号\s*[:：]\s*/g, 'Connected Qobuz: ')
    .replace(/已连接\s*Deezer（ARL 会话）\s*[:：]\s*/g, 'Connected Deezer (ARL): ')
    .replace(/已连接\s*Deezer\s*账号\s*[:：]\s*/g, 'Connected Deezer: ')
    .replace(/已连接\s*Navidrome\s*[:：]?\s*/g, 'Connected Navidrome: ')
    .replace(/已连接\s*Jellyfin\s*[:：]?\s*/g, 'Connected Jellyfin: ')
    .replace(/已连接\s*Plex\s*[:：]?\s*/g, 'Connected Plex: ')
    .replace(/已授权[:：]\s*/g, 'Authorized: ')
    .replace(/Web Token 有效/g, 'Web Token valid')
    .replace(
      /Cookie 有效[:：]\s*已登录\s*(.+?)[（(]支持读写自建歌单与[“"]喜欢的音乐[”"][）)]/g,
      'Cookie valid: signed in as $1 (playlists & Liked Music)',
    )
    .replace(/Cookie 有效/g, 'Cookie valid')
    .replace(/公开歌单模式（仅读取 \+ 免费 ISRC 查询）/g, 'Public playlist mode (read-only + free ISRC)')
    .replace(/公开歌单模式（免登只读）/g, 'Public playlist mode (read-only)')
    .replace(/公开歌单模式/g, 'Public playlist mode')
    .replace(
      /已创建，请点击按钮完成\s*(Tidal|Spotify)\s*OAuth(?:\s*PKCE)?\s*授权/g,
      'Created; click Re-authorize to complete $1 OAuth',
    )
    .replace(/可读取\s*(\d+)\s*个自建歌单/g, '$1 playlists accessible')
    .replace(/(\d+)\s*个歌单/g, '$1 playlists')
    .replace(/区域[:：]?\s*中国大陆/g, 'Region: Mainland China')
    .replace(/区域[:：]?\s*香港/g, 'Region: Hong Kong')
    .replace(/区域[:：]?\s*台湾/g, 'Region: Taiwan')
    .replace(/区域[:：]?\s*美国/g, 'Region: United States')
    .replace(/区域[:：]?\s*日本/g, 'Region: Japan')
    .replace(/区域[:：]?\s*英国/g, 'Region: United Kingdom')
    .replace(/区域[:：]?\s*新加坡/g, 'Region: Singapore')
    .replace(/区域[:：]?\s*韩国/g, 'Region: South Korea')
    .replace(/区域[:：]?\s*未知/g, 'Region: Unknown')
    .replace(/区域[:：]?\s*/g, 'Region: ')
    .replace(/访问凭证无效或已过期/g, 'Credentials invalid or expired')
    .replace(/访问凭证无效/g, 'Invalid credentials')
    .replace(/凭证已过期/g, 'Credentials expired')
    .replace(/触发限流/g, 'Rate limited')
    .replace(/校验失败[:：]\s*/g, 'Verification failed: ')
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .replace(/，/g, ', ');
}

/**
 * Localizes backend dead-track detail notes into English when `isEn` is true.
 */
export function localizeDeadDetail(
  raw: string | null | undefined,
  isEn: boolean,
): string {
  if (!raw) return '';
  if (!isEn) return raw;

  return raw
    .replace(/Spotify 当前地区不可播放/g, 'Unavailable in current region on Spotify')
    .replace(
      /Apple Music 资料库曲目缺少播放参数\s*\(playParams 缺失\)/g,
      'Apple Music library track missing playParams',
    )
    .replace(/网易云音乐无版权/g, 'No copyright on NetEase Cloud Music')
    .replace(/网易云音乐歌曲下架或变灰/g, 'Track removed or grayed out on NetEase Cloud Music')
    .replace(/QQ 音乐当前不可播放/g, 'Unavailable on QQ Music')
    .replace(/QQ 音乐无版权/g, 'No copyright on QQ Music')
    .replace(/Deezer 当前地区不可播放/g, 'Unavailable in current region on Deezer')
    .replace(/Tidal 当前地区不可播放/g, 'Unavailable in current region on Tidal')
    .replace(/Qobuz 不可流式播放/g, 'Not streamable on Qobuz')
    .replace(/YouTube Music 视频不可播放/g, 'Unavailable on YouTube Music')
    .replace(/（/g, '(')
    .replace(/）/g, ')');
}

/**
 * Localizes backend sync run error/status messages into English when `isEn` is true.
 */
export function localizeRunError(
  raw: string | null | undefined,
  isEn: boolean,
): string {
  if (!raw) return '';
  if (!isEn) return raw;

  return raw
    .replace(
      /服务重启导致该次同步中断，剩余曲目将在下次同步自动续传/g,
      'Sync interrupted by server restart; remaining tracks will resume on next sync',
    )
    .replace(
      /已完成本轮同步，其中\s*(\d+)\s*首因网络波动跳过（将在下次同步自动重试）/g,
      'Sync finished; $1 tracks skipped due to transient network errors (will retry next sync)',
    )
    .replace(
      /已先写入本批匹配成功的\s*(\d+)\s*首[；;]\s*/g,
      'Saved $1 matched tracks from this batch; ',
    )
    .replace(
      /连续\s*(\d+)\s*首曲目网络请求失败（/g,
      '$1 consecutive track requests failed (',
    )
    .replace(
      /[）)]，已保存本批写入的\s*(\d+)\s*首，剩余\s*(\d+)\s*首将在下次同步自动续传/g,
      '); saved $1 tracks from this batch; $2 remaining will resume next sync',
    )
    .replace(
      /已由用户手动停止[（(]已保存本批写入的\s*(\d+)\s*首[，,]\s*剩余\s*(\d+)\s*首将在下次同步继续[）)]/g,
      'Stopped by user (saved $1 tracks from this batch; $2 remaining will resume next sync)',
    )
    .replace(/，平台要求等待约\s*(\d+)\s*分钟后再试/g, ', platform requires ~$1 min wait before retrying')
    .replace(/，平台要求等待约\s*(\d+)\s*秒/g, ', platform requires ~$1s wait')
    .replace(/，请稍候约\s*(\d+)\s*秒后继续/g, ', retry in ~$1s')
    .replace(
      /，剩余\s*(\d+)\s*首将在下次同步自动续传/g,
      '; $1 remaining tracks will resume on next sync',
    )
    .replace(/网易云音乐搜索返回错误码\s*(\d+)/g, 'NetEase Music search returned error code $1')
    .replace(/触发限流/g, 'rate limited')
    .replace(/已由用户手动停止/g, 'Stopped by user')
    .replace(/已手动停止同步/g, 'Sync stopped manually')
    .replace(/触发防误删熔断/g, 'Delete circuit breaker triggered')
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .replace(/，/g, ', ')
    .replace(/；/g, '; ');
}

/**
 * Localizes real-time SSE sync progress log messages into English when `isEn` is true.
 */
export function localizeEventMessage(
  raw: string | null | undefined,
  isEn: boolean,
): string {
  if (!raw) return '';
  if (!isEn) return raw;

  const text = raw
    .replace(
      /源歌单无变动且无待同步曲目，已零配额跳过目标端拉取/g,
      'Source playlist unchanged with no pending tracks; skipped target fetch (zero quota)',
    )
    .replace(
      /多源聚合：从\s*(\d+)\s*个来源共读取\s*(\d+)\s*首曲目，自动跨源去重\s*(\d+)\s*首，合并后待比对\s*(\d+)\s*首/g,
      'Multi-source merge: loaded $2 tracks from $1 sources, deduplicated $3 cross-source, $4 remaining to match',
    )
    .replace(
      /开始同步「([^」]+)」[（(]待处理\s*(\d+)\s*首[）)]/g,
      'Starting sync "$1" ($2 tracks pending)',
    )
    .replace(
      /开始反向同步[（(]B → A，待处理\s*(\d+)\s*首[）)]/g,
      'Starting reverse sync (B → A, $1 tracks pending)',
    )
    .replace(
      /开始试运行预览[（(]共\s*(\d+)\s*首待匹配曲目[）)]/g,
      'Starting dry-run preview ($1 tracks to match)',
    )
    .replace(
      /试运行完成：命中\s*(\d+)，降级\s*(\d+)，待确认\s*(\d+)，未找到\s*(\d+)/g,
      'Dry-run complete: $1 matched, $2 degraded, $3 to review, $4 not found',
    )
    .replace(
      /已跳过本轮定时同步「([^」]+)」：平台仍在限流冷却期[（(]剩余([^）)]+)[）)]，避免延长封禁/g,
      'Skipped scheduled sync "$1": platform still in rate-limit cooldown ($2 remaining)',
    )
    .replace(
      /双向同步[（(]A → B[）)]：已从目标歌单移除\s*(\d+)\s*首/g,
      'Bidirectional sync (A → B): removed $1 tracks from target playlist',
    )
    .replace(
      /双向同步[（(]B → A[）)]：已从源歌单移除\s*(\d+)\s*首/g,
      'Bidirectional sync (B → A): removed $1 tracks from source playlist',
    )
    .replace(
      /镜像模式已从目标歌单移除\s*(\d+)\s*首源歌单已删除的曲目/g,
      'Mirror mode removed $1 deleted tracks from target playlist',
    )
    .replace(
      /「([^」]+)」网络请求失败[（(]已跳过，下次自动重试[）)]:\s*/g,
      '"$1" network request failed (skipped, will retry next sync): ',
    )
    .replace(
      /反向同步「([^」]+)」网络请求失败[（(]已跳过，下次重试[）)]:\s*/g,
      'Reverse sync "$1" network request failed (skipped, will retry): ',
    )
    .replace(
      /批量写入目标歌单遇到网络波动[（(]([^）)]+)[）)]，将在批次结束时重试写入/g,
      'Batch write encountered network error ($1); will retry at end of batch',
    )
    .replace(
      /反向批量写入遇到网络波动[（(]([^）)]+)[）)]，将在结束时重试/g,
      'Reverse batch write encountered network error ($1); will retry at end',
    )
    .replace(
      /同步完成[：:]\s*新增\s*(\d+)\s*首/g,
      'Sync complete: +$1 added',
    )
    .replace(/，移除\s*(\d+)\s*首/g, ', -$1 removed')
    .replace(/，降级\s*(\d+)/g, ', $1 degraded')
    .replace(/，待审\s*(\d+)/g, ', $1 to review')
    .replace(/，未找到\s*(\d+)/g, ', $1 not found')
    .replace(/，跳过\s*(\d+)/g, ', $1 skipped');

  return localizeRunError(text, isEn);
}
