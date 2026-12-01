import { readChatInput } from '@/core/gemini/composer/inputs';
import enterpriseSite from '@/features/plugins/catalog/sites/gemini-enterprise/site.json';

import packaged from './prompt-input-protocol.json';
import { resolvePromptInputRead } from './selectorInput';
const SEND_COMPOSER_SELECTOR = packaged['slash.sendOwner'];

const enterpriseHost = new URL(enterpriseSite.matches[0]).hostname;

function isEnterprisePromptHost(doc: Document): boolean {
  return doc.location?.hostname === enterpriseHost;
}

export function inputFromTarget(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  if (target.closest('.gv-pm-panel, .gv-pm-slash-root, .gv-pm-slash-tooltip')) return null;
  if (isEnterprisePromptHost(target.ownerDocument)) {
    const field = target.closest<HTMLElement>(enterpriseSite.selectors.composer);
    return field?.closest(enterpriseSite.selectors.composerRoot) ? field : null;
  }
  return resolvePromptInputRead('slash.candidates', (selectors) => {
    const input = target.closest<HTMLElement>(selectors.join(', '));
    if (!input) return null;
    if (readChatInput(selectors, { requireVisible: false }) !== input) return null;
    if (input instanceof HTMLTextAreaElement) return input;
    if (input.isContentEditable || input.getAttribute('contenteditable') === 'true') return input;
    return null;
  });
}

export function findPromptInputForSendButton(
  button: HTMLElement,
  hasPrompt: (input: HTMLElement) => boolean,
): HTMLElement | null {
  return resolvePromptInputRead('slash.candidates', (selectors) => {
    let ancestor = button.parentElement;
    while (ancestor && ancestor !== document.body) {
      if (ancestor.matches(SEND_COMPOSER_SELECTOR)) {
        const input = Array.from(ancestor.querySelectorAll<HTMLElement>(selectors.join(', '))).find(
          (candidate) => hasPrompt(candidate),
        );
        if (input) return input;
      }
      ancestor = ancestor.parentElement;
    }
    return null;
  });
}

export function findSlashFormInput(form: HTMLFormElement): HTMLElement | null {
  return resolvePromptInputRead('slash.candidates', (selectors) =>
    form.querySelector<HTMLElement>(selectors.join(', ')),
  );
}
export function isInsideSlashInput(target: Element): boolean {
  return Boolean(
    resolvePromptInputRead('slash.candidates', (selectors) =>
      target.closest<HTMLElement>(selectors.join(', ')),
    ),
  );
}

/** Teardown follows the same accepted editor after the host replaces a token's original node. */
export function findSlashTokenInput(token: HTMLElement): HTMLElement | null {
  return resolvePromptInputRead('slash.candidates', (selectors) =>
    token.closest<HTMLElement>(selectors.join(', ')),
  );
}

/** Run before the Enterprise send shortcut while completion owns the editor key. */
export function listenForSlashKeys(listener: (event: KeyboardEvent) => void): () => void {
  const target = isEnterprisePromptHost(document) ? window : document;
  target.addEventListener('keydown', listener as EventListener, true);
  return () => target.removeEventListener('keydown', listener as EventListener, true);
}
