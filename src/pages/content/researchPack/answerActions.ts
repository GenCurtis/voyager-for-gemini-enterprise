import type { ResearchPackOp } from '@/features/researchPack/services/packOps';
import type { ResearchPackApplyResult } from '@/features/researchPack/services/packStore';
import type { AddItemOutcome } from '@/features/researchPack/services/types';
import { getTranslationSync as t } from '@/utils/i18n';

import { watchRouteChanges } from '../utils/routeWatcher';
import { createEnterpriseButtons } from './enterpriseButtons';
import { captureEnterpriseAnswer } from './enterpriseCapture';
import { navigationApi } from './navigationApi';
import type { ResearchPackPanel } from './panel';
import {
  ADD_BUTTON_CLASS,
  ensureAddButtons,
  removeAddButtons,
  updateAddButtonLabels,
} from './turnButtons';
import { captureAnswer } from './turnCapture';

const OBSERVER_DEBOUNCE_MS = 300;
const ADDED_FLASH_MS = 1500;

const ADD_OUTCOME_MESSAGES = {
  added: 'researchPackAdded',
  duplicate: 'researchPackDuplicate',
  full: 'researchPackFull',
  empty: 'researchPackCaptureFailed',
} as const satisfies Record<AddItemOutcome, Parameters<typeof t>[0]>;

interface Dependencies {
  panel: ResearchPackPanel;
  enterprise: boolean;
  keyForPage(): Promise<string>;
  checkScope(): void;
  apply(key: string, op: ResearchPackOp): Promise<ResearchPackApplyResult | null>;
  reportError(error: unknown): void;
}

/** Track mounted answer controls. Capture only the pressed answer, before the first await. */
export function startResearchPackAnswers({
  panel,
  enterprise,
  keyForPage,
  checkScope,
  apply,
  reportError,
}: Dependencies) {
  let stopped = false;
  let observerTimer: ReturnType<typeof setTimeout> | null = null;
  const flashTimers = new Set<ReturnType<typeof setTimeout>>();
  const onAdd = async (
    host: HTMLElement,
    selectedText: string,
    button: HTMLButtonElement,
    selectedRange?: Range,
  ): Promise<void> => {
    let draft;
    try {
      draft = enterprise
        ? captureEnterpriseAnswer(host, selectedText, selectedRange)
        : captureAnswer(host, selectedText);
      if (!draft) {
        panel.notify(t('researchPackCaptureFailed'), 'error');
        return;
      }
    } catch {
      panel.notify(t('researchPackCaptureFailed'), 'error');
      return;
    }
    // The answer belongs to the page as it is at the click, whichever pack is on screen.
    let key: string;
    try {
      key = await keyForPage();
    } catch (error) {
      reportError(error);
      return;
    }
    const outcome = (await apply(key, { kind: 'add', draft }))?.outcome;
    if (!outcome || stopped || (enterprise && !button.isConnected)) return;
    panel.notify(t(ADD_OUTCOME_MESSAGES[outcome]), outcome === 'added' ? 'ok' : 'error');
    if (outcome === 'added') {
      button.dataset.state = 'added';
      const timer = setTimeout(() => {
        flashTimers.delete(timer);
        delete button.dataset.state;
      }, ADDED_FLASH_MS);
      flashTimers.add(timer);
    }
  };

  const addButtonOptions = {
    label: t('researchPackAdd'),
    onAdd,
  };

  const controls = enterprise ? createEnterpriseButtons(addButtonOptions) : null;
  const scan = (): void => {
    if (stopped) return;
    // In-app navigation can move the page to another /u/<index>/ account, and
    // the account email often shows up only after the page has loaded.
    checkScope();
    if (controls) controls.refresh();
    else ensureAddButtons(document, addButtonOptions);
  };

  const observer = new MutationObserver((mutations) => {
    // Our own button insertions and panel re-renders need no rescan.
    const relevant = mutations.some(
      (mutation) =>
        !(mutation.target instanceof Element) ||
        !(
          mutation.target.closest('.gv-rp-root') ||
          mutation.target.classList.contains(ADD_BUTTON_CLASS)
        ),
    );
    if (!relevant) return;
    if (controls) {
      controls.refresh(mutations);
      return;
    }
    if (observerTimer !== null) clearTimeout(observerTimer);
    observerTimer = setTimeout(() => {
      observerTimer = null;
      scan();
    }, OBSERVER_DEBOUNCE_MS);
  });

  // Chromium observes main-world pushState immediately. The shared watcher also handles older hosts.
  const navigation = enterprise ? navigationApi() : null;
  navigation?.addEventListener('currententrychange', scan);
  const unwatch = enterprise ? watchRouteChanges(scan) : undefined;
  scan();
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    ...(enterprise
      ? {
          attributeFilter: ['data-turn-id', 'class', 'hidden', 'inert', 'aria-hidden'],
        }
      : {}),
  });
  return {
    relabel() {
      addButtonOptions.label = t('researchPackAdd');
      if (controls) controls.refresh();
      else updateAddButtonLabels(document, addButtonOptions.label);
    },
    destroy() {
      stopped = true;
      observer.disconnect();
      navigation?.removeEventListener('currententrychange', scan);
      unwatch?.();
      if (observerTimer !== null) clearTimeout(observerTimer);
      for (const timer of flashTimers) clearTimeout(timer);
      flashTimers.clear();
      if (controls) controls.destroy();
      else removeAddButtons(document);
    },
  };
}
