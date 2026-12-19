import {
  insertIntoComposer,
  isPlaceholderParagraph,
  isShadowProseMirror,
} from '@/core/services/composer';
import { isEnterpriseDocument } from '@/core/services/enterpriseChatRoute';
import { editorSelection } from '@/core/utils/composedTarget';

import { clamp } from './vimMotions';
import type { PendingOperator } from './vimOperators';

interface BlockLineEntry {
  element: HTMLElement;
  start: number;
  end: number;
  isEmpty: boolean;
}

const MAX_UNDO_DEPTH = 50;

export function enterpriseEditorPath(input: HTMLElement): string | null {
  return isEnterpriseDocument(input.ownerDocument) && isShadowProseMirror(input)
    ? input.ownerDocument.location.pathname
    : null;
}

// Text offsets cannot represent a hard break or restore a mention from a plain undo snapshot.
export function supportsVimDraft(input: HTMLElement): boolean {
  if (enterpriseEditorPath(input) === null) return true;
  return Array.from(input.childNodes).every((block) => {
    if (!(block instanceof HTMLParagraphElement) || block.contentEditable === 'false') return false;
    if (input.childNodes.length === 1 && isPlaceholderParagraph(block)) return true;
    const text = block.textContent ?? '';
    if (text.includes('\u200b') || (text && !text.trim())) return false;
    return Array.from(block.childNodes).every(
      (node) =>
        node instanceof Text ||
        (node === block.lastChild &&
          node instanceof HTMLBRElement &&
          node.classList.contains('ProseMirror-trailingBreak')),
    );
  });
}

export function getInputText(input: HTMLElement): string {
  if (input instanceof HTMLTextAreaElement) {
    return input.value;
  }

  const blocks = getLineBlockElements(input);
  if (blocks.length > 0) {
    return blocks
      .map((block) => (isEmptyLineBlock(block) ? '' : getLineBlockText(block)))
      .join('\n');
  }

  return input.innerText ?? input.textContent ?? '';
}

function isLineBlockElement(element: Element): element is HTMLElement {
  return (
    element instanceof HTMLElement &&
    (element.tagName === 'P' || element.tagName === 'DIV' || element.tagName === 'LI')
  );
}

function getLineBlockElements(input: HTMLElement): HTMLElement[] {
  return Array.from(input.children).filter(isLineBlockElement);
}

export function getLineBlockText(element: HTMLElement): string {
  if (isPlaceholderParagraph(element)) return '';
  return element.textContent?.replace(/\u200b/g, '') ?? '';
}

function isEmptyLineBlock(element: HTMLElement): boolean {
  return getLineBlockText(element).trim().length === 0;
}

export function getBlockLineEntries(input: HTMLElement): BlockLineEntry[] {
  const blocks = getLineBlockElements(input);
  if (blocks.length === 0) return [];

  const entries: BlockLineEntry[] = [];
  let offset = 0;

  blocks.forEach((element, index) => {
    const text = isEmptyLineBlock(element) ? '' : getLineBlockText(element);
    const start = offset;
    const end = start + text.length;

    entries.push({
      element,
      start,
      end,
      isEmpty: text.length === 0,
    });

    offset = end;
    if (index < blocks.length - 1) {
      offset += 1;
    }
  });

  return entries;
}

function getBlockLineIndexAtOffset(entries: BlockLineEntry[], offset: number): number {
  const directIndex = entries.findIndex((entry) => offset >= entry.start && offset <= entry.end);
  if (directIndex >= 0) return directIndex;

  for (let index = entries.length - 1; index >= 0; index--) {
    if (offset >= entries[index].start) return index;
  }

  return 0;
}

function clearLineBlockElement(element: HTMLElement): void {
  element.textContent = '';
  element.appendChild(document.createElement('br'));
}

function setInputText(input: HTMLElement, text: string): void {
  if (input instanceof HTMLTextAreaElement) {
    input.value = text;
  } else {
    // oxlint-disable-next-line voyager/gv-class-prefix -- Quill editor owns ql-blank empty-state class
    input.classList.toggle('ql-blank', text.length === 0);
    input.textContent = text;
  }

  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function findBlockLineEntry(input: HTMLElement, node: Node): BlockLineEntry | null {
  const element = node instanceof HTMLElement ? node : node.parentElement;
  if (!element) return null;

  return (
    getBlockLineEntries(input).find(
      (entry) => entry.element === element || entry.element.contains(element),
    ) ?? null
  );
}

function getRangePointOffset(input: HTMLElement, node: Node, offset: number): number | null {
  const entry = findBlockLineEntry(input, node);
  if (!entry) return null;

  if (entry.isEmpty) return entry.start;

  const range = document.createRange();
  range.selectNodeContents(entry.element);
  range.setEnd(node, offset);
  return clamp(entry.start + range.toString().length, entry.start, entry.end);
}

export function getSelectionRange(input: HTMLElement): { start: number; end: number } {
  const text = getInputText(input);

  if (input instanceof HTMLTextAreaElement) {
    return {
      start: clamp(input.selectionStart ?? 0, 0, text.length),
      end: clamp(input.selectionEnd ?? input.selectionStart ?? 0, 0, text.length),
    };
  }

  const selection = editorSelection(input);
  if (!selection || selection.rangeCount === 0) {
    return { start: text.length, end: text.length };
  }

  const activeRange = selection.getRangeAt(0);
  if (!input.contains(activeRange.commonAncestorContainer)) {
    return { start: text.length, end: text.length };
  }

  const blockStart = getRangePointOffset(
    input,
    activeRange.startContainer,
    activeRange.startOffset,
  );
  const blockEnd = getRangePointOffset(input, activeRange.endContainer, activeRange.endOffset);
  if (blockStart !== null && blockEnd !== null) {
    return {
      start: clamp(blockStart, 0, text.length),
      end: clamp(blockEnd, 0, text.length),
    };
  }

  const startRange = document.createRange();
  startRange.selectNodeContents(input);
  startRange.setEnd(activeRange.startContainer, activeRange.startOffset);

  const endRange = document.createRange();
  endRange.selectNodeContents(input);
  endRange.setEnd(activeRange.endContainer, activeRange.endOffset);

  return {
    start: clamp(startRange.toString().length, 0, text.length),
    end: clamp(endRange.toString().length, 0, text.length),
  };
}

export function findTextPositionInElement(
  root: HTMLElement,
  targetOffset: number,
): { node: Node; offset: number } {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let currentOffset = 0;
  let lastTextNode: Node | null = null;

  while (walker.nextNode()) {
    const node = walker.currentNode;
    lastTextNode = node;
    const length = node.textContent?.length ?? 0;

    if (currentOffset + length >= targetOffset) {
      return {
        node,
        offset: clamp(targetOffset - currentOffset, 0, length),
      };
    }

    currentOffset += length;
  }

  if (lastTextNode) {
    return { node: lastTextNode, offset: lastTextNode.textContent?.length ?? 0 };
  }

  return { node: root, offset: 0 };
}

function findBlockLineTextPosition(
  root: HTMLElement,
  targetOffset: number,
): { node: Node; offset: number } | null {
  const entries = getBlockLineEntries(root);
  if (entries.length === 0) return null;

  for (const entry of entries) {
    if (entry.isEmpty && targetOffset === entry.start) {
      return { node: entry.element, offset: 0 };
    }

    if (!entry.isEmpty && targetOffset >= entry.start && targetOffset <= entry.end) {
      return findTextPositionInElement(entry.element, targetOffset - entry.start);
    }
  }

  return null;
}

function findTextPosition(root: HTMLElement, targetOffset: number): { node: Node; offset: number } {
  return (
    findBlockLineTextPosition(root, targetOffset) ?? findTextPositionInElement(root, targetOffset)
  );
}

export function createRangeForTextOffsets(root: HTMLElement, start: number, end = start): Range {
  const text = getInputText(root);
  const range = document.createRange();
  const rangeStart = findTextPosition(root, clamp(start, 0, text.length));
  const rangeEnd = findTextPosition(root, clamp(end, 0, text.length));

  range.setStart(rangeStart.node, rangeStart.offset);
  range.setEnd(rangeEnd.node, rangeEnd.offset);
  return range;
}

export function getCaretOffset(input: HTMLElement): number {
  const range = getSelectionRange(input);
  if (range.start !== range.end && enterpriseEditorPath(input) !== null) {
    const selection = editorSelection(input);
    const selected = selection?.rangeCount ? selection.getRangeAt(0) : null;
    if (
      selected &&
      selection?.focusNode === selected.startContainer &&
      selection.focusOffset === selected.startOffset
    )
      return range.start;
  }
  return range.end;
}

export function createVimEditor(onSelection: (input: HTMLElement, offset: number) => void) {
  let undoStack: { before: string; path: string | null; after?: string }[] = [];

  function setInputSelection(input: HTMLElement, start: number, end = start): void {
    const text = getInputText(input);
    const nextStart = clamp(start, 0, text.length);
    const nextEnd = clamp(end, 0, text.length);

    if (input instanceof HTMLTextAreaElement) {
      input.selectionStart = nextStart;
      input.selectionEnd = nextEnd;
      input.focus();
      onSelection(input, nextEnd);
      return;
    }

    const selection = editorSelection(input);
    if (!selection) return;

    if (nextStart > nextEnd && enterpriseEditorPath(input) !== null) {
      const { startContainer, startOffset, endContainer, endOffset } = createRangeForTextOffsets(
        input,
        nextEnd,
        nextStart,
      );
      selection.setBaseAndExtent(endContainer, endOffset, startContainer, startOffset);
    } else {
      const range = createRangeForTextOffsets(input, nextStart, nextEnd);
      selection.removeAllRanges();
      selection.addRange(range);
    }

    try {
      input.focus({ preventScroll: true });
    } catch {
      input.focus();
    }

    onSelection(input, nextEnd);
  }

  function pushUndo(input: HTMLElement, snapshot = getInputText(input)): void {
    const path = enterpriseEditorPath(input);
    const previous = undoStack.at(-1);
    if (previous && (previous.path !== path || (path !== null && previous.after !== snapshot))) {
      clearUndoStack();
    }
    if (undoStack.at(-1)?.before !== snapshot) {
      undoStack.push({
        before: snapshot,
        path,
        after: path !== null ? getInputText(input) : undefined,
      });
      if (undoStack.length > MAX_UNDO_DEPTH) {
        undoStack.shift();
      }
    }
  }

  function clearUndoStack(): void {
    undoStack = [];
  }

  function restoreUndo(input: HTMLElement): void {
    const entry = undoStack.pop();
    if (!entry) return;
    if (
      entry.path !== enterpriseEditorPath(input) ||
      (entry.path !== null && (!supportsVimDraft(input) || entry.after !== getInputText(input)))
    ) {
      clearUndoStack();
      return;
    }
    const snapshot = entry.before;

    if (isShadowProseMirror(input)) {
      if (!insertIntoComposer(input, snapshot, 'replace')) {
        undoStack.push(entry);
        return;
      }
    } else setInputText(input, snapshot);
    setInputSelection(input, snapshot.length);
  }

  function applyTextChange(input: HTMLElement, text: string, caret: number): void {
    pushUndo(input);
    setInputText(input, text);
    setInputSelection(input, caret);
  }

  function applyContentEditableRangeChange(
    input: HTMLElement,
    from: number,
    to: number,
    replacement: string,
  ): boolean {
    const selection = editorSelection(input);
    if (!selection) return false;

    pushUndo(input);

    const range = createRangeForTextOffsets(input, from, to);
    selection.removeAllRanges();
    selection.addRange(range);
    range.deleteContents();

    if (replacement) {
      const textNode = document.createTextNode(replacement);
      range.insertNode(textNode);
    }

    // oxlint-disable-next-line voyager/gv-class-prefix -- Quill editor owns ql-blank empty-state class
    input.classList.toggle('ql-blank', getInputText(input).length === 0);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    setInputSelection(input, from + replacement.length);
    return true;
  }

  function replaceRange(input: HTMLElement, start: number, end: number, replacement = ''): void {
    if (!supportsVimDraft(input)) return;
    const text = getInputText(input);
    const from = clamp(Math.min(start, end), 0, text.length);
    const to = clamp(Math.max(start, end), 0, text.length);

    // A direct DOM edit can leave ProseMirror's model out of sync with the draft.
    if (isShadowProseMirror(input)) {
      setInputSelection(input, from, to);
      const selected = getSelectionRange(input);
      if (selected.start !== from || selected.end !== to) return;
      if (insertIntoComposer(input, replacement, 'insertAtCursor')) {
        pushUndo(input, text);
        setInputSelection(input, from + replacement.length);
      }
      return;
    }

    if (
      !(input instanceof HTMLTextAreaElement) &&
      applyContentEditableRangeChange(input, from, to, replacement)
    ) {
      return;
    }

    applyTextChange(
      input,
      `${text.slice(0, from)}${replacement}${text.slice(to)}`,
      from + replacement.length,
    );
  }

  function applyBlockLines(
    input: HTMLElement,
    operator: PendingOperator,
    count: number,
    onYank: (text: string) => void,
  ): boolean {
    if (input instanceof HTMLTextAreaElement || isShadowProseMirror(input)) return false;

    const entries = getBlockLineEntries(input);
    if (entries.length === 0) return false;

    const startIndex = getBlockLineIndexAtOffset(entries, getCaretOffset(input));
    const endIndex = clamp(startIndex + Math.max(1, count), startIndex + 1, entries.length);
    const targetEntries = entries.slice(startIndex, endIndex);
    const selected = targetEntries.map((entry) => getLineBlockText(entry.element)).join('\n');
    const clipboardText = selected.length === 0 ? '\n' : selected;

    if (operator === 'y') {
      onYank(clipboardText);
      setInputSelection(input, entries[startIndex].start);
      return true;
    }

    onYank(clipboardText);
    pushUndo(input);

    const shouldKeepFirstTarget = operator === 'c' || targetEntries.length === entries.length;
    const entriesToRemove = shouldKeepFirstTarget ? targetEntries.slice(1) : targetEntries;

    if (shouldKeepFirstTarget) {
      clearLineBlockElement(targetEntries[0].element);
    }

    for (const entry of entriesToRemove) {
      entry.element.remove();
    }

    // oxlint-disable-next-line voyager/gv-class-prefix -- Quill editor owns ql-blank empty-state class
    input.classList.toggle('ql-blank', getInputText(input).length === 0);
    input.dispatchEvent(new Event('input', { bubbles: true }));

    const nextEntries = getBlockLineEntries(input);
    const nextIndex = clamp(startIndex, 0, Math.max(0, nextEntries.length - 1));
    const nextOffset = nextEntries[nextIndex]?.start ?? 0;
    setInputSelection(input, nextOffset);

    return true;
  }

  return { setInputSelection, clearUndoStack, restoreUndo, replaceRange, applyBlockLines };
}

export type VimEditor = ReturnType<typeof createVimEditor>;
