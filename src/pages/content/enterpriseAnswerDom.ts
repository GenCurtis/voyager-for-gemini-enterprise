import { enterpriseSession } from '@/core/services/enterpriseChatRoute';
import site from '@/features/plugins/catalog/sites/gemini-enterprise/site.json';
import { TurnOwnership } from '@/features/timeline/adapters/catalog/turnOwnership';

import { hasEnterpriseResponseStatus } from './export/sites/enterpriseResponseStatus';

const TURN = 'div.turn';
const { assistantTurn, userTurn, thinkingBlock } = site.selectors;
const FOOTER = 'ucs-answer-footer';
const ACTIONS = '.utility-buttons.more-options-button';
const RESPONSE = 'ucs-response-markdown';
const MARKDOWN = 'ucs-fast-markdown';
const BODY = '.markdown-document';
const ANSWER_PARTS = [
  TURN,
  userTurn,
  assistantTurn,
  FOOTER,
  ACTIONS,
  RESPONSE,
  MARKDOWN,
  BODY,
  '.send-button',
  'ucs-banned-answer',
  '.cancelled-indicator',
].join(', ');
const EXCLUDED_CONTENT = [
  thinkingBlock,
  'button, [role="button"]:not(.gv-highlight-mark), [contenteditable], [hidden], [inert], [aria-hidden="true"]',
  'script, style, template, [data-gv-component], [data-gv-layer], ucs-citation-chips, md-assist-chip',
  '.math-inline, .math-block, [data-latex], .katex, math, svg',
].join(', ');
export const ENTERPRISE_EXCLUDED_CONTENT = EXCLUDED_CONTENT + ', a[href]';

/** Ignore streaming text, feedback and page chrome until a reply or its completion controls change. */
export function changesEnterpriseAnswers(record: MutationRecord): boolean {
  if (record.type === 'attributes') {
    return record.target instanceof Element && record.target.matches(ANSWER_PARTS);
  }
  for (const node of [...record.addedNodes, ...record.removedNodes]) {
    if (!(node instanceof Element) || node.hasAttribute('data-gv-component')) continue;
    if (
      node.matches(ANSWER_PARTS) ||
      node.querySelector(ANSWER_PARTS) ||
      node.shadowRoot?.querySelector(ANSWER_PARTS)
    )
      return true;
  }
  return false;
}

function currentKey(): string | null {
  return enterpriseSession(location.href)?.key ?? null;
}

function only(parent: ParentNode | null, selector: string): HTMLElement | null {
  const matches = parent?.querySelectorAll(selector);
  return matches?.length === 1 && matches[0] instanceof HTMLElement ? matches[0] : null;
}

/** Bind a selection to one finished answer, never a position in a virtual list. */
function answerOf(row: HTMLElement, turnId: string) {
  const userElement = only(row, userTurn);
  const assistantHost = only(row, assistantTurn);
  const summary = assistantHost?.shadowRoot;
  if (
    !userElement ||
    !assistantHost ||
    !summary ||
    userElement.closest(TURN) !== row ||
    assistantHost.closest(TURN) !== row ||
    hasEnterpriseResponseStatus(assistantHost)
  )
    return null;
  const footer = only(summary, FOOTER);
  const actions = only(footer?.shadowRoot ?? null, ACTIONS);
  if (!actions || actions.closest('[hidden], [inert], [aria-hidden="true"]')) return null;
  const response = only(summary, RESPONSE);
  const fast = only(response?.shadowRoot ?? null, MARKDOWN);
  const root = only(fast?.shadowRoot ?? null, BODY);
  if (!root || root.closest(ENTERPRISE_EXCLUDED_CONTENT)) return null;
  return {
    turnId,
    userElement,
    assistantHost,
    assistantRoot: root,
    assistantRoots: [root],
    actions,
  };
}

export type EnterpriseAnswer = NonNullable<ReturnType<typeof answerOf>>;

/** A composed contains() can cross a shadow boundary. A Range and its text index cannot. */
export function allowsEnterpriseRange(
  root: HTMLElement,
  range: Range,
  options: { allowLinks?: boolean } = {},
): boolean {
  const tree = root.getRootNode();
  if (
    range.collapsed ||
    range.startContainer.getRootNode() !== tree ||
    range.endContainer.getRootNode() !== tree ||
    !root.contains(range.startContainer) ||
    !root.contains(range.endContainer)
  )
    return false;
  const excludedContent = options.allowLinks
    ? EXCLUDED_CONTENT + ', [role="status"], md-icon, mat-icon'
    : ENTERPRISE_EXCLUDED_CONTENT;
  for (const excluded of root.querySelectorAll(excludedContent)) {
    if (range.intersectsNode(excluded)) return false;
  }
  return true;
}

/** Keep the first witnessed session of a row across SPA switches and virtual remounts. */
export class EnterpriseAnswerDom {
  private readonly owners = new TurnOwnership(currentKey);
  private route: string | null | undefined;

  constructor() {
    this.owners.begin();
    this.rows();
  }

  recordInsertions(records: readonly MutationRecord[]): void {
    const inserted: Element[] = [];
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (!(node instanceof Element)) continue;
        // The insertion can be an entire new shadow host. Its parent chain
        // stops at the shadow root, so stamp the rows themselves.
        if (node.matches(TURN)) inserted.push(node);
        else if (!node.closest(TURN)) {
          inserted.push(...node.querySelectorAll(TURN));
          if (node.shadowRoot) inserted.push(...node.shadowRoot.querySelectorAll(TURN));
        }
      }
    }
    if (!inserted.length) return;
    this.owners.recordInsertions(inserted);
    this.rows();
  }

  private rows(): HTMLElement[] {
    const session = currentKey();
    if (this.route !== session) this.owners.enterRoute(session);
    this.route = session;
    const rows = Array.from(document.querySelectorAll<HTMLElement>(TURN));
    this.owners.observe(rows.map((element) => ({ element, hash: element.dataset.turnId ?? '' })));
    return rows;
  }

  ownedRows(ids?: ReadonlySet<string>) {
    const rows = this.rows();
    const session = this.route;
    if (!session) return [];
    const byId = new Map<string, HTMLElement | null>();
    for (const row of rows) {
      const id = row.dataset.turnId;
      if (!id || id !== id.trim() || (ids && !ids.has(id))) continue;
      byId.set(id, byId.has(id) ? null : row);
    }
    return [...byId].flatMap(([id, row]) =>
      row && this.owners.allows(row, session) ? [{ id, row, last: row === rows.at(-1) }] : [],
    );
  }

  collect(ids?: ReadonlySet<string>): EnterpriseAnswer[] {
    const turns: EnterpriseAnswer[] = [];
    for (const { id, row, last } of this.ownedRows(ids)) {
      // Regeneration may leave the previous footer on the last row briefly.
      if (last && document.querySelector(site.export.generating)) continue;
      const turn = answerOf(row, id);
      if (turn) turns.push(turn);
    }
    return turns;
  }

  /** Only read a title when saving and only from the matching sidebar link. */
  titleFor(key: string): string | undefined {
    const { row, link, title } = site.folders.rows;
    const sidebar = document.querySelector(site.selectors.sidebar);
    if (!sidebar) return;
    for (const item of (sidebar.shadowRoot ?? sidebar).querySelectorAll(row)) {
      const href = item.querySelector(link)?.getAttribute('href');
      if (!href || enterpriseSession(href, true)?.key !== key) continue;
      return item.querySelector(title.join(','))?.textContent?.trim().slice(0, 256) || undefined;
    }
  }

  answerFor(host: HTMLElement): EnterpriseAnswer | null {
    const id = host.closest<HTMLElement>(TURN)?.dataset.turnId;
    if (!id) return null;
    const [turn] = this.collect(new Set([id]));
    return turn?.assistantHost === host ? turn : null;
  }

  selected(range: Range): EnterpriseAnswer | null {
    const node = range.startContainer;
    const element = node instanceof Element ? node : node.parentElement;
    const id = element?.closest<HTMLElement>(TURN)?.dataset.turnId;
    if (!id) return null;
    const [turn] = this.collect(new Set([id]));
    return turn && allowsEnterpriseRange(turn.assistantRoot, range) ? turn : null;
  }
}
