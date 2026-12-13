import { isUserEvent } from '@/core/utils/userEvent';
import type { SiteIdentity } from '@/features/folder/sites/siteIdentity';
import site from '@/features/plugins/catalog/sites/gemini-enterprise/site.json';
import { startMachine, type Stay } from '@/features/plugins/runtime/stateMachine';
import {
  openMenuItem,
  recentChats,
  recentList,
  sameChat,
} from '@/pages/content/enterpriseRecentMenu';
import { watchRouteChanges } from '@/pages/content/utils/routeWatcher';

import type { NativeRenameOptions } from './types';

type State =
  | { status: 'menu' }
  | { status: 'opening'; item: HTMLElement }
  | { status: 'editing'; dialog: HTMLElement }
  | { status: 'saving'; title: string }
  | { status: 'finished'; title: string | null };
type Action =
  | { type: 'rename'; item: HTMLElement }
  | { type: 'ready'; dialog: HTMLElement }
  | { type: 'confirm'; title: string }
  | { type: 'finish'; title: string | null };
function transition(state: State, event: Action): State {
  if (event.type === 'finish') return { status: 'finished', title: event.title };
  if (state.status === 'menu' && event.type === 'rename')
    return { status: 'opening', item: event.item };
  if (state.status === 'opening' && event.type === 'ready')
    return { status: 'editing', dialog: event.dialog };
  if (state.status === 'editing' && event.type === 'confirm')
    return { status: 'saving', title: event.title };
  return state;
}

const DIALOG = 'md-dialog.rename-dialog[open]';
const FIELD = 'md-outlined-text-field.name-text';
const CONFIRM = 'md-text-button.confirm-rename-button';

/** The host owns editing and saving. Opening the dialog alone must never clear
 * a stored custom title, even if the host has since renamed the conversation. */
export function enterpriseRename(identity: SiteIdentity) {
  const pending = new WeakSet<HTMLElement>();
  return async (id: string, options: NativeRenameOptions): Promise<string | null> => {
    const list = recentList();
    const path = location.pathname;
    if (!list || pending.has(list) || list.querySelector('md-menu[open],md-dialog[open]'))
      return null;
    const current = () => {
      if (
        options.signal.aborted ||
        location.pathname !== path ||
        recentList() !== list ||
        !options.sidebar()?.contains(list)
      )
        return null;
      const row = recentChats(list, 'folder').find((c) => identity.readPath(c.path)?.id === id);
      return row && !row.button.hasAttribute('data-gv-batch-target') ? row : null;
    };
    const chat = current();
    if (!chat || chat.button.getAttribute('data-aria-expanded') !== 'false') return null;
    const release = options.reveal(id);
    pending.add(list);
    const cancel: Action = { type: 'finish', title: null };
    let resolve!: (title: string | null) => void;
    const result = new Promise<string | null>((done) => {
      resolve = done;
    });
    const watch = (
      stay: Pick<Stay<State, Action>, 'scope' | 'send'>,
      check: () => void,
      timeout?: number,
    ) => {
      const { scope, send } = stay;
      const stop = () => send(cancel);
      scope.on(options.signal, 'abort', stop);
      scope.effect(() =>
        watchRouteChanges(() => {
          if (location.pathname !== path) stop();
        }),
      );
      scope.observe(
        list,
        {
          subtree: true,
          childList: true,
          characterData: true,
          attributeFilter: ['id', 'href', 'open', 'anchor', 'disabled', 'data-aria-expanded'],
        },
        check,
      );
      if (timeout) scope.timer(stop, timeout);
      // Removing the entire sidebar produces no mutation inside the old list.
      else
        scope.timer(
          () => {
            if (!list.isConnected) stop();
          },
          1000,
          { repeat: true },
        );
    };
    const machine = startMachine<State, Action>(
      {
        id: 'enterpriseFolderRename',
        transition,
        effects: {
          menu(stay) {
            const check = () => {
              const live = current();
              if (!live || !sameChat(chat, live)) return stay.send(cancel);
              const item = openMenuItem(live, 'rename');
              if (item && list.querySelectorAll('md-menu[open]').length === 1)
                stay.send({ type: 'rename', item });
            };
            watch(stay, check, 2500);
            chat.row
              .querySelector<HTMLElement>(site.folders.rows.link)
              ?.focus({ preventScroll: true });
            const target = current();
            if (
              !target ||
              !sameChat(chat, target) ||
              chat.button.getAttribute('data-aria-expanded') !== 'false' ||
              chat.button.checkVisibility?.({ visibilityProperty: true }) === false
            )
              return stay.send(cancel);
            chat.button.click();
            check();
          },
          opening(stay) {
            const check = () => {
              const live = current();
              if (!live || !sameChat(chat, live)) return stay.send(cancel);
              const dialogs = chat.row.querySelectorAll<HTMLElement>(DIALOG);
              if (
                dialogs.length === 1 &&
                dialogs[0].querySelector(FIELD) &&
                dialogs[0].querySelector(CONFIRM)
              )
                stay.send({ type: 'ready', dialog: dialogs[0] });
            };
            watch(stay, check, 2500);
            const item = stay.state().item;
            if (openMenuItem(chat, 'rename') !== item) return stay.send(cancel);
            item.click();
            check();
          },
          editing(stay) {
            const { dialog } = stay.state();
            const valid = () => {
              const live = current();
              return live && sameChat(chat, live) && chat.row.querySelector(DIALOG) === dialog;
            };
            watch(stay, () => {
              if (!valid()) stay.send(cancel);
            });
            const submit = (event: Event) => {
              if (!isUserEvent(event) || !valid()) return;
              const button = dialog.querySelector(CONFIRM);
              const editor = dialog.querySelector(FIELD);
              if (!button || !editor || button.matches('[disabled],[aria-disabled=true]')) return;
              const viaKey = event instanceof KeyboardEvent;
              if (viaKey && (event.key !== 'Enter' || event.isComposing)) return;
              if (!event.composedPath().includes(viaKey ? editor : button)) return;
              const title = editor.shadowRoot?.querySelector('input')?.value.trim();
              if (title && title !== chat.label) stay.send({ type: 'confirm', title });
            };
            stay.scope.on(dialog, 'click', submit, { capture: true });
            stay.scope.on(dialog, 'keydown', submit, { capture: true });
          },
          saving(stay) {
            const { title } = stay.state();
            const check = () => {
              const live = current();
              if (
                !live ||
                live.row !== chat.row ||
                live.button !== chat.button ||
                live.buttonId !== chat.buttonId
              )
                return stay.send(cancel);
              if (!chat.row.querySelector(DIALOG) && live.label === title)
                stay.send({ type: 'finish', title });
            };
            watch(stay, check, 5000);
            check();
          },
          finished({ state }) {
            resolve(state().title);
          },
        },
      },
      { status: 'menu' },
    );
    try {
      return await result;
    } finally {
      pending.delete(list);
      release();
      await machine.stop();
    }
  };
}
