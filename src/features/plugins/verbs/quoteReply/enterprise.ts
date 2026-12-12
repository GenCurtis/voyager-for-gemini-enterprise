/** Scroll events stay within their own shadow tree. Listen only while Quote is visible. */
export function watchSelectionScroll(range: Range, hide: () => void): () => void {
  const listeners = new AbortController();
  let root = range.startContainer.getRootNode();
  while (root instanceof ShadowRoot) {
    root.addEventListener('scroll', hide, {
      capture: true,
      passive: true,
      signal: listeners.signal,
    });
    root = root.host.getRootNode();
  }
  return () => listeners.abort();
}
