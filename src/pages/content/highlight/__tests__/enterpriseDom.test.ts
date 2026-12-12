// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/demo/r/session/123?hl=en_US" }
import { afterEach, beforeEach, expect, it } from 'vitest';

import { enterpriseHighlightScope } from '@/core/services/enterpriseHighlightScope';
import { getHighlightAccountHash } from '@/core/services/highlightAnnotationData';

import { installEnterpriseShadowDomSupport } from '../../enterpriseShadowDom';
import { HighlightMarks } from '../HighlightMarks';
import { buildHighlightAnchor } from '../anchor';
import { collectHighlightTurns, findHighlightTurn, getHighlightSelectionContext } from '../dom';
import { EnterpriseHighlightDom } from '../enterpriseDom';
import { makeRecord, selectText } from './fixtures';

const path = '/u/1/us/home/cid/demo/r/session/123';
const conversationId = `gemini-enterprise:conv:${path}`;
let conversation: ShadowRoot;

function shadow(parent: ParentNode, tag: string) {
  const host = document.createElement(tag);
  parent.append(host);
  return host.attachShadow({ mode: 'open' });
}

function turn(id = 't-1') {
  const wrapper = conversation.appendChild(document.createElement('div'));
  wrapper.className = 'turn';
  wrapper.dataset.turnId = id;
  const user = wrapper.appendChild(document.createElement('div'));
  user.className = 'question-wrapper';
  const question = shadow(user, 'ucs-fast-markdown');
  question.innerHTML = '<div class="markdown-document"><p>Question</p></div>';
  const summary = shadow(wrapper, 'ucs-summary');
  const stream = summary.appendChild(document.createElement('ucs-text-streamer'));
  const response = shadow(stream, 'ucs-response-markdown');
  const markdown = shadow(response, 'ucs-fast-markdown');
  markdown.innerHTML =
    '<div><div class="markdown-document"><p>Alpha <strong>target</strong> Omega</p></div></div>';
  const root = markdown.querySelector<HTMLElement>('.markdown-document')!;
  const select = () => selectText(root.querySelector('strong')!, 'target');
  const footer = shadow(summary, 'ucs-answer-footer');
  footer.innerHTML = '<div class="utility-buttons more-options-button"></div>';
  return { wrapper, user, question, summary, markdown, root, select, footer };
}

beforeEach(() => {
  installEnterpriseShadowDomSupport();
  history.replaceState(null, '', `${path}?hl=en_US#section`);
  const app = shadow(document.body, 'ucs-standalone-app');
  conversation = shadow(shadow(app, 'ucs-results'), 'ucs-conversation');
});

afterEach(() => {
  document.body.replaceChildren();
});

it('anchors only the completed reply in the native turn, without leaking query or fragment', () => {
  const { user, question, root, select, summary, footer } = turn();
  const selected = getHighlightSelectionContext(select());
  expect(selected?.conversationId).toBe(conversationId);
  expect(selected?.conversationUrl).toBe(location.origin + path);
  expect(selected?.turnId).toBe('t-1');
  expect(selected?.assistantRoot).toBe(root);
  expect(findHighlightTurn('t-1')?.userElement).toBe(user);
  expect(user.hasAttribute('data-turn-id')).toBe(false);
  expect(
    getHighlightSelectionContext(selectText(question.querySelector('p')!, 'Question')),
  ).toBeNull();
  footer.host.remove();
  expect(getHighlightSelectionContext(select())).toBeNull();
  summary.append(footer.host);
  footer.host.setAttribute('hidden', '');
  expect(getHighlightSelectionContext(select())).toBeNull();
  footer.host.removeAttribute('hidden');
  summary.append(document.createElement('ucs-banned-answer'));
  expect(getHighlightSelectionContext(select())).toBeNull();
});

it('rejects selection of the generating turn while its old footer is still mounted', () => {
  const first = turn('first');
  const last = turn('last');
  const bar = shadow(document.body, 'ucs-search-bar');
  bar.innerHTML = '<button class="send-button stop"></button>';
  expect(getHighlightSelectionContext(last.select())).toBeNull();
  expect(getHighlightSelectionContext(first.select())?.turnId).toBe('first');
  bar.firstElementChild!.className = 'send-button submit';
  expect(getHighlightSelectionContext(last.select())?.turnId).toBe('last');
});

it('refuses duplicate turn IDs, multiple answer roots and missing native IDs', () => {
  const a = turn();
  const duplicate = turn();
  expect(getHighlightSelectionContext(a.select())).toBeNull();
  duplicate.wrapper.remove();
  expect(collectHighlightTurns()).toHaveLength(1);
  const extra = a.root.cloneNode(true);
  a.markdown.append(extra);
  expect(getHighlightSelectionContext(a.select())).toBeNull();
  a.markdown.replaceChildren(a.root);
  a.wrapper.removeAttribute('data-turn-id');
  expect(collectHighlightTurns()).toHaveLength(0);
  a.wrapper.dataset.turnId = 't-2';
  expect(getHighlightSelectionContext(a.select())?.turnId).toBe('t-2');
});

it('refuses selections spanning a formula or controls and preserves their original DOM', () => {
  const { root } = turn();
  const p = root.querySelector('p')!;
  const range = document.createRange();
  for (const html of [
    '<span data-latex="x">x</span>',
    '<button>Menu</button>',
    '<a href="/">Link</a>',
  ]) {
    p.innerHTML = `Before ${html} after`;
    range.selectNodeContents(p);
    expect(getHighlightSelectionContext(range)).toBeNull();
  }
  p.innerHTML = '<span data-markdown-start-index="8">plain</span>';
  range.selectNodeContents(p);
  expect(getHighlightSelectionContext(range)?.assistantRoot).toBe(root);
});

function saved(root: HTMLElement, range: Range) {
  const anchor = buildHighlightAnchor(root, range)!;
  return makeRecord(anchor, {
    platform: 'gemini-enterprise',
    accountHash: getHighlightAccountHash(enterpriseHighlightScope(location.href)!),
    conversationId,
    conversationUrl: location.origin + path,
    turnId: 't-1',
    note: 'private note',
  });
}

it('removes stale marks on a recycled virtual row and restores only their unique original turn', () => {
  const a = turn();
  const record = saved(a.root, a.select());
  const view = new HighlightMarks();
  const records = new Map([[record.id, record]]);
  const render = () => view.render(records);
  const original = a.root.innerHTML;
  render();
  expect(a.root.querySelector('mark')?.textContent).toBe('target');
  expect(a.root.innerHTML).not.toContain(record.note);
  a.wrapper.dataset.turnId = 'other';
  render();
  expect(a.root.innerHTML).toBe(original);
  const b = turn();
  render();
  expect(b.root.querySelector('mark')?.textContent).toBe('target');
  a.wrapper.dataset.turnId = 't-1';
  render();
  expect(b.root.innerHTML).toBe(original);
  a.wrapper.remove();
  render();
  expect(b.root.querySelector('mark')?.textContent).toBe('target');
  history.replaceState(null, '', path.replace('demo', 'other'));
  render();
  expect(b.root.innerHTML).toBe(original);
});

it('keeps the previous session out of an SPA switch even if the new URL has the same bare ID', () => {
  const previous = turn();
  const dom = new EnterpriseHighlightDom();
  const observer = new MutationObserver(() => {});
  observer.observe(document.body, { childList: true, subtree: true });
  try {
    expect(getHighlightSelectionContext(previous.select(), dom)?.turnId).toBe('t-1');
    history.replaceState(null, '', path.replace('demo', 'other'));
    expect(getHighlightSelectionContext(previous.select(), dom)).toBeNull();
    previous.wrapper.remove();
    conversation = shadow(document.body, 'ucs-conversation');
    const next = turn('t-2');
    dom.recordInsertions(observer.takeRecords());
    expect(getHighlightSelectionContext(next.select(), dom)?.conversationId).toBe(
      conversationId.replace('demo', 'other'),
    );
    conversation.host.setAttribute('hidden', '');
    expect(getHighlightSelectionContext(next.select(), dom)).toBeNull();
  } finally {
    observer.disconnect();
  }
});

it('does not expose an unrelated account, different session or unsupported restored anchor', () => {
  const { root, select } = turn();
  const record = saved(root, select());
  const view = new HighlightMarks();
  const render = (changes: Partial<typeof record>) =>
    view.render(new Map([[record.id, { ...record, ...changes }]]));
  render({});
  expect(root.querySelector('mark')).not.toBeNull();
  render({ accountHash: 'account-hash' });
  expect(root.querySelector('mark')).toBeNull();
  render({ conversationUrl: record.conversationUrl.replace('/us/', '/eu/') });
  expect(root.querySelector('mark')).toBeNull();
  root.innerHTML = '<p>Alpha <a href="/">target</a> Omega</p>';
  render({});
  expect(root.querySelector('mark')).toBeNull();
});

it('rejects a stale click before the scheduled render when a visible row or quote moves', () => {
  const { wrapper, root, select } = turn();
  const record = saved(root, select());
  const view = new HighlightMarks(new EnterpriseHighlightDom());
  const records = new Map([[record.id, record]]);
  view.render(records);
  const mark = root.querySelector('mark')!;
  expect(view.owns(mark, record)).toBe(true);
  wrapper.dataset.turnId = 'other';
  expect(view.owns(mark, record)).toBe(false);
  wrapper.dataset.turnId = 't-1';
  const duplicate = turn();
  expect(view.owns(mark, record)).toBe(false);
  duplicate.wrapper.remove();
  // Same turn, unchanged text, but the page recycled the mark onto a different occurrence.
  const p = root.querySelector('p')!;
  p.innerHTML = 'Alpha target Omega. Another ';
  p.append(mark, ' later.');
  expect(view.owns(mark, record)).toBe(false);
  view.render(records);
  const moved = root.querySelector('mark')!;
  expect(view.owns(moved, record)).toBe(true);
  expect(moved.previousSibling?.textContent).toBe('Alpha ');
  history.replaceState(null, '', path.replace('demo', 'second'));
  expect(view.owns(moved, record)).toBe(false);
});

it('indexes the Markdown fix as text while keeping private UI out of anchor context', () => {
  const { root } = turn();
  root.innerHTML =
    '<p><button>Private button label</button><span class="gv-enterprise-markdown-fix">target</span> Omega</p>';
  const record = saved(root, selectText(root.querySelector('span')!, 'target'));
  expect(record.anchor?.quote).toEqual({ prefix: '', exact: 'target', suffix: ' Omega' });
  const view = new HighlightMarks();
  const records = new Map([[record.id, record]]);
  view.render(records);
  expect(root.querySelector('mark')?.textContent).toBe('target');
  root.innerHTML = '<p>target Omega</p>';
  view.render(records);
  expect(root.querySelector('mark')?.textContent).toBe('target');
  view.clear();
  expect(root.innerHTML).toBe('<p>target Omega</p>');
});
