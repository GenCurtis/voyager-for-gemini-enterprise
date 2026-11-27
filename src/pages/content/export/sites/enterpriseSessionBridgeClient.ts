/**
 * Isolated-world client for `public/enterprise-session-bridge.js`.
 *
 * The bridge runs in the page's MAIN world because it has to wrap the app's
 * own `fetch` call to `widgetGetSession`. It keeps the request headers and
 * session response in a closure; the content script only receives the session
 * JSON through this postMessage channel.
 */

export const ENTERPRISE_SESSION_CHANNEL = 'gv-enterprise-session-bridge';

export interface EnterpriseApiContent {
  readonly text?: string;
  readonly thought?: boolean;
  readonly role?: string;
  readonly inlineData?: {
    readonly data?: string;
    readonly mimeType?: string;
  };
}

export interface EnterpriseApiReply {
  readonly groundedContent?: {
    readonly content?: EnterpriseApiContent;
  };
}

export interface EnterpriseApiTurn {
  readonly query?: {
    readonly queryId?: string;
    readonly text?: string;
    readonly parts?: ReadonlyArray<{ readonly text?: string }>;
  };
  readonly detailedAssistAnswer?: {
    readonly replies?: ReadonlyArray<EnterpriseApiReply>;
  };
  readonly detailedAnswer?: {
    readonly replies?: ReadonlyArray<EnterpriseApiReply>;
  };
  readonly assistAnswer?: string;
  readonly turnId?: string;
}

export interface EnterpriseApiSession {
  readonly name?: string;
  readonly displayName?: string;
  readonly turns?: ReadonlyArray<EnterpriseApiTurn>;
}

export interface EnterpriseSessionPayload {
  readonly ok: boolean;
  readonly session?: EnterpriseApiSession;
  /** Numeric session id from the captured request body. */
  readonly sessionId?: string;
  readonly updatedAt?: number;
  readonly reason?: string;
}

export function requestEnterpriseSession(timeoutMs = 2500): Promise<EnterpriseSessionPayload | null> {
  if (typeof window === 'undefined' || typeof window.postMessage !== 'function') {
    return Promise.resolve(null);
  }

  const requestId = `gv-session-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  return new Promise((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => finish(null), timeoutMs);

    const finish = (value: EnterpriseSessionPayload | null): void => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      resolve(value);
    };

    const onMessage = (event: MessageEvent): void => {
      if (event.source !== window) return;
      const data = event.data as
        | (Partial<EnterpriseSessionPayload> & {
            readonly channel?: string;
            readonly type?: string;
            readonly requestId?: string;
          })
        | null;
      if (!data || data.channel !== ENTERPRISE_SESSION_CHANNEL) return;
      if (data.type !== 'session' || data.requestId !== requestId) return;
      finish(data as EnterpriseSessionPayload);
    };

    window.addEventListener('message', onMessage);
    window.postMessage(
      { channel: ENTERPRISE_SESSION_CHANNEL, type: 'getSession', requestId },
      window.location.origin,
    );
  });
}
