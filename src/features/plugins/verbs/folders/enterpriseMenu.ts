import { isUserEvent } from '@/core/utils/userEvent';
import type { SiteIdentity } from '@/features/folder/sites/siteIdentity';
import { startMachine } from '@/features/plugins/runtime/stateMachine';
import {
  type NativeChat,
  openMenuItem,
  recentChats,
  recentList,
  sameChat,
} from '@/pages/content/enterpriseRecentMenu';

import { folderIcon } from './moveMenuEntry';
import type { SiteMoveMenu, SiteMoveMenuOptions } from './types';

/** The material menu owns focus, keyboard navigation and dismissal. Its items
 * use slots. Cloning a host action would also copy its identity and telemetry. */
function moveEntry(attribute: string, label: string): HTMLElement {
  const entry = document.createElement('md-menu-item');
  entry.setAttribute(attribute, '');
  const headline = document.createElement('div');
  headline.slot = 'headline';
  headline.textContent = label;
  const icon = document.createElement('md-icon');
  icon.append(folderIcon());
  icon.setAttribute('slot', 'start');
  icon.setAttribute('aria-hidden', 'true');
  entry.append(headline, icon);
  return entry;
}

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
            const route = identity.readPath(chat.path);
            if (
              !route ||
              !options.canFile() ||
              recentList() !== list ||
              list.querySelector('md-menu[open]') ||
              !recentChats(list, 'folder').some((c) => sameChat(c, chat))
            )
              return;
            options.onMove({
              conversationId: identity.prefix + route.id,
              url: location.origin + route.path,
              title: chat.label,
              addedAt: Date.now(),
            });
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
      const entry = moveEntry(attribute, options.label());
      const choose = (event: Event) => {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!isUserEvent(event) || current?.entry !== entry || !options.canFile()) return;
        const live = openRow(sidebar);
        if (
          !live ||
          live.anchor !== anchor ||
          anchor.nextElementSibling !== entry ||
          !sameChat(chat, live.chat)
        )
          return;
        close.send({ type: 'choose', chat, list });
      };
      entry.addEventListener('click', choose, true);
      entry.addEventListener(
        'keydown',
        (event) => {
          if (event.key === 'Enter' || event.key === ' ') choose(event);
        },
        true,
      );
      current = { entry, chat };
      anchor.after(entry);
      return false;
    },
    dispose() {
      void close.stop();
      remove();
    },
  };
}
