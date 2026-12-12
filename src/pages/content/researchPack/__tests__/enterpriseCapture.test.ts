// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/demo/r/session/123" }
import { afterEach, beforeEach, expect, it } from 'vitest';

import { installEnterpriseShadowDomSupport } from '../../enterpriseShadowDom';
import { captureEnterpriseAnswer } from '../enterpriseCapture';

const path = '/u/1/us/home/cid/demo/r/session/123';
let conversation: ShadowRoot;

function shadow(parent: ParentNode, tag: string): ShadowRoot {
  const host = document.createElement(tag);
  parent.append(host);
  return host.attachShadow({ mode: 'open' });
}

function turn(id = 't-1') {
  const row = conversation.appendChild(document.createElement('div'));
  row.className = 'turn';
  row.dataset.turnId = id;
  row.innerHTML = '<div class="question-wrapper"><md-icon>chevron_left</md-icon></div>';
  const prompt = shadow(row.firstElementChild!, 'ucs-fast-markdown');
  prompt.innerHTML =
    '<div class="markdown-document"><p>Which study?</p><button>Edit</button></div>';
  const host = row.appendChild(document.createElement('ucs-summary'));
  const summary = host.attachShadow({ mode: 'open' });
  summary.innerHTML =
    '<div class="thinking-group"><a href="https://thought.test">Hidden</a></div><div>Other status</div>';
  const stream = summary.appendChild(document.createElement('ucs-text-streamer'));
  const response = shadow(stream, 'ucs-response-markdown');
  const markdown = shadow(response, 'ucs-fast-markdown');
  markdown.innerHTML =
    '<div class="markdown-document"><p>See <a href="https://study.test/a">paper</a> here.</p><p>Unselected <a href="https://other.test/b">other</a></p></div>';
  const root = markdown.querySelector<HTMLElement>('.markdown-document')!;
  const footer = shadow(summary, 'ucs-answer-footer');
  footer.innerHTML =
    '<div class="utility-buttons more-options-button"><a href="https://menu.test">Menu</a></div>';
  return { row, host, prompt, summary, root, footer };
}

beforeEach(() => {
  installEnterpriseShadowDomSupport();
  history.replaceState(null, '', path + '?query=private#secret');
  const app = shadow(document.body, 'ucs-standalone-app');
  conversation = shadow(shadow(app, 'ucs-results'), 'ucs-conversation');
  shadow(app, 'ucs-nav-panel').innerHTML =
    '<li class="conversation-container"><a class="list-item" href="' +
    path.replace('demo', 'elsewhere') +
    '"><span class="conversation-title">Other organization</span></a></li>' +
    '<li class="conversation-container"><a class="list-item" href="' +
    path +
    '"><span class="conversation-title">Our study</span></a></li>';
});

afterEach(() => {
  document.body.replaceChildren();
});

it('captures one mounted Markdown answer, paired question and sources without page controls', () => {
  turn('previous').root.textContent = 'Unrelated answer';
  const { host, root } = turn();
  root.innerHTML =
    '<p>See <strong>this</strong> <mark class="gv-highlight-mark" role="button">study</mark>. <a href="https://study.test/a">paper</a></p>' +
    '<button>Copy</button><span data-gv-component="action">Extra UI</span>' +
    '<span hidden><a href="https://hidden.test">Hidden</a></span><span class="sr-only">Hint</span>';
  const chips = shadow(root.querySelector('p')!, 'ucs-citation-chips');
  chips.innerHTML =
    '<md-assist-chip href="https://fallback.test">More</md-assist-chip>' +
    '<md-menu class="citation-popover" hidden><md-menu-item href="https://source.test/b"><span class="popover-domain">Source</span><div>Preview</div></md-menu-item></md-menu>';
  const draft = captureEnterpriseAnswer(host, '');
  expect(draft).toEqual({
    text: 'See **this** study. [paper](https://study.test/a)[Source](https://source.test/b)',
    excerpt: false,
    prompt: 'Which study?',
    sourceTitle: 'Our study',
    sourceUrl: location.origin + path,
    platform: 'gemini-enterprise',
    citations: [
      { url: 'https://study.test/a', title: 'paper' },
      { url: 'https://source.test/b', title: 'Source' },
    ],
  });
  expect(chips.querySelector('md-menu')).not.toBeNull();
  expect(root.querySelector('mark')?.getAttribute('role')).toBe('button');
});

it('keeps only the selected words and fully selected links, never a neighboring source', () => {
  const { host, root } = turn();
  const range = document.createRange();
  const label = root.querySelector('a')!.firstChild!;
  range.selectNodeContents(label);
  expect(captureEnterpriseAnswer(host, 'paper', range)).toMatchObject({
    text: 'paper',
    excerpt: true,
    citations: [{ url: 'https://study.test/a', title: 'paper' }],
  });
  range.setEnd(label, 2);
  expect(captureEnterpriseAnswer(host, 'pa', range)).toMatchObject({ text: 'pa', citations: [] });
  expect(captureEnterpriseAnswer(host, 'paper', range)).toBeNull();
  range.selectNodeContents(root);
  expect(captureEnterpriseAnswer(host, range.toString(), range)?.citations).toEqual([
    { url: 'https://study.test/a', title: 'paper' },
    { url: 'https://other.test/b', title: 'other' },
  ]);
  expect(captureEnterpriseAnswer(host, 'here.')).toMatchObject({ text: 'here.', citations: [] });
  expect(captureEnterpriseAnswer(host, '   ')).toBeNull();
  expect(captureEnterpriseAnswer(turn('other').host, range.toString(), range)).toBeNull();
});

it('does not save unsupported links or fall back to the toolbar for an absent prompt', () => {
  const { host, root, prompt } = turn();
  prompt.replaceChildren();
  root.innerHTML =
    '<p>Text <a href="data:text/plain,secret">label</a> <a href="https://name:password@example.org/">source</a> <a href="' +
    location.href +
    '">internal</a></p>';
  expect(captureEnterpriseAnswer(host, '')).toMatchObject({
    text: 'Text label source internal',
    citations: [],
    prompt: '',
  });
  root.innerHTML = '<button>Copy</button>';
  expect(captureEnterpriseAnswer(host, '')).toBeNull();
});

it('refuses incomplete, ambiguous, detached or mismatched session captures', () => {
  const { host, summary, footer } = turn();
  const duplicate = turn();
  expect(captureEnterpriseAnswer(host, '')).toBeNull();
  duplicate.row.remove();
  expect(captureEnterpriseAnswer(duplicate.host, 'paper')).toBeNull();
  footer.host.remove();
  expect(captureEnterpriseAnswer(host, '')).toBeNull();
  summary.append(footer.host);
  const status = summary.appendChild(document.createElement('ucs-banned-answer'));
  expect(captureEnterpriseAnswer(host, 'paper')).toBeNull();
  status.remove();
  history.replaceState(null, '', path.replace('demo', 'demo%2Fother'));
  expect(captureEnterpriseAnswer(host, '')).toBeNull();
  history.replaceState(null, '', path + '/invalid');
  expect(captureEnterpriseAnswer(host, '')).toBeNull();
});
