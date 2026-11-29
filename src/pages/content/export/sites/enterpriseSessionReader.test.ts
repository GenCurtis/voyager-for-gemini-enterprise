import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { requireBundledSiteAdapter } from '@/features/plugins/catalog/sites';

import { buildCatalogExportAdapter } from '../adapter/platform/catalog';
import { captureCatalogWindow } from './catalogMountedSnapshots';
import { readCatalogConversation } from './catalogReader';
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
  const snapshots = await readEnterpriseSessionSnapshots(site);
  expect(snapshots?.map(({ id, role, text }) => ({ id, role, text }))).toEqual([
    { id: 'data-turn-id:t-1:user', role: 'user', text: 'first line\nsecond line' },
    { id: 'data-turn-id:t-1:assistant', role: 'assistant', text: 'answer' },
  ]);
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
