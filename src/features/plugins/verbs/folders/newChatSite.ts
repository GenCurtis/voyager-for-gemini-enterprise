/**
 * "New chat in this folder" on a site whose folders come from data: the new
 * chat is the site's own (`createMode/newChat.ts`), sends are read through its
 * `composer` and `sendButton` keys, and the new conversation is filed as "Add
 * current conversation" files the open one.
 */
import { ENTERPRISE_SITE_ID } from '@/core/services/enterpriseChatRoute';
import type { ConversationReference } from '@/core/types/folder';
import type { ToastTone } from '@/core/ui/toast/types';
import { enterpriseFolders } from '@/features/folder/sites/enterpriseFolders';
import type { SiteAdapter } from '@/features/plugins/types';
import { enterpriseCreationTarget } from '@/pages/content/createMode/enterprise';
import { newChatTarget, samePath } from '@/pages/content/createMode/newChat';
import { getTranslationSyncUnsafe as t } from '@/utils/i18n';

import { insertProjectInstructions } from './enterpriseProject';
import { openFolderPicker } from './folderPicker';
import type { NewChatPort } from './newChatFiling';
import type { SiteFoldersAdapter, SiteFoldersStore } from './types';

export interface NewChatSiteView {
  file(folderId: string, conversation: ConversationReference): void;
  notify(message: string, tone: ToastTone): void;
}

/** `null` where the site names no new chat, composer or send button. */
export function siteNewChatPort(
  site: SiteFoldersAdapter,
  adapter: SiteAdapter | null,
  store: SiteFoldersStore,
  view: NewChatSiteView,
): NewChatPort | null {
  const scoped = !!site.localBucket && adapter?.id === ENTERPRISE_SITE_ID;
  // Preferences may finish loading between a workspace change and the route poll.
  if (scoped && enterpriseFolders(location.href)?.row.config.storageKey !== site.localBucket)
    return null;
  const target = scoped ? enterpriseCreationTarget : adapter ? newChatTarget(adapter.id) : null;
  const composer = adapter?.selectors.composer;
  const sendButton = adapter?.selectors.sendButton;
  if (!target || !composer || !sendButton) return null;
  const conversationIdOf = (href: string) => site.identity.conversationIdOf(href);
  const home = scoped ? target.path(location) : null;
  const folderOf = (id: string) => store.data.folders.find((folder) => folder.id === id);
  return {
    requireConfirmedSend: scoped,
    newChatLink: () => (scoped && !conversationIdOf(location.href) ? null : target.link(document)),
    isNewChat: (href) => {
      const url = new URL(href, location.href);
      if (home !== null) {
        return (
          url.origin === location.origin &&
          !url.username &&
          !url.password &&
          samePath(url.pathname, home)
        );
      }
      return !conversationIdOf(url.href) && samePath(url.pathname, target.path(url));
    },
    conversationIdOf,
    composer,
    sendButton,
    composerRoot: adapter?.selectors.composerRoot,
    folderName: (id) => folderOf(id)?.name ?? null,
    project: scoped
      ? {
          hasInstructions: (id) => {
            const instructions = folderOf(id)?.instructions;
            return typeof instructions === 'string' && !!instructions.trim();
          },
          insert: (id) => {
            const folder = folderOf(id);
            return !!folder && store.ready && insertProjectInstructions(folder);
          },
          subscribe: (render) => store.subscribe(render),
        }
      : undefined,
    hasFolders: () => store.ready && store.data.folders.length > 0,
    pickFolder: (onSelect) =>
      store.ready
        ? openFolderPicker(store.data, onSelect, t('folderAsProject_selectFolder'))
        : null,
    file: (folderId, conversationId) => {
      // Read now: a chat the site keeps nowhere (ChatGPT's temporary chats) gives none.
      const conversation = site.page.current(t(site.messages.untitled));
      if (!conversation) {
        view.notify(t(site.messages.noConversation), 'info');
        return;
      }
      if (conversation.conversationId === conversationId && store.ready) {
        view.file(folderId, conversation);
      }
    },
    notify: (message, tone) => view.notify(message, tone),
  };
}
