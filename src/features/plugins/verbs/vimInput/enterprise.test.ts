// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/demo" }
import { afterEach, expect, it, vi } from 'vitest';

import { installEnterpriseShadowDomSupport } from '@/pages/content/enterpriseShadowDom';

import { PluginHost } from '../../runtime/PluginHost';
import { StaticSource, fireStateChange, mockState } from '../../runtime/PluginHost.testHarness';
import { BundledCatalogPluginSource } from '../../sources/BundledCatalogPluginSource';

const id = 'voyager.gemini-enterprise-vim-input';
const home = location.pathname;
let host: PluginHost | undefined;

afterEach(() => {
  host?.stop();
  history.replaceState(null, '', home);
  document.body.replaceChildren();
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, 'execCommand');
});

function key(element: Element, value: string, isComposing = false) {
  const event = new KeyboardEvent('keydown', {
    key: value,
    isComposing,
    bubbles: true,
    composed: true,
    cancelable: true,
  });
  element.dispatchEvent(event);
  return event.defaultPrevented;
}

function composer() {
  const bar = document.body.appendChild(document.createElement('ucs-search-bar'));
  const form = bar.attachShadow({ mode: 'open' }).appendChild(document.createElement('form'));
  const root = form
    .appendChild(document.createElement('ucs-prosemirror-editor'))
    .attachShadow({ mode: 'open' });
  root.innerHTML =
    '<div style="overflow:hidden"><div><div class="ProseMirror" contenteditable="true"><p>abcd</p></div></div></div>';
  const field = root.querySelector<HTMLElement>('.ProseMirror')!;
  field.getBoundingClientRect = () => new DOMRect(10, 200, 480, 38);
  // jsdom has no Selection for an open shadow root. Keep a real DOM range in that root.
  let range = document.createRange();
  range.setStart(field.querySelector('p')!.firstChild!, 1);
  range.collapse(true);
  let backward = false;
  const selection = {
    rangeCount: 1,
    get focusNode() {
      return backward ? range.startContainer : range.endContainer;
    },
    get focusOffset() {
      return backward ? range.startOffset : range.endOffset;
    },
    getRangeAt: () => range,
    removeAllRanges: () => {},
    addRange: (next: Range) => {
      range = next;
      backward = false;
    },
    setBaseAndExtent(anchor: Node, start: number, focus: Node, end: number) {
      range = document.createRange();
      range.setStart(anchor, start);
      backward = range.comparePoint(focus, end) < 0;
      if (backward) range.setStart(focus, end);
      else range.setEnd(focus, end);
    },
  };
  Object.defineProperty(root, 'getSelection', { value: () => selection });
  Object.defineProperty(document, 'execCommand', {
    configurable: true,
    value: vi.fn((command, _ui, text) => {
      if (command === 'insertText') {
        range.deleteContents();
        if (range.startContainer === field) {
          field.appendChild(document.createElement('p')).textContent = text;
        } else range.insertNode(document.createTextNode(text));
        return true;
      }
      if (command !== 'delete' || range.collapsed) return false;
      range.deleteContents();
      return true;
    }),
  });
  return { bar, field, root, caret: () => range.startOffset, selected: () => range.toString() };
}

async function enableComposer() {
  installEnterpriseShadowDomSupport();
  const plugins = (await new BundledCatalogPluginSource().list()).filter(
    (plugin) => plugin.id === id,
  );
  expect(plugins).toHaveLength(1);
  const fixture = composer();
  const { field } = fixture;
  mockState({});
  host = new PluginHost({
    url: location.href,
    doc: document,
    sources: [new StaticSource(plugins)],
    requestCatalogRefresh: () => {},
  });
  await host.start();
  field.focus();
  expect(key(field, 'Escape')).toBe(false);
  fireStateChange({ [id]: { enabled: true, installedAt: 1 } });
  await host.whenSettled();
  expect(field.dataset.gvVimMode).toBe('insert');
  return { ...fixture, host };
}

it('edits only the Enterprise composer through nested roots and releases its mode on disable', async () => {
  const other = document.body.appendChild(document.createElement('textarea'));
  other.value = 'not a prompt';
  const { bar, field, root, caret, host } = await enableComposer();
  expect(key(field, 'Escape', true)).toBe(false);
  expect(key(field, 'Escape')).toBe(true);
  expect(field.dataset.gvVimMode).toBe('normal');
  expect(key(field, 'l')).toBe(true);
  expect(caret()).toBe(2);
  expect(key(field, 'x')).toBe(true);
  expect(document.execCommand).toHaveBeenCalledWith('delete', false);
  expect(field.textContent).toBe('abd');
  expect(key(other, 'x')).toBe(false);
  expect(other.value).toBe('not a prompt');
  expect(root.querySelector('.gv-input-vim-hud')).toBeNull();
  expect(document.querySelector('.gv-input-vim-hud')?.textContent).toContain('NORMAL');
  bar.remove();
  const next = composer();
  next.field.focus();
  expect(next.field.dataset.gvVimMode).toBe('insert');
  expect(field.dataset.gvVimMode).toBeUndefined();
  expect(root.querySelector('#gv-vim-mode-style')).toBeNull();
  next.bar.remove();
  const aside = document.body.appendChild(document.createElement('aside'));
  aside.className = 'edit-container';
  aside.append(other);
  other.focus();
  expect(key(other, 'Escape')).toBe(false);
  expect(other.dataset.gvVimMode).toBeUndefined();
  fireStateChange({ [id]: { enabled: false, installedAt: 2 } });
  await host.whenSettled();
  expect(document.querySelector('.gv-input-vim-hud')).toBeNull();
  expect(next.field.dataset.gvVimMode).toBeUndefined();
  expect(next.root.querySelector('#gv-vim-mode-style')).toBeNull();
  expect(key(next.field, 'Escape')).toBe(false);
});

it('keeps the empty Enterprise placeholder out of Vim motions and deletion', async () => {
  const { field } = await enableComposer();
  field.innerHTML =
    '<p><span class="placeholder ProseMirror-widget" data-placeholder="true" contenteditable="false" aria-hidden="true"><span>Ask</span></span><img alt="" class="ProseMirror-separator"><br class="ProseMirror-trailingBreak"></p>';
  expect(key(field, 'Escape')).toBe(true);
  key(field, 'x');
  expect(document.execCommand).not.toHaveBeenCalled();
  expect(field.textContent).toBe('Ask');
});

it('undo only restores a draft that still matches the last Vim edit', async () => {
  const { field } = await enableComposer();
  key(field, 'Escape');
  key(field, 'x');
  expect(field.textContent).toBe('acd');
  key(field, 'u');
  expect(field.textContent).toBe('abcd');
  key(field, 'X');
  expect(field.textContent).toBe('abc');
  field.innerHTML = '<p>New draft</p>';
  key(field, 'u');
  expect(field.textContent).toBe('New draft');
});

it('drops both undo and the paste register when the same editor moves to another session', async () => {
  const { field } = await enableComposer();
  key(field, 'Escape');
  key(field, 'x');
  expect(field.textContent).toBe('acd');
  history.replaceState(null, '', home + '/r/session/22');
  key(field, 'Escape');
  key(field, 'u');
  key(field, 'p');
  expect(document.execCommand).toHaveBeenCalledTimes(1);
  expect(field.textContent).toBe('acd');
});

it.each(['<p>ab<br>cd</p>', '<p>ab<span contenteditable="false">@team</span>cd</p>'])(
  'leaves native editing in control when the draft gains unsupported markup %s',
  async (markup) => {
    const { field } = await enableComposer();
    key(field, 'Escape');
    key(field, 'x');
    field.innerHTML = markup;
    expect(key(field, 'u')).toBe(false);
    expect(key(field, 'Escape')).toBe(false);
    expect(key(field, 'x')).toBe(false);
    expect(field.innerHTML).toBe(markup);
    expect(document.execCommand).toHaveBeenCalledTimes(1);
  },
);

it('keeps the selection focus moving backwards across successive visual motions', async () => {
  const { field, selected } = await enableComposer();
  for (const motion of ['Escape', 'l', 'l', 'v', 'h', 'h']) key(field, motion);
  expect(selected()).toBe('bc');
  key(field, 'd');
  expect(field.textContent).toBe('ad');
});
