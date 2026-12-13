import { type NativeChat, matchesRecentSelection } from '../enterpriseRecentMenu';

interface RecentSelection {
  readonly actions: HTMLElement;
  readonly chats: readonly NativeChat[];
  readonly signal: AbortSignal;
  current(): boolean;
  finish(): void;
}

// Share the actual selection with the independent folders plugin. Cloned
// toolbars and checkboxes the host page creates never carry this capability.
const selections = new WeakMap<HTMLElement, RecentSelection>();

export function recentSelection(list: HTMLElement): RecentSelection | undefined {
  return selections.get(list);
}

export function publishSelection(
  list: HTMLElement,
  actions: HTMLElement,
  inputs: ReadonlyMap<HTMLInputElement, NativeChat>,
  selected: ReadonlySet<NativeChat>,
  clear: () => void,
): () => void {
  const controller = new AbortController();
  const { signal } = controller;
  const path = location.pathname;
  const entries = [...inputs].filter(([, chat]) => selected.has(chat));
  const chats = entries.map(([, chat]) => chat);
  const selection: RecentSelection = {
    actions,
    chats,
    signal,
    current: () =>
      !signal.aborted &&
      actions.isConnected &&
      location.pathname === path &&
      entries.length === selected.size &&
      entries.every(
        ([input, chat]) => input.checked && !input.disabled && chat.row.contains(input),
      ) &&
      matchesRecentSelection(list, chats),
    finish() {
      if (selections.get(list) === selection) clear();
    },
  };
  selections.set(list, selection);
  return () => {
    if (selections.get(list) === selection) selections.delete(list);
    controller.abort();
  };
}
