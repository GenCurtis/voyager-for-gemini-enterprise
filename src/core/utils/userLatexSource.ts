/** Set by the user-LaTeX renderer on an element it rendered; holds the text it replaced. */
export const USER_LATEX_ORIGINAL_ATTRIBUTE = 'data-user-latex-original';

/**
 * Which renderer holds an element: the native module and each plugin
 * activation stamp their own token before touching it, and only that token's
 * holder may render, restore or release it.
 */
export const USER_LATEX_OWNER_ATTRIBUTE = 'data-user-latex-owner';

let ownerSerial = 0;

/** A token no other renderer on this page holds, `label` kept for debugging. */
export function createUserLatexOwner(label: string): string {
  ownerSerial += 1;
  return `${label}:${ownerSerial}:${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Whether `element` still shows the renderer's output. Once the host repaints
 * it (React writing an edited message over the same element), its
 * {@link USER_LATEX_ORIGINAL_ATTRIBUTE} describes text that is no longer there.
 */
export function hasUserLatexRendering(element: Element): boolean {
  // Only a direct child is our output. A nested shadow tree can rescope a selector query.
  return Array.from(element.children).some((child) => child.matches('[class^="gv-user-latex-"]'));
}

/** Ignore a stale marker when the host has already repainted an edited message. */
export function renderedUserLatexSource(element: Element): string | null {
  const original = element.getAttribute(USER_LATEX_ORIGINAL_ATTRIBUTE);
  return original !== null && hasUserLatexRendering(element) ? original : null;
}

/**
 * `node.textContent` as the user typed it: each rendered formula reads back as
 * its LaTeX source, so hashes and comparisons see one text before and after
 * rendering.
 */
export function textWithLatexSource(node: Node): string {
  if (!(node instanceof Element)) return node.textContent ?? '';
  const original = renderedUserLatexSource(node);
  if (original !== null) return original;
  if (!node.querySelector(`[${USER_LATEX_ORIGINAL_ATTRIBUTE}]`)) return node.textContent ?? '';
  let text = '';
  node.childNodes.forEach((child) => {
    // Element textContent leaves out comments and processing instructions.
    if (child.nodeType === Node.COMMENT_NODE) return;
    if (child.nodeType === Node.PROCESSING_INSTRUCTION_NODE) return;
    text += textWithLatexSource(child);
  });
  return text;
}
