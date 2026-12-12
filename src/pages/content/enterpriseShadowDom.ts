/**
 * Gemini Enterprise (vertexaisearch.cloud.google.com) renders its whole chat
 * surface in nested open shadow roots. Voyager's selector engine was written
 * against light-DOM Gemini pages, so on this host every `document.querySelector`
 * would stop at the first `ucs-*` host.
 *
 * This module widens only the content script's isolated world. It never touches
 * the page's own JavaScript: the patch is installed on the prototypes this
 * world sees, and only when the host is the Enterprise app.
 */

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

let installed = false;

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

/**
 * Query the root and every open shadow root below it. Order is depth-first:
 * light descendants first, then each shadow root as its host is encountered.
 * The root element itself is never included, matching querySelectorAll.
 */
function deepQueryAll(root: QueryRoot, selector: string): Element[] {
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

function deepQuery(root: QueryRoot, selector: string): Element | null {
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

function composedContains(parent: Node, child: Node | null): boolean {
  let node: Node | null = child;
  while (node) {
    if (node === parent) return true;
    if (node instanceof ShadowRoot) {
      node = node.host;
      continue;
    }
    node = node.parentNode;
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

function installQueryPatches(): void {
  const documentQueryAll = Document.prototype.querySelectorAll;
  const documentQueryOne = Document.prototype.querySelector;
  const fragmentQueryAll = DocumentFragment.prototype.querySelectorAll;
  const fragmentQueryOne = DocumentFragment.prototype.querySelector;
  const elementQueryAll = Element.prototype.querySelectorAll;
  const elementQueryOne = Element.prototype.querySelector;

  Document.prototype.querySelectorAll = function (this: Document, selector: string) {
    return asNodeList(deepQueryAll(this, selector));
  } as typeof documentQueryAll;

  Document.prototype.querySelector = function (this: Document, selector: string) {
    return deepQuery(this, selector);
  } as typeof documentQueryOne;

  DocumentFragment.prototype.querySelectorAll = function (
    this: DocumentFragment,
    selector: string,
  ) {
    return asNodeList(deepQueryAll(this, selector));
  } as typeof fragmentQueryAll;

  DocumentFragment.prototype.querySelector = function (this: DocumentFragment, selector: string) {
    return deepQuery(this, selector);
  } as typeof fragmentQueryOne;

  Element.prototype.querySelectorAll = function (this: Element, selector: string) {
    return asNodeList(deepQueryAll(this, selector));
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
}

/**
 * `MutationObserver` on document.body cannot see mutations inside a shadow
 * root. Mirror each observe call into every open shadow root under the target,
 * and adopt roots added later. The callback is untouched: it receives the
 * native records, whose targets are simply inside a shadow tree.
 */
function installMutationObserverPatch(): void {
  const NativeMutationObserver = window.MutationObserver;
  const nativeObserve = NativeMutationObserver.prototype.observe;
  const nativeDisconnect = NativeMutationObserver.prototype.disconnect;
  const optionsByObserver = new WeakMap<MutationObserver, MutationObserverInit>();
  const rootsByObserver = new WeakMap<MutationObserver, WeakSet<Node>>();

  function optionsOf(observer: MutationObserver): MutationObserverInit {
    return optionsByObserver.get(observer) ?? { childList: true, subtree: true };
  }

  function rootsOf(observer: MutationObserver): WeakSet<Node> {
    let roots = rootsByObserver.get(observer);
    if (!roots) {
      roots = new WeakSet<Node>();
      rootsByObserver.set(observer, roots);
    }
    return roots;
  }

  function observeRoot(
    observer: MutationObserver,
    root: Node,
    options: MutationObserverInit,
  ): void {
    const roots = rootsOf(observer);
    if (roots.has(root)) return;
    roots.add(root);
    try {
      nativeObserve.call(observer, root, options);
    } catch {
      // A detached or closed root is simply not observable; leave it out.
      roots.delete(root);
    }
  }

  function observeTree(
    observer: MutationObserver,
    target: Node,
    options: MutationObserverInit,
  ): void {
    if (target instanceof Element && target.shadowRoot) {
      observeRoot(observer, target.shadowRoot, options);
      // The host's own query sees light descendants only. Its shadow tree may
      // already contain nested renderers when this host is first attached.
      observeTree(observer, target.shadowRoot, options);
    }
    if (!('querySelectorAll' in target)) return;
    for (const element of Array.from(
      (target as Document | DocumentFragment | Element).querySelectorAll('*'),
    )) {
      if (element.shadowRoot) observeRoot(observer, element.shadowRoot, options);
    }
  }

  class EnterpriseMutationObserver extends NativeMutationObserver {
    constructor(callback: MutationCallback) {
      super((records, observer) => {
        const options = optionsOf(observer);
        for (const record of records) {
          if (record.type !== 'childList') continue;
          for (const node of Array.from(record.addedNodes)) {
            if (node instanceof Element) observeTree(observer, node, options);
          }
        }
        callback(records, observer);
      });
    }

    observe(target: Node, options?: MutationObserverInit): void {
      const resolved = { ...options };
      optionsByObserver.set(this, resolved);
      nativeObserve.call(this, target, resolved);
      observeTree(this, target, resolved);
    }

    disconnect(): void {
      nativeDisconnect.call(this);
      rootsByObserver.delete(this);
      optionsByObserver.delete(this);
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
  installQueryPatches();
  installMutationObserverPatch();
}
