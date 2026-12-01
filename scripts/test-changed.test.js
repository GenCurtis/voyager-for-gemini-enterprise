import { describe, expect, it } from 'vitest';

import { testsReadingDiskInputs } from './test-changed.mjs';

describe('test:changed', () => {
  it('selects the tests that read a changed public script from disk', () => {
    expect(testsReadingDiskInputs([`public/${'usage'}-observer.js`])).toContain(
      'src/features/plugins/builtin/claudeUsage/observer.test.ts',
    );
  });

  it.each([
    '.oxlintrc.json',
    'scripts/oxlint-plugin-voyager/sleeps.mjs',
    'scripts/oxlint-plugin-voyager/baseline.json',
  ])('exercises real CLI consumers when %s changes', (file) => {
    expect(testsReadingDiskInputs([file])).toEqual([
      'scripts/__tests__/architecture-lint.test.ts',
      'scripts/oxlint-plugin-voyager',
    ]);
  });

  it('selects nothing for changes outside public scripts', () => {
    expect(testsReadingDiskInputs(['src/core/utils/version.ts', 'public/x.css'])).toEqual([]);
  });
});
