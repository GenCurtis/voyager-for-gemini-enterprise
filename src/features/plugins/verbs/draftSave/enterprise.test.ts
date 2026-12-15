import { expect, it } from 'vitest';

import { requireBundledSiteAdapter } from '../../catalog/sites';
import { draftKeyFor, opensDraftConversation } from './draftKey';

it('keeps Enterprise home and session drafts inside the original account, region and organization', () => {
  const site = requireBundledSiteAdapter('gemini-enterprise');
  const origin = 'https://vertexaisearch.cloud.google.com';
  const key = (path: string) => draftKeyFor(site, new URL(origin + path));
  const home = '/u/1/us/home/cid/alpha';
  const session = '/r/session/42';
  const original = key(home + session);
  expect(original).toBeTruthy();
  expect(key(home + session + '?hl=fr')).toBe(original);
  expect(opensDraftConversation(key(home), original)).toBe(true);
  for (const other of [
    '/u/0/us/home/cid/alpha',
    '/u/1/eu/home/cid/alpha',
    '/u/1/us/home/cid/beta',
  ]) {
    expect(key(other)).not.toBe(key(home));
    expect(key(other + session)).not.toBe(original);
    expect(opensDraftConversation(key(home), key(other + session))).toBe(false);
  }
  expect(key('/u/1/us/home')).toBeNull();
  expect(key(home + '/settings')).toBeNull();
});
