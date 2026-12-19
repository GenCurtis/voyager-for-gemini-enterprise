import { TURN_LABEL_PREFIXES } from '@/core/gemini/turnLabelPrefix';

/** Accessibility prefixes injected by Gemini's DOM that should be stripped from previews effectively globally. */
export function normalizeTurnText(text: string): string {
  return text.replace(/\s+/g, ' ').trim().replace(TURN_LABEL_PREFIXES, '');
}
