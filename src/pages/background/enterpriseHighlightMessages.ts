import {
  ENTERPRISE_CONVERSATION_PREFIX,
  ENTERPRISE_ORIGIN,
  ENTERPRISE_SITE_ID,
  enterpriseSession,
} from '@/core/services/enterpriseChatRoute';
import {
  enterpriseHighlightScope,
  matchesEnterpriseHighlight,
  matchesEnterpriseHighlightKey,
} from '@/core/services/enterpriseHighlightScope';
import {
  HighlightAnnotationError,
  getHighlightAccountHash,
  isObject,
} from '@/core/services/highlightAnnotationData';
import type { HighlightAccountScope, HighlightMessage } from '@/core/types/highlight';

import { isTrustedExtensionPageSender } from './runtimeMessageRouting';

// A redeemed panel is trusted for ordinary Library actions, but still embedded in a web page.
export function isStandaloneHighlightManager(sender: chrome.runtime.MessageSender): boolean {
  return (
    isTrustedExtensionPageSender(sender) &&
    (sender.frameId === undefined || sender.frameId === 0) &&
    (!sender.tab || !!sender.tab.url?.startsWith(chrome.runtime.getURL('')))
  );
}

function deny(): never {
  throw new HighlightAnnotationError('INVALID_SCOPE', 'Invalid Enterprise highlight session');
}

function isEnterpriseUrl(value: unknown): boolean {
  return typeof value === 'string' && value.startsWith(ENTERPRISE_ORIGIN + '/');
}

function addressesEnterprise(value: unknown): boolean {
  return (
    isObject(value) &&
    (value.platform === ENTERPRISE_SITE_ID ||
      (typeof value.conversationId === 'string' &&
        value.conversationId.startsWith(ENTERPRISE_CONVERSATION_PREFIX)) ||
      isEnterpriseUrl(value.pageUrl) ||
      isEnterpriseUrl(value.conversationUrl))
  );
}

function checkRoute(value: unknown, conversationId: string, accountHash: string): void {
  if (!isObject(value)) return;
  if (
    (value.conversationId !== undefined && value.conversationId !== conversationId) ||
    (value.platform !== undefined && value.platform !== ENTERPRISE_SITE_ID) ||
    (value.accountHash !== undefined && value.accountHash !== accountHash)
  ) {
    deny();
  }
  for (const url of [value.pageUrl, value.conversationUrl]) {
    if (
      url !== undefined &&
      (typeof url !== 'string' || !matchesEnterpriseHighlight(url, conversationId, accountHash))
    ) {
      deny();
    }
  }
}

/** Returns only browser-derived scopes. Global Library operations have separate sender checks. */
export function authorizeEnterpriseHighlight(
  type: HighlightMessage['type'],
  payload: Record<string, unknown>,
  sender: chrome.runtime.MessageSender,
): HighlightAccountScope | null {
  if (type === 'gv.highlight.listAll' || type === 'gv.highlight.clearAllAccounts') return null;
  const { scope, input, patch, conversationId, accountHash } = payload;
  if (type === 'gv.highlight.updateStored' || type === 'gv.highlight.deleteStored') {
    if (!addressesEnterprise(payload) && !addressesEnterprise(patch)) return null;
    if (
      !isStandaloneHighlightManager(sender) ||
      payload.platform !== ENTERPRISE_SITE_ID ||
      typeof conversationId !== 'string' ||
      typeof accountHash !== 'string' ||
      !matchesEnterpriseHighlightKey(conversationId, accountHash)
    ) {
      deny();
    }
    checkRoute(payload, conversationId, accountHash);
    checkRoute(patch, conversationId, accountHash);
    return null;
  }

  const href = sender.tab?.url;
  if (
    !isEnterpriseUrl(href) &&
    !isEnterpriseUrl(sender.url) &&
    sender.origin !== ENTERPRISE_ORIGIN &&
    ![scope, payload, input, patch].some(addressesEnterprise)
  ) {
    return null;
  }

  if (
    sender.id !== chrome.runtime.id ||
    sender.frameId !== 0 ||
    typeof sender.tab?.id !== 'number' ||
    !href ||
    (sender.origin !== undefined && sender.origin !== ENTERPRISE_ORIGIN) ||
    ![
      'gv.highlight.list',
      'gv.highlight.create',
      'gv.highlight.update',
      'gv.highlight.delete',
    ].includes(type)
  ) {
    deny();
  }
  const expected = enterpriseHighlightScope(href);
  const key = enterpriseSession(href)?.key;
  if (
    !expected ||
    !key ||
    !isObject(scope) ||
    'accountHash' in scope ||
    scope.platform !== expected.platform ||
    scope.accountKey !== expected.accountKey ||
    scope.accountId !== expected.accountId ||
    scope.routeUserId !== expected.routeUserId
  ) {
    deny();
  }
  const hash = getHighlightAccountHash(expected);
  if (sender.url !== undefined && !matchesEnterpriseHighlight(sender.url, key, hash)) deny();
  if (type === 'gv.highlight.create') {
    if (
      !isObject(input) ||
      input.conversationId !== key ||
      typeof input.conversationUrl !== 'string'
    ) {
      deny();
    }
    checkRoute(input, key, hash);
  } else if (conversationId !== key) deny();
  checkRoute(payload, key, hash);
  checkRoute(patch, key, hash);
  return expected;
}
