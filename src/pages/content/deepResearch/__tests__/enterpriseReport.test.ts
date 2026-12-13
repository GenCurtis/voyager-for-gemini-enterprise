// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/team/r/research/789" }
import { beforeAll, expect, it, vi } from 'vitest';

import { ConversationExportService } from '@/features/export/services/ConversationExportService';
import { createContentExtractor } from '@/features/export/services/DOMContentExtractor';
import { MarkdownFormatter } from '@/features/export/services/MarkdownFormatter';
import { ExportFormat } from '@/features/export/types/export';

import { installEnterpriseShadowDomSupport } from '../../enterpriseShadowDom';
import { resolveExportAdapter } from '../../export/adapter/platformAdapters';
import { captureResearchSection } from '../enterpriseReport';

beforeAll(() => {
  installEnterpriseShadowDomSupport();
});

it('attributes document Markdown to the fork with a local offset and the original report link', async () => {
  const spy = vi.spyOn(MarkdownFormatter, 'download').mockImplementation(() => {});
  try {
    await ConversationExportService.export(
      [{ user: '', assistant: '## Study\n\nRain.', starred: false }],
      { url: location.href, exportedAt: '2026-11-29T20:43:00Z', title: 'Study', count: 1 },
      { format: ExportFormat.MARKDOWN, layout: 'document', documentAttribution: true },
    );
    const file = spy.mock.calls[0][0];
    expect(file).toContain(location.href);
    expect(file).toContain(
      '[Voyager for Gemini Enterprise](https://github.com/GenCurtis/voyager-for-gemini-enterprise)',
    );
    expect(file).toMatch(/UTC[+-]\d/);
    expect(file.match(/Study/g)).toHaveLength(1);
  } finally {
    spy.mockRestore();
  }
});

function section() {
  const section = document.createElement('div');
  section.innerHTML = '<div class="section-blocks"></div>';
  return section;
}

function addBlock(parent: Element, content: string, heading = '') {
  const block = parent.firstElementChild!.appendChild(document.createElement('div'));
  block.className = 'section-block';
  block.innerHTML =
    '<div class="block-header"><span class="header-text"></span></div><div class="block-content"><ucs-text-streamer></ucs-text-streamer></div>';
  block.querySelector('.header-text')!.textContent = heading;
  const answer = block
    .querySelector('ucs-text-streamer')!
    .attachShadow({ mode: 'open' })
    .appendChild(document.createElement('ucs-response-markdown'));
  const fast = answer
    .attachShadow({ mode: 'open' })
    .appendChild(document.createElement('ucs-fast-markdown'));
  const root = fast.attachShadow({ mode: 'open' });
  root.innerHTML = '<div class="markdown-document">' + content + '</div>';
  function cite(index: number, menu: string) {
    const slot = document.createElement('slot');
    slot.name = 'src' + index;
    slot.slot = 'mid' + index;
    fast.append(slot);
    const span = answer.appendChild(document.createElement('span'));
    span.slot = slot.name;
    span.className = 'citation-slot';
    span
      .appendChild(document.createElement('ucs-citation-chips'))
      .attachShadow({ mode: 'open' }).innerHTML =
      '<md-assist-chip>Chip chrome</md-assist-chip><md-menu class="citation-popover" aria-hidden="true">' +
      menu +
      '</md-menu>';
  }
  return { block, root, cite };
}

it('freezes nested slot citations at the sentence and preserves later blocks in the actual export reader', () => {
  const report = section();
  const { cite, root } = addBlock(
    report,
    '<h3>Race</h3><p>Lap one <slot name="mid0"></slot></p><p>Lap two <slot name="mid1"></slot><span class="sr-only">Duplicate</span></p>',
  );
  cite(
    0,
    '<a class="single-popover-link" href="https://alpha.test/a"><img><span>Popover</span></a>',
  );
  cite(
    1,
    '<md-menu-item href="https://beta.test/b"><span class="popover-domain">Beta</span></md-menu-item><md-menu-item href="https://beta.test/b"></md-menu-item><md-menu-item href="http://gamma.test/c"></md-menu-item>',
  );
  addBlock(
    report,
    '<p>Finish <a href="https://delta.test/d">timing</a><button>Copy</button><span role="button">Toggle</span></p>',
  );
  const snapshot = captureResearchSection(report)!;
  expect(snapshot).toBeTruthy();
  expect(root.querySelectorAll('slot')).toHaveLength(2);
  report.replaceChildren();
  expect(Array.from(snapshot.querySelectorAll('a'), (a) => a.href)).toEqual([
    'https://alpha.test/a',
    'https://beta.test/b',
    'http://gamma.test/c',
    'https://delta.test/d',
  ]);
  const result = createContentExtractor(resolveExportAdapter()).extractAssistantContent(snapshot);
  expect(result.text).toMatch(
    /Race[\s\S]+Lap one.*alpha\.test[\s\S]+Lap two.*beta\.test.*gamma\.test[\s\S]+Finish.*delta\.test/,
  );
  expect(result.text).not.toMatch(/Popover|Chip chrome|Duplicate|Copy|Toggle/);
});

it('keeps user-visible steps separate from the report and refuses an unloaded or busy block', () => {
  const steps = section();
  const { block } = addBlock(steps, '<p>Rain</p>', 'Weather');
  block.classList.add('collapsed');
  expect(captureResearchSection(steps)).toBeNull();
  const second = addBlock(steps, '<p>Tyre wear</p>', 'Strategy');
  const snapshot = captureResearchSection(steps, true)!;
  expect(Array.from(snapshot.children, (n) => [n.localName, n.textContent])).toEqual([
    ['h2', 'Weather'],
    ['p', 'Rain'],
    ['h2', 'Strategy'],
    ['p', 'Tyre wear'],
  ]);
  second.block.setAttribute('aria-busy', 'true');
  expect(captureResearchSection(steps, true)).toBeNull();
  second.block.removeAttribute('aria-busy');
  second.root.replaceChildren();
  expect(captureResearchSection(steps, true)).toBeNull();
});

it('keeps text but never turns unsafe or credential-bearing destinations into exported links', () => {
  const report = section();
  addBlock(
    report,
    '<p><a href="data:text/plain,foo">A</a><a href="https://name:pass@sample.test/">B</a><a href="/local">C</a><iframe></iframe></p>',
  );
  const copy = captureResearchSection(report)!;
  expect(copy.textContent).toBe('ABC');
  expect(copy.querySelector('a,iframe')).toBeNull();
});
