/**
 * Preview search marks in the host transcript, and how the engine tells its
 * own DOM edits (search marks, message timestamps) from the host's, so they
 * never trigger a marker recalc.
 */

import { isEnterpriseDocument } from '@/core/services/enterpriseChatRoute';

import { enterprisePromptBody } from './enterprisePromptBody';

export const SEARCH_HIGHLIGHT_CLASS = 'timeline-search-highlight';
const SELF_INJECTED = `.gv-timestamp, .${SEARCH_HIGHLIGHT_CLASS}`;
const ENTERPRISE_NON_TEXT =
  'button, [role="button"], [hidden], [aria-hidden="true"], style, script, math, .katex, .gv-user-latex-inline, .gv-user-latex-display';

/** Unwrap every search mark under `container`, restoring its text. */
export function clearSearchHighlights(container: ParentNode | null): void {
  const marks = container?.querySelectorAll(`mark.${SEARCH_HIGHLIGHT_CLASS}`);
  if (!marks || marks.length === 0) return;
  marks.forEach((mark) => {
    const parent = mark.parentNode;
    if (!parent) return;
    parent.replaceChild(document.createTextNode(mark.textContent || ''), mark);
    parent.normalize();
  });
}

/** Wrap each case-insensitive match of `query` inside the elements in a search mark. */
export function highlightSearchText(elements: Iterable<HTMLElement>, query: string): void {
  if (!query) return;
  const pattern = literalSearchPattern(query);
  for (const element of elements) {
    if (!element) continue;
    // TreeWalker stops at shadow boundaries. Follow exactly the renderer used by
    // the rail summary and leave toolbar-only or still mounting questions alone.
    const enterprise = isEnterpriseDocument(element.ownerDocument);
    const root = enterprise ? enterprisePromptBody(element) : element;
    if (!root) continue;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const matches: { node: Text; index: number; length: number }[] = [];
    let node: Text | null;
    while ((node = walker.nextNode() as Text | null)) {
      if (enterprise && node.parentElement?.closest(ENTERPRISE_NON_TEXT)) continue;
      for (const match of node.data.matchAll(pattern)) {
        matches.push({ node, index: match.index, length: match[0].length });
      }
    }
    // Process in reverse to keep offsets stable even for multiple matches in one text node
    for (let i = matches.length - 1; i >= 0; i--) {
      const { node: textNode, index: matchIdx, length } = matches[i];
      textNode.splitText(matchIdx + length);
      const matchText = textNode.splitText(matchIdx);
      const mark = document.createElement('mark');
      mark.className = SEARCH_HIGHLIGHT_CLASS;
      if (enterprise) {
        // The document's mark selector cannot reach into ucs-fast-markdown.
        mark.style.backgroundColor = 'var(--gv-timeline-search-highlight)';
        mark.style.color = 'inherit';
      }
      mark.textContent = matchText.textContent;
      matchText.parentNode!.replaceChild(mark, matchText);
    }
  }
}

export function isSelfInjectedMutationNode(node: Node): boolean {
  if (node instanceof HTMLElement) {
    return (
      node.classList.contains('gv-timestamp') ||
      node.classList.contains(SEARCH_HIGHLIGHT_CLASS) ||
      !!node.closest(SELF_INJECTED)
    );
  }

  if (node.nodeType === Node.TEXT_NODE) {
    return !!node.parentElement?.closest(SELF_INJECTED);
  }

  return false;
}

/**
 * True when every record was caused by the timeline's own DOM injections
 * (message timestamps or search-highlight marks). Those mutations must not
 * re-trigger a full marker recalc.
 */
export function areSelfInjectedMutations(records: readonly MutationRecord[]): boolean {
  if (records.length === 0) return false;

  return records.every((record) => {
    if (record.type !== 'childList') return false;

    const changedNodes = [...Array.from(record.addedNodes), ...Array.from(record.removedNodes)];
    if (changedNodes.length === 0) return false;

    return changedNodes.every((node) => isSelfInjectedMutationNode(node));
  });
}

/**
 * Whether records taken right after a highlight edit hold a host change.
 * Highlighting splits text nodes inside message elements, so plain text-node
 * changes count as the timeline's own within that synchronous window only.
 */
export function hasForeignHighlightRecords(records: readonly MutationRecord[]): boolean {
  return records.some((record) => {
    if (record.type !== 'childList') return true;
    const changedNodes = [...Array.from(record.addedNodes), ...Array.from(record.removedNodes)];
    return changedNodes.some(
      (node) => node.nodeType !== Node.TEXT_NODE && !isSelfInjectedMutationNode(node),
    );
  });
}

export function literalSearchPattern(query: string): RegExp {
  const literal = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(literal, 'giu');
}
