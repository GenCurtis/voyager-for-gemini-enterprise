import { expect, it, vi } from 'vitest';

import { startExportSelectionSession } from '../exportSelectionSession';
import { ensureShadowSelectionStyles } from '../shadowSelectionStyles';

it('keeps the column when a shadow reply appears without resizing the conversation', () => {
  const host = document.createElement('div');
  const root = host.attachShadow({ mode: 'open' });
  document.body.append(host);
  const bounds = vi
    .spyOn(host, 'getBoundingClientRect')
    .mockReturnValue(DOMRect.fromRect({ width: 0 }));
  const session = startExportSelectionSession({
    t: (key) => key,
    anchors: { topUserElement: () => null, conversationRoot: () => document.body },
    readMessages: () => [
      { messageId: '1:a', role: 'assistant', hostElement: host, text: 'reply', starred: false },
    ],
    initialSelectedMessageId: null,
    isSameConversation: () => true,
    onConfirm: vi.fn(),
    abortExport: vi.fn(),
  });
  try {
    bounds.mockReturnValue(DOMRect.fromRect({ width: 400 }));
    expect(root.querySelector('.gv-export-msg-selector')).not.toBeNull();
    expect(host.classList.contains('gv-export-msg-room')).toBe(true);
  } finally {
    session.cancel();
    host.remove();
    bounds.mockRestore();
  }
  expect(host.classList.contains('gv-export-msg-room')).toBe(false);
  expect(root.childElementCount).toBe(0);
});

it('reserves the checkbox column over host padding only while selecting in a shadow tree', () => {
  const root = document.createElement('div').attachShadow({ mode: 'open' });
  const release = ensureShadowSelectionStyles(root);
  // jsdom does not resolve :host-context or the cascade across a shadow root.
  const css = root.querySelector('style')!.textContent!;
  for (const target of [':host(.gv-export-msg-room)', ' .gv-export-msg-host.gv-export-msg-room']) {
    const selector = ':host-context(.gv-export-select-mode)' + target;
    expect(css).toContain(selector);
    const declarations = css.slice(css.indexOf(selector)).split('}')[0];
    expect(declarations).toMatch(/padding-left:\s*36px\s*!important/);
  }
  release();
  expect(root.querySelector('style')).toBeNull();
});
