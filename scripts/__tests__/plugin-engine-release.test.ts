import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { bumpVersionFiles } from '../lib/bumpVersionFiles';
import { unreleasedPluginEngineIssues } from '../lib/pluginEngineRelease';

const repoRoot = resolve(__dirname, '../..');
const tempRoots: string[] = [];
const contractPath = 'src/features/plugins/verbs/futureVerb/contract.ts';
const baselinePath = 'src/features/plugins/verbs/futureVerb/paramsBaseline.json';
const pluginPath = 'src/features/plugins/catalog/sites/example/plugins/future/plugin.json';
const builtinPath = 'src/features/plugins/builtin/index.ts';
const constantsPath = 'src/features/plugins/constants.ts';

function write(root: string, path: string, source: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), source);
}

/** Exercise the shared bump and release scanner against independent release files. */
function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), 'gv-engine-release-'));
  tempRoots.push(root);
  write(root, constantsPath, readFileSync(join(repoRoot, constantsPath), 'utf8'));
  write(root, 'package.json', '{"version": "1.9.9", "type": "module"}\n');
  for (const path of [
    'manifest.json',
    'manifest.dev.json',
    'packages/create-voyager-plugin/package.json',
  ]) {
    write(root, path, '{"version": "1.9.9", "type": "module"}\n');
  }
  write(
    root,
    'Voyager/Voyager.xcodeproj/project.pbxproj',
    'MARKETING_VERSION = 1.9.9;\nCURRENT_PROJECT_VERSION = 1.9.9;\n',
  );
  write(
    root,
    contractPath,
    "export const contract = { name: 'futureVerb', sinceEngine: 'next', params: { extra: { sinceEngine: 'next', required: false } } };\n",
  );
  write(
    root,
    baselinePath,
    JSON.stringify({
      sinceEngine: 'next',
      params: { extra: { sinceEngine: 'next', type: 'boolean', required: false } },
    }),
  );
  write(
    root,
    pluginPath,
    JSON.stringify({
      engine: '>=next',
      description: "Keep next and sinceEngine: 'next' in user data",
    }),
  );
  write(
    root,
    builtinPath,
    "export const BUILTIN = [make({ id: 'a', engine: '>=next' }), make({ id: 'b', engine: '>=1.0.0' })];\n",
  );
  write(
    root,
    'src/features/plugins/verbs/shipped/contract.ts',
    "export const contract = { name: 'shipped', sinceEngine: '1.0.0', params: { extra: { sinceEngine: 'next', required: false } } };\n",
  );
  write(
    root,
    'src/features/plugins/verbs/shipped/paramsBaseline.json',
    JSON.stringify({
      sinceEngine: '1.0.0',
      params: { extra: { sinceEngine: 'next', type: 'boolean', required: false } },
    }),
  );
  return root;
}

function json(root: string, path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(root, path), 'utf8')) as Record<string, unknown>;
}

afterEach(() => {
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('plugin engine release stamping', () => {
  it('blocks release before bump and stamps contracts, parameter baselines and plugin engines together', () => {
    const root = fixture();
    const before = unreleasedPluginEngineIssues(root).join('\n');
    expect(before).toContain(contractPath);
    expect(before).toContain(baselinePath);
    expect(before).toContain(pluginPath);
    expect(before).toContain(builtinPath);

    bumpVersionFiles(root);
    for (const path of [
      'package.json',
      'manifest.json',
      'manifest.dev.json',
      'packages/create-voyager-plugin/package.json',
    ]) {
      expect(json(root, path).version).toBe('2.0.0');
    }
    expect(readFileSync(join(root, 'Voyager/Voyager.xcodeproj/project.pbxproj'), 'utf8')).toBe(
      'MARKETING_VERSION = 2.0.0;\nCURRENT_PROJECT_VERSION = 2.0.0;\n',
    );
    expect(readFileSync(join(root, constantsPath), 'utf8')).toBe(
      readFileSync(join(repoRoot, constantsPath), 'utf8'),
    );
    expect(readFileSync(join(root, contractPath), 'utf8')).toContain("sinceEngine: '2.0.0'");
    expect(readFileSync(join(root, builtinPath), 'utf8')).toBe(
      "export const BUILTIN = [make({ id: 'a', engine: '>=2.0.0' }), make({ id: 'b', engine: '>=1.0.0' })];\n",
    );
    expect(json(root, baselinePath)).toEqual({
      sinceEngine: '2.0.0',
      params: { extra: { sinceEngine: '2.0.0', type: 'boolean', required: false } },
    });
    expect(json(root, 'src/features/plugins/verbs/shipped/paramsBaseline.json')).toEqual({
      sinceEngine: '1.0.0',
      params: { extra: { sinceEngine: '2.0.0', type: 'boolean', required: false } },
    });
    expect(json(root, pluginPath)).toEqual({
      engine: '>=2.0.0',
      description: "Keep next and sinceEngine: 'next' in user data",
    });
    expect(unreleasedPluginEngineIssues(root)).toEqual([]);

    const constants = readFileSync(join(root, constantsPath), 'utf8');
    bumpVersionFiles(root, '3.4.5');
    expect(json(root, 'package.json').version).toBe('3.4.5');
    expect(readFileSync(join(root, constantsPath), 'utf8')).toBe(constants);
  });

  it('stamps next with an explicit release version, and again on a re-bump to the same version', () => {
    const root = fixture();
    bumpVersionFiles(root, '2.4.0');
    expect(readFileSync(join(root, contractPath), 'utf8')).toContain("sinceEngine: '2.4.0'");
    expect(json(root, pluginPath).engine).toBe('>=2.4.0');

    write(root, pluginPath, '{"engine":">=next"}');
    bumpVersionFiles(root, '2.4.0');
    expect(json(root, 'package.json').version).toBe('2.4.0');
    expect(json(root, pluginPath)).toEqual({ engine: '>=2.4.0' });
  });

  it('catches an unpublished parameter even when its primitive and plugin are already released', () => {
    const root = fixture();
    write(
      root,
      contractPath,
      "export const contract = { sinceEngine: '1.0.0', params: { extra: { sinceEngine: 'next' } } };\n",
    );
    write(root, baselinePath, '{"sinceEngine":"1.0.0","params":{"extra":{"sinceEngine":"next"}}}');
    write(root, pluginPath, '{"engine":">=1.0.0"}');
    const issues = unreleasedPluginEngineIssues(root).join('\n');
    expect(issues).toContain(contractPath);
    expect(issues).toContain(baselinePath);
  });

  it('rejects malformed declarations before changing any release versions', () => {
    const root = fixture();
    write(root, pluginPath, '{"engine": ">=next",');
    expect(() => bumpVersionFiles(root)).toThrow();
    expect(json(root, 'package.json').version).toBe('1.9.9');
    expect(readFileSync(join(root, contractPath), 'utf8')).toContain("sinceEngine: 'next'");
    expect(() => unreleasedPluginEngineIssues(root)).toThrow();
  });

  it('stamps quoted and template declaration fields and imported parameter data while preserving prose', () => {
    const root = fixture();
    const sharedPath = 'src/features/plugins/verbs/codeBlockDiagramParams.ts';
    const contract = [
      "import { params } from '../codeBlockDiagramParams';",
      "// sinceEngine: 'next' describes the authoring notation.",
      'export const contract = {',
      '  "sinceEngine": `next`,',
      '  params,',
      "  description: \"Keep sinceEngine: 'next' and engine: 'next' in this text.\",",
      '};',
      '',
    ].join('\n');
    const shared = [
      "// sinceEngine: 'next' is prose, not a declaration.",
      'export const params = {',
      "  extra: { 'sinceEngine': `next`, type: 'boolean', required: false },",
      '  label: { description: "sinceEngine: \'next\'", required: false },',
      '};',
      '',
    ].join('\n');
    write(root, contractPath, contract);
    write(root, sharedPath, shared);
    const untouchedPath = 'src/features/plugins/verbs/futureVerb/index.ts';
    write(root, untouchedPath, "export const userData = { sinceEngine: 'next' };\n");
    const plugin =
      '{\n  "engine": ">=next",\n  "metadata": { "engine": ">=next" },\n  "description": "engine: \'next\'"\n}\n';
    write(root, pluginPath, plugin);
    const before = unreleasedPluginEngineIssues(root).join('\n');
    expect(before).toContain(sharedPath);
    expect(before).toContain(contractPath);
    expect(before).not.toContain(untouchedPath);

    bumpVersionFiles(root);
    expect(readFileSync(join(root, contractPath), 'utf8')).toBe(
      contract.replace('"sinceEngine": `next`', '"sinceEngine": `2.0.0`'),
    );
    expect(readFileSync(join(root, sharedPath), 'utf8')).toBe(
      shared.replace("'sinceEngine': `next`", "'sinceEngine': `2.0.0`"),
    );
    expect(readFileSync(join(root, untouchedPath), 'utf8')).toBe(
      "export const userData = { sinceEngine: 'next' };\n",
    );
    expect(readFileSync(join(root, pluginPath), 'utf8')).toBe(
      plugin.replace('"engine": ">=next"', '"engine": ">=2.0.0"'),
    );
    expect(unreleasedPluginEngineIssues(root)).toEqual([]);
  });
});
