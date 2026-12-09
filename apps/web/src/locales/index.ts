import zhCN from './zh-CN.json';
import enUS from './en-US.json';

export type Locale = 'zh-CN' | 'en-US';

export type LocaleMessages = typeof zhCN;
export type TranslationKey = keyof LocaleMessages;
export type TranslationParams = Record<string, string | number | boolean | null | undefined>;

export interface LocaleMeta {
  code: Locale;
  label: string;
  shortLabel: string;
}

export const SUPPORTED_LOCALES: readonly LocaleMeta[] = [
  { code: 'zh-CN', label: '简体中文', shortLabel: '中文' },
  { code: 'en-US', label: 'English', shortLabel: 'EN' },
] as const;

export const LOCALE_CATALOGS: Record<Locale, Record<TranslationKey, string>> = {
  'zh-CN': zhCN,
  'en-US': enUS,
};

export function interpolateMessage(template: string, params?: TranslationParams): string {
  if (!params) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => {
    const val = params[key];
    return val === undefined || val === null ? match : String(val);
  });
}

export function translateKey(
  locale: Locale,
  key: TranslationKey,
  params?: TranslationParams,
): string {
  const catalog = LOCALE_CATALOGS[locale] ?? LOCALE_CATALOGS['zh-CN'];
  const template = catalog[key] ?? LOCALE_CATALOGS['zh-CN'][key] ?? key;
  return interpolateMessage(template, params);
}
