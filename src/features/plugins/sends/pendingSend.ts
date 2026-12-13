import { navigationApi } from '@/pages/content/utils/navigationApi';
import { watchRouteChanges } from '@/pages/content/utils/routeWatcher';

import { startMachine } from '../runtime/stateMachine';

/** Only a verified Enterprise home submission may wait for its first assigned key. */
export const NEW_CHAT = Symbol('unassigned');
type Destination = string | typeof NEW_CHAT;

export interface PendingSendData {
  readonly sentAt: number;
  readonly conversationKey: Destination;
  readonly known: ReadonlySet<string>;
  readonly prompt: string;
}
interface TurnSnapshot {
  readonly key: string;
  readonly prompt: string;
}
type SendState =
  | { readonly status: 'pending'; readonly data: PendingSendData }
  | {
      readonly status: 'ended';
      readonly sent: {
        readonly turnKey: string;
        readonly conversationKey: string;
        readonly at: number;
      } | null;
    };
type SendEvent =
  | { readonly type: 'retire' }
  | {
      readonly type: 'observed';
      readonly conversationKey: Destination | null;
      readonly newest: TurnSnapshot | null;
    };

function transition(state: SendState, event: SendEvent): SendState {
  if (state.status === 'ended') return state;
  const bound = state.data.conversationKey;
  if (
    event.type === 'retire' ||
    event.conversationKey === null ||
    (bound !== NEW_CHAT && event.conversationKey !== bound)
  )
    return { status: 'ended', sent: null };
  if (event.conversationKey === NEW_CHAT) return state;
  const { newest } = event;
  if (
    !newest ||
    state.data.known.has(newest.key) ||
    (state.data.prompt !== '' && newest.prompt !== state.data.prompt)
  )
    return bound === NEW_CHAT
      ? { ...state, data: { ...state.data, conversationKey: event.conversationKey } }
      : state;
  return {
    status: 'ended',
    sent: {
      turnKey: newest.key,
      conversationKey: event.conversationKey,
      at: state.data.sentAt,
    },
  };
}

/** Each submission owns exactly its observation window; retirement cannot report a later chat. */
export function startPendingSend(
  data: PendingSendData,
  ports: {
    readonly doc: Document;
    readonly signal: AbortSignal;
    newest(): { readonly key: string; readPrompt(): string } | null;
    conversation(): Destination | null;
    report(sent: {
      readonly turnKey: string;
      readonly conversationKey: string;
      readonly at: number;
    }): void;
  },
): () => void {
  const machine = startMachine<SendState, SendEvent>(
    {
      id: 'catalogUserSend',
      transition,
      effects: {
        pending: (stay) => {
          const first = data.conversationKey === NEW_CHAT;
          const scan = () => {
            // Lock the first destination even if its prompt has not mounted yet.
            if (first) {
              const conversationKey = ports.conversation();
              stay.send({ type: 'observed', conversationKey, newest: null });
              if (stay.signal.aborted || conversationKey === NEW_CHAT) return;
            }
            const newest = ports.newest();
            if (!newest || data.known.has(newest.key)) return;
            // Streaming elsewhere cannot make a known user turn worth serializing again.
            const prompt = data.prompt === '' ? '' : newest.readPrompt();
            if (data.prompt !== '' && prompt !== data.prompt) return;
            stay.send({
              type: 'observed',
              conversationKey: ports.conversation(),
              newest: { key: newest.key, prompt },
            });
          };
          const route = () => {
            if (!first && ports.conversation() !== data.conversationKey)
              stay.send({ type: 'retire' });
            else scan();
          };
          stay.scope.on(ports.signal, 'abort', () => stay.send({ type: 'retire' }));
          stay.scope.observe(
            ports.doc.body,
            {
              childList: true,
              subtree: true,
              ...(first ? { attributeFilter: ['class', 'data-turn-id'] } : {}),
            },
            scan,
          );
          if (first) {
            const nav = navigationApi();
            if (nav) stay.scope.on(nav, 'currententrychange', route);
            stay.scope.on(
              ports.doc,
              'click',
              (event) => {
                if (event.composedPath().some((x) => x instanceof Element && x.matches('a[href]')))
                  stay.send({ type: 'retire' });
              },
              { capture: true },
            );
          }
          stay.scope.effect(() => watchRouteChanges(route), 'user-sends:route');
          stay.scope.timer(() => stay.send({ type: 'retire' }), 30_000);
        },
        ended: (stay) => {
          const { sent } = stay.state();
          if (sent && !ports.signal.aborted && ports.conversation() === sent.conversationKey)
            ports.report(sent);
        },
      },
    },
    ports.signal.aborted ? { status: 'ended', sent: null } : { status: 'pending', data },
  );
  return () => {
    machine.send({ type: 'retire' });
    void machine.stop();
  };
}
