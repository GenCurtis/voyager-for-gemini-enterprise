import { composedSelectionRange } from '@/core/utils/composedTarget';
import { isUserEvent } from '@/core/utils/userEvent';
import { enterpriseResearchPackPage } from '@/features/researchPack/services/enterprisePack';

import { createEnterpriseAnswerActions } from '../enterpriseAnswerActions';
import { type EnterpriseAnswer, allowsEnterpriseRange } from '../enterpriseAnswerDom';
import {
  ADD_BUTTON_CLASS,
  type AddButtonOptions,
  createAddButtonElement,
  setAddButtonLabel,
} from './turnButtons';

interface Excerpt {
  range: Range;
  text: string;
}

/** An empty selection means the whole answer. An unreadable selection never does. */
function selectionAt(root: HTMLElement): Excerpt | 'whole' | null {
  try {
    const range = composedSelectionRange(document, root);
    if (!range || range.collapsed) {
      const selection = document.getSelection();
      if (!selection?.isCollapsed || selection.rangeCount > 1) return null;
      const [span, extra] = selection.getComposedRanges?.() ?? [];
      if (extra || (span && span.startContainer.getRootNode() !== span.endContainer.getRootNode()))
        return null;
      return 'whole';
    }
    if (!allowsEnterpriseRange(root, range, { allowLinks: true })) return null;
    const text = range.toString().trim();
    return text ? { range: range.cloneRange(), text } : null;
  } catch {
    return null;
  }
}

function mount(answer: EnterpriseAnswer, current: () => boolean, options: AddButtonOptions) {
  const { assistantHost, assistantRoot } = answer;

  const button = createAddButtonElement(options.label);
  button.dataset.gvComponent = 'research-pack';
  const events = new AbortController();
  const { signal } = events;
  let pressed: ReturnType<typeof selectionAt> | undefined;
  let edits: MutationObserver | undefined;
  const reset = () => {
    edits?.disconnect();
    edits = undefined;
    pressed = undefined;
  };
  const remember = () => {
    reset();
    pressed = selectionAt(assistantRoot);
    if (!pressed) return;
    // A virtualized row can replace text or retarget a link without changing its identity.
    edits = new MutationObserver(() => {
      edits?.disconnect();
      pressed = null;
    });
    edits.observe(assistantRoot, {
      subtree: true,
      childList: true,
      characterData: true,
      attributeFilter: ['href'],
    });
  };
  button.addEventListener(
    'pointerdown',
    (event) => {
      if (isUserEvent(event) && event.button === 0) remember();
    },
    { signal },
  );
  button.addEventListener(
    'mousedown',
    (event) => {
      if (!isUserEvent(event) || event.button !== 0) return;
      event.preventDefault();
      if (pressed === undefined) remember();
    },
    { signal },
  );
  button.addEventListener('pointercancel', reset, { signal });
  button.addEventListener('pointerleave', reset, { signal });
  button.addEventListener('keydown', reset, { signal });
  button.addEventListener(
    'click',
    (event) => {
      if (!isUserEvent(event) || event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      const saved = edits?.takeRecords().length ? null : pressed;
      reset();
      if (saved === null || (event.detail > 0 && saved === undefined) || !current()) return;
      const selection = !saved || saved === 'whole' ? selectionAt(assistantRoot) : saved;
      if (selection === 'whole') {
        options.onAdd(assistantHost, '', button);
      } else if (
        selection &&
        allowsEnterpriseRange(assistantRoot, selection.range, { allowLinks: true }) &&
        selection.range.toString().trim() === selection.text
      ) {
        options.onAdd(assistantHost, selection.text, button, selection.range);
      }
    },
    { signal },
  );
  return {
    button,
    relabel: () => setAddButtonLabel(button, options.label),
    remove() {
      events.abort();
      reset();
      button.remove();
    },
  };
}

export function createEnterpriseButtons(options: AddButtonOptions) {
  return createEnterpriseAnswerActions({
    className: ADD_BUTTON_CLASS,
    styleId: 'gv-rp-enterprise-button-style',
    canMount: () => !!enterpriseResearchPackPage(location.href)?.session,
    mount: (answer, current) => mount(answer, current, options),
  });
}
