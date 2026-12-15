import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { requireBundledSiteAdapter } from '@/features/plugins/catalog/sites';
import { sendSiteOf } from '@/features/plugins/sends/trackUserSends';
import { type MemoryStorage, createMemoryStorage, settle } from '@/tests/memoryStorage';

import { TimelineHierarchyGeometry } from '../../TimelineHierarchyGeometry';
import { TimelineState } from '../../TimelineState';
import { routeCatalogOutlineWrites } from '../../__tests__/catalogOutlineBackground';
import { userTurnText } from '../../userTurnText';
import { CatalogTimelineAdapter } from './CatalogTimelineAdapter';
import { CatalogTurnOwnership } from './CatalogTurnOwnership';
import type { CatalogTimelineConfig } from './config';
import { starConversationId, turnConversationId } from './conversationId';

vi.mock('@/features/savedLibrary/StarredMessagesService', async (importOriginal) => ({
  StarredMessagesService: {
    backfillStarredTexts: vi.fn().mockResolvedValue(undefined),
    decodeStorageChange: (
      await importOriginal<typeof import('@/features/savedLibrary/StarredMessagesService')>()
    ).StarredMessagesService.decodeStorageChange,
    getStarredMessagesForConversation: vi.fn().mockResolvedValue([]),
    addStarredMessage: vi.fn().mockResolvedValue(undefined),
    removeStarredMessage: vi.fn().mockResolvedValue(undefined),
  },
}));

const fixtures = [
  {
    siteId: 'claude',
    siteLabel: 'Claude',
    turnSelector: '[data-testid="user-message"]',
    assistantTurnSelector: '.assistant',
    conversationIdPattern: '^/chat/([^/?#]+)',
    conversationIdAttribute: 'data-conv-id',
    path: '/chat/first',
  },
  {
    siteId: 'chatgpt',
    siteLabel: 'ChatGPT',
    turnSelector: '[data-user-message-bubble]',
    assistantTurnSelector: '[data-message-author-role="assistant"]',
    conversationIdPattern: '^/c/([^/?#]+)',
    conversationIdAttribute: 'data-conversation-id',
    path: '/c/first',
  },
];

let storage: MemoryStorage;

beforeEach(() => {
  document.body.innerHTML = '';
  localStorage.clear();
  storage = createMemoryStorage();
  vi.stubGlobal('chrome', {
    ...chrome,
    runtime: { ...chrome.runtime, sendMessage: routeCatalogOutlineWrites() },
    storage: { ...chrome.storage, local: storage.api.local, onChanged: storage.api.onChanged },
  });
});

afterEach(() => vi.unstubAllGlobals());

function enterpriseAdapter() {
  const ownership = new CatalogTurnOwnership({ routeId: () => location.href, starId: () => null });
  return new CatalogTimelineAdapter(
    {
      siteId: 'gemini-enterprise',
      siteLabel: 'Gemini Enterprise',
      position: 'right',
      sendSite: sendSiteOf(requireBundledSiteAdapter('gemini-enterprise')),
      turnSelector: '.question-wrapper',
      pluginId: 'voyager.gemini-enterprise-timeline',
      coachmarkId: 'test',
    },
    ownership,
  );
}

function enterpriseRow(key: string) {
  const item = document.createElement('div');
  item.dataset.turnId = key;
  const prompt = document.createElement('div');
  prompt.className = 'question-wrapper';
  prompt.innerHTML = '<button>chevron_left</button><ucs-fast-markdown></ucs-fast-markdown>';
  prompt.querySelector('ucs-fast-markdown')!.attachShadow({ mode: 'open' }).innerHTML =
    '<div class="markdown-document">Continue</div>';
  item.append(prompt);
  return item;
}

it.each([
  ['missing', ['', 'b', 'c']],
  ['duplicate', ['a', 'a', 'c']],
  ['out of order', ['b', 'a', 'c']],
] as const)('does not learn %s host keys over the last unambiguous window', (_, keys) => {
  const { turns } = enterpriseAdapter();
  document.body.replaceChildren(...['a', 'b', 'c'].map(enterpriseRow));
  let markers = turns.read([]).markers;
  const ids = markers.map(({ id }) => id);
  document.body.replaceChildren(...keys.map(enterpriseRow));
  markers = turns.read(markers).markers;
  // The same intermediate DOM can be observed twice before the next window arrives.
  markers = turns.read(markers).markers;
  expect(markers.map(({ id }) => id)).toEqual(ids);

  document.body.replaceChildren(enterpriseRow('b'));
  markers = turns.read(markers).markers;
  expect(markers.filter(({ element }) => element.isConnected).map(({ id }) => id)).toEqual([
    ids[1],
  ]);
  turns.stop();
});

it('keeps Enterprise star IDs tied to native rows when only the tail remounts', () => {
  const { turns } = enterpriseAdapter();
  document.body.append(enterpriseRow('a'), enterpriseRow('b'), enterpriseRow('c'));
  let markers = turns.read([]).markers;
  const ids = markers.map(({ id }) => id);
  const tail = enterpriseRow('c');
  const prompt = tail.firstElementChild;
  document.body.replaceChildren(tail);
  markers = turns.read(markers).markers;
  expect(markers.find(({ element }) => element === prompt)?.id).toBe(ids[2]);
  expect(markers.map(({ id }) => id)).toEqual(ids);

  // The host reuses a mounted node for a later prompt with exactly the same text.
  const observer = turns.observe(() => {});
  tail.dataset.turnId = 'd';
  expect(turns.shouldRefresh(observer.takeRecords())).toBe(true);
  observer.disconnect();
  markers = turns.read(markers).markers;
  expect(markers).toHaveLength(4);
  expect(markers[2].element.isConnected).toBe(false);
  expect(markers[3].element).toBe(prompt);
  expect(ids).not.toContain(markers[3].id);
  const mounted = markers.map(({ id }) => id);
  document.body.replaceChildren(
    enterpriseRow('a'),
    enterpriseRow('b'),
    enterpriseRow('c'),
    enterpriseRow('d'),
  );
  expect(turns.read(markers).markers.map(({ id }) => id)).toEqual(mounted);
  turns.stop();
});

it('updates an Enterprise marker with the rendered prompt and keeps its pre-render star ID', () => {
  const turn = document.createElement('div');
  turn.className = 'question-wrapper';
  turn.innerHTML = '<button>chevron_left</button><ucs-fast-markdown></ucs-fast-markdown>';
  document.body.append(turn);
  const adapter = enterpriseAdapter();
  const previous = adapter.turns.read([]).markers;
  const renderer = turn.querySelector('ucs-fast-markdown')!.attachShadow({ mode: 'open' });
  renderer.innerHTML =
    '<div class="markdown-document"><p>First line</p><p>Next line</p></div><span>Other UI</span>';
  const [marker] = adapter.turns.read(previous).markers;
  expect(marker.id).toBe(previous[0].id);
  expect(marker.summary).toContain('First line');
  expect(marker.summary).not.toContain('chevron');
  expect(userTurnText(turn)).toBe('First line\nNext line');
  adapter.turns.stop();
});

for (const fixture of fixtures) {
  describe(`${fixture.siteId} shared timeline adapter`, () => {
    const config: CatalogTimelineConfig = {
      ...fixture,
      position: 'right',
      pluginId: `voyager.${fixture.siteId}-timeline`,
      coachmarkId: 'test',
    };
    function turn(text: string, role: 'user' | 'assistant' = 'user'): HTMLElement {
      const element = document.createElement('div');
      if (fixture.siteId === 'claude') {
        if (role === 'user') element.dataset.testid = 'user-message';
        else element.className = 'assistant';
      } else if (role === 'user') element.setAttribute('data-user-message-bubble', '');
      else element.dataset.messageAuthorRole = 'assistant';
      element.textContent = text;
      return element;
    }
    function create() {
      history.replaceState({}, '', fixture.path);
      document.body.setAttribute(fixture.conversationIdAttribute, 'first');
      const stars = new CatalogTurnOwnership({
        routeId: () => location.href.split('#')[0],
        starId: () => starConversationId(config),
        turnConversation: (element) => turnConversationId(config, element),
      });
      stars.begin();
      const adapter = new CatalogTimelineAdapter(config, stars);
      return { adapter, stars };
    }

    it('collects prompt and assistant summaries through catalog selectors across virtualized windows', () => {
      const { adapter } = create();
      const first = turn('First prompt');
      document.body.append(first, turn('First answer', 'assistant'), turn('Next prompt'));
      let markers = adapter.turns.read([]).markers;
      const id = markers[0].id;
      expect(markers.map((marker) => [marker.summary, marker.assistantSummary])).toEqual([
        ['First prompt', 'First answer'],
        ['Next prompt', ''],
      ]);
      first.remove();
      markers = adapter.turns.read(markers).markers;
      expect(markers.map((marker) => marker.summary)).toEqual(['First prompt', 'Next prompt']);
      document.body.prepend(turn('First prompt'));
      markers = adapter.turns.read(markers).markers;
      expect(markers[0].id).toBe(id);
      expect(markers).toHaveLength(2);
      adapter.turns.stop();
      expect(document.querySelector('[data-gv-turn-id]')).toBeNull();
      document.body.removeAttribute(fixture.conversationIdAttribute);
    });

    it('keeps repeated prompts distinct and restores cached nodes after replacing a window', () => {
      const { adapter } = create();
      const first = turn('Continue');
      const second = turn('Continue');
      second.dataset.gvTurnId = 'original';
      document.body.append(first, second);
      let markers = adapter.turns.read([]).markers;
      const ids = markers.map(({ id }) => id);
      expect(new Set(ids).size).toBe(2);
      const replacement = turn('Continue');
      second.replaceWith(replacement);
      markers = adapter.turns.read(markers).markers;
      expect(markers.map(({ id }) => id)).toEqual(ids);

      // A host can bring back just the second occurrence at the top of the viewport.
      document.body.replaceChildren(second);
      markers = adapter.turns.read(markers).markers;
      expect(markers.find(({ element }) => element === second)?.id).toBe(ids[1]);
      second.remove();
      adapter.turns.stop();
      expect(second.dataset.gvTurnId).toBe('original');
      expect(first.dataset.gvTurnId).toBeUndefined();
      expect(replacement.dataset.gvTurnId).toBeUndefined();
      document.body.removeAttribute(fixture.conversationIdAttribute);
    });

    it('persists hierarchy under its site and restores collapse geometry on conversation remount', async () => {
      const { adapter } = create();
      document.body.append(turn('Parent'), turn('Child'), turn('Next parent'));
      const state = new TimelineState(() => {}, adapter.storage);
      await state.init();
      state.replaceMarkers(adapter.turns.read([]).markers);
      const geometry = new TimelineHierarchyGeometry(
        () => state.markers,
        (id) => state.hierarchy.getMarkerLevel(id),
        (id) => state.hierarchy.isMarkerCollapsed(id),
      );
      geometry.markerLevelEnabled = true;
      state.hierarchy.setMarkerLevel(state.markers[1].id, 2);
      state.hierarchy.toggleCollapse(state.markers[0].id);
      expect(geometry.getHiddenMarkerIndices()).toEqual(new Set([1]));
      await settle();
      expect([...storage.values.local.keys()]).toEqual([
        `gvCatalogTimelineHierarchy:${fixture.siteId}`,
      ]);
      expect(localStorage.length).toBe(0);
      state.destroy();
      const restored = new TimelineState(() => {}, adapter.storage);
      await restored.init();
      restored.replaceMarkers(adapter.turns.read([]).markers);
      const restoredGeometry = new TimelineHierarchyGeometry(
        () => restored.markers,
        (id) => restored.hierarchy.getMarkerLevel(id),
        (id) => restored.hierarchy.isMarkerCollapsed(id),
      );
      restoredGeometry.markerLevelEnabled = true;
      expect(restoredGeometry.getHiddenMarkerIndices()).toEqual(new Set([1]));
      restored.destroy();
      adapter.turns.stop();
      document.body.removeAttribute(fixture.conversationIdAttribute);
    });

    it('refuses hierarchy edits for a previous conversation still on screen after the route changes', async () => {
      const { adapter, stars } = create();
      document.body.append(turn('Cached previous prompt'));
      adapter.turns.read([]);
      history.replaceState({}, '', fixture.path.replace('first', 'next'));
      const nextAdapter = new CatalogTimelineAdapter(config, stars);
      const state = new TimelineState(() => {}, nextAdapter.storage);
      await state.init();
      state.replaceMarkers(nextAdapter.turns.read([]).markers);
      state.hierarchy.setMarkerLevel(state.markers[0].id, 2);
      state.hierarchy.toggleCollapse(state.markers[0].id);
      expect(state.hierarchy.getMarkerLevel(state.markers[0].id)).toBe(1);
      await settle();
      expect(storage.writes).toEqual([]);
      state.destroy();
      adapter.turns.stop();
      nextAdapter.turns.stop();
      document.body.removeAttribute(fixture.conversationIdAttribute);
    });
  });
}
