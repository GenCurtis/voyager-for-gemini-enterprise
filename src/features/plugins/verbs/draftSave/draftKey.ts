/**
 * Where a catalog site's draft lives: `gvDraft:<siteId>:conv:<id>` for a
 * conversation and `gvDraft:<siteId>:new` for a new-chat composer. Each site
 * prunes only its own keys, leaving Gemini's `gvDraft_<path>` entries alone.
 */
import { enterpriseChatRoute } from '@/core/services/enterpriseChatRoute';
import { StorageKeys } from '@/core/types/common';
import { isEphemeralChat } from '@/features/plugins/sends/trackUserSends';
import { parseSiteConversation } from '@/features/plugins/sites/siteConversation';
import type { SiteAdapter } from '@/features/plugins/types';

export type DraftSite = Pick<SiteAdapter, 'id' | 'conversationIdPattern'>;

/** The existing storage key for a new chat, including supported project starts. */
export const NEW_CHAT_DRAFT = 'new';

// Some sites reuse their chat editor in separate tools. Only the packaged
// path may access the home draft on these sites, regardless of selector updates.
const NEW_CHAT_DRAFT_PATHS = new Map([
  ['kimi', '/'],
  ['grok', '/'],
]);

/** The storage prefix of one site's drafts. */
export function siteDraftPrefix(siteId: string): string {
  return `${StorageKeys.SITE_DRAFT_PREFIX}${siteId}:`;
}

/**
 * The draft key after the site prefix. Temporary chats and separate tools
 * must never read or overwrite a new-chat draft.
 */
export function draftKeyFor(
  site: DraftSite,
  location: Pick<Location, 'href' | 'pathname'>,
): string | null {
  if (isEphemeralChat(site.id)) return null;
  if (site.id === 'gemini-enterprise') {
    // A session id alone cannot distinguish accounts or Enterprise organizations.
    let url: URL;
    try {
      url = new URL(location.href);
    } catch {
      return null;
    }
    if (url.origin !== 'https://vertexaisearch.cloud.google.com') return null;
    const path = url.pathname.replace(/\/$/, '');
    const route = enterpriseChatRoute(path);
    if (!route) return null;
    return route.session ? `conv:${path}` : `new:${path}`;
  }
  const conversation = parseSiteConversation(
    { siteId: site.id, conversationIdPattern: site.conversationIdPattern },
    location.href,
  );
  if (conversation) return `conv:${conversation.id}`;
  const home = NEW_CHAT_DRAFT_PATHS.get(site.id);
  return home === undefined || home === location.pathname ? NEW_CHAT_DRAFT : null;
}

/** A confirmed first send may retire only the home draft of the same account and organization. */
export function opensDraftConversation(previous: string | null, next: string | null): boolean {
  if (!previous || !next) return false;
  if (previous === NEW_CHAT_DRAFT) return next.startsWith('conv:');
  return previous.startsWith('new:') && next.startsWith(`conv:${previous.slice(4)}/r/session/`);
}
