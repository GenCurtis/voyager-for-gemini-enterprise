import {
  ENTERPRISE_CONVERSATION_PREFIX,
  enterpriseChatRoute,
  enterpriseSession,
} from '@/core/services/enterpriseChatRoute';

import { mergeStarText, normalizeStarText } from './starText';
import type { StarredMessage, StarredMessagesData } from './starTypes';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Older Enterprise keys used only the session number, even across different organizations. */
export function scopedStarId(id: string, url: string): string | null {
  if (!id.startsWith(ENTERPRISE_CONVERSATION_PREFIX)) return id;
  const session = enterpriseSession(url);
  return session && (id === session.key || id === ENTERPRISE_CONVERSATION_PREFIX + session.id)
    ? session.key
    : null;
}

/** Compare a star or its deletion without rewriting the original record. */
export function starIdentity(
  id: string,
  item: Pick<StarredMessage, 'turnId' | 'conversationUrl'>,
): string {
  const scope = scopedStarId(id, item.conversationUrl);
  // Preserve unverifiable entries separately from every verified route.
  return JSON.stringify([scope ?? [id, item.conversationUrl], item.turnId]);
}

/** Return the original records so a text backfill can enrich them in their existing buckets. */
export function starsForConversation(data: StarredMessagesData, id: string): StarredMessage[] {
  const direct = data.messages[id] ?? [];
  if (!id.startsWith(ENTERPRISE_CONVERSATION_PREFIX)) return direct;
  const route = enterpriseChatRoute(id.slice(ENTERPRISE_CONVERSATION_PREFIX.length));
  if (!route?.session) return [];
  const legacyId = ENTERPRISE_CONVERSATION_PREFIX + route.session;
  const legacy = data.messages[legacyId] ?? [];
  return [
    ...direct.filter((item) => scopedStarId(id, item.conversationUrl) === id),
    ...legacy.filter((item) => scopedStarId(legacyId, item.conversationUrl) === id),
  ];
}

/** Only the displayed view changes. The stored legacy records keep their original keys and URLs. */
export function scopedStarView(data: StarredMessagesData): StarredMessagesData {
  if (!Object.keys(data.messages).some((id) => id.startsWith(ENTERPRISE_CONVERSATION_PREFIX)))
    return data;
  const messages: Record<string, StarredMessage[]> = Object.create(null);
  const enterprise: Record<string, StarredMessage[]> = Object.create(null);
  for (const [id, bucket] of Object.entries(data.messages)) {
    if (!id.startsWith(ENTERPRISE_CONVERSATION_PREFIX)) {
      messages[id] = bucket;
      continue;
    }
    for (const item of bucket) {
      const key = scopedStarId(id, item.conversationUrl);
      if (key) (enterprise[key] ??= []).push({ ...item, conversationId: key });
    }
  }
  // A restore may contain the same turn both before and after key scoping.
  const merged = mergeStarredMessages(
    { messages: enterprise },
    normalizeStarredMessages(undefined),
  );
  Object.assign(messages, merged.messages);
  return { messages };
}

export function normalizeStarredMessages(value: unknown): StarredMessagesData {
  const messages: Record<string, StarredMessage[]> = Object.create(null);
  if (!isRecord(value) || !isRecord(value.messages)) return { messages };
  for (const [conversationId, bucket] of Object.entries(value.messages)) {
    if (!Array.isArray(bucket)) continue;
    const records: StarredMessage[] = [];
    for (const item of bucket) {
      if (!isRecord(item) || typeof item.turnId !== 'string' || !item.turnId) continue;
      const record: StarredMessage = {
        ...item,
        turnId: item.turnId,
        conversationId:
          typeof item.conversationId === 'string' && item.conversationId
            ? item.conversationId
            : conversationId,
        content: typeof item.content === 'string' ? item.content : '',
        conversationUrl: typeof item.conversationUrl === 'string' ? item.conversationUrl : '',
        starredAt:
          typeof item.starredAt === 'number' && Number.isFinite(item.starredAt)
            ? item.starredAt
            : 0,
      };
      if (typeof item.conversationTitle !== 'string') delete record.conversationTitle;
      const text = normalizeStarText(item.text);
      delete record.text;
      if (text !== undefined) record.text = text;
      records.push(record);
    }
    messages[conversationId] = records;
  }
  return { messages };
}

export function decodeStarredSnapshot(value: unknown): StarredMessagesData | undefined {
  if (!isRecord(value) || !isRecord(value.messages)) return undefined;
  const data = normalizeStarredMessages(value);
  // A partial notification cannot authorize hydration after the codec dropped invalid entries.
  return Object.entries(value.messages).every(
    ([id, bucket]) => Array.isArray(bucket) && bucket.length === data.messages[id]?.length,
  )
    ? data
    : undefined;
}

export function mergeStarredMessages(
  local: StarredMessagesData,
  cloud: StarredMessagesData,
): StarredMessagesData {
  const messages: Record<string, StarredMessage[]> = Object.create(null);
  for (const id of new Set([...Object.keys(local.messages), ...Object.keys(cloud.messages)])) {
    const merged = new Map<string, StarredMessage>();
    for (const source of [...(cloud.messages[id] || []), ...(local.messages[id] || [])]) {
      const item = { ...source };
      const text = normalizeStarText(source.text);
      delete item.text;
      if (text !== undefined) item.text = text;
      // Identical turn ids in the old session-number bucket can belong to separate routes.
      const turn = id.startsWith(ENTERPRISE_CONVERSATION_PREFIX)
        ? starIdentity(id, item)
        : item.turnId;
      const existing = merged.get(turn);
      if (!existing) {
        merged.set(turn, { ...item });
        continue;
      }
      const winner = item.starredAt >= existing.starredAt ? item : existing;
      const other = winner === item ? existing : item;
      const record = { ...other, ...winner } as StarredMessage & Record<string, unknown>;
      // Sparse newer records must not erase richer previews or opaque metadata.
      for (const [field, value] of Object.entries(other)) {
        if (record[field] === undefined || record[field] === null || record[field] === '') {
          record[field] = value;
        }
      }
      const mergedText = mergeStarText(winner, other);
      delete record.text;
      if (mergedText !== undefined) record.text = mergedText;
      merged.set(turn, record);
    }
    messages[id] = Array.from(merged.values());
  }
  return { messages };
}
