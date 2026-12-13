import type { Folder } from '@/core/types/folder';
import { isSaved, type FolderCommands } from '@/features/folder/commands/folderCommands';

import type { FolderMenuItem } from './floatingTree/shared';
import type { FolderDialogs } from './folderDialogs';

/** Sidebar and floating menus edit the same folder record through the owning session. */
export function folderInstructionItem(
  folder: Folder,
  dialogs: FolderDialogs,
  commands: FolderCommands,
  current: () => boolean,
  onFailure: () => void,
): FolderMenuItem {
  const previous = typeof folder.instructions === 'string' ? folder.instructions : undefined;
  return {
    labelKey: previous ? 'folderAsProject_editInstructions' : 'folderAsProject_setInstructions',
    run: () => {
      if (!current()) return;
      dialogs.openInstructions(previous, async (instructions) => {
        if (!current()) return false;
        const saved = isSaved(
          await commands.run({
            kind: 'setFolderInstructions',
            folderId: folder.id,
            instructions: instructions ?? null,
          }),
        );
        if (!saved && current()) onFailure();
        return saved;
      });
    },
  };
}
