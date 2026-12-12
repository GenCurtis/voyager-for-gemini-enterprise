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
