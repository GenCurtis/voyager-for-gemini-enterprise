import { enterpriseChatRoute, enterpriseSession } from '@/core/services/enterpriseChatRoute';
import site from '@/features/plugins/catalog/sites/gemini-enterprise/site.json';

const { row, link, title } = site.folders.rows;
const PANEL = site.folders.sidebar;
const LIST = site.folders.mount.anchors[0].steps[0].find.replace(':scope', PANEL);
const SIDEBAR = [site.selectors.sidebar, PANEL, LIST.split(' ').at(-1)].join(',');
const BUTTON = 'md-icon-button.conversation-action-menu-button';
const UNAVAILABLE = '[disabled],[aria-disabled=true],[hidden],[inert],[aria-hidden=true]';

export interface NativeChat {
  path: string;
  label: string;
  row: HTMLElement;
  button: HTMLElement;
  buttonId: string;
}
export function recentList(): HTMLElement | null {
  const panel = document.querySelector(site.selectors.sidebar);
  const lists = panel?.shadowRoot?.querySelectorAll<HTMLElement>(LIST);
  return lists?.length === 1 ? lists[0] : null;
}

export function sidebarChanged(records: MutationRecord[], mounted: boolean): boolean {
  return records.some((record) => {
    if (record.type === 'attributes') {
      return record.target instanceof Element && record.target.matches(PANEL);
    }
    return (
      !mounted &&
      Array.from(record.addedNodes).some(
        (node) => node instanceof Element && (node.matches(SIDEBAR) || node.querySelector(SIDEBAR)),
      )
    );
  });
}

function sessionLink(element: HTMLElement) {
  const links = element.querySelectorAll<HTMLAnchorElement>(link);
  return links.length === 1 ? enterpriseSession(links[0].getAttribute('href') ?? '', true) : null;
}

/** The host creates menus on demand. Snapshot the row and its unique trigger before asking. */
export function recentChats(list: HTMLElement, purpose: 'delete' | 'folder'): NativeChat[] {
  const here = enterpriseChatRoute(location.pathname);
  if (!here || !list.isConnected) return [];
  const byPath = new Map<string, NativeChat | null>();
  const ids = new Map<string, number>();
  for (const { id } of list.querySelectorAll<HTMLElement>(BUTTON))
    ids.set(id, (ids.get(id) ?? 0) + 1);
  for (const el of list.children) {
    if (!(el instanceof HTMLElement) || !el.matches(row)) continue;
    const session = sessionLink(el);
    if (
      !session ||
      (purpose === 'delete' && session.id === here.session) ||
      enterpriseChatRoute(session.path)?.scope !== here.scope
    )
      continue;
    const duplicate = byPath.has(session.path);
    byPath.set(session.path, null);
    if (
      duplicate ||
      el.matches('[hidden],[inert],[aria-hidden=true]') ||
      (purpose === 'delete' && el.querySelector('.selected,[aria-current=page]'))
    )
      continue;
    const buttons = el.querySelectorAll<HTMLElement>(BUTTON);
    const label = el.querySelector(title.join(','))?.textContent?.trim();
    if (!label || buttons.length !== 1) continue;
    const button = buttons[0];
    if (!button.id || ids.get(button.id) !== 1 || button.matches(UNAVAILABLE)) continue;
    byPath.set(session.path, { path: session.path, label, row: el, button, buttonId: button.id });
  }
  return Array.from(byPath.values()).filter((chat): chat is NativeChat => !!chat);
}

export function sameChat(a: NativeChat, b: NativeChat): boolean {
  return (
    a.row === b.row &&
    a.path === b.path &&
    a.label === b.label &&
    a.button === b.button &&
    a.buttonId === b.buttonId
  );
}

/** Both batch actions exclude the current session, duplicates and recycled rows. */
export function matchesRecentSelection(list: HTMLElement, chats: readonly NativeChat[]): boolean {
  if (!chats.length || recentList() !== list) return false;
  const live = recentChats(list, 'delete');
  return chats.every((chat) => live.some((r) => sameChat(chat, r)));
}

export function hasChat(list: HTMLElement, path: string): boolean {
  return [...list.querySelectorAll<HTMLAnchorElement>(link)].some(
    (a) => enterpriseSession(a.getAttribute('href') ?? '', true)?.path === path,
  );
}

/** Resolve the action only inside this row's single visible, correctly anchored menu. */
export function openMenuItem(chat: NativeChat, action: 'rename' | 'delete'): HTMLElement | null {
  const { button, row, buttonId } = chat;
  if (button.id !== buttonId || button.getAttribute('data-aria-expanded') !== 'true') return null;
  const menus = row.querySelectorAll<HTMLElement>('md-menu[open]');
  if (menus.length !== 1) return null;
  const menu = menus[0];
  if (menu.matches(UNAVAILABLE) || menu.getAttribute('anchor') !== buttonId) return null;
  const items = menu.querySelectorAll<HTMLElement>(`md-menu-item.${action}-menu-item`);
  if (items.length !== 1) return null;
  const item = items[0];
  return item.closest('md-menu') === menu &&
    !item.matches(UNAVAILABLE + ',.delete-menu-item.rename-menu-item') &&
    item.checkVisibility?.({ visibilityProperty: true }) !== false
    ? item
    : null;
}
