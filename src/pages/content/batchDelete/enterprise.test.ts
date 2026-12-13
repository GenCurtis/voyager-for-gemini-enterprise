// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/team/r/session/current" }
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { isUserEvent } from '@/core/utils/userEvent';
import { enterpriseFolders } from '@/features/folder/sites/enterpriseFolders';
import { PluginScope } from '@/features/plugins/runtime/pluginScope';
import { enterpriseMoveMenu } from '@/features/plugins/verbs/folders/enterpriseMenu';
import type { SiteMoveBatch } from '@/features/plugins/verbs/folders/types';
import { confirmDriver } from '@/tests/confirmDriver';

import { installEnterpriseShadowDomSupport } from '../enterpriseShadowDom';
import { MAX_BATCH_DELETE_COUNT } from './constants';
import { activateEnterpriseBatchDelete } from './enterprise';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn(() => true) }));
const start = location.pathname,
  root = start.split('/r/session/')[0];
let nav: ShadowRoot;
let list: HTMLElement;
let scope: PluginScope;
let deleted: string[];
let opened: string[];
let waitForHost: boolean;
function row(id: string, workspace = root) {
  const li = list.appendChild(document.createElement('li'));
  li.className = 'conversation-container';
  li.innerHTML =
    '<div class="conversation"><a class="list-item"><div class="conversation-title"></div><div class="conversation-actions-container"><md-icon-button class="conversation-action-menu-button" data-aria-expanded="false"></md-icon-button></div></a><div class="action-menu"><md-menu><md-menu-item class="delete-menu-item"></md-menu-item></md-menu></div></div>';
  const link = li.querySelector('a')!;
  link.href = workspace + '/r/session/' + id + '?hl=en_US';
  link.querySelector('.conversation-title')!.textContent = 'Topic ' + id;
  const trigger = link.querySelector<HTMLElement>('md-icon-button')!;
  const menu = li.querySelector<HTMLElement>('md-menu')!;
  trigger.id = 'button-' + id;
  menu.setAttribute('anchor', trigger.id);
  trigger.onclick = (e) => {
    e.preventDefault();
    opened.push(id);
    menu.setAttribute('open', '');
    trigger.setAttribute('data-aria-expanded', 'true');
  };
  menu.querySelector<HTMLElement>('.delete-menu-item')!.onclick = () => {
    deleted.push(id);
    menu.removeAttribute('open');
    trigger.setAttribute('data-aria-expanded', 'false');
    if (!waitForHost) li.remove();
  };
  return li;
}
function click(sel: string, container: ParentNode = nav) {
  const button = container.querySelector<HTMLElement>(sel);
  expect(button, sel).not.toBeNull();
  button!.click();
}
const run = '.gv-multi-select-delete-btn',
  exit = '.gv-multi-select-exit-btn';
const select = '.gv-enterprise-batch-select',
  box = '.gv-enterprise-batch-check';
const step = (ms = 20) => vi.advanceTimersByTimeAsync(ms);
function begin() {
  activateEnterpriseBatchDelete(scope);
  click(select);
}
function choose() {
  begin();
  click(box, list.children[0]);
  click(box, list.children[1]);
  click(run);
}
function accept() {
  confirmDriver.answer(confirmDriver.labels().at(-1)!);
}
beforeEach(() => {
  vi.useFakeTimers();
  installEnterpriseShadowDomSupport();
  vi.mocked(isUserEvent).mockReset().mockReturnValue(true);
  scope = new PluginScope();
  opened = [];
  deleted = [];
  waitForHost = false;
  history.replaceState({}, '', start);
  nav = document.body
    .appendChild(document.createElement('ucs-nav-panel'))
    .attachShadow({ mode: 'open' });
  nav.innerHTML =
    '<div class="nav-panel"><div class="sections-container"><ul class="conversation-list"></ul></div></div>';
  list = nav.querySelector('ul')!;
  row('a');
  row('b');
  row('current');
  row('outside', root.replace('team', 'other'));
});
afterEach(async () => {
  await scope.dispose();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('selects only unambiguous inactive sessions in this workspace, never local folder links', async () => {
  row('dupe');
  row('dupe');
  nav
    .querySelector('.sections-container')!
    .insertAdjacentHTML(
      'beforeend',
      '<ul class="gv-local"><li class="conversation-container"><a class="list-item"></a></li></ul>',
    );
  begin();
  expect(nav.querySelectorAll(box)).toHaveLength(2);
  click(box, list.children[0]);
  click(run);
  expect(confirmDriver.details()).toEqual(['Topic a']);
  confirmDriver.pressEscape();
  await step();
  expect(opened).toEqual([]);
  click(exit);
  expect(nav.querySelector(box)).toBeNull();
  await scope.dispose();
  expect(nav.querySelector(select)).toBeNull();
});
it.each(['correct', 'wrong anchor', 'two items', 'disabled', 'reused button'])(
  'binds a lazily rendered menu to the exact selected row (%s)',
  async (variant) => {
    const first = list.children[0];
    const trigger = first.querySelector<HTMLElement>('md-icon-button')!;
    const menu = first.querySelector('md-menu')!;
    const holder = menu.parentElement!;
    const item = menu.firstElementChild!;
    menu.remove();
    item.remove();
    trigger.addEventListener('click', () => {
      setTimeout(() => holder.append(menu), 50);
      setTimeout(() => {
        if (variant === 'wrong anchor') menu.setAttribute('anchor', 'button-b');
        if (variant === 'two items') menu.append(item.cloneNode());
        if (variant === 'disabled') item.setAttribute('disabled', '');
        if (variant === 'reused button') {
          trigger.id = 'reused';
          menu.setAttribute('anchor', trigger.id);
        }
        menu.append(item);
      }, 225);
    });
    begin();
    click(box, first);
    click(run);
    accept();
    await step(200);
    expect(deleted).toEqual([]);
    await step(3000);
    expect(deleted).toEqual(variant === 'correct' ? ['a'] : []);
    expect(trigger.hasAttribute('data-gv-batch-target')).toBe(false);
  },
);

it('rejects ambiguous button ids even if each row has its own matching delete item', () => {
  const second = list.children[1];
  second.querySelector('md-icon-button')!.id = 'button-a';
  second.querySelector('md-menu')!.setAttribute('anchor', 'button-a');
  begin();
  expect(nav.querySelector(box)).toBeNull();
});

it('limits the selection and ignores scripted choices', async () => {
  for (let i = 0; i < MAX_BATCH_DELETE_COUNT; i++) row('extra' + i);
  begin();
  for (const input of nav.querySelectorAll<HTMLInputElement>(box)) input.click();
  expect(nav.querySelectorAll(box + ':checked')).toHaveLength(MAX_BATCH_DELETE_COUNT);
  vi.mocked(isUserEvent).mockReturnValue(false);
  click(run);
  if (confirmDriver.isOpen()) accept();
  await step(2000);
  expect(opened).toEqual([]);
});
it('never opens a second native menu until the first item has really left the list', async () => {
  waitForHost = true;
  choose();
  accept();
  await step(1200);
  expect(deleted).toEqual(['a']);
  expect(opened).toEqual(['a']);
  list.firstElementChild!.remove();
  await step(1800);
  expect(deleted).toEqual(['a', 'b']);
  list.firstElementChild!.remove();
  await step(1500);
  expect(nav.querySelector(box)).toBeNull();
  expect(list.childElementCount).toBe(2);
});
it.each(['anchor', 'title', 'identity', 'org', 'remount', 'disable', 'cancel', 'ambiguous'])(
  'stops on %s, including while waiting for native confirmation',
  async (reason) => {
    waitForHost = true;
    choose();
    if (reason === 'anchor') list.querySelector('md-menu')!.setAttribute('anchor', 'wrong');
    if (reason === 'title') list.querySelector('.conversation-title')!.textContent = 'Renamed';
    if (reason === 'identity') list.querySelector('a')!.href = root + '/r/session/reused';
    if (reason === 'ambiguous') row('a');
    if (['anchor', 'title', 'identity', 'ambiguous'].includes(reason)) {
      accept();
      await step(3000);
      expect(deleted).toEqual([]);
      return;
    }
    accept();
    await step(1100);
    expect(deleted).toEqual(['a']);
    if (reason === 'org') {
      history.pushState({}, '', start.replace('team', 'another'));
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
    if (reason === 'remount') list.replaceWith(list.cloneNode(true));
    if (reason === 'disable') await scope.dispose();
    if (reason === 'cancel') click(exit);
    list.firstElementChild?.remove();
    await step(2500);
    expect(deleted).toEqual(['a']);
    expect(opened).toEqual(['a']);
  },
);
it('stops the entire operation when native confirmation is dismissed or no receipt comes', async () => {
  waitForHost = true;
  choose();
  accept();
  await step(65000);
  expect(opened).toEqual(['a']);
  expect(deleted).toEqual(['a']);
  expect(nav.querySelector(box)).toBeNull();
});

const file = '.gv-enterprise-batch-file';
function selectForFiling() {
  const sidebar = nav.querySelector<HTMLElement>('.nav-panel')!;
  const onMove = vi.fn();
  const menu = enterpriseMoveMenu(
    enterpriseFolders(location.href)!.route.identity,
    'data-gv-test',
    {
      canFile: () => true,
      label: () => 'File selection',
      untitled: () => 'Untitled',
      onMove,
    },
  );
  scope.effect(() => () => menu.dispose(), 'test-menu');
  begin();
  click(box, list.children[0]);
  click(box, list.children[1]);
  menu.check(sidebar);
  menu.check(sidebar);
  expect(nav.querySelectorAll(file)).toHaveLength(1);
  vi.mocked(isUserEvent).mockReturnValue(false);
  click(file);
  expect(onMove).not.toHaveBeenCalled();
  vi.mocked(isUserEvent).mockReturnValue(true);
  click(file);
  expect(onMove).toHaveBeenCalledOnce();
  return onMove.mock.calls[0][0] as SiteMoveBatch;
}
it('files only the selected local sessions and leaves native menus closed', () => {
  const batch = selectForFiling();
  expect(batch.conversations.map((c) => [c.title, c.url])).toEqual(
    ['a', 'b'].map((id) => ['Topic ' + id, location.origin + root + '/r/session/' + id]),
  );
  expect(batch.current()).toBe(true);
  batch.finish();
  expect(batch.signal.aborted).toBe(true);
  expect(nav.querySelector(box)).toBeNull();
  expect(opened).toEqual([]);
});
it.each(['selection', 'path', 'trigger', 'labels', 'confirmation', 'row', 'teardown'])(
  'invalidates a pending filing on a change to %s',
  async (change) => {
    const batch = selectForFiling();
    const row = list.children[1];
    switch (change) {
      case 'selection':
        click(box, row);
        break;
      case 'path':
        history.replaceState({}, '', start.replace('team', 'other'));
        break;
      case 'trigger':
        row.querySelector('md-icon-button')!.id = 'replaced';
        break;
      case 'labels':
        row.querySelector('.conversation-title')!.textContent = 'New';
        break;
      case 'confirmation':
        click(run);
        break;
      case 'row':
        row.querySelector('a')!.href = root + '/r/session/recycled';
        break;
      case 'teardown':
        await scope.dispose();
        break;
    }
    expect(batch.current()).toBe(false);
    if (change === 'selection' || change === 'confirmation' || change === 'teardown')
      expect(batch.signal.aborted).toBe(true);
    if (change === 'selection') {
      batch.finish();
      expect(nav.querySelectorAll(box + ':checked')).toHaveLength(1);
    }
    expect(opened).toEqual([]);
  },
);
