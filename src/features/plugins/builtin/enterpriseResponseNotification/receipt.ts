import type { PluginScope } from '@/features/plugins/runtime/pluginScope';

export const CONFIRM_ENTERPRISE_COMPLETION = 'gv.responseComplete.confirm';

/** Only the live send owns the receipt. Navigation or a newer send disposes it. */
export function acceptCompletionClick(
  run: PluginScope,
  receipt: string,
  current: () => boolean,
): void {
  if (!current()) return;
  const release = run.effect(() => {
    function confirm(
      message: unknown,
      sender: chrome.runtime.MessageSender,
      reply: (value: string) => void,
    ): void {
      if (
        !chrome.runtime.id ||
        sender.id !== chrome.runtime.id ||
        sender.tab ||
        !message ||
        typeof message !== 'object' ||
        !('type' in message) ||
        message.type !== CONFIRM_ENTERPRISE_COMPLETION ||
        !('receipt' in message) ||
        message.receipt !== receipt
      )
        return;
      void release();
      if (current()) reply(receipt);
    }
    chrome.runtime.onMessage.addListener(confirm);
    return () => chrome.runtime.onMessage.removeListener(confirm);
  });
}
