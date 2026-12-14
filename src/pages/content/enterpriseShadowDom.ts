/**
 * Gemini Enterprise (vertexaisearch.cloud.google.com) renders its whole chat
 * surface in nested open shadow roots. Voyager's selector engine was written
 * against light-DOM Gemini pages, so on this host every `document.querySelector`
 * would stop at the first `ucs-*` host.
 *
 * This module widens only the content script's isolated world. It never touches
 * the page's own JavaScript: the patch is installed on the prototypes this
 * world sees, and only when the host is the Enterprise app.
 *
 * Queries and observers read the live root index in `enterpriseShadowIndex.ts`
 * instead of walking every element. Results for scopes that span many roots
 * are cached per root and re-read only where the page changed since the last
 * call. Trees the index does not track (detached nodes, other documents,
 * fragments) keep the full walk, which also defines the result order.
 */
import { ShadowRootIndex, type RootRange } from './enterpriseShadowIndex';

const ENTERPRISE_HOST = 'vertexaisearch.cloud.google.com';

type QueryRoot = Document | DocumentFragment | Element;

// Capture the real DOM methods before patching. Looking them up through the
// prototypes later would find our own wrappers and recurse forever.
const nativeDocumentQueryAll = Document.prototype.querySelectorAll;
const nativeDocumentQueryOne = Document.prototype.querySelector;
const nativeFragmentQueryAll = DocumentFragment.prototype.querySelectorAll;
const nativeFragmentQueryOne = DocumentFragment.prototype.querySelector;
const nativeElementQueryAll = Element.prototype.querySelectorAll;
const nativeElementQueryOne = Element.prototype.querySelector;
const nativeElementClosest = Element.prototype.closest;
const nativeContains = Node.prototype.contains;
const nativeAttachShadow = Element.prototype.attachShadow;

/** Scopes spanning at least this many roots cache their results. */
const CACHE_MIN_ROOTS = 24;
const CACHED_SELECTORS_PER_SCOPE = 256;
/**
 * Pseudo-classes whose match can change without a DOM mutation (focus, form
 * state, upgrades, text direction...). Such selectors are never cached.
 */
const VOLATILE_SELECTOR =
  /:(?:hover|focus|focus-within|focus-visible|active|checked|indeterminate|defined|target|target-within|visited|link|any-link|enabled|disabled|valid|invalid|in-range|out-of-range|required|optional|read-only|read-write|placeholder-shown|autofill|default|user-valid|user-invalid|open|closed|popover-open|modal|fullscreen|picture-in-picture|playing|paused|seeking|buffering|stalled|muted|volume-locked|state|current|past|future|empty|blank|dir|has-slotted)(?![\w-])/i;

let installed = false;
let index: ShadowRootIndex | null = null;

interface CachedQuery {
  seq: number;
  removals: number;
  structure: number;
  /** Matches in the scope's own tree. */
  own: Element[];
  /** Matches per nested root that has any. */
  segments: Map<ShadowRoot, Element[]>;
  result: Element[];
}

const queryCache = new WeakMap<QueryRoot, Map<string, CachedQuery>>();
const volatileSelectors = new Map<string, boolean>();

function nativeQueryAll(root: QueryRoot, selector: string): NodeListOf<Element> {
  if (root instanceof Document) return nativeDocumentQueryAll.call(root, selector);
  if (root instanceof DocumentFragment) return nativeFragmentQueryAll.call(root, selector);
  return nativeElementQueryAll.call(root, selector);
}

function nativeQueryOne(root: QueryRoot, selector: string): Element | null {
  if (root instanceof Document) return nativeDocumentQueryOne.call(root, selector);
  if (root instanceof DocumentFragment) return nativeFragmentQueryOne.call(root, selector);
  return nativeElementQueryOne.call(root, selector);
}

function asNodeList<T extends Element>(items: T[]): NodeListOf<T> {
  if (!('item' in items) || typeof items.item !== 'function') {
    Object.defineProperty(items, 'item', {
      configurable: true,
      enumerable: false,
      value: (index: number) => items[index] ?? null,
    });
  }
  return items as T[] & NodeListOf<T>;
}

function isVolatile(selector: string): boolean {
  let volatile = volatileSelectors.get(selector);
  if (volatile === undefined) {
    volatile = VOLATILE_SELECTOR.test(selector);
    if (volatileSelectors.size > 4096) volatileSelectors.clear();
    volatileSelectors.set(selector, volatile);
  }
  return volatile;
}

/**
 * Query the root and every open shadow root below it. Order is depth-first:
 * light descendants first, then each shadow root as its host is encountered.
 * The root element itself is never included, matching querySelectorAll.
 * Used for trees outside the index; it also defines the indexed order.
 */
export function walkQueryAll(root: QueryRoot, selector: string): Element[] {
  const out: Element[] = [];
  const visitedRoots = new WeakSet<DocumentFragment>();

  const visit = (current: QueryRoot): void => {
    for (const element of Array.from(nativeQueryAll(current, selector))) out.push(element);
    for (const element of Array.from(nativeQueryAll(current, '*'))) {
      const shadow = element.shadowRoot;
      if (!shadow || visitedRoots.has(shadow)) continue;
      visitedRoots.add(shadow);
      visit(shadow);
    }
  };

  visit(root);
  return out;
}

function walkQuery(root: QueryRoot, selector: string): Element | null {
  const stack: QueryRoot[] = [root];
  const visitedRoots = new WeakSet<DocumentFragment>();
  while (stack.length > 0) {
    const current = stack.pop()!;
    const found = nativeQueryOne(current, selector);
    if (found) return found;
    // Push shadow roots in reverse document order so the first child is read first.
    const roots: ShadowRoot[] = [];
    for (const element of Array.from(nativeQueryAll(current, '*'))) {
      const shadow = element.shadowRoot;
      if (shadow && !visitedRoots.has(shadow)) {
        visitedRoots.add(shadow);
        roots.push(shadow);
      }
    }
    for (let index = roots.length - 1; index >= 0; index -= 1) stack.push(roots[index]);
  }
  return null;
}

function rootCount(ranges: readonly RootRange[]): number {
  let count = 0;
  for (const [start, end] of ranges) count += end - start;
  return count;
}

function inRanges(position: number, ranges: readonly RootRange[]): boolean {
  for (const [start, end] of ranges) if (position >= start && position < end) return true;
  return false;
}

function scopeTree(scope: QueryRoot): Node {
  return scope instanceof Document || scope instanceof ShadowRoot ? scope : scope.getRootNode();
}

/** Matches of every connected root in `ranges`, in index order. */
function collectSegments(
  idx: ShadowRootIndex,
  ranges: readonly RootRange[],
  selector: string,
): Map<ShadowRoot, Element[]> {
  const ordered = idx.ordered();
  const segments = new Map<ShadowRoot, Element[]>();
  for (const [start, end] of ranges) {
    for (let i = start; i < end; i++) {
      const shadow = ordered[i];
      if (!shadow.host.isConnected) continue;
      const found = nativeFragmentQueryAll.call(shadow, selector);
      if (found.length) segments.set(shadow, Array.from(found));
    }
  }
  return segments;
}

function assemble(
  idx: ShadowRootIndex,
  own: Element[],
  segments: Map<ShadowRoot, Element[]>,
): Element[] {
  const out = own.slice();
  if (!segments.size) return out;
  const roots = [...segments.keys()];
  if (roots.length > 1) roots.sort((a, b) => idx.positionOf(a) - idx.positionOf(b));
  for (const root of roots) {
    const nodes = segments.get(root)!;
    for (let i = 0; i < nodes.length; i++) out.push(nodes[i]);
  }
  return out;
}

function computeQuery(
  idx: ShadowRootIndex,
  scope: QueryRoot,
  selector: string,
  ranges: readonly RootRange[],
): CachedQuery {
  const own = Array.from(nativeQueryAll(scope, selector));
  const segments = collectSegments(idx, ranges, selector);
  return {
    seq: idx.sequence(),
    removals: idx.removals(),
    structure: idx.structure(),
    own,
    segments,
    result: assemble(idx, own, segments),
  };
}

/** Bring a cached result up to date by re-reading only the roots that changed. */
function refreshQuery(
  idx: ShadowRootIndex,
  entry: CachedQuery,
  scope: QueryRoot,
  selector: string,
  ranges: readonly RootRange[],
): CachedQuery {
  const seq = idx.sequence();
  if (entry.seq === seq) return entry;
  const changed = idx.changedSince(entry.seq);
  if (!changed) return computeQuery(idx, scope, selector, ranges);
  const tree = scopeTree(scope);
  let dirty = false;
  for (const root of changed) {
    if (root === tree) {
      entry.own = Array.from(nativeQueryAll(scope, selector));
      dirty = true;
      continue;
    }
    if (!(root instanceof ShadowRoot)) continue;
    const position = idx.positionOf(root);
    const inside = position >= 0 && root.host.isConnected && inRanges(position, ranges);
    if (!inside) {
      if (entry.segments.delete(root)) dirty = true;
      continue;
    }
    const found = nativeFragmentQueryAll.call(root, selector);
    if (found.length) {
      entry.segments.set(root, Array.from(found));
      dirty = true;
    } else if (entry.segments.delete(root)) {
      dirty = true;
    }
  }
  const removals = idx.removals();
  const structure = idx.structure();
  if (entry.removals !== removals || entry.structure !== structure) {
    // Hosts left the page or moved: drop segments that are no longer inside.
    // Deleting the current key while iterating a Map is safe.
    for (const root of entry.segments.keys()) {
      const position = idx.positionOf(root);
      if (position < 0 || !root.host.isConnected || !inRanges(position, ranges)) {
        entry.segments.delete(root);
      }
    }
    entry.removals = removals;
    if (entry.structure !== structure) entry.structure = structure;
    dirty = true;
  }
  entry.seq = seq;
  if (dirty) entry.result = assemble(idx, entry.own, entry.segments);
  return entry;
}

function cachedQuery(
  idx: ShadowRootIndex,
  scope: QueryRoot,
  selector: string,
  ranges: readonly RootRange[],
): CachedQuery {
  let perScope = queryCache.get(scope);
  if (!perScope) {
    perScope = new Map();
    queryCache.set(scope, perScope);
  }
  const previous = perScope.get(selector);
  const entry = previous
    ? refreshQuery(idx, previous, scope, selector, ranges)
    : computeQuery(idx, scope, selector, ranges);
  if (entry !== previous) {
    if (!previous && perScope.size >= CACHED_SELECTORS_PER_SCOPE) {
      perScope.delete(perScope.keys().next().value as string);
    }
    perScope.set(selector, entry);
  }
  return entry;
}

/** Indexed querySelectorAll, or null when the scope is outside the index. */
function indexedQueryAll(scope: QueryRoot, selector: string): Element[] | null {
  const idx = index;
  if (!idx) return null;
  idx.flush();
  const ranges = idx.rangesUnder(scope);
  if (!ranges) return null;
  if (rootCount(ranges) >= CACHE_MIN_ROOTS && !isVolatile(selector)) {
    return cachedQuery(idx, scope, selector, ranges).result.slice();
  }
  const own = Array.from(nativeQueryAll(scope, selector));
  const ordered = idx.ordered();
  for (const [start, end] of ranges) {
    for (let i = start; i < end; i++) {
      const shadow = ordered[i];
      if (!shadow.host.isConnected) continue;
      const found = nativeFragmentQueryAll.call(shadow, selector);
      for (let j = 0; j < found.length; j++) own.push(found[j]);
    }
  }
  return own;
}

/** Indexed querySelector; undefined when the scope is outside the index. */
function indexedQuery(scope: QueryRoot, selector: string): Element | null | undefined {
  const idx = index;
  if (!idx) return undefined;
  idx.flush();
  const ranges = idx.rangesUnder(scope);
  if (!ranges) return undefined;
  if (rootCount(ranges) >= CACHE_MIN_ROOTS && !isVolatile(selector)) {
    return cachedQuery(idx, scope, selector, ranges).result[0] ?? null;
  }
  const own = nativeQueryOne(scope, selector);
  if (own) return own;
  const ordered = idx.ordered();
  for (const [start, end] of ranges) {
    for (let i = start; i < end; i++) {
      const shadow = ordered[i];
      if (!shadow.host.isConnected) continue;
      const found = nativeFragmentQueryOne.call(shadow, selector);
      if (found) return found;
    }
  }
  return null;
}

function deepQueryAll(root: QueryRoot, selector: string): NodeListOf<Element> {
  return asNodeList(indexedQueryAll(root, selector) ?? walkQueryAll(root, selector));
}

function deepQuery(root: QueryRoot, selector: string): Element | null {
  const found = indexedQuery(root, selector);
  return found === undefined ? walkQuery(root, selector) : found;
}

/**
 * Composed containment, one native check per shadow level rather than one
 * step per ancestor. A document contains exactly its connected nodes.
 */
function composedContains(parent: Node, child: Node | null): boolean {
  if (!child) return false;
  if (parent === child) return true;
  if (parent.nodeType === Node.DOCUMENT_NODE) {
    return child.isConnected && child.ownerDocument === parent;
  }
  let node: Node | null = child;
  while (node) {
    const root = node.getRootNode();
    if (root === parent || nativeContains.call(parent, node)) return true;
    node = root instanceof ShadowRoot ? root.host : null;
  }
  return false;
}

function composedClosest(element: Element, selector: string): Element | null {
  const direct = nativeElementClosest.call(element, selector);
  if (direct) return direct;
  let node: Node | null = element;
  while (node) {
    const root: Node = node.getRootNode();
    if (!(root instanceof ShadowRoot)) return null;
    const host: Element = root.host;
    const found = nativeElementClosest.call(host, selector);
    if (found) return found;
    node = host;
  }
  return null;
}

function installQueryPatches(idx: ShadowRootIndex): void {
  const documentQueryAll = Document.prototype.querySelectorAll;
  const documentQueryOne = Document.prototype.querySelector;
  const fragmentQueryAll = DocumentFragment.prototype.querySelectorAll;
  const fragmentQueryOne = DocumentFragment.prototype.querySelector;
  const elementQueryAll = Element.prototype.querySelectorAll;
  const elementQueryOne = Element.prototype.querySelector;

  Document.prototype.querySelectorAll = function (this: Document, selector: string) {
    return deepQueryAll(this, selector);
  } as typeof documentQueryAll;

  Document.prototype.querySelector = function (this: Document, selector: string) {
    return deepQuery(this, selector);
  } as typeof documentQueryOne;

  DocumentFragment.prototype.querySelectorAll = function (
    this: DocumentFragment,
    selector: string,
  ) {
    return deepQueryAll(this, selector);
  } as typeof fragmentQueryAll;

  DocumentFragment.prototype.querySelector = function (this: DocumentFragment, selector: string) {
    return deepQuery(this, selector);
  } as typeof fragmentQueryOne;

  Element.prototype.querySelectorAll = function (this: Element, selector: string) {
    return deepQueryAll(this, selector);
  } as typeof elementQueryAll;

  Element.prototype.querySelector = function (this: Element, selector: string) {
    return deepQuery(this, selector);
  } as typeof elementQueryOne;

  Element.prototype.closest = function (this: Element, selector: string) {
    return composedClosest(this, selector);
  } as typeof Element.prototype.closest;

  Node.prototype.contains = function (this: Node, other: Node | null) {
    return composedContains(this, other);
  } as typeof Node.prototype.contains;

  // Roots attached from this world (Voyager's own UI) are indexed at once.
  Element.prototype.attachShadow = function (this: Element, init: ShadowRootInit) {
    const root = nativeAttachShadow.call(this, init);
    idx.noteAttached(this);
    return root;
  } as typeof Element.prototype.attachShadow;
}

/**
 * `MutationObserver` on document.body cannot see mutations inside a shadow
 * root. Mirror each observe call into every open shadow root under the target,
 * and into roots that appear there later. The callback is untouched: it
 * receives the native records, whose targets are simply inside a shadow tree.
 * Indexed targets are mirrored by the index; others keep the full walk.
 */
function installMutationObserverPatch(idx: ShadowRootIndex): void {
  const NativeMutationObserver = window.MutationObserver;
  const nativeObserve = NativeMutationObserver.prototype.observe;
  const nativeDisconnect = NativeMutationObserver.prototype.disconnect;
  const fallbackOptions = new WeakMap<MutationObserver, MutationObserverInit>();
  const fallbackRoots = new WeakMap<MutationObserver, WeakSet<Node>>();

  function observeFallbackRoot(
    observer: MutationObserver,
    root: Node,
    options: MutationObserverInit,
  ): void {
    let roots = fallbackRoots.get(observer);
    if (!roots) {
      roots = new WeakSet<Node>();
      fallbackRoots.set(observer, roots);
    }
    if (roots.has(root)) return;
    roots.add(root);
    try {
      nativeObserve.call(observer, root, options);
    } catch {
      // A detached or closed root is simply not observable; leave it out.
      roots.delete(root);
    }
  }

  function observeFallbackTree(
    observer: MutationObserver,
    target: Node,
    options: MutationObserverInit,
  ): void {
    if (target instanceof Element && target.shadowRoot) {
      observeFallbackRoot(observer, target.shadowRoot, options);
      observeFallbackTree(observer, target.shadowRoot, options);
    }
    if (
      !(
        target instanceof Document ||
        target instanceof DocumentFragment ||
        target instanceof Element
      )
    ) {
      return;
    }
    for (const element of walkQueryAll(target, '*')) {
      if (element.shadowRoot) observeFallbackRoot(observer, element.shadowRoot, options);
    }
  }

  class EnterpriseMutationObserver extends NativeMutationObserver {
    constructor(callback: MutationCallback) {
      super((records, observer) => {
        // Index and mirror roots added in this batch before the callback reads them.
        idx.flush();
        const options = fallbackOptions.get(observer);
        if (options) {
          for (const record of records) {
            if (record.type !== 'childList') continue;
            for (const node of Array.from(record.addedNodes)) {
              if (node instanceof Element) observeFallbackTree(observer, node, options);
            }
          }
        }
        callback(records, observer);
      });
    }

    observe(target: Node, options?: MutationObserverInit): void {
      const resolved = { ...options };
      nativeObserve.call(this, target, resolved);
      if (idx.subscribe(this, target, resolved)) return;
      fallbackOptions.set(this, resolved);
      observeFallbackTree(this, target, resolved);
    }

    disconnect(): void {
      nativeDisconnect.call(this);
      idx.unsubscribe(this);
      fallbackRoots.delete(this);
      fallbackOptions.delete(this);
    }
  }

  Object.defineProperty(window, 'MutationObserver', {
    configurable: true,
    writable: true,
    value: EnterpriseMutationObserver,
  });
}

export function installEnterpriseShadowDomSupport(hostname: string = location.hostname): void {
  if (installed || hostname !== ENTERPRISE_HOST) return;
  installed = true;
  index = new ShadowRootIndex(document);
  installQueryPatches(index);
  installMutationObserverPatch(index);
}
