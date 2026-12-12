// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/demo" }
import { expect, it } from 'vitest';

import { installEnterpriseShadowDomSupport } from '@/pages/content/enterpriseShadowDom';

import { requireBundledSiteAdapter } from '../catalog/sites';
import { DeclarativeEngine } from '../runtime/declarativeEngine';
import { BundledCatalogPluginSource } from './BundledCatalogPluginSource';

it('changes only the native sidebar variable, including after a shell remount, and restores it on disable', async () => {
  installEnterpriseShadowDomSupport();
  const adapter = requireBundledSiteAdapter('gemini-enterprise');
  const plugin = (await new BundledCatalogPluginSource().list()).find(
    (entry) => entry.id === 'voyager.gemini-enterprise-sidebar-width',
  );
  if (!plugin) throw new Error('Missing Enterprise sidebar width');
  const engine = new DeclarativeEngine({ doc: document, adapter });
  const root = document.body
    .appendChild(document.createElement('ucs-standalone-app'))
    .attachShadow({ mode: 'open' });
  const nav = root.appendChild(document.createElement('ucs-nav-panel'));
  const width = '--ucs-nav-panel-width';
  nav.style.setProperty(width, '288px');
  const newer = document.createElement('ucs-nav-panel');
  try {
    engine.mount(plugin, { widthPx: 312 });
    expect(nav.style.getPropertyValue(width)).toBe('312px');
    engine.updateSettings(plugin.id, { widthPx: 345 });
    expect(nav.style.getPropertyValue(width)).toBe('345px');
    nav.replaceWith(newer);
    await expect.poll(() => newer.style.getPropertyValue(width)).toBe('345px');
    expect(document.body.style.getPropertyValue(width)).toBe('');
    await engine.unmount(plugin.id);
    expect(newer.style.getPropertyValue(width)).toBe('');
    expect(nav.style.getPropertyValue(width)).toBe('288px');
  } finally {
    await engine.unmountAll();
    root.host.remove();
  }
});
