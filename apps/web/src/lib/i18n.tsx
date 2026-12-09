import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export type Locale = 'zh-CN' | 'en-US';

export const LOCALE_STORAGE_KEY = 'tunesync:locale';

export interface I18nContextValue {
  locale: Locale;
  isEn: boolean;
  setLocale: (next: Locale) => void;
  toggleLocale: () => void;
  t: (zh: string, en: string) => string;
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

const defaultI18nContext: I18nContextValue = {
  locale: 'zh-CN',
  isEn: false,
  setLocale: () => {},
  toggleLocale: () => {},
  t: (zh) => zh,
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

  const t = useCallback(
    (zh: string, en: string) => (locale === 'en-US' ? en : zh),
    [locale],
  );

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
    .replace(/AI 精选：/g, 'AI Pick: ')
    .replace(/人工审核确认并写入/g, 'Manually approved and synced')
    .replace(/人工审核确认（已存在目标歌单）/g, 'Manually approved (already in target playlist)')
    .replace(/人工审核确认/g, 'Manually approved')
    .replace(/用户手动忽略/g, 'Manually ignored')
    .replace(/批量清空并忽略/g, 'Batch cleared and ignored')
    .replace(/同平台曲目 ID 重复（/g, 'Duplicate track ID on same platform (')
    .replace(/ISRC 编码一致（/g, 'Matching ISRC (')
    .replace(/ISRC 精准命中/g, 'Exact ISRC match')
    .replace(/映射等价图已确认为同一曲目（/g, 'Matched via equivalence graph (')
    .replace(/跨源元数据一致（/g, 'Cross-source metadata match (')
    // Metric fragments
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
    // Common short AI pick reasons
    .replace(/中文歌名匹配，且为录音室原版/g, 'Chinese title matched, original studio version')
    .replace(/歌名与歌手一致，且为录音室原版/g, 'Title & artist match, original studio version')
    .replace(/歌名匹配且为录音室原版/g, 'Title matched, original studio version')
    .replace(/简短中文理由/g, 'Best candidate selected by AI')
    // Normalize full-width parentheses/punctuation left over after substitutions
    .replace(/（/g, '(')
    .replace(/）/g, ')');

  return text;
}
