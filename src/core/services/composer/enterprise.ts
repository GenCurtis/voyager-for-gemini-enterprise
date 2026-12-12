import site from '@/features/plugins/catalog/sites/gemini-enterprise/site.json';
import type { SiteAdapter } from '@/features/plugins/types';

import { findComposer, isShadowProseMirror } from './index';

/** A remount can briefly expose two drafts. Refuse an ambiguous or detached editor. */
export function findEnterpriseComposer(
  adapter: Pick<SiteAdapter, 'selectors'> = site,
  doc: Document = document,
): HTMLElement | null {
  const root = adapter.selectors.composerRoot;
  const field = findComposer(adapter, { doc, requireUnique: true });
  return field && root && isShadowProseMirror(field) && field.closest(root) ? field : null;
}
