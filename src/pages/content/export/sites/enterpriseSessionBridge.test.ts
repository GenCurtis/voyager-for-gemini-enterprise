import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';

const script = readFileSync('public/enterprise-session-bridge.js', 'utf8');
const origin = 'https://fixture.example';
const channel = 'gv-enterprise-session-bridge';

it('answers from the host response without reading authorization headers or fetching again', async () => {
  const session = { name: 'sessions/fixture', turns: [{ turnId: 'first' }] };
  const response = {
    clone: () => ({ json: async () => ({ session }) }),
  };
  const hostFetch = vi.fn<(input: string, init: RequestInit) => Promise<typeof response>>(
    async () => response,
  );
  const readHeaders = vi.fn<() => HeadersInit>(() => ({}));
  const events = new EventTarget();
  const page = {
    fetch: hostFetch,
    addEventListener: events.addEventListener.bind(events),
    location: { origin },
    postMessage: vi.fn<(payload: unknown, targetOrigin: string) => void>(),
  };
  runInNewContext(script, { window: page, Headers });

  function request(requestId: string): void {
    events.dispatchEvent(
      new MessageEvent('message', { origin, data: { channel, type: 'getSession', requestId } }),
    );
  }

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
      expect.objectContaining({ channel, type: 'session', requestId: 'after', ok: true, session }),
      origin,
    );
  });
  expect(readHeaders).not.toHaveBeenCalled();
  expect(hostFetch).toHaveBeenCalledExactlyOnceWith('/widgetGetSession', init);
});
