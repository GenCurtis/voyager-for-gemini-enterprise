import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CONFIRM_ANCHOR_ATTR } from '@/core/ui/confirm';
import { confirmDriver } from '@/tests/confirmDriver';

import { type FolderDialogs, createFolderDialogs } from './folderDialogs';
import { clickAt, mountList, query } from './folderDialogsTestHarness';

vi.mock('@/utils/i18n', () => ({
  getTranslationSync: (key: string) => key,
  getTranslationSyncUnsafe: (key: string) =>
    key === 'folder_remove_conversation_confirm' ? 'Remove {title}?' : key,
}));

describe('folder dialog confirmations and menus', () => {
  let dialogs: FolderDialogs;

  beforeEach(() => {
    vi.useFakeTimers();
    dialogs = createFolderDialogs();
  });

  afterEach(() => {
    dialogs.closeAll();
    document.body.innerHTML = '';
    document.documentElement.removeAttribute('data-theme');
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('asks before deleting a folder, with Cancel focused, and deletes once on the answer', async () => {
    mountList();
    const onConfirm = vi.fn();
    dialogs.confirmFolderRemoval(query('[data-folder-id="parent"]'), onConfirm);
    expect(confirmDriver.message()).toBe('folder_delete_confirm');
    expect(confirmDriver.labels()).toEqual(['pm_cancel', 'folder_delete']);
    expect(confirmDriver.focusedLabel()).toBe('pm_cancel');

    confirmDriver.answer('folder_delete');
    await Promise.resolve();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(confirmDriver.isOpen()).toBe(false);
  });

  it('renders a conversation title as text and labels its confirmation as a removal', async () => {
    const anchor = document.createElement('button');
    document.body.appendChild(anchor);
    const onConfirm = vi.fn();
    const title = '<img src=x onerror="bad()">';
    dialogs.confirmConversationRemoval(title, anchor, onConfirm);
    expect(confirmDriver.message()).toBe(`Remove ${title}?`);
    expect(confirmDriver.labels()).toEqual(['pm_cancel', 'folder_remove_conversation_action']);
    confirmDriver.answer('pm_cancel');
    await Promise.resolve();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(confirmDriver.isOpen()).toBe(false);
  });

  it('opens a removal question under its row, ending where the row ends, with the row marked', async () => {
    Object.defineProperty(document.documentElement, 'clientWidth', {
      value: 1000,
      configurable: true,
    });
    Object.defineProperty(document.documentElement, 'clientHeight', {
      value: 700,
      configurable: true,
    });
    const row = document.createElement('div');
    document.body.appendChild(row);
    const rowRect = { left: 20, top: 100, right: 300, bottom: 132, width: 280, height: 32 };
    const cardRect = { left: 0, top: 0, right: 220, bottom: 90, width: 220, height: 90 };
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: HTMLElement) {
        return (this === row ? rowRect : cardRect) as DOMRect;
      },
    );

    dialogs.confirmFolderRemoval(row, vi.fn());
    const host = query('[data-gv-layer="popover"]');
    expect({ left: host.style.left, top: host.style.top }).toEqual({ left: '80px', top: '140px' });
    expect(row.hasAttribute(CONFIRM_ANCHOR_ATTR)).toBe(true);

    dialogs.closeTransient();
    await Promise.resolve();
    expect(row.hasAttribute(CONFIRM_ANCHOR_ATTR)).toBe(false);
  });

  it('drops an open removal question on a panel remount, and asks again afterwards', async () => {
    const anchor = document.createElement('button');
    document.body.appendChild(anchor);
    const stale = vi.fn();
    dialogs.confirmConversationRemoval('Old', anchor, stale);
    dialogs.closeTransient();
    await Promise.resolve();
    expect(confirmDriver.isOpen()).toBe(false);
    expect(stale).not.toHaveBeenCalled();

    const fresh = vi.fn();
    dialogs.confirmConversationRemoval('New', anchor, fresh);
    confirmDriver.answer('folder_remove_conversation_action');
    await Promise.resolve();
    expect(fresh).toHaveBeenCalledTimes(1);
    expect(stale).not.toHaveBeenCalled();
  });

  it('keeps conversation actions single and closes the menu before running a native command', () => {
    const oldAction = vi.fn();
    const newAction = vi.fn(() =>
      expect(document.querySelector('.gv-folder-conversation-menu')).toBeNull(),
    );
    dialogs.openMenu(clickAt(), [{ label: 'old', action: oldAction }], 'conversation');
    const oldButton = query<HTMLButtonElement>('.gv-folder-menu-item');
    dialogs.openMenu(clickAt(), [{ label: 'rename', action: newAction }], 'conversation');
    oldButton.click();
    expect(oldAction).not.toHaveBeenCalled();
    expect(document.querySelectorAll('.gv-folder-conversation-menu')).toHaveLength(1);
    query<HTMLButtonElement>('.gv-folder-menu-item').click();
    expect(newAction).toHaveBeenCalledTimes(1);
  });

  it('preserves folder menu action timing and clears its old action at runtime teardown', () => {
    const action = vi.fn(() => expect(document.querySelector('.gv-folder-menu')).not.toBeNull());
    dialogs.openMenu(clickAt(), [{ label: '<b>Folder action</b>', action }]);
    const menu = query('.gv-folder-menu');
    expect([menu.style.left, menu.style.top]).toEqual(['30px', '45px']);
    expect(menu.querySelector('b')).toBeNull();
    query<HTMLButtonElement>('.gv-folder-menu-item').click();
    expect(action).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.gv-folder-menu')).toBeNull();
    dialogs.openMenu(clickAt(), [{ label: 'Old account action', action }]);
    const old = query<HTMLButtonElement>('.gv-folder-menu-item');
    dialogs.closeAll();
    old.click();
    expect(action).toHaveBeenCalledTimes(1);
  });
});
