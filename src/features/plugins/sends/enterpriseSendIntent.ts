import { isImeKeyEvent } from '@/core/services/composer/sendKeys/sendKeyIntent';
import { composedEventTarget } from '@/core/utils/composedTarget';
import { isUnavailableSendControl } from '@/pages/content/sendBehavior/sendButton';

import type { PluginScope } from '../runtime/pluginScope';
import { composerEnterIsOwned } from '../verbs/composerEnterOwner';
import type { SendTargetReader, TrackingTargets } from './sendTargets';

/** Intent precedes new-chat routing. Timestamp tracking separately confirms the resulting turn. */
export function watchEnterpriseSendIntent(
  scope: PluginScope,
  doc: Document,
  targetsFor: SendTargetReader,
  report: (field: HTMLElement, root: Element, targets: TrackingTargets) => void,
): void {
  // The editor and Material submit control live under separate shadow hosts in one search bar.
  const capture = (event: Event) => {
    const target = composedEventTarget(event);
    if (!(target instanceof Element) || event.defaultPrevented) return;
    const targets = targetsFor.read?.() ?? targetsFor.bundled;
    if (!targets.composerRoot || !targets.sendButton) return;
    const root = target.closest(targets.composerRoot);
    if (!root) return;
    const surface = root.shadowRoot ?? root;
    const control =
      event.type === 'click'
        ? target.closest(targets.sendButton)
        : surface.querySelector(targets.sendButton);
    if (
      !(control instanceof HTMLElement) ||
      !root.contains(control) ||
      control.hasAttribute('disabled') ||
      isUnavailableSendControl(control.shadowRoot?.querySelector('button') ?? control)
    )
      return;
    const field = surface.querySelector(targets.composer);
    if (!(field instanceof HTMLElement) || (event.type === 'keydown' && !field.contains(target)))
      return;
    if (event.type === 'submit' && !target.contains(field)) return;
    report(field, root, targets);
  };
  scope.on(
    doc,
    'keydown',
    (event) => {
      if (event.key !== 'Enter' || event.shiftKey || event.altKey || isImeKeyEvent(event)) return;
      // When the shortcut owns Enter, only its resulting click confirms send intent.
      if (!composerEnterIsOwned(doc)) capture(event);
    },
    { capture: true },
  );
  scope.on(doc, 'click', capture, { capture: true });
  scope.on(doc, 'submit', capture, { capture: true });
}
