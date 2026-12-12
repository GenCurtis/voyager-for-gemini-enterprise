// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/org/r/session/123" }
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { enterpriseSession } from '@/core/services/enterpriseChatRoute';
import { enterpriseHighlightScope } from '@/core/services/enterpriseHighlightScope';
import { getHighlightAccountHash } from '@/core/services/highlightAnnotationData';
import { StarredMessagesService } from '@/features/savedLibrary/StarredMessagesService';
import { HighlightNavigation } from '@/pages/content/highlight/HighlightNavigation';
import { makeRecord } from '@/pages/content/highlight/__tests__/fixtures';

import { createSavedLibraryView } from '../savedLibraryView';

const sendMessage = vi.hoisted(() => vi.fn());
vi.mock('webextension-polyfill', () => ({ default: { runtime: { sendMessage } } }));

const href = location.href;
const other = href.replace('/org/', '/other/');
const home = href.split('/r/session/')[0];
const list = document.createElement('div');
let view: ReturnType<typeof createSavedLibraryView>;
function star(url: string, content: string) {
  return {
    conversationId: enterpriseSession(url)!.key,
    conversationUrl: url,
    turnId: 'turn',
    content,
    starredAt: 1,
  };
}
const record = makeRecord(
  {
    quote: { exact: 'Private passage', prefix: '', suffix: '' },
    position: { start: 0, end: 15 },
    sourceTextHash: 'hash',
  },
  {
    platform: 'gemini-enterprise',
    accountHash: getHighlightAccountHash(enterpriseHighlightScope(href)!),
    conversationId: enterpriseSession(href)!.key,
    conversationUrl: href,
  },
);

beforeEach(() => {
  history.replaceState(null, '', href);
  vi.spyOn(StarredMessagesService, 'getAllStarredMessagesSorted').mockResolvedValue([
    star(href, 'Our star'),
    star(other, 'Another org'),
  ]);
  sendMessage.mockReset();
  view = createSavedLibraryView({
    list,
    t: (key) => key,
    getQuery: () => '',
    isActive: () => true,
    setNotice: vi.fn(),
    beforeRender: () => {},
    onBack: () => {},
    rememberView: async () => {},
    onNavigated: () => {},
    highlightPlatform: 'gemini',
  });
  view.setActive(true);
});

afterEach(() => {
  view.destroy();
  list.replaceChildren();
  vi.restoreAllMocks();
});

it('keeps the current organization’s stars and full Library on home without a legacy highlight request', async () => {
  history.replaceState(null, '', home);
  await view.load();
  expect(list.textContent).toContain('Our star');
  expect(list.textContent).not.toContain('Another org');
  expect(sendMessage).not.toHaveBeenCalled();
  expect(view.toolbar.querySelector('.gv-pm-saved-open-full')).not.toBeNull();
  expect(view.footerActions.querySelector('.gv-pm-saved-export-trigger')).toBeNull();
});

it('requests only this session and leaves its highlight management to the full Library', async () => {
  sendMessage.mockResolvedValue({ ok: true, records: [record] });
  await view.load();
  expect(sendMessage).toHaveBeenCalledWith({
    type: 'gv.highlight.list',
    payload: expect.objectContaining({
      scope: enterpriseHighlightScope(href),
      conversationId: record.conversationId,
    }),
  });
  expect(list.textContent).toContain('Private passage');
  expect(
    list
      .querySelector('.gv-pm-highlight-icon')
      ?.parentElement?.querySelector('.gv-pm-starred-remove'),
  ).toBeNull();
  expect(list.querySelectorAll('.gv-pm-starred-remove')).toHaveLength(1);
  history.replaceState(null, '', other);
  view.render();
  expect(list.textContent).not.toContain('Our star');
  window.dispatchEvent(new PopStateEvent('popstate'));
  expect(list.textContent).not.toContain('Private passage');
  await view.load();
  expect(list.textContent).not.toContain('Private passage');
  expect(list.textContent).toContain('Another org');
  expect(list.textContent).not.toContain('Our star');
});

it('focuses the same highlight again without dropping the live query or adding a duplicate history entry', async () => {
  const current = href + '?hl=en_US&view=chat';
  history.replaceState(null, '', current);
  sendMessage.mockResolvedValue({ ok: true, records: [record] });
  await view.load();
  const row = list.querySelector<HTMLButtonElement>(
    '.gv-pm-starred-item:has(.gv-pm-highlight-icon)',
  )!;
  const mark = document.createElement('mark');
  mark.tabIndex = 0;
  mark.scrollIntoView = vi.fn();
  document.body.append(mark);
  const navigation = new HighlightNavigation(
    new Map([[record.id, [mark]]]),
    new Map([[record.id, record]]),
    () => false,
  );
  const followHash = () => navigation.handleHash();
  window.addEventListener('hashchange', followHash);
  try {
    const previousLength = history.length;
    for (const count of [1, 2]) {
      row.click();
      await Promise.resolve();
      expect.soft(location.href).toBe(current + '#gv-highlight-' + record.id);
      expect.soft(mark.scrollIntoView).toHaveBeenCalledTimes(count);
      expect.soft(document.activeElement).toBe(mark);
      mark.blur();
    }
    expect(history.length).toBe(previousLength + 1);
  } finally {
    window.removeEventListener('hashchange', followHash);
    navigation.destroy();
    mark.remove();
  }
});

it('still follows a star into another session using its own query and turn hash', async () => {
  const destination = href + '4?hl=zh';
  vi.mocked(StarredMessagesService.getAllStarredMessagesSorted).mockResolvedValue([
    star(destination, 'Other session'),
  ]);
  sendMessage.mockResolvedValue({ ok: true, records: [] });
  await view.load();
  list.querySelector<HTMLButtonElement>('.gv-pm-starred-item')!.click();
  await Promise.resolve();
  expect(location.href).toBe(destination + '#gv-turn-turn');
});

it('retains stars on a denied highlight request and drops replies after navigation', async () => {
  sendMessage.mockResolvedValueOnce({ ok: false });
  await view.load();
  expect(list.textContent).toContain('Our star');
  const late = Promise.withResolvers<{ ok: boolean; records: (typeof record)[] }>();
  sendMessage.mockReturnValueOnce(late.promise);
  const pending = view.load();
  history.replaceState(null, '', other);
  sendMessage.mockResolvedValue({ ok: true, records: [] });
  await view.load();
  late.resolve({ ok: true, records: [record] });
  await pending;
  expect(list.textContent).toContain('Another org');
  expect(list.textContent).not.toContain('Private passage');
});
