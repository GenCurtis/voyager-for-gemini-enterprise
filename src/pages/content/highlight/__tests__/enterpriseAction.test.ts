// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/demo/r/session/123?hl=en_US" }
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { ENTERPRISE_SITE_ID } from '@/core/services/enterpriseChatRoute';
import { getHighlightAccountHash } from '@/core/services/highlightAnnotationData';
import { isUserEvent } from '@/core/utils/userEvent';
import { requireBundledSiteAdapter } from '@/features/plugins/catalog/sites';
import { PluginHost } from '@/features/plugins/runtime/PluginHost';
import { fireStateChange, mockState } from '@/features/plugins/runtime/PluginHost.testHarness';
import { registerNativeHandler } from '@/features/plugins/runtime/nativeHandlers';
import { BuiltinPluginSource } from '@/features/plugins/sources/BuiltinPluginSource';
import { timelineAnnotations } from '@/features/timeline/timelineAnnotations';
import { installEnterpriseShadowDomSupport } from '@/pages/content/enterpriseShadowDom';
import { NATIVE_HANDLER_BINDINGS } from '@/pages/content/pluginNativeRegistration';

import { highlightClient } from '../client';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn(() => true) }));

const id = 'voyager.gemini-enterprise-highlight';
const path = '/u/1/us/home/cid/demo/r/session/123';
const key = 'gemini-enterprise:conv:' + path;
const answer = 'Plan an afternoon trip';
let host: PluginHost;

function mount() {
  const root = document.body
    .appendChild(document.createElement('ucs-results'))
    .attachShadow({ mode: 'open' });
  root.innerHTML =
    '<div class="chat-mode-scroller"><div class="turn" data-turn-id="turn-1"><div class="question-wrapper">Question</div><ucs-summary></ucs-summary></div></div>';
  const summary = root.querySelector('ucs-summary')!.attachShadow({ mode: 'open' });
  summary.innerHTML =
    '<ucs-response-markdown></ucs-response-markdown><ucs-answer-footer></ucs-answer-footer>';
  summary.querySelector('ucs-answer-footer')!.attachShadow({ mode: 'open' }).innerHTML =
    '<div class="utility-buttons more-options-button"></div>';
  const response = summary.querySelector('ucs-response-markdown')!.attachShadow({ mode: 'open' });
  response.innerHTML = '<ucs-fast-markdown></ucs-fast-markdown>';
  const md = response.querySelector('ucs-fast-markdown')!.attachShadow({ mode: 'open' });
  md.innerHTML = '<div class="markdown-document"><p>' + answer + '</p></div>';
  const text = md.querySelector('p')!.firstChild as Text;
  const range = document.createRange();
  range.setStart(text, 8);
  range.setEnd(text, 17);
  // The document selection retargets to the host. Only getComposedRanges exposes the text.
  const selection = window.getSelection()!;
  Object.defineProperty(selection, 'getComposedRanges', {
    configurable: true,
    value: () => [range],
  });
  return md;
}

const button = () => document.querySelector<HTMLButtonElement>('.gv-highlight-action');
const settle = () => vi.advanceTimersByTimeAsync(320);
async function toggle(enabled: boolean) {
  fireStateChange({ [id]: { enabled, installedAt: 1 } });
  await host.whenSettled();
  await settle();
}

beforeEach(async () => {
  vi.useFakeTimers();
  history.replaceState(null, '', path + '?hl=en_US');
  installEnterpriseShadowDomSupport();
  vi.spyOn(highlightClient, 'list').mockResolvedValue([]);
  vi.spyOn(highlightClient, 'create').mockImplementation(async (scope, input) => ({
    ...input,
    id: 'h1',
    schemaVersion: 1,
    platform: scope.platform,
    accountHash: getHighlightAccountHash(scope),
    createdAt: 1,
    updatedAt: 1,
    revision: { counter: 1, deviceId: 'test' },
    color: 'yellow',
  }));
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: () => new DOMRect(120, 200, 140, 16),
  });
  mockState({});
  registerNativeHandler(id, NATIVE_HANDLER_BINDINGS[id]);
  host = new PluginHost({
    doc: document,
    url: location.href,
    sources: [new BuiltinPluginSource()],
    initialAdapter: Promise.resolve(requireBundledSiteAdapter(ENTERPRISE_SITE_ID)),
    requestCatalogRefresh: () => {},
  });
  await host.start();
  await settle();
});
afterEach(async () => {
  host.stop();
  await settle();
  Reflect.deleteProperty(window.getSelection()!, 'getComposedRanges');
  Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect');
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('saves the composed selection, edits from inside shadow DOM and unwraps on disable', async () => {
  const sidebar = document.body.appendChild(document.createElement('ucs-nav-panel'));
  sidebar.attachShadow({ mode: 'open' }).innerHTML =
    '<li class="conversation-container"><a class="list-item" href="' +
    path.replace('demo', 'other') +
    '"><span class="conversation-title">Other workspace</span></a></li>' +
    '<li class="conversation-container"><a class="list-item" href="' +
    path +
    '?hl=en_US"><span class="conversation-title">Day trip</span></a></li>';
  const md = mount();
  document.dispatchEvent(new MouseEvent('mouseup'));
  await settle();
  expect(highlightClient.list).not.toHaveBeenCalled();
  expect(button()).toBeNull();
  await toggle(true);
  expect(highlightClient.list).toHaveBeenCalledWith(
    expect.objectContaining({ platform: ENTERPRISE_SITE_ID }),
    key,
  );
  document.dispatchEvent(new MouseEvent('mouseup'));
  await settle();
  expect(button()).toBeTruthy();
  button()!.click();
  await settle();
  expect(highlightClient.create).toHaveBeenCalledWith(
    expect.objectContaining({ platform: ENTERPRISE_SITE_ID }),
    expect.objectContaining({
      conversationId: key,
      conversationTitle: 'Day trip',
      turnId: 'turn-1',
      anchor: expect.objectContaining({ quote: expect.objectContaining({ exact: 'afternoon' }) }),
    }),
  );
  const mark = md.querySelector<HTMLElement>('.gv-highlight-mark')!;
  expect(mark.textContent).toBe('afternoon');
  expect(md.querySelector('#gv-highlight-style')).not.toBeNull();
  vi.mocked(isUserEvent).mockReturnValueOnce(false);
  mark.click();
  expect(document.querySelector('.gv-highlight-popover textarea')).toBeNull();
  mark.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }));
  expect(document.querySelector('.gv-highlight-popover textarea')).not.toBeNull();
  await toggle(false);
  expect(md.querySelector('.gv-highlight-mark, #gv-highlight-style')).toBeNull();
  expect(md.querySelector('p')!.textContent).toBe(answer);
  expect(document.querySelector('.gv-highlight-popover, .gv-selection-toolbar')).toBeNull();
});

it('drops a selection when the host recycles the same row for another answer', async () => {
  mount();
  await toggle(true);
  document.dispatchEvent(new MouseEvent('mouseup'));
  await settle();
  const old = button()!;
  document.querySelector<HTMLElement>('[data-turn-id]')!.dataset.turnId = 'replacement';
  old.click();
  await settle();
  expect(highlightClient.create).not.toHaveBeenCalled();
});

it('keeps the toolbar clear of Quote when both must sit above the last line', async () => {
  mount();
  await toggle(true);
  const quote = document.body.appendChild(document.createElement('button'));
  quote.className = 'gv-quote-reply-button';
  const top = window.innerHeight - 40;
  const quoteRect = new DOMRect(180, top - 40, 80, 32);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: HTMLElement) {
      return this === quote ? quoteRect : new DOMRect(0, 0, 100, 38);
    },
  );
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: () => new DOMRect(120, top, 140, 20),
  });
  document.dispatchEvent(new MouseEvent('mouseup'));
  await settle();
  const toolbar = document.querySelector<HTMLElement>('.gv-selection-toolbar')!;
  expect(Number.parseFloat(toolbar.style.top) + 38).toBeLessThan(quoteRect.top);
});

it('does not write a retained selection to a different organization after pushState', async () => {
  mount();
  await toggle(true);
  document.dispatchEvent(new MouseEvent('mouseup'));
  await settle();
  const old = button()!;
  expect(old).toBeTruthy();
  history.pushState(null, '', path.replace('demo', 'second'));
  old.click();
  await vi.advanceTimersByTimeAsync(600);
  expect(highlightClient.create).not.toHaveBeenCalled();
  expect(highlightClient.list).toHaveBeenLastCalledWith(
    expect.objectContaining({ platform: ENTERPRISE_SITE_ID }),
    key.replace('demo', 'second'),
  );
});

it('links ticks to the live prompt, keeps the mark on settings changes and ignores stale ticks', async () => {
  const md = mount();
  await toggle(true);
  document.dispatchEvent(new MouseEvent('mouseup'));
  await settle();
  button()!.click();
  await settle();
  const mark = md.querySelector<HTMLElement>('.gv-highlight-mark')!;
  const scroll = vi.fn();
  mark.scrollIntoView = scroll;
  const current = () =>
    timelineAnnotations.snapshot().find(({ source }) => source === 'highlight')?.annotation;
  const prompt = document.querySelector('.question-wrapper')!;
  expect(current()?.prompt).toBe(prompt);
  expect(current()?.title).toBeUndefined();
  timelineAnnotations.activate('highlight', 'h1');
  expect(scroll).toHaveBeenCalledOnce();
  for (const timelineMarkers of [false, true]) {
    fireStateChange({ [id]: { enabled: true, installedAt: 1, settings: { timelineMarkers } } });
    await host.whenSettled();
    await settle();
    expect(current()?.prompt).toBe(timelineMarkers ? prompt : undefined);
    expect(md.querySelector('.gv-highlight-mark')).toBe(mark);
  }
  document.querySelector<HTMLElement>('[data-turn-id]')!.dataset.turnId = 'recycled';
  timelineAnnotations.activate('highlight', 'h1');
  expect(scroll).toHaveBeenCalledOnce();
  await settle();
  expect(current()).toBeUndefined();
});
