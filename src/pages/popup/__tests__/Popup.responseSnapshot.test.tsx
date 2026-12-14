import { act } from 'react';

import { expect, it } from 'vitest';

import { StorageKeys } from '@/core/types/common';

import { extensionApi, local, mount, unmount } from './popupHarness';
import { grant, pluginSwitch } from './siteAccessHarness';

it('keeps the Enterprise snapshot switch off by default and remembers an explicit choice', async () => {
  extensionApi.tabs.query.mockResolvedValue([
    { id: 10, url: 'https://vertexaisearch.cloud.google.com/u/1/us/home/cid/demo/r/session/abc' },
  ]);
  grant('https://vertexaisearch.cloud.google.com/*');
  const toggle = () => pluginSwitch('Gemini Enterprise · Preserve retracted responses');
  await mount();
  expect(toggle().checked).toBe(false);
  await act(async () => toggle().click());
  expect(local[StorageKeys.PLUGINS_STATE]).toMatchObject({
    'voyager.gemini-enterprise-response-snapshot': { enabled: true },
  });
  await unmount();
  await mount();
  expect(toggle().checked).toBe(true);
  await act(async () => toggle().click());
  expect(toggle().checked).toBe(false);
});
