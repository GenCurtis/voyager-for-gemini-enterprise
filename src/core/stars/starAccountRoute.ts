import { extractRouteUserIdFromUrl } from '@/core/services/AccountIsolationService';
import { enterpriseSession } from '@/core/services/enterpriseChatRoute';
import type { SyncAccountScope } from '@/core/types/sync';

import { starIdentity } from './starData';
import { starDeletionConversationIds, type StarState } from './starSyncData';

function currentRoute(url: string, scope: SyncAccountScope | null): string {
  if (!scope?.routeUserId || extractRouteUserIdFromUrl(url) === null) return url;
  // A Gemini account hash cannot authorize moving an Enterprise star to another account.
  if (enterpriseSession(url)) return url;
  const parsed = new URL(url);
  parsed.pathname = parsed.pathname.replace(/^\/u\/\d+\//, `/u/${scope.routeUserId}/`);
  return parsed.toString();
}

export function retargetImportedStarState(
  state: StarState,
  scope: SyncAccountScope | null,
): StarState {
  return retargetKnownStarState(state, state, scope);
}

export function retargetKnownStarState(
  state: StarState,
  imported: StarState,
  scope: SyncAccountScope | null,
): StarState {
  const ids = new Set([
    ...Object.entries(imported.data.messages).flatMap(([id, bucket]) =>
      bucket.flatMap((item) =>
        starDeletionConversationIds(id, item.conversationUrl).map((alias) =>
          starIdentity(alias, item),
        ),
      ),
    ),
    ...imported.tombstones.map((item) => starIdentity(item.conversationId, item)),
  ]);
  return {
    data: {
      messages: Object.fromEntries(
        Object.entries(state.data.messages).map(([id, bucket]) => [
          id,
          bucket.map((item) =>
            starDeletionConversationIds(id, item.conversationUrl).some((alias) =>
              ids.has(starIdentity(alias, item)),
            )
              ? { ...item, conversationUrl: currentRoute(item.conversationUrl, scope) }
              : item,
          ),
        ]),
      ),
    },
    tombstones: state.tombstones.map((item) =>
      (item.movedTo
        ? [item.conversationId]
        : starDeletionConversationIds(item.conversationId, item.conversationUrl)
      ).some((alias) => ids.has(starIdentity(alias, item)))
        ? { ...item, conversationUrl: currentRoute(item.conversationUrl, scope) }
        : item,
    ),
  };
}
