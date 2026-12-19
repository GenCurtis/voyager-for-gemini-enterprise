import { afterEach, describe, expect, it } from 'vitest';

import { compareComposedOrder, followsInComposedTree } from '@/core/utils/composedOrder';
import type { ContentExtractor } from '@/features/export/services/DOMContentExtractor';
import { requireBundledSiteAdapter } from '@/features/plugins/catalog/sites';
import { installEnterpriseShadowDomSupport } from '@/pages/content/enterpriseShadowDom';
import { mountedSnapshots } from '@/pages/content/export/sites/catalogMountedSnapshots';

afterEach(() => {
  document.body.replaceChildren();
});

describe('compareComposedOrder', () => {
  it('orders elements across separate nested open shadow roots with strict antisymmetry', () => {
    const firstHost = document.body.appendChild(document.createElement('div'));
    const firstOuter = firstHost.attachShadow({ mode: 'open' });
    const firstInnerHost = firstOuter.appendChild(document.createElement('section'));
    const firstInner = firstInnerHost.attachShadow({ mode: 'open' });
    const firstNode = firstInner.appendChild(document.createElement('p'));

    const secondHost = document.body.appendChild(document.createElement('div'));
    const secondOuter = secondHost.attachShadow({ mode: 'open' });
    const secondNode = secondOuter.appendChild(document.createElement('p'));

    expect(compareComposedOrder(firstNode, secondNode)).toBe(-1);
    expect(compareComposedOrder(secondNode, firstNode)).toBe(1);
    expect(compareComposedOrder(firstNode, firstNode)).toBe(0);
    expect(followsInComposedTree(firstNode, secondNode)).toBe(true);
    expect(followsInComposedTree(secondNode, firstNode)).toBe(false);

    // Host precedes its shadow descendant.
    expect(compareComposedOrder(firstHost, firstNode)).toBe(-1);
    expect(compareComposedOrder(firstNode, firstHost)).toBe(1);
    expect(followsInComposedTree(firstHost, firstNode)).toBe(true);

    // Shuffled input sorts cleanly into composed document order.
    expect([secondNode, firstNode, firstHost].sort(compareComposedOrder)).toEqual([
      firstHost,
      firstNode,
      secondNode,
    ]);
  });

  it('returns 0 for disconnected elements in different documents', () => {
    const other = document.implementation.createHTMLDocument('other');
    const a = document.body.appendChild(document.createElement('div'));
    const b = other.body.appendChild(other.createElement('div'));

    expect(compareComposedOrder(a, b)).toBe(0);
    expect(followsInComposedTree(a, b)).toBe(false);
  });
});

describe('mountedSnapshots across open shadow roots', () => {
  it('preserves composed turn order when turns live in separate shadow roots', () => {
    installEnterpriseShadowDomSupport('vertexaisearch.cloud.google.com');
    const site = requireBundledSiteAdapter('gemini-enterprise');

    const root = document.body.appendChild(document.createElement('div'));
    const makeTurn = (id: string, text: string, role: 'user' | 'assistant') => {
      const card = root.appendChild(document.createElement('div'));
      card.dataset.turnId = id;
      const shadow = card.attachShadow({ mode: 'open' });
      const el = shadow.appendChild(
        document.createElement(role === 'user' ? 'div' : 'ucs-summary'),
      );
      if (role === 'user') el.className = 'question-wrapper';
      el.textContent = text;
      return el;
    };

    makeTurn('t-1', 'First question', 'user');
    makeTurn('t-2', 'First answer', 'assistant');
    makeTurn('t-3', 'Second question', 'user');
    makeTurn('t-4', 'Second answer', 'assistant');

    const read = (element: HTMLElement) => ({
      text: element.textContent ?? '',
      html: element.innerHTML,
      attachments: [],
      hasImages: false,
      hasFormulas: false,
      hasTables: false,
      hasCode: false,
    });
    const extractor: ContentExtractor = {
      extractUserContent: read,
      extractAssistantContent: read,
    };
    const snapshots = mountedSnapshots(site, root, extractor);
    expect(snapshots.map((item) => item.id)).toEqual([
      'data-turn-id:t-1:user',
      'data-turn-id:t-2:assistant',
      'data-turn-id:t-3:user',
      'data-turn-id:t-4:assistant',
    ]);
  });
});
