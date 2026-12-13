// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/demo/r/agents" }
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { isUserEvent } from '@/core/utils/userEvent';
import { PluginScope } from '@/features/plugins/runtime/pluginScope';

import { installEnterpriseShadowDomSupport } from '../../enterpriseShadowDom';
import { createEnterpriseAgents } from '../enterprise';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn() }));
const base = '/u/1/us/home/cid/demo';
const gallery = base + '/r/agents';
const target = base + '/r/agent/1234567890123456789/session/-';
const key = 'gvGemsMru:gemini-enterprise:' + encodeURIComponent(base);
const entry = {
  id: 'agent/1234567890123456789/session/-',
  href: target,
  name: 'Planner',
  lastUsedAt: 1,
};
let store: Record<string, unknown>;
type Listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => void;
const listeners = new Set<Listener>();
function write(changes: Record<string, unknown>) {
  Object.assign(store, changes);
  for (const listener of listeners)
    listener(
      Object.fromEntries(Object.entries(changes).map(([k, newValue]) => [k, { newValue }])),
      'local',
    );
}
const get = vi.fn(async (k: string) => ({ [k]: store[k] }));
const set = vi.fn(async (v: Record<string, unknown>) => write(v));
function shadow(parent: ParentNode, tag: string, html = '') {
  const root = parent.appendChild(document.createElement(tag)).attachShadow({ mode: 'open' });
  root.innerHTML = html;
  return root;
}
let scope: PluginScope;
let plugin: ReturnType<typeof createEnterpriseAgents>;
let card: HTMLElement;
let title: HTMLElement;
let pins: HTMLElement;
const open = () => document.querySelector<HTMLButtonElement>('.gv-agent-open');
function go(path: string) {
  history.replaceState({}, '', path);
  dispatchEvent(new PopStateEvent('popstate'));
}
const flush = () => vi.advanceTimersByTimeAsync(1);
beforeEach(async () => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.mocked(isUserEvent).mockReturnValue(true);
  store = { gvGemsMru: { entries: [{ name: 'Consumer' }] } };
  vi.stubGlobal('chrome', {
    storage: {
      local: { get, set, remove: async (k: string) => write({ [k]: undefined }) },
      onChanged: {
        addListener: (cb: Listener) => listeners.add(cb),
        removeListener: (cb: Listener) => listeners.delete(cb),
      },
    },
  });
  installEnterpriseShadowDomSupport();
  go(gallery);
  scope = new PluginScope();
  const nav = shadow(
    document.body,
    'ucs-nav-panel',
    '<div class="nav-panel"><div class="pinned-agents-container"></div></div>',
  );
  pins = shadow(
    nav.querySelector('.pinned-agents-container')!,
    'ucs-agents-nav-panel-section',
    '<ul class="pinned-agents-list"></ul>',
  ).querySelector('ul')!;
  const root = shadow(document.body, 'ucs-agent-gallery');
  card = shadow(
    root,
    'ucs-agent-card',
    '<md-text-button class="agent-card"><h3 class="title">Planner</h3><ucs-agent-action-menu-button></ucs-agent-action-menu-button></md-text-button>',
  ).querySelector('md-text-button')!;
  card.setAttribute('href', location.origin + target + '?hl=en&other=ignored');
  title = shadow(
    document.body,
    'ucs-agent-landing',
    '<h1 class="header-title"></h1>',
  ).querySelector('h1')!;
  plugin = createEnterpriseAgents();
  await plugin.activate!(scope, {}, null);
  await flush();
});

afterEach(async () => {
  await scope.dispose();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  expect(listeners.size).toBe(0);
});

it('prefers the matching live gallery card inside its shadow root', async () => {
  write({ [key]: [entry] });
  const native = vi.fn(() => {
    title.textContent = 'Planner';
    go(target);
  });
  card.addEventListener('click', native);
  open()!.click();
  await flush();
  expect(native).toHaveBeenCalledOnce();
  expect(set).toHaveBeenCalledOnce();
});

it('never sends a shortcut click to a recycled or cross-workspace inner link', async () => {
  write({ [key]: [entry] });
  const inner = card.attachShadow({ mode: 'open' });
  inner.innerHTML = '<a class="button" href="' + target.replace('demo', 'other') + '">Recycled</a>';
  const activate = vi.fn();
  inner.querySelector('a')!.addEventListener('click', activate);
  open()!.click();
  expect(activate).not.toHaveBeenCalled();
  expect(location.pathname).toBe(target);
});

it('falls back to local navigation preserving only the locale and waits for the host', async () => {
  document.querySelector('ucs-agent-gallery')!.remove();
  go(base + '?hl=ja&discard=extra');
  write({ [key]: [entry] });
  open()!.click();
  await flush();
  expect(location.pathname + location.search).toBe(target + '?hl=ja');
  expect(set).not.toHaveBeenCalled();
  title.textContent = 'Planner';
  await flush();
  expect(set).toHaveBeenCalledOnce();
});

it('waits for both the exact destination and its matching heading, dropping query data', async () => {
  card.click();
  title.textContent = 'Previous agent';
  go(target);
  await flush();
  expect(set).not.toHaveBeenCalled();
  title.textContent = 'Planner';
  await flush();
  expect(set).toHaveBeenCalledTimes(1);
  expect(store[key]).toEqual([{ ...entry, lastUsedAt: expect.any(Number) }]);
  expect(open()?.textContent).toBe('Planner');
  expect(store.gvGemsMru).toEqual({ entries: [{ name: 'Consumer' }] });
  pins.innerHTML = '<li><a class="list-item" href="' + target + '?hl=ja">Pinned</a></li>';
  await flush();
  expect(open()).toBeNull();
  pins.replaceChildren();
  await flush();
  expect(open()?.textContent).toBe('Planner');
  plugin.updateSettings!({ count: 0 });
  expect(open()).toBeNull();
  card.click();
  await flush();
  expect(set).toHaveBeenCalledTimes(1);
  plugin.updateSettings!({ count: 1 });
  await flush();
  expect(open()?.textContent).toBe('Planner');
});

it.each([
  'untrusted',
  'menu',
  'modified',
  'expired',
  'left',
  'off',
  'foreign',
  'normalized',
  'other route',
])('ignores %s agent opens', async (kind) => {
  if (kind === 'untrusted') vi.mocked(isUserEvent).mockReturnValue(false);
  if (kind === 'foreign') card.setAttribute('href', target.replace('demo', 'other'));
  if (kind === 'normalized') card.setAttribute('href', target.replace('demo', 'other/../demo'));
  if (kind === 'menu') card.querySelector<HTMLElement>('ucs-agent-action-menu-button')!.click();
  else
    card.dispatchEvent(
      new MouseEvent('click', { composed: true, bubbles: true, ctrlKey: kind === 'modified' }),
    );
  if (kind === 'expired') await vi.advanceTimersByTimeAsync(5100);
  if (kind === 'left') go(base.replace('demo', 'other'));
  if (kind === 'other route') go(base + '/r/session/123');
  if (kind === 'off') await scope.dispose();
  title.textContent = 'Planner';
  go(target);
  await flush();
  expect(set).not.toHaveBeenCalled();
  expect(open()).toBeNull();
});

it('isolates late edits, hostile cached paths and old shortcuts from a new workspace', async () => {
  write({
    [key]: [
      entry,
      { ...entry, href: target + '?secret=x' },
      { ...entry, href: target.replace('demo', 'other') },
      { ...entry, id: 'notebook' },
      null,
    ],
  });
  expect(document.querySelectorAll('.gv-agent-open')).toHaveLength(1);
  const stale = open()!;
  let finish!: (s: Record<string, unknown>) => void;
  get.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  card.click();
  title.textContent = 'Planner';
  go(target);
  await flush();
  const other = base.replace('demo', 'other');
  go(other);
  expect(open()).toBeNull();
  finish({ [key]: [] });
  stale.click();
  await flush();
  expect(location.pathname).toBe(other);
  expect(set).not.toHaveBeenCalled();
  go(base);
  await flush();
  expect(open()?.textContent).toBe('Planner');
  document.querySelector<HTMLButtonElement>('.gv-agent-remove')!.click();
  await flush();
  expect(store[key]).toBeUndefined();
  expect(open()).toBeNull();
});
