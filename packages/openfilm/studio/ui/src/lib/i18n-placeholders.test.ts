import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catalog } from '../../../../../../skills/framino-launch/motion.mjs';
import { en } from '../i18n/en.ts';
import { es } from '../i18n/es.ts';
import { ja } from '../i18n/ja.ts';
import { ko } from '../i18n/ko.ts';
import { zhCN } from '../i18n/zh-CN.ts';
import { BRAND_FONT_IDS } from './framino-motion.ts';

const placeholders = (text: string) => [...text.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();

function flattenStrings(obj: unknown, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  if (!obj || typeof obj !== 'object') return out;
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') out.set(key, v);
    else if (v && typeof v === 'object') {
      for (const [ck, cv] of flattenStrings(v, key)) out.set(ck, cv);
    }
  }
  return out;
}

test('the Spanish editing-export hint names the app as often as the English one', () => {
  assert.deepEqual(placeholders(es.exportCenter.nleHintDraft), placeholders(en.exportCenter.nleHintDraft));
});

test('all 5 Studio locales cover every motionKit, catalog, and brand control key with matching placeholders', () => {
  const locales = { en, 'zh-CN': zhCN, ja, ko, es } as const;
  const enMotion = flattenStrings(en.motionKit);
  for (const def of catalog) {
    assert.ok(enMotion.has(def.id), `missing en motionKit key for component ${def.id}`);
    for (const [field, spec] of Object.entries(def.schema as Record<string, { values?: string[]; itemSchema?: Record<string, { values?: string[] }> }>)) {
      assert.ok(enMotion.has(field), `missing en motionKit key for field ${field}`);
      for (const v of spec.values ?? []) assert.ok(enMotion.has(v), `missing en motionKit key for enum ${v}`);
      for (const [sub, subSpec] of Object.entries(spec.itemSchema ?? {})) {
        assert.ok(enMotion.has(sub), `missing en motionKit key for item field ${sub}`);
        for (const v of subSpec.values ?? []) assert.ok(enMotion.has(v), `missing en motionKit key for item enum ${v}`);
      }
    }
  }
  for (const fontId of BRAND_FONT_IDS) {
    assert.ok(enMotion.has(`font.${fontId}`), `missing en motionKit.font.${fontId}`);
  }
  for (const [code, dict] of Object.entries(locales)) {
    const entries = flattenStrings(dict.motionKit);
    const missing = [...enMotion.keys()].filter(k => !entries.has(k));
    const extra = [...entries.keys()].filter(k => !enMotion.has(k));
    assert.deepEqual(missing, [], `${code} missing motionKit keys`);
    assert.deepEqual(extra, [], `${code} has unexpected motionKit keys`);
    for (const [k, enText] of enMotion) {
      const text = entries.get(k)!;
      assert.ok(text.trim().length > 0, `${code} motionKit.${k} must not be empty`);
      assert.deepEqual(placeholders(text), placeholders(enText), `${code} motionKit.${k} placeholder mismatch`);
    }
    assert.ok(dict.history?.stepMotion && dict.history.stepMotion.trim().length > 0, `${code} missing history.stepMotion`);
    assert.ok(dict.history?.stepBrand && dict.history.stepBrand.trim().length > 0, `${code} missing history.stepBrand`);
    assert.ok(dict.project?.filmMissing && dict.project.filmMissing.trim().length > 0, `${code} missing project.filmMissing`);
    assert.ok(dict.project?.filmUnreadable && dict.project.filmUnreadable.trim().length > 0, `${code} missing project.filmUnreadable`);
    assert.ok(dict.project?.editSaveFailed && dict.project.editSaveFailed.trim().length > 0, `${code} missing project.editSaveFailed`);
  }
});
