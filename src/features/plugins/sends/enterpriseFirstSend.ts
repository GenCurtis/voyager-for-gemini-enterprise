import {
  ENTERPRISE_ORIGIN,
  enterpriseChatRoute,
  enterpriseSession,
} from '@/core/services/enterpriseChatRoute';
import site from '@/features/plugins/catalog/sites/gemini-enterprise/site.json';

import { NEW_CHAT } from './pendingSend';

function shadowHost(element: Element) {
  const root = element.getRootNode();
  return root instanceof ShadowRoot ? root.host.localName : null;
}

/** Bind a home-page submission only to a new session in the same account, region and organization. */
export function enterpriseFirstSend(doc: Document, bar: Element, prompt: string) {
  const home = enterpriseChatRoute(location.pathname);
  if (location.origin !== ENTERPRISE_ORIGIN || !home || home.session || !prompt || !bar.isConnected)
    return null;
  const landing = shadowHost(bar) === 'ucs-chat-landing';
  const known = new Set(
    [...doc.querySelectorAll<HTMLAnchorElement>('a[href]')].map(
      (link) => enterpriseSession(link.getAttribute('href') ?? '', true)?.key,
    ),
  );
  return {
    destination(): string | typeof NEW_CHAT | null {
      if (!bar.isConnected && !landing) return null;
      const target = enterpriseChatRoute(location.pathname);
      if (target?.scope !== home.scope) return null;
      if (!target.session) return NEW_CHAT;
      const key = enterpriseSession(location.href)?.key;
      return key && !known.has(key) ? key : null;
    },
    generating() {
      // Landing and session editors are mounted under different shadow hosts.
      const bars = doc.querySelectorAll(site.selectors.composerRoot);
      if (bars.length !== 1) return false;
      const current = bars[0];
      if (
        current !== bar &&
        (!landing || bar.isConnected || shadowHost(current) !== 'ucs-standalone-app')
      )
        return false;
      return (current.shadowRoot ?? current).querySelectorAll(site.export.generating).length === 1;
    },
  };
}
