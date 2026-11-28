import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import englishMessages from '@locales/en/messages.json';

import englishShell from '@/pages/content/panelShell/messages/en.json';
import russianShell from '@/pages/content/panelShell/messages/ru.json';
import englishPanel from '@/pages/panel/messages/en.json';
import russianPanel from '@/pages/panel/messages/ru.json';
import { APP_LANGUAGES } from '@/utils/language';
import { getLoadedTranslations, isTranslationKey, loadTranslations } from '@/utils/translations';

const PRIMITIVES_DIR = join(process.cwd(), 'src/features/plugins/verbs');

/** Every `verbs/<primitive>/messages` folder, read from disk independently of the Vite glob. */
function primitiveMessageDirs(): string[] {
  return readdirSync(PRIMITIVES_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(PRIMITIVES_DIR, entry.name, 'messages'))
    .filter((dir) => existsSync(dir));
}

describe('translations', () => {
  it('keeps other languages unloaded until requested and shares concurrent loads', async () => {
    expect(getLoadedTranslations('en')?.extName).toBe(englishMessages.extName.message);
    expect(getLoadedTranslations('ja')).toBeUndefined();
    const first = loadTranslations('ja');
    expect(loadTranslations('ja')).toBe(first);
    const ja = await first;
    expect(getLoadedTranslations('ja')).toBe(ja);
    expect(ja.commonClose).toBe('閉じる');
    expect(await loadTranslations('ja')).toBe(ja);
  });

  it('contains the same keys for all languages at runtime', async () => {
    const enKeys = Object.keys(await loadTranslations('en')).sort();
    for (const lang of APP_LANGUAGES) {
      const keys = Object.keys(await loadTranslations(lang)).sort();
      expect(keys).toEqual(enKeys);
    }
  });

  it('recognizes valid keys via isTranslationKey', () => {
    expect(isTranslationKey('extName')).toBe(true);
    expect(isTranslationKey('__not_a_real_key__')).toBe(false);
  });

  it('serves both Panel owners’ strings through the eager and lazy locale tables', async () => {
    const english = getLoadedTranslations('en');
    const russian = await loadTranslations('ru');
    for (const [strings, fragment] of [
      [english, englishShell],
      [english, englishPanel],
      [russian, russianShell],
      [russian, russianPanel],
    ] as const) {
      for (const [key, { message }] of Object.entries(fragment)) {
        expect(isTranslationKey(key)).toBe(true);
        expect((strings as Record<string, string>)[key]).toBe(message);
      }
    }
  });

  it("serves each primitive's own strings in every language", async () => {
    const dirs = primitiveMessageDirs();
    expect(dirs.length).toBeGreaterThan(0);
    for (const dir of dirs) {
      for (const lang of APP_LANGUAGES) {
        const messages = JSON.parse(readFileSync(join(dir, `${lang}.json`), 'utf8')) as Record<
          string,
          { message: string }
        >;
        const strings: Record<string, string> = await loadTranslations(lang);
        for (const [key, { message }] of Object.entries(messages)) {
          expect(isTranslationKey(key)).toBe(true);
          expect(strings[key]).toBe(message);
        }
      }
    }
  });
});
