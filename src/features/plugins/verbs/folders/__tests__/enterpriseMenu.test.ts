// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/acme/r/session/one" }
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { ENTERPRISE_SITE_ID } from '@/core/services/enterpriseChatRoute';
import { isUserEvent } from '@/core/utils/userEvent';
import { requireBundledSiteAdapter } from '@/features/plugins/catalog/sites';
import { installEnterpriseShadowDomSupport } from '@/pages/content/enterpriseShadowDom';

import { siteFoldersFromData } from '../siteData';
import type { SiteMoveMenu } from '../types';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn(() => true) }));

const path = location.pathname;

it('waits for actual dismissal in a throttled tab without animation frames', async () => {
  const frames = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(0);
  try {
    trigger.onclick = () => {
      setTimeout(() => opened(false), 90);
    };
    entry()!.click();
    await vi.advanceTimersByTimeAsync(50);
    expect(move).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(130);
    expect(move).toHaveBeenCalledOnce();
  } finally {
    frames.mockRestore();
  }
});

it('abandons a menu that never closes even if it is dismissed much later', async () => {
  trigger.onclick = null;
  entry()!.click();
  await vi.advanceTimersByTimeAsync(3500);
  opened(false);
  await vi.advanceTimersByTimeAsync(500);
  expect(move).not.toHaveBeenCalled();
});
const adapter = requireBundledSiteAdapter(ENTERPRISE_SITE_ID);
const move = vi.fn();
const selector = '[data-gv-gemini-enterprise-move-to-folder]';
let sidebar: HTMLElement, row: HTMLElement, trigger: HTMLElement, menu: HTMLElement;
let runtime: SiteMoveMenu | undefined;
const check = () => runtime?.check(sidebar);
const entry = () => menu.querySelector<HTMLElement>(selector);
function opened(open: boolean) {
  trigger.setAttribute('data-aria-expanded', String(open));
  menu.toggleAttribute('open', open);
}

beforeEach(() => {
  vi.useFakeTimers();
  installEnterpriseShadowDomSupport();
  vi.mocked(isUserEvent).mockReturnValue(true);
  move.mockClear();
  history.replaceState(null, '', path);
  const nav = document.body
    .appendChild(document.createElement('ucs-nav-panel'))
    .attachShadow({ mode: 'open' });
  nav.innerHTML = `<div class="nav-panel"><div class="sections-container"><ul class="conversation-list">
    <li class="conversation-container"><a class="list-item selected" href="${path}?hl=en_US"><span class="conversation-title">Tyre wear</span></a>
      <md-icon-button class="conversation-action-menu-button" id="btn"></md-icon-button>
      <div class="action-menu"><md-menu anchor="btn">
        <md-menu-item class="rename-menu-item" jslog="native"><div slot="headline">Name</div></md-menu-item>
        <div class="button-divider"></div><md-menu-item class="delete-menu-item"></md-menu-item>
      </md-menu></div>
    </li></ul></div></div>`;
  sidebar = nav.querySelector('.nav-panel')!;
  row = nav.querySelector('li')!;
  trigger = nav.querySelector('md-icon-button')!;
  menu = nav.querySelector('md-menu')!;
  trigger.onclick = () => opened(!menu.hasAttribute('open'));
  opened(true);
  runtime =
    siteFoldersFromData(adapter)!.native.createMoveMenu?.({
      label: () => 'Move to folder',
      untitled: () => 'Untitled',
      canFile: () => true,
      onMove: move,
    }) ?? undefined;
  check();
});

afterEach(() => {
  runtime?.dispose();
  document.body.replaceChildren();
  vi.useRealTimers();
});

it.each(['click', 'Enter', ' '])(
  'files the current chat through its own slotted item with %s',
  async (key) => {
    check();
    const item = entry();
    expect(item).not.toBeNull();
    expect(menu.querySelectorAll(selector)).toHaveLength(1);
    expect(item?.localName).toBe('md-menu-item');
    expect(item?.previousElementSibling?.className).toBe('rename-menu-item');
    expect(item?.nextElementSibling?.className).toBe('button-divider');
    expect(item?.hasAttribute('jslog')).toBe(false);
    expect(item?.querySelector('[slot=headline]')?.textContent).toBe('Move to folder');
    expect(item?.querySelector('[slot=start]')).not.toBeNull();
    if (key === 'click') item!.click();
    else
      item!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    expect(menu.hasAttribute('open')).toBe(false);
    check();
    await vi.advanceTimersByTimeAsync(650);
    expect(move).toHaveBeenCalledExactlyOnceWith({
      title: 'Tyre wear',
      url: location.origin + path,
      conversationId: 'gemini-enterprise:conv:' + path,
      addedAt: expect.any(Number),
    });
    expect(entry()).toBeNull();
  },
);

it.each([
  'anchor',
  'batch',
  'duplicate',
  'disabled',
  'foreign',
  'delete',
  'collapsed',
  'closed',
  'ambiguous',
])('withdraws its entry when menu ownership changes (%s)', (reason) => {
  expect(entry()).not.toBeNull();
  if (reason === 'anchor') menu.setAttribute('anchor', 'other');
  if (reason === 'batch') trigger.setAttribute('data-gv-batch-target', '');
  if (reason === 'duplicate') row.after(row.cloneNode(true));
  if (reason === 'disabled') trigger.setAttribute('disabled', '');
  if (reason === 'foreign') row.querySelector('a')!.href = path.replace('/1/', '/9/');
  if (reason === 'delete')
    menu.querySelector('.rename-menu-item')!.classList.add('delete-menu-item');
  if (reason === 'collapsed') sidebar.classList.add('collapsed');
  if (reason === 'closed') opened(false);
  if (reason === 'ambiguous') menu.append(menu.firstElementChild!.cloneNode(true));
  check();
  expect(entry()).toBeNull();
});

it.each(['script', 'stale', 'stop', 'workspace', 'recycled', 'dismissed'])(
  'refuses a %s move',
  async (reason) => {
    const item = entry();
    expect(item).not.toBeNull();
    if (reason === 'script') vi.mocked(isUserEvent).mockReturnValue(false);
    if (reason === 'stale') trigger.id = 'changed';
    if (reason === 'dismissed') opened(false);
    item!.click();
    if (reason === 'stop') runtime!.dispose();
    if (reason === 'workspace') history.pushState({}, '', path.replace('acme', 'new'));
    if (reason === 'recycled') row.querySelector('a')!.href = path.replace('one', 'different');
    await vi.advanceTimersByTimeAsync(650);
    expect(move).not.toHaveBeenCalled();
  },
);
