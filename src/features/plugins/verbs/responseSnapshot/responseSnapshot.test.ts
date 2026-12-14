import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { installEnterpriseShadowDomSupport } from '@/pages/content/enterpriseShadowDom';

import { requireBundledSiteAdapter } from '../../catalog/sites';
import { DeclarativeEngine } from '../../runtime/declarativeEngine';
import { BundledCatalogPluginSource } from '../../sources/BundledCatalogPluginSource';
import { isPluginEnabled } from '../../storage/pluginDefaults';
import type { PluginManifest } from '../../types';

const id = 'voyager.gemini-enterprise-response-snapshot';
let manifest: PluginManifest;
let engine: DeclarativeEngine;
const originalPath = location.pathname;
const restore: Array<() => void> = [];

beforeAll(async () => {
  const plugins = await new BundledCatalogPluginSource().list();
  manifest = plugins.find((plugin) => plugin.id === id)!;
  for (const target of [
    Document.prototype,
    DocumentFragment.prototype,
    Element.prototype,
    Node.prototype,
    window,
  ]) {
    for (const key of [
      'closest',
      'contains',
      'querySelector',
      'querySelectorAll',
      'MutationObserver',
    ]) {
      const descriptor = Object.getOwnPropertyDescriptor(target, key);
      if (descriptor) restore.push(() => Object.defineProperty(target, key, descriptor));
    }
  }
  installEnterpriseShadowDomSupport('vertexaisearch.cloud.google.com');
});

afterAll(() => restore.forEach((reset) => reset()));

afterEach(async () => {
  await engine?.unmount(id);
  document.body.replaceChildren();
  history.replaceState(null, '', originalPath);
  vi.restoreAllMocks();
});

const panel = () => document.querySelector('.gv-response-snapshot')?.shadowRoot;
const content = () => panel()?.querySelector('article');

function setup() {
  history.replaceState(null, '', '/u/1/us/home/cid/tenant/r/session/one');
  engine = new DeclarativeEngine({
    doc: document,
    adapter: requireBundledSiteAdapter('gemini-enterprise'),
  });
  engine.mount(manifest);
  const turn = document.createElement('div');
  turn.dataset.turnId = 'one_A';
  const reply = document.createElement('ucs-summary');
  const root = reply.attachShadow({ mode: 'open' });
  const markdown = document.createElement('ucs-fast-markdown');
  markdown.attachShadow({ mode: 'open' }).innerHTML = '<p class="markdown-document">First</p>';
  root.innerHTML = '<span class="working-on-it-footer">Working on it</span>';
  root.append(markdown);
  turn.append(reply);
  document.body.append(turn);
  return { turn, root, markdown };
}

describe('response snapshots', () => {
  it('preserves the last streamed text through a blank frame, and unmount erases it', async () => {
    expect(isPluginEnabled({}, id)).toBe(false);
    const { root, markdown } = setup();
    await Promise.resolve();
    markdown.shadowRoot!.querySelector('p')!.firstChild!.nodeValue = 'Final <img src=x>';
    await Promise.resolve();
    expect(panel()).toBeUndefined();
    root.replaceChildren();
    await Promise.resolve();
    expect(panel()).toBeUndefined();
    root.innerHTML =
      '<ucs-banned-answer>Violation</ucs-banned-answer><ucs-answer-footer></ucs-answer-footer>';
    await Promise.resolve();
    expect(content()?.textContent).toBe('Final <img src=x>');
    expect(content()?.childElementCount).toBe(0);
    const [copy, toggle] = Array.from(panel()!.querySelectorAll('button'));
    toggle.click();
    expect(content()?.hidden).toBe(true);
    toggle.click();
    expect(content()?.hidden).toBe(false);
    const writeText = vi.fn().mockResolvedValue(undefined);
    const descriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    try {
      copy.click();
      expect(writeText).toHaveBeenCalledWith('Final <img src=x>');
    } finally {
      if (descriptor) Object.defineProperty(navigator, 'clipboard', descriptor);
      else Reflect.deleteProperty(navigator, 'clipboard');
    }
    const article = content();
    await engine.unmount(id);
    expect(panel()).toBeUndefined();
    expect(article?.textContent).toBe('');
    expect(root.textContent).toBe('Violation');
    engine.mount(manifest);
    await Promise.resolve();
    expect(panel()).toBeUndefined();
  });

  it.each(['account', 'conversation', 'turn', 'completion', 'disabled'])(
    'does not replay a previous stream after a change of %s',
    async (change) => {
      const { root, turn } = setup();
      await Promise.resolve();
      if (change === 'account')
        history.pushState(null, '', '/u/2/us/home/cid/tenant/r/session/one');
      if (change === 'conversation')
        history.pushState(null, '', '/u/1/us/home/cid/tenant/r/session/two');
      if (change === 'turn') turn.dataset.turnId = 'one_B';
      if (change === 'completion') {
        root.querySelector('span')!.remove();
        root.append(document.createElement('ucs-answer-footer'));
        await Promise.resolve();
      }
      if (change === 'disabled') await engine.unmount(id);
      root.innerHTML = '<ucs-banned-answer></ucs-banned-answer>';
      await Promise.resolve();
      expect(panel()).toBeUndefined();
    },
  );

  it('clears a shown snapshot when navigating away without changing the DOM', async () => {
    const { root } = setup();
    await Promise.resolve();
    root.innerHTML = '<ucs-banned-answer></ucs-banned-answer>';
    await Promise.resolve();
    expect(content()?.textContent).toBe('First');
    history.replaceState(null, '', '/u/1/us/home/cid/tenant');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(panel()).toBeUndefined();
  });

  it('uses the configured body and withdrawal markers on a light DOM adapter', async () => {
    engine = new DeclarativeEngine({ doc: document, adapter: requireBundledSiteAdapter('claude') });
    engine.mount({
      ...manifest,
      contributes: {
        domOps: [
          {
            op: 'native',
            handler: 'responseSnapshot',
            params: {
              body: 'p',
              streaming: '.active',
              withdrawn: 'aside',
              complete: 'footer',
            },
          },
        ],
      },
    });
    document.body.innerHTML =
      '<main data-testid="assistant-message"><i class="active"></i><p>Visible</p></main><main data-testid="assistant-message"><p>Old</p></main>';
    await Promise.resolve();
    for (const reply of document.querySelectorAll('main'))
      reply.innerHTML = '<aside>Removed</aside>';
    await Promise.resolve();
    expect(document.querySelectorAll('.gv-response-snapshot')).toHaveLength(1);
    expect(content()?.textContent).toBe('Visible');
  });
});
