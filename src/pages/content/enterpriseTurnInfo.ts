import { requireBundledSiteAdapter } from '@/features/plugins/catalog/sites';
import site from '@/features/plugins/catalog/sites/gemini-enterprise/site.json';
import { PluginScope } from '@/features/plugins/runtime/pluginScope';
import { sendSiteOf } from '@/features/plugins/sends/trackUserSends';
import { CatalogSendTimestamps } from '@/features/timeline/adapters/catalog/sendTimestamps';
import { getTranslationSync } from '@/utils/i18n';

import { EnterpriseAnswerDom, changesEnterpriseAnswers } from './enterpriseAnswerDom';
import { ENTERPRISE_SESSION_CHANNEL } from './export/sites/enterpriseSessionBridgeClient';
import { navigationApi } from './utils/navigationApi';
import { watchRouteChanges } from './utils/routeWatcher';

interface TurnInfo {
  label: string;
  lastReplyAt: number | null;
}

function renderBadge(row: Element, info: TurnInfo, reply: string | null) {
  let badge = row.querySelector<HTMLElement>(':scope > .gv-enterprise-turn-info');
  if (!badge) {
    badge = document.createElement('span');
    badge.className = 'gv-enterprise-turn-info';
    badge.dataset.gvComponent = 'turn-info';
    badge.style.cssText =
      'align-self:center;margin-inline-start:8px;font:inherit;font-size:12px;line-height:16px;opacity:.8;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis';
    row.append(badge);
  }
  const hint = getTranslationSync('enterpriseTurnInfoHint');
  if (badge.firstChild?.nodeValue !== info.label) {
    badge.replaceChildren(document.createTextNode(info.label));
  }
  let stamp = badge.querySelector('time');
  if (reply && info.lastReplyAt !== null) {
    if (!stamp) {
      stamp = document.createElement('time');
      stamp.style.cssText =
        'display:block;font-variant-numeric:tabular-nums;overflow:hidden;text-overflow:ellipsis';
      badge.append(stamp);
    }
    if (stamp.textContent !== reply) {
      stamp.dateTime = new Date(info.lastReplyAt).toISOString();
      stamp.textContent = reply;
    }
    const title = getTranslationSync('enterpriseLastReplyTime') + ' · ' + reply;
    badge.title = info.label ? hint + '\n' + title : title;
    stamp.setAttribute('aria-label', title);
  } else {
    stamp?.remove();
    badge.title = hint;
  }
  return badge;
}

export function startEnterpriseTurnInfo(): () => void {
  if (!site.matches.includes(location.origin + '/*')) return () => {};
  const scope = new PluginScope();
  const dom = new EnterpriseAnswerDom();
  const turns = new Map<string, TurnInfo | null>();
  const mounted = new Set<HTMLElement>();
  let pathname = location.pathname;
  let frame = 0;
  function schedule() {
    if (!frame && !scope.isDisposed) frame = requestAnimationFrame(render);
  }
  const sendSite = sendSiteOf(requireBundledSiteAdapter(site.id));
  const times = sendSite && CatalogSendTimestamps.startEnterprisePage(scope, sendSite, schedule);

  function render() {
    frame = 0;
    const keep = new Set<HTMLElement>();
    const questions: HTMLElement[] = [];
    for (const { id, row } of dom.ownedRows()) {
      const prompts = row.querySelectorAll<HTMLElement>(site.selectors.userTurn);
      if (prompts.length === 1) {
        // The host lays out the copy control and bubble horizontally inside this block.
        const block = prompts[0].closest<HTMLElement>('.question-block');
        questions.push(block && row.contains(block) ? block : prompts[0]);
      }
      const info = pathname === location.pathname && turns.get(id);
      if (!info) continue;
      const reply =
        info.lastReplyAt !== null ? (times?.formatReply(info.lastReplyAt) ?? null) : null;
      if (!info.label && !reply) continue;
      const actions = row
        .querySelector('ucs-answer-footer')
        ?.shadowRoot?.querySelector('.utility-buttons.more-options-button');
      if (actions) keep.add(renderBadge(actions, info, reply));
    }
    times?.update(questions);
    for (const badge of mounted) if (!keep.has(badge)) badge.remove();
    mounted.clear();
    for (const badge of keep) mounted.add(badge);
  }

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
    turns.clear();
    for (const turn of data.turns) {
      if (!turn || typeof turn.id !== 'string' || !turn.id) continue;
      if (turns.has(turn.id)) {
        turns.set(turn.id, null);
        continue;
      }
      const model =
        typeof turn.model === 'string' && /^[\w.-]{1,120}$/.test(turn.model) ? turn.model : '';
      const duration =
        Number.isSafeInteger(turn.spanMs) && turn.spanMs > 0
          ? (turn.spanMs / 1000).toFixed(1) + ' s'
          : '';
      const lastReplyAt =
        Number.isSafeInteger(turn.lastReplyAt) &&
        turn.lastReplyAt > 0 &&
        Number.isFinite(new Date(turn.lastReplyAt).getTime())
          ? turn.lastReplyAt
          : null;
      turns.set(turn.id, { label: [model, duration].filter(Boolean).join(' · '), lastReplyAt });
    }
    schedule();
  }
  const request = () =>
    window.postMessage(
      { channel: ENTERPRISE_SESSION_CHANNEL, type: 'getTurnInfo' },
      location.origin,
    );
  const route = () => {
    if (pathname === location.pathname) return;
    pathname = location.pathname;
    turns.clear();
    schedule();
    request();
  };
  const observer = new MutationObserver((records) => {
    if (
      !records.some(changesEnterpriseAnswers) &&
      ![...mounted].some((badge) => !badge.isConnected)
    )
      return;
    dom.recordInsertions(records);
    schedule();
  });
  observer.observe(document, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-turn-id'],
  });
  const navigation = navigationApi();
  navigation?.addEventListener('currententrychange', route);
  const unwatch = watchRouteChanges(route);
  window.addEventListener('message', receive);
  request();
  schedule();
  return () => {
    unwatch();
    navigation?.removeEventListener('currententrychange', route);
    observer.disconnect();
    window.removeEventListener('message', receive);
    cancelAnimationFrame(frame);
    for (const badge of mounted) badge.remove();
    void scope.dispose();
  };
}
