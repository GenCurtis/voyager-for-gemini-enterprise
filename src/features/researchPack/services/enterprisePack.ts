import {
  ENTERPRISE_ORIGIN,
  ENTERPRISE_SITE_ID,
  enterpriseChatRoute,
} from '@/core/services/enterpriseChatRoute';
import { StorageKeys } from '@/core/types/common';

import { safeHttpUrl } from './citations';

const enterpriseHost = new URL(ENTERPRISE_ORIGIN).hostname;
// Separate from the global key and :acct: hashes, which are controlled by Gemini's isolation setting.
const prefix = `${StorageKeys.RESEARCH_PACK}:${ENTERPRISE_SITE_ID}:`;

export interface EnterprisePackPage {
  key: string;
  session?: string;
}

/** Only canonical workspace/session URLs are usable. A normalized '..' must not select a different team. */
export function enterpriseResearchPackPage(href: string): EnterprisePackPage | null {
  if (typeof href !== 'string' || !href.startsWith(ENTERPRISE_ORIGIN + '/')) return null;
  const path = href.slice(ENTERPRISE_ORIGIN.length).split(/[?#]/, 1)[0];
  const route = enterpriseChatRoute(path);
  if (!route || !Number.isSafeInteger(Number(route.scope.split('/')[2])) || /[%\\]/.test(path)) {
    return null;
  }
  if (new URL(href).pathname !== path) return null;
  return { key: prefix + route.scope, session: route.session };
}

export function enterpriseResearchPackKey(href: string): string | null {
  return enterpriseResearchPackPage(href)?.key ?? null;
}

export function isEnterpriseResearchPackKey(key: string): boolean {
  return (
    key.startsWith(prefix) &&
    enterpriseResearchPackKey(ENTERPRISE_ORIGIN + key.slice(prefix.length)) === key
  );
}

/** An Enterprise item must come from a session of this exact workspace. Check raw URLs before normalization. */
export function matchesPackSource(
  key: string | undefined,
  platform: unknown,
  sourceUrl: unknown,
): boolean {
  if (key?.startsWith(prefix)) {
    if (platform !== ENTERPRISE_SITE_ID || typeof sourceUrl !== 'string') return false;
    const page = enterpriseResearchPackPage(sourceUrl);
    return page?.key === key && !!page.session;
  }
  if (platform === ENTERPRISE_SITE_ID) return false;
  // Old items may have no source or platform. Preserve them, but don't let a forged platform
  // put an Enterprise URL into a consumer pack or its cross-site handoff.
  const normalized = typeof sourceUrl === 'string' ? safeHttpUrl(sourceUrl) : null;
  return !normalized || new URL(normalized).hostname.replace(/\.$/, '') !== enterpriseHost;
}
