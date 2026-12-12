// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/demo/r/session/123" }
import { readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';

import { StorageKeys } from '@/core/types/common';
import { PluginHost } from '@/features/plugins/runtime/PluginHost';
import { PluginScope } from '@/features/plugins/runtime/pluginScope';
import { BuiltinPluginSource } from '@/features/plugins/sources/BuiltinPluginSource';

import { type LifecycleHarness, installLifecycleHarness } from '../../__tests__/lifecycleHarness';
import { installEnterpriseShadowDomSupport } from '../../enterpriseShadowDom';
import { registerBuiltinNativeHandlers } from '../../pluginNativeRegistration';
import { activateEnterprisePreventAutoScroll } from '../pluginHandler';
import { treatClicksAsUserEvents } from './userClicks';

const id = 'voyager.gemini-enterprise-prevent-auto-scroll';
const chat = location.pathname;
const prototype = Element.prototype;
const methods = ['scroll', 'scrollTo', 'scrollBy', 'scrollIntoView'] as const;
const originals = Object.getOwnPropertyDescriptors(prototype);
const nativeTop = originals.scrollTop.set!;
const jump = vi.fn();
let viewport: HTMLElement;
let root: ShadowRoot;
let host: PluginHost;
let harness: LifecycleHarness;
let nativeApis: ReturnType<typeof scrollApis>;

function scrollApis() {
  return [
    history.pushState,
    history.replaceState,
    window.scrollTo,
    window.scrollBy,
    ...[...methods, 'scrollTop'].map((name) => Object.getOwnPropertyDescriptor(prototype, name)),
  ];
}

function shadow(parent: ParentNode, tag: string) {
  return parent.appendChild(document.createElement(tag)).attachShadow({ mode: 'open' });
}

function scroller(parent: ParentNode) {
  const node = parent.appendChild(document.createElement('div'));
  node.className = 'chat-mode-scroller tile-content';
  Object.defineProperties(node, {
    clientHeight: { value: 600 },
    scrollHeight: { value: 2000 },
  });
  return node;
}

async function flip(enabled: boolean) {
  const state = { [id]: { enabled, installedAt: 1 } };
  harness.storage.local.set(StorageKeys.PLUGINS_STATE, state);
  harness.emitStorageChange({ [StorageKeys.PLUGINS_STATE]: { newValue: state } }, 'local');
  await host.whenSettled();
}

function navigate(path: string) {
  history.replaceState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

beforeAll(() => {
  installEnterpriseShadowDomSupport();
  // Emulate the browser's native scroll APIs, which bypass page-world JS setters.
  for (const name of methods) {
    Object.defineProperty(prototype, name, {
      configurable: true,
      writable: true,
      value:
        name === 'scrollIntoView'
          ? jump
          : function (this: Element, x: number | ScrollToOptions, y = 0) {
              const top = typeof x === 'number' ? y : x.top;
              if (top !== undefined)
                nativeTop.call(this, name === 'scrollBy' ? this.scrollTop + top : top);
            },
    });
  }
  nativeApis = scrollApis();
  new Function(readFileSync('public/prevent-auto-scroll.js', 'utf8'))();
  return registerBuiltinNativeHandlers();
});

afterAll(() => {
  for (const name of [...methods, 'scrollTop'] as const) {
    const descriptor = originals[name];
    if (descriptor) Object.defineProperty(prototype, name, descriptor);
    else Reflect.deleteProperty(prototype, name);
  }
});

beforeEach(async () => {
  vi.useFakeTimers();
  history.replaceState({}, '', chat);
  jump.mockClear();
  root = shadow(document.body, 'ucs-standalone-app');
  viewport = scroller(shadow(root, 'ucs-results'));
  harness = installLifecycleHarness();
  harness.storage.sync.set(StorageKeys.PREVENT_AUTO_SCROLL_ENABLED, true);
  host = new PluginHost({
    url: location.href,
    sources: [new BuiltinPluginSource()],
    doc: document,
    isTopFrame: true,
    requestCatalogRefresh: () => {},
  });
  await host.start();
});

afterEach(async () => {
  host.stop();
  await host.whenSettled();
  harness.restore();
  vi.restoreAllMocks();
  vi.useRealTimers();
  document.body.replaceChildren();
});

it('opts in separately, blocks only a pull to the bottom and releases the hooks immediately', async () => {
  expect(scrollApis()).toEqual(nativeApis);
  viewport.scrollTop = 1400;
  expect(viewport.scrollTop).toBe(1400);
  viewport.scrollTop = 100;
  await flip(true);
  viewport.scrollTo({ top: 1400 });
  expect(viewport.scrollTop).toBe(1400);
  viewport.scrollTop = 100;
  await vi.advanceTimersByTimeAsync(8500);
  viewport.scrollTop = 1400;
  viewport.scrollTo(0, 2000);
  viewport.scroll({ top: 1400 });
  viewport.scrollBy({ top: 1300 });
  expect(viewport.scrollTop).toBe(100);
  viewport.scrollBy(0, 50);
  expect(viewport.scrollTop).toBe(150);
  viewport.scrollTo({ top: 50 });
  expect(viewport.scrollTop).toBe(50);
  nativeTop.call(viewport, 1300);
  viewport.scrollTop = 1400;
  expect(viewport.scrollTop).toBe(1400);
  await flip(false);
  expect(scrollApis()).toEqual(nativeApis);
  viewport.scrollTop = 100;
  viewport.scrollTop = 1400;
  expect(viewport.scrollTop).toBe(1400);
});

it('protects only the app viewport through nested roots and preserves explicit destinations', async () => {
  await flip(true);
  const message = shadow(viewport, 'ucs-conversation');
  const body = shadow(message, 'ucs-fast-markdown');
  const text = body.appendChild(document.createElement('p'));
  text.dispatchEvent(new WheelEvent('wheel', { bubbles: true, composed: true, deltaY: -40 }));
  viewport.scrollTop = 1400;
  expect(viewport.scrollTop).toBe(0);
  const anchor = message.appendChild(document.createElement('div'));
  anchor.className = 'bottom anchor';
  anchor.scrollIntoView({ block: 'end' });
  expect(jump).not.toHaveBeenCalled();
  text.scrollIntoView({ block: 'center' });
  expect(jump).toHaveBeenCalledOnce();
  const sidebar = scroller(shadow(root, 'ucs-nav-panel'));
  const nested = scroller(body);
  for (const other of [sidebar, nested, scroller(document.body)]) {
    other.scrollTop = 1400;
    expect(other.scrollTop).toBe(1400);
  }
});

it('lets a new session restore even before the route watcher fires and stops on unsupported routes', async () => {
  await flip(true);
  await vi.advanceTimersByTimeAsync(8500);
  viewport.scrollTop = 1400;
  expect(viewport.scrollTop).toBe(0);
  history.replaceState({}, '', chat.replace('/demo/', '/other/'));
  viewport.scrollTop = 1400;
  expect(viewport.scrollTop).toBe(1400);
  await vi.advanceTimersByTimeAsync(5500);
  viewport.scrollTop = 0;
  viewport.scrollTop = 1400;
  expect(viewport.scrollTop).toBe(0);
  navigate('/u/1/us/home/cid/demo');
  expect(scrollApis()).toEqual(nativeApis);
  await vi.advanceTimersByTimeAsync(8500);
  viewport.scrollTop = 1400;
  expect(viewport.scrollTop).toBe(1400);
});

it('leaves the homepage unpatched on activation and resumes on a new session', async () => {
  navigate('/u/1/us/home/cid/demo');
  await flip(true);
  expect(scrollApis()).toEqual(nativeApis);
  navigate(chat);
  await vi.advanceTimersByTimeAsync(8500);
  viewport.scrollTop = 1400;
  expect(viewport.scrollTop).toBe(0);
  host.stop();
  expect(scrollApis()).toEqual(nativeApis);
});

it('allows a user jump through a shadow button but stops following on a real send', async ({
  onTestFinished,
}) => {
  treatClicksAsUserEvents(window);
  const scope = new PluginScope();
  onTestFinished(() => scope.dispose());
  activateEnterprisePreventAutoScroll(scope);
  await vi.advanceTimersByTimeAsync(8500);
  const button = shadow(root, 'jump-control').appendChild(document.createElement('button'));
  button.appendChild(document.createElement('span')).click();
  viewport.scrollTop = 1400;
  expect(viewport.scrollTop).toBe(1400);
  viewport.scrollTop = 100;

  const search = shadow(root, 'ucs-search-bar');
  shadow(search, 'ucs-prosemirror-editor').innerHTML =
    '<div class="ProseMirror" contenteditable="true">draft</div>';
  const send = shadow(search, 'md-filled-tonal-icon-button');
  send.host.className = 'send-button submit';
  send.appendChild(document.createElement('button')).click();
  viewport.scrollTop = 1400;
  expect(viewport.scrollTop).toBe(100);
  await scope.dispose();
  viewport.scrollTop = 1400;
  expect(viewport.scrollTop).toBe(1400);
});
