// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/2/eu/home/cid/demo" }
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { installEnterpriseShadowDomSupport } from '../../enterpriseShadowDom';
import { acquireSidebarHide } from '../index';

let panel: HTMLElement;
let button: HTMLButtonElement;
let stop: ReturnType<typeof acquireSidebarHide>;
beforeEach(() => {
  installEnterpriseShadowDomSupport();
  vi.useFakeTimers();
  const app = document.body
    .appendChild(document.createElement('ucs-standalone-app'))
    .attachShadow({ mode: 'open' });
  const nav = app
    .appendChild(document.createElement('ucs-nav-panel'))
    .attachShadow({ mode: 'open' });
  nav.innerHTML =
    '<div class="nav-panel collapsed"><md-icon-button class="nav-panel-menu-button-in-container"></md-icon-button><input></div>';
  panel = nav.querySelector('div')!;
  button = nav
    .querySelector('md-icon-button')!
    .attachShadow({ mode: 'open' })
    .appendChild(document.createElement('button'));
  for (const el of [panel, button])
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 44, 44));
  button.onclick = () => {
    panel.classList.toggle('collapsed');
  };
  stop = acquireSidebarHide('autoHide');
});
afterEach(async () => {
  await stop();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('opens with the native button, keeps a focused folder field visible, then collapses and cleans up', async () => {
  panel.dispatchEvent(new MouseEvent('mouseenter'));
  await vi.advanceTimersByTimeAsync(170);
  expect(panel.classList.contains('collapsed')).toBe(false);
  const field = panel.querySelector('input')!;
  field.focus();
  panel.dispatchEvent(new MouseEvent('mouseleave'));
  await vi.advanceTimersByTimeAsync(600);
  expect(panel.classList.contains('collapsed')).toBe(false);
  field.blur();
  panel.dispatchEvent(new MouseEvent('mouseleave'));
  await vi.advanceTimersByTimeAsync(450);
  expect(panel.classList.contains('collapsed')).toBe(true);
  await stop();
  panel.dispatchEvent(new MouseEvent('mouseleave'));
  await vi.advanceTimersByTimeAsync(1500);
  expect(panel.classList.contains('collapsed')).toBe(false);
});

it('keeps the native toggle usable without hover and removes full hide on expand or teardown', async () => {
  await stop();
  const root = button.getRootNode();
  const nav = panel.getRootNode();
  if (!(nav instanceof ShadowRoot)) throw new Error('Missing sidebar root');
  stop = acquireSidebarHide('fullHide');
  expect(nav.querySelector('style')).not.toBeNull();
  expect(document.documentElement.classList.contains('gv-sidebar-full-hide-collapsed')).toBe(false);
  button.click();
  await vi.advanceTimersByTimeAsync(10);
  expect(nav.querySelector('style')).toBeNull();
  button.click();
  await vi.advanceTimersByTimeAsync(510);
  expect(nav.querySelector('style')).not.toBeNull();
  expect(panel.style.width).toBe('');
  expect(button.getRootNode()).toBe(root);
  await stop();
  expect(nav.querySelector('style')).toBeNull();
  expect(panel.classList.contains('collapsed')).toBe(true);
});

it('releases the hidden rail when the native toggle becomes unavailable', async () => {
  const release = acquireSidebarHide('fullHide');
  const nav = panel.getRootNode();
  if (!(nav instanceof ShadowRoot)) throw new Error('Missing sidebar root');
  try {
    expect(nav.querySelector('style')).not.toBeNull();
    button.disabled = true;
    await vi.advanceTimersByTimeAsync(1000);
    expect(nav.querySelector('style')).toBeNull();
    expect(document.getElementById('gv-sidebar-edge-trigger')?.style.display).toBe('none');
  } finally {
    await release();
  }
});

it('never clicks a disabled control or an unrelated page after a delayed enter', async () => {
  button.disabled = true;
  const clicks = vi.spyOn(button, 'click');
  panel.dispatchEvent(new MouseEvent('mouseenter'));
  await vi.advanceTimersByTimeAsync(200);
  button.disabled = false;
  panel.dispatchEvent(new MouseEvent('mouseenter'));
  history.pushState(null, '', '/search');
  try {
    await vi.advanceTimersByTimeAsync(200);
    expect(clicks).not.toHaveBeenCalled();
  } finally {
    history.replaceState(null, '', '/u/2/eu/home/cid/demo');
  }
});
