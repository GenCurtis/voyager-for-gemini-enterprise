// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/demo/r/session/123" }
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { installEnterpriseShadowDomSupport } from '@/pages/content/enterpriseShadowDom';

import { requireBundledSiteAdapter } from '../../catalog/sites';
import { PluginScope } from '../../runtime/pluginScope';
import { claimComposerEnter } from '../../verbs/composerEnterOwner';
import { sendConversationKey, sendSiteOf, trackUserSends } from '../trackUserSends';

const site = sendSiteOf(requireBundledSiteAdapter('gemini-enterprise'))!;
const report = vi.fn();
let scope: PluginScope;
let field: Element;
let send: HTMLElement;
let icon: Element;
let form: HTMLFormElement;

beforeEach(() => {
  installEnterpriseShadowDomSupport();
  document.body.innerHTML = '<main></main><ucs-search-bar></ucs-search-bar>';
  const root = document.querySelector('ucs-search-bar')!.attachShadow({ mode: 'open' });
  root.innerHTML = `
    <form>
      <ucs-prosemirror-editor></ucs-prosemirror-editor>
      <md-filled-tonal-icon-button class="send-button submit"></md-filled-tonal-icon-button>
    </form>`;
  form = root.querySelector('form')!;
  const editor = root.querySelector('ucs-prosemirror-editor')!.attachShadow({ mode: 'open' });
  editor.innerHTML = '<div class="ProseMirror" contenteditable="true"><p>draft</p></div>';
  field = editor.firstElementChild!;
  send = root.querySelector<HTMLElement>('.send-button')!;
  const control = send.attachShadow({ mode: 'open' });
  control.innerHTML = '<button type="button"><span>send</span></button>';
  icon = control.querySelector('span')!;
  scope = new PluginScope();
  report.mockClear();
  trackUserSends(scope, site, report);
});

afterEach(async () => {
  await scope.dispose();
  history.replaceState(null, '', existing);
  document.body.replaceChildren();
});

const existing = location.pathname;
const home = existing.split('/r/session/')[0];
function navigate(path: string) {
  history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

it.each(['prompt first', 'route first', 'control last'])(
  'reports the first send once when the app assigns its session (%s)',
  async (order) => {
    navigate(home);
    const at = Date.now();
    click();
    submit();
    if (order !== 'control last') send.classList.replace('submit', 'stop');
    if (order === 'prompt first') await showTurn();
    expect(report).not.toHaveBeenCalled();
    navigate(existing);
    if (order !== 'prompt first') await showTurn();
    if (order === 'control last') {
      expect(report).not.toHaveBeenCalled();
      send.classList.replace('submit', 'stop');
    }
    await vi.waitFor(() => expect(report).toHaveBeenCalledTimes(1));
    const [sent] = report.mock.calls[0];
    expect(sent).toMatchObject({
      turnKey: 'sent',
      conversationKey: sendConversationKey(site, location.href),
    });
    expect(sent.at).toBeGreaterThanOrEqual(at);
    expect(sent.at).toBeLessThanOrEqual(Date.now());
  },
);

it.each([
  'other account',
  'other region',
  'other workspace',
  'other session',
  'history',
  'different prompt',
  'no generation',
  'second turn',
  'unkeyed turn',
  'replaced editor',
  'manual navigation',
  'inactive scope',
])('does not assign a home send to %s', async (reason) => {
  navigate(home);
  if (reason === 'history') {
    const a = document.body.appendChild(document.createElement('a'));
    a.href = existing;
  }
  click();
  if (reason === 'inactive scope') await scope.dispose();
  if (reason === 'other account') navigate(existing.replace('/u/1', '/u/2'));
  if (reason === 'other region') navigate(existing.replace('/us/', '/eu/'));
  if (reason === 'other workspace') navigate(existing.replace('/demo/', '/other/'));
  if (reason === 'other session') navigate(existing + '4');
  if (reason === 'manual navigation') {
    const a = document.body.appendChild(document.createElement('a'));
    a.href = existing;
    a.addEventListener('click', (e) => e.preventDefault());
    a.click();
  }
  if (reason === 'replaced editor') document.querySelector('ucs-search-bar')!.remove();
  navigate(existing);
  if (reason === 'second turn') await showTurn('another message');
  if (reason === 'unkeyed turn') {
    document.querySelector('main')!.innerHTML = '<div class="question-wrapper">loading</div>';
  }
  if (reason !== 'no generation') send.classList.replace('submit', 'stop');
  await showTurn(reason === 'different prompt' ? 'not the draft' : 'draft');
  await Promise.resolve();
  expect(report).not.toHaveBeenCalled();
});

function enter(options: KeyboardEventInit = {}) {
  field.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true, ...options }),
  );
}

it.each(['ucs-standalone-app', 'unrelated-surface'])(
  'checks the replacement search bar under %s when leaving the landing view',
  async (tag) => {
    navigate(home);
    const landing = document.body.appendChild(document.createElement('ucs-chat-landing'));
    landing.attachShadow({ mode: 'open' }).append(document.querySelector('ucs-search-bar')!);
    click();
    landing.remove();
    await Promise.resolve();
    navigate(existing);
    const shell = document.body
      .appendChild(document.createElement(tag))
      .attachShadow({ mode: 'open' });
    const surface = shell
      .appendChild(document.createElement('ucs-search-bar'))
      .attachShadow({ mode: 'open' });
    surface.innerHTML =
      '<md-filled-tonal-icon-button class="send-button stop"></md-filled-tonal-icon-button>';
    await showTurn();
    expect(report).toHaveBeenCalledTimes(tag === 'ucs-standalone-app' ? 1 : 0);
  },
);

function click() {
  icon.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
}

function submit() {
  form.dispatchEvent(new Event('submit', { bubbles: true, composed: true }));
}

async function showTurn(text = 'draft') {
  const turn = document.createElement('div');
  turn.dataset.turnId = 'sent';
  turn.innerHTML =
    '<div class="question-wrapper"><span>chevron_left</span><ucs-fast-markdown></ucs-fast-markdown></div>';
  const body = turn.querySelector('ucs-fast-markdown')!.attachShadow({ mode: 'open' });
  body.innerHTML = '<div class="markdown-document"></div>';
  body.firstElementChild!.textContent = text;
  document.querySelector('main')!.append(turn);
  await Promise.resolve();
}

it.each([
  ['Enter', () => enter()],
  ['icon click', click],
  ['form submit', submit],
  [
    'Enter then click and submit',
    () => {
      enter();
      click();
      submit();
    },
  ],
] as const)(
  'records one Enterprise send from %s across nested shadow roots',
  async (_name, dispatch) => {
    dispatch();
    await showTurn();
    expect(report).toHaveBeenCalledExactlyOnceWith({
      conversationKey: sendConversationKey(site, location.href),
      turnKey: 'sent',
      at: expect.any(Number),
    });
  },
);

it.each(['stop', 'disabled', 'aria-disabled', 'inner button disabled'])(
  'does not start tracking a send while the control is %s',
  async (state) => {
    if (state === 'stop') send.classList.replace('submit', 'stop');
    else if (state === 'inner button disabled') icon.closest('button')!.disabled = true;
    else send.setAttribute(state, 'true');
    enter();
    click();
    await showTurn();
    expect(report).not.toHaveBeenCalled();
  },
);

it('uses a shortcut-generated click when the shortcut owns Enter', async () => {
  const release = claimComposerEnter(document);
  try {
    enter({ ctrlKey: true });
    send.click();
    await showTurn();
    expect(report).toHaveBeenCalledTimes(1);
  } finally {
    release();
  }
});

it('ignores line breaks, IME confirmation and Enter owned by the send shortcut', async () => {
  enter({ shiftKey: true });
  enter({ isComposing: true });
  enter({ keyCode: 229 });
  const release = claimComposerEnter(document);
  try {
    enter();
    await showTurn();
    expect(report).not.toHaveBeenCalled();
  } finally {
    release();
  }
});

it('does not timestamp a different prompt that appeared after the click', async () => {
  click();
  await showTurn('an older message');
  expect(report).not.toHaveBeenCalled();
});
