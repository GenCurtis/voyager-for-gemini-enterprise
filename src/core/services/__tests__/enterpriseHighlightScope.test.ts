import { expect, it } from 'vitest';

import {
  type HighlightAccountScope,
  type HighlightCreateInput,
  isHighlightConversationUrl,
  isHighlightExportPayloadV1,
  isHighlightRecordV1,
} from '@/core/types/highlight';
import { hashString } from '@/core/utils/hash';
import { HighlightImportExportService } from '@/features/backup/services/HighlightImportExportService';
import { createMemoryStorage } from '@/tests/memoryStorage';

import { HighlightAnnotationService } from '../HighlightAnnotationService';
import { enterpriseSession } from '../enterpriseChatRoute';
import {
  enterpriseHighlightScope,
  matchesEnterpriseHighlightKey,
} from '../enterpriseHighlightScope';
import {
  getHighlightAccountHash,
  getHighlightBucketStorageKey,
  getHighlightIndexStorageKey,
  parseIndex,
} from '../highlightAnnotationData';

const url = 'https://vertexaisearch.cloud.google.com/u/1/us/home/cid/org/r/session/123';
const other = url.replace('/org/', '/alt/');
const scope = enterpriseHighlightScope(url)!;
const legacy: HighlightAccountScope = {
  platform: 'gemini',
  accountKey: 'route:1',
  accountId: 1,
  routeUserId: '1',
};

function input(href = url): HighlightCreateInput {
  return {
    conversationId: enterpriseSession(href)!.key,
    conversationUrl: href,
    turnId: 'turn-1',
    role: 'assistant',
    anchor: {
      quote: { exact: 'text', prefix: '', suffix: '' },
      position: { start: 0, end: 4 },
      sourceTextHash: 'source',
    },
  };
}

function harness() {
  const memory = createMemoryStorage();
  const area = memory.api.local;
  const service = new HighlightAnnotationService({
    storage: {
      get: (keys) => area.get(typeof keys === 'string' || keys === null ? keys : [...keys]),
      set: (values) => area.set(values),
      remove: (keys) => area.remove(typeof keys === 'string' ? keys : [...keys]),
    },
  });
  return { service, memory, transfer: new HighlightImportExportService(service) };
}

it('keeps an account per Enterprise route, region and organization across sessions and URL suffixes', () => {
  expect(scope).toEqual({
    platform: 'gemini-enterprise',
    accountKey: 'gemini-enterprise:/u/1/us/home/cid/org',
    accountId: 1,
    routeUserId: '1',
  });
  expect(enterpriseHighlightScope(url.replace('123', '999/') + '?hl=zh#gv-highlight-x')).toEqual(
    scope,
  );
  const keys = [url, other, url.replace('/us/', '/eu/'), url.replace('/1/', '/2/')].map((href) =>
    getHighlightIndexStorageKey(enterpriseHighlightScope(href)!),
  );
  expect(new Set(keys).size).toBe(keys.length);
  expect(getHighlightAccountHash(legacy)).toBe(hashString(legacy.accountKey));
  expect(getHighlightAccountHash(scope)).not.toBe(
    getHighlightAccountHash({ ...scope, platform: 'gemini' }),
  );
});

it('rejects non-session, ambiguous and credential-bearing routes', () => {
  for (const href of [
    url.split('/r/session/')[0],
    url + '/extra',
    url.replace('https:', 'http:'),
    url.replace('//', '//name@'),
    url.replace('.com/', '.com:8443/'),
    url.replace('/org/', '/org%2Falt/'),
    url.replace('/org/', '/org/../alt/'),
    url.replace('/1/', '/999999999999999999999/'),
    '/u/1/us/home/cid/org/r/session/123',
  ]) {
    expect(enterpriseHighlightScope(href), href).toBeNull();
    expect(isHighlightConversationUrl(href, scope.platform), href).toBe(false);
  }
});

it('rejects stored scopes from a different platform and never follows a redirected bucket during clear', async () => {
  const { service, memory } = harness();
  const { record } = await service.add(scope, input());
  const { conversationId, accountHash } = record;
  expect(matchesEnterpriseHighlightKey(conversationId, accountHash)).toBe(true);
  expect(matchesEnterpriseHighlightKey(input(other).conversationId, accountHash)).toBe(false);
  expect(matchesEnterpriseHighlightKey(conversationId + '?org', accountHash)).toBe(false);
  const writes = memory.writes.length;
  for (const bad of [
    { platform: legacy.platform, accountHash },
    { platform: scope.platform, accountHash: getHighlightAccountHash(legacy) },
    { ...scope, accountHash },
  ]) {
    await expect(service.clearAll(bad)).rejects.toMatchObject({ code: 'INVALID_SCOPE' });
  }
  const indexKey = getHighlightIndexStorageKey(scope);
  const bucketKey = getHighlightBucketStorageKey(scope, conversationId);
  const index = memory.values.local.get(indexKey);
  memory.values.local.set(
    indexKey,
    JSON.parse(
      JSON.stringify(index).replace(bucketKey, getHighlightBucketStorageKey(legacy, 'abc')),
    ),
  );
  await expect(service.clearAll(scope)).rejects.toMatchObject({ code: 'CORRUPT_DATA' });
  expect(memory.writes).toHaveLength(writes);
  expect(memory.values.local.has(bucketKey)).toBe(true);
});

it('prevents a legacy import from writing into a missing Enterprise bucket through a corrupt index', async () => {
  const { service, memory } = harness();
  const { record } = await service.add(legacy, {
    ...input(),
    conversationId: 'gemini:conv:abc',
    conversationUrl: 'https://gemini.google.com/u/1/app/abc',
  });
  const legacyKey = getHighlightIndexStorageKey(legacy);
  const index = parseIndex(memory.values.local.get(legacyKey), record.accountHash, 0);
  const foreign = getHighlightBucketStorageKey(scope, input().conversationId);
  Object.values(index.conversations)[0].bucketKey = foreign;
  memory.values.local.set(legacyKey, index);
  const writes = memory.writes.length;
  await expect(service.importMerge(legacy, [record])).rejects.toMatchObject({
    code: 'CORRUPT_DATA',
  });
  await expect(service.clearAll(legacy)).rejects.toMatchObject({ code: 'CORRUPT_DATA' });
  expect(memory.writes).toHaveLength(writes);
  expect(memory.values.local.has(foreign)).toBe(false);
  expect(await service.getAllAccounts()).toEqual([record]);
});

it('does not count a misplaced Enterprise bucket twice when listing or clearing every account', async () => {
  const { service, memory } = harness();
  const { record } = await service.add(scope, input());
  const own = getHighlightBucketStorageKey(scope, record.conversationId);
  const foreign = getHighlightBucketStorageKey(
    enterpriseHighlightScope(other)!,
    input(other).conversationId,
  );
  memory.values.local.set(foreign, memory.values.local.get(own));
  expect(await service.getAllAccounts()).toEqual([record]);
  expect(await service.clearAllAccounts()).toMatchObject({ removed: 1 });
  expect(memory.values.local.has(foreign)).toBe(false);
});

it('keeps local v1 records, stored edits and clear generations separate from legacy sites and other organizations', async () => {
  const { service, memory } = harness();
  const first = (await service.add(scope, input())).record;
  const second = (await service.add(enterpriseHighlightScope(other)!, input(other))).record;
  const regular = (
    await service.add(legacy, {
      ...input(),
      conversationId: 'gemini:conv:abc',
      conversationUrl: 'https://gemini.google.com/u/1/app/abc',
    })
  ).record;
  const studio = (
    await service.add(
      { ...legacy, platform: 'aistudio' },
      {
        ...input(),
        conversationId: 'studio-1',
        conversationUrl: 'https://aistudio.google.com/prompts/abc',
      },
    )
  ).record;
  expect(first.schemaVersion).toBe(1);
  expect(await service.getAll(scope)).toEqual([first]);
  expect(await service.getAllAccounts()).toHaveLength(4);
  expect(
    memory.writes.every((write) => write.area === 'local' && !write.key.includes('/org/')),
  ).toBe(true);
  const stored = { platform: first.platform, accountHash: first.accountHash };
  const updated = await service.update(stored, first.conversationId, first.id, { note: 'changed' });
  expect((await service.getConversation(scope, first.conversationId))[0]).toEqual(updated);
  const key = getHighlightBucketStorageKey(scope, first.conversationId);
  const bucket = memory.values.local.get(key);
  const { clearMarker } = await service.clearAll(scope);
  expect((await service.getAccountSnapshot(scope)).clearMarker).toEqual(clearMarker);
  memory.values.local.set(key, bucket);
  expect(await service.getAllAccounts()).toEqual(expect.arrayContaining([second, regular, studio]));
  expect(await service.getConversation(scope, first.conversationId)).toEqual([]);
  expect(await service.getAllAccounts()).toHaveLength(3);
  expect(await service.importMerge(scope, [first])).toMatchObject({
    skippedByClearMarker: 1,
    total: 0,
  });
  const fresh = (await service.add(scope, input())).record;
  expect(fresh.clearGeneration).toBe(clearMarker.generation!.id);
  expect(await service.claimLegacyDefaultHighlights(scope)).toBe(0);
  const cleared = await service.clearAllAccounts();
  expect(cleared.removed).toBe(4);
  expect(cleared.accounts).toHaveLength(4);
  expect(await service.getAllAccounts()).toEqual([]);
  expect((await service.getAccountSnapshot(scope)).clearMarker?.generation?.counter).toBe(2);
});

it('round-trips Enterprise JSON and rejects mixed envelopes or reassigned records before writes', async () => {
  const source = harness();
  const { record } = await source.service.add(scope, input());
  const payload = await source.transfer.exportToPayload(scope);
  if (!payload.success) throw payload.error;
  const { transfer, service, memory } = harness();
  expect(await transfer.importFromJSON(scope, JSON.stringify(payload.data))).toMatchObject({
    success: true,
    data: { imported: 1 },
  });
  expect(await service.getAll(scope)).toEqual([record]);
  const writes = memory.writes.length;
  expect(
    isHighlightExportPayloadV1({
      ...payload.data,
      accountScope: { platform: 'gemini', accountHash: record.accountHash },
    }),
  ).toBe(false);
  for (const changed of [
    { ...record, conversationUrl: other },
    { ...record, ...input(other) },
    { ...record, conversationId: '123' },
    { ...record, accountHash: getHighlightAccountHash(legacy) },
    { ...record, conversationUrl: 'https://gemini.google.com/app/123' },
  ]) {
    expect(isHighlightRecordV1(changed)).toBe(false);
    await expect(service.importMerge(scope, [record, changed])).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
  }
  await expect(service.add(scope, { ...input(), conversationUrl: other })).rejects.toMatchObject({
    code: 'VALIDATION_FAILED',
  });
  await expect(
    service.update(scope, record.conversationId, record.id, { conversationUrl: other }),
  ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  await expect(service.clearAll({ ...scope, routeUserId: '99' })).rejects.toMatchObject({
    code: 'INVALID_SCOPE',
  });
  expect(memory.writes).toHaveLength(writes);
  expect(await service.getAll(scope)).toEqual([record]);
});
