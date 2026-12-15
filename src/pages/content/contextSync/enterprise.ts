import { watchRouteChanges } from '@/core/runtime/routeWatcher';
import { contextSyncPort } from '@/core/services/contextSyncEndpoint';
import { ENTERPRISE_ORIGIN, enterpriseSession } from '@/core/services/enterpriseChatRoute';
import { SyncService } from '@/features/contextSync/services/SyncService';
import type { DialogNode, EnterpriseIdeRequest } from '@/features/contextSync/types';
import type { PluginScope } from '@/features/plugins/runtime/pluginScope';
import { startMachine } from '@/features/plugins/runtime/stateMachine';
import { getTranslationSync as t } from '@/utils/i18n';

import { readEnterpriseDialogue } from '../enterpriseDialogue';
import { navigationApi } from '../utils/navigationApi';

type Transfer = { path: string; port: number; reply: (result: unknown) => void };
type State =
  | { status: 'idle' }
  | { status: 'reading'; transfer: Transfer }
  | { status: 'sending'; transfer: Transfer; data: DialogNode[] }
  | { status: 'finished'; transfer: Transfer; ok: boolean };
type Event =
  | { type: 'start'; transfer: Transfer }
  | { type: 'ready'; data: DialogNode[] }
  | { type: 'complete'; ok: boolean }
  | { type: 'reset' };

function transition(state: State, event: Event): State {
  if (state.status === 'idle')
    return event.type === 'start' ? { status: 'reading', transfer: event.transfer } : state;
  if (state.status === 'finished') return event.type === 'reset' ? { status: 'idle' } : state;
  if (event.type === 'complete')
    return { status: 'finished', transfer: state.transfer, ok: event.ok };
  if (state.status === 'reading' && event.type === 'ready')
    return { status: 'sending', transfer: state.transfer, data: event.data };
  return state;
}

function allowed(
  request: Partial<EnterpriseIdeRequest>,
  sender: chrome.runtime.MessageSender,
): request is EnterpriseIdeRequest {
  // Options hosts the same popup when the toolbar cannot open (sourceTabId).
  const page = sender.url?.split(/[?#]/)[0];
  return (
    sender.id === chrome.runtime.id &&
    (page === chrome.runtime.getURL('src/pages/popup/index.html') ||
      page === chrome.runtime.getURL('src/pages/options/index.html')) &&
    (!sender.tab || sender.tab.url?.split(/[?#]/)[0] === page) &&
    typeof request.port === 'number' &&
    contextSyncPort(request.port) !== null &&
    !!enterpriseSession(location.href) &&
    request.enterprisePath === location.pathname
  );
}

function node(text: string, user: boolean, index: number): DialogNode {
  return {
    url: ENTERPRISE_ORIGIN,
    className: user ? 'user' : 'assistant',
    text,
    is_user_likely: user,
    is_ai_likely: !user,
    rect: { top: index, left: 0, width: 0 },
  };
}

function error() {
  return {
    status: 'error',
    message: t('syncError').replace('{error}', t('researchPackCaptureFailed')),
  };
}

/** The extension popup selects the session and port. Never forward a URL, title or service response. */
export function activateEnterpriseContextSync(scope: PluginScope): void {
  if (window.top !== window) return;
  const service = SyncService.getInstance();
  const machine = startMachine<State, Event>(
    {
      id: 'enterpriseContextSync',
      transition,
      effects: {
        reading(stay) {
          const { path, port } = stay.state().transfer;
          const fail = () => stay.send({ type: 'complete', ok: false });
          const changed = () => {
            if (location.pathname !== path) fail();
          };
          stay.scope.effect(() => watchRouteChanges(changed), 'watch-source');
          const navigation = navigationApi();
          if (navigation)
            stay.scope.effect(() => {
              navigation.addEventListener('currententrychange', changed);
              return () => navigation.removeEventListener('currententrychange', changed);
            }, 'check-source');
          const capture = async () => {
            const turns = await readEnterpriseDialogue(stay.signal);
            if (!turns?.length || stay.signal.aborted || (await service.serverPort()) !== port)
              return fail();
            if (stay.signal.aborted || scope.signal.aborted || location.pathname !== path)
              return fail();
            const data: DialogNode[] = [];
            for (const turn of turns) {
              if (!turn.assistant) return fail();
              data.push(
                node(turn.user, true, data.length),
                node(turn.assistant, false, data.length + 1),
              );
            }
            stay.send({ type: 'ready', data });
          };
          void capture().catch(fail);
        },
        sending(stay) {
          const { data, transfer } = stay.state();
          void service.syncToIDE(data, transfer.port).then(
            (response) => stay.send({ type: 'complete', ok: response?.status !== 'error' }),
            () => stay.send({ type: 'complete', ok: false }),
          );
        },
        finished({ state, send }) {
          const { transfer, ok } = state();
          try {
            transfer.reply(ok ? { status: 'success' } : error());
          } finally {
            send({ type: 'reset' });
          }
        },
      },
    },
    { status: 'idle' },
  );
  scope.effect(
    () => () => {
      machine.send({ type: 'complete', ok: false });
      return machine.stop();
    },
    'stop-context-sync',
  );
  scope.onChromeEvent(chrome.runtime.onMessage, (raw: unknown, sender, reply) => {
    if (
      !raw ||
      typeof raw !== 'object' ||
      !('action' in raw) ||
      raw.action !== 'sync_enterprise_to_ide'
    )
      return;
    const request = raw as Partial<EnterpriseIdeRequest>;
    if (scope.signal.aborted || machine.state.status !== 'idle' || !allowed(request, sender)) {
      reply(error());
      return;
    }
    machine.send({
      type: 'start',
      transfer: { path: request.enterprisePath, port: request.port, reply },
    });
    return true;
  });
}
