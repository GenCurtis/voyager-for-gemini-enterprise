import profile from '@/features/plugins/catalog/sites/gemini-enterprise/selector-data/timeline.json';
import site from '@/features/plugins/catalog/sites/gemini-enterprise/site.json';

/** Only the Markdown document in the question renderer contains authored prompt text. */
export function enterprisePromptBody(turn: HTMLElement): HTMLElement | null {
  if (!turn.matches(site.selectors.userTurn)) return null;
  return (
    turn
      .querySelector('ucs-fast-markdown')
      ?.shadowRoot?.querySelector<HTMLElement>(profile['timeline.userText'].join(',')) ?? null
  );
}
