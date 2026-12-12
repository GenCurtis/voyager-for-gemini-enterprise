import type { HighlightAccountScope } from '@/core/types/highlight';
import { hashString53 } from '@/core/utils/hash';

import {
  ENTERPRISE_CONVERSATION_PREFIX,
  ENTERPRISE_ORIGIN,
  ENTERPRISE_SITE_ID,
  enterpriseChatRoute,
  enterpriseSession,
} from './enterpriseChatRoute';

const prefix = `${ENTERPRISE_SITE_ID}:`;

// Account keys are never shared with the profile's email/default aliases.
function scopeFor(path: string): HighlightAccountScope | null {
  const route = enterpriseChatRoute(path);
  if (!route || /[%\\?#]/u.test(path)) return null;
  const routeUserId = route.scope.split('/')[2];
  const accountId = Number(routeUserId);
  if (!Number.isSafeInteger(accountId)) return null;
  return {
    platform: ENTERPRISE_SITE_ID,
    accountKey: prefix + route.scope,
    accountId,
    routeUserId,
  };
}

function target(href: string) {
  if (typeof href !== 'string') return null;
  const session = enterpriseSession(href);
  if (!session) return null;
  // An imported route must not become a different scope through URL normalization.
  if (href.split(/[?#]/, 1)[0].replace(/\/$/, '') !== ENTERPRISE_ORIGIN + session.path) return null;
  const scope = scopeFor(session.path);
  return scope && { scope, conversationId: session.key };
}

export function enterpriseHighlightScope(href: string): HighlightAccountScope | null {
  return target(href)?.scope ?? null;
}

export function isEnterpriseHighlightScope(scope: HighlightAccountScope): boolean {
  if (scope.platform !== ENTERPRISE_SITE_ID || typeof scope.accountKey !== 'string') return false;
  const expected = scopeFor(scope.accountKey.slice(prefix.length));
  return (
    !!expected &&
    expected.accountKey === scope.accountKey &&
    expected.accountId === scope.accountId &&
    expected.routeUserId === scope.routeUserId
  );
}

// The hyphen cannot occur in legacy v1 base-36 hashes or Drive account names.
export function enterpriseHighlightHash(accountKey: string): string {
  return `ge-${hashString53(accountKey)}`;
}

export function isEnterpriseHighlightHash(value: string): boolean {
  return /^ge-[a-z0-9]{1,11}$/u.test(value);
}

export function matchesEnterpriseHighlight(
  href: string,
  conversationId: string,
  accountHash: string,
): boolean {
  const expected = target(href);
  return (
    !!expected &&
    expected.conversationId === conversationId &&
    enterpriseHighlightHash(expected.scope.accountKey) === accountHash
  );
}

/** Stored operations have only the conversation key, without its source URL. */
export function matchesEnterpriseHighlightKey(
  conversationId: string,
  accountHash: string,
): boolean {
  if (!conversationId.startsWith(ENTERPRISE_CONVERSATION_PREFIX)) return false;
  const path = conversationId.slice(ENTERPRISE_CONVERSATION_PREFIX.length);
  return matchesEnterpriseHighlight(ENTERPRISE_ORIGIN + path, conversationId, accountHash);
}
