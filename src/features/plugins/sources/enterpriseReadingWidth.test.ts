// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/demo" }
import { expect, it } from 'vitest';

import { installEnterpriseShadowDomSupport } from '@/pages/content/enterpriseShadowDom';

import { requireBundledSiteAdapter } from '../catalog/sites';
import { DeclarativeEngine } from '../runtime/declarativeEngine';
import { BundledCatalogPluginSource } from './BundledCatalogPluginSource';

it('widens the conversation, answers and user bubble together and restores host caps on disable', async () => {
  installEnterpriseShadowDomSupport();
  const plugin = (await new BundledCatalogPluginSource().list()).find(
    (entry) => entry.id === 'voyager.gemini-enterprise-reading-width',
  );
  if (!plugin) throw new Error('Missing Enterprise reading width plugin');
  const adapter = requireBundledSiteAdapter('gemini-enterprise');
  const engine = new DeclarativeEngine({ doc: document, adapter });

  document.body.className = 'dark-theme';
  const app = document.body.appendChild(document.createElement('ucs-standalone-app'));
  const appRoot = app.attachShadow({ mode: 'open' });
  const conversation = appRoot.appendChild(document.createElement('ucs-conversation'));
  const searchBar = appRoot.appendChild(document.createElement('ucs-search-bar'));
  const chatMode = appRoot.appendChild(document.createElement('div'));
  chatMode.className = 'chat-mode';
  const form = chatMode.appendChild(document.createElement('form'));

  const conversationRoot = conversation.attachShadow({ mode: 'open' });
  const questionBlock = conversationRoot.appendChild(document.createElement('div'));
  questionBlock.className = 'question-block';
  const questionWrapper = questionBlock.appendChild(document.createElement('div'));
  questionWrapper.className = 'question-wrapper';
  const turn = conversationRoot.appendChild(document.createElement('div'));
  turn.className = 'turn';
  const summary = turn.appendChild(document.createElement('ucs-summary'));
  const summaryRoot = summary.attachShadow({ mode: 'open' });
  const main = summaryRoot.appendChild(document.createElement('div'));
  main.className = 'main chat-mode';
  const summaryContainer = main.appendChild(document.createElement('div'));
  summaryContainer.className = 'summary-container';

  try {
    engine.mount(plugin, { width: 980 });

    expect(document.body.classList.contains('gv-plugin-gemini-enterprise-readable')).toBe(true);
    expect(document.body.style.getPropertyValue('--gv-plugin-reading-width')).toBe('980px');
    expect(conversation.style.maxWidth).toBe('980px');
    expect(searchBar.style.maxWidth).toBe('980px');
    expect(form.style.maxWidth).toBe('980px');

    // The host caps these inside ucs-conversation / ucs-summary shadow roots:
    // 1250px on summary and .main, 708px on the answer container, 484px on the
    // user bubble. They must follow the column width instead of staying narrow.
    expect(summary.style.maxWidth).toBe('100%');
    expect(main.style.maxWidth).toBe('100%');
    expect(summaryContainer.style.maxWidth).toBe('100%');
    expect(questionWrapper.style.maxWidth).toBe('100%');

    engine.updateSettings(plugin.id, { width: 1200 });
    expect(conversation.style.maxWidth).toBe('1200px');
    expect(searchBar.style.maxWidth).toBe('1200px');
    expect(form.style.maxWidth).toBe('1200px');
    expect(summary.style.maxWidth).toBe('100%');
    expect(main.style.maxWidth).toBe('100%');
    expect(summaryContainer.style.maxWidth).toBe('100%');
    expect(questionWrapper.style.maxWidth).toBe('100%');

    // A streamed reply mounts a fresh summary shadow tree after the plugin.
    const nextTurn = conversationRoot.appendChild(document.createElement('div'));
    nextTurn.className = 'turn';
    const nextSummary = nextTurn.appendChild(document.createElement('ucs-summary'));
    const nextRoot = nextSummary.attachShadow({ mode: 'open' });
    const nextMain = nextRoot.appendChild(document.createElement('div'));
    nextMain.className = 'main chat-mode';
    const nextContainer = nextMain.appendChild(document.createElement('div'));
    nextContainer.className = 'summary-container';
    await expect.poll(() => nextSummary.style.maxWidth).toBe('100%');
    expect(nextMain.style.maxWidth).toBe('100%');
    expect(nextContainer.style.maxWidth).toBe('100%');

    await engine.unmount(plugin.id);
    expect(document.body.className).toBe('dark-theme');
    expect(document.body.style.getPropertyValue('--gv-plugin-reading-width')).toBe('');
    for (const element of [
      conversation,
      searchBar,
      form,
      summary,
      main,
      summaryContainer,
      questionWrapper,
      nextSummary,
      nextMain,
      nextContainer,
    ]) {
      expect(element.style.maxWidth, element.tagName).toBe('');
    }
  } finally {
    await engine.unmountAll();
    app.remove();
  }
});
