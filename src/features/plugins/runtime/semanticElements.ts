import { resolveGeminiCodeHosts } from '@/core/gemini/code/hosts';
import { getGeminiSelectorView } from '@/core/gemini/selectors';
import { logger } from '@/core/services/LoggerService';

import type { SelectorRef, SiteAdapter } from '../types';

/** Null leaves the caller's existing packaged or other-site query untouched. */
export function resolveSemanticElements(
  doc: Document,
  adapter: SiteAdapter | null,
  key: string,
): readonly Element[] | null {
  // Custom adapter targets must agree with collapse, diagrams and Site Check.
  if (
    adapter?.id !== 'gemini' ||
    key !== 'codeBlock' ||
    adapter.selectors.codeBlock !== 'code-block'
  )
    return null;
  const view = getGeminiSelectorView();
  if (!view.remoteKeys.has('code.host')) return null;
  return resolveGeminiCodeHosts(doc, view).value;
}

/** The elements a declarative op addresses: a semantic key or a CSS selector. */
export function queryOpTargets(
  doc: Document,
  adapter: SiteAdapter | null,
  siteId: string | undefined,
  ref: SelectorRef,
): Element[] {
  if (ref.kind === 'semantic') {
    const elements = resolveSemanticElements(doc, adapter, ref.key);
    if (elements) return [...elements];
  }
  let selector: string | undefined;
  if (ref.kind === 'css') {
    selector = ref.selector;
  } else {
    selector = adapter?.selectors[ref.key];
    if (!selector) {
      logger.warn('Unknown semantic selector key', { key: ref.key, site: siteId ?? 'none' });
      return [];
    }
  }
  if (!selector) return [];
  try {
    const found = doc.querySelectorAll(selector);
    // The Enterprise widening already returns a fresh array; copy only NodeLists.
    return Array.isArray(found) ? found : Array.from(found);
  } catch {
    logger.warn('Invalid selector', { selector });
    return [];
  }
}
