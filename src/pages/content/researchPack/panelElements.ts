import { safeHttpUrl } from '@/features/researchPack/services/citations';
import { platformLabel } from '@/features/researchPack/services/markdown';
import type { ResearchPackItem } from '@/features/researchPack/services/types';
import type { TranslationKey } from '@/utils/translations';

const SNIPPET_CHARS = 220;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function snippet(text: string): string {
  const compact = text.replace(/\s+/g, ' ').trim();
  return compact.length > SNIPPET_CHARS ? `${compact.slice(0, SNIPPET_CHARS)}…` : compact;
}

export function format(template: string, values: Record<string, string | number>): string {
  return Object.entries(values).reduce(
    (result, [key, value]) => result.split(`{${key}}`).join(String(value)),
    template,
  );
}

export function renderPackItem(
  item: ResearchPackItem,
  position: number,
  total: number,
  t: (key: TranslationKey) => string,
  onClick: (button: HTMLButtonElement, action: () => void) => void,
  actions: { onMove: (id: string, delta: number) => void; onRemove: (id: string) => void },
): HTMLLIElement {
  const row = el('li', 'gv-rp-item');
  row.dataset.itemId = item.id;

  const head = el('div', 'gv-rp-item-head');
  head.append(el('span', 'gv-rp-item-index', `${position + 1}`));
  const sourceText = item.sourceTitle || t('researchPackUntitledSource');
  const href = safeHttpUrl(item.sourceUrl);
  if (href) {
    const source = el('a', 'gv-rp-item-source', sourceText);
    source.href = href;
    source.target = '_blank';
    source.rel = 'noopener noreferrer';
    source.title = href;
    head.append(source);
  } else {
    head.append(el('span', 'gv-rp-item-source', sourceText));
  }
  if (item.excerpt) head.append(el('span', 'gv-rp-badge', t('researchPackExcerptBadge')));

  const text = el('p', 'gv-rp-item-snippet', snippet(item.text));
  const meta = el(
    'p',
    'gv-rp-item-meta',
    `${platformLabel(item.platform)} · ${format(t('researchPackSourceCount'), {
      count: item.citations.length,
    })}`,
  );

  const controls = el('div', 'gv-rp-item-actions');
  const up = el('button', 'gv-rp-icon-btn', '↑');
  const down = el('button', 'gv-rp-icon-btn', '↓');
  const remove = el('button', 'gv-rp-icon-btn', '×');
  for (const [button, label] of [
    [up, t('researchPackMoveUp')],
    [down, t('researchPackMoveDown')],
    [remove, t('researchPackRemove')],
  ] as const) {
    button.type = 'button';
    button.setAttribute('aria-label', label);
    button.title = label;
  }
  up.disabled = position === 0;
  down.disabled = position === total - 1;
  onClick(up, () => actions.onMove(item.id, -1));
  onClick(down, () => actions.onMove(item.id, 1));
  onClick(remove, () => actions.onRemove(item.id));
  controls.append(up, down, remove);

  row.append(head, text, meta, controls);
  return row;
}
