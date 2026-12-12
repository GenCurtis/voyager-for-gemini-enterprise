// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/0/us/home/cid/demo/r/session/s1" }
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { findEnterpriseComposer } from '@/core/services/composer/enterprise';
import { ENTERPRISE_SITE_ID } from '@/core/services/enterpriseChatRoute';
import { deepActiveElement } from '@/core/utils/composedTarget';
import { requireBundledSiteAdapter } from '@/features/plugins/catalog/sites';
import { PluginHost } from '@/features/plugins/runtime/PluginHost';
import { fireStateChange, mockState } from '@/features/plugins/runtime/PluginHost.testHarness';
import { registerNativeHandler } from '@/features/plugins/runtime/nativeHandlers';
import { PluginScope } from '@/features/plugins/runtime/pluginScope';
import { BuiltinPluginSource } from '@/features/plugins/sources/BuiltinPluginSource';
import { installEnterpriseShadowDomSupport } from '@/pages/content/enterpriseShadowDom';
import { NATIVE_HANDLER_BINDINGS } from '@/pages/content/pluginNativeRegistration';

import { COLLAPSED_CLASS, PLACEHOLDER_CLASS, STYLE_ID } from '../dom';
import { expandInputCollapseIfNeeded } from '../index';
import { activateGeminiInputCollapse, updateGeminiInputCollapseSettings } from '../pluginHandler';

const home = '/u/0/us/home/cid/demo';
const chat = `${home}/r/session/s1`;
const empty =
  '<p><span class="placeholder ProseMirror-widget" contenteditable="false" aria-hidden="true">Ask Gemini</span><img class="ProseMirror-separator" alt=""><br class="ProseMirror-trailingBreak"></p>';
let app: ShadowRoot;
let scope: PluginScope;

function route(path: string): void {
  history.replaceState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

function mount(content = empty) {
  const bar = app.appendChild(document.createElement('ucs-search-bar'));
  const root = bar.attachShadow({ mode: 'open' });
  root.innerHTML = `<div class="main chat-mode omnibar">
    <form class="omnibar"><div class="form-elements main-form-elements">
      <ucs-prosemirror-editor></ucs-prosemirror-editor>
      <md-filled-tonal-icon-button class="send-button submit"></md-filled-tonal-icon-button>
    </div></form>
    <div class="disclaimer">Check responses</div>
    </div><div class="sr-only upload-status"></div><mwc-snackbar></mwc-snackbar>`;
  const editor = root.querySelector('ucs-prosemirror-editor')!.attachShadow({ mode: 'open' });
  editor.innerHTML = '<div class="ProseMirror" contenteditable="true"></div>';
  const field = editor.firstElementChild as HTMLElement;
  field.innerHTML = content;
  vi.spyOn(field, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 600, 42));
  const form = root.querySelector('form')!;
  const send = root.querySelector<HTMLElement>('.send-button')!;
  const submitted = vi.fn((event: Event) => event.preventDefault());
  form.addEventListener('submit', submitted);
  return {
    root,
    bar,
    field,
    form,
    send,
    submitted,
    collapsed: () => form.classList.contains(COLLAPSED_CLASS),
    button: () => form.querySelector<HTMLButtonElement>(`button.${PLACEHOLDER_CLASS}`),
    style: () => root.querySelector(`#${STYLE_ID}`),
  };
}

function key(target: Element, key: string, options: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    composed: true,
    cancelable: true,
    ...options,
  });
  target.dispatchEvent(event);
  return event.defaultPrevented;
}

function start(collapseWhenNotEmpty = false) {
  activateGeminiInputCollapse(scope, { collapseWhenNotEmpty });
}

const settle = () => vi.advanceTimersByTimeAsync(350);

beforeEach(() => {
  vi.useFakeTimers();
  installEnterpriseShadowDomSupport();
  route(chat);
  app = document.body
    .appendChild(document.createElement('ucs-standalone-app'))
    .attachShadow({ mode: 'open' });
  scope = new PluginScope();
});

afterEach(async () => {
  await scope.dispose();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('mounts only through its own opt-in and follows live settings under PluginHost', async () => {
  const id = 'voyager.gemini-enterprise-input-collapse';
  const ui = mount();
  mockState({});
  registerNativeHandler(id, NATIVE_HANDLER_BINDINGS[id]);
  const host = new PluginHost({
    doc: document,
    url: location.href,
    sources: [new BuiltinPluginSource()],
    initialAdapter: Promise.resolve(requireBundledSiteAdapter(ENTERPRISE_SITE_ID)),
    requestCatalogRefresh: () => {},
  });
  const change = async (enabled: boolean, collapseWhenNotEmpty = false) => {
    fireStateChange({ [id]: { enabled, installedAt: 1, settings: { collapseWhenNotEmpty } } });
    await host.whenSettled();
    await settle();
  };
  try {
    await host.start();
    await settle();
    expect(ui.button()).toBeNull();
    await change(true);
    expect(ui.collapsed()).toBe(true);
    ui.field.focus();
    ui.field.innerHTML = '<p>draft</p>';
    await change(true, true);
    ui.field.blur();
    await settle();
    expect(ui.collapsed()).toBe(true);
    await change(true, false);
    expect(ui.collapsed()).toBe(false);
    await change(false);
    expect(ui.field.textContent).toBe('draft');
    expect(ui.style()).toBeNull();
    expect(ui.button()).toBeNull();
  } finally {
    host.stop();
  }
});

it('folds only the empty form in a session, preserving the native editor and disclaimer', async () => {
  const ui = mount();
  const before = ui.root.innerHTML;
  start();
  await settle();
  expect(ui.collapsed()).toBe(true);
  expect(ui.button()?.type).toBe('button');
  expect(ui.style()).not.toBeNull();
  expect(ui.root.querySelector('.disclaimer')!.closest(`.${COLLAPSED_CLASS}`)).toBeNull();
  expect(findEnterpriseComposer()).toBe(ui.field);
  ui.button()!.click();
  await settle();
  expect(ui.submitted).not.toHaveBeenCalled();
  expect(deepActiveElement()).toBe(ui.field);
  expect(ui.collapsed()).toBe(false);
  ui.field.blur();
  await settle();
  expect(ui.collapsed()).toBe(true);
  expect(key(document.body, 'i', { ctrlKey: true })).toBe(true);
  await settle();
  expect(deepActiveElement()).toBe(ui.field);
  expect(key(ui.field, 'Escape')).toBe(true);
  expect(ui.collapsed()).toBe(true);
  expandInputCollapseIfNeeded();
  expect(ui.collapsed()).toBe(false);
  await scope.dispose();
  await settle();
  expect(ui.root.innerHTML).toBe(before);
  expect(deepActiveElement()).not.toBe(ui.field);
});

it('leaves home and unrelated pages untouched through SPA navigation and pending focus', async () => {
  route(home);
  const ui = mount();
  const before = ui.root.innerHTML;
  start(true);
  await settle();
  expect(ui.root.innerHTML).toBe(before);
  ui.field.focus();
  expect(key(ui.field, 'Escape')).toBe(false);
  ui.field.blur();
  route(chat);
  await settle();
  expect(ui.collapsed()).toBe(true);
  ui.button()!.click();
  route('/u/0/us/home/cid/elsewhere');
  await settle();
  expect(ui.root.innerHTML).toBe(before);
  expect(deepActiveElement()).not.toBe(ui.field);
});

it('respects draft settings live and opens on a restored draft without moving focus', async () => {
  const ui = mount('<p>draft</p>');
  start();
  await settle();
  expect(ui.collapsed()).toBe(false);
  ui.field.focus();
  expect(key(ui.field, 'Escape')).toBe(false);
  updateGeminiInputCollapseSettings({ collapseWhenNotEmpty: true });
  ui.field.blur();
  await settle();
  expect(ui.collapsed()).toBe(true);
  updateGeminiInputCollapseSettings({ collapseWhenNotEmpty: false });
  expect(ui.collapsed()).toBe(false);
  expect(ui.field.textContent).toBe('draft');
  ui.field.innerHTML = empty;
  ui.field.focus();
  ui.field.blur();
  await settle();
  expect(ui.collapsed()).toBe(true);
  ui.field.firstChild!.textContent = 'restored';
  await settle();
  expect(ui.collapsed()).toBe(false);
  expect(ui.field.textContent).toBe('restored');
  expect(deepActiveElement()).not.toBe(ui.field);
});

it('reveals a native button immediately on Tab focus without redirecting focus to the editor', async () => {
  const ui = mount();
  const root = ui.send.attachShadow({ mode: 'open' });
  const button = root.appendChild(document.createElement('button'));
  button.addEventListener('focusin', (event) => event.stopPropagation());
  start();
  await settle();
  expect(ui.collapsed()).toBe(true);
  button.focus();
  expect(ui.collapsed()).toBe(false);
  await settle();
  expect(deepActiveElement()).toBe(button);
});

it('reveals an already mounted dialog when it opens without moving focus', async () => {
  const ui = mount();
  const dialog = ui.form.appendChild(document.createElement('dialog'));
  start();
  await settle();
  expect(ui.collapsed()).toBe(true);
  dialog.open = true;
  await settle();
  expect(ui.collapsed()).toBe(false);
  expect(dialog.open).toBe(true);
});

it.each(['attachment', 'upload', 'stop', 'parallel stop', 'mention', 'menu'])(
  'reveals the %s even when folding text drafts is enabled',
  async (state) => {
    const ui = mount();
    start(true);
    await settle();
    expect(ui.collapsed()).toBe(true);
    if (state === 'stop') ui.send.className = 'send-button stop';
    if (state === 'parallel stop') {
      ui.send.after(
        Object.assign(document.createElement('button'), { className: 'send-button stop' }),
      );
    }
    if (state === 'menu') ui.send.setAttribute('aria-expanded', 'true');
    if (state === 'attachment') {
      const files = ui.form
        .appendChild(document.createElement('file-preview'))
        .attachShadow({ mode: 'open' });
      files.innerHTML = '<div data-composer-attachments><span>file</span></div>';
    }
    if (state === 'upload') ui.form.appendChild(document.createElement('progress'));
    if (state === 'mention')
      ui.field.innerHTML = '<p><span contenteditable="false">@user</span></p>';
    await settle();
    expect(ui.collapsed()).toBe(false);
    ui.field.focus();
    expect(key(ui.field, 'Escape')).toBe(false);
    ui.field.blur();
    await settle();
    expect(ui.collapsed()).toBe(false);
  },
);

it('leaves IME Escape, file dragging and unrelated editors in control', async () => {
  const ui = mount();
  start(true);
  ui.field.focus();
  ui.field.dispatchEvent(
    new CompositionEvent('compositionstart', { bubbles: true, composed: true }),
  );
  expect(key(ui.field, 'Escape')).toBe(false);
  ui.field.blur();
  await settle();
  expect(ui.collapsed()).toBe(false);
  ui.field.focus();
  ui.field.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, composed: true }));
  expect(key(ui.field, 'Escape', { isComposing: true })).toBe(false);
  expect(key(ui.field, 'Escape', { keyCode: 229 })).toBe(false);
  ui.field.blur();
  await settle();
  expect(ui.collapsed()).toBe(true);
  const other = document.body.appendChild(document.createElement('textarea'));
  other.focus();
  expect(key(other, 'i', { metaKey: true })).toBe(false);
  expect(ui.collapsed()).toBe(true);
  const drag = new Event('dragenter', { bubbles: true });
  Object.defineProperty(drag, 'dataTransfer', { value: { types: ['Files'] } });
  document.dispatchEvent(drag);
  expect(ui.collapsed()).toBe(false);
});

it('releases the old owner on remount and refuses two competing main editors', async () => {
  start();
  const first = mount();
  await settle();
  expect(first.collapsed()).toBe(true);
  const second = mount();
  await settle();
  expect(first.collapsed()).toBe(false);
  expect(second.collapsed()).toBe(false);
  expect(first.style()).toBeNull();
  first.bar.remove();
  await settle();
  expect(second.collapsed()).toBe(true);
  second.bar.remove();
  const last = mount();
  await settle();
  expect(second.button()).toBeNull();
  expect(second.style()).toBeNull();
  expect(last.collapsed()).toBe(true);
  expect(last.form.querySelectorAll(`.${PLACEHOLDER_CLASS}`)).toHaveLength(1);
  await scope.dispose();
  expect(last.button()).toBeNull();
  expect(last.style()).toBeNull();
});
