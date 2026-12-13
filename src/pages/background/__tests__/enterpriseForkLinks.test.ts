import { expect, it, vi } from 'vitest';

import { StorageKeys } from '@/core/types/common';

import { createForkMessagesOwner } from '../forkMessages';
import { isHandledBackgroundRuntimeMessage } from '../runtimeMessageRouting';

const origin = 'https://vertexaisearch.cloud.google.com';
const base = '/u/1/us/home/cid/demo/r/session/';
const link = { parent: base + 'a', sourceTurn: 'q:1', child: base + 'b', firstTurn: 'b:1' };
const key =
  StorageKeys.FORK_NODES + ':gemini-enterprise:' + encodeURIComponent('/u/1/us/home/cid/demo');
const type = 'gv.fork.enterprise';

function sender(path = link.child) {
  return {
    id: chrome.runtime.id,
    frameId: 0,
    url: origin + path,
    tab: { id: 12, url: origin + path + '?hl=en_US' } as chrome.tabs.Tab,
  };
}

function setup(initial?: unknown) {
  const storage: Record<string, unknown> = {
    [StorageKeys.FORK_NODES]: { nodes: {}, groups: {} },
    [key]: initial,
  };
  const area = {
    async get(keys: string[]) {
      return Object.fromEntries(keys.map((k) => [k, structuredClone(storage[k])]));
    },
    set: vi.fn(async (items: Record<string, unknown>) => {
      Object.assign(storage, items);
    }),
  };
  const owner = createForkMessagesOwner(area);
  return {
    storage,
    area,
    send: (payload: unknown, from = sender()) => owner.handle({ type, payload }, from),
  };
}

it('saves one pair per new chat, serializes sibling sends and removes only the selected relationship', async () => {
  expect(isHandledBackgroundRuntimeMessage({ type })).toBe(true);
  const { send, storage, area } = setup();
  const sibling = { ...link, child: base + 'c' };
  await Promise.all([
    send({ op: 'link', link: { ...link, prompt: 'never store' } }),
    send({ op: 'link', link: sibling }, sender(sibling.child)),
  ]);
  await send({ op: 'link', link });
  expect(area.set).toHaveBeenCalledTimes(2);
  expect(storage[key]).toEqual([link, sibling]);
  expect(await send({ op: 'remove', link: { ...link, sourceTurn: 'stale' } })).toEqual({
    ok: false,
  });
  expect(await send({ op: 'remove', link }, sender(link.parent))).toEqual({ ok: true });
  expect(storage[key]).toEqual([sibling]);
  expect(storage[StorageKeys.FORK_NODES]).toEqual({ nodes: {}, groups: {} });
});

it.each([origin + link.parent, origin + '/u/1/us/home/cid/demo'])(
  'uses the current tab when the sender document still names %s',
  async (url) => {
    const { send, storage } = setup();
    expect(await send({ op: 'link', link }, { ...sender(), url })).toEqual({ ok: true });
    expect(storage[key]).toEqual([link]);
  },
);

it('derives the workspace from the top-level tab and authorizes each endpoint', async () => {
  const { send, area } = setup();
  const request = { op: 'link', link };
  for (const from of [
    { ...sender(), frameId: 1 },
    { ...sender(), origin: 'https://example.net' },
    { ...sender(), tab: { ...sender().tab, id: -1 } },
    { ...sender(), url: origin + link.parent.replace('/demo/', '/other/../demo/') },
    { ...sender(), id: 'other' },
    sender(link.parent),
    sender(base + 'z'),
    { ...sender(), url: origin + link.parent.replace('demo', 'other') },
    { ...sender(), url: 'https://gemini.google.com/app/b' },
  ]) {
    expect(await send(request, from)).toEqual({ ok: false });
  }
  for (const parent of [
    link.child,
    base + '../a',
    link.parent + '?extra',
    link.parent.replace('demo', 'alt'),
    link.parent.replace('/1/', '/2/'),
    link.parent.replace('us', 'eu'),
  ]) {
    expect(await send({ op: 'link', link: { ...link, parent } })).toEqual({ ok: false });
  }
  expect(await send({ op: 'remove', link }, sender(base + 'unrelated'))).toEqual({ ok: false });
  expect(area.set).not.toHaveBeenCalled();
});

it('refuses to overwrite malformed or foreign records, reparent a session, or close a cycle', async () => {
  for (const stored of [
    {},
    [null],
    [{ ...link, parent: link.parent.replace('demo', 'alt') }],
    [{ ...link, parent: base + 'z' }],
    [{ ...link, parent: link.child, child: link.parent }],
  ]) {
    const { send, area } = setup(stored);
    expect(await send({ op: 'link', link })).toEqual({ ok: false });
    expect(area.set).not.toHaveBeenCalled();
  }
});
