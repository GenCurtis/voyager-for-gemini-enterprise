// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/demo" }
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { readComposer } from '@/core/services/composer';
import { ENTERPRISE_SITE_ID } from '@/core/services/enterpriseChatRoute';
import { requireBundledSiteAdapter } from '@/features/plugins/catalog/sites';
import { PluginHost } from '@/features/plugins/runtime/PluginHost';
import { fireStateChange, flush } from '@/features/plugins/runtime/PluginHost.testHarness';
import { registerNativeHandler } from '@/features/plugins/runtime/nativeHandlers';
import { BuiltinPluginSource } from '@/features/plugins/sources/BuiltinPluginSource';
import { claimComposerEnter } from '@/features/plugins/verbs/composerEnterOwner';
import { installEnterpriseShadowDomSupport } from '@/pages/content/enterpriseShadowDom';
import { NATIVE_HANDLER_BINDINGS } from '@/pages/content/pluginNativeRegistration';

import {
  MAX_ITEMS,
  addPromptHistory,
  clearPromptHistory,
  enterpriseHistoryScope,
  getPromptHistory,
  getPromptHistoryStoragePrefix,
  type PromptHistoryItem,
} from '../storage';

const id = 'voyager.gemini-enterprise-prompt-history';
const home = '/u/1/us/home/cid/demo';
const trigger = () => document.querySelector<HTMLButtonElement>('.gv-ph-trigger');
const rows = () => document.querySelectorAll('.gv-ph-item');
let host: PluginHost;
let field: HTMLElement;
let button: HTMLElement;
let stored: Record<string, PromptHistoryItem>;
let caret: Range | null;

function navigate(path: string) {
  history.replaceState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

function enter(options: KeyboardEventInit = {}) {
  field.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', composed: true, bubbles: true, ...options }),
  );
}

async function enable(enabled = true) {
  fireStateChange({ [id]: { enabled, installedAt: 1 } });
  await host.whenSettled();
  expect(Boolean(trigger())).toBe(enabled);
}

beforeEach(async () => {
  installEnterpriseShadowDomSupport();
  navigate(home);
  const root = document.body.appendChild(document.createElement('ucs-search-bar')).attachShadow({
    mode: 'open',
  });
  root.innerHTML = `<form><ucs-prosemirror-editor></ucs-prosemirror-editor>
    <md-filled-tonal-icon-button class="send-button submit"></md-filled-tonal-icon-button></form>`;
  button = root.querySelector<HTMLElement>('.send-button')!;
  const editor = root.querySelector('ucs-prosemirror-editor')!.attachShadow({ mode: 'open' });
  editor.innerHTML =
    '<div contenteditable="true" class="ProseMirror"><p>first</p><p>line</p></div>';
  field = editor.firstElementChild as HTMLElement;
  vi.spyOn(field, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, 60));
  caret = null;
  Object.defineProperty(editor, 'getSelection', {
    value: () => ({
      get rangeCount() {
        return caret ? 1 : 0;
      },
      getRangeAt: () => caret,
      removeAllRanges() {
        caret = null;
      },
      addRange(range: Range) {
        caret = range;
      },
    }),
  });
  stored = {};
  vi.mocked(chrome.storage.local.get).mockImplementation(
    (_keys: unknown, callback?: (items: Record<string, unknown>) => void) => {
      const items = { ...stored, gvPluginsState: {} };
      callback?.(items);
      return Promise.resolve(items);
    },
  );
  vi.mocked(chrome.storage.local.set).mockImplementation((items, callback) => {
    Object.assign(stored, items);
    callback?.();
    return Promise.resolve();
  });
  vi.mocked(chrome.storage.local.remove).mockImplementation((keys, callback) => {
    for (const key of Array.isArray(keys) ? keys : [keys]) delete stored[key];
    callback?.();
    return Promise.resolve();
  });
  registerNativeHandler(id, NATIVE_HANDLER_BINDINGS[id]);
  host = new PluginHost({
    url: location.href,
    doc: document,
    sources: [new BuiltinPluginSource()],
    initialAdapter: Promise.resolve(requireBundledSiteAdapter(ENTERPRISE_SITE_ID)),
    requestCatalogRefresh: () => {},
  });
  await host.start();
});

afterEach(() => {
  host.stop();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

it('captures a first send once across home → session only during explicit activation', async () => {
  expect(trigger()).toBeNull();
  button.click();
  await flush();
  expect(Object.keys(stored)).toHaveLength(0);
  await enable();
  enter();
  button.click();
  navigate(`${home}/r/session/123`);
  await flush();
  expect(Object.values(stored)).toEqual([
    expect.objectContaining({ content: 'first\nline', path: home, type: 'sent' }),
  ]);
  await enable(false);
  field.textContent = 'off';
  button.click();
  await flush();
  expect(Object.keys(stored)).toHaveLength(1);
  await enable();
  trigger()!.click();
  await flush();
  expect(rows()[0]?.textContent).toContain('first\nline');
});

it('ignores drafts, disabled sends, IME, shortcut-owned Enter and unsupported routes', async () => {
  await enable();
  field.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  enter({ shiftKey: true });
  enter({ isComposing: true });
  const release = claimComposerEnter(document);
  try {
    enter();
  } finally {
    release();
  }
  button.setAttribute('disabled', '');
  button.click();
  button.removeAttribute('disabled');
  navigate('/u/1/us/home');
  expect(trigger()).toBeNull();
  button.click();
  await flush();
  expect(Object.keys(stored)).toHaveLength(0);
  navigate(home);
  expect(trigger()).not.toBeNull();
});

it('appends to the live draft without replacing text or triggering another send', async () => {
  await enable();
  button.click();
  await flush();
  field.innerHTML = '<p>draft</p>';
  const send = vi.fn();
  button.addEventListener('click', send);
  const exec = (command: string, _ui: boolean, text: string) => {
    if (!caret || command !== 'insertText' || !text) return false;
    caret.deleteContents();
    caret.insertNode(document.createTextNode(text));
    return true;
  };
  const original = Object.getOwnPropertyDescriptor(document, 'execCommand');
  Object.defineProperty(document, 'execCommand', { configurable: true, value: exec });
  trigger()!.click();
  await flush();
  try {
    document.querySelector<HTMLButtonElement>('.gv-ph-action-primary')!.click();
  } finally {
    if (original) Object.defineProperty(document, 'execCommand', original);
    else Reflect.deleteProperty(document, 'execCommand');
  }
  expect(readComposer(field)).toBe('draft\nfirst\nline');
  expect(send).not.toHaveBeenCalled();
  expect(trigger()!.getAttribute('aria-expanded')).toBe('false');
});

it('blocks stale actions and deletes only the active account path, region and organization', async () => {
  await enable();
  await addPromptHistory('standard', 'sent', '/u/1/app', 'u:1');
  enter();
  await flush();
  trigger()!.click();
  await flush();
  const staleDelete = document.querySelector<HTMLButtonElement>('.gv-ph-action-danger')!;
  for (const path of [
    '/u/2/us/home/cid/demo',
    '/u/1/eu/home/cid/demo',
    '/u/1/us/home/cid/demo:2',
  ]) {
    history.replaceState(null, '', path);
    staleDelete.click();
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(rows()).toHaveLength(0);
    trigger()!.click();
    await flush();
    expect(rows()).toHaveLength(0);
    field.textContent = path;
    button.click();
    await flush();
  }
  navigate(home);
  trigger()!.click();
  await flush();
  expect(rows()).toHaveLength(1);
  expect(rows()[0].textContent).toContain('first\nline');
  document.querySelector<HTMLButtonElement>('.gv-ph-action-danger')!.click();
  await flush();
  expect(rows()).toHaveLength(0);
  expect(Object.keys(stored)).toHaveLength(4);
  expect(await getPromptHistory('u:1')).toHaveLength(1);
});

it('pruning and clearing a full organization preserve standard and sibling history', async () => {
  const scope = enterpriseHistoryScope(home)!;
  const other = enterpriseHistoryScope(`${home}:second`)!;
  await addPromptHistory('ordinary', 'sent', '/app', 'u:1');
  await addPromptHistory('other', 'sent', `${home}:second`, other);
  for (let index = 0; index < MAX_ITEMS; index++) {
    const key = String(index);
    stored[getPromptHistoryStoragePrefix(scope) + key] = {
      id: key,
      accountScope: scope,
      path: home,
      timestamp: index,
      type: 'sent',
      content: key,
    };
  }
  await addPromptHistory('new', 'sent', home, scope);
  expect(await getPromptHistory(scope)).toHaveLength(MAX_ITEMS);
  await addPromptHistory('ordinary again', 'sent', '/app', 'u:1');
  expect(await getPromptHistory(scope)).toHaveLength(MAX_ITEMS);
  await clearPromptHistory(scope);
  expect(await getPromptHistory(scope)).toHaveLength(0);
  expect(await getPromptHistory(other)).toHaveLength(1);
  expect(await getPromptHistory('u:1')).toHaveLength(2);
});
