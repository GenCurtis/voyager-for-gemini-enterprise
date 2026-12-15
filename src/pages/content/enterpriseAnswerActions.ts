import { watchRouteChanges } from '@/core/runtime/routeWatcher';
import { createShadowStyles } from '@/core/ui/shadowStyles';

import {
  type EnterpriseAnswer,
  EnterpriseAnswerDom,
  changesEnterpriseAnswers,
} from './enterpriseAnswerDom';
import { navigationApi } from './utils/navigationApi';

const buttonStyle = (className: string) => `
  .${className} {
    display:inline-flex; align-items:center; justify-content:center; align-self:center;
    flex:none; inline-size:40px; block-size:40px; padding:0; margin:0; border:none;
    border-radius:50%; background:transparent; color:var(--md-sys-color-on-surface-variant, inherit); cursor:pointer;
  }
  .${className} svg { width:20px; height:20px; pointer-events:none }
  .${className} svg:not([fill]) { fill:currentColor }
  .${className}:hover { background:color-mix(in srgb, currentColor 8%, transparent) }
  .${className}:focus-visible { outline:2px solid currentColor; outline-offset:1px }
  .${className}[data-state="added"] { color:var(--gv-pm-brand, var(--md-sys-color-primary, currentColor)) }
`;

function sameAnswer(answer: EnterpriseAnswer, other: EnterpriseAnswer | null): boolean {
  return (
    other?.turnId === answer.turnId &&
    other.userElement === answer.userElement &&
    other.assistantHost === answer.assistantHost &&
    other.assistantRoot === answer.assistantRoot &&
    other.actions === answer.actions
  );
}

interface Control {
  button: HTMLButtonElement;
  remove(): void;
  relabel?(): void;
}

/** One control per completed reply, even when the native footer is replaced or recycled. */
export function createEnterpriseAnswerActions(options: {
  className: string;
  styleId: string;
  extraStyles?: string;
  canMount?: () => boolean;
  mount(answer: EnterpriseAnswer, current: () => boolean): Control;
}) {
  const dom = new EnterpriseAnswerDom();
  const styles = createShadowStyles(
    buttonStyle(options.className) + (options.extraStyles ?? ''),
    options.styleId,
  );
  const mounted = new Map<HTMLElement, Control & { answer: EnterpriseAnswer }>();
  let stopWatching: (() => void) | undefined;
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

    const answers = options.canMount?.() === false ? [] : dom.collect();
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
        entry.relabel?.();
      }
    }

    path = location.pathname;
    for (const answer of answers) {
      const { actions, assistantHost } = answer;
      if (mounted.has(actions)) continue;
      const control = options.mount(
        answer,
        () =>
          !destroyed &&
          location.pathname === path &&
          mounted.get(actions)?.button === control.button &&
          control.button.isConnected &&
          control.button.parentElement === actions &&
          sameAnswer(answer, dom.answerFor(assistantHost)),
      );
      const info = [...actions.children].find((child) =>
        child.classList.contains('gv-enterprise-turn-info'),
      );
      actions.insertBefore(control.button, info ?? null);
      mounted.set(actions, { ...control, answer });
    }
    styles.sync([...mounted.keys()]);
  }
  function observe(onRoute?: () => void) {
    if (destroyed || stopWatching) return;
    const scan = () => {
      onRoute?.();
      refresh();
    };
    const navigation = navigationApi();
    navigation?.addEventListener('currententrychange', scan);
    const unwatch = watchRouteChanges(scan);
    const observer = new MutationObserver((records) => refresh(records));
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributeFilter: ['data-turn-id', 'class', 'hidden', 'inert', 'aria-hidden'],
    });
    stopWatching = () => {
      navigation?.removeEventListener('currententrychange', scan);
      unwatch();
      observer.disconnect();
    };
    scan();
  }
  function destroy() {
    destroyed = true;
    stopWatching?.();
    for (const entry of mounted.values()) entry.remove();
    mounted.clear();
    styles.dispose();
  }
  return { refresh, observe, destroy };
}
