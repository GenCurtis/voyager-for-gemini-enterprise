import {
  findComposer,
  isPlaceholderParagraph,
  isShadowProseMirror,
} from '@/core/services/composer';
import { isEmptyComposer } from '@/core/services/composer/emptyComposer';
import { hasPendingComposerUpload } from '@/core/services/composer/sendGuards';
import { enterpriseChatRoute, isEnterpriseDocument } from '@/core/services/enterpriseChatRoute';
import site from '@/features/plugins/catalog/sites/gemini-enterprise/site.json';

import { isRendered } from '../export/adapter/chatgptThread';
import type { NewChatTarget } from './newChat';

/** A renderer inside a visible shadow tree can still belong to a hidden conversation. */
export function visibleEnterpriseChatContent(element: Element): boolean {
  if (element.closest(`[inert], [aria-hidden="true"], ${site.selectors.thinkingBlock}`))
    return false;
  while (isRendered(element)) {
    const root = element.getRootNode();
    if (!(root instanceof ShadowRoot)) return true;
    element = root.host;
  }
  return false;
}

/** Only the application's own new-chat link can switch a session to its home. */
export const enterpriseCreationTarget: NewChatTarget = {
  history: false,
  path: ({ pathname }) => enterpriseChatRoute(pathname)?.scope ?? '',
  link(doc) {
    if (!isEnterpriseDocument(doc)) return null;
    const route = enterpriseChatRoute(doc.location.pathname);
    if (!route?.session) return null;
    const links = doc.querySelectorAll<HTMLAnchorElement>('.nav-panel > a.new-chat-button[href]');
    const candidates = Array.from(links).filter((link) => {
      const root = link.getRootNode();
      if (!(root instanceof ShadowRoot) || !root.host.matches(site.selectors.sidebar)) return false;
      if (
        link.target ||
        link.hasAttribute('download') ||
        link.closest('[inert],[hidden],[aria-disabled="true"]')
      )
        return false;
      return (
        link.origin === doc.location.origin &&
        !link.username &&
        !link.password &&
        link.pathname.replace(/\/$/, '') === route.scope
      );
    });
    return candidates.length === 1 ? candidates[0] : null;
  },
};

export function findEnterpriseCreationComposer(): HTMLElement | null {
  const field = findComposer(site, { requireUnique: true });
  return field && isShadowProseMirror(field) && field.closest(site.selectors.composerRoot)
    ? field
    : null;
}

export function emptyEnterpriseCreationComposer(field: HTMLElement): boolean {
  const root = field.closest(site.selectors.composerRoot);
  if (!root || hasPendingComposerUpload(root.shadowRoot ?? root)) return false;
  const block = field.firstChild;
  return (
    isEmptyComposer(field) ||
    (block instanceof HTMLParagraphElement &&
      block === field.lastChild &&
      isPlaceholderParagraph(block))
  );
}
