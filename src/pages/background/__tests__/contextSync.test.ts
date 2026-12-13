import { afterEach, expect, it, vi } from 'vitest';

import { handlePageRuntimeMessage } from '../pageRuntimeMessages';

const sender = {
  id: chrome.runtime.id,
  frameId: 0,
  url: 'https://vertexaisearch.cloud.google.com/u/0/us/home/cid/team/r/session/one',
};
const ok = { ok: true, json: async () => ({ status: 'success' }) };
const url = 'http://127.0.0.1:3030/sync';
afterEach(() => vi.unstubAllGlobals());

it('only accepts messages from our top-frame Gemini conversations', async () => {
  const fetcher = vi.fn().mockResolvedValue(ok);
  vi.stubGlobal('fetch', fetcher);
  const request = { type: 'gv.syncToIDE', url, data: [{ text: 'fixture' }] };
  for (const source of [
    { ...sender, id: 'other' },
    { ...sender, frameId: 1 },
    { ...sender, url: 'https://example.org/' },
    { ...sender, url: sender.url.split('/r/session')[0] },
  ]) {
    expect(await handlePageRuntimeMessage(request, source)).toMatchObject({ ok: false });
  }
  expect(fetcher).not.toHaveBeenCalled();
  expect(
    await handlePageRuntimeMessage(request, {
      ...sender,
      url: 'https://gemini.google.com/app/test',
    }),
  ).toMatchObject({ ok: true });
});

it('allows the live Enterprise tab on a same-workspace navigation only', async () => {
  const fetcher = vi.fn().mockResolvedValue(ok);
  vi.stubGlobal('fetch', fetcher);
  const tab = { id: 4, url: sender.url } as chrome.tabs.Tab;
  const request = { type: 'gv.checkSyncStatus', url };
  const initial = sender.url.split('/r/session')[0];
  for (const url of [
    initial.replace('/team', '/other'),
    initial.replace('/us/', '/eu/'),
    initial.replace('/0/', '/1/'),
    initial.replace('/us/', '/eu/') + '/r/agents',
    initial.replace('/0/', '/1/') + '/r/image-and-video',
    initial + '/r/unknown/123',
    initial + '/r/research/123/other',
    initial + '/r/research/%31',
    initial + '/r/research/../agents',
    initial + '/r/session/one/r/agents',
    initial + '//r/agents',
    initial + '/r/agent/a/session/-',
    initial + '/r/invalid?fake=/r/agents',
    'https://gemini.google.com/app/test',
  ]) {
    expect(await handlePageRuntimeMessage(request, { ...sender, tab, url })).toMatchObject({
      ok: false,
    });
  }
  expect(fetcher).not.toHaveBeenCalled();
  expect(await handlePageRuntimeMessage(request, { ...sender, tab, url: initial })).toMatchObject({
    ok: true,
  });
});

it('rejects noncanonical CoBridge destinations before either probe or transfer', async () => {
  const fetcher = vi.fn().mockResolvedValue(ok);
  vi.stubGlobal('fetch', fetcher);
  for (const type of ['gv.syncToIDE', 'gv.checkSyncStatus']) {
    for (const endpoint of [
      undefined,
      {},
      url + '?from=test',
      url + '#extra',
      url + '/other',
      'http://localhost:3030/sync',
      'http://127.0.0.1:0/sync',
      'http://127.0.0.1:65536/sync',
      'https://example.test/sync',
      'http://127.0.0.1:3030@elsewhere.test/sync',
    ]) {
      expect(
        await handlePageRuntimeMessage({ type, url: endpoint, data: [] }, sender),
      ).toMatchObject({ ok: false });
    }
  }
  expect(fetcher).not.toHaveBeenCalled();
});

it('keeps the manual CoBridge contract and omits credentials and redirects for both methods', async () => {
  const fetcher = vi.fn().mockResolvedValue(ok);
  vi.stubGlobal('fetch', fetcher);
  const data = [{ text: 'fixture' }];
  expect(await handlePageRuntimeMessage({ type: 'gv.syncToIDE', url, data }, sender)).toEqual({
    ok: true,
    data: { status: 'success' },
  });
  expect(await handlePageRuntimeMessage({ type: 'gv.checkSyncStatus', url }, sender)).toEqual({
    ok: true,
  });
  const safe = { credentials: 'omit', redirect: 'error', signal: expect.anything() };
  expect(fetcher).toHaveBeenNthCalledWith(
    1,
    url,
    expect.objectContaining({ ...safe, method: 'POST', body: JSON.stringify(data) }),
  );
  expect(fetcher).toHaveBeenNthCalledWith(
    2,
    url,
    expect.objectContaining({ ...safe, method: 'GET' }),
  );
});
