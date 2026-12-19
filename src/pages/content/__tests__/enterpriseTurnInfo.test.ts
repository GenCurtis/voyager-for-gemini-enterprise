// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/demo/r/session/abc" }
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { enterpriseSession } from '@/core/services/enterpriseChatRoute';
import { StorageKeys } from '@/core/types/common';
import { hashString53 } from '@/core/utils/hash';
import { conversationTimesKey } from '@/features/timeline/adapters/catalog/sendTimesStore';
import { readContentStyle } from '@/tests/contentStyle';
import { createMemoryStorage } from '@/tests/memoryStorage';

import { installEnterpriseShadowDomSupport } from '../enterpriseShadowDom';
import { startEnterpriseTurnInfo } from '../enterpriseTurnInfo';
import { TimestampService } from '../timestamp/TimestampService';

vi.mock('@/utils/i18n', () => ({ getTranslationSync: (key: string) => key }));
const path = location.pathname;
const show = StorageKeys.GV_SHOW_MESSAGE_TIMESTAMPS;
const key = conversationTimesKey(enterpriseSession(location.href)!.key);
const at = Date.parse('2026-02-05T06:44:03Z');
const time = (value: number) => new TimestampService().formatAbsoluteTime(value);
const packet = { id: '7', model: 'test-model', spanMs: 2200, lastReplyAt: at + 20_000 };
let stop: ReturnType<typeof startEnterpriseTurnInfo>;
let storage: ReturnType<typeof createMemoryStorage>;
function host(id = '7') {
  const row = document.body.appendChild(document.createElement('div'));
  row.className = 'turn';
  row.dataset.turnId = id;
  row.innerHTML =
    '<div class="question-wrapper">Question</div><ucs-answer-footer></ucs-answer-footer>';
  const root = row.querySelector('ucs-answer-footer')!.attachShadow({ mode: 'open' });
  root.innerHTML = '<div class="utility-buttons more-options-button"></div>';
  return row;
}
function publish(turns: unknown[] = [packet], pathname = path) {
  window.dispatchEvent(
    new MessageEvent('message', {
      origin: location.origin,
      source: window,
      data: {
        channel: 'gv-enterprise-session-bridge',
        type: 'turnInfo',
        pathname,
        turns,
      },
    }),
  );
}
const tick = async () => {
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
};
beforeEach(() => {
  installEnterpriseShadowDomSupport();
  history.replaceState({}, '', path);
  storage = createMemoryStorage();
  storage.values.sync.set(show, true);
  storage.values.local.set(key, { v: 1, b: at / 1000, k: [hashString53('7')], d: [0] });
  vi.stubGlobal('chrome', { ...chrome, storage: storage.api });
  host();
  stop = startEnterpriseTurnInfo();
});
afterEach(async () => {
  await stop();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});
it('keeps the verified first prompt time if it mounted before the host assigned its session', async () => {
  await stop();
  document.body.replaceChildren();
  history.replaceState({}, '', path.split('/r/session/')[0]);
  const bar = document.body
    .appendChild(document.createElement('ucs-search-bar'))
    .attachShadow({ mode: 'open' });
  bar.innerHTML =
    '<form><div class="ProseMirror" contenteditable="true">Question</div><md-filled-tonal-icon-button class="send-button submit"></md-filled-tonal-icon-button></form>';
  stop = startEnterpriseTurnInfo();
  const button = bar.querySelector<HTMLElement>('.submit')!;
  button.click();
  button.classList.replace('submit', 'stop');
  const row = host();
  const question = row.querySelector('.question-wrapper')!;
  question.innerHTML = '<ucs-fast-markdown></ucs-fast-markdown>';
  question.firstElementChild!.attachShadow({ mode: 'open' }).innerHTML =
    '<div class="markdown-document">Question</div>';
  await tick();
  expect(row.querySelector('.gv-timestamp-user')).toBeNull();
  history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
  await vi.waitFor(() =>
    expect(row.querySelector('.gv-timestamp-user')?.textContent).toBe(time(at)),
  );
  history.pushState({}, '', path.replace('/demo/', '/other/'));
  window.dispatchEvent(new PopStateEvent('popstate'));
  await vi.waitFor(() => expect(row.querySelector('.gv-timestamp-user')).toBeNull());
});

it('keeps the time above the host flex row and outside the prompt width calculation', async () => {
  const question = document.querySelector('.question-wrapper')!;
  const block = document.createElement('div');
  block.className = 'question-block';
  question.before(block);
  block.innerHTML = '<div class="button-and-questions"><div class="question-anchor"></div></div>';
  block.querySelector('.question-anchor')!.append(question);
  await vi.waitFor(() =>
    expect(document.querySelector('.gv-timestamp-user')?.textContent).toBe(time(at)),
  );
  expect(block.previousElementSibling?.classList.contains('gv-timestamp-user')).toBe(true);
  expect(block.textContent).toBe('Question');
});

it('scopes the shared send-time rules to the open shadow tree and releases them with the labels', async () => {
  const shadow = document.body
    .appendChild(document.createElement('ucs-results'))
    .attachShadow({ mode: 'open' });
  shadow.append(document.querySelector('.turn')!);
  await vi.waitFor(() =>
    expect(shadow.querySelector('.gv-timestamp-user')?.textContent).toBe(time(at)),
  );
  // Vitest stubs CSS text. Verify placement and lifetime here, alignment in the packaged browser.
  expect(shadow.querySelectorAll('style#gv-send-times-style')).toHaveLength(1);
  expect(document.head.querySelector('#gv-send-times-style')).toBeNull();
  storage.external('sync', show, false);
  await vi.waitFor(() => expect(shadow.querySelector('style, .gv-timestamp-user')).toBeNull());
});

it('shows actual send and reply times without a timeline and follows the setting independently of attribution', async () => {
  publish();
  const stamp = () => document.querySelector('.gv-timestamp-user')?.textContent;
  const reply = () => document.querySelector('.gv-enterprise-turn-info time');
  await vi.waitFor(() => expect(stamp()).toBe(time(at)));
  expect(reply()?.textContent).toBe(time(at + 20_000));
  expect(reply()?.getAttribute('datetime')).toBe(new Date(at + 20_000).toISOString());
  expect(document.querySelector('.question-wrapper')?.textContent).toBe('Question');
  storage.external('sync', show, false);
  await vi.waitFor(() => expect(reply()).toBeNull());
  expect(stamp()).toBeUndefined();
  expect(document.querySelector('.gv-enterprise-turn-info')?.textContent).toBe(
    'test-model · 2.2 s',
  );
  storage.external('sync', show, true);
  await vi.waitFor(() => expect(reply()).not.toBeNull());
  expect(stamp()).toBe(time(at));
  await stop();
  expect(document.querySelector('.gv-timestamp-user, .gv-enterprise-turn-info')).toBeNull();
});

it('never invents a send time for a historical answer, or trusts invalid or duplicate metadata', async () => {
  host('8');
  publish([{ ...packet, id: '8' }]);
  await vi.waitFor(() => expect(document.querySelector('time')).not.toBeNull());
  expect(document.querySelector('[data-turn-id="8"] .gv-timestamp-user')).toBeNull();
  publish([{ ...packet, id: '8', lastReplyAt: 1e20 }]);
  await tick();
  expect(document.querySelector('time')).toBeNull();
  publish([packet, packet]);
  await tick();
  expect(document.querySelector('.gv-enterprise-turn-info')).toBeNull();
});

it('renders both timestamps in the host Gemini font without tabular figures', async () => {
  publish();
  await vi.waitFor(() =>
    expect(document.querySelector('.gv-enterprise-turn-info time')).not.toBeNull(),
  );
  const reply = document.querySelector<HTMLElement>('.gv-enterprise-turn-info time')!;
  expect(reply.style.fontVariantNumeric).toBe('');
  expect(readContentStyle()).toMatch(/\.gv-timestamp\s*\{[^}]*font-family:\s*inherit;/s);
});

it('removes stale times immediately on an organization change, even before replacement rows arrive', async () => {
  publish();
  await vi.waitFor(() => expect(document.querySelector('time')).not.toBeNull());
  const org = path.replace('demo', 'other');
  history.pushState({}, '', org);
  window.dispatchEvent(new PopStateEvent('popstate'));
  publish();
  await vi.waitFor(() =>
    expect(document.querySelector('.gv-timestamp-user,.gv-enterprise-turn-info')).toBeNull(),
  );
  publish([packet], org);
  await tick();
  expect(document.querySelector('.gv-enterprise-turn-info')).toBeNull();
});
