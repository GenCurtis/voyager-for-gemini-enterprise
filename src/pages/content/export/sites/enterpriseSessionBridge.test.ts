import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';

const script = readFileSync('public/enterprise-session-bridge.js', 'utf8');
const origin = 'https://fixture.example';
const channel = 'gv-enterprise-session-bridge';
const route = '/u/0/us/home/cid/fixture/r/session/fixture';
const home = '/u/0/us/home/cid/fixture';

type PageMessage = { source: unknown; origin: string; data: unknown };

function installBridge(
  fetch: (input: string, init: RequestInit) => Promise<unknown>,
  pathname = route,
) {
  let onMessage: ((message: PageMessage) => void) | undefined;
  const page = {
    fetch,
    addEventListener: (_type: string, listener: (message: PageMessage) => void) => {
      onMessage = listener;
    },
    location: { origin, pathname },
    postMessage: vi.fn<(payload: unknown, targetOrigin: string) => void>(),
  };
  runInNewContext(script, { window: page, Headers, TextDecoder });
  const send = (data: unknown) => onMessage?.({ source: page, origin, data });
  const request = (requestId: string, source: unknown = page) =>
    onMessage?.({ source, origin, data: { channel, type: 'getSession', requestId } });
  return { page, request, send };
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

const liveTurn = (
  turnId: string,
  replies: { replyId?: string; createTime: string }[],
  session = 'collections/default/engines/app/sessions/fixture',
) =>
  JSON.stringify([
    {
      streamAssistResponse: {
        sessionInfo: { session, turnId },
        answer: { replies },
      },
    },
  ]);

it('publishes a live streaming turn without a prior session capture', async () => {
  const body = JSON.stringify({
    streamAssistRequest: {
      session: 'sessions/fixture',
      query: { text: 'secret question' },
      assistGenerationConfig: { modelId: 'gemini-4-neon' },
    },
  });
  const response = {
    clone: () => ({
      text: async () =>
        liveTurn('live-turn', [{ replyId: 'r1', createTime: '2026-01-01T00:00:00Z' }]),
    }),
  };
  const { page } = installBridge(async () => response);

  expect(await page.fetch('/widgetStreamAssist', { body })).toBe(response);
  await vi.waitFor(() =>
    expect(page.postMessage).toHaveBeenLastCalledWith(
      {
        channel,
        type: 'turnInfo',
        pathname: route,
        turns: [
          {
            id: 'live-turn',
            model: 'gemini-4-neon',
            spanMs: 0,
            lastReplyAt: Date.parse('2026-01-01T00:00:00Z'),
          },
        ],
      },
      origin,
    ),
  );
  expect(JSON.stringify(page.postMessage.mock.calls)).not.toContain('secret question');
});

it('publishes a live turn when a new session moves from home to its session route', async () => {
  const body = JSON.stringify({
    streamAssistRequest: {
      query: { text: 'hi' },
      assistGenerationConfig: { modelId: 'gemini-4-neon' },
    },
  });
  const response = {
    clone: () => ({
      text: async () =>
        liveTurn(
          'new-turn',
          [{ replyId: 'r1', createTime: '2026-01-01T00:00:00Z' }],
          'sessions/new-session',
        ),
    }),
  };
  const { page, send } = installBridge(async () => response, home);

  await page.fetch('/widgetStreamAssist', { body });
  const sessionRoute = `${home}/r/session/new-session`;
  page.location.pathname = sessionRoute;
  send({ channel, type: 'getTurnInfo' });
  await vi.waitFor(() =>
    expect(page.postMessage).toHaveBeenLastCalledWith(
      {
        channel,
        type: 'turnInfo',
        pathname: sessionRoute,
        turns: [
          {
            id: 'new-turn',
            model: 'gemini-4-neon',
            spanMs: 0,
            lastReplyAt: Date.parse('2026-01-01T00:00:00Z'),
          },
        ],
      },
      origin,
    ),
  );
});

it('merges live streaming turns with an already captured session', async () => {
  const session = {
    name: 'sessions/fixture',
    turns: [
      {
        turnId: 'saved-turn',
        queryConfig: { 'google.discoveryengine.googleapis.com.Assistant.model_id': 'saved-model' },
        detailedAssistAnswer: {
          replies: [{ createTime: '2026-01-01T00:00:00Z' }, { createTime: '2026-01-01T00:00:02Z' }],
        },
      },
    ],
  };
  const hostFetch = vi.fn<(input: string, init: RequestInit) => Promise<unknown>>();
  hostFetch
    .mockResolvedValueOnce({ clone: () => ({ json: async () => ({ session }) }) })
    .mockResolvedValueOnce({
      clone: () => ({
        text: async () =>
          liveTurn('live-turn', [{ replyId: 'r1', createTime: '2026-01-01T00:00:05Z' }]),
      }),
    });
  const { page } = installBridge(hostFetch);

  await page.fetch('/widgetGetSession', {
    body: JSON.stringify({ getSessionRequest: { name: 'sessions/fixture' } }),
  });
  const saved = {
    id: 'saved-turn',
    model: 'saved-model',
    spanMs: 2000,
    lastReplyAt: Date.parse('2026-01-01T00:00:02Z'),
  };
  await vi.waitFor(() =>
    expect(page.postMessage).toHaveBeenLastCalledWith(
      { channel, type: 'turnInfo', pathname: route, turns: [saved] },
      origin,
    ),
  );

  await page.fetch('/widgetStreamAssist', {
    body: JSON.stringify({
      streamAssistRequest: {
        session: 'sessions/fixture',
        assistGenerationConfig: { modelId: 'live-model' },
      },
    }),
  });
  await vi.waitFor(() =>
    expect(page.postMessage).toHaveBeenLastCalledWith(
      {
        channel,
        type: 'turnInfo',
        pathname: route,
        turns: [
          saved,
          {
            id: 'live-turn',
            model: 'live-model',
            spanMs: 0,
            lastReplyAt: Date.parse('2026-01-01T00:00:05Z'),
          },
        ],
      },
      origin,
    ),
  );
});

it('dedupes growing stream snapshots and publishes attribution only', async () => {
  const chunks = [
    '[{"streamAssistResponse":{"sessionInfo":{"session":"sessions/fixture","turnId":"live-turn"},"answer":{"replies":[{"replyId":"r1","createTime":"2026-01-01T00:00:00Z","groundedContent":{"text":"secret answer"}}]}}}',
    ',{"streamAssistResponse":{"sessionInfo":{"session":"sessions/fixture","turnId":"live-turn"},"answer":{"replies":[{"replyId":"r1","createTime":"2026-01-01T00:00:00Z"},{"replyId":"r2","createTime":"2026-01-01T00:00:03.800Z","groundedContent":{"text":"secret answer"}}]}}}]',
  ];
  const encoder = new TextEncoder();
  let index = 0;
  const response = {
    clone: () => ({
      body: {
        getReader: () => ({
          read: async () =>
            index < chunks.length
              ? { done: false, value: encoder.encode(chunks[index++]) }
              : { done: true },
        }),
      },
    }),
  };
  const body = JSON.stringify({
    streamAssistRequest: {
      session: 'sessions/fixture',
      query: { text: 'secret question' },
      assistGenerationConfig: { modelId: 'gemini-4-neon' },
    },
  });
  const { page } = installBridge(async () => response);

  await page.fetch('/widgetStreamAssist', { body });
  await vi.waitFor(() =>
    expect(page.postMessage).toHaveBeenLastCalledWith(
      {
        channel,
        type: 'turnInfo',
        pathname: route,
        turns: [
          {
            id: 'live-turn',
            model: 'gemini-4-neon',
            spanMs: 3800,
            lastReplyAt: Date.parse('2026-01-01T00:00:03.800Z'),
          },
        ],
      },
      origin,
    ),
  );
  const payload = JSON.stringify(page.postMessage.mock.calls);
  expect(payload).not.toContain('secret question');
  expect(payload).not.toContain('secret answer');
});

it('does not publish live turns after switching accounts or sessions', async () => {
  const { page, send } = installBridge(async () => ({
    clone: () => ({
      text: async () =>
        liveTurn('live-turn', [{ replyId: 'r1', createTime: '2026-01-01T00:00:00Z' }]),
    }),
  }));
  await page.fetch('/widgetStreamAssist', {
    body: JSON.stringify({
      streamAssistRequest: {
        session: 'sessions/fixture',
        assistGenerationConfig: { modelId: 'live-model' },
      },
    }),
  });
  await vi.waitFor(() =>
    expect(page.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'turnInfo', pathname: route }),
      origin,
    ),
  );

  page.postMessage.mockClear();
  page.location.pathname = route.replace('/u/0/', '/u/1/');
  send({ channel, type: 'getTurnInfo' });
  expect(page.postMessage).not.toHaveBeenCalled();

  page.location.pathname = route.replace('/session/fixture', '/session/other');
  send({ channel, type: 'getTurnInfo' });
  expect(page.postMessage).not.toHaveBeenCalled();
});
