import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const localesDir = path.resolve(__dirname, '../../web/src/locales');

function loadLocale(fileName: string): Record<string, string> {
  const fullPath = path.join(localesDir, fileName);
  return JSON.parse(fs.readFileSync(fullPath, 'utf8')) as Record<string, string>;
}

function extractPlaceholders(value: string): string[] {
  const matches = value.matchAll(/\{\{(\w+)\}\}/g);
  return [...new Set([...matches].map((m) => m[1]!))].sort();
}

describe('Web UI i18n Locale Packs', () => {
  it('maintains 100% key and placeholder parity between zh-CN.json and en-US.json with zero CJK leaks in English', () => {
    const zh = loadLocale('zh-CN.json');
    const en = loadLocale('en-US.json');

    const zhKeys = Object.keys(zh).sort();
    const enKeys = Object.keys(en).sort();

    expect(zhKeys.length).toBeGreaterThan(500);
    expect(enKeys).toEqual(zhKeys);

    const placeholderMismatches: string[] = [];
    const emptyValues: string[] = [];
    const emDashLeaks: string[] = [];
    const cjkInEnglish: string[] = [];

    for (const key of zhKeys) {
      const zhVal = zh[key]!;
      const enVal = en[key]!;

      if (!zhVal.trim()) emptyValues.push(`zh-CN:${key}`);
      if (!enVal.trim()) emptyValues.push(`en-US:${key}`);
      if (zhVal.includes('—')) emDashLeaks.push(`zh-CN:${key}`);
      if (enVal.includes('—')) emDashLeaks.push(`en-US:${key}`);

      const zhPh = extractPlaceholders(zhVal);
      const enPh = extractPlaceholders(enVal);
      if (zhPh.join(',') !== enPh.join(',')) {
        placeholderMismatches.push(`${key}: zh=[${zhPh}] en=[${enPh}]`);
      }

      // Allow legitimate mentions of Chinese script names or language switch button, block accidental CJK prose
      const strippedEn = enVal.replace(/简体中文|繁體中文|中文/g, '');
      if (/[\u4e00-\u9fff]/.test(strippedEn)) {
        cjkInEnglish.push(`${key}: ${enVal}`);
      }
    }

    expect(emptyValues).toEqual([]);
    expect(emDashLeaks).toEqual([]);
    expect(placeholderMismatches).toEqual([]);
    expect(cjkInEnglish).toEqual([]);
  });
});
