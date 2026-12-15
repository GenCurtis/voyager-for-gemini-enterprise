import {
  ENTERPRISE_SITE_ID,
  enterpriseSession,
  isEnterpriseDocument,
} from '@/core/services/enterpriseChatRoute';
import { matchesEnterpriseHighlight } from '@/core/services/enterpriseHighlightScope';
import {
  HIGHLIGHT_COLORS,
  type HighlightColor,
  type HighlightRecordV1,
  getHighlightColorHex,
  isHighlightPresetColor,
} from '@/core/types/highlight';

import { type EnterpriseAnswerDom, allowsEnterpriseRange } from '../enterpriseAnswerDom';
import { resolveHighlightAnchorInRoots } from './anchor';
import {
  collectHighlightTurns,
  findHighlightTurn,
  isVisibleHighlightMark,
  resolveMountedHighlightTurnId,
  resolveStoredHighlightTurnId,
  type HighlightTurnDom,
} from './dom';
import { translateWith } from './messages';

function unwrapMark(mark: HTMLElement): void {
  const parent = mark.parentNode;
  if (!parent) return;
  mark.replaceWith(...Array.from(mark.childNodes));
  parent.normalize();
}

/** Unwrap in reverse so split text nodes merge back in document order. */
function unwrapAll(marks: readonly HTMLElement[]): void {
  [...marks].reverse().forEach(unwrapMark);
}

function highlightColorBackground(color: HighlightColor, alpha = 0.3): string {
  const hex = getHighlightColorHex(color);
  const red = Number.parseInt(hex.slice(1, 3), 16);
  const green = Number.parseInt(hex.slice(3, 5), 16);
  const blue = Number.parseInt(hex.slice(5, 7), 16);
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

/**
 * On every mark of a highlight whose note has text. A stable, documented hook: custom plugins
 * style it (see `siteFacts.ts`), so renaming it breaks their CSS.
 */
export const HIGHLIGHT_ANNOTATED_CLASS = 'gv-highlight-mark--annotated';
/** The highlight's solid colour on each mark, which the annotated underline derives from. */
const HIGHLIGHT_COLOR_PROPERTY = '--gv-highlight-color';
const NOTE_PREVIEW_MAX_CHARS = 280;

type MarkState = Pick<HighlightRecordV1, 'color' | 'note'>;

function applyMarkColor(element: HTMLElement, color: HighlightColor): void {
  HIGHLIGHT_COLORS.forEach((candidate) =>
    element.classList.remove(`gv-highlight-mark-${candidate}`),
  );
  element.style.removeProperty('background-color');
  element.style.setProperty(HIGHLIGHT_COLOR_PROPERTY, getHighlightColorHex(color));
  if (isHighlightPresetColor(color)) {
    element.classList.add(`gv-highlight-mark-${color}`);
  } else {
    element.style.backgroundColor = highlightColorBackground(color);
  }
}

function notePreview(note: string): string {
  const chars = Array.from(note);
  return chars.length > NOTE_PREVIEW_MAX_CHARS
    ? `${chars.slice(0, NOTE_PREVIEW_MAX_CHARS).join('')}…`
    : note;
}

/** Colour plus the note cue: the annotated class and a hover preview that is also the description. */
function applyMarkState(element: HTMLElement, state: MarkState): void {
  applyMarkColor(element, state.color);
  const note = state.note?.trim() ?? '';
  element.classList.toggle(HIGHLIGHT_ANNOTATED_CLASS, note.length > 0);
  // A note belongs in the extension editor, not in the host's readable DOM.
  if (note && !isEnterpriseDocument(element.ownerDocument)) element.title = notePreview(note);
  else element.removeAttribute('title');
}

function getRangeTextNodes(range: Range): Text[] {
  const root = range.commonAncestorContainer;
  if (root instanceof Text) return [root];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  let current = walker.nextNode();
  while (current) {
    if (current instanceof Text) {
      try {
        if (range.intersectsNode(current)) nodes.push(current);
      } catch {}
    }
    current = walker.nextNode();
  }
  return nodes;
}

function wrapHighlightRange(
  range: Range,
  id: string,
  state: MarkState,
  ariaLabel: string,
): HTMLElement[] {
  const textNodes = getRangeTextNodes(range);
  const marks: HTMLElement[] = [];
  // Read the boundaries once: wrapping moves nodes, and a live range follows them.
  const { startContainer, startOffset, endContainer, endOffset } = range;

  for (const node of [...textNodes].reverse()) {
    const start = node === startContainer ? startOffset : 0;
    const end = node === endContainer ? endOffset : node.data.length;
    if (end <= start) continue;

    let selected = node;
    if (end < selected.data.length) selected.splitText(end);
    if (start > 0) selected = selected.splitText(start);

    const mark = document.createElement('mark');
    mark.className = 'gv-highlight-mark';
    applyMarkState(mark, state);
    mark.dataset.gvHighlightId = id;
    mark.setAttribute('role', 'button');
    mark.setAttribute('aria-label', ariaLabel);
    mark.tabIndex = -1;
    selected.replaceWith(mark);
    mark.appendChild(selected);
    marks.unshift(mark);
  }

  if (marks[0]) marks[0].tabIndex = 0;
  return marks;
}

function setRecordState(elements: readonly HTMLElement[], state: MarkState): void {
  elements.forEach((element) => applyMarkState(element, state));
}

function resolveRecord(
  record: HighlightRecordV1,
  turn: HighlightTurnDom | null | undefined,
): Range | null {
  if (!turn) return null;
  const enterprise = isEnterpriseDocument(document);
  if (
    enterprise &&
    (record.platform !== ENTERPRISE_SITE_ID ||
      record.role !== 'assistant' ||
      record.deletedAt !== undefined ||
      record.conversationId !== enterpriseSession(location.href)?.key ||
      !matchesEnterpriseHighlight(
        record.conversationUrl,
        record.conversationId,
        record.accountHash,
      ) ||
      !isVisibleHighlightMark(turn.assistantRoot))
  )
    return null;
  const range = resolveHighlightAnchorInRoots(turn.assistantRoots, record.anchor);
  if (
    enterprise &&
    range &&
    (!allowsEnterpriseRange(turn.assistantRoot, range) ||
      range.toString() !== record.anchor.quote.exact)
  )
    return null;
  return range;
}

/** Equal visible words do not prove a virtual row still owns the same occurrence. */
function stillAnchored(
  marks: readonly HTMLElement[],
  record: HighlightRecordV1,
  turn: HighlightTurnDom | null | undefined,
): boolean {
  if (!marks.length || marks.map((mark) => mark.textContent).join('') !== record.anchor.quote.exact)
    return false;
  if (!isEnterpriseDocument(document)) return true;
  const range = resolveRecord(record, turn);
  return (
    !!range &&
    marks[0].contains(range.startContainer) &&
    marks[marks.length - 1].contains(range.endContainer) &&
    marks.every((mark) => range.intersectsNode(mark))
  );
}

/** Owns reversible text marks; records and observer suppression stay with the manager. */
export class HighlightMarks {
  private readonly marks = new Map<string, HTMLElement[]>();

  constructor(private readonly enterprise?: EnterpriseAnswerDom) {}

  get elements(): ReadonlyMap<string, readonly HTMLElement[]> {
    return this.marks;
  }

  /** A click can beat the observer's debounced render after row recycling. */
  owns(mark: HTMLElement, record: HighlightRecordV1): boolean {
    const marks = this.marks.get(record.id);
    if (!mark.isConnected || !marks?.includes(mark)) return false;
    if (!isEnterpriseDocument(document)) return true;
    return stillAnchored(marks, record, findHighlightTurn(record.turnId, this.enterprise));
  }

  collectTurns(records: ReadonlyMap<string, HighlightRecordV1>) {
    const rows = this.enterprise
      ? this.enterprise.collect(new Set(Array.from(records.values(), (record) => record.turnId)))
      : collectHighlightTurns();
    return new Map(
      rows.flatMap((turn) => {
        const resolved = resolveMountedHighlightTurnId(turn.turnId);
        return resolved ? [[resolved, turn] as const] : [];
      }),
    );
  }

  render(records: ReadonlyMap<string, HighlightRecordV1>) {
    let turns = isEnterpriseDocument(document) ? this.collectTurns(records) : undefined;
    for (const [id, record] of records) {
      const normalizedTurnId = resolveStoredHighlightTurnId(record.turnId);
      const turn = normalizedTurnId ? turns?.get(normalizedTurnId) : undefined;
      const tracked = this.marks.get(id) ?? [];
      // Unwrap marks the host detached before forgetting them: the turn may come back later,
      // and nothing would remove its marks then.
      unwrapAll(tracked.filter((mark) => !mark.isConnected));
      const existing = tracked.filter((mark) => mark.isConnected);
      if (stillAnchored(existing, record, turn)) {
        this.marks.set(id, existing);
        setRecordState(existing, record);
        continue;
      }

      existing.reverse().forEach(unwrapMark);

      this.marks.delete(id);
      if (!normalizedTurnId) continue;
      turns ??= this.collectTurns(records);
      const range = resolveRecord(record, turns.get(normalizedTurnId));
      if (!range) continue;
      const label = translateWith('highlightAriaLabel', 'Highlight: {text}', {
        text: record.anchor.quote.exact.slice(0, 120),
      });
      const rendered = wrapHighlightRange(range, id, record, label);
      if (rendered.length > 0) this.marks.set(id, rendered);
    }

    for (const [id, elements] of this.marks) {
      if (records.has(id)) continue;
      elements.forEach(unwrapMark);
      this.marks.delete(id);
    }
    return turns;
  }

  /** Restyle every mark of a saved highlight: its colour and whether it carries a note. */
  update(record: HighlightRecordV1): void {
    setRecordState(this.marks.get(record.id) ?? [], record);
  }

  remove(id: string): void {
    (this.marks.get(id) ?? []).reverse().forEach(unwrapMark);
    this.marks.delete(id);
  }

  clear(): void {
    unwrapAll(Array.from(this.marks.values()).flat());
    this.marks.clear();
  }
}
