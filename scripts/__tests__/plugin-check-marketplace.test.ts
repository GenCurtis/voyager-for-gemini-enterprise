import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { REQUIRED_PLUGIN_LOCALES, checkMarketplaceIndex, checkPluginDir } from '../plugin-check';

const tempRoots: string[] = [];

afterEach(() => {
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function writeJson(path: string, value: unknown): void {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function fullI18n(): Record<string, { name: string; description: string }> {
  return Object.fromEntries(
    REQUIRED_PLUGIN_LOCALES.map((locale) => [
      locale,
      { name: `Outline (${locale})`, description: `Desc (${locale}).` },
    ]),
  );
}

function makeEnterpriseCatalog(opts: {
  readonly homepage?: string;
  readonly marketplace?: readonly { name: string; source: string; official?: boolean }[];
}) {
  const catalogDir = join(mkdtempSync(join(tmpdir(), 'gv-enterprise-check-')), 'catalog');
  tempRoots.push(join(catalogDir, '..'));
  const siteDir = join(catalogDir, 'sites', 'gemini-enterprise');
  const pluginDir = join(siteDir, 'plugins', 'answer-outline');
  mkdirSync(pluginDir, { recursive: true });

  writeJson(join(siteDir, 'site.json'), {
    $schema: 'https://voyager.nagi.fun/site.schema.json',
    id: 'gemini-enterprise',
    label: 'Gemini Enterprise',
    matches: ['https://vertexaisearch.cloud.google.com/*'],
    selectors: {
      userTurn: '.question-wrapper',
      assistantTurn: 'ucs-summary',
      codeBlock: 'pre:has(> code)',
      composer: '.ProseMirror[contenteditable="true"]',
    },
    theme: {
      hostSelector: 'body',
      lightSelector: 'body:not(.dark-theme)',
      darkSelector: 'body.dark-theme',
    },
    brandColor: '#4285f4',
    capabilities: ['chat'],
  });
  writeJson(join(pluginDir, 'plugin.json'), {
    $schema: 'https://voyager.nagi.fun/plugin.schema.json',
    id: 'voyager.gemini-enterprise-answer-outline',
    name: 'Gemini Enterprise · Answer outline',
    version: '1.0.0',
    description: 'Collapsible outline.',
    i18n: fullI18n(),
    author: 'voyager-official',
    category: 'readability',
    license: 'GPL-3.0-or-later',
    homepage: opts.homepage ?? 'https://github.com/GenCurtis/voyager-for-gemini-enterprise',
    engine: '>=1.11.0',
    tier: 'declarative',
    matches: ['https://vertexaisearch.cloud.google.com/*'],
    requires: { handlers: [], semantic: ['assistantTurn'] },
    contributes: { styles: [{ target: 'ucs-summary', css: '.gv-test { color: inherit; }' }] },
  });
  writeFileSync(join(pluginDir, 'README.md'), '# Answer outline\n', 'utf8');
  if (opts.marketplace) {
    writeJson(join(catalogDir, 'marketplace.json'), { plugins: opts.marketplace });
  }
  return { sitesDir: join(catalogDir, 'sites'), pluginDir };
}

describe('plugin:check marketplace index and Enterprise homepage guards', () => {
  it('fails when a store plugin is missing from marketplace.json (919e4ccfe bug)', async () => {
    const { pluginDir } = makeEnterpriseCatalog({ marketplace: [] });
    const result = await checkPluginDir(pluginDir);
    expect(result.ok).toBe(false);
    expect(result.issues).toEqual([
      expect.stringContaining(
        'Add {"name":"gemini-enterprise-answer-outline","source":"sites/gemini-enterprise/plugins/answer-outline/plugin.json","official":true}',
      ),
    ]);
  });

  it('fails when a gemini-enterprise plugin points homepage at upstream voyager-crew/voyager', async () => {
    const { pluginDir } = makeEnterpriseCatalog({
      homepage: 'https://github.com/voyager-crew/voyager',
      marketplace: [
        {
          name: 'gemini-enterprise-answer-outline',
          source: 'sites/gemini-enterprise/plugins/answer-outline/plugin.json',
          official: true,
        },
      ],
    });
    const result = await checkPluginDir(pluginDir);
    expect(result.ok).toBe(false);
    expect(result.issues).toEqual([
      expect.stringContaining('https://github.com/GenCurtis/voyager-for-gemini-enterprise'),
    ]);
  });

  it('flags duplicate and stale entries in marketplace.json', () => {
    const { sitesDir } = makeEnterpriseCatalog({
      marketplace: [
        {
          name: 'gemini-enterprise-answer-outline',
          source: 'sites/gemini-enterprise/plugins/answer-outline/plugin.json',
          official: true,
        },
        {
          name: 'gemini-enterprise-answer-outline',
          source: 'sites/gemini-enterprise/plugins/missing/plugin.json',
          official: true,
        },
      ],
    });
    const issues = checkMarketplaceIndex(sitesDir);
    expect(issues).toEqual(
      expect.arrayContaining([
        expect.stringContaining('missing file sites/gemini-enterprise/plugins/missing/plugin.json'),
        expect.stringContaining('duplicate name "gemini-enterprise-answer-outline"'),
      ]),
    );
  });

  it('passes when the Enterprise plugin is indexed and points to the fork repository', async () => {
    const { sitesDir, pluginDir } = makeEnterpriseCatalog({
      marketplace: [
        {
          name: 'gemini-enterprise-answer-outline',
          source: 'sites/gemini-enterprise/plugins/answer-outline/plugin.json',
          official: true,
        },
      ],
    });
    expect(await checkPluginDir(pluginDir)).toMatchObject({ ok: true, issues: [] });
    expect(checkMarketplaceIndex(sitesDir)).toEqual([]);
  });
});
