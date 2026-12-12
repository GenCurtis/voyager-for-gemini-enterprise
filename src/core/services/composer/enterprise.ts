import site from '@/features/plugins/catalog/sites/gemini-enterprise/site.json';
import type { SiteAdapter } from '@/features/plugins/types';

import { hasComposerAttachments } from './draft';
import { isEmptyComposer } from './emptyComposer';
import { findComposer, isPlaceholderParagraph, isShadowProseMirror } from './index';
import { hasPendingComposerUpload } from './sendGuards';

/** A remount can briefly expose two drafts. Refuse an ambiguous or detached editor. */
export function findEnterpriseComposer(
  adapter: Pick<SiteAdapter, 'selectors'> = site,
  doc: Document = document,
): HTMLElement | null {
  const root = adapter.selectors.composerRoot;
  const field = findComposer(adapter, { doc, requireUnique: true });
  return field && root && isShadowProseMirror(field) && field.closest(root) ? field : null;
}

/** Only plain text can be folded by opt-in. Create requires an entirely empty composer. */
export function enterpriseComposerContent(field: HTMLElement): 'empty' | 'text' | 'busy' {
  const root = field.closest(site.selectors.composerRoot);
  if (!root) return 'busy';
  const surface = root.shadowRoot ?? root;
  if (hasPendingComposerUpload(surface) || hasComposerAttachments(surface)) return 'busy';
  const block = field.firstChild;
  if (
    isEmptyComposer(field) ||
    (block instanceof HTMLParagraphElement &&
      block === field.lastChild &&
      isPlaceholderParagraph(block))
  )
    return 'empty';
  // A mention, pasted image or unfamiliar widget may have no text at all.
  return field.querySelector(':not(p, br)') ? 'busy' : 'text';
}
