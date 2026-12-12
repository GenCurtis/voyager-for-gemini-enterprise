import { enterpriseComposerContent } from '@/core/services/composer/enterprise';
import { isImeKeyEvent } from '@/core/services/composer/sendKeys/sendKeyIntent';
import { createShadowStyles } from '@/core/ui/shadowStyles';
import { composedTargetElement, deepActiveElement } from '@/core/utils/composedTarget';
import site from '@/features/plugins/catalog/sites/gemini-enterprise/site.json';

import { COLLAPSED_CLASS, PLACEHOLDER_CLASS, PROCESSED_CLASS, STYLE_ID } from './dom';
import css from './enterprise.css?raw';
import { enterpriseCollapseTarget } from './targets';

/** Owns one mounted shadow form. Focus, timers and shortcuts still belong to the shared session. */
export class EnterpriseCollapse {
  private readonly styles = createShadowStyles(css, STYLE_ID);
  private current: {
    form: HTMLFormElement;
    field: HTMLElement;
    controller: AbortController;
  } | null = null;
  private composing = false;

  constructor(private readonly allowText: () => boolean) {}

  canCollapse(container: HTMLElement): boolean {
    const target = enterpriseCollapseTarget();
    if (
      !target ||
      this.composing ||
      target.form !== container ||
      this.current?.field !== target.field
    )
      return false;
    // A stop action, attachment, upload or open menu must remain reachable.
    if (
      !container.querySelector(site.selectors.sendButton) ||
      container.querySelector(site.export.generating) ||
      container.querySelector(
        '[aria-expanded="true"], [aria-busy="true"], dialog[open], [role="menu"][open]',
      )
    )
      return false;
    const state = enterpriseComposerContent(target.field);
    return state === 'empty' || (this.allowText() && state === 'text');
  }

  acceptsShortcut(event: KeyboardEvent): boolean {
    if (event.defaultPrevented || isImeKeyEvent(event) || this.composing || !this.current)
      return false;
    const target = composedTargetElement(event);
    if (event.key === 'Escape') {
      return target === this.current.field && deepActiveElement() === target;
    }
    return !target?.closest(
      'input, textarea, [contenteditable], [role="textbox"], [role="dialog"]',
    );
  }

  private revealIfNeeded(): void {
    const form = this.current?.form;
    if (form?.classList.contains(COLLAPSED_CLASS) && !this.canCollapse(form)) {
      // The app can restore a draft or start an upload without a focus event.
      form.classList.remove(COLLAPSED_CLASS);
    }
  }

  /** Returns only a freshly mounted form. Its listeners expire on the next remount. */
  sync(): { form: HTMLElement; signal: AbortSignal } | null {
    const target = enterpriseCollapseTarget();
    if (!target) {
      this.dispose();
      return null;
    }
    const { form, field } = target;
    this.styles.sync([form]);
    if (
      this.current?.form === form &&
      this.current.field === field &&
      form.querySelector(`.${PLACEHOLDER_CLASS}`)
    ) {
      this.revealIfNeeded();
      return null;
    }
    this.release();
    const controller = new AbortController();
    const { signal } = controller;
    this.current = { form, field, controller };
    form.addEventListener(
      'compositionstart',
      () => {
        this.composing = true;
      },
      { signal },
    );
    form.addEventListener(
      'compositionend',
      () => {
        this.composing = false;
      },
      { signal },
    );
    // Keep the frequent attribute and text reads inside the bar, away from streaming answers.
    const observer = new MutationObserver(() => this.revealIfNeeded());
    observer.observe(form.getRootNode(), {
      subtree: true,
      childList: true,
      characterData: true,
      attributeFilter: ['class', 'aria-expanded', 'aria-busy', 'contenteditable', 'open'],
    });
    signal.addEventListener('abort', () => observer.disconnect(), { once: true });
    return { form, signal };
  }

  private release(): void {
    if (!this.current) return;
    const { form, controller } = this.current;
    controller.abort();
    form.classList.remove(COLLAPSED_CLASS, PROCESSED_CLASS);
    form.querySelector(`.${PLACEHOLDER_CLASS}`)?.remove();
    this.current = null;
    this.composing = false;
  }

  dispose(): void {
    this.release();
    this.styles.dispose();
  }
}
