import browser from 'webextension-polyfill';

import { canonicalEnterprisePage } from '@/core/services/enterpriseChatRoute';
import { CONFIRM_ENTERPRISE_COMPLETION } from '@/features/plugins/builtin/enterpriseResponseNotification/receipt';

/** Worker restarts keep the delivery address, never the URL or any chat data. */
export async function rememberEnterpriseTarget(
  receipt: string,
  sender: chrome.runtime.MessageSender,
) {
  const tabId = sender.tab?.id;
  const documentId = sender.documentId;
  if (tabId === undefined || !documentId) return false;
  try {
    await chrome.storage.session.set({ [receipt]: { tabId, documentId } });
    return true;
  } catch {
    return false;
  }
}

export async function forgetEnterpriseTarget(receipt: string) {
  try {
    await chrome.storage.session.remove(receipt);
  } catch {
    // Older browsers can still dismiss the alert.
  }
}

export async function takeEnterpriseTarget(receipt: string) {
  try {
    const value: unknown = (await chrome.storage.session.get(receipt))[receipt];
    await forgetEnterpriseTarget(receipt);
    if (
      value &&
      typeof value === 'object' &&
      'tabId' in value &&
      typeof value.tabId === 'number' &&
      Number.isSafeInteger(value.tabId) &&
      value.tabId >= 0 &&
      'documentId' in value &&
      typeof value.documentId === 'string' &&
      value.documentId
    ) {
      return { tabId: value.tabId, documentId: value.documentId };
    }
  } catch {
    // No session binding. Never guess from the notification ID.
  }
  return null;
}

function liveSession(tab: {
  url?: string;
  pendingUrl?: string;
  discarded?: boolean;
  status?: string;
}) {
  if (!tab.url || tab.pendingUrl || tab.discarded || tab.status === 'loading') return null;
  const page = canonicalEnterprisePage(tab.url);
  return page?.session ? page.path : null;
}

/** A tab ID can outlive both the document and many in-app conversation changes. */
export async function focusEnterpriseTarget(
  receipt: string,
  target: { tabId: number; documentId: string },
) {
  const { tabId, documentId } = target;
  try {
    const path = liveSession(await chrome.tabs.get(tabId));
    if (!path) return;
    const confirmation: unknown = await chrome.tabs.sendMessage(
      tabId,
      { type: CONFIRM_ENTERPRISE_COMPLETION, receipt },
      { frameId: 0, documentId },
    );
    if (confirmation !== receipt || liveSession(await chrome.tabs.get(tabId)) !== path) return;
    const tab = await browser.tabs.update(tabId, { active: true });
    if (tab && liveSession(tab) === path && typeof tab.windowId === 'number') {
      await browser.windows.update(tab.windowId, { focused: true });
    }
  } catch {
    // Closed, discarded or navigated. Never open a replacement.
  }
}
