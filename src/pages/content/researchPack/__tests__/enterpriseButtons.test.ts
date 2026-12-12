// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/demo/r/session/123?hl=en_US" }
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { isUserEvent } from '@/core/utils/userEvent';

import { installEnterpriseShadowDomSupport } from '../../enterpriseShadowDom';
import { createEnterpriseButtons } from '../enterpriseButtons';
import { ADD_BUTTON_CLASS } from '../turnButtons';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn(() => true) }));

const url = location.href;
const onAdd = vi.fn();
const options = { label: 'Add to research pack', onAdd };
let conversation: ShadowRoot;
let buttons: ReturnType<typeof createEnterpriseButtons>;
let selected: Range[];

function shadow(parent: ParentNode, tag: string) {
  const host = document.createElement(tag);
  parent.append(host);
  return host.attachShadow({ mode: 'open' });
}

function turn(id = 'turn-1') {
  const row = conversation.appendChild(document.createElement('div'));
  row.className = 'turn';
  row.dataset.turnId = id;
  row.innerHTML = '<div class="question-wrapper">Question</div>';
  const summary = shadow(row, 'ucs-summary');
  const stream = summary.appendChild(document.createElement('ucs-text-streamer'));
  const response = shadow(stream, 'ucs-response-markdown');
  const markdown = shadow(response, 'ucs-fast-markdown');
  markdown.innerHTML =
    '<div class="markdown-document"><p>Alpha <a href="https://example.org">Source</a> Omega</p><ucs-citation-chips>1</ucs-citation-chips></div>';
  const root = markdown.querySelector<HTMLElement>('.markdown-document')!;
  const footer = shadow(summary, 'ucs-answer-footer');
  footer.innerHTML =
    '<div class="utility-buttons more-options-button"><button>More</button><span class="gv-enterprise-turn-info">Model</span></div>';
  const actions = footer.firstElementChild!;
  const button = () => actions.querySelector<HTMLButtonElement>('.' + ADD_BUTTON_CLASS);
  return { row, summary, root, footer, actions, button };
}

function select(node: Node): Range {
  const range = document.createRange();
  range.selectNodeContents(node);
  return range;
}

function press(button: HTMLButtonElement) {
  button.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
}

beforeEach(() => {
  installEnterpriseShadowDomSupport();
  history.replaceState(null, '', url);
  conversation = shadow(shadow(document.body, 'ucs-standalone-app'), 'ucs-conversation');
  options.label = 'Add to research pack';
  selected = [];
  Object.defineProperty(window.getSelection()!, 'getComposedRanges', {
    configurable: true,
    value: () => selected,
  });
});

function start() {
  buttons = createEnterpriseButtons(options);
  buttons.refresh();
}

afterEach(() => {
  buttons?.destroy();
  vi.restoreAllMocks();
  Reflect.deleteProperty(window.getSelection()!, 'getComposedRanges');
  document.body.replaceChildren();
  vi.clearAllMocks();
});

it('mounts one accessible button before turn metadata and cleans up labels, handlers and shadow styles', () => {
  const answer = turn();
  start();
  const button = answer.button()!;
  expect(button).toBeTruthy();
  expect(button.nextElementSibling?.textContent).toBe('Model');
  expect(button.getAttribute('aria-label')).toBe(options.label);
  expect(answer.footer.querySelector('style')).toBeTruthy();
  options.label = 'Collect';
  buttons.refresh();
  expect(answer.button()).toBe(button);
  expect(answer.actions.querySelectorAll('button')).toHaveLength(2);
  expect(button.title).toBe('Collect');
  vi.mocked(isUserEvent).mockReturnValueOnce(false);
  button.click();
  expect(onAdd).not.toHaveBeenCalled();
  button.click();
  expect(onAdd).toHaveBeenCalledWith(answer.summary.host, '', button);
  buttons.destroy();
  buttons.refresh();
  button.click();
  expect(onAdd).toHaveBeenCalledTimes(1);
  expect(answer.actions.textContent).toBe('MoreModel');
  expect(answer.button()).toBeNull();
  expect(answer.footer.querySelector('style')).toBeNull();
});

it('preserves a composed selection with a link through the press and supplies its exact range', () => {
  const answer = turn();
  start();
  const button = answer.button()!;
  const paragraph = answer.root.querySelector('p')!;
  selected = [select(paragraph)];
  press(button);
  selected = [];
  button.click();
  expect(onAdd).toHaveBeenCalledWith(
    answer.summary.host,
    'Alpha Source Omega',
    button,
    expect.any(Range),
  );
  expect(onAdd.mock.calls[0][3].commonAncestorContainer).toBe(paragraph);
  button.click();
  expect(onAdd).toHaveBeenLastCalledWith(answer.summary.host, '', button);
});

it('never treats foreign, ambiguous, blank, excluded or changed selections as a whole answer', () => {
  const a = turn();
  const b = turn('turn-2');
  start();
  const button = a.button()!;
  const paragraph = a.root.querySelector('p')!;
  const blank = a.root.appendChild(document.createTextNode('    '));
  for (const ranges of [
    [select(b.root.querySelector('p')!)],
    [select(paragraph), select(paragraph)],
    [select(a.root)],
    [select(blank)],
  ]) {
    selected = ranges;
    press(button);
    selected = [];
    button.click();
  }
  selected = [select(paragraph)];
  press(button);
  paragraph.textContent = 'Replaced';
  button.click();
  expect(onAdd).not.toHaveBeenCalled();
});

it('rejects an unreadable selection or one spanning two shadow roots', () => {
  const a = turn();
  const b = turn('turn-2');
  start();
  const button = a.button()!;
  Object.defineProperty(window.getSelection()!, 'getComposedRanges', {
    configurable: true,
    value: () => [
      {
        startContainer: a.root,
        startOffset: 0,
        endContainer: b.root,
        endOffset: 1,
        collapsed: false,
      },
    ],
  });
  button.click();
  vi.spyOn(document, 'getSelection').mockReturnValue(null);
  button.click();
  expect(onAdd).not.toHaveBeenCalled();
});

it('discards the press if the answer changes or a selected link is retargeted', () => {
  const answer = turn();
  start();
  const button = answer.button()!;
  press(button);
  answer.root.append('New text');
  button.click();
  selected = [select(answer.root.querySelector('p')!)];
  press(button);
  answer.root.querySelector('a')!.href = 'https://example.org/other';
  button.click();
  expect(onAdd).not.toHaveBeenCalled();
});

it('withholds controls during generation, refusal, duplicate identities and missing ownership', () => {
  const first = turn();
  const last = turn('turn-2');
  const stop = shadow(document.body, 'ucs-search-bar').appendChild(
    document.createElement('button'),
  );
  stop.className = 'send-button stop';
  start();
  expect(first.button()).toBeTruthy();
  expect(last.button()).toBeNull();
  stop.className = 'send-button submit';
  buttons.refresh();
  const button = last.button()!;
  expect(button).toBeTruthy();
  last.summary.append(document.createElement('ucs-banned-answer'));
  button.click();
  expect(onAdd).not.toHaveBeenCalled();
  last.row.dataset.turnId = first.row.dataset.turnId!;
  buttons.refresh();
  expect(first.button()).toBeNull();
  expect(last.button()).toBeNull();
  history.replaceState(null, '', url.split('/r/session')[0]);
  last.row.remove();
  buttons.refresh();
  expect(first.button()).toBeNull();
});

it('rejects a recycled answer and foreign session between press and click, even before refresh', () => {
  const answer = turn();
  start();
  const button = answer.button()!;
  press(button);
  answer.row.dataset.turnId = 'turn-2';
  button.click();
  expect(onAdd).not.toHaveBeenCalled();
  buttons.refresh();
  const next = answer.button()!;
  press(next);
  history.replaceState(null, '', url.replace('/demo/', '/other/'));
  next.click();
  expect(onAdd).not.toHaveBeenCalled();
  buttons.refresh();
  expect(answer.button()).toBeNull();
});

it('replaces a remounted footer and ignores unrelated document mutations', () => {
  const answer = turn();
  start();
  const observer = new MutationObserver(() => {});
  observer.observe(document.body, { subtree: true, childList: true });
  const scan = vi.spyOn(document, 'querySelectorAll');
  document.body.appendChild(document.createElement('aside'));
  buttons.refresh(observer.takeRecords());
  expect(scan).not.toHaveBeenCalled();
  const old = answer.button()!;
  answer.footer.replaceChildren();
  const row = answer.footer.appendChild(document.createElement('div'));
  row.className = 'utility-buttons more-options-button';
  buttons.refresh(observer.takeRecords());
  expect(row.querySelector('.' + ADD_BUTTON_CLASS)).toBeTruthy();
  old.click();
  expect(onAdd).not.toHaveBeenCalled();
  observer.disconnect();
});
