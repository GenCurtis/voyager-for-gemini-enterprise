// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/team/r/session/123" }
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { readComposer } from '@/core/services/composer';
import { parsePanelTabRequest } from '@/features/panel/tabRequests';
import { createPageUrl } from '@/features/plugins/local/authoring/skillLink';
import { installEnterpriseShadowDomSupport } from '@/pages/content/enterpriseShadowDom';
import { installNativeEditingMock } from '@/tests/nativeEditing';

import { FILL_POLL_MS } from '../fill';
import { startCreateMode } from '../index';
import { REPLY_CONTROL_CLASS } from '../replyControl';
import { RESCAN_DELAY_MS } from '../replyControls';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: () => true }));

const site = 'gemini-enterprise';
const home = '/u/1/us/home/cid/team';
const chat = home + '/r/session/123';
const request = 'Round my messages';
const start = { type: 'gv.create.start', request, structure: true };
let stop: (() => void) | undefined;
let restore: () => void;
let listener:
  | ((value: unknown, sender: unknown, reply: (result: unknown) => void) => void)
  | undefined;

function ask(message: object, enterprisePath = location.pathname) {
  const respond = vi.fn();
  listener?.(parsePanelTabRequest({ ...message, enterprisePath }), {}, respond);
  return respond;
}

function shadow(parent: ParentNode, tag: string) {
  const element = document.createElement(tag);
  parent.append(element);
  return element.attachShadow({ mode: 'open' });
}

function page() {
  const app = shadow(document.body, 'ucs-standalone-app');
  const nav = shadow(app, 'ucs-nav-panel');
  nav.innerHTML =
    '<div class="nav-panel collapsed"><a class="chat-button new-chat-button list-item">New chat</a></div>';
  const link = nav.querySelector('a')!;
  link.href = home + '?hl=en_US';
  const open = vi.fn((event: Event) => {
    event.preventDefault();
    history.pushState({}, '', link.href);
  });
  link.addEventListener('click', open);
  const bar = shadow(app, 'ucs-search-bar');
  const editor = shadow(bar, 'ucs-prosemirror-editor');
  editor.innerHTML =
    '<div class="ProseMirror" contenteditable="true"><p><br class="ProseMirror-trailingBreak"></p></div>';
  const field = editor.querySelector<HTMLElement>('.ProseMirror')!;
  field.getBoundingClientRect = () => new DOMRect(0, 0, 200, 30);
  const send = vi.fn();
  bar.appendChild(document.createElement('button')).addEventListener('click', send);

  // jsdom has no native selection inside a shadow tree. Keep actual editing ranges there.
  let range = document.createRange();
  const selection = document.getSelection()!;
  vi.spyOn(selection, 'rangeCount', 'get').mockReturnValue(1);
  vi.spyOn(selection, 'getRangeAt').mockImplementation(() => range);
  vi.spyOn(selection, 'removeAllRanges').mockImplementation(() => {});
  vi.spyOn(selection, 'addRange').mockImplementation((next) => {
    range = next;
  });
  Object.defineProperty(editor, 'getSelection', { value: () => selection });
  vi.spyOn(document, 'getSelection').mockReturnValue(selection);
  const review = vi.fn(() => true);
  stop = startCreateMode({ openReview: review });
  return { app, bar, editor, field, send, link, open, review };
}

beforeEach(() => {
  installEnterpriseShadowDomSupport();
  vi.useFakeTimers();
  history.replaceState({}, '', chat);
  restore = installNativeEditingMock();
  vi.mocked(chrome.storage.local.get).mockResolvedValue({} as never);
  vi.mocked(chrome.runtime.onMessage.addListener).mockImplementation((added) => {
    listener = added as typeof listener;
  });
});

afterEach(() => {
  stop?.();
  listener = undefined;
  restore();
  vi.restoreAllMocks();
  vi.useRealTimers();
  document.body.replaceChildren();
});

it('opens the native home for this account and organization and fills an unsent prompt with the contract', async () => {
  const { field, send, open } = page();
  const reply = ask(start);
  expect(open).toHaveBeenCalledTimes(1);
  expect(reply).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(5 * FILL_POLL_MS);
  expect(location.pathname).toBe(home);
  expect(location.search).toBe('?hl=en_US');
  expect(reply).toHaveBeenCalledWith({ ok: true });
  const text = readComposer(field);
  expect(text).toContain(createPageUrl(site));
  expect(text).toContain('https://vertexaisearch.cloud.google.com/*');
  expect(text).not.toContain(home);
  expect(text.endsWith(request)).toBe(true);
  expect(send).not.toHaveBeenCalled();
});

it('stays at home and accepts the verified empty ProseMirror placeholder', async () => {
  history.replaceState({}, '', home);
  const { field, open } = page();
  field.innerHTML =
    '<p><span class="placeholder ProseMirror-widget" contenteditable="false" aria-hidden="true">Ask a question</span><img class="ProseMirror-separator" alt=""><br class="ProseMirror-trailingBreak"></p>';
  const reply = ask(start);
  await vi.advanceTimersByTimeAsync(5 * FILL_POLL_MS);
  expect(reply).toHaveBeenCalledWith({ ok: true });
  expect(open).not.toHaveBeenCalled();
  expect(readComposer(field)).toContain(request);
});

it('refuses stale panel requests, occupied editors, uploads and links to another scope', () => {
  const { field, link, open, bar } = page();
  const refused = { ok: false, reason: 'unsupported' };
  expect(ask(start, '/u/2/us/home/cid/team')).toHaveBeenCalledWith(refused);
  field.innerHTML = '<p>do not lose me</p>';
  expect(ask(start)).toHaveBeenCalledWith({ ok: false, reason: 'busy' });
  field.innerHTML = '<p><img src="data:,x"></p>';
  expect(ask(start)).toHaveBeenCalledWith({ ok: false, reason: 'busy' });
  field.innerHTML = '<p></p>';
  const upload = bar.appendChild(document.createElement('progress'));
  expect(ask(start)).toHaveBeenCalledWith({ ok: false, reason: 'busy' });
  upload.remove();
  for (const href of [
    'https://example.org' + home,
    '/u/2/us/home/cid/team',
    '/u/1/us/home/cid/other',
  ]) {
    link.href = href;
    expect(ask(start)).toHaveBeenCalledWith(refused);
  }
  expect(open).not.toHaveBeenCalled();
  expect(field.innerHTML).toBe('<p></p>');
});

it('keeps the current chat when more than one visible composer is present', () => {
  const { app, field, open } = page();
  const bar = shadow(app, 'ucs-search-bar');
  const other = shadow(bar, 'ucs-prosemirror-editor').appendChild(
    field.cloneNode(true),
  ) as HTMLElement;
  other.getBoundingClientRect = field.getBoundingClientRect;
  expect(ask(start)).toHaveBeenCalledWith({ ok: false, reason: 'unsupported' });
  expect(open).not.toHaveBeenCalled();
});

it('keeps an uploaded attachment outside the editor in its original chat', async () => {
  const { bar, field, open } = page();
  const attachments = shadow(bar, 'file-preview');
  attachments.innerHTML = '<div data-composer-attachments><span>file</span></div>';
  expect(ask(start)).toHaveBeenCalledWith({ ok: false, reason: 'busy' });
  expect(open).not.toHaveBeenCalled();

  attachments.firstElementChild!.replaceChildren();
  const retry = ask(start);
  await vi.advanceTimersByTimeAsync(5 * FILL_POLL_MS);
  expect(retry).toHaveBeenCalledWith({ ok: true });
  expect(readComposer(field)).toContain(request);
});

it('refuses an attachment restored as the destination composer settles', async () => {
  const { bar, field, send } = page();
  const reply = ask(start);
  const file = bar.appendChild(document.createElement('input'));
  file.type = 'file';
  Object.defineProperty(file, 'files', { value: [new File(['draft'], 'draft.txt')] });
  await vi.advanceTimersByTimeAsync(5 * FILL_POLL_MS);
  expect(reply).toHaveBeenCalledWith({ ok: false, reason: 'busy' });
  expect(readComposer(field)).toBe('');
  expect(send).not.toHaveBeenCalled();
});

it('does not fill a different organization after native navigation', async () => {
  const { field } = page();
  const reply = ask(start);
  history.replaceState({}, '', '/u/1/us/home/cid/other');
  await vi.advanceTimersByTimeAsync(5 * FILL_POLL_MS);
  expect(reply).toHaveBeenCalledWith({ ok: false, reason: 'unsupported' });
  expect(readComposer(field)).toBe('');
});

it('reads a marked user turn through shadow roots and returns only the chosen current reply once', async () => {
  const { app, review } = page();
  const question = app.appendChild(document.createElement('div'));
  question.className = 'question-wrapper';
  const prompt = shadow(question, 'ucs-fast-markdown').appendChild(document.createElement('div'));
  prompt.className = 'markdown-document';
  const summary = shadow(app, 'ucs-summary');
  const markdown = shadow(shadow(summary, 'ucs-response-markdown'), 'ucs-fast-markdown');
  markdown.innerHTML = '<div class="markdown-document"><pre><code></code></pre></div>';
  const text = JSON.stringify({
    id: 'me.compact',
    name: 'Small',
    version: '1.0.0',
    description: 'Small text',
    author: 'me',
    category: 'readability',
    license: 'MIT',
    engine: '>=1.0.0',
    tier: 'declarative',
    matches: ['https://vertexaisearch.cloud.google.com/*'],
    contributes: { styles: [{ css: '.gv-plugin-compact{margin:0}' }] },
  });
  markdown.querySelector('code')!.textContent = text;
  const control = () =>
    markdown.querySelector('.' + REPLY_CONTROL_CLASS)?.shadowRoot?.querySelector('button');
  const pending = { type: 'gv.create.pending' };
  prompt.textContent = 'Ordinary question';
  await vi.advanceTimersByTimeAsync(RESCAN_DELAY_MS + 10);
  expect(control()).toBeFalsy();
  prompt.textContent = createPageUrl('gemini');
  await vi.advanceTimersByTimeAsync(RESCAN_DELAY_MS + 10);
  expect(control()).toBeFalsy();
  summary.host.setAttribute('hidden', '');
  prompt.textContent = createPageUrl(site);
  await vi.advanceTimersByTimeAsync(RESCAN_DELAY_MS + 10);
  expect(control()).toBeFalsy();
  summary.host.removeAttribute('hidden');
  await vi.advanceTimersByTimeAsync(RESCAN_DELAY_MS + 10);
  expect(control()).toBeTruthy();
  summary.host.setAttribute('inert', '');
  control()?.click();
  expect(review).not.toHaveBeenCalled();
  summary.host.removeAttribute('inert');
  control()?.click();
  expect(review).toHaveBeenCalledTimes(1);
  expect(ask(pending)).toHaveBeenCalledWith({ candidate: { text, siteId: site } });
  expect(ask(pending)).toHaveBeenCalledWith({ candidate: null });
  control()?.click();
  history.replaceState({}, '', '/u/1/us/home/cid/other/r/session/123');
  expect(ask(pending)).toHaveBeenCalledWith({ candidate: null });
  control()?.click();
  expect(review).toHaveBeenCalledTimes(2);
});
