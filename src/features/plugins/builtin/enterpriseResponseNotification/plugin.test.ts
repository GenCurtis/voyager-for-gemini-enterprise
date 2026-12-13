// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/demo/r/session/123" }
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';

import { StorageKeys } from '@/core/types/common';
import { PluginHost } from '@/features/plugins/runtime/PluginHost';
import { BuiltinPluginSource } from '@/features/plugins/sources/BuiltinPluginSource';
import { setPluginEnabled } from '@/features/plugins/storage/pluginState';
import {
  type LifecycleHarness,
  installLifecycleHarness,
} from '@/pages/content/__tests__/lifecycleHarness';
import { installEnterpriseShadowDomSupport } from '@/pages/content/enterpriseShadowDom';
import { registerBuiltinNativeHandlers } from '@/pages/content/pluginNativeRegistration';

import { ENTERPRISE_RESPONSE_NOTIFICATION_PLUGIN_ID as ID } from './manifest';

const path = location.pathname;
let host: PluginHost;
let harness: LifecycleHarness;
let control: HTMLElement;
let icon: HTMLElement;
let number: number;

function shadow(root: ParentNode, tag: string): ShadowRoot {
  const element = document.createElement(tag);
  root.append(element);
  return element.attachShadow({ mode: 'open' });
}

function messages() {
  const sendMessage: (message: unknown) => Promise<unknown> = chrome.runtime.sendMessage;
  return vi
    .mocked(sendMessage)
    .mock.calls.map(([message]) => message)
    .filter(
      (message) =>
        typeof message === 'object' &&
        message !== null &&
        'type' in message &&
        message.type === 'gv.responseComplete.notify',
    );
}

async function flip(enabled: boolean) {
  await setPluginEnabled(ID, enabled);
  const key = StorageKeys.PLUGINS_STATE;
  harness.emitStorageChange(
    { [key]: { newValue: (await chrome.storage.local.get(key))[key] } },
    'local',
  );
  await host.whenSettled();
}

function navigate(route: string) {
  history.pushState(null, '', route);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

async function begin(send = true, showStop = true) {
  if (send) icon.click();
  if (showStop) control.classList.replace('submit', 'stop');
  const turn = document.createElement('div');
  turn.dataset.turnId = String(++number);
  turn.innerHTML = '<div class="question-wrapper"><span>chevron_left</span></div>';
  shadow(turn.firstElementChild!, 'ucs-fast-markdown').innerHTML =
    '<div class="markdown-document">Private draft</div>';
  const summary = shadow(turn, 'ucs-summary');
  summary.innerHTML = '<div class="summary"></div>';
  const streamer = shadow(summary, 'ucs-text-streamer');
  const markdown = shadow(streamer, 'ucs-response-markdown');
  const body = shadow(markdown, 'ucs-fast-markdown');
  body.innerHTML = '<div class="markdown-document"><p><span>Private response</span></p></div>';
  document.querySelector('main')!.append(turn);
  await vi.advanceTimersByTimeAsync(350);
  return { summary, turn, body };
}

function finish(summary: ShadowRoot) {
  shadow(summary, 'ucs-answer-footer').innerHTML =
    '<div class="utility-buttons more-options-button"></div>';
  control.classList.replace('stop', 'submit');
}

beforeAll(() => {
  installEnterpriseShadowDomSupport();
  return registerBuiltinNativeHandlers();
});

beforeEach(async () => {
  number = 0;
  vi.useFakeTimers();
  history.replaceState(null, '', path + '?q=private#secret');
  harness = installLifecycleHarness();
  harness.storage.sync.set(StorageKeys.RESPONSE_COMPLETE_NOTIFICATION_ENABLED, true);
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  vi.mocked(chrome.runtime.sendMessage).mockClear();
  document.body.innerHTML = '<main></main>';
  const search = shadow(document.body, 'ucs-search-bar');
  search.innerHTML =
    '<form><md-filled-tonal-icon-button class="send-button submit"></md-filled-tonal-icon-button></form>';
  control = search.querySelector<HTMLElement>('.send-button')!;
  const button = control.attachShadow({ mode: 'open' });
  button.innerHTML = '<button type="button"><span>send</span></button>';
  icon = button.querySelector('span')!;
  shadow(search.firstElementChild!, 'ucs-prosemirror-editor').innerHTML =
    '<div class="ProseMirror" contenteditable="true">Private draft</div>';
  host = new PluginHost({
    url: location.href,
    sources: [new BuiltinPluginSource()],
    doc: document,
    isTopFrame: true,
    requestCatalogRefresh: () => {},
  });
  await host.start();
  await host.whenSettled();
});

afterEach(async () => {
  host.stop();
  await host.whenSettled();
  harness.restore();
  vi.restoreAllMocks();
  vi.clearAllTimers();
  vi.useRealTimers();
  document.body.replaceChildren();
});

it.each(['route first', 'prompt first'])(
  'announces the first generated reply only after assignment to this workspace (%s)',
  async (order) => {
    await flip(true);
    navigate(path.split('/r/session/')[0]);
    icon.click();
    if (order === 'route first') navigate(path);
    const { summary } = await begin(false);
    if (order === 'prompt first') navigate(path);
    await vi.advanceTimersByTimeAsync(360);
    expect(messages()).toEqual([]);
    finish(summary);
    await vi.advanceTimersByTimeAsync(3000);
    expect(messages()).toEqual([{ type: 'gv.responseComplete.notify' }]);
  },
);

it('requires its own opt-in, waits for a stable reply and sends no chat details or URL', async () => {
  finish((await begin()).summary);
  await vi.advanceTimersByTimeAsync(2500);
  expect(messages()).toEqual([]);
  await flip(true);
  const { summary, body } = await begin();
  finish(summary);
  await vi.advanceTimersByTimeAsync(1200);
  body.firstElementChild!.textContent += ' still writing';
  await vi.advanceTimersByTimeAsync(1200);
  expect(messages()).toEqual([]);
  await vi.advanceTimersByTimeAsync(1200);
  body.firstElementChild!.textContent += ' rendered again';
  await vi.advanceTimersByTimeAsync(2500);
  expect(messages()).toEqual([{ type: 'gv.responseComplete.notify' }]);
});

it.each([
  'history',
  'manual stop',
  'cancelled',
  'withdrawn',
  'foreign route',
  'detached',
  'different turn',
  'disabled',
  'no footer',
  'no generation',
  'newer turn',
  'empty response',
  'foreground',
  'new chat',
])('never announces a completion for %s', async (reason) => {
  await flip(true);
  if (reason === 'new chat') navigate(path.split('/r/session/')[0]);
  const { summary, turn, body } = await begin(reason !== 'history', reason !== 'no generation');
  if (reason === 'empty response') body.firstElementChild!.textContent = '';
  if (reason === 'foreground') {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  }
  if (reason === 'manual stop') icon.click();
  if (reason === 'no footer') control.classList.replace('stop', 'submit');
  else finish(summary);
  await vi.advanceTimersByTimeAsync(500);
  if (reason === 'cancelled')
    summary.firstElementChild!.innerHTML = '<div class="cancelled-indicator"></div>';
  if (reason === 'withdrawn')
    summary.firstElementChild!.innerHTML = '<ucs-banned-answer></ucs-banned-answer>';
  if (reason === 'foreign route') navigate(path.replace('/demo/', '/other/'));
  if (reason === 'detached') turn.remove();
  if (reason === 'newer turn') finish((await begin(false)).summary);
  if (reason === 'different turn') turn.dataset.turnId = 'replacement';
  if (reason === 'disabled') await flip(false);
  await vi.advanceTimersByTimeAsync(4000);
  expect(messages()).toEqual([]);
});

function confirm(receipt: string, id = chrome.runtime.id) {
  const reply = vi.fn();
  const { onMessage } = chrome.runtime;
  for (const [listener] of vi.mocked(onMessage.addListener).mock.calls) {
    if (onMessage.hasListener(listener))
      listener({ type: 'gv.responseComplete.confirm', receipt }, { id }, reply);
  }
  return reply;
}

it.each([
  'current',
  'route',
  'disabled',
  'removed',
  'body removed',
  'replaced',
  'withdrawn',
  'newer',
])('confirms a private click only once for the original live answer (%s)', async (reason) => {
  await flip(true);
  const { turn, summary, body } = await begin();
  const send: (message: unknown) => Promise<unknown> = chrome.runtime.sendMessage;
  vi.mocked(send).mockImplementation(async (message) =>
    (message as { type?: string })?.type === 'gv.responseComplete.notify'
      ? { ok: true, receipt: 'original' }
      : undefined,
  );
  const before = harness.ledger.openRuntimeListeners();
  finish(summary);
  await vi.advanceTimersByTimeAsync(3000);
  expect(messages()).toEqual([{ type: 'gv.responseComplete.notify' }]);
  expect(confirm('other')).not.toHaveBeenCalled();
  expect(confirm('original', 'another-extension')).not.toHaveBeenCalled();
  if (reason === 'route') navigate(path.replace('/demo/', '/other/'));
  if (reason === 'disabled') await flip(false);
  if (reason === 'removed') turn.remove();
  if (reason === 'body removed') body.replaceChildren();
  if (reason === 'replaced') turn.dataset.turnId = 'replacement';
  if (reason === 'withdrawn')
    summary.firstElementChild!.innerHTML = '<ucs-banned-answer></ucs-banned-answer>';
  if (reason === 'newer') await begin(false);
  const reply = confirm('original');
  if (reason === 'current') expect(reply).toHaveBeenCalledWith('original');
  else expect(reply).not.toHaveBeenCalled();
  expect(confirm('original')).not.toHaveBeenCalled();
  expect(harness.ledger.openRuntimeListeners()).toBeLessThanOrEqual(before);
});
