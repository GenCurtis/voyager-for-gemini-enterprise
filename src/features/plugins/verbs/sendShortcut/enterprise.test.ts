import { expect, it, vi } from 'vitest';

import { installEnterpriseShadowDomSupport } from '@/pages/content/enterpriseShadowDom';

import { requireBundledSiteAdapter } from '../../catalog/sites';
import { PluginScope } from '../../runtime/pluginScope';
import { sendShortcutPrimitive } from './index';

it('routes an Enterprise composer chord through shadow hosts only to the live submit control', async () => {
  installEnterpriseShadowDomSupport('vertexaisearch.cloud.google.com');
  const host = document.createElement('ucs-search-bar');
  document.body.append(host);
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML =
    '<ucs-prosemirror-editor></ucs-prosemirror-editor><button class="send-button submit"></button>';
  const editor = root.querySelector('ucs-prosemirror-editor')!.attachShadow({ mode: 'open' });
  editor.innerHTML = '<div class="ProseMirror" contenteditable="true">draft</div>';
  const field = editor.firstElementChild!;
  vi.spyOn(field, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, 30));
  const button = root.querySelector('button')!;
  const click = vi.fn();
  button.addEventListener('click', click);
  const scope = new PluginScope();
  try {
    await sendShortcutPrimitive.activate(
      scope,
      {},
      {
        doc: document,
        adapter: requireBundledSiteAdapter('gemini-enterprise'),
        pluginId: 'voyager.gemini-enterprise-ctrl-enter-send',
        settings: {},
        setTargetCounter() {},
      },
    );
    const chord = () =>
      field.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          ctrlKey: true,
          composed: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    chord();
    expect(click).toHaveBeenCalledTimes(1);
    button.className = 'send-button stop';
    chord();
    expect(click).toHaveBeenCalledTimes(1);
  } finally {
    await scope.dispose();
    host.remove();
  }
});
