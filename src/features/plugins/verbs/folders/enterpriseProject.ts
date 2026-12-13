import { insertIntoComposer, readComposer } from '@/core/services/composer';
import {
  enterpriseComposerContent,
  findEnterpriseComposer,
} from '@/core/services/composer/enterprise';
import type { Folder } from '@/core/types/folder';
import {
  buildInstructionBlock,
  hasInstructionBlock,
  MAX_FOLDER_INSTRUCTIONS,
} from '@/pages/content/folderProject/instructionBlock';

import type messages from './messages/en.json';

declare module '@/utils/translations' {
  interface PrimitiveMessages {
    folders: typeof messages;
  }
}

/** A deliberate edit on the landing page. The user can inspect or undo it before sending. */
export function insertProjectInstructions({
  name,
  instructions,
}: Pick<Folder, 'name' | 'instructions'>): boolean {
  if (
    typeof instructions !== 'string' ||
    !instructions.trim() ||
    instructions.length > MAX_FOLDER_INSTRUCTIONS
  )
    return false;
  const field = findEnterpriseComposer();
  if (!field || enterpriseComposerContent(field) === 'busy') return false;
  const draft = readComposer(field);
  // Never strip, refresh or duplicate a block in an existing draft.
  if (hasInstructionBlock(draft)) return false;
  return insertIntoComposer(field, buildInstructionBlock(name, instructions) + draft, 'replace');
}
