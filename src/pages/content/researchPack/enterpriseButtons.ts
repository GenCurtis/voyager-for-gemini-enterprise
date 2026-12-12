import { createShadowStyles } from '@/core/ui/shadowStyles';
import { composedSelectionRange } from '@/core/utils/composedTarget';
import { isUserEvent } from '@/core/utils/userEvent';
import { enterpriseResearchPackPage } from '@/features/researchPack/services/enterprisePack';

import {
  type EnterpriseAnswer,
  EnterpriseAnswerDom,
  allowsEnterpriseRange,
  changesEnterpriseAnswers,
} from '../enterpriseAnswerDom';
import {
  ADD_BUTTON_CLASS,
  type AddButtonOptions,
  createAddButtonElement,
  setAddButtonLabel,
} from './turnButtons';

const STYLE = `
  .${ADD_BUTTON_CLASS} {
    display:inline-flex; align-items:center; justify-content:center; align-self:center;
    flex:none; inline-size:40px; block-size:40px; padding:0; margin:0; border:none;
    border-radius:50%; background:transparent; color:var(--md-sys-color-on-surface-variant, inherit); cursor:pointer;
  }
  .${ADD_BUTTON_CLASS} svg { width:20px; height:20px; fill:currentColor; pointer-events:none }
  .${ADD_BUTTON_CLASS}:hover { background:color-mix(in srgb, currentColor 8%, transparent) }
  .${ADD_BUTTON_CLASS}:focus-visible { outline:2px solid currentColor; outline-offset:1px }
  .${ADD_BUTTON_CLASS}[data-state="added"] { color:var(--gv-pm-brand, var(--md-sys-color-primary, currentColor)) }
`;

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

function sameAnswer(answer: EnterpriseAnswer, other: EnterpriseAnswer | null): boolean {
  return (
    other?.turnId === answer.turnId &&
    other.userElement === answer.userElement &&
    other.assistantHost === answer.assistantHost &&
    other.assistantRoot === answer.assistantRoot &&
    other.actions === answer.actions
  );
}

function mount(answer: EnterpriseAnswer, dom: EnterpriseAnswerDom, options: AddButtonOptions) {
  const { assistantHost, assistantRoot, actions } = answer;
  const path = location.pathname;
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
      if (
        saved === null ||
        (event.detail > 0 && saved === undefined) ||
        !button.isConnected ||
        button.parentElement !== actions ||
        location.pathname !== path ||
        !sameAnswer(answer, dom.answerFor(assistantHost))
      )
        return;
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
  const info = [...actions.children].find((child) =>
    child.classList.contains('gv-enterprise-turn-info'),
  );
  actions.insertBefore(button, info ?? null);
  return {
    answer,
    button,
    remove() {
      events.abort();
      reset();
      button.remove();
    },
  };
}

export function createEnterpriseButtons(options: AddButtonOptions) {
  const dom = new EnterpriseAnswerDom();
  const styles = createShadowStyles(STYLE, 'gv-rp-enterprise-button-style');
  const mounted = new Map<HTMLElement, ReturnType<typeof mount>>();
  let path = '';
  let destroyed = false;
  function refresh(records?: readonly MutationRecord[]) {
    if (destroyed) return;
    if (
      records &&
      location.pathname === path &&
      !records.some(changesEnterpriseAnswers) &&
      ![...mounted].some(
        ([actions, { button }]) => !button.isConnected || button.parentElement !== actions,
      )
    )
      return;
    if (records) dom.recordInsertions(records);
    const page = enterpriseResearchPackPage(location.href);
    const answers = page?.session ? dom.collect() : [];
    const current = new Map(answers.map((answer) => [answer.actions, answer]));
    for (const [actions, entry] of mounted) {
      const next = current.get(actions);
      if (
        location.pathname !== path ||
        entry.button.parentElement !== actions ||
        !sameAnswer(entry.answer, next ?? null)
      ) {
        entry.remove();
        mounted.delete(actions);
      } else {
        setAddButtonLabel(entry.button, options.label);
      }
    }
    path = location.pathname;
    for (const answer of answers) {
      if (!mounted.has(answer.actions)) mounted.set(answer.actions, mount(answer, dom, options));
    }
    styles.sync([...mounted.keys()]);
  }
  function destroy() {
    destroyed = true;
    for (const entry of mounted.values()) entry.remove();
    mounted.clear();
    styles.dispose();
  }
  return { refresh, destroy };
}
