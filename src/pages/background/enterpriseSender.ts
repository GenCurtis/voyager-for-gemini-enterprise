import {
  ENTERPRISE_ORIGIN,
  canonicalEnterprisePage,
  enterpriseToolDocument,
} from '@/core/services/enterpriseChatRoute';

/**
 * Chromium can keep the initial document URL through pushState. Only the live
 * top-level tab picks the session. Every reported URL must prove its workspace.
 * The caller still authorizes the operation and any session in its payload.
 */
export function enterpriseSenderPage(
  sender: chrome.runtime.MessageSender,
  { allowMissingDocument = false } = {},
) {
  const tab = sender.tab;
  if (
    !chrome.runtime.id ||
    sender.id !== chrome.runtime.id ||
    sender.frameId !== 0 ||
    (sender.origin !== undefined && sender.origin !== ENTERPRISE_ORIGIN) ||
    !tab?.url ||
    typeof tab.id !== 'number' ||
    !Number.isSafeInteger(tab.id) ||
    tab.id < 0
  )
    return null;

  const live = canonicalEnterprisePage(tab.url);
  if (!live) return null;
  if (sender.url === undefined) {
    if (!allowMissingDocument) return null;
  } else {
    const initial = canonicalEnterprisePage(sender.url) ?? enterpriseToolDocument(sender.url);
    if (initial?.scope !== live.scope) return null;
  }
  return { ...live, href: tab.url };
}
