import type { ConversationReference } from '@/core/types/folder';
import { isUserEvent } from '@/core/utils/userEvent';
import type { SiteIdentity } from '@/features/folder/sites/siteIdentity';
import { startMachine } from '@/features/plugins/runtime/stateMachine';
import { recentSelection } from '@/pages/content/batchDelete/enterpriseSelection';
import {
  type NativeChat,
  openMenuItem,
  recentChats,
  recentList,
  sameChat,
} from '@/pages/content/enterpriseRecentMenu';
import { enterpriseMenuItem } from '@/pages/content/shared/enterpriseMenuItem';

import { folderIcon } from './moveMenuEntry';
import type { SiteMoveMenu, SiteMoveMenuOptions } from './types';

function openRow(sidebar: HTMLElement | null) {
  if (!sidebar || !sidebar.querySelector('md-menu[open]')) return null;
  const list = recentList();
  if (!list || !sidebar.contains(list) || list.querySelectorAll('md-menu[open]').length !== 1)
    return null;
  const candidates = recentChats(list, 'folder').filter(
    (c) => c.button.getAttribute('data-aria-expanded') === 'true',
  );
  if (candidates.length !== 1) return null;
  const chat = candidates[0];
  if (chat.button.hasAttribute('data-gv-batch-target')) return null;
  const anchor = openMenuItem(chat, 'rename');
  return anchor ? { chat, anchor, list } : null;
}

type Target = { chat: NativeChat; list: HTMLElement };
type MoveState = { status: 'idle' } | ({ status: 'closing' } & Target);
type MoveEvent = { type: 'done' } | ({ type: 'choose' } & Target);

export function enterpriseMoveMenu(
  identity: SiteIdentity,
  attribute: string,
  options: SiteMoveMenuOptions,
): SiteMoveMenu {
  function reference(chat: NativeChat): ConversationReference | null {
    const route = identity.readPath(chat.path);
    return (
      route && {
        conversationId: identity.prefix + route.id,
        url: location.origin + route.path,
        title: chat.label,
        addedAt: Date.now(),
      }
    );
  }

  let file: HTMLButtonElement | undefined;
  let detach: (() => void) | undefined;
  function checkBatch(sidebar: HTMLElement | null) {
    if (!file && !sidebar?.querySelector('.gv-enterprise-batch')) return;
    const list = sidebar && options.canFile() && recentList();
    const selection = list && sidebar.contains(list) && recentSelection(list);
    if (selection && file?.parentElement === selection.actions) return;
    detach?.();
    if (!selection) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'gv-multi-select-action-btn gv-enterprise-batch-file';
    button.title = options.label();
    button.setAttribute('aria-label', button.title);
    button.append(folderIcon());
    button.onclick = (event) => {
      if (file !== button || !isUserEvent(event) || !options.canFile() || !selection.current())
        return;
      const conversations: ConversationReference[] = [];
      for (const chat of selection.chats) {
        const row = reference(chat);
        if (!row) return;
        conversations.push(row);
      }
      const { current, finish, signal } = selection;
      options.onMove({ conversations, current, finish, signal });
    };
    file = button;
    const removeButton = () => {
      selection.signal.removeEventListener('abort', removeButton);
      button.remove();
      file = undefined;
      detach = undefined;
    };
    detach = removeButton;
    selection.signal.addEventListener('abort', removeButton);
    selection.actions.prepend(button);
  }

  const close = startMachine<MoveState, MoveEvent>(
    {
      id: 'enterpriseFolderMenu',
      transition(state, event) {
        if (event.type === 'done') return { status: 'idle' };
        return state.status === 'idle'
          ? { status: 'closing', chat: event.chat, list: event.list }
          : state;
      },
      effects: {
        closing({ scope, state, send, signal }) {
          const { chat, list } = state();
          // Material toggles data-aria-expanded and open in separate tasks. It
          // does not promise to focus the trigger, especially in a background tab.
          const check = () => {
            if (
              signal.aborted ||
              chat.button.getAttribute('data-aria-expanded') !== 'false' ||
              chat.row.querySelector('md-menu[open]')
            )
              return;
            send({ type: 'done' });
            const conversation = reference(chat);
            if (
              !conversation ||
              !options.canFile() ||
              recentList() !== list ||
              list.querySelector('md-menu[open]') ||
              !recentChats(list, 'folder').some((c) => sameChat(c, chat))
            )
              return;
            options.onMove(conversation);
          };
          scope.observe(
            chat.row,
            { subtree: true, childList: true, attributeFilter: ['data-aria-expanded', 'open'] },
            check,
          );
          scope.timer(() => send({ type: 'done' }), 1500);
          chat.button.click();
        },
      },
    },
    { status: 'idle' },
  );
  let current: { entry: HTMLElement; chat: NativeChat } | null = null;
  function remove() {
    current?.entry.remove();
    current = null;
  }
  return {
    check(sidebar) {
      checkBatch(sidebar);
      const opened = options.canFile() && openRow(sidebar);
      if (!opened || !identity.readPath(opened.chat.path)) {
        remove();
        return false;
      }
      const { chat, anchor, list } = opened;
      if (current && sameChat(chat, current.chat) && anchor.nextElementSibling === current.entry)
        return false;
      remove();
      for (const stale of list.querySelectorAll(`[${attribute}]`)) stale.remove();
      const { entry, headline } = enterpriseMenuItem(folderIcon(), () => {
        if (current?.entry !== entry || !options.canFile()) return;
        const live = openRow(sidebar);
        if (
          !live ||
          live.anchor !== anchor ||
          anchor.nextElementSibling !== entry ||
          !sameChat(chat, live.chat)
        )
          return;
        close.send({ type: 'choose', chat, list });
      });
      entry.setAttribute(attribute, '');
      headline.textContent = options.label();
      current = { entry, chat };
      anchor.after(entry);
      return false;
    },
    dispose() {
      detach?.();
      void close.stop();
      remove();
    },
  };
}
