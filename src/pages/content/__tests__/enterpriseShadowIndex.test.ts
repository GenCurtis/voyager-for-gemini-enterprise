// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/" }
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { installEnterpriseShadowDomSupport, walkQueryAll } from '../enterpriseShadowDom';

// Positional pseudo-classes and child combinators are left out: in shadow
// roots jsdom's selector engine can return a stale :first-child result after a
// sibling is removed, and a querySelector that is not querySelectorAll()[0].
const SELECTORS = ['div', 'p.mark', '[data-k]', 'span:not(.mark)', 'section p'];

function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

/** The container, every element reachable below it and their open roots. */
function everything(container: Element): { elements: Element[]; roots: ShadowRoot[] } {
  const roots: ShadowRoot[] = [];
  const elements = [container, ...walkQueryAll(container, '*')];
  for (const element of elements) if (element.shadowRoot) roots.push(element.shadowRoot);
  return { elements, roots };
}

/** A small random subtree; hosts nest at most three roots deep. */
function addContent(parent: Element | ShadowRoot, next: () => number, depth: number): void {
  const count = 1 + Math.floor(next() * 2);
  for (let i = 0; i < count; i++) {
    const kind = next();
    if (kind < 0.35 && depth < 3) {
      const host = document.createElement(next() < 0.5 ? 'x-host' : 'div');
      parent.appendChild(host);
      const root = host.attachShadow({ mode: 'open' });
      addContent(root, next, depth + 1);
    } else if (kind < 0.55 && depth < 3) {
      const section = document.createElement('section');
      parent.appendChild(section);
      addContent(section, next, depth + 1);
    } else {
      const p = document.createElement('p');
      if (next() < 0.5) p.className = 'mark';
      if (next() < 0.3) p.dataset.k = String(i);
      p.append(document.createElement('span'));
      parent.appendChild(p);
    }
  }
}

function describeNode(node: Node): string {
  const parts: string[] = [];
  for (let current: Node | null = node; current;) {
    if (current instanceof ShadowRoot) {
      parts.push('#shadow');
      current = current.host;
    } else {
      parts.push(current.nodeName.toLowerCase());
      current = current.parentNode;
    }
  }
  return parts.reverse().join(' > ');
}

function expectSameAsWalk(scope: Document | Element | ShadowRoot, step: number): void {
  for (const selector of SELECTORS) {
    const patched = Array.from(scope.querySelectorAll(selector));
    const reference = walkQueryAll(scope, selector);
    if (patched.length !== reference.length || patched.some((node, i) => node !== reference[i])) {
      const missing = reference.filter((node) => !patched.includes(node)).map(describeNode);
      const extra = patched.filter((node) => !reference.includes(node)).map(describeNode);
      throw new Error(
        `step ${step} scope ${describeNode(scope)} ${selector}: missing ${JSON.stringify(missing)} extra ${JSON.stringify(extra)} order ${patched.length === reference.length}`,
      );
    }
    expect(scope.querySelector(selector), `step ${step}: first ${selector}`).toBe(
      reference[0] ?? null,
    );
  }
}

beforeAll(() => {
  installEnterpriseShadowDomSupport();
});

afterEach(() => {
  document.body.replaceChildren();
});

describe('indexed Enterprise shadow queries', () => {
  it.each([20261213, 7, 1234567])(
    'match the full walk, in order, through random structural and attribute changes (seed %i)',
    (seed) => {
      const next = random(seed);
      const container = document.body.appendChild(document.createElement('main'));
      // Enough roots that document and container queries take the cached path.
      for (let i = 0; i < 30; i++) {
        const host = container.appendChild(document.createElement('x-host'));
        addContent(host.attachShadow({ mode: 'open' }), next, 1);
      }
      expect(everything(container).roots.length).toBeGreaterThanOrEqual(30);

      // Kept short to fit the shared test timeout under a loaded full run.
      let pool = everything(container);
      for (let step = 0; step < 40; step++) {
        const { elements, roots } = pool;
        const pick = <T>(items: T[]): T => items[Math.floor(next() * items.length)];
        const action = next();
        if (action < 0.25) {
          const target = next() < 0.5 && roots.length ? pick(roots) : pick(elements);
          if (elements.length < 400) addContent(target, next, 2);
        } else if (action < 0.4) {
          const victim = pick(elements);
          if (victim !== container) victim.remove();
        } else if (action < 0.55) {
          // Move a host (and everything in its root) somewhere else.
          const hosts = elements.filter((element) => element.shadowRoot);
          const host = hosts.length ? pick(hosts) : null;
          const destination = pick(elements);
          if (host && destination !== host && !host.contains(destination))
            destination.appendChild(host);
        } else if (action < 0.7) {
          const target = pick(elements);
          target.classList.toggle('mark');
          if (next() < 0.5) target.setAttribute('data-k', 'v');
          else target.removeAttribute('data-k');
        } else if (action < 0.8) {
          // A root attached after its host is already in the page.
          const plain = elements.filter(
            (element) => !element.shadowRoot && element.localName === 'div',
          );
          if (plain.length) addContent(pick(plain).attachShadow({ mode: 'open' }), next, 2);
        } else if (action < 0.9 && roots.length) {
          const root = pick(roots);
          root.replaceChildren();
          addContent(root, next, 3);
        } else {
          const p = document.createElement('p');
          p.className = 'mark';
          (roots.length ? pick(roots) : container).prepend(p);
        }

        // Queries run synchronously after the write, before any observer delivery.
        expectSameAsWalk(document, step);
        expectSameAsWalk(container, step);
        pool = everything(container);
        // The third scope alternates between a shadow root and an element.
        if (step % 2 && pool.roots.length) expectSameAsWalk(pick(pool.roots), step);
        else expectSameAsWalk(pick(pool.elements), step);
      }
    },
  );

  it('never includes an element scope’s own shadow root, as the walk does', () => {
    const host = document.body.appendChild(document.createElement('x-host'));
    host.attachShadow({ mode: 'open' }).innerHTML = '<p class="mark">inside</p>';
    expect(host.querySelector('p.mark')).toBeNull();
    expect(document.querySelector('p.mark')?.textContent).toBe('inside');
  });

  it('leaves Material rendering internals out of page queries, but not direct ones', () => {
    const button = document.body.appendChild(document.createElement('md-icon-button'));
    const buttonRoot = button.attachShadow({ mode: 'open' });
    buttonRoot.innerHTML = '<md-ripple></md-ripple><button class="icon-button"></button>';
    const ripple = buttonRoot.querySelector('md-ripple')!;
    ripple.attachShadow({ mode: 'open' }).innerHTML = '<div class="surface"></div>';
    expect(document.querySelector('button.icon-button')).toBe(buttonRoot.lastElementChild);
    expect(document.querySelector('.surface')).toBeNull();
    expect(ripple.shadowRoot!.querySelector('.surface')).not.toBeNull();
  });

  it('keeps querying detached trees with the full walk', () => {
    const detached = document.createElement('div');
    const host = detached.appendChild(document.createElement('x-host'));
    host.attachShadow({ mode: 'open' }).innerHTML = '<p class="mark">off-page</p>';
    expect(detached.querySelector('p.mark')?.textContent).toBe('off-page');
    expect(document.querySelector('p.mark')).toBeNull();
  });

  it('does not cache selectors whose match changes without a mutation', () => {
    const container = document.body.appendChild(document.createElement('main'));
    for (let i = 0; i < 30; i++) {
      container
        .appendChild(document.createElement('x-host'))
        .attachShadow({ mode: 'open' }).innerHTML = '<input type="checkbox"><p class="mark"></p>';
    }
    const boxes = Array.from(document.querySelectorAll<HTMLInputElement>('input'));
    expect(boxes).toHaveLength(30);
    expect(document.querySelector('input:checked')).toBeNull();
    // The checked property changes without any attribute mutation.
    boxes[3].checked = true;
    expect(document.querySelector('input:checked')).toBe(boxes[3]);
    boxes[3].checked = false;
    boxes[7].checked = true;
    expect(Array.from(document.querySelectorAll('input:checked'))).toEqual([boxes[7]]);
  });

  it('finds a root once an element already in the page upgrades', async () => {
    const element = document.body.appendChild(document.createElement('x-late'));
    expect(document.querySelector('.late')).toBeNull();
    customElements.define(
      'x-late',
      class extends HTMLElement {
        constructor() {
          super();
          this.attachShadow({ mode: 'open' }).innerHTML = '<p class="late">upgraded</p>';
        }
      },
    );
    expect(element.shadowRoot).not.toBeNull();
    await vi.waitFor(() => expect(document.querySelector('.late')?.textContent).toBe('upgraded'));
  });
});

describe('Enterprise observer mirroring through the index', () => {
  it('reports changes in roots that appear, move in or attach later, until disconnect', async () => {
    const seen: Node[] = [];
    const observer = new MutationObserver((records) => {
      for (const record of records) seen.push(record.target);
    });
    const outside = document.body.appendChild(document.createElement('aside'));
    const watched = document.body.appendChild(document.createElement('main'));
    observer.observe(watched, { childList: true, subtree: true, attributes: true });
    try {
      const appended = watched.appendChild(document.createElement('x-host'));
      const appendedRoot = appended.attachShadow({ mode: 'open' });
      const late = outside.appendChild(document.createElement('x-host'));
      const lateRoot = late.attachShadow({ mode: 'open' });
      await Promise.resolve();
      seen.length = 0;

      appendedRoot.appendChild(document.createElement('p'));
      lateRoot.appendChild(document.createElement('p'));
      await Promise.resolve();
      expect(seen).toEqual([appendedRoot]);

      watched.appendChild(late);
      await Promise.resolve();
      seen.length = 0;
      lateRoot.firstElementChild!.setAttribute('data-k', '1');
      await Promise.resolve();
      expect(seen).toEqual([lateRoot.firstElementChild]);

      observer.disconnect();
      seen.length = 0;
      appendedRoot.appendChild(document.createElement('p'));
      await Promise.resolve();
      expect(seen).toEqual([]);
    } finally {
      observer.disconnect();
    }
  });
});
