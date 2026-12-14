/**
 * Live index of the page's open shadow roots, for the Gemini Enterprise
 * isolated-world widening (`enterpriseShadowDom.ts`).
 *
 * Enterprise renders its chat surface in thousands of nested open shadow roots
 * (every Material button adds three). Finding them by walking every element on
 * each query made one document-level query cost milliseconds, and each patched
 * observer walked every added subtree again. The index keeps the roots as the
 * page changes, so queries and observers read a ready list:
 *
 * - One native observer watches the document and every known root for child
 *   and attribute changes. Added subtrees are scanned once for new or moved
 *   hosts. `flush()` applies pending records synchronously (`takeRecords`), so
 *   a query right after a DOM write sees it.
 * - Custom elements without a root are re-checked until they upgrade, and a
 *   slow rescan catches roots attached without any mutation record.
 * - Each change bumps a sequence number and logs the root it touched, so a
 *   cached query re-reads only the roots that changed since it was computed.
 *   Text edits are not watched: no selector depends on them.
 * - `ordered()` lists connected roots in the order the brute-force walk visited
 *   them: each root before the roots nested in it, siblings by host position.
 * - Patched observers subscribe here and are mirrored into each root that
 *   appears under their target later.
 * - The roots of Material's presentational leaves (ripple, focus ring,
 *   elevation, icon) are left out: they hold no content Voyager reads, yet
 *   every button brings three of them. Querying such a root directly still
 *   works through the caller's fallback walk.
 */

export type IndexedRoot = Document | ShadowRoot;
export type RootRange = readonly [start: number, end: number];

const NativeMutationObserver = window.MutationObserver;
const nativeObserve = NativeMutationObserver.prototype.observe;
const nativeDocumentQueryAll = Document.prototype.querySelectorAll;
const nativeFragmentQueryAll = DocumentFragment.prototype.querySelectorAll;
const nativeElementQueryAll = Element.prototype.querySelectorAll;
const nativeMatches = Element.prototype.matches;
const nativeContains = Node.prototype.contains;

const WATCH: MutationObserverInit = { childList: true, subtree: true, attributes: true };
/** Hosts whose shadow trees are rendering internals, never indexed or mirrored. */
const OPAQUE_HOSTS = new Set(['md-ripple', 'md-focus-ring', 'md-elevation', 'md-icon']);
const CHANGE_LOG_LIMIT = 4096;
const UPGRADE_CHECK_MS = 250;
const DEFINED_GRACE_MS = 5000;
const UNDEFINED_GRACE_MS = 30000;
const RESCAN_MS = 15000;

interface Subscription {
  readonly observer: WeakRef<MutationObserver>;
  readonly target: WeakRef<Node>;
  readonly options: MutationObserverInit;
}

type ScanMode = 'added' | 'rescan';

function compareHosts(a: ShadowRoot, b: ShadowRoot): number {
  if (a.host === b.host) return 0;
  return a.host.compareDocumentPosition(b.host) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
}

/** Composed containment that also counts a node's own shadow tree. */
export function composedIncludes(container: Node, node: Node | null): boolean {
  let current: Node | null = node;
  while (current) {
    if (current === container) return true;
    current = current instanceof ShadowRoot ? current.host : current.parentNode;
  }
  return false;
}

export class ShadowRootIndex {
  private readonly roots = new Set<ShadowRoot>();
  private orderedRoots: ShadowRoot[] = [];
  private readonly position = new Map<ShadowRoot, number>();
  private readonly subtreeEnd = new Map<ShadowRoot, number>();
  private children = new Map<IndexedRoot, ShadowRoot[]>();
  private orderStale = true;
  private seq = 0;
  private removalSeq = 0;
  private structureSeq = 0;
  private readonly log: Array<{ seq: number; root: IndexedRoot }> = [];
  private trimmedThrough = 0;
  /** Custom elements without a root yet, with when they were first seen and first seen defined. */
  private readonly upgrades = new Map<Element, { seen: number; defined: number }>();
  private upgradeTimer: ReturnType<typeof setTimeout> | null = null;
  private rescanTimer: ReturnType<typeof setTimeout> | null = null;
  private mutatedSinceRescan = false;
  private readonly subscriptions = new Map<MutationObserver, Subscription[]>();
  private readonly allSubscriptions = new Set<Subscription>();
  private readonly observer: MutationObserver;

  constructor(private readonly doc: Document) {
    this.observer = new NativeMutationObserver((records) => this.apply(records));
    nativeObserve.call(this.observer, doc, WATCH);
    this.scan(doc, 'rescan');
  }

  /**
   * Apply pending DOM changes now. Cheap when nothing changed. Page-world
   * upgrades are picked up by a timer; roots attached in this world arrive
   * through `noteAttached`.
   */
  flush(): void {
    const records = this.observer.takeRecords();
    if (records.length) this.apply(records);
  }

  /** A root attached in this world: index it now if its host is in the page. */
  noteAttached(host: Element): void {
    this.upgrades.delete(host);
    if (OPAQUE_HOSTS.has(host.localName)) return;
    if (host.isConnected && this.isIndexed(host.getRootNode())) this.scan(host, 'added');
  }

  sequence(): number {
    return this.seq;
  }

  removals(): number {
    return this.removalSeq;
  }

  structure(): number {
    return this.structureSeq;
  }

  /** Roots changed after `since`, or null when the log no longer reaches back that far. */
  changedSince(since: number): Set<IndexedRoot> | null {
    if (since < this.trimmedThrough) return null;
    const out = new Set<IndexedRoot>();
    for (let i = this.log.length - 1; i >= 0 && this.log[i].seq > since; i--)
      out.add(this.log[i].root);
    return out;
  }

  ordered(): readonly ShadowRoot[] {
    this.ensureOrder();
    return this.orderedRoots;
  }

  positionOf(root: ShadowRoot): number {
    this.ensureOrder();
    return this.position.get(root) ?? -1;
  }

  isIndexed(root: Node): root is IndexedRoot {
    return root === this.doc || (root instanceof ShadowRoot && this.roots.has(root));
  }

  /**
   * Ranges of `ordered()` holding the roots nested under `scope`, the way the
   * brute-force walk reached them: through hosts that are descendants of the
   * scope, never through an element scope's own shadow root. Null when the
   * scope is not part of the indexed page (detached trees fall back).
   */
  rangesUnder(scope: Node): RootRange[] | null {
    this.ensureOrder();
    if (scope === this.doc) return [[0, this.orderedRoots.length]];
    if (scope instanceof ShadowRoot) {
      const start = this.position.get(scope);
      return start === undefined ? null : [[start + 1, this.subtreeEnd.get(scope)!]];
    }
    if (!(scope instanceof Element) || !scope.isConnected) return null;
    const tree = scope.getRootNode();
    if (!this.isIndexed(tree)) return null;
    let range = this.elementRange(scope, tree);
    if (range === undefined) {
      // A host left the page since the order was built: rebuild once.
      this.orderStale = true;
      this.ensureOrder();
      range = this.elementRange(scope, tree) ?? null;
    }
    return range ? [range] : [];
  }

  /**
   * The run of `tree`'s child roots whose hosts are inside `scope`, null when
   * there is none, undefined when a disconnected host made the order unusable.
   */
  private elementRange(scope: Element, tree: IndexedRoot): RootRange | null | undefined {
    const siblings = this.children.get(tree);
    if (!siblings?.length) return null;
    // Children are in host order and the scope's descendants are contiguous,
    // so the hosts inside the scope form one run: find its first entry.
    let low = 0;
    let high = siblings.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      const host = siblings[middle].host;
      if (!host.isConnected) return undefined;
      if (scope.compareDocumentPosition(host) & Node.DOCUMENT_POSITION_FOLLOWING) high = middle;
      else low = middle + 1;
    }
    let last = low;
    while (last < siblings.length) {
      const host = siblings[last].host;
      if (!host.isConnected) return undefined;
      if (host === scope || !nativeContains.call(scope, host)) break;
      last++;
    }
    if (last === low) return null;
    return [this.position.get(siblings[low])!, this.subtreeEnd.get(siblings[last - 1])!];
  }

  /** Ranges for observers: like `rangesUnder`, plus an element's own shadow tree. */
  observedRangesUnder(target: Node): RootRange[] | null {
    const ranges = this.rangesUnder(target);
    if (!ranges) return null;
    const own = target instanceof Element ? target.shadowRoot : null;
    if (own && this.roots.has(own)) {
      const start = this.position.get(own);
      if (start !== undefined) ranges.push([start, this.subtreeEnd.get(own)!]);
    }
    return ranges;
  }

  /**
   * Mirror a patched observer's `observe()` into the roots under its target,
   * now and as roots appear. Returns false when the target is outside the
   * indexed page, so the caller can fall back.
   */
  subscribe(observer: MutationObserver, target: Node, options: MutationObserverInit): boolean {
    this.flush();
    const ranges = this.observedRangesUnder(target);
    if (!ranges) return false;
    const subscription: Subscription = {
      observer: new WeakRef(observer),
      target: new WeakRef(target),
      options,
    };
    // Observing the same target again replaces its options, as natively.
    const list = (this.subscriptions.get(observer) ?? []).filter((existing) => {
      if (existing.target.deref() !== target) return true;
      this.allSubscriptions.delete(existing);
      return false;
    });
    list.push(subscription);
    this.subscriptions.set(observer, list);
    this.allSubscriptions.add(subscription);
    for (const [start, end] of ranges) {
      for (let i = start; i < end; i++) this.observeRoot(observer, this.orderedRoots[i], options);
    }
    return true;
  }

  unsubscribe(observer: MutationObserver): void {
    const list = this.subscriptions.get(observer);
    if (!list) return;
    this.subscriptions.delete(observer);
    for (const subscription of list) this.allSubscriptions.delete(subscription);
  }

  private observeRoot(
    observer: MutationObserver,
    root: ShadowRoot,
    options: MutationObserverInit,
  ): void {
    try {
      nativeObserve.call(observer, root, options);
    } catch {
      // A root that can no longer be observed is simply left out.
    }
  }

  private mirror(root: ShadowRoot): void {
    if (!this.allSubscriptions.size) return;
    const body = this.doc.body;
    const element = this.doc.documentElement;
    for (const subscription of this.allSubscriptions) {
      const observer = subscription.observer.deref();
      const target = subscription.target.deref();
      if (!observer || !target) {
        this.allSubscriptions.delete(subscription);
        continue;
      }
      const covers =
        target === this.doc ||
        target === body ||
        target === element ||
        composedIncludes(target, root.host);
      if (covers) this.observeRoot(observer, root, subscription.options);
    }
  }

  private touch(root: IndexedRoot): void {
    this.seq++;
    const last = this.log[this.log.length - 1];
    if (last && last.root === root) {
      last.seq = this.seq;
      return;
    }
    this.log.push({ seq: this.seq, root });
    if (this.log.length > CHANGE_LOG_LIMIT) {
      const drop = this.log.length - CHANGE_LOG_LIMIT / 2;
      this.trimmedThrough = this.log[drop - 1].seq;
      this.log.splice(0, drop);
    }
  }

  private apply(records: MutationRecord[]): void {
    if (!this.mutatedSinceRescan) {
      this.mutatedSinceRescan = true;
      this.scheduleRescan();
    }
    for (const record of records) {
      const root = record.target.getRootNode();
      if (this.isIndexed(root)) this.touch(root);
      if (record.type !== 'childList') continue;
      const added = record.addedNodes;
      for (let i = 0; i < added.length; i++) {
        const node = added[i];
        if (node.nodeType === Node.ELEMENT_NODE && node.isConnected)
          this.scan(node as Element, 'added');
      }
      const removed = record.removedNodes;
      let counted = false;
      for (let i = 0; i < removed.length; i++) {
        const node = removed[i];
        if (node.nodeType !== Node.ELEMENT_NODE) continue;
        if (!counted) {
          this.removalSeq++;
          counted = true;
        }
        if (!this.orderStale && this.holdsKnownHost(node as Element)) {
          this.orderStale = true;
          this.structureSeq++;
        }
      }
    }
  }

  /**
   * Find hosts in `start` (and its nested roots). In `added` mode a root seen
   * again was moved with its host; in `rescan` mode known roots are left alone.
   */
  private scan(start: Element | IndexedRoot, mode: ScanMode): void {
    const stack: Array<Element | IndexedRoot> = [start];
    while (stack.length) {
      const container = stack.pop()!;
      if (container instanceof Element) this.visit(container, stack, mode);
      const all =
        container instanceof Document
          ? nativeDocumentQueryAll.call(container, '*')
          : container instanceof ShadowRoot
            ? nativeFragmentQueryAll.call(container, '*')
            : nativeElementQueryAll.call(container, '*');
      for (let i = 0; i < all.length; i++) this.visit(all[i], stack, mode);
    }
  }

  private visit(element: Element, stack: Array<Element | IndexedRoot>, mode: ScanMode): void {
    if (OPAQUE_HOSTS.has(element.localName)) return;
    const shadow = element.shadowRoot;
    if (shadow) {
      const known = this.roots.has(shadow);
      if (!known) {
        this.roots.add(shadow);
        nativeObserve.call(this.observer, shadow, WATCH);
      }
      if (!known || mode === 'added') {
        this.touch(shadow);
        this.orderStale = true;
        this.structureSeq++;
        this.mirror(shadow);
      }
      stack.push(shadow);
    } else if (element.localName.includes('-') && !this.upgrades.has(element)) {
      const now = Date.now();
      this.upgrades.set(element, {
        seen: now,
        defined: nativeMatches.call(element, ':defined') ? now : 0,
      });
      this.scheduleUpgradeCheck();
    }
  }

  /** Whether a removed subtree took indexed roots with it. */
  private holdsKnownHost(element: Element): boolean {
    if (element.shadowRoot && this.roots.has(element.shadowRoot)) return true;
    const all = nativeElementQueryAll.call(element, '*');
    for (let i = 0; i < all.length; i++) {
      const shadow = all[i].shadowRoot;
      if (shadow && this.roots.has(shadow)) return true;
    }
    return false;
  }

  private checkUpgrades(): void {
    const now = Date.now();
    for (const [element, watch] of this.upgrades) {
      if (element.shadowRoot) {
        this.upgrades.delete(element);
        if (element.isConnected) this.scan(element, 'added');
      } else if (!element.isConnected) {
        this.upgrades.delete(element);
      } else if (watch.defined === 0) {
        if (nativeMatches.call(element, ':defined')) watch.defined = now;
        else if (now - watch.seen > UNDEFINED_GRACE_MS) this.upgrades.delete(element);
      } else if (now - watch.defined > DEFINED_GRACE_MS) {
        this.upgrades.delete(element);
      }
    }
  }

  private scheduleUpgradeCheck(): void {
    if (this.upgradeTimer !== null) return;
    this.upgradeTimer = setTimeout(() => {
      this.upgradeTimer = null;
      this.flush();
      this.checkUpgrades();
      if (this.upgrades.size) this.scheduleUpgradeCheck();
    }, UPGRADE_CHECK_MS);
  }

  /** One slow rescan after the page changes; nothing runs while it is static. */
  private scheduleRescan(): void {
    if (this.rescanTimer !== null) return;
    this.rescanTimer = setTimeout(() => {
      this.rescanTimer = null;
      this.mutatedSinceRescan = false;
      this.flush();
      this.scan(this.doc, 'rescan');
      this.prune();
    }, RESCAN_MS);
  }

  private prune(): void {
    let pruned = false;
    for (const root of this.roots) {
      if (!root.host.isConnected) {
        this.roots.delete(root);
        pruned = true;
      }
    }
    if (pruned) {
      this.orderStale = true;
      this.structureSeq++;
    }
  }

  private ensureOrder(): void {
    if (!this.orderStale) return;
    this.orderStale = false;
    const children = new Map<IndexedRoot, ShadowRoot[]>();
    for (const root of this.roots) {
      const host = root.host;
      if (!host.isConnected) {
        this.roots.delete(root);
        continue;
      }
      const parent = host.getRootNode() as IndexedRoot;
      const list = children.get(parent);
      if (list) list.push(root);
      else children.set(parent, [root]);
    }
    for (const list of children.values()) if (list.length > 1) list.sort(compareHosts);
    const ordered: ShadowRoot[] = [];
    this.position.clear();
    this.subtreeEnd.clear();
    const walk = (parent: IndexedRoot): void => {
      const list = children.get(parent);
      if (!list) return;
      for (const root of list) {
        this.position.set(root, ordered.length);
        ordered.push(root);
        walk(root);
        this.subtreeEnd.set(root, ordered.length);
      }
    };
    walk(this.doc);
    this.orderedRoots = ordered;
    this.children = children;
  }

  /** Stop timers; for tests that build more than one index. */
  dispose(): void {
    this.observer.disconnect();
    if (this.upgradeTimer !== null) clearTimeout(this.upgradeTimer);
    if (this.rescanTimer !== null) clearTimeout(this.rescanTimer);
    this.upgradeTimer = null;
    this.rescanTimer = null;
  }
}
