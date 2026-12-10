import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, ShieldCheck } from 'lucide-react';
import { sanitizePlatformCookie, type Platform } from '@tunesync/shared';
import { useI18n } from '../lib/i18n';

interface Props {
  platform: Platform;
  rawInput: string;
}

export function CookieSanitizePreview({ platform, rawInput }: Props) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);

  const result = useMemo(() => {
    if (!rawInput.trim()) return null;
    const res = sanitizePlatformCookie(platform, rawInput);
    if (res.bypassed || res.keptCount === 0) return null;
    return res;
  }, [platform, rawInput]);

  if (!result) return null;

  return (
    <div className="rounded-lg border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 px-3 py-2 text-xs text-emerald-900 dark:text-emerald-200 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <ShieldCheck className="size-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span className="font-medium truncate">
            {result.strippedCount > 0
              ? t('accounts.cookieSanitizeSummary', {
                  kept: result.keptCount,
                  stripped: result.strippedCount,
                })
              : t('accounts.cookieSanitizeMinimal', { kept: result.keptCount })}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 hover:underline shrink-0 cursor-pointer"
        >
          <span>{expanded ? t('accounts.cookieSanitizeHide') : t('accounts.cookieSanitizeDetails')}</span>
          {expanded ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
        </button>
      </div>

      {expanded && (
        <div className="pt-1.5 border-t border-emerald-200/60 dark:border-emerald-900/50 space-y-1.5 text-[11px]">
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-emerald-800/80 dark:text-emerald-300/80 font-medium mr-1">
              {t('accounts.cookieSanitizeKeptLabel')}
            </span>
            {result.keptKeys.map((key) => (
              <span
                key={key}
                className="font-mono px-1.5 py-0.5 rounded bg-white/80 dark:bg-zinc-900/70 border border-emerald-200/80 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-200"
              >
                {key}
              </span>
            ))}
          </div>
          {result.strippedKeys.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-slate-600 dark:text-zinc-400 font-medium mr-1">
                {t('accounts.cookieSanitizeStrippedLabel')}
              </span>
              {result.strippedKeys.map((key) => (
                <span
                  key={key}
                  className="font-mono px-1.5 py-0.5 rounded bg-slate-100/90 dark:bg-zinc-800/80 border border-slate-200/80 dark:border-zinc-700 text-slate-500 dark:text-zinc-400 line-through"
                >
                  {key}
                </span>
              ))}
            </div>
          )}
          <p className="text-[10.5px] text-emerald-800/75 dark:text-emerald-300/75">
            {t('accounts.cookieSanitizePrivacyNote')}
          </p>
        </div>
      )}
    </div>
  );
}
