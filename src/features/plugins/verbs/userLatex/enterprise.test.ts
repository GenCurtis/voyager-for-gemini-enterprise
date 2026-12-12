// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/demo/r/session/123" }
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { textWithLatexSource } from '@/core/utils/userLatexSource';
import { turnSummary } from '@/features/timeline/adapters/catalog/turnHash';
import { userTurnText } from '@/features/timeline/userTurnText';
import { installEnterpriseShadowDomSupport } from '@/pages/content/enterpriseShadowDom';
import { buildCatalogExportAdapter } from '@/pages/content/export/adapter/platform/catalog';
import { captureCatalogWindow } from '@/pages/content/export/sites/catalogMountedSnapshots';
import {
  startSentPromptChips,
  type SentPromptChipsController,
} from '@/pages/content/prompt/SentPromptChips';
import { _resetUserLatexKatexLoader } from '@/pages/content/userLatex';

import { requireBundledSiteAdapter } from '../../catalog/sites';
import { PluginHost } from '../../runtime/PluginHost';
import { StaticSource, fireStateChange, mockState } from '../../runtime/PluginHost.testHarness';
import { BundledCatalogPluginSource } from '../../sources/BundledCatalogPluginSource';
import { holdKatex } from './__tests__/userLatexTestHarness';

const id = 'voyager.gemini-enterprise-user-latex';
const site = requireBundledSiteAdapter('gemini-enterprise');
const prompt = { id: 'brief', name: 'Secret label', text: 'Explain {{math}} in one sentence.' };
const message = 'Explain $x^2$ in one sentence. Compare $$y^3$$.';
let host: PluginHost;
let chips: SentPromptChipsController | undefined;

function question(text: string) {
  const container = document.createElement('div');
  container.setAttribute('data-turn-id', String(document.body.children.length));
  container.innerHTML =
    '<div class="question-wrapper"><span class="toolbar">$toolbar$</span><ucs-fast-markdown></ucs-fast-markdown></div><ucs-summary>$answer$</ucs-summary>';
  document.body.appendChild(container);
  const bubble = container.querySelector<HTMLElement>('.question-wrapper')!;
  const root = bubble.querySelector('ucs-fast-markdown')!.attachShadow({ mode: 'open' });
  root.innerHTML =
    '<div class="markdown-document"><p><span data-markdown-start-index="0"></span></p></div>';
  const body = root.querySelector<HTMLElement>('.markdown-document')!;
  const line = body.querySelector('span')!;
  line.textContent = text;
  return { container, bubble, root, body, line };
}

async function enabled(value = true) {
  fireStateChange({ [id]: { enabled: value, installedAt: 1 } });
  await host.whenSettled();
}

beforeEach(async () => {
  installEnterpriseShadowDomSupport();
  _resetUserLatexKatexLoader();
  mockState({});
  const plugins = (await new BundledCatalogPluginSource().list()).filter(
    (plugin) => plugin.id === id,
  );
  expect(plugins).toHaveLength(1);
  host = new PluginHost({
    url: location.href,
    sources: [new StaticSource(plugins)],
    doc: document,
    requestCatalogRefresh: () => {},
  });
  await host.start();
});

afterEach(() => {
  chips?.destroy();
  chips = undefined;
  host?.stop();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  _resetUserLatexKatexLoader();
});

it('renders only the sent Markdown and preserves source, label matching, timeline and export', async () => {
  const { container, bubble, root, body, line } = question(message);
  const original = line.firstChild;
  const exported = () =>
    captureCatalogWindow(site, buildCatalogExportAdapter(site)).find((row) => row.role === 'user')!
      .text;
  const before = exported();
  expect(before).toContain(message);
  expect(root.querySelector('.katex')).toBeNull();
  const summary = turnSummary(body);
  await enabled();
  await vi.waitFor(() => expect(line.querySelectorAll('.katex')).toHaveLength(2));
  expect(container.querySelector('.toolbar')!.textContent).toBe('$toolbar$');
  expect(container.querySelector('ucs-summary')!.textContent).toBe('$answer$');
  expect(turnSummary(body)).toBe(summary);
  expect(userTurnText(bubble)).toBe(message);
  expect(exported()).toBe(before);
  chips = startSentPromptChips({ prompts: [prompt], scheme: () => 'light' });
  expect(root.querySelector('[data-gv-component="sent-prompt"]')).not.toBeNull();
  expect(container.outerHTML).not.toContain(prompt.name);
  expect(body.hidden).toBe(true);
  expect(userTurnText(bubble)).toBe(message);
  expect(exported()).toBe(before);
  await enabled(false);
  chips.refresh();
  expect(root.querySelector('[data-gv-component="sent-prompt"]')).not.toBeNull();
  expect(line.firstChild).toBe(original);
  expect(line.textContent).toBe(message);
  expect(root.querySelector('link, style')).toBeNull();
});

it('preserves selected source when copying a rendered prompt without the formula-copy plugin', async () => {
  const { root, line } = question(message);
  await enabled();
  await vi.waitFor(() => expect(line.querySelector('.katex')).not.toBeNull());
  const range = document.createRange();
  range.selectNodeContents(line);
  Object.defineProperty(root, 'getSelection', {
    value: () => ({ rangeCount: 1, getRangeAt: () => range }),
  });
  const event = new Event('copy', { bubbles: true, composed: true, cancelable: true });
  const setData = vi.fn();
  Object.defineProperty(event, 'clipboardData', { value: { setData } });
  line.dispatchEvent(event);
  expect(setData).toHaveBeenCalledWith('text/plain', message);
  expect(event.defaultPrevented).toBe(true);
});

it('skips links, code, hidden UI, native math and editors when new questions mount', async () => {
  await enabled();
  const { body, line } = question('Price $5');
  const excluded = body.appendChild(document.createElement('div'));
  excluded.innerHTML =
    '<a href="/">$link$</a><code>$code$</code><pre>$pre$</pre><p hidden>$hidden$</p><span class="math-inline" data-latex="host">$native$</span><div contenteditable="true">$editor$</div>';
  const original = excluded.innerHTML;
  const next = question('Next $k$');
  await vi.waitFor(() => expect(next.line.querySelector('.katex')).not.toBeNull());
  expect(excluded.innerHTML).toBe(original);
  expect(line.textContent).toBe('Price $5');
  line.firstChild!.nodeValue = 'Now $z$';
  await vi.waitFor(() => expect(line.querySelector('.katex')).not.toBeNull());
  expect(textWithLatexSource(line)).toBe('Now $z$');
  line.textContent = 'New value $w$';
  await vi.waitFor(() => expect(line.querySelector('.katex')).not.toBeNull());
  expect(textWithLatexSource(line)).toBe('New value $w$');
  await enabled(false);
  expect(line.textContent).toBe('New value $w$');
});

it('keeps host text and links appended after rendering when disabled before the next scan', async () => {
  const { line } = question(message);
  await enabled();
  await vi.waitFor(() => expect(line.querySelector('.katex')).not.toBeNull());
  const link = document.createElement('a');
  link.textContent = 'Reference';
  line.append(' See ', link);
  await enabled(false);
  expect(line.textContent).toBe(message + ' See Reference');
  expect(line.lastChild).toBe(link);
  expect(line.querySelector('.katex')).toBeNull();
});

it('never renders a question reassigned to an answer while KaTeX loads', async () => {
  const release = holdKatex();
  const { bubble, line } = question(message);
  await enabled();
  expect(line.hasAttribute('data-user-latex-owner')).toBe(true);
  bubble.classList.remove('question-wrapper');
  release();
  await vi.waitFor(() => expect(line.hasAttribute('data-user-latex-owner')).toBe(false));
  expect(line.textContent).toBe(message);
});
