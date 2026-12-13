import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

import { requireBundledSiteAdapter } from '../catalog/sites';
import { FEATURE_OWNERS } from '../sites/featureOwners';
import { patternWithinAny } from '../sites/matchPattern';
import { BuiltinPluginSource } from './BuiltinPluginSource';
import { BundledCatalogPluginSource } from './BundledCatalogPluginSource';

it('accounts for every Gemini owner and checks claimed Enterprise plugin registrations', async () => {
  const audit = readFileSync('.github/docs/enterprise/CHROMIUM.md', 'utf8');
  const rows = [...audit.matchAll(/^\|\s*`(\w+)`\s*\|\s*([^|]+)\|/gm)];
  const upstream = FEATURE_OWNERS.filter(({ site }) => site === 'gemini');
  expect(rows.map(([, feature]) => feature).sort()).toEqual(
    upstream.map(({ feature }) => feature).sort(),
  );

  const site = requireBundledSiteAdapter('gemini-enterprise');
  const plugins = [
    ...(await new BundledCatalogPluginSource().list()),
    ...(await new BuiltinPluginSource().list()),
  ];
  const ids = new Set(
    plugins
      .filter((plugin) =>
        site.matches.every((pattern) => patternWithinAny(pattern, plugin.matches)),
      )
      .map(({ id }) => id),
  );
  for (const { feature, officialPluginId } of upstream) {
    const status = rows.find(([, key]) => key === feature)?.[2].trim();
    // Both Enterprise features mount as page services even when the timeline is disabled.
    if (feature === 'messageTimestamps') {
      expect(status).toMatch(/^(部分|已接入)$/);
      continue;
    }
    if (feature === 'defaultModel') {
      expect(status).toBe('原生');
      continue;
    }
    const suffix =
      feature === 'chatWidth' ? 'reading-width' : officialPluginId.replace(/^voyager\.gemini-/, '');
    const id = `voyager.${site.id}-${suffix}`;
    expect(status, id).toMatch(ids.has(id) ? /^(已接入|部分)$/ : /^(待移植|待核验|不适用)$/);
  }
});
