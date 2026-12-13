// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/demo/r/session/123" }
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { insertIntoComposer, readComposer } from '@/core/services/composer';
import { deepActiveElement } from '@/core/utils/composedTarget';
import { installEnterpriseShadowDomSupport } from '@/pages/content/enterpriseShadowDom';

import { requireBundledSiteAdapter } from '../../catalog/sites';
import { PluginHost } from '../../runtime/PluginHost';
import { StaticSource, fireStateChange, mockState } from '../../runtime/PluginHost.testHarness';
import { BundledCatalogPluginSource } from '../../sources/BundledCatalogPluginSource';

const id = 'voyager.gemini-enterprise-quote-reply';
const formulaId = 'voyager.gemini-enterprise-formula-copy';
const site = requireBundledSiteAdapter('gemini-enterprise');
const rect = new DOMRect(20, 40, 100, 20);
const button = () => document.querySelector<HTMLButtonElement>('.gv-quote-reply-button');
let host: PluginHost;
let summary: ShadowRoot;
let answer: HTMLElement;
let chosen: Range | null;
let caret: Range | null;
let field: HTMLElement;
let restore: (() => void)[];

function stub(target: object, key: string, value: unknown) {
  const prior = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, { configurable: true, value });
  restore.push(() =>
    prior ? Object.defineProperty(target, key, prior) : Reflect.deleteProperty(target, key),
  );
}

function shadow(parent: ParentNode, tag: string) {
  const element = document.createElement(tag);
  parent.append(element);
  return element.attachShadow({ mode: 'open' });
}

// Chromium returns the outer host until the caller explicitly includes each shadow root.
function composedRanges({ shadowRoots = [] }: GetComposedRangesOptions = {}) {
  if (!chosen) return [];
  const range = chosen.cloneRange();
  let root = range.startContainer.getRootNode();
  while (root instanceof ShadowRoot && !shadowRoots.includes(root)) {
    range.selectNode(root.host);
    root = range.startContainer.getRootNode();
  }
  return [range];
}

function select(element: Element = answer) {
  chosen = document.createRange();
  chosen.selectNodeContents(element);
  document.dispatchEvent(new Event('selectionchange'));
}

function composer() {
  const search = shadow(document.body, 'ucs-search-bar');
  const form = search.appendChild(document.createElement('form'));
  const editor = shadow(form, 'ucs-prosemirror-editor');
  editor.innerHTML =
    '<div><div contenteditable="true" class="ProseMirror"><p>Draft</p></div></div>';
  const input = editor.querySelector<HTMLElement>('.ProseMirror')!;
  vi.spyOn(input, 'getBoundingClientRect').mockReturnValue(rect);
  stub(editor, 'getSelection', () => ({
    get rangeCount() {
      return caret ? 1 : 0;
    },
    getRangeAt: () => caret,
    removeAllRanges() {
      caret = null;
    },
    addRange(next: Range) {
      caret = next;
    },
  }));
  return input;
}

beforeEach(async () => {
  installEnterpriseShadowDomSupport();
  restore = [];
  chosen = caret = null;
  summary = shadow(document.body, 'ucs-summary');
  const stream = summary.appendChild(document.createElement('ucs-text-streamer'));
  const markdown = shadow(shadow(stream, 'ucs-response-markdown'), 'ucs-fast-markdown');
  markdown.innerHTML = '<div class="markdown-document"><p>First<br>Second</p></div>';
  answer = markdown.querySelector<HTMLElement>('.markdown-document')!;
  field = composer();
  stub(Range.prototype, 'getClientRects', () => [rect]);
  stub(document.getSelection()!, 'getComposedRanges', composedRanges);
  stub(
    document,
    'execCommand',
    vi.fn((command: string, _ui: boolean, text: string) => {
      if (!caret || !field.contains(caret.commonAncestorContainer) || deepActiveElement() !== field)
        return false;
      caret.deleteContents();
      if (command === 'insertText') caret.insertNode(document.createTextNode(text));
      return true;
    }),
  );
  const plugins = (await new BundledCatalogPluginSource().list()).filter(
    (plugin) => plugin.id === id || plugin.id === formulaId,
  );
  mockState({});
  host = new PluginHost({
    url: location.href,
    initialAdapter: Promise.resolve(site),
    sources: [new StaticSource(plugins)],
    doc: document,
    requestCatalogRefresh: () => {},
  });
  await host.start();
  select();
  expect(button()).toBeNull();
  fireStateChange({ [id]: { enabled: true, installedAt: 1 } });
  await host.whenSettled();
});

afterEach(() => {
  host.stop();
  for (const revert of restore.reverse()) revert();
  vi.restoreAllMocks();
  document.body.replaceChildren();
  history.replaceState(null, '', '/u/1/us/home/cid/demo/r/session/123');
});

it('quotes a composed selection into the end of a shadow draft without submitting', () => {
  const send = vi.fn();
  field.closest('form')!.addEventListener('submit', send);
  expect(button()).not.toBeNull();
  button()!.click();
  expect(readComposer(field)).toBe('Draft\n\n> First\n> Second\n');
  expect(document.execCommand).toHaveBeenCalledTimes(1);
  expect(send).not.toHaveBeenCalled();
  expect(button()).toBeNull();
});

it('quotes an existing Voyager highlight without making native controls quotable', () => {
  answer.innerHTML =
    '<mark class="gv-highlight-mark" role="button">A passage</mark><span role="button">More</span>';
  select(answer.querySelector('span')!);
  expect(button()).toBeNull();
  select(answer.querySelector('mark')!);
  expect(button()).not.toBeNull();
  button()!.click();
  expect(readComposer(field)).toBe('Draft\n\n> A passage\n');
});

it('preserves the Enterprise TeX source in an initially empty ProseMirror paragraph', () => {
  field.innerHTML = '<p><br class="ProseMirror-trailingBreak"></p>';
  answer.innerHTML =
    '<div class="math-inline" data-latex="x^2"><span class="katex"><span class="katex-html">x2</span></span></div>';
  select();
  button()!.click();
  expect(readComposer(field)).toBe('> $x^2$\n');
});

it('quotes a selected visual glyph using its enclosing formula source', () => {
  answer.innerHTML =
    '<div class="math-block" data-latex="y^3"><span class="katex-display"><span class="katex"><span class="katex-html">y³</span></span></span></div>';
  select(answer.querySelector('.katex-html')!);
  button()!.click();
  expect(readComposer(field)).toBe('Draft\n\n> $$y^3$$\n');
});

it('keeps Quote available as the pointer leaves the formula for the action', async () => {
  answer.innerHTML =
    '<div class="math-inline" data-latex="x^2"><span class="katex"><span class="katex-html">x²</span></span></div>';
  fireStateChange({
    [id]: { enabled: true, installedAt: 1 },
    [formulaId]: { enabled: true, installedAt: 1 },
  });
  await host.whenSettled();
  const root = answer.getRootNode() as ShadowRoot;
  const moveTo = (target: Element) =>
    target.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, composed: true }));
  moveTo(answer.querySelector('.katex-html')!);
  await Promise.resolve();
  expect(root.querySelector('style')).not.toBeNull();
  select();
  moveTo(button()!);
  await Promise.resolve();
  expect(root.querySelector('style')).toBeNull();
  expect(button()).not.toBeNull();
  button()!.click();
  expect(readComposer(field)).toBe('Draft\n\n> $x^2$\n');
});

it('skips a selection that spans both a paragraph and excluded text in the same renderer', () => {
  answer.innerHTML = '<p>Answer</p><span class="thinking-group">Private</span>';
  select();
  expect(button()).toBeNull();
});

it('rejects excluded ancestors across roots, simultaneous editors and stale session actions', () => {
  summary.host.classList.add('thinking-group');
  select();
  expect(button()).toBeNull();
  summary.host.classList.remove('thinking-group');
  const other = composer();
  select();
  button()!.click();
  expect(document.execCommand).not.toHaveBeenCalled();
  other.remove();
  select();
  history.replaceState(null, '', '/u/2/us/home/cid/demo/r/session/123');
  button()!.click();
  expect(document.execCommand).not.toHaveBeenCalled();
});

it('dismisses the action on a non-composed scroll, changes to the reply, and disable', async () => {
  expect(button()).not.toBeNull();
  summary.querySelector('ucs-text-streamer')!.dispatchEvent(new Event('scroll'));
  expect(button()).toBeNull();
  select();
  answer.firstChild!.appendChild(document.createTextNode(' continued'));
  await Promise.resolve();
  expect(button()).toBeNull();
  select();
  expect(button()).not.toBeNull();
  fireStateChange({ [id]: { enabled: false, installedAt: 1 } });
  await host.whenSettled();
  select();
  expect(button()).toBeNull();
  expect(document.querySelector('style[data-gv-plugin-scope="quoteReply"]')).toBeNull();
});

it('uses the live shadow editor selection for replacement and deletes only a selected span', () => {
  field.focus();
  caret = document.createRange();
  caret.setStart(field.querySelector('p')!.firstChild!, 1);
  caret.setEnd(field.querySelector('p')!.firstChild!, 3);
  expect(insertIntoComposer(field, 'xx', 'insertAtCursor')).toBe(true);
  expect(readComposer(field)).toBe('Dxxft');
  caret.selectNodeContents(field.querySelector('p')!.childNodes[1]!);
  expect(insertIntoComposer(field, '', 'insertAtCursor')).toBe(true);
  expect(readComposer(field)).toBe('Dft');
  caret.collapse(true);
  expect(insertIntoComposer(field, '', 'insertAtCursor')).toBe(false);
  expect(document.execCommand).toHaveBeenCalledTimes(2);
});

it('does not issue an editing command when the shadow editor refuses the caret', () => {
  stub(field.getRootNode(), 'getSelection', () => ({
    rangeCount: 0,
    removeAllRanges: () => {},
    addRange: () => {},
  }));
  expect(insertIntoComposer(field, 'x', 'append')).toBe(false);
  expect(insertIntoComposer(field, '', 'insertAtCursor')).toBe(false);
  const stale = document.createRange();
  stale.selectNodeContents(field);
  stub(field.getRootNode(), 'getSelection', () => ({
    rangeCount: 1,
    removeAllRanges: () => {},
    addRange: () => {},
    getRangeAt: () => stale,
  }));
  expect(insertIntoComposer(field, 'x', 'append')).toBe(false);
  expect(document.execCommand).not.toHaveBeenCalled();
  expect(readComposer(field)).toBe('Draft');
});

it('paints only complete plain quote paragraphs without changing the shadow draft', async () => {
  const root = field.getRootNode() as ShadowRoot;
  const sheet = () => root.querySelector('style[data-gv-plugin-scope="quoteReply"]');
  const painted = (p: number) => sheet()?.textContent?.includes(`p:nth-child(${p})`) ?? false;
  field.innerHTML =
    '<p>Draft</p><p>&gt; First</p><p>&gt; Second</p><p>&gt;= 2</p>' +
    '<p>&gt; <b>Widget</b></p><p>&gt; Line<br>Mixed</p>';
  const draft = field.innerHTML;
  const mutated = vi.fn();
  const observer = new MutationObserver(mutated);
  observer.observe(field, {
    childList: true,
    characterData: true,
    attributes: true,
    subtree: true,
  });
  await vi.waitFor(() => expect(painted(2)).toBe(true));
  expect([1, 2, 3, 4, 5, 6].filter(painted)).toEqual([2, 3]);
  expect(sheet()?.textContent).not.toContain('Second');
  expect(field.innerHTML).toBe(draft);
  expect(mutated).not.toHaveBeenCalled();
  observer.disconnect();
  field.children[1].firstChild!.nodeValue = 'Now plain';
  await vi.waitFor(() => expect(painted(2)).toBe(false));
  expect(painted(3)).toBe(true);
  fireStateChange({ [id]: { enabled: false, installedAt: 1 } });
  await host.whenSettled();
  expect(sheet()).toBeNull();
});

it('recovers a late editor and leaves competing drafts unstyled', async () => {
  const root = field.getRootNode() as ShadowRoot;
  const sheet = () => root.querySelector('style[data-gv-plugin-scope="quoteReply"]');
  field.innerHTML = '<p>&gt; First<br class="ProseMirror-trailingBreak"></p>';
  await vi.waitFor(() => expect(sheet()).not.toBeNull());
  const other = composer();
  await vi.waitFor(() => expect(sheet()).toBeNull());
  expect(
    (other.getRootNode() as ShadowRoot).querySelector('style[data-gv-plugin-scope]'),
  ).toBeNull();
  // The original editor can be hidden while the second one disappears.
  field.hidden = true;
  other.remove();
  await Promise.resolve();
  field.hidden = false;
  field.querySelector('p')!.firstChild!.nodeValue = '> New draft';
  await vi.waitFor(() => expect(sheet()).not.toBeNull());
  const extra = field.cloneNode(true) as HTMLElement;
  extra.hidden = true;
  root.append(extra);
  await vi.waitFor(() => expect(sheet()).toBeNull());
});
