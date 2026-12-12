import browser from 'webextension-polyfill';

import {
  accountIsolationService,
  detectAccountContextFromDocument,
} from '@/core/services/AccountIsolationService';
import { logger } from '@/core/services/LoggerService';
import {
  ENTERPRISE_CONVERSATION_PREFIX,
  ENTERPRISE_SITE_ID,
  enterpriseChatRoute,
  enterpriseSession,
} from '@/core/services/enterpriseChatRoute';
import { enterpriseHighlightScope } from '@/core/services/enterpriseHighlightScope';
import {
  type HighlightAccountScope,
  type HighlightPlatform,
  type HighlightRecordV1,
  isHighlightRecordV1,
} from '@/core/types/highlight';
import { StarredMessagesService } from '@/features/savedLibrary/StarredMessagesService';
import type { SavedLibraryItem } from '@/features/savedLibrary/model';
import type { StarredMessage } from '@/features/savedLibrary/starTypes';

export async function loadSavedLibraryItems(
  platform: HighlightPlatform,
  enterpriseUrl: URL | null,
) {
  const [stars, records] = await Promise.all([
    StarredMessagesService.getAllStarredMessagesSorted(),
    enterpriseUrl
      ? loadEnterpriseHighlights(enterpriseUrl.href)
      : loadCurrentAccountHighlightRecords(platform),
  ]);
  return {
    stars: enterpriseUrl ? starsForEnterpriseRoute(stars, enterpriseUrl.pathname) : stars,
    records,
  };
}

export async function resolveCurrentHighlightScope(
  platform: HighlightPlatform,
): Promise<HighlightAccountScope> {
  const context = detectAccountContextFromDocument(window.location.href, document);
  const resolved = await accountIsolationService.resolveAccountScope({
    pageUrl: window.location.href,
    routeUserId: context.routeUserId,
    email: context.email,
  });
  return {
    platform,
    accountKey: resolved.accountKey,
    accountId: resolved.accountId,
    routeUserId: resolved.routeUserId,
  };
}

function starsForEnterpriseRoute(stars: StarredMessage[], path: string): StarredMessage[] {
  const route = enterpriseChatRoute(path);
  return stars.filter(({ conversationId, conversationUrl }) => {
    const session = enterpriseSession(conversationUrl);
    if (!session) return !conversationId.startsWith(ENTERPRISE_CONVERSATION_PREFIX);
    return (
      !!route &&
      conversationId === session.key &&
      enterpriseChatRoute(session.path)?.scope === route.scope
    );
  });
}

async function loadEnterpriseHighlights(href: string): Promise<HighlightRecordV1[]> {
  const scope = enterpriseHighlightScope(href);
  const conversationId = enterpriseSession(href)?.key;
  if (!scope || !conversationId) return [];
  try {
    const result = (await browser.runtime.sendMessage({
      type: 'gv.highlight.list',
      payload: { scope, conversationId, includeDeleted: false },
    })) as { ok?: boolean; records?: unknown[] } | undefined;
    if (result?.ok && Array.isArray(result.records)) {
      return result.records.filter(
        (record): record is HighlightRecordV1 =>
          isHighlightRecordV1(record) &&
          record.platform === ENTERPRISE_SITE_ID &&
          record.conversationId === conversationId &&
          record.deletedAt === undefined,
      );
    }
  } catch {
    // A failed session request must not hide the separately stored stars.
    logger.warn('[PromptManager] Failed to load session highlights');
  }
  return [];
}

async function loadCurrentAccountHighlightRecords(
  platform: HighlightPlatform,
): Promise<HighlightRecordV1[]> {
  try {
    const scope = await resolveCurrentHighlightScope(platform);
    const response = (await browser.runtime.sendMessage({
      type: 'gv.highlight.list',
      payload: { scope, includeDeleted: false },
    })) as { ok?: boolean; records?: HighlightRecordV1[]; error?: string } | undefined;
    if (!response?.ok) throw new Error(response?.error || 'Failed to load highlights');
    return Array.isArray(response.records) ? response.records : [];
  } catch (error) {
    logger.warn('[PromptManager] Failed to load highlights', { error: String(error) });
    throw error;
  }
}

export async function removeStoredHighlight(
  item: SavedLibraryItem,
  platform: HighlightPlatform,
): Promise<boolean> {
  if (item.kind !== 'highlight' || !item.accountHash || !item.platform) return false;
  try {
    const scope = await resolveCurrentHighlightScope(platform);
    const response = (await browser.runtime.sendMessage({
      type: 'gv.highlight.delete',
      payload: {
        scope,
        conversationId: item.conversationId,
        id: item.id,
      },
    })) as { ok?: boolean } | undefined;
    return response?.ok === true;
  } catch (error) {
    logger.warn('[PromptManager] Failed to remove highlight', { error: String(error) });
    return false;
  }
}
