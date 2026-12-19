/**
 * Shadow-root helpers for the answer-outline primitive. Standard Gemini uses
 * the light DOM; Gemini Enterprise renders answers in nested open shadow roots.
 */

/**
 * Is `bar` after `body` in composed document order? Enterprise nests the
 * answer body and its action bar in different open shadow roots, where
 * `compareDocumentPosition` reports them as disconnected. Walk the body up to
 * the bar's root, then compare the two siblings that actually share a tree.
 */
export function follows(body: Element, bar: Element): boolean {
  const barRoot = bar.getRootNode();
  let node: Element = body;
  while (true) {
    const root = node.getRootNode();
    if (root === barRoot)
      return !!(node.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (!(root instanceof ShadowRoot)) return false;
    node = root.host;
  }
}

/**
 * Descendants of `element` including its own open shadow tree, the way a
 * turn host owns the answer body and action bar inside that shadow root.
 * `element.querySelectorAll` deliberately stops at the element's own shadow
 * boundary, so include that root explicitly.
 */
export function inside(element: Element, selector: string): Element[] {
  const shadow = element.shadowRoot;
  return [
    ...element.querySelectorAll(selector),
    ...(shadow ? shadow.querySelectorAll(selector) : []),
  ];
}
