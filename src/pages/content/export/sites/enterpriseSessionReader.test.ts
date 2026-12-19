import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { requireBundledSiteAdapter } from '@/features/plugins/catalog/sites';

import { buildCatalogExportAdapter } from '../adapter/platform/catalog';
import { captureCatalogWindow } from './catalogMountedSnapshots';
import { readCatalogConversation } from './catalogReader';
import { createCatalogExportSite } from './catalogSite';
import { requestEnterpriseSession } from './enterpriseSessionBridgeClient';
import { readEnterpriseSessionSnapshots } from './enterpriseSessionReader';

vi.mock('./enterpriseSessionBridgeClient', () => ({ requestEnterpriseSession: vi.fn() }));

const site = requireBundledSiteAdapter('gemini-enterprise');
const route = '/u/0/us/home/cid/fixture/r/session/123';
const anotherAccount = route.replace('/u/0/', '/u/1/');
const turns = [
  { query: { parts: [{ text: 'first line' }, { text: 'second line' }] } },
  {
    turnId: 't-1',
    detailedAssistAnswer: {
      replies: [
        { groundedContent: { content: { text: 'private thought', thought: true } } },
        { groundedContent: { content: { text: 'answer' } } },
      ],
    },
  },
];

const capture = { pathname: route, sessionId: '123', session: { name: 'sessions/123', turns } };

beforeEach(() => {
  history.replaceState(null, '', route);
  vi.mocked(requestEnterpriseSession).mockResolvedValue(capture);
});

afterEach(() => {
  history.replaceState(null, '', '/');
  vi.resetAllMocks();
});

it('accepts the current session and builds role-specific snapshots from the observed response', async () => {
  const result = await readCatalogConversation(site, buildCatalogExportAdapter(site), {});
  expect(result.completeness).toBe('complete');
  expect(result.snapshots.map(({ id, role, text }) => ({ id, role, text }))).toEqual([
    { id: 'data-turn-id:t-1:user', role: 'user', text: 'first line\nsecond line' },
    { id: 'data-turn-id:t-1:assistant', role: 'assistant', text: 'answer' },
  ]);
});

async function readCapture(rows: unknown[]) {
  vi.mocked(requestEnterpriseSession).mockResolvedValue({
    ...capture,
    session: { ...capture.session, turns: rows },
  });
  return readCatalogConversation(site, buildCatalogExportAdapter(site), {});
}

it('keeps consecutive and trailing questions individually selectable in session order', async () => {
  const result = await readCapture([
    { turnId: 'first', query: { text: 'Continue' } },
    { turnId: 'second', query: { text: 'Continue' } },
    turns[1],
    { turnId: 'last', query: { text: 'One more' } },
  ]);
  expect(result.completeness).toBe('complete');
  expect(result.snapshots.map(({ id, text }) => [id, text])).toEqual([
    ['data-turn-id:first:user', 'Continue'],
    ['data-turn-id:t-1:user', 'Continue'],
    ['data-turn-id:t-1:assistant', 'answer'],
    ['data-turn-id:last:user', 'One more'],
  ]);
});

it('keeps separate questions even when a later question with an inline answer repeats the text', async () => {
  const result = await readCapture([
    { turnId: 'first', query: { text: 'Unanswered' } },
    { turnId: 'second', query: { text: 'Answered' } },
    { ...turns[1], query: { text: 'Answered' } },
  ]);
  expect(result.snapshots.map(({ text }) => text)).toEqual([
    'Unanswered',
    'Answered',
    'Answered',
    'answer',
  ]);
});

it.each([undefined, ' '])(
  'does not merge repeated prompts with no usable turn key (%j)',
  async (turnId) => {
    const prompt = { turnId, query: { text: 'Continue' } };
    const result = await readCapture([prompt, { ...turns[1], ...prompt }]);
    expect(result.snapshots.map(({ text }) => text)).toEqual(['Continue', 'Continue', 'answer']);
    expect(result.snapshots[0].id).not.toBe(result.snapshots[1].id);
  },
);

it('collapses an echoed file prompt on the answer row only for the same turn', async () => {
  const query = { parts: [{ fileData: { displayName: 'report.pdf' } }] };
  const result = await readCapture([
    { turnId: 'first', query },
    { turnId: 't-1', query },
    { ...turns[1], query },
  ]);
  expect(result.completeness).toBe('complete');
  expect(result.snapshots.map(({ id }) => id)).toEqual([
    'data-turn-id:first:user',
    'data-turn-id:t-1:user',
    'data-turn-id:t-1:assistant',
  ]);
});

it('keeps distinct file prompts with a reused native key separately selectable', async () => {
  const prompt = (displayName: string) => ({
    turnId: 't-1',
    query: { parts: [{ text: 'Read this' }, { fileData: { displayName } }] },
  });
  const result = await readCapture([prompt('a.pdf'), { ...turns[1], ...prompt('b.pdf') }]);
  const [first, second] = result.snapshots;
  expect(first.nativeId).toBe('data-turn-id:t-1:user');
  expect(second.nativeId).toBe(first.nativeId);
  expect(first.id).not.toBe(second.id);
  expect(result.completeness).toBe('partial');
});

it('exports an attachment-only question with its file label and no private resource URL', async () => {
  const fileData = { displayName: 'probe <1>.pdf', fileUri: 'https://example.org/private' };
  const result = await readCapture([{ query: { parts: [{ fileData }] } }, turns[1]]);
  expect(result.snapshots.map(({ role }) => role)).toEqual(['user', 'assistant']);
  const question = result.snapshots[0].content;
  expect(question.attachments).toEqual([{ name: 'probe <1>.pdf', type: 'pdf' }]);
  expect(question.text).toContain('probe \\<1\\>.pdf');
  expect(question.html).toContain('probe &lt;1&gt;.pdf');
  expect(JSON.stringify(question)).not.toContain('example.org');
});

it('retains an unreadable file prompt so its answer cannot attach to the preceding prompt', async () => {
  const rows = [
    { query: { parts: [{ text: 'Read this' }, { inlineData: { data: 'private' } }] } },
    { query: { parts: [{ fileData: { fileUri: 'https://example.org/private' } }] } },
    turns[1],
  ];
  vi.mocked(requestEnterpriseSession).mockResolvedValue({ ...capture, session: { turns: rows } });
  const prepared = await createCatalogExportSite(site).turns.prepare?.({});
  if (!prepared) throw new Error('No prepared session');
  try {
    expect(prepared.completeness).toBe('partial');
    const ids = new Set(prepared.messages().map(({ messageId }) => messageId));
    const selected = await prepared.build(ids, {});
    expect(selected.map(({ user, assistant }) => [user, assistant])).toEqual([
      ['Read this', ''],
      ['📎', 'answer'],
    ]);
    expect(JSON.stringify(selected.map(({ userContent }) => userContent))).not.toContain('private');
  } finally {
    prepared.release();
  }
});

it.each([
  { ...capture, pathname: anotherAccount },
  { ...capture, sessionId: 'wrong-resource' },
  { ...capture, session: { name: 'sessions/other', turns } },
  { ...capture, sessionId: undefined, session: { turns } },
  { ...capture, session: { turns: [{ query: { parts: 'unexpected' } }] } },
])('falls back for a capture with mismatched identity or malformed turns', async (payload) => {
  vi.mocked(requestEnterpriseSession).mockResolvedValue(payload);
  await expect(readEnterpriseSessionSnapshots(site)).resolves.toBeNull();
});

it('stops a catalog export whose account changes while the request is pending', async () => {
  vi.mocked(requestEnterpriseSession).mockImplementationOnce(async () => {
    history.replaceState(null, '', anotherAccount);
    return capture;
  });
  const result = await readCatalogConversation(site, buildCatalogExportAdapter(site), {});
  expect(result).toEqual({ snapshots: [], completeness: 'unknown', reason: 'route' });
});

it('exports the host stop indicator as a quotation and leaves authored status text alone', async () => {
  const turn = document.createElement('ucs-summary');
  document.body.append(turn);
  try {
    const root = turn.attachShadow({ mode: 'open' });
    root.innerHTML =
      '<div class="summary"><p>You stopped this response.</p><div class="cancelled-indicator"><span>You stopped this response.</span></div></div>';
    await expect(readEnterpriseSessionSnapshots(site)).resolves.toBeNull();
    const [answer] = captureCatalogWindow(site, buildCatalogExportAdapter(site));
    expect(answer.content.text.trim()).toMatch(
      /^You stopped this response\.\s+> You stopped this response\.$/,
    );
    expect(answer.content.html).toContain('<blockquote>');
  } finally {
    turn.remove();
  }
});

it('keeps cited external links from the separate grounding reply at UTF-8 segment boundaries', async () => {
  const text = '  前🚀后。正文结束';
  const reference = (uri: string) => ({ documentMetadata: { uri } });
  const response = {
    detailedAssistAnswer: {
      replies: [
        { groundedContent: { content: { text } } },
        {
          groundedContent: {
            textGroundingMetadata: {
              references: [
                reference('https://example.org/ref(a)'),
                reference('javascript:alert(1)'),
                reference('https://example.net/second'),
              ],
              segments: [
                { startIndex: '5', endIndex: '12', text: '🚀后', referenceIndices: [0, 0, 1] },
                { endIndex: '9999', text: 'stale segment', referenceIndices: [2] },
              ],
            },
          },
        },
      ],
    },
  };
  vi.mocked(requestEnterpriseSession).mockResolvedValue({
    ...capture,
    session: { turns: [response] },
  });
  const [answer] = (await readEnterpriseSessionSnapshots(site))!.snapshots;
  expect(answer.text).toContain('前🚀后 [example.org](<https://example.org/ref(a)>)。');
  expect(answer.text.match(/example\.org\/ref/g)).toHaveLength(1);
  expect(answer.text).toContain('https://example.net/second');
  expect(answer.content.html).toContain('href="https://example.org/ref(a)"');
  expect(answer.text).not.toContain('javascript:');
});

it('omits injected Voyager answer outline UI during DOM fallback export', () => {
  const turn = document.createElement('ucs-summary');
  document.body.append(turn);
  try {
    const root = turn.attachShadow({ mode: 'open' });
    root.innerHTML =
      '<div class="summary"><p>Main answer</p><div class="gv-answer-outline" data-gv-component="answer-outline"><ul class="gv-answer-outline-list"><li><button type="button">Section 1</button></li><li><button type="button">Section 2</button></li></ul></div></div>';
    const [answer] = captureCatalogWindow(site, buildCatalogExportAdapter(site));
    expect(answer.content.text).toBe('Main answer');
  } finally {
    turn.remove();
  }
});

it('keeps API markdown for normal turns while overriding a keyed banned turn from DOM', async () => {
  const normalRow = document.createElement('div');
  normalRow.className = 'turn';
  normalRow.dataset.turnId = 't-1';
  const bannedRow = document.createElement('div');
  bannedRow.className = 'turn';
  bannedRow.dataset.turnId = 't-banned';
  const bannedSummary = document.createElement('ucs-summary');
  const bannedRoot = bannedSummary.attachShadow({ mode: 'open' });
  bannedRoot.innerHTML =
    '<div class="summary"><ucs-banned-answer><div class="header-text">Violation</div><div class="content-text">Blocked by policy</div></ucs-banned-answer></div>';
  bannedRow.append(bannedSummary);
  document.body.append(normalRow, bannedRow);
  try {
    const apiTurns = [
      {
        turnId: 't-1',
        query: { text: 'Compare options' },
        detailedAssistAnswer: {
          replies: [
            {
              groundedContent: {
                content: { text: '| A | B |\n| --- | --- |\n| 1 | 2 |' },
              },
            },
          ],
        },
      },
      {
        turnId: 't-banned',
        query: { text: 'Sensitive prompt' },
        detailedAssistAnswer: {
          state: 'SKIPPED',
          replies: [{ groundedContent: { content: { text: 'Policy API placeholder' } } }],
        },
      },
    ];
    vi.mocked(requestEnterpriseSession).mockResolvedValue({
      ...capture,
      session: { ...capture.session, turns: apiTurns },
    });
    const result = await readCatalogConversation(site, buildCatalogExportAdapter(site), {});
    expect(result.completeness).toBe('complete');
    const byId = new Map(result.snapshots.map((snapshot) => [snapshot.id, snapshot.text]));
    expect(byId.get('data-turn-id:t-1:assistant')).toBe('| A | B |\n| --- | --- |\n| 1 | 2 |');
    expect(byId.get('data-turn-id:t-banned:assistant')).toBe('Violation Blocked by policy');
  } finally {
    normalRow.remove();
    bannedRow.remove();
  }
});

it('falls back to null when a keyed status turn is missing from the captured session', async () => {
  const bannedRow = document.createElement('div');
  bannedRow.className = 'turn';
  bannedRow.dataset.turnId = 't-missing';
  const bannedSummary = document.createElement('ucs-summary');
  const bannedRoot = bannedSummary.attachShadow({ mode: 'open' });
  bannedRoot.innerHTML = '<div class="summary"><ucs-banned-answer></ucs-banned-answer></div>';
  bannedRow.append(bannedSummary);
  document.body.append(bannedRow);
  try {
    const result = await readEnterpriseSessionSnapshots(
      site,
      undefined,
      createContentExtractorForTest(),
    );
    expect(result).toBeNull();
  } finally {
    bannedRow.remove();
  }
});

it('strips internal [[section:...]] markers outside code fences without shifting citations', async () => {
  const apiTurn = {
    turnId: 't-sec',
    query: { text: 'Plan' },
    detailedAssistAnswer: {
      replies: [
        {
          groundedContent: {
            content: {
              text: 'Intro.\n[[section:Progress]]### Heading\n\n```\n[[section:Literal]]\n```',
            },
          },
        },
      ],
    },
  };
  const result = await readCapture([apiTurn]);
  const assistant = result.snapshots.find((snapshot) => snapshot.role === 'assistant');
  expect(assistant?.text).toBe('Intro.\n\n### Heading\n\n```\n[[section:Literal]]\n```');
});

function createContentExtractorForTest() {
  return {
    extractUserContent: (el: HTMLElement) => ({
      text: el.textContent ?? '',
      html: el.innerHTML,
      attachments: [],
      hasImages: false,
      hasFormulas: false,
      hasTables: false,
      hasCode: false,
    }),
    extractAssistantContent: (el: HTMLElement) => ({
      text: el.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      html: el.innerHTML,
      attachments: [],
      hasImages: false,
      hasFormulas: false,
      hasTables: false,
      hasCode: false,
    }),
  };
}
