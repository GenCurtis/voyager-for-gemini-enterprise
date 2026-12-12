// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/demo/r/session/123" }
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { extractLatexSource } from '@/features/formulaCopy/formulaSource';
import { installEnterpriseShadowDomSupport } from '@/pages/content/enterpriseShadowDom';

import { PluginHost } from '../../runtime/PluginHost';
import { StaticSource, fireStateChange, mockState } from '../../runtime/PluginHost.testHarness';
import { BundledCatalogPluginSource } from '../../sources/BundledCatalogPluginSource';

const id = 'voyager.gemini-enterprise-formula-copy';
const writeText = vi.fn();
const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
let host: PluginHost;
let markdown: ShadowRoot;

beforeEach(async () => {
  installEnterpriseShadowDomSupport();
  const summary = document.body
    .appendChild(document.createElement('ucs-summary'))
    .attachShadow({ mode: 'open' });
  summary.innerHTML =
    '<div><ucs-text-streamer><ucs-response-markdown></ucs-response-markdown></ucs-text-streamer></div>';
  const reply = summary.querySelector('ucs-response-markdown')!.attachShadow({ mode: 'open' });
  markdown = reply
    .appendChild(document.createElement('ucs-fast-markdown'))
    .attachShadow({ mode: 'open' });
  // Enterprise inserts DIVs into paragraphs after parsing. Parsing the whole P as HTML would close it early.
  markdown.innerHTML = '<div class="markdown-document"><p></p><p></p></div>';
  const [inline, block] = markdown.querySelectorAll('p');
  inline.innerHTML =
    'Take <div class="math-inline" data-latex="x^2"><span class="katex"><span class="katex-html">x²</span></span></div> now.';
  block.innerHTML =
    '<div class="math-block" data-latex="y^3"><span class="katex-display"><span class="katex"><span class="katex-html">y³</span></span></span></div>';
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  mockState({});
  const plugins = (await new BundledCatalogPluginSource().list()).filter(
    (plugin) => plugin.id === id,
  );
  expect(plugins, id).toHaveLength(1);
  host = new PluginHost({
    url: location.href,
    sources: [new StaticSource(plugins)],
    doc: document,
    requestCatalogRefresh: () => {},
  });
  await host.start();
});

afterEach(() => {
  host?.stop();
  document.body.replaceChildren();
  if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard);
  else Reflect.deleteProperty(navigator, 'clipboard');
  writeText.mockClear();
});

async function configure(enabled: boolean, settings: Record<string, string | boolean> = {}) {
  fireStateChange({ [id]: { enabled, installedAt: 1, settings } });
  await host.whenSettled();
}

it('reads the source for a rendered formula from its Enterprise wrapper only', () => {
  const rendered = markdown.querySelector<HTMLElement>('.katex')!;
  expect(extractLatexSource(rendered)).toBe('x^2');
  expect(extractLatexSource(markdown.querySelector<HTMLElement>('.katex-display')!)).toBe('y^3');
  expect(extractLatexSource(markdown.querySelector('p')!)).toBeNull();
});

it('does not take over controls or infer TeX from visual glyphs', async () => {
  await configure(true);
  markdown.innerHTML = `
    <div contenteditable="true"><div class="math-inline" data-latex="draft"></div></div>
    <button><span class="math-inline" data-latex="action"></span></button>
    <div class="math-block"><span class="katex">x²</span></div>`;
  for (const node of markdown.querySelectorAll<HTMLElement>('[data-latex], .katex')) node.click();
  expect(writeText).not.toHaveBeenCalled();
});

it('limits hover styles to a formula renderer under the pointer and releases them on disable', async () => {
  await configure(true);
  const moveTo = (node: Element) =>
    node.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, composed: true }));
  const formula = markdown.querySelector('.katex-html')!;
  expect(markdown.querySelector('style')).toBeNull();
  moveTo(formula);
  expect(markdown.querySelector('style')?.textContent).toContain(':hover');
  moveTo(document.body);
  expect(markdown.querySelector('style')).toBeNull();
  moveTo(formula);
  await configure(false);
  expect(markdown.querySelector('style')).toBeNull();
});

it('copies only after opt-in, follows the format, and stops after disabling', async () => {
  const inline = markdown.querySelector<HTMLElement>('.katex-html')!;
  inline.click();
  expect(writeText).not.toHaveBeenCalled();
  await configure(true);
  inline.click();
  markdown.querySelector<HTMLElement>('.katex-display .katex')!.click();
  expect(writeText.mock.calls).toEqual([['$x^2$'], ['$$y^3$$']]);

  await configure(true, { format: 'no-dollar' });
  // A later reply streams in without reinstalling the plugin.
  const late = markdown.appendChild(document.createElement('div'));
  late.className = 'math-inline';
  late.dataset.latex = 'z^4';
  late.click();
  expect(writeText).toHaveBeenLastCalledWith('z^4');
  await configure(false);
  inline.click();
  expect(writeText).toHaveBeenCalledTimes(3);
});

it('reads a selection from the Markdown root and leaves drag selection and native copy alone', async () => {
  await configure(true);
  const paragraph = markdown.querySelector('p')!;
  const range = document.createRange();
  range.setStartBefore(paragraph);
  range.setEndAfter(markdown.querySelector('p:last-child')!);
  // jsdom exposes no ShadowRoot.getSelection. The real range still lives in the renderer.
  Object.defineProperty(markdown, 'getSelection', {
    value: () => ({
      rangeCount: 1,
      isCollapsed: false,
      getRangeAt: () => range,
      containsNode: (node: Node) => range.intersectsNode(node),
    }),
  });
  markdown.querySelector<HTMLElement>('.katex')!.click();
  expect(writeText).not.toHaveBeenCalled();
  const copy = () => {
    const event = new Event('copy', { bubbles: true, composed: true, cancelable: true });
    const setData = vi.fn();
    Object.defineProperty(event, 'clipboardData', { value: { setData } });
    paragraph.dispatchEvent(event);
    return { event, setData };
  };
  const result = copy();
  expect(result.event.defaultPrevented).toBe(true);
  expect(result.setData).toHaveBeenCalledWith('text/plain', 'Take $x^2$ now.\n$$y^3$$');
  expect(result.setData).toHaveBeenCalledWith('text/html', paragraph.parentElement!.innerHTML);
  await configure(true, { selectionLatex: false });
  const nativeCopy = vi.fn();
  paragraph.addEventListener('copy', nativeCopy, { once: true });
  expect(copy().event.defaultPrevented).toBe(false);
  expect(nativeCopy).toHaveBeenCalledOnce();
});

it('recovers the composed selection when Ctrl+C targets the body, preserving the selected HTML', async () => {
  await configure(true);
  const glyph = markdown.querySelector<HTMLElement>('.katex-html')!;
  const chosen = document.createRange();
  chosen.selectNodeContents(glyph);
  const selection = document.getSelection()!;
  const prior = Object.getOwnPropertyDescriptor(selection, 'getComposedRanges');
  Object.defineProperty(selection, 'getComposedRanges', {
    configurable: true,
    value: ({ shadowRoots = [] }: GetComposedRangesOptions = {}) => {
      const span = chosen.cloneRange();
      let root = span.startContainer.getRootNode();
      while (root instanceof ShadowRoot && !shadowRoots.includes(root)) {
        span.selectNode(root.host);
        root = span.startContainer.getRootNode();
      }
      return [span];
    },
  });
  try {
    expect(selection.isCollapsed).toBe(true);
    const event = new Event('copy', { bubbles: true, composed: true, cancelable: true });
    const setData = vi.fn();
    Object.defineProperty(event, 'clipboardData', { value: { setData } });
    // The live app replaces both clipboard formats as the event bubbles back to the document.
    const hostCopy = () => setData('text/plain', 'x²');
    document.addEventListener('copy', hostCopy);
    try {
      document.body.dispatchEvent(event);
    } finally {
      document.removeEventListener('copy', hostCopy);
    }
    expect(event.defaultPrevented).toBe(true);
    expect(setData).not.toHaveBeenCalledWith('text/plain', 'x²');
    expect(setData).toHaveBeenCalledWith('text/plain', '$x^2$');
    expect(setData).toHaveBeenCalledWith('text/html', 'x²');
    glyph.click();
    expect(writeText).not.toHaveBeenCalled();
  } finally {
    if (prior) Object.defineProperty(selection, 'getComposedRanges', prior);
    else Reflect.deleteProperty(selection, 'getComposedRanges');
  }
});
