import { ENTERPRISE_SITE_ID, enterpriseSession } from '@/core/services/enterpriseChatRoute';
import { composedEventTarget } from '@/core/utils/composedTarget';
import { requireBundledSiteAdapter } from '@/features/plugins/catalog/sites';
import { shouldNotifyForBackgroundCompletion } from '@/features/plugins/responseNotification/completionDelivery';
import { createResponseNotificationCore } from '@/features/plugins/responseNotification/core';
import { PluginScope } from '@/features/plugins/runtime/pluginScope';
import { sendSiteOf, trackUserSends } from '@/features/plugins/sends/trackUserSends';
import { hasEnterpriseResponseStatus } from '@/pages/content/export/sites/enterpriseResponseStatus';
import { watchRouteChanges } from '@/pages/content/utils/routeWatcher';

import { acceptCompletionClick } from './receipt';

/** A send is confirmed only once the new user turn matches the draft in this session. */
export function activateEnterpriseResponseNotification(scope: PluginScope): void {
  const adapter = requireBundledSiteAdapter(ENTERPRISE_SITE_ID);
  const sends = sendSiteOf(adapter);
  const { assistantTurn, composerRoot, sendButton } = adapter.selectors;
  const stopButton = adapter.export?.generating;
  if (!sends || !assistantTurn || !composerRoot || !sendButton || !stopButton) return;

  const latestTurn = () =>
    Array.from(document.querySelectorAll(sends.userTurn)).at(-1)?.closest('[data-turn-id]');
  let active: PluginScope | undefined;
  scope.effect(() => () => active?.dispose());
  trackUserSends(scope, sends, ({ conversationKey, turnKey, at }) => {
    void active?.dispose();
    const turn = latestTurn();
    const bar = document.querySelector(composerRoot);
    if (!turn || turn.getAttribute('data-turn-id') !== turnKey || !bar) return;

    const run = new PluginScope();
    active = run;
    const stop = () => void run.dispose();
    const current = () =>
      !scope.isDisposed &&
      !run.isDisposed &&
      enterpriseSession(location.href)?.key === conversationKey &&
      turn.isConnected &&
      turn.getAttribute('data-turn-id') === turnKey &&
      bar.isConnected;
    const composer = bar.shadowRoot ?? bar;
    const readReply = (summary: Element | null) => {
      const markdown = summary?.shadowRoot?.querySelector('ucs-response-markdown');
      return markdown?.shadowRoot?.querySelector<HTMLElement>('.markdown-document') ?? null;
    };
    const canReturn = () => {
      if (!current() || latestTurn() !== turn || composer.querySelector(stopButton)) return false;
      const summary = turn.querySelector(assistantTurn);
      return (
        !!summary &&
        !hasEnterpriseResponseStatus(summary) &&
        !!readReply(summary)?.textContent?.trim()
      );
    };
    const watch = new PluginScope();
    const completion = createResponseNotificationCore({
      evaluate: () => evaluate(),
      getLatestReply: () => null,
      readDetails: () => null,
      beforeFlush: canReturn,
      onReceipt: (receipt) => acceptCompletionClick(run, receipt, canReturn),
      onGenerationEnd: () => void watch.dispose(),
    });
    run.effect(() => () => completion.stop());
    run.effect(() =>
      watchRouteChanges(() => {
        if (!current()) stop();
      }),
    );
    // Pay back observers even when the host leaves the last request unresolved.
    run.child({ destroy: () => watch.dispose() });
    watch.timer(stop, 30 * 60_000);
    watch.on(
      document,
      'click',
      (event) => {
        const target = composedEventTarget(event);
        if (target instanceof Element && target.closest(stopButton)) stop();
      },
      { capture: true },
    );
    const schedule = () => completion.scheduleEvaluation();
    watch.observe(
      turn,
      {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['data-turn-id', 'class'],
      },
      schedule,
    );
    watch.observe(
      composer,
      { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] },
      schedule,
    );

    const evaluate = () => {
      if (!current()) return stop();
      const generating = !!composer.querySelector(stopButton);
      const summary = generating ? null : turn.querySelector(assistantTurn);
      if (summary && hasEnterpriseResponseStatus(summary)) return stop();
      const footer = summary && turn.querySelector('ucs-answer-footer');
      const actions = footer?.shadowRoot?.querySelector('.utility-buttons.more-options-button');
      const reply = readReply(summary);
      const decision = completion.observe({
        conversationKey,
        sessionEpoch: at,
        isGenerating: generating,
        hasCompletedResponse: !!actions && !!composer.querySelector(sendButton),
        reply,
      });
      if (decision.type !== 'notify' || !reply) return;
      if (latestTurn() !== turn) return stop();
      completion.delivery.send({
        type: 'completed',
        reply,
        background: shouldNotifyForBackgroundCompletion(),
      });
    };
    evaluate();
  });
}
