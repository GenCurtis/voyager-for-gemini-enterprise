/**
 * Shadow-root aware event targets.
 *
 * A listener outside a shadow tree sees `event.target` and `document.activeElement`
 * retargeted to the shadow host, so an input inside an extension panel looks like a
 * plain `<div>`. Guards that skip "the user is typing" must read through the host.
 */

/** The element the event was dispatched on, even inside an open shadow root. */
export function composedEventTarget(event: Event): EventTarget | null {
  const [origin] = event.composedPath();
  return origin ?? event.target;
}

/** Scroll events do not cross shadow boundaries. Only watch the roots of a visible control. */
export function watchShadowScroll(node: Node, dismiss: () => void): () => void {
  const listeners = new AbortController();
  let root = node.getRootNode();
  while (root instanceof ShadowRoot) {
    root.addEventListener('scroll', dismiss, {
      capture: true,
      passive: true,
      signal: listeners.signal,
    });
    root = root.host.getRootNode();
  }
  return () => listeners.abort();
}

/** The focused element, descending through open shadow roots. */
export function deepActiveElement(root: Document | ShadowRoot = document): Element | null {
  let active = root.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
}

/** The composed target if it is an element, else the deep focused element. */
export function composedTargetElement(event: Event): HTMLElement | null {
  const origin = composedEventTarget(event);
  if (origin instanceof HTMLElement) return origin;
  const active = deepActiveElement();
  return active instanceof HTMLElement ? active : null;
}

/** The editor's selection can live inside a nested shadow root. */
export function editorSelection(field: HTMLElement): Selection | null {
  const tree = field.getRootNode();
  return tree instanceof ShadowRoot &&
    'getSelection' in tree &&
    typeof tree.getSelection === 'function'
    ? (tree.getSelection() as Selection | null)
    : field.ownerDocument.getSelection();
}

/** Chromium projects a selection inside an unopened shadow root onto its host. Follow
 * only the selected branch instead of querying every renderer on each selectionchange. */
export function composedSelectionRange(doc: Document, origin?: EventTarget | null): Range | null {
  const selection = doc.getSelection();
  if (typeof selection?.getComposedRanges !== 'function') {
    const local = origin instanceof HTMLElement ? editorSelection(origin) : selection;
    return local?.rangeCount === 1 ? local.getRangeAt(0) : null;
  }
  const shadowRoots: ShadowRoot[] = [];
  for (;;) {
    const [span, extra] = selection.getComposedRanges({ shadowRoots });
    if (!span || extra || span.collapsed) return null;
    const { startContainer, startOffset, endContainer, endOffset } = span;
    if (startContainer.getRootNode() !== endContainer.getRootNode()) return null;
    if (startContainer === endContainer && endOffset === startOffset + 1) {
      const host = startContainer.childNodes[startOffset];
      if (host instanceof Element && host.shadowRoot) {
        if (shadowRoots.includes(host.shadowRoot)) return null;
        shadowRoots.push(host.shadowRoot);
        continue;
      }
    }
    const range = startContainer.ownerDocument?.createRange();
    if (!range) return null;
    range.setStart(startContainer, startOffset);
    range.setEnd(endContainer, endOffset);
    return range;
  }
}
