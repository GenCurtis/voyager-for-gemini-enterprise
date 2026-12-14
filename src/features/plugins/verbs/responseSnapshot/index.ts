import { getPrimitiveContract } from '../contracts';
import type { Primitive } from '../types';
import { showSnapshot } from './panel';

interface SnapshotParams {
  body: string;
  streaming: string;
  withdrawn: string;
  complete: string;
}

type Snapshot =
  | { phase: 'streaming'; key: string | null; text: string }
  | { phase: 'shown'; key: string | null; remove: () => void };

function isSelector(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= 2000;
}

export const responseSnapshotPrimitive: Primitive<SnapshotParams> = {
  contract: getPrimitiveContract('responseSnapshot')!,
  validateParams(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return {
        success: false,
        error: [{ path: 'params', message: 'expected selector parameters' }],
      };
    }
    const { body, streaming, withdrawn, complete, ...extra } = raw as Record<string, unknown>;
    if (
      !isSelector(body) ||
      !isSelector(streaming) ||
      !isSelector(withdrawn) ||
      !isSelector(complete) ||
      Object.keys(extra).length
    ) {
      return {
        success: false,
        error: [
          { path: 'params', message: 'expected body, streaming, withdrawn and complete selectors' },
        ],
      };
    }
    return { success: true, data: { body, streaming, withdrawn, complete } };
  },

  activate(scope, params, context) {
    const { doc, adapter } = context;
    const selector = adapter?.selectors.assistantTurn;
    const view = doc.defaultView;
    if (!selector || !view) return;
    const probe = doc.createElement('div');
    for (const query of [selector, ...Object.values(params)]) probe.matches(query);
    const replies = () => doc.querySelectorAll(selector);
    context.setTargetCounter(() => replies().length);

    // The pathname includes the account slot, tenant and conversation. A turn id
    // additionally guards against the host reusing a node within a conversation.
    const keys = adapter.turnKeyAttributes ?? [];
    const keyOf = (reply: Element) => {
      for (const name of keys) {
        const value = reply.closest('[' + name + ']')?.getAttribute(name);
        if (value) return value;
      }
      return null;
    };
    let path = view.location.pathname;
    const snapshots = new Map<Element, Snapshot>();
    const forget = (reply: Element) => {
      const snapshot = snapshots.get(reply);
      snapshots.delete(reply);
      if (snapshot?.phase === 'shown') snapshot.remove();
    };
    const clear = () => snapshots.forEach((_, reply) => forget(reply));
    const checkRoute = () => {
      if (view.location.pathname === path) return;
      path = view.location.pathname;
      clear();
    };

    const update = (reply: Element) => {
      if (!reply.isConnected) return;
      const root = reply.shadowRoot ?? reply;
      const key = keyOf(reply);
      const previous = snapshots.get(reply);
      if (previous && previous.key !== key) forget(reply);
      const current = snapshots.get(reply);
      if (root.querySelector(params.withdrawn)) {
        if (current?.phase === 'streaming') {
          snapshots.set(reply, { phase: 'shown', key, remove: showSnapshot(reply, current.text) });
        }
        return;
      }
      if (current?.phase === 'shown' || root.querySelector(params.complete)) {
        forget(reply);
      }
      // The host can clear the answer one mutation before inserting the
      // withdrawal notice. Keep the last nonempty text across that gap.
      if (!root.querySelector(params.streaming)) return;
      const text = Array.from(root.querySelectorAll<HTMLElement>(params.body))
        .map((node) => (node.innerText ?? node.textContent ?? '').trim())
        .filter(Boolean)
        .join('\n\n');
      if (text) snapshots.set(reply, { phase: 'streaming', key, text });
    };

    scope.effect(() => clear, 'response snapshots');
    scope.on(view, 'pagehide', clear);
    scope.on(view, 'popstate', checkRoute);
    if ('navigation' in view && view.navigation instanceof EventTarget) {
      scope.on(view.navigation, 'currententrychange', checkRoute);
    } else {
      scope.timer(checkRoute, 500, { repeat: true });
    }
    // The Enterprise adapter follows open shadow roots for queries, closest
    // and observation. Only revisit the affected reply on each token.
    scope.observe(
      doc.documentElement,
      {
        childList: true,
        subtree: true,
        characterData: true,
        ...(keys.length ? { attributes: true, attributeFilter: [...keys] } : {}),
      },
      (records) => {
        checkRoute();
        const changed = new Set<Element>();
        for (const reply of snapshots.keys()) {
          if (!reply.isConnected || snapshots.get(reply)?.key !== keyOf(reply)) forget(reply);
        }
        for (const record of records) {
          const target = record.target;
          const element =
            target instanceof ShadowRoot
              ? target.host
              : target instanceof Element
                ? target
                : target.parentElement;
          const reply = element?.closest(selector);
          if (reply) {
            changed.add(reply);
            continue;
          }
          for (const node of record.addedNodes) {
            if (!(node instanceof Element)) continue;
            if (node.matches(selector)) changed.add(node);
            else
              (node.shadowRoot ?? node)
                .querySelectorAll(selector)
                .forEach((item) => changed.add(item));
          }
        }
        changed.forEach(update);
      },
    );
    replies().forEach(update);
    return { updateSettings() {} };
  },
};
