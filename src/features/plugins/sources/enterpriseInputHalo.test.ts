// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/demo" }
import { expect, it } from 'vitest';

import { installEnterpriseShadowDomSupport } from '@/pages/content/enterpriseShadowDom';

import { requireBundledSiteAdapter } from '../catalog/sites';
import { DeclarativeEngine } from '../runtime/declarativeEngine';
import { BundledCatalogPluginSource } from './BundledCatalogPluginSource';

it('hides only the empty decorative glow beside the landing composer, then restores native styles', async () => {
  installEnterpriseShadowDomSupport();
  const adapter = requireBundledSiteAdapter('gemini-enterprise');
  const plugin = (await new BundledCatalogPluginSource().list()).find(
    (entry) => entry.id === 'voyager.gemini-enterprise-hide-input-halo',
  );
  if (!plugin) throw new Error('Missing Enterprise input halo plugin');
  const engine = new DeclarativeEngine({ doc: document, adapter });
  const root = document.body
    .appendChild(document.createElement('ucs-chat-landing'))
    .attachShadow({ mode: 'open' });
  root.innerHTML = `
    <div class="search-bar-wrapper">
      <div class="search-bar-glow" style="display:grid"></div>
      <ucs-search-bar><button>Send</button></ucs-search-bar>
    </div>
    <div class="search-bar-wrapper"><div class="search-bar-glow"></div></div>
    <div class="search-bar-wrapper"><div class="search-bar-glow"><button>Action</button></div><ucs-search-bar></ucs-search-bar></div>
  `;
  const [glow, other, action] = root.querySelectorAll<HTMLElement>('.search-bar-glow');
  const replacement = glow.cloneNode() as HTMLElement;
  try {
    engine.mount(plugin, {});
    expect(glow.style.display).toBe('none');
    expect(other.style.display).toBe('');
    expect(action.style.display).toBe('');
    expect(root.querySelector('ucs-search-bar')?.getAttribute('style')).toBeNull();
    glow.replaceWith(replacement);
    await expect.poll(() => replacement.style.display).toBe('none');
    await engine.unmount(plugin.id);
    expect(replacement.style.display).toBe('grid');
    expect(glow.style.display).toBe('grid');
  } finally {
    await engine.unmountAll();
    root.host.remove();
  }
});
