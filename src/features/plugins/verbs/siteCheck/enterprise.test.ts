// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/4/us/home/cid/private-org/r/session/private-session?user=private-account" }
import { expect, it } from 'vitest';

import { installEnterpriseShadowDomSupport } from '@/pages/content/enterpriseShadowDom';

import { PluginHost } from '../../runtime/PluginHost';
import { StaticSource, fireStateChange, mockState } from '../../runtime/PluginHost.testHarness';
import { BundledCatalogPluginSource } from '../../sources/BundledCatalogPluginSource';

const id = 'voyager.gemini-enterprise-site-check';

it('checks a nested Enterprise chat only on request and redacts the picked reply and route', async () => {
  const plugins = (await new BundledCatalogPluginSource().list()).filter(
    (plugin) => plugin.id === id,
  );
  expect(plugins, id).toHaveLength(1);
  installEnterpriseShadowDomSupport();
  const root = document.body
    .appendChild(document.createElement('main'))
    .attachShadow({ mode: 'open' });
  root.innerHTML = `
    <ucs-nav-panel></ucs-nav-panel>
    <div class="chat-mode-scroller" data-turn-id="private-turn">
      <div class="question-wrapper">private-question</div>
      <ucs-summary></ucs-summary>
    </div>
    <ucs-search-bar></ucs-search-bar>`;
  const editor = root.querySelector('ucs-search-bar')!.attachShadow({ mode: 'open' });
  editor.innerHTML = '<div class="ProseMirror" contenteditable="true">private-draft</div>';
  const reply = root.querySelector('ucs-summary')!.attachShadow({ mode: 'open' });
  reply.innerHTML = '<p class="private-class" title="private-title">private-reply</p>';

  mockState({});
  const host = new PluginHost({
    url: location.href,
    sources: [new StaticSource(plugins)],
    doc: document,
    requestCatalogRefresh: () => {},
  });
  const launcher = '.gv-site-check-launcher';
  const panel = () => document.querySelector('.gv-site-check-panel')!.shadowRoot!;
  try {
    await host.start();
    expect(document.querySelector(launcher)).toBeNull();
    fireStateChange({ [id]: { enabled: true, installedAt: 1 } });
    await host.whenSettled();
    expect(document.querySelectorAll(launcher)).toHaveLength(1);
    document.querySelector(launcher)!.shadowRoot!.querySelector('button')!.click();

    const pick = [...panel().querySelectorAll('button')].find((button) =>
      button.textContent?.startsWith('Pick'),
    );
    pick!.click();
    reply.querySelector('p')!.click();
    const preview = panel().querySelector('details pre')!.textContent!;
    expect(preview).toContain('/:id/:id/:id/home/cid/:id/r/session');
    expect(preview).toContain('| site | composer | 1 |');
    expect(preview).toContain('| site | userTurn | 1 |');
    expect(preview).toContain('| site | assistantTurn | 1 |');
    expect(preview).toContain('data-turn-id');
    expect(preview).not.toContain('private-');

    fireStateChange({ [id]: { enabled: false, installedAt: 1 } });
    await host.whenSettled();
    expect(document.querySelector(`${launcher}, .gv-site-check-panel`)).toBeNull();
  } finally {
    host.stop();
    document.body.replaceChildren();
  }
});
