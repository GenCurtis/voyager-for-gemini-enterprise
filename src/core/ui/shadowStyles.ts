/**
 * Document CSS cannot style nodes rendered in open shadow trees. Keep one
 * owned sheet per occupied root and release it when the last target moves.
 */
export function createShadowStyles(css: string, id: string) {
  const styles = new Map<ShadowRoot, HTMLStyleElement>();

  function sync(elements: readonly Element[]): void {
    const roots = new Set<ShadowRoot>();
    for (const element of elements) {
      const root = element.getRootNode();
      if (root instanceof ShadowRoot && root.host.isConnected) roots.add(root);
    }
    for (const [root, style] of styles) {
      if (roots.has(root) && style.parentNode === root) continue;
      style.remove();
      styles.delete(root);
    }
    for (const root of roots) {
      if (styles.has(root)) continue;
      const style = root.ownerDocument.createElement('style');
      style.id = id;
      style.textContent = css;
      root.append(style);
      styles.set(root, style);
    }
  }

  return { sync, dispose: () => sync([]) };
}
