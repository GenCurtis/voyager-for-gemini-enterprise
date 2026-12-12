import { isEnterpriseDocument } from '@/core/services/enterpriseChatRoute';
import profile from '@/features/plugins/catalog/sites/gemini-enterprise/selector-data/timeline.json';
import site from '@/features/plugins/catalog/sites/gemini-enterprise/site.json';

const bodySelector = profile['timeline.userText'].join(',');

/** A missing renderer is normal while a question is mounting. Never use its toolbar. */
export function enterprisePromptBody(turn: HTMLElement): HTMLElement | null {
  if (!turn.matches(site.selectors.userTurn)) return null;
  const renderer = turn.querySelector('ucs-fast-markdown');
  const source = renderer?.shadowRoot ?? renderer ?? turn;
  return source.querySelector<HTMLElement>(bodySelector);
}

/** null delegates to other sites. An Enterprise page with no questions stays empty. */
export function enterpriseQuestions(root: ParentNode): HTMLElement[] | null {
  const doc = root instanceof Document ? root : root.ownerDocument;
  if (!doc || !isEnterpriseDocument(doc)) return null;
  return Array.from(root.querySelectorAll<HTMLElement>(site.selectors.userTurn));
}
