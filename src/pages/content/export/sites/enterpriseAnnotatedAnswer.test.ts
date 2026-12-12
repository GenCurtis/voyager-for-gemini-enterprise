// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/demo/r/session/123" }
import { expect, it } from 'vitest';

import { ENTERPRISE_SITE_ID } from '@/core/services/enterpriseChatRoute';
import { requireBundledSiteAdapter } from '@/features/plugins/catalog/sites';

import { buildCatalogExportAdapter } from '../adapter/platform/catalog';
import { captureCatalogWindow } from './catalogMountedSnapshots';

it('keeps highlighted words and citation links while excluding the answer controls', () => {
  const site = requireBundledSiteAdapter(ENTERPRISE_SITE_ID);
  const root = document.createElement('div');
  root.innerHTML = '<div class="turn" data-turn-id="1"><ucs-summary></ucs-summary></div>';
  const dom = root.querySelector('ucs-summary')!.attachShadow({ mode: 'open' });
  dom.innerHTML =
    '<p>Plan <mark role="button" class="gv-highlight-mark" data-gv-highlight-id="a">a trip</mark> with <md-assist-chip href="https://transit.example/routes">Transit</md-assist-chip>.</p><span role="button">Feedback</span><button class="gv-rp-add-btn">Pack</button>';
  const [answer] = captureCatalogWindow(site, buildCatalogExportAdapter(site), root);
  expect(answer.text).toContain('Plan a trip with');
  expect(answer.text).toContain('https://transit.example/routes');
  expect(answer.text).not.toMatch(/Feedback|Pack/);
  expect(dom.querySelector('mark')?.textContent).toBe('a trip');
});
