// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/acme/r/session/one" }
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { ENTERPRISE_SITE_ID } from '@/core/services/enterpriseChatRoute';
import { isUserEvent } from '@/core/utils/userEvent';
import { requireBundledSiteAdapter } from '@/features/plugins/catalog/sites';
import { installEnterpriseShadowDomSupport } from '@/pages/content/enterpriseShadowDom';

import { siteFoldersFromData } from '../siteData';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn(() => true) }));
const path = location.pathname;
const site = requireBundledSiteAdapter(ENTERPRISE_SITE_ID);
const advance = () => vi.advanceTimersByTimeAsync(35);
beforeEach(() => {
  vi.useFakeTimers();
  installEnterpriseShadowDomSupport();
  vi.mocked(isUserEvent).mockReturnValue(true);
  history.replaceState(null, '', path);
});
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

function setup() {
  const root = document.body
    .appendChild(document.createElement('ucs-nav-panel'))
    .attachShadow({ mode: 'open' });
  root.innerHTML =
    '<div class="nav-panel"><div class="sections-container"><ul class="conversation-list"><li class="conversation-container"><a class="list-item" href="' +
    path +
    '?hl=en_US"><span class="conversation-title">Tyres</span></a><md-icon-button id="btn" data-aria-expanded="false" class="conversation-action-menu-button"></md-icon-button><md-menu anchor="btn"><md-menu-item class="delete-menu-item"></md-menu-item><md-menu-item class="rename-menu-item"></md-menu-item></md-menu></li></ul></div></div>';
  const row = root.querySelector('li')!;
  const button = root.querySelector<HTMLElement>('md-icon-button')!;
  const menu = root.querySelector('md-menu')!;
  const rename = menu.querySelector<HTMLElement>('.rename-menu-item')!;
  const remove = vi.fn();
  menu.querySelector<HTMLElement>('.delete-menu-item')!.onclick = remove;
  const toggle = (open: boolean) => {
    button.setAttribute('data-aria-expanded', String(open));
    menu.toggleAttribute('open', open);
  };
  button.onclick = () => {
    setTimeout(() => toggle(!menu.hasAttribute('open')), 10);
  };
  const title = row.querySelector('.conversation-title')!;
  const dialog = document.createElement('md-dialog');
  dialog.className = 'rename-dialog';
  dialog.innerHTML =
    '<md-outlined-text-field class="name-text"></md-outlined-text-field><md-text-button class="confirm-rename-button"></md-text-button>';
  const input = dialog
    .querySelector('.name-text')!
    .attachShadow({ mode: 'open' })
    .appendChild(document.createElement('input'));
  input.value = 'Tyres';
  const confirm = dialog.querySelector<HTMLElement>('.confirm-rename-button')!;
  const opened = vi.fn(() => {
    toggle(false);
    row.append(dialog);
    dialog.setAttribute('open', '');
  });
  rename.onclick = opened;
  const lifetime = new AbortController();
  const release = vi.fn();
  const reveal = vi.fn(() => release);
  const native = siteFoldersFromData(site)!.native.rename;
  expect(native).toBeTypeOf('function');
  const run = () =>
    native!('one', {
      sidebar: () => root.querySelector('.nav-panel'),
      signal: lifetime.signal,
      reveal,
    });
  return {
    run,
    menu,
    row,
    title,
    button,
    rename,
    remove,
    opened,
    dialog,
    confirm,
    input,
    lifetime,
    release,
    reveal,
  };
}

it.each(['click', 'keyboard'])(
  'restores the new host title only after a real %s confirmation, dismissal and matching row update',
  async (mode) => {
    const h = setup();
    const pending = h.run();
    await advance();
    expect(h.opened).toHaveBeenCalledOnce();
    expect(h.reveal).toHaveBeenCalledWith('one');
    expect(h.release).not.toHaveBeenCalled();
    h.input.value = 'Strategy';
    if (mode === 'click') h.confirm.click();
    else
      h.input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', composed: true, bubbles: true }),
      );
    h.dialog.remove();
    await advance();
    expect(h.release).not.toHaveBeenCalled();
    h.title.textContent = 'Strategy';
    await advance();
    expect(await pending).toBe('Strategy');
    expect(h.remove).not.toHaveBeenCalled();
    expect(h.release).toHaveBeenCalledOnce();
  },
);

it.each(['cancel', 'script', 'disable', 'scope', 'reused', 'timeout', 'unrelated'])(
  'keeps a custom title on %s',
  async (reason) => {
    const h = setup();
    const pending = h.run();
    await advance();
    expect(h.opened).toHaveBeenCalledOnce();
    h.input.value = 'New';
    if (reason === 'disable') h.lifetime.abort();
    if (reason === 'script') vi.mocked(isUserEvent).mockReturnValue(false);
    if (!['cancel', 'disable'].includes(reason)) h.confirm.click();
    if (reason === 'scope') history.replaceState(null, '', path.replace('acme', 'else'));
    if (reason === 'reused') h.row.querySelector('a')!.href = path + '2';
    if (reason !== 'disable') h.dialog.remove();
    if (reason !== 'timeout') h.title.textContent = reason === 'unrelated' ? 'Different' : 'New';
    await vi.advanceTimersByTimeAsync(7500);
    expect(await pending).toBeNull();
    expect(h.release).toHaveBeenCalledOnce();
    expect(h.remove).not.toHaveBeenCalled();
  },
);

it.each(['ambiguous', 'batch', 'foreign', 'wrong anchor', 'delete', 'moved', 'disabled'])(
  'never activates a menu command when the target is %s',
  async (reason) => {
    const h = setup();
    if (reason === 'ambiguous') h.row.after(h.row.cloneNode(true));
    if (reason === 'foreign') h.row.querySelector('a')!.href = path.replace('acme', 'else');
    if (reason === 'wrong anchor') h.menu.setAttribute('anchor', 'other');
    if (reason === 'delete') h.rename.classList.add('delete-menu-item');
    if (reason === 'batch') h.button.setAttribute('data-gv-batch-target', '');
    const pending = h.run();
    if (reason === 'moved') h.row.querySelector('a')!.href = path + '2';
    if (reason === 'disabled') h.lifetime.abort();
    await vi.advanceTimersByTimeAsync(5000);
    expect(await pending).toBeNull();
    expect(h.opened).not.toHaveBeenCalled();
    expect(h.remove).not.toHaveBeenCalled();
  },
);
