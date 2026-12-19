/**
 * Document order that crosses open shadow roots.
 *
 * `compareDocumentPosition` reports `DOCUMENT_POSITION_DISCONNECTED` when two
 * elements live in different shadow trees, which breaks `sort()` antisymmetry
 * and ordering checks on Enterprise pages. Walk shadow hosts up to the nearest
 * shared tree and compare the two ancestors that actually share it.
 */
function composedPathFromRoot(node: Node): Node[] {
  const path = [node];
  let root = node.getRootNode();
  while (root instanceof ShadowRoot) {
    path.unshift(root.host);
    root = root.host.getRootNode();
  }
  return path;
}

/**
 * Total order comparator for `Array.prototype.sort`:
 * - `-1` when `a` precedes `b` (or contains `b` across shadow hosts)
 * - `1` when `b` precedes `a` (or contains `a` across shadow hosts)
 * - `0` when `a === b` or the two nodes do not share a root document
 */
export function compareComposedOrder(a: Node, b: Node): number {
  if (a === b) return 0;
  const order = a.compareDocumentPosition(b);
  if (!(order & Node.DOCUMENT_POSITION_DISCONNECTED)) {
    if (order & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
    if (order & Node.DOCUMENT_POSITION_PRECEDING) return 1;
    return 0;
  }
  const left = composedPathFromRoot(a);
  const right = composedPathFromRoot(b);
  if (left[0].getRootNode() !== right[0].getRootNode()) return 0;
  const shared = Math.min(left.length, right.length);
  for (let i = 0; i < shared; i++) {
    if (left[i] === right[i]) continue;
    const branchOrder = left[i].compareDocumentPosition(right[i]);
    if (branchOrder & Node.DOCUMENT_POSITION_DISCONNECTED) return 0;
    if (branchOrder & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
    if (branchOrder & Node.DOCUMENT_POSITION_PRECEDING) return 1;
    return 0;
  }
  return left.length < right.length ? -1 : left.length > right.length ? 1 : 0;
}

/** True when `later` comes after `earlier` in composed document order. */
export function followsInComposedTree(earlier: Node, later: Node): boolean {
  return compareComposedOrder(earlier, later) < 0;
}
