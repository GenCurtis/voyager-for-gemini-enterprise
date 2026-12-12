// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/team/r/session/123" }
import { expect, it, vi } from 'vitest';

import { StorageKeys } from '@/core/types/common';
import { hashString } from '@/core/utils/hash';
import { requireBundledSiteAdapter } from '@/features/plugins/catalog/sites';
import { sendConversationKey, sendSiteOf } from '@/features/plugins/sends/trackUserSends';
import { parseSiteConversation } from '@/features/plugins/sites/siteConversation';
import { StarredMessagesService } from '@/features/savedLibrary/StarredMessagesService';
import { createStarStore } from '@/features/savedLibrary/starStore';

import { siteConversationConfig, starConversationId } from './conversationId';

const site = requireBundledSiteAdapter('gemini-enterprise');
const config = siteConversationConfig(site);
const sends = sendSiteOf(site)!;
const here = location.href;
const other = here.replace('/team/', '/other/');
const legacyId = 'gemini-enterprise:conv:123';
const key = (url: string) => starConversationId(config, url)!;
const star = (conversationUrl: string, turnId = 'c-same') => ({
  conversationId: legacyId,
  conversationUrl,
  turnId,
  content: 'saved',
  starredAt: 123,
});

function device(...items: ReturnType<typeof star>[]) {
  const snapshot = { messages: { [legacyId]: items } };
  const data: Record<string, unknown> = {
    [StorageKeys.SAVED_LIBRARY_STARS]: snapshot,
    [StorageKeys.TIMELINE_STARRED_MESSAGES]: snapshot,
    [StorageKeys.SAVED_LIBRARY_STAR_TOMBSTONES]: [],
  };
  const area = {
    get: async () => structuredClone(data),
    set: vi.fn(async (patch: Record<string, unknown>) => {
      Object.assign(data, structuredClone(patch));
    }),
  };
  return { data, area, store: createStarStore(area) };
}

it('keeps the host id while isolating stars and send times across each route boundary', () => {
  expect(parseSiteConversation(config, here)?.id).toBe('123');
  const variants = [
    here,
    other,
    here.replace('/1/', '/2/'),
    here.replace('/us/', '/eu/'),
    here + '4',
  ];
  const keys = variants.map(key);
  expect(new Set(keys).size).toBe(variants.length);
  expect(variants.map((href) => sendConversationKey(sends, href))).toEqual(keys);
  expect(key(location.pathname)).toBe(key(here));
  expect(key(here + '/?hl=fr#gv-turn-3')).toBe(key(here));
  expect(key(here)).not.toBe(legacyId);
  expect(starConversationId(config, here.replace('/r/session/123', ''))).toBeNull();
});

it('shows legacy stars only on the verified route and preserves their serialized buckets', async () => {
  const { store, area, data } = device(
    star(here + '?hl=en#saved'),
    star(other, 'c-other'),
    star(here.replace(location.origin, 'https://unrelated.example'), 'c-wrong-site'),
    star(here + '4', 'c-wrong-id'),
    star('invalid', 'c-invalid'),
  );
  expect(await store.getForConversation(key(here))).toMatchObject([{ turnId: 'c-same' }]);
  expect(await store.getForConversation(key(other))).toMatchObject([{ turnId: 'c-other' }]);
  expect(await store.getForConversation(legacyId)).toEqual([]);
  const changed = StarredMessagesService.decodeStorageChange('local', {
    [StorageKeys.SAVED_LIBRARY_STARS]: { newValue: data[StorageKeys.SAVED_LIBRARY_STARS] },
  });
  expect(changed?.messages[key(here)]).toMatchObject([{ turnId: 'c-same' }]);
  expect(area.set).not.toHaveBeenCalled();
});

it('does not unstar another organization or resurrect a removed legacy star on import', async () => {
  const { store, area } = device(star(here));
  const otherStar = { ...star(other), conversationId: key(other) };
  expect(await store.add(otherStar)).toBe(true);
  expect(await store.add({ ...star(here), conversationId: key(here) })).toBe(false);
  expect(await store.remove(key(here), 'c-same')).toBe(true);
  await store.mergeSync({ v1: { data: { messages: { [legacyId]: [star(here)] } } } }, null);
  const restarted = createStarStore(area);
  expect(await restarted.getForConversation(key(here))).toEqual([]);
  expect(await restarted.getForConversation(key(other))).toEqual([otherStar]);
  expect(await restarted.add({ ...star(here), conversationId: key(here) })).toBe(true);
  expect(await restarted.getForConversation(key(here))).toHaveLength(1);
});

it('keeps a scoped record with a mismatched URL off both pages without destroying the import', async () => {
  const { store } = device();
  const bad = { ...star(other), conversationId: key(here) };
  await store.mergeSync({ v1: { data: { messages: { [key(here)]: [bad] } } } }, null);
  expect(await store.getForConversation(key(here))).toEqual([]);
  expect(await store.getForConversation(key(other))).toEqual([]);
  expect((await store.getSyncSnapshot(null)).data.messages[key(here)]).toEqual([bad]);
});

it('keeps identical legacy turn ids in different organizations separate across a merge', async () => {
  const { store } = device(star(here));
  await store.mergeSync({ v1: { data: { messages: { [legacyId]: [star(other)] } } } }, null);
  expect(await store.getForConversation(key(here))).toMatchObject([{ conversationUrl: here }]);
  expect(await store.getForConversation(key(other))).toMatchObject([{ conversationUrl: other }]);
  expect(await store.remove(legacyId, 'c-same')).toBe(false);
  await store.remove(key(here), 'c-same');
  expect(await store.getForConversation(key(other))).toMatchObject([{ conversationUrl: other }]);
});

it('keeps the Enterprise account slot when an authorized Gemini backup targets a different slot', async () => {
  const { store } = device();
  const scope = { accountKey: 'gemini', accountId: 1, routeUserId: '2' };
  await store.mergeSync(
    {
      v1AccountHash: hashString(scope.accountKey),
      v1: { data: { messages: { [legacyId]: [star(here)] } } },
    },
    scope,
  );
  expect(await store.getForConversation(key(here))).toMatchObject([{ conversationUrl: here }]);
  expect(await store.getForConversation(key(here.replace('/1/', '/2/')))).toEqual([]);
});

it('projects one current star when another device has already saved it under the scoped key', async () => {
  const { store } = device(star(here));
  const newer = { ...star(here), conversationId: key(here), starredAt: 456, content: 'newer' };
  await store.mergeSync({ v1: { data: { messages: { [key(here)]: [newer] } } } }, null);
  expect(await store.getForConversation(key(here))).toEqual([newer]);
  await store.remove(key(here), newer.turnId);
  expect(await store.getForConversation(key(here))).toEqual([]);
});

it('reads old deletion markers without rewriting them or suppressing a new star elsewhere', async () => {
  const { store, area, data } = device(star(other));
  const { conversationId, turnId, conversationUrl, starredAt } = star(here);
  data[StorageKeys.SAVED_LIBRARY_STAR_TOMBSTONES] = [
    { conversationId, turnId, conversationUrl, starredAt, deletedAt: Date.now() },
  ];
  expect(await store.getForConversation(key(other))).toHaveLength(1);
  expect(area.set).not.toHaveBeenCalled();
  expect(await store.add({ ...star(here), conversationId: key(here) })).toBe(true);
  expect(await store.getForConversation(key(here))).toHaveLength(1);
});
