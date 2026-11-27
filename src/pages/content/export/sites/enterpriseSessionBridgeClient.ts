/**
 * Isolated-world client for `public/enterprise-session-bridge.js`.
 *
 * The bridge runs in the page's MAIN world because it has to wrap the app's
 * own `fetch` call to `widgetGetSession`. It retains the session response and
 * its identity in a closure; the content script receives them through this
 * postMessage channel.
 */

export const ENTERPRISE_SESSION_CHANNEL = 'gv-enterprise-session-bridge';

interface EnterpriseSessionCapture {
  readonly session: unknown;
  readonly pathname: string;
  readonly sessionId?: string;
}

export function requestEnterpriseSession(
  signal?: AbortSignal,
  timeoutMs = 2500,
): Promise<EnterpriseSessionCapture | null> {
  if (typeof window === 'undefined' || signal?.aborted) {
    return Promise.resolve(null);
  }

  const requestId = `gv-session-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const origin = window.location.origin;

  return new Promise((resolve) => {
    const timer = window.setTimeout(() => finish(null), timeoutMs);
    const abort = () => finish(null);

    const finish = (value: EnterpriseSessionCapture | null): void => {
      window.clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      signal?.removeEventListener('abort', abort);
      resolve(value);
    };

    const onMessage = (event: MessageEvent): void => {
      if (event.source !== window || event.origin !== origin) return;
      const data: unknown = event.data;
      if (
        !data ||
        typeof data !== 'object' ||
        !('channel' in data) ||
        data.channel !== ENTERPRISE_SESSION_CHANNEL ||
        !('type' in data) ||
        data.type !== 'session' ||
        !('requestId' in data) ||
        data.requestId !== requestId
      )
        return;
      if (
        !('ok' in data) ||
        data.ok !== true ||
        !('pathname' in data) ||
        typeof data.pathname !== 'string' ||
        !('session' in data)
      ) {
        finish(null);
        return;
      }
      const sessionId =
        'sessionId' in data && typeof data.sessionId === 'string' ? data.sessionId : undefined;
      finish({ session: data.session, pathname: data.pathname, sessionId });
    };

    window.addEventListener('message', onMessage);
    signal?.addEventListener('abort', abort, { once: true });
    try {
      window.postMessage(
        { channel: ENTERPRISE_SESSION_CHANNEL, type: 'getSession', requestId },
        origin,
      );
    } catch {
      finish(null);
    }
  });
}
