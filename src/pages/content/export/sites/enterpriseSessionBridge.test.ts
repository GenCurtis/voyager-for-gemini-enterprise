import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';

const script = readFileSync('public/enterprise-session-bridge.js', 'utf8');
const origin = 'https://fixture.example';
const channel = 'gv-enterprise-session-bridge';
const route = '/u/0/us/home/cid/fixture/r/session/fixture';

type PageMessage = { source: unknown; origin: string; data: unknown };

function installBridge(fetch: (input: string, init: RequestInit) => Promise<unknown>) {
  let onMessage: ((message: PageMessage) => void) | undefined;
  const page = {
    fetch,
    addEventListener: (_type: string, listener: (message: PageMessage) => void) => {
      onMessage = listener;
    },
    location: { origin, pathname: route },
    postMessage: vi.fn<(payload: unknown, targetOrigin: string) => void>(),
  };
  runInNewContext(script, { window: page, Headers });
  const request = (requestId: string, source: unknown = page) =>
    onMessage?.({ source, origin, data: { channel, type: 'getSession', requestId } });
  return { page, request };
}

it('answers from the host response without reading authorization headers or fetching again', async () => {
  const session = { name: 'sessions/fixture', turns: [{ turnId: 'first' }] };
  const response = {
    clone: () => ({ json: async () => ({ session }) }),
  };
  const hostFetch = vi.fn<(input: string, init: RequestInit) => Promise<typeof response>>(
    async () => response,
  );
  const readHeaders = vi.fn<() => HeadersInit>(() => ({}));
  const { page, request } = installBridge(hostFetch);

  request('before');
  expect(page.postMessage).toHaveBeenLastCalledWith(
    { channel, type: 'session', requestId: 'before', ok: false, reason: 'not-captured' },
    origin,
  );
  expect(hostFetch).not.toHaveBeenCalled();

  const init = {
    body: JSON.stringify({ getSessionRequest: { name: 'fixture' } }),
    get headers() {
      return readHeaders();
    },
  };
  expect(await page.fetch('/widgetGetSession', init)).toBe(response);
  await vi.waitFor(() => {
    request('after');
    expect(page.postMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        channel,
        type: 'session',
        requestId: 'after',
        ok: true,
        session,
        pathname: route,
      }),
      origin,
    );
  });
  expect(readHeaders).not.toHaveBeenCalled();
  expect(hostFetch).toHaveBeenCalledExactlyOnceWith('/widgetGetSession', init);
});

it('keeps a captured response on its account path and ignores requests from other windows', async () => {
  const { page, request } = installBridge(async () => ({
    clone: () => ({ json: async () => ({ session: { name: 'sessions/fixture' } }) }),
  }));
  await page.fetch('/widgetGetSession', {});
  await vi.waitFor(() => {
    request('current');
    expect(page.postMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({ ok: true }),
      origin,
    );
  });

  page.postMessage.mockClear();
  request('other-window', {});
  expect(page.postMessage).not.toHaveBeenCalled();

  page.location.pathname = route.replace('/u/0/', '/u/1/');
  request('other-account');
  expect(page.postMessage).toHaveBeenCalledExactlyOnceWith(
    { channel, type: 'session', requestId: 'other-account', ok: false, reason: 'not-captured' },
    origin,
  );
});

it('publishes the last valid reply time independently of the later session save time', async () => {
  const session = {
    name: 'sessions/fixture',
    turns: [
      {
        turnId: 'answer',
        createdAt: '2026-01-01T12:00:30Z',
        detailedAssistAnswer: {
          replies: [{ createTime: '2026-01-01T12:00:00.200Z' }],
        },
      },
      { turnId: 'other', detailedAssistAnswer: { replies: [{ createTime: '0' }] } },
    ],
  };
  const { page } = installBridge(async () => ({
    clone: () => ({ json: async () => ({ session }) }),
  }));
  await page.fetch('/widgetGetSession', {});
  await vi.waitFor(() =>
    expect(page.postMessage).toHaveBeenCalledExactlyOnceWith(
      {
        channel,
        type: 'turnInfo',
        pathname: route,
        turns: [
          {
            id: 'answer',
            model: '',
            spanMs: 0,
            lastReplyAt: Date.parse('2026-01-01T12:00:00.200Z'),
          },
          { id: 'other', model: '', spanMs: 0 },
        ],
      },
      origin,
    ),
  );
});

it('publishes only attribution from the matching turn, without query or response content', async () => {
  const session = {
    name: 'sessions/fixture',
    turns: [
      { turnId: 'question', query: { text: 'private question' } },
      {
        turnId: 'answer',
        queryConfig: { 'google.discoveryengine.googleapis.com.Assistant.model_id': 'test-model' },
        detailedAssistAnswer: {
          replies: [
            { createTime: '2026-01-01T00:00:00Z' },
            { createTime: '2026-01-01T00:00:03.800Z', groundedContent: { text: 'private answer' } },
          ],
        },
      },
    ],
  };
  const { page } = installBridge(async () => ({
    clone: () => ({ json: async () => ({ session }) }),
  }));
  await page.fetch('/widgetGetSession', {});
  await vi.waitFor(() =>
    expect(page.postMessage).toHaveBeenCalledExactlyOnceWith(
      {
        channel,
        type: 'turnInfo',
        pathname: route,
        turns: [
          {
            id: 'answer',
            model: 'test-model',
            spanMs: 3800,
            lastReplyAt: Date.parse('2026-01-01T00:00:03.800Z'),
          },
        ],
      },
      origin,
    ),
  );
});
