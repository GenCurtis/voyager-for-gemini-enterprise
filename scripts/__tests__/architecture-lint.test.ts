import JSON5 from 'json5';
// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { expect, it } from 'vitest';

it('enforces extension context boundaries and cycles through the repository lint config', () => {
  const workspace = mkdtempSync(join(tmpdir(), 'voyager-architecture-lint-'));
  try {
    const config = JSON5.parse<{ jsPlugins: { specifier: string }[] }>(
      readFileSync('.oxlintrc.json', 'utf8'),
    );
    // Preserve the real policy with paths scoped to an isolated example src tree.
    for (const plugin of config.jsPlugins) plugin.specifier = resolve(plugin.specifier);
    writeFileSync(join(workspace, '.oxlintrc.json'), JSON.stringify(config));

    const sources = {
      'src/core/aliased.ts': "export type { Contract } from '@/pages/popup/model';",
      'src/core/relative.ts': "export { model } from '../pages/popup/model';",
      'src/core/integration.test.ts': "export { model } from '@/pages/popup/model';",
      'src/core/first.ts': "export { second } from './second'; export const first = 1;",
      'src/core/second.ts': "export { first } from './first'; export const second = 2;",
      'src/pages/background/opener.ts': "export const load = () => import('../popup/model');",
      'src/pages/popup/model.ts': 'export type Contract = string; export const model = 1;',
    };
    for (const [file, source] of Object.entries(sources)) {
      const target = join(workspace, file);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, source);
    }

    const result = spawnSync(
      process.execPath,
      [resolve('node_modules/oxlint/bin/oxlint'), '-f', 'json', 'src'],
      { cwd: workspace, encoding: 'utf8' },
    );
    expect(result.status, result.stderr).toBe(1);
    const report = JSON.parse(result.stdout) as {
      diagnostics: { filename: string; code: string; severity: string }[];
    };
    const errors = report.diagnostics
      .filter(({ severity }) => severity === 'error')
      .map(({ filename, code }) => `${filename.replaceAll('\\', '/')}: ${code}`)
      .sort();
    expect(errors).toEqual([
      'src/core/aliased.ts: eslint(no-restricted-imports)',
      'src/core/first.ts: import(no-cycle)',
      'src/core/relative.ts: eslint(no-restricted-imports)',
      'src/core/second.ts: import(no-cycle)',
      'src/pages/background/opener.ts: eslint(no-restricted-imports)',
    ]);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});
