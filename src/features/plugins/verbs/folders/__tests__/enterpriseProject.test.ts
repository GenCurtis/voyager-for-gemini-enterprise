// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/demo" }
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { insertIntoComposer } from '@/core/services/composer';
import { findEnterpriseComposer } from '@/core/services/composer/enterprise';
import { installEnterpriseShadowDomSupport } from '@/pages/content/enterpriseShadowDom';
import { buildInstructionBlock } from '@/pages/content/folderProject/instructionBlock';

import { insertProjectInstructions } from '../enterpriseProject';

vi.mock('@/core/services/composer', async (original) => ({
  ...(await original<typeof import('@/core/services/composer')>()),
  insertIntoComposer: vi.fn(() => true),
}));
vi.mock('@/core/services/composer/enterprise', async (original) => ({
  ...(await original<typeof import('@/core/services/composer/enterprise')>()),
  findEnterpriseComposer: vi.fn(),
}));

const project = { name: 'Racing', instructions: 'Answer in SI units.' };
let field: HTMLElement;
beforeEach(() => {
  installEnterpriseShadowDomSupport();
  const bar = document.body.appendChild(document.createElement('ucs-search-bar'));
  const surface = bar.attachShadow({ mode: 'open' });
  field = surface.appendChild(document.createElement('div'));
  field.className = 'ProseMirror';
  field.contentEditable = 'true';
  field.innerHTML = '<p>How fast?</p><p><br></p><p>Why?</p>';
  vi.mocked(findEnterpriseComposer).mockReturnValue(field);
});
afterEach(() => {
  vi.clearAllMocks();
  document.body.replaceChildren();
});

it('uses the shared project block and preserves paragraphs in the existing draft', () => {
  expect(insertProjectInstructions(project)).toBe(true);
  expect(insertIntoComposer).toHaveBeenCalledExactlyOnceWith(
    field,
    buildInstructionBlock(project.name, project.instructions) + 'How fast?\n\nWhy?',
    'replace',
  );
});

it.each(['duplicate', 'mention', 'ambiguous', 'oversized', 'empty', 'invalid'])(
  'leaves the draft untouched on %s',
  (scenario) => {
    const input = { ...project };
    if (scenario === 'duplicate')
      field.innerHTML = '<p>[System Instructions]custom[/System Instructions]</p>';
    if (scenario === 'mention')
      field.innerHTML = '<p><span contenteditable="false">Mention</span></p>';
    if (scenario === 'ambiguous') vi.mocked(findEnterpriseComposer).mockReturnValue(null);
    if (scenario === 'oversized') input.instructions = 'x'.repeat(10001);
    if (scenario === 'empty') input.instructions = '   ';
    if (scenario === 'invalid') Object.assign(input, { instructions: { text: 'bad' } });
    expect(insertProjectInstructions(input)).toBe(false);
    expect(insertIntoComposer).not.toHaveBeenCalled();
  },
);
