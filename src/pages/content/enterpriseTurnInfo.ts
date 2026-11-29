import site from '@/features/plugins/catalog/sites/gemini-enterprise/site.json';
import { getTranslationSync } from '@/utils/i18n';

import { ENTERPRISE_SESSION_CHANNEL } from './export/sites/enterpriseSessionBridgeClient';

const rowSelector = 'ucs-answer-footer';
const actionsSelector = '.utility-buttons.more-options-button';

export function startEnterpriseTurnInfo(): () => void {
  if (!site.matches.includes(location.origin + '/*')) return () => {};
  let pathname = '';
  const labels = new Map<string, string>();
  const mounted = new Set<HTMLElement>();
  let frame = 0;

  function render() {
    frame = 0;
    const keep = new Set<HTMLElement>();
    if (pathname === location.pathname && labels.size) {
      for (const footer of document.querySelectorAll(rowSelector)) {
        const id = footer.closest('[data-turn-id]')?.getAttribute('data-turn-id');
        const text = id && labels.get(id);
        const row = footer.shadowRoot?.querySelector(actionsSelector);
        if (!text || !row) continue;
        let badge = row.querySelector<HTMLElement>(':scope > .gv-enterprise-turn-info');
        if (!badge) {
          badge = document.createElement('span');
          badge.className = 'gv-enterprise-turn-info';
          badge.dataset.gvComponent = 'turn-info';
          badge.style.cssText =
            'align-self:center;margin-inline-start:8px;font:inherit;font-size:12px;opacity:.8';
          badge.title = getTranslationSync('enterpriseTurnInfoHint');
          row.append(badge);
        }
        if (badge.textContent !== text) badge.textContent = text;
        mounted.add(badge);
        keep.add(badge);
      }
    }
    for (const badge of mounted)
      if (!keep.has(badge)) {
        badge.remove();
        mounted.delete(badge);
      }
  }

  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(render);
  };
  function receive(event: MessageEvent) {
    const data = event.data;
    if (
      event.source !== window ||
      event.origin !== location.origin ||
      data?.channel !== ENTERPRISE_SESSION_CHANNEL ||
      data.type !== 'turnInfo' ||
      data.pathname !== location.pathname ||
      !Array.isArray(data.turns)
    )
      return;
    pathname = data.pathname;
    labels.clear();
    for (const turn of data.turns) {
      if (!turn || typeof turn.id !== 'string') continue;
      const model =
        typeof turn.model === 'string' && /^[\w.-]{1,120}$/.test(turn.model) ? turn.model : '';
      const duration =
        Number.isSafeInteger(turn.spanMs) && turn.spanMs > 0
          ? (turn.spanMs / 1000).toFixed(1) + ' s'
          : '';
      const label = [model, duration].filter(Boolean).join(' · ');
      if (label) labels.set(turn.id, label);
    }
    schedule();
  }
  const observer = new MutationObserver((records) => {
    if (!labels.size && !mounted.size) return;
    if (
      pathname !== location.pathname ||
      records.some(
        (record) =>
          record.type === 'attributes' ||
          [...record.addedNodes, ...record.removedNodes].some(
            (node) =>
              node instanceof Element &&
              (node.matches(rowSelector + ',' + actionsSelector + ',[data-turn-id]') ||
                (!node.closest('ucs-fast-markdown') &&
                  !!node.querySelector(rowSelector + ',' + actionsSelector))),
          ),
      )
    )
      schedule();
  });
  observer.observe(document, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-turn-id'],
  });
  window.addEventListener('message', receive);
  window.postMessage({ channel: ENTERPRISE_SESSION_CHANNEL, type: 'getTurnInfo' }, location.origin);
  return () => {
    observer.disconnect();
    window.removeEventListener('message', receive);
    cancelAnimationFrame(frame);
    for (const badge of mounted) badge.remove();
  };
}
