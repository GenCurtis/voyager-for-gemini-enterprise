// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/team/r/research/789" }
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';

import { StorageKeys } from '@/core/types/common';
import { isUserEvent } from '@/core/utils/userEvent';
import { PluginHost } from '@/features/plugins/runtime/PluginHost';
import { BuiltinPluginSource } from '@/features/plugins/sources/BuiltinPluginSource';

import { installLifecycleHarness, type LifecycleHarness } from '../../__tests__/lifecycleHarness';
import { installEnterpriseShadowDomSupport } from '../../enterpriseShadowDom';
import { registerBuiltinNativeHandlers } from '../../pluginNativeRegistration';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn(() => true) }));

const id = 'voyager.gemini-enterprise-deep-research-export';
const start = location.pathname;
const report = '.gv-deep-research-save-report';
const details = '.gv-deep-research-download';
let host: PluginHost;
let harness: LifecycleHarness;

function summary(section: string, turn: string) {
  const row = document.body.appendChild(document.createElement('div'));
  row.className = 'turn';
  row.dataset.turnId = turn;
  const card = row
    .appendChild(document.createElement('ucs-research-summary'))
    .attachShadow({ mode: 'open' });
  card.innerHTML = `<div class="summary-container"><div class="summary"><div class="section research-details"><div class="section-blocks"><div class="section-block collapsed"><div class="block-header"><span class="header-text">Steps</span></div><div class="block-content"><ucs-text-streamer></ucs-text-streamer></div></div></div></div><div class="section ${section}"><div class="section-header">Report</div><div class="section-blocks"><div class="section-block"><div class="block-content"><ucs-text-streamer></ucs-text-streamer></div></div></div></div></div><ucs-answer-footer></ucs-answer-footer></div>`;
  for (const streamer of card.querySelectorAll('ucs-text-streamer')) {
    const answer = streamer
      .attachShadow({ mode: 'open' })
      .appendChild(document.createElement('ucs-response-markdown'));
    const fast = answer
      .attachShadow({ mode: 'open' })
      .appendChild(document.createElement('ucs-fast-markdown'));
    fast.attachShadow({ mode: 'open' }).innerHTML =
      '<div class="markdown-document"><p>Study</p></div>';
  }
  const foot = card.querySelector('ucs-answer-footer')!.attachShadow({ mode: 'open' });
  foot.innerHTML = `<div class="answer-buttons"><div class="export-button-container"><md-icon-button class="export-button" id="exp-${turn}"></md-icon-button><md-menu class="export-menu" anchor="exp-${turn}"><md-menu-item class="export-to-pdf"></md-menu-item><md-menu-item class="export-to-docx"></md-menu-item></md-menu></div></div>`;
  return { row, card, menu: foot.querySelector('md-menu')! };
}

const advance = () => vi.advanceTimersByTimeAsync(160);
async function mount() {
  harness.storage.local.set(StorageKeys.PLUGINS_STATE, { [id]: { enabled: true, installedAt: 1 } });
  host = new PluginHost({
    url: location.href,
    sources: [new BuiltinPluginSource()],
    doc: document,
    requestCatalogRefresh: () => {},
    isTopFrame: true,
  });
  await host.start();
  await advance();
}

beforeAll(registerBuiltinNativeHandlers);
beforeEach(() => {
  vi.useFakeTimers();
  history.replaceState(null, '', start);
  harness = installLifecycleHarness();
  installEnterpriseShadowDomSupport();
});
afterEach(async () => {
  host?.stop();
  await advance();
  document.body.replaceChildren();
  harness.restore();
  vi.useRealTimers();
});

it('reaches the real Enterprise plugin and adds both actions only to a report menu', async () => {
  const plan = summary('research-plan', 'a');
  const result = summary('research-report', 'b');
  await mount();
  expect(result.menu.querySelectorAll(report)).toHaveLength(1);
  expect(result.menu.querySelectorAll(details)).toHaveLength(1);
  expect(plan.menu.querySelector(report)).toBeNull();
  expect(result.menu.querySelectorAll('md-menu-item')).toHaveLength(4);
  const old = result.menu.querySelector<HTMLElement>(report)!;
  result.menu.setAttribute('anchor', 'wrong');
  await advance();
  expect(result.menu.querySelector(report)).toBeNull();
  result.menu.setAttribute('anchor', 'exp-b');
  await advance();
  expect(result.menu.querySelectorAll(report)).toHaveLength(1);
  expect(result.menu.querySelector(report)).not.toBe(old);
  host.stop();
  await advance();
  expect(result.menu.querySelectorAll('md-menu-item')).toHaveLength(2);
});

it('guards an open menu across scripted clicks, report replacements and a workspace change', async () => {
  const { menu, row, card } = summary('research-report', 'real');
  const button = card.querySelector<HTMLElement>('.export-button')!;
  button.onclick = () => menu.removeAttribute('open');
  await mount();
  const open = menu.querySelector<HTMLElement>(report);
  expect(open).not.toBeNull();
  menu.setAttribute('open', '');
  vi.mocked(isUserEvent).mockReturnValue(false);
  open!.click();
  vi.mocked(isUserEvent).mockReturnValue(true);
  expect(menu.hasAttribute('open')).toBe(true);
  const stop = document.body.appendChild(document.createElement('button'));
  stop.className = 'send-button stop';
  open!.click();
  expect(menu.hasAttribute('open')).toBe(true);
  stop.remove();
  row.dataset.turnId = 'replacement';
  open!.click();
  expect(menu.hasAttribute('open')).toBe(true);
  await advance();
  const next = menu.querySelector<HTMLElement>(report)!;
  expect(next).toBeTruthy();
  history.pushState({}, '', start.replace('team', 'else'));
  next.click();
  expect(menu.hasAttribute('open')).toBe(true);
  window.dispatchEvent(new PopStateEvent('popstate'));
  await advance();
  expect(menu.querySelector(report)).toBeNull();
  history.pushState({}, '', start);
  window.dispatchEvent(new PopStateEvent('popstate'));
  await advance();
  expect(menu.querySelectorAll(report)).toHaveLength(1);
  history.pushState({}, '', start.replace('research', 'session'));
  window.dispatchEvent(new PopStateEvent('popstate'));
  await advance();
  expect(menu.querySelector(report)).toBeNull();
});
