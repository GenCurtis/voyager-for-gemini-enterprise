/**
 * Prompt import/export types
 */
import type { PromptItem } from '@/core/types/sync';

export type { PromptItem };

/**
 * Prompt export payload format
 */
export interface PromptExportPayload {
  format: 'gemini-voyager.prompts.v1';
  exportedAt: string;
  version?: string;
  items: PromptItem[];
}
