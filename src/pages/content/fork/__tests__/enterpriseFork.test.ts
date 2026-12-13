// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/demo/r/session/one" }
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { isUserEvent } from '@/core/utils/userEvent';
import { PluginScope } from '@/features/plugins/runtime/pluginScope';
import { BuiltinPluginSource } from '@/features/plugins/sources/BuiltinPluginSource';
import { confirmDriver } from '@/tests/confirmDriver';

import { readEnterpriseDialogue } from '../../enterpriseDialogue';
import { installEnterpriseShadowDomSupport } from '../../enterpriseShadowDom';
import { requestEnterpriseSession } from '../../export/sites/enterpriseSessionBridgeClient';
import { activateEnterpriseFork } from '../enterpriseFork';

// jsdom has no editing command for a shadow-root selection. Exercise the real fill lifecycle.
vi.mock('@/core/services/composer', async (original) => ({
  ...(await original<typeof import('@/core/services/composer')>()),
  insertIntoComposer: (target: HTMLElement, text: string) => {
    target.textContent = text;
    return true;
  },
}));
vi.mock('../../export/sites/enterpriseSessionBridgeClient', () => ({
  requestEnterpriseSession: vi.fn(),
}));
vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn(() => true) }));

const initial = location.href;
const home = location.pathname.split('/r/session')[0];
const route = location.pathname;
const body = (turnId: string, question: string, text: string) => ({
  turnId,
  query: { text: question },
  detailedAnswer: { replies: [{ groundedContent: { content: { text } } }] },
});
const historyTurns = () => [
  body('start', 'Earlier question', 'Earlier answer'),
  body('middle', 'Fork me', 'Excluded answer'),
  body('end', 'Excluded question', 'Last'),
];
const capture = (turns: unknown[] = historyTurns()) => ({
  pathname: route,
  session: { name: 'sessions/one', turns },
});
let scope: PluginScope;
let app: ShadowRoot;
let field: HTMLElement;
let footer: ShadowRoot;
let clicked = 0;
function shadow(parent: ParentNode, host: string, html = '') {
  const node = parent.appendChild(document.createElement(host));
  const root = node.attachShadow({ mode: 'open' });
  root.innerHTML = html;
  return root;
}
function button() {
  return footer.querySelector<HTMLButtonElement>('.gv-enterprise-fork')!;
}
const tick = () => vi.advanceTimersByTimeAsync(1);

beforeEach(() => {
  vi.useFakeTimers();
  history.replaceState({}, '', initial);
  vi.mocked(requestEnterpriseSession).mockReset().mockResolvedValue(capture());
  vi.mocked(isUserEvent).mockReset().mockReturnValue(true);
  installEnterpriseShadowDomSupport();
  scope = new PluginScope();
  clicked = 0;
  app = shadow(document.body, 'ucs-standalone-app');
  const nav = shadow(
    app,
    'ucs-nav-panel',
    '<div class="nav-panel"><a href="' + home + '" class="new-chat-button">New</a></div>',
  );
  nav.querySelector('a')!.onclick = (e) => {
    e.preventDefault();
    clicked++;
    history.pushState({}, '', home);
  };
  const row = app.appendChild(document.createElement('div'));
  row.className = 'turn';
  row.dataset.turnId = 'middle';
  row.innerHTML = '<div class="question-wrapper">Fork me</div>';
  const summary = shadow(row, 'ucs-summary');
  shadow(
    shadow(summary, 'ucs-response-markdown'),
    'ucs-fast-markdown',
    '<div class="markdown-document">Excluded answer</div>',
  );
  footer = shadow(
    summary,
    'ucs-answer-footer',
    '<div class="utility-buttons more-options-button"><span class="gv-enterprise-turn-info">Model</span></div>',
  );
  field = shadow(
    shadow(app, 'ucs-search-bar'),
    'ucs-prosemirror-editor',
    '<div class="ProseMirror" contenteditable="true"><p><br></p></div>',
  ).firstElementChild as HTMLElement;
  field.getBoundingClientRect = () => new DOMRect(0, 0, 200, 30);
});
afterEach(async () => {
  await scope.dispose();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('collects only through a matching question and reads a complete transcript for manual sync', async () => {
  const signal = scope.signal;
  const prefix = await readEnterpriseDialogue(signal, 'middle');
  expect(prefix?.map((t) => t.user)).toEqual(['Earlier question', 'Fork me']);
  expect(prefix?.at(-1)?.assistant).toBeUndefined();
  expect((await readEnterpriseDialogue(signal))?.map((t) => t.assistant)).toEqual([
    'Earlier answer',
    'Excluded answer',
    'Last',
  ]);
  expect(await readEnterpriseDialogue(signal, 'missing')).toBeNull();
});

it('never silently shortens missing, duplicated, unsupported, streaming or withdrawn history', async () => {
  const read = () => readEnterpriseDialogue(scope.signal, 'middle');
  for (const turns of [
    [body('start', 'missing answer', ''), ...historyTurns().slice(1)],
    [body('middle', 'conflict', 'stale'), ...historyTurns()],
    [
      { ...historyTurns()[0], query: { parts: [{ fileData: { displayName: 'photo.png' } }] } },
      ...historyTurns().slice(1),
    ],
    [{ ...historyTurns()[0], query: { parts: [{ inlineData: {} }] } }, ...historyTurns().slice(1)],
  ]) {
    vi.mocked(requestEnterpriseSession).mockResolvedValueOnce(capture(turns));
    expect(await read()).toBeNull();
  }
  const stop = app.appendChild(document.createElement('button'));
  stop.className = 'send-button stop';
  expect(await read()).toBeNull();
  stop.remove();
  app
    .querySelector('ucs-summary')!
    .shadowRoot!.appendChild(document.createElement('ucs-banned-answer'));
  expect(await read()).toBeNull();
});

it('requires a real click and choice, refuses a busy composer and removes controls on disable', async () => {
  const manifests = await new BuiltinPluginSource().list();
  expect(manifests.some((m) => m.id === 'voyager.gemini-enterprise-fork')).toBe(true);
  activateEnterpriseFork(scope);
  expect(button().nextElementSibling?.className).toBe('gv-enterprise-turn-info');
  vi.mocked(isUserEvent).mockReturnValueOnce(false);
  button().click();
  expect(confirmDriver.isOpen()).toBe(false);
  button().click();
  expect(confirmDriver.isOpen()).toBe(true);
  confirmDriver.pressEscape();
  await tick();
  expect(requestEnterpriseSession).not.toHaveBeenCalled();
  button().click();
  field.innerHTML = '<p>Keep my draft</p>';
  confirmDriver.answer(confirmDriver.labels().at(-1)!);
  await tick();
  expect(clicked).toBe(0);
  expect(field.textContent).toBe('Keep my draft');
  await scope.dispose();
  expect(button()).toBeNull();
});
it.each(['organization', 'disable', 'draft'])(
  'abandons a pending read on %s before navigation',
  async (reason) => {
    activateEnterpriseFork(scope);
    let finish!: (value: ReturnType<typeof capture>) => void;
    vi.mocked(requestEnterpriseSession).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    button().click();
    confirmDriver.answer(confirmDriver.labels().at(-1)!);
    await tick();
    expect(requestEnterpriseSession).toHaveBeenCalledTimes(1);
    if (reason === 'organization') {
      history.pushState({}, '', route.replace('demo', 'neworg'));
      window.dispatchEvent(new PopStateEvent('popstate'));
    } else if (reason === 'disable') await scope.dispose();
    else field.textContent = 'Keep this';
    finish(capture());
    await tick();
    expect(clicked).toBe(0);
    if (reason !== 'draft') expect(button()).toBeNull();
    expect(field.textContent).toBe(reason === 'draft' ? 'Keep this' : '');
  },
);

it('a newer local update wins over a slow read, uses the host link and cancels a detached unlink prompt', async () => {
  const local: { get: (key: string) => Promise<Record<string, unknown>> } = chrome.storage.local;
  let finish!: (items: Record<string, unknown>) => void;
  const key = 'gvForkNodes:gemini-enterprise:' + encodeURIComponent(home);
  const link = {
    parent: route,
    sourceTurn: 'middle',
    child: home + '/r/session/next',
    firstTurn: 'child',
  };
  const panel = app.querySelector('ucs-nav-panel')!.shadowRoot!.querySelector('.nav-panel')!;
  panel.insertAdjacentHTML(
    'beforeend',
    '<div class="sections-container"><ul class="conversation-list"><li><a class="list-item" href="' +
      link.child +
      '">Open</a></li></ul></div>',
  );
  const native = panel.querySelector<HTMLAnchorElement>('a.list-item')!;
  const called = vi.fn((e: Event) => e.preventDefault());
  native.addEventListener('click', called);
  vi.spyOn(local, 'get').mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  activateEnterpriseFork(scope);
  const onChange = vi.mocked(chrome.storage.onChanged.addListener).mock.calls.at(-1)![0];
  onChange({ [key]: { newValue: [link] } }, 'local');
  finish({ [key]: [] });
  await tick();
  const open = footer.querySelector<HTMLButtonElement>('.gv-enterprise-branch-open')!;
  open.click();
  expect(called).toHaveBeenCalledOnce();
  expect(location.href).toBe(initial);
  footer.querySelector<HTMLButtonElement>('.gv-enterprise-branch-remove')!.click();
  expect(confirmDriver.isOpen()).toBe(true);
  onChange({ [key]: { newValue: [] } }, 'local');
  await tick();
  expect(confirmDriver.isOpen()).toBe(false);
  expect(open.isConnected).toBe(false);
  open.click();
  expect(called).toHaveBeenCalledOnce();
  await scope.dispose();
  expect(chrome.storage.onChanged.removeListener).toHaveBeenCalledWith(onChange);
});

it('requests only the native new chat link and stops before sending', async () => {
  activateEnterpriseFork(scope);
  button().click();
  confirmDriver.answer(confirmDriver.labels().at(-1)!);
  await tick();
  expect(clicked).toBe(1);
  expect(location.pathname).toBe(home);
  await scope.dispose();
  await vi.advanceTimersByTimeAsync(2000);
  expect(field.textContent).toBe('');
});

it('refuses a stale capture whose question no longer matches the visible turn', async () => {
  const stale = historyTurns();
  stale[1] = body('middle', 'Different version', 'Reply');
  vi.mocked(requestEnterpriseSession).mockResolvedValue(capture(stale));
  expect(await readEnterpriseDialogue(scope.signal, 'middle')).toBeNull();
});

it.each(['matches', 'changed', 'different workspace', 'disabled', 'expired', 'revisit'])(
  'only associates an explicitly submitted fork with its confirmed first turn (%s)',
  async (scenario) => {
    const sent = vi.mocked(chrome.runtime.sendMessage);
    sent.mockClear();
    const commands = () =>
      sent.mock.calls
        .map(([message]): unknown => message)
        .filter(
          (m) => m && typeof m === 'object' && 'type' in m && m.type === 'gv.fork.enterprise',
        );
    const bar = app.querySelector('ucs-search-bar')!.shadowRoot!;
    const submit = bar.appendChild(document.createElement('button'));
    submit.className = 'send-button submit';
    activateEnterpriseFork(scope);
    button().click();
    confirmDriver.answer(confirmDriver.labels().at(-1)!);
    await tick();
    app.querySelector('.turn')!.remove();
    await vi.advanceTimersByTimeAsync(800);
    expect(field.textContent).toContain('Fork me');
    expect(commands()).toEqual([]);
    if (scenario === 'disabled') await scope.dispose();
    if (scenario === 'expired') await vi.advanceTimersByTimeAsync(121_000);
    if (scenario === 'changed') field.textContent = 'Unrelated question';
    if (scenario === 'revisit') {
      history.pushState({}, '', route);
      window.dispatchEvent(new PopStateEvent('popstate'));
      history.pushState({}, '', home);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
    field.append(' Next question');
    const prompt = field.textContent;
    submit.click();
    const next =
      (scenario === 'different workspace' ? home.replace('demo', 'alt') : home) +
      '/r/session/second';
    history.pushState({}, '', next);
    window.dispatchEvent(new PopStateEvent('popstate'));
    const row = app.appendChild(document.createElement('div'));
    row.className = 'turn';
    row.dataset.turnId = 'turn:second';
    row.innerHTML = '<div class="question-wrapper"></div>';
    row.firstElementChild!.textContent = prompt;
    await tick();
    expect(commands()).toEqual([]);
    submit.className = 'send-button stop';
    await tick();
    expect(commands()).toEqual(
      scenario === 'matches'
        ? [
            {
              type: 'gv.fork.enterprise',
              payload: {
                op: 'link',
                link: {
                  parent: route,
                  sourceTurn: 'middle',
                  child: next,
                  firstTurn: 'turn:second',
                },
              },
            },
          ]
        : [],
    );
  },
);
