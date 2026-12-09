import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webSrcDir = path.resolve(__dirname, '../../web/src');
const localesDir = path.resolve(webSrcDir, 'locales');

function loadLocale(fileName: string): Record<string, string> {
  const fullPath = path.join(localesDir, fileName);
  return JSON.parse(fs.readFileSync(fullPath, 'utf8')) as Record<string, string>;
}

function extractPlaceholders(value: string): string[] {
  const matches = value.matchAll(/\{\{(\w+)\}\}/g);
  return [...new Set([...matches].map((m) => m[1]!))].sort();
}

function walkTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'locales' || entry.name === 'assets') continue;
      out.push(...walkTsFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      if (full.endsWith(path.join('lib', 'i18n.tsx'))) continue;
      out.push(full);
    }
  }
  return out;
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

      // Allow legitimate mentions of Chinese script names, block accidental CJK prose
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

  it('contains zero hardcoded CJK string/JSX literals outside locales/ and lib/i18n.tsx', () => {
    const cjkRe = /[\u4e00-\u9fff]/;
    const violations: string[] = [];

    for (const file of walkTsFiles(webSrcDir)) {
      const text = fs.readFileSync(file, 'utf8');
      const sf = ts.createSourceFile(
        file,
        text,
        ts.ScriptTarget.Latest,
        true,
        file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
      );
      const rel = path.relative(webSrcDir, file);
      const visit = (node: ts.Node) => {
        if (
          ts.isStringLiteral(node) ||
          ts.isNoSubstitutionTemplateLiteral(node) ||
          ts.isTemplateHead(node) ||
          ts.isTemplateMiddle(node) ||
          ts.isTemplateTail(node) ||
          ts.isJsxText(node)
        ) {
          const val = node.text ?? '';
          if (cjkRe.test(val)) {
            const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
            violations.push(`${rel}:${line}: ${JSON.stringify(val.trim().slice(0, 60))}`);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }

    expect(violations).toEqual([]);
  });
});
