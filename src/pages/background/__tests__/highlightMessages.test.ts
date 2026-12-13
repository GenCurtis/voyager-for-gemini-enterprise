import { type Mock, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { accountIsolationService } from '@/core/services/AccountIsolationService';
import { highlightAnnotationService } from '@/core/services/HighlightAnnotationService';
import { ENTERPRISE_ORIGIN, enterpriseSession } from '@/core/services/enterpriseChatRoute';
import { enterpriseHighlightScope } from '@/core/services/enterpriseHighlightScope';
import { getHighlightBucketStorageKey } from '@/core/services/highlightAnnotationData';
import type {
  HighlightAccountScope,
  HighlightCreateInput,
  HighlightRecordV1,
} from '@/core/types/highlight';

import { handleHighlightRuntimeMessage } from '../highlightMessages';
import * as panelTrust from '../panelTrust';

const storage = vi.hoisted(() => ({ items: {} as Record<string, unknown> }));
vi.mock('@/core/services/HighlightAnnotationService', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/core/services/HighlightAnnotationService')>();
  let counter = 0;
  return {
    ...actual,
    highlightAnnotationService: new actual.HighlightAnnotationService({
      storage: {
        async get(keys) {
          if (keys === null) return structuredClone(storage.items);
          const requested = typeof keys === 'string' ? [keys] : keys;
          return Object.fromEntries(
            requested
              .filter((key) => key in storage.items)
              .map((key) => [key, structuredClone(storage.items[key])]),
          );
        },
        async set(items) {
          Object.assign(storage.items, structuredClone(items));
        },
        async remove(keys) {
          for (const key of typeof keys === 'string' ? [keys] : keys) delete storage.items[key];
        },
      },
      now: () => 1000 + counter,
      randomUUID: () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`,
    }),
  };
});

const accountA: HighlightAccountScope = {
  platform: 'gemini',
  accountKey: 'email:a@example.com',
  accountId: 1,
  routeUserId: '0',
};
const accountB: HighlightAccountScope = {
  ...accountA,
  accountKey: 'email:b@example.com',
  accountId: 2,
  routeUserId: '1',
};
const conversationId = 'gemini:conv:abc';
const input: HighlightCreateInput = {
  conversationId,
  conversationUrl: 'https://gemini.google.com/u/0/app/abc',
  turnId: 'turn-1',
  role: 'assistant',
  anchor: {
    quote: { exact: 'Remember this passage', prefix: '', suffix: '' },
    position: { start: 0, end: 21 },
    sourceTextHash: 'source-hash',
  },
  note: 'Private account note',
};
const contentSender: chrome.runtime.MessageSender = {
  id: 'test-extension-id',
  tab: { id: 7, url: input.conversationUrl } as chrome.tabs.Tab,
};
const popupSender: chrome.runtime.MessageSender = {
  id: 'test-extension-id',
  url: 'chrome-extension://test-extension-id/popup.html',
};

beforeEach(() => {
  storage.items = {};
  (
    chrome.tabs.query as unknown as Mock<
      (query: chrome.tabs.QueryInfo) => Promise<chrome.tabs.Tab[]>
    >
  ).mockResolvedValue([]);
});
afterEach(() => vi.restoreAllMocks());

async function create(scope: HighlightAccountScope): Promise<HighlightRecordV1> {
  const response = await handleHighlightRuntimeMessage(
    {
      type: 'gv.highlight.create',
      payload: {
        scope,
        input: {
          ...input,
          conversationUrl:
            scope.platform === 'aistudio'
              ? 'https://aistudio.google.com/prompts/abc'
              : input.conversationUrl,
        },
      },
    },
    contentSender,
  );
  expect(response?.ok).toBe(true);
  return response?.record as HighlightRecordV1;
}

async function list(scope: HighlightAccountScope, includeDeleted = false) {
  return handleHighlightRuntimeMessage(
    { type: 'gv.highlight.list', payload: { scope, conversationId, includeDeleted } },
    contentSender,
  );
}

describe('highlight runtime operations', () => {
  it('keeps Gemini deletion tombstones in the originating account without deleting another account', async () => {
    const first = await create(accountA);
    const second = await create(accountB);
    expect(await list(accountA)).toMatchObject({ records: [{ id: first.id }] });
    expect(await list(accountB)).toMatchObject({ records: [{ id: second.id }] });

    expect(
      await handleHighlightRuntimeMessage(
        { type: 'gv.highlight.delete', payload: { scope: accountA, conversationId, id: first.id } },
        contentSender,
      ),
    ).toMatchObject({ ok: true, removed: true, tombstone: true });
    expect(await list(accountA)).toEqual({ ok: true, records: [] });
    expect(await list(accountA, true)).toMatchObject({
      records: [{ id: first.id, deletedAt: expect.any(Number) }],
    });
    expect(await list(accountB)).toMatchObject({ records: [{ id: second.id, note: input.note }] });
  });

  it('hard deletes AI Studio annotations, which do not participate in Drive sync', async () => {
    const scope: HighlightAccountScope = { ...accountA, platform: 'aistudio' };
    const added = await create(scope);
    expect(
      await handleHighlightRuntimeMessage(
        { type: 'gv.highlight.delete', payload: { scope, conversationId, id: added.id } },
        contentSender,
      ),
    ).toEqual({ ok: true, removed: true, tombstone: false });
    expect(await list(scope, true)).toEqual({ ok: true, records: [] });
  });

  it('refuses stored-scope and global operations from a content tab without changing data', async () => {
    const added = await create(accountA);
    const before = structuredClone(storage.items);
    for (const type of ['updateStored', 'deleteStored', 'listAll', 'clearAllAccounts']) {
      expect(
        await handleHighlightRuntimeMessage(
          {
            type: `gv.highlight.${type}`,
            payload: { ...added, patch: { note: 'Wrong note' } },
          },
          contentSender,
        ),
      ).toMatchObject({ ok: false, code: 'INVALID_SCOPE' });
    }
    expect(storage.items).toEqual(before);
    expect(
      await handleHighlightRuntimeMessage(
        { type: 'gv.highlight.updateStored', payload: { ...added, patch: { note: 'Updated' } } },
        popupSender,
      ),
    ).toMatchObject({ ok: true, record: { note: 'Updated' } });
  });

  it('resolves the requested page route before falling back to the sender tab', async () => {
    const resolve = vi
      .spyOn(accountIsolationService, 'resolveAccountScope')
      .mockResolvedValue({ ...accountB, emailHash: null });
    const pageUrl = 'https://gemini.google.com/u/1/app/abc';
    const response = await handleHighlightRuntimeMessage(
      { type: 'gv.highlight.create', payload: { input, pageUrl } },
      contentSender,
    );
    expect(resolve).toHaveBeenCalledWith({ pageUrl });
    expect(response).toMatchObject({ ok: true });
    expect(storage.items[getHighlightBucketStorageKey(accountA, conversationId)]).toBeUndefined();
    expect(storage.items[getHighlightBucketStorageKey(accountB, conversationId)]).toBeDefined();
  });

  it('publishes the persisted mutation to supported tabs and waits for notifications before responding', async () => {
    let release!: () => void;
    const sent = new Promise<void>((resolve) => {
      release = resolve;
    });
    (
      chrome.tabs.query as unknown as Mock<
        (query: chrome.tabs.QueryInfo) => Promise<chrome.tabs.Tab[]>
      >
    ).mockResolvedValue([
      { id: 7, url: input.conversationUrl },
      { id: 8, url: 'https://aistudio.google.cn/prompts/abc' },
      { id: 9, url: 'https://chatgpt.com/c/abc' },
    ] as chrome.tabs.Tab[]);
    const messages: unknown[] = [];
    vi.mocked(chrome.tabs.sendMessage).mockImplementation((_id, message) => {
      expect(storage.items[getHighlightBucketStorageKey(accountA, conversationId)]).toBeDefined();
      messages.push(message);
      return sent;
    });
    let settled = false;
    const operation = create(accountA).then(() => {
      settled = true;
    });
    await vi.waitFor(() => expect(messages).toHaveLength(2));
    expect(settled).toBe(false);
    expect(messages).toEqual([
      expect.objectContaining({
        type: 'gv.highlight.changed',
        payload: expect.objectContaining({ conversationId }),
      }),
      expect.objectContaining({
        type: 'gv.highlight.changed',
        payload: expect.objectContaining({ conversationId }),
      }),
    ]);
    release();
    await operation;
    expect(settled).toBe(true);
  });
});

describe('Enterprise local highlight messages', () => {
  const href = ENTERPRISE_ORIGIN + '/u/1/us/home/cid/acme/r/session/123';
  const otherOrg = href.replace('/acme/', '/example/');
  const scope = enterpriseHighlightScope(href)!;
  const key = enterpriseSession(href)!.key;
  const entry = { ...input, conversationId: key, conversationUrl: href };
  const sender: chrome.runtime.MessageSender = {
    id: contentSender.id,
    frameId: 0,
    tab: { id: 7, url: href + '?hl=en_US' } as chrome.tabs.Tab,
    url: href,
    origin: ENTERPRISE_ORIGIN,
  };

  function send(operation: string, payload: object, from = sender) {
    return handleHighlightRuntimeMessage({ type: 'gv.highlight.' + operation, payload }, from);
  }

  function watchTabs(urls: string[]) {
    vi.mocked(chrome.tabs.query).mockImplementation(async () =>
      urls.map((url, index) => ({ id: index + 7, url }) as chrome.tabs.Tab),
    );
    return vi.mocked(chrome.tabs.sendMessage).mockReset();
  }

  async function add(from = sender) {
    const response = await send('create', { scope, input: entry }, from);
    expect(response).toMatchObject({
      ok: true,
      record: { platform: scope.platform, conversationId: key },
    });
    return response?.record as HighlightRecordV1;
  }

  it('binds CRUD to the sender session, skips legacy claims and sends only an invalidation to that top frame', async () => {
    const claim = vi.spyOn(highlightAnnotationService, 'claimLegacyDefaultHighlights');
    const resolve = vi.spyOn(accountIsolationService, 'resolveAccountScope');
    const sendMessage = watchTabs([
      href + '?hl=zh',
      otherOrg,
      href + '4',
      input.conversationUrl,
      href.replace('/1/', '/2/'),
    ]);
    const record = await add();
    const target = { scope, conversationId: key, id: record.id };
    expect(await send('update', { ...target, patch: { note: 'Private update' } })).toMatchObject({
      ok: true,
    });
    expect(await send('list', { scope, conversationId: key })).toMatchObject({
      records: [{ id: record.id, note: 'Private update' }],
    });
    expect(await send('delete', { ...target, tombstone: true })).toMatchObject({
      ok: true,
      removed: true,
      tombstone: false,
    });
    expect(await send('list', { scope, conversationId: key, includeDeleted: true })).toEqual({
      ok: true,
      records: [],
    });
    expect(claim).not.toHaveBeenCalled();
    expect(resolve).not.toHaveBeenCalled();
    const invalidation = {
      type: 'gv.highlight.changed',
      payload: { platform: scope.platform, accountHash: record.accountHash, conversationId: key },
    };
    expect(sendMessage.mock.calls).toEqual(Array(3).fill([7, invalidation, { frameId: 0 }]));
  });

  it.each([
    href.split('/r/session/')[0],
    href.replace('123', 'old'),
    href.replace('session/123', 'research/987?hl=en_US'),
    href.replace('session/123', 'agents'),
    href.replace('session/123', 'agent/123456789/session/-'),
    href.replace('session/123', 'image-and-video/'),
  ])(
    'after pushState from %s the current session alone can read and write highlights',
    async (initial) => {
      const from = { ...sender, url: initial };
      const record = await add(from);
      const target = { scope, conversationId: key, id: record.id };
      const previous = enterpriseSession(href.replace('123', 'old'))!.key;
      for (const operation of ['list', 'update', 'delete']) {
        expect(await send(operation, { ...target, conversationId: previous }, from)).toMatchObject({
          ok: false,
          code: 'INVALID_SCOPE',
        });
      }
      expect(await send('list', { scope, conversationId: key }, from)).toMatchObject({
        ok: true,
        records: [{ conversationId: key }],
      });
      expect(await send('delete', target, from)).toMatchObject({ ok: true, removed: true });
    },
  );

  it('rejects missing, stale, foreign and framed senders before storage or account fallback', async () => {
    const resolve = vi.spyOn(accountIsolationService, 'resolveAccountScope');
    const denied = { ok: false, code: 'INVALID_SCOPE' };
    for (const from of [
      popupSender,
      contentSender,
      { ...sender, id: 'other-extension' },
      { ...sender, frameId: 1 },
      { ...sender, origin: 'https://example.com' },
      { ...sender, url: otherOrg },
      { ...sender, url: otherOrg.replace('session/123', 'research/987') },
      { ...sender, tab: { ...sender.tab!, url: href.replace('session/123', 'agents') } },
      { ...sender, url: href.replace('/acme/', '/another/../acme/') },
      { ...sender, url: href.replace('/acme/', '/acme%2Fbad/') },
      { ...sender, url: href.replace('123', '%31') },
      { ...sender, url: href.replace('/us/', '/eu/') },
      { ...sender, url: href.replace('/1/', '/0/') },
      { ...sender, tab: undefined },
      { ...sender, tab: { ...sender.tab!, url: href.split('/r/')[0] } },
    ]) {
      expect(await send('list', { scope, conversationId: key }, from)).toMatchObject(denied);
    }
    for (const payload of [
      { scope },
      { conversationId: key },
      { scope: accountA, conversationId },
      { scope: { ...scope, accountHash: 'injected' }, conversationId: key },
      { scope: { ...scope, accountId: 0 }, conversationId: key },
      { scope: { ...scope, routeUserId: '0' }, conversationId: key },
      { scope: enterpriseHighlightScope(otherOrg), conversationId: key },
      { scope, conversationId: key + '4' },
    ]) {
      expect(await send('list', payload)).toMatchObject(denied);
    }
    for (const operation of ['export', 'import', 'clearAll', 'clearAllAccounts', 'listAll']) {
      expect(await send(operation, { scope, conversationId: key })).toMatchObject(denied);
    }
    expect(resolve).not.toHaveBeenCalled();
    expect(storage.items).toEqual({});
  });

  it('rejects a mismatched input or patch URL and cross-session writes even within one organization', async () => {
    const record = await add();
    const before = structuredClone(storage.items);
    const target = { scope, conversationId: key, id: record.id };
    const denied = { ok: false, code: 'INVALID_SCOPE' };
    for (const url of [
      otherOrg,
      href + '4',
      href.replace('/us/', '/eu/'),
      href.replace('/1/', '/0/'),
      input.conversationUrl,
    ]) {
      expect(
        await send('create', { scope, input: { ...entry, conversationUrl: url } }),
      ).toMatchObject(denied);
      expect(await send('update', { ...target, patch: { conversationUrl: url } })).toMatchObject(
        denied,
      );
      expect(
        await send('delete', { ...target, conversationId: enterpriseSession(url)?.key }),
      ).toMatchObject(denied);
    }
    expect(
      await send('create', { scope, input: { ...entry, conversationId: key + '4' } }),
    ).toMatchObject(denied);
    expect(storage.items).toEqual(before);
  });

  it('does not write a new revision for malformed patch arrays', async () => {
    const record = await add();
    const before = structuredClone(storage.items);
    const target = { id: record.id, conversationId: key, patch: [] };
    const invalid = { ok: false, code: 'VALIDATION_FAILED' };
    expect(await send('update', { ...target, scope })).toMatchObject(invalid);
    expect(
      await send(
        'updateStored',
        {
          ...target,
          platform: scope.platform,
          accountHash: record.accountHash,
        },
        popupSender,
      ),
    ).toMatchObject(invalid);
    expect(storage.items).toEqual(before);
  });

  it('limits global cleanup notifications to Enterprise tabs in the affected account, region and organization', async () => {
    const record = await add();
    const sendMessage = watchTabs([
      href,
      href + '4',
      otherOrg,
      href.replace('/us/', '/eu/'),
      href.replace('/1/', '/0/'),
      input.conversationUrl,
    ]);
    expect(await send('clearAllAccounts', {}, popupSender)).toEqual({ ok: true, removed: 1 });
    expect(sendMessage.mock.calls).toEqual(
      [7, 8].map((id) => [
        id,
        {
          type: 'gv.highlight.changed',
          payload: {
            platform: scope.platform,
            accountHash: record.accountHash,
            conversationId: undefined,
          },
        },
        { frameId: 0 },
      ]),
    );
  });

  it('keeps ordinary highlight text and notes out of invalidations and excludes Enterprise tabs', async () => {
    const ordinary = await create(accountA);
    const sendMessage = watchTabs([input.conversationUrl, href]);
    expect(
      await send('updateStored', { ...ordinary, patch: { note: 'Private update' } }, popupSender),
    ).toMatchObject({ ok: true });
    expect(sendMessage.mock.calls).toEqual([
      [
        7,
        {
          type: 'gv.highlight.changed',
          payload: {
            platform: accountA.platform,
            accountHash: ordinary.accountHash,
            conversationId,
          },
        },
      ],
    ]);
  });

  it('keeps Enterprise records in standalone Library and out of embedded panels, including global cleanup', async () => {
    const ordinary = await create(accountA);
    const record = await add();
    const target = {
      platform: scope.platform,
      accountHash: record.accountHash,
      conversationId: key,
      id: record.id,
    };
    const panel = { ...popupSender, frameId: 3, tab: contentSender.tab };
    vi.spyOn(panelTrust, 'isRedeemedPanelFrame').mockReturnValue(true);
    expect(await send('listAll', {}, panel)).toEqual({ ok: true, records: [ordinary] });
    const before = structuredClone(storage.items);
    const denied = { ok: false, code: 'INVALID_SCOPE' };
    for (const operation of ['updateStored', 'deleteStored', 'clearAllAccounts']) {
      expect(await send(operation, { ...target, patch: { note: 'Hidden' } }, panel)).toMatchObject(
        denied,
      );
    }
    expect(
      await send('updateStored', { ...target, patch: { conversationUrl: otherOrg } }, popupSender),
    ).toMatchObject(denied);
    expect(
      await send('deleteStored', { ...target, accountHash: ordinary.accountHash }, popupSender),
    ).toMatchObject(denied);
    expect(storage.items).toEqual(before);
    expect(await send('listAll', {}, popupSender)).toEqual({
      ok: true,
      records: expect.arrayContaining([record, ordinary]),
    });
    expect(
      await send('updateStored', { ...target, patch: { note: 'Reviewed' } }, popupSender),
    ).toMatchObject({
      ok: true,
      record: { note: 'Reviewed' },
    });
    expect(await send('deleteStored', target, popupSender)).toMatchObject({
      ok: true,
      removed: true,
    });
    expect(await send('listAll', {}, popupSender)).toEqual({ ok: true, records: [ordinary] });
  });
});
