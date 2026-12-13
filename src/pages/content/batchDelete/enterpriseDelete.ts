import { askConfirm } from '@/core/ui/confirm';
import { startMachine } from '@/features/plugins/runtime/stateMachine';
import { getTranslationSyncUnsafe as t } from '@/utils/i18n';

import {
  type NativeChat,
  hasChat,
  openMenuItem,
  recentChats,
  recentList,
  sameChat,
} from '../enterpriseRecentMenu';
import { MAX_BATCH_DELETE_COUNT } from './constants';

function showMenu(chat: NativeChat): () => void {
  chat.button.setAttribute('data-gv-batch-target', '');
  if (
    chat.button.getAttribute('data-aria-expanded') === 'false' &&
    chat.button.checkVisibility?.() !== false
  )
    chat.button.click();
  return () => chat.button.removeAttribute('data-gv-batch-target');
}

type Batch = { chats: readonly NativeChat[]; index: number; anchor: HTMLElement };
type State =
  | { status: 'idle' }
  | { status: 'confirm'; batch: Batch }
  | { status: 'opening'; batch: Batch }
  | { status: 'waiting'; batch: Batch }
  | { status: 'finished'; batch: Batch };
type Event =
  | { type: 'ask'; batch: Batch }
  | { type: 'accept' }
  | { type: 'ready' }
  | { type: 'removed' }
  | { type: 'fail' }
  | { type: 'reset' };

function transition(state: State, event: Event): State {
  if (event.type === 'reset') return { status: 'idle' };
  if (state.status === 'idle')
    return event.type === 'ask' ? { status: 'confirm', batch: event.batch } : state;
  const { batch } = state;
  if (event.type === 'fail') return { status: 'finished', batch };
  if (state.status === 'confirm' && event.type === 'accept') return { status: 'opening', batch };
  if (state.status === 'opening' && event.type === 'ready') return { status: 'waiting', batch };
  if (state.status === 'waiting' && event.type === 'removed') {
    const index = batch.index + 1;
    return {
      status: index === batch.chats.length ? 'finished' : 'opening',
      batch: { ...batch, index },
    };
  }
  return state;
}

/** One user confirmation for an immutable list. Never accept the host's confirmation on their behalf. */
export function createEnterpriseDelete(
  list: HTMLElement,
  finished: (success: number, total: number) => void,
) {
  const path = location.pathname;
  const current = () => location.pathname === path && list.isConnected;
  const matches = ({ chats, index }: Batch) => {
    if (!current() || recentList() !== list) return false;
    const live = recentChats(list, 'delete');
    return chats.slice(index).every((chat) => live.some((r) => sameChat(chat, r)));
  };
  return startMachine<State, Event>(
    {
      id: 'enterpriseBatchDelete',
      transition,
      effects: {
        confirm({ state, signal, send }) {
          const batch = state().batch;
          if (
            !batch.chats.length ||
            batch.chats.length > MAX_BATCH_DELETE_COUNT ||
            !matches(batch)
          ) {
            send({ type: 'reset' });
            return;
          }
          void askConfirm<'delete'>({
            message: t('batch_delete_confirm').replace('{count}', String(batch.chats.length)),
            details: batch.chats.map((c) => c.label),
            tone: 'danger',
            anchor: batch.anchor,
            requireTrusted: true,
            choices: [{ id: 'delete', label: t('pm_delete') }],
            signal,
          }).then(
            (answer) => send({ type: answer === 'delete' ? 'accept' : 'reset' }),
            () => send({ type: 'reset' }),
          );
        },
        opening({ state, send, scope }) {
          const batch = state().batch,
            chat = batch.chats[batch.index];
          if (!matches(batch) || list.querySelector('md-menu[open]')) {
            send({ type: 'fail' });
            return;
          }
          scope.timer(() => send({ type: 'fail' }), 2000);
          scope.effect(() => showMenu(chat), 'native-menu');
          const check = () => {
            if (!current() || !list.contains(chat.row)) send({ type: 'fail' });
            else if (openMenuItem(chat, 'delete')) send({ type: 'ready' });
          };
          check();
          scope.timer(check, 100, { repeat: true });
        },
        waiting({ state, send, scope }) {
          const batch = state().batch,
            chat = batch.chats[batch.index];
          const item = matches(batch) && openMenuItem(chat, 'delete');
          if (!item) {
            send({ type: 'fail' });
            return;
          }
          const siblings = recentChats(list, 'delete').filter((c) => c.row !== chat.row);
          // Whole-list replacement or virtualization is not an acknowledgement.
          let stable = 0;
          scope.timer(() => send({ type: 'fail' }), 30_000);
          scope.timer(
            () => {
              if (!current()) {
                send({ type: 'fail' });
                return;
              }
              if (chat.row.isConnected) {
                if (!list.contains(chat.row) || stable > 0) send({ type: 'fail' });
                return;
              }
              if (hasChat(list, chat.path) || siblings.some((c) => !list.contains(c.row))) {
                send({ type: 'fail' });
                return;
              }
              if (
                document.querySelector(
                  'dialog[open],md-dialog[open],[role=dialog][aria-modal=true]',
                )
              ) {
                stable = 0;
                return;
              }
              if (++stable === 4) send({ type: 'removed' });
            },
            125,
            { repeat: true },
          );
          item.click();
        },
        finished({ state, send }) {
          const { batch } = state();
          finished(batch.index, batch.chats.length);
          send({ type: 'reset' });
        },
      },
    },
    { status: 'idle' },
  );
}
