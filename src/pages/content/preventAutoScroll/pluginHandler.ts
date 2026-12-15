import { watchRouteChanges } from '@/core/runtime/routeWatcher';
import {
  ENTERPRISE_SITE_ID,
  enterpriseSession,
  isEnterpriseDocument,
} from '@/core/services/enterpriseChatRoute';
import { requireBundledSiteAdapter } from '@/features/plugins/catalog/sites';
import type { PluginScope } from '@/features/plugins/runtime/pluginScope';
import { watchEnterpriseSendIntent } from '@/features/plugins/sends/enterpriseSendIntent';
import { sendInputsOf } from '@/features/plugins/sends/sendInputs';
import { prepareSendTargets } from '@/features/plugins/sends/sendTargets';

import { claimPreventAutoScroll } from './bridge';

function ownPrevention(scope: PluginScope, start: () => () => void, label: string): void {
  scope.effect(() => {
    const release = start();
    let stopped = false;
    const stopOnce = () => {
      if (stopped) return;
      stopped = true;
      scope.signal.removeEventListener('abort', stopOnce);
      release();
    };
    // Abort releases the flag before the scope can wait for unrelated asynchronous disposal.
    scope.signal.addEventListener('abort', stopOnce, { once: true });
    if (scope.signal.aborted) stopOnce();
    return stopOnce;
  }, label);
}

/** Own only the prevention flag; the bridge and MAIN-world hooks remain page services. */
export function activateGeminiPreventAutoScroll(scope: PluginScope): void {
  ownPrevention(scope, claimPreventAutoScroll, 'gemini-prevent-auto-scroll');
}

/** No URLs, selectors or prompt text cross into the page world. */
export function activateEnterprisePreventAutoScroll(scope: PluginScope): void {
  if (window.top !== window || !isEnterpriseDocument(document)) return;
  const notify = () => document.dispatchEvent(new Event('gv-prevent-auto-scroll-change'));
  const sends = sendInputsOf(requireBundledSiteAdapter(ENTERPRISE_SITE_ID));
  if (sends) {
    watchEnterpriseSendIntent(scope, document, prepareSendTargets(sends, document), () => {
      document.dispatchEvent(new Event('gv-prevent-auto-scroll-submit'));
    });
  }
  ownPrevention(
    scope,
    () => {
      let path: string | undefined;
      let release: (() => void) | undefined;
      const update = () => {
        const next = enterpriseSession(location.href) ? location.pathname : undefined;
        if (next === path) return;
        release?.();
        path = next;
        release = next ? claimPreventAutoScroll(notify) : undefined;
      };
      update();
      const stopWatching = watchRouteChanges(update);
      return () => {
        stopWatching();
        release?.();
      };
    },
    'enterprise-prevent-auto-scroll',
  );
}
