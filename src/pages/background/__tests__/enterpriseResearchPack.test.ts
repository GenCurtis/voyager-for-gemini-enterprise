import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { ENTERPRISE_ORIGIN, ENTERPRISE_SITE_ID } from '@/core/services/enterpriseChatRoute';
import { StorageKeys } from '@/core/types/common';
import { HANDOFF_MESSAGES } from '@/features/researchPack/services/handoff';
import {
  RESEARCH_PACK_APPLY_MESSAGE,
  createResearchPackClient,
} from '@/features/researchPack/services/packMessages';
import { type ResearchPackOp } from '@/features/researchPack/services/packOps';
import {
  createResearchPackOwner,
  isResearchPackStorageKey,
} from '@/features/researchPack/services/packStore';
import { createResearchPackKeyResolver } from '@/pages/content/researchPack/scope';

import { startResearchPackOwner } from '../researchPackOwner';

const home = ENTERPRISE_ORIGIN + '/u/1/us/home/cid/team';
const first = home + '/r/session/1';
const second = home + '/r/session/2';
const other = first.replace('cid/team', 'cid/elsewhere');
const legacy = 'https://gemini.google.com/app';
const original = { runtime: chrome.runtime, storage: chrome.storage };
const local = new Map<string, unknown>();
const area = {
  get: async (key: string) => ({ [key]: local.get(key) }),
  set: async (items: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(items)) local.set(key, value);
  },
};

type Listener = (
  message: unknown,
  sender: chrome.runtime.MessageSender,
  reply: (value: unknown) => void,
) => unknown;
let listeners: Listener[];
function tab(url: string): chrome.runtime.MessageSender {
  return {
    id: 'voyager-test',
    frameId: 0,
    url,
    origin: new URL(url).origin,
    tab: { id: 8, url } as chrome.tabs.Tab,
  };
}

function dispatch(sender: chrome.runtime.MessageSender, message: unknown) {
  return new Promise<unknown>((resolve) => {
    const pending = listeners.map((listener) => listener(message, sender, resolve));
    if (!pending.includes(true)) resolve(undefined);
  });
}

function client(url: string) {
  return createResearchPackClient({ area, send: (request) => dispatch(tab(url), request) });
}

function keyFor(pageUrl: string) {
  const resolve = createResearchPackKeyResolver({
    getSync: async () => ({}),
    resolveAccountScope: vi.fn(),
  });
  return resolve({ pageUrl, routeUserId: null, email: null });
}

function add(sourceUrl: string, platform: string = ENTERPRISE_SITE_ID) {
  return {
    kind: 'add',
    draft: {
      text: 'Passage',
      excerpt: false,
      prompt: 'Question',
      sourceTitle: 'Title',
      sourceUrl,
      platform,
      citations: [],
    },
  } as const satisfies ResearchPackOp;
}

beforeEach(() => {
  local.clear();
  listeners = [];
  Object.assign(chrome, {
    runtime: {
      ...original.runtime,
      id: 'voyager-test',
      onMessage: { addListener: (listener: Listener) => listeners.push(listener) },
    },
    storage: { ...original.storage, local: area, session: undefined },
  });
  startResearchPackOwner();
});
afterEach(() => {
  Object.assign(chrome, original);
});

it('serializes concurrent captures from two sessions and permits management on the home page', async () => {
  const key = await keyFor(first);
  expect(isResearchPackStorageKey(key)).toBe(true);
  await Promise.all([
    client(first).apply(key, add(first + '?hl=en')),
    client(second).apply(key, add(second)),
  ]);
  const result = await client(home).apply(key, { kind: 'setInstruction', instruction: 'Compare' });
  expect(result.pack.revision).toBe(3);
  expect(result.pack.items.map((item) => item.sourceUrl)).toEqual([first + '?hl=en', second]);
  expect(await client(home).load(key)).toEqual(result.pack);
  expect((await client(other).load(await keyFor(other))).items).toEqual([]);
  expect(local.has(StorageKeys.RESEARCH_PACK)).toBe(false);
  await client(home).apply(key, { kind: 'clear' });
  expect((await client(first).load(key)).instruction).toBe('Compare');
});

it('rejects a mismatched source session, workspace, legacy key or source platform before any write', async () => {
  const key = await keyFor(first);
  for (const draft of [
    add(home),
    add(other),
    add(second),
    add(legacy),
    add(first, 'gemini'),
    add(first.replace('https://', 'https://user@')),
    add(first + '/../1'),
  ]) {
    await expect(client(first).apply(key, draft)).rejects.toThrow();
  }
  await expect(client(home).apply(key, add(first))).rejects.toThrow();
  await expect(client(other).apply(key, { kind: 'clear' })).rejects.toThrow();
  await expect(client(legacy).apply(key, { kind: 'clear' })).rejects.toThrow();
  for (const alias of [
    key + '/',
    key + '?x',
    key + '/r/session/1',
    StorageKeys.RESEARCH_PACK,
    StorageKeys.RESEARCH_PACK + ':acct:legacy',
  ]) {
    await expect(client(first).apply(alias, add(first))).rejects.toThrow();
  }
  for (const draft of [
    add(first),
    add(first, 'gemini'),
    add(legacy),
    add('\u00a0' + first, 'gemini'),
  ]) {
    await expect(client(legacy).apply(StorageKeys.RESEARCH_PACK, draft)).rejects.toThrow();
  }
  expect(local.size).toBe(0);
});

it('uses the current tab session after pushState while Chromium retains the initial frame URL', async () => {
  const key = await keyFor(first);
  const navigate = (url: string) =>
    createResearchPackClient({
      area,
      send: (request) => dispatch({ ...tab(url), url: first }, request),
    });
  await expect(navigate(second).apply(key, add(first))).rejects.toThrow();
  expect((await navigate(second).apply(key, add(second))).outcome).toBe('added');
  await expect(navigate(home).apply(key, add(first))).rejects.toThrow();
  expect((await navigate(home).apply(key, { kind: 'clear' })).pack.items).toEqual([]);
});

it('checks frame, extension, tab, origin and route independently and never opens a cross-site handoff', async () => {
  const key = await keyFor(first);
  const trusted = tab(first);
  for (const sender of [
    { ...trusted, frameId: 1 },
    { ...trusted, frameId: undefined },
    { ...trusted, id: 'foreign' },
    { ...trusted, tab: undefined },
    { ...trusted, origin: 'https://example.org' },
    { ...trusted, url: other },
    { ...trusted, url: legacy },
  ]) {
    await expect(
      dispatch(sender, { type: RESEARCH_PACK_APPLY_MESSAGE, payload: { key, op: add(first) } }),
    ).resolves.toMatchObject({ ok: false });
  }
  for (const sender of [trusted, { ...tab(legacy), url: first }]) {
    await expect(
      dispatch(sender, { type: HANDOFF_MESSAGES.open, target: 'chatgpt', markdown: '# Pack' }),
    ).resolves.toEqual({ ok: false, reason: 'sender_not_allowed' });
  }
  expect(local.size).toBe(0);
});

it('refuses to display or overwrite packs copied between workspaces, including instruction-only data', async () => {
  const key = await keyFor(first);
  const owner = createResearchPackOwner({ area });
  const { pack } = await owner.apply(key, { kind: 'setInstruction', instruction: 'Private notes' });
  for (const dest of [await keyFor(other), StorageKeys.RESEARCH_PACK]) {
    local.set(dest, pack);
    await expect(owner.load(dest)).rejects.toThrow('invalid_pack_scope');
    await expect(owner.apply(dest, { kind: 'clear' })).rejects.toThrow('invalid_pack_scope');
    expect(local.get(dest)).toEqual(pack);
  }
});

it('validates individual records on storage, runtime replies and direct writes', async () => {
  const key = await keyFor(first);
  const owner = createResearchPackOwner({ area });
  const { pack } = await owner.apply(key, add(first));
  for (const changes of [
    { sourceUrl: other },
    { sourceUrl: home },
    { platform: 'gemini' },
    { sourceUrl: first + '/../1' },
  ]) {
    const poisoned = { ...pack, items: [...pack.items, { ...pack.items[0], ...changes }] };
    local.set(key, poisoned);
    await expect(owner.load(key)).rejects.toThrow('invalid_pack_scope');
    await expect(owner.apply(key, { kind: 'clear' })).rejects.toThrow('invalid_pack_scope');
    const badReply = createResearchPackClient({
      area,
      send: async () => ({ ok: true, pack: poisoned, outcome: null }),
    });
    await expect(badReply.apply(key, { kind: 'clear' })).rejects.toThrow('invalid_pack_scope');
    expect(local.get(key)).toEqual(poisoned);
  }
  local.clear();
  await expect(owner.apply(key, add(other))).rejects.toThrow();
  await expect(owner.apply(StorageKeys.RESEARCH_PACK, add(first))).rejects.toThrow();
  expect(local.size).toBe(0);
});

it('preserves damaged Enterprise data instead of silently repairing and overwriting it', async () => {
  const key = await keyFor(first);
  const owner = createResearchPackOwner({ area });
  const { pack } = await owner.apply(key, add(first));
  const [item] = pack.items;
  for (const damaged of [
    { ...pack, revision: -1 },
    { ...pack, instruction: 3 },
    { ...pack, items: [{ ...item, id: '' }] },
    { ...pack, items: [{ ...item, excerpt: 'yes' }] },
    { ...pack, items: [{ ...item, addedAt: null }] },
    { ...pack, items: [{ ...item, citations: [{ url: 'javascript:alert(1)' }] }] },
    { ...pack, items: [item, item] },
  ]) {
    local.set(key, damaged);
    await expect(owner.apply(key, { kind: 'clear' })).rejects.toThrow('invalid_pack_scope');
    expect(local.get(key)).toEqual(damaged);
  }
});
