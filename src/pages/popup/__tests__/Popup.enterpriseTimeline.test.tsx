import { act } from 'react';

import { expect, it } from 'vitest';

import { StorageKeys } from '@/core/types/common';

import {
  container,
  en,
  extensionApi,
  local,
  mount,
  openRailOptions,
  sync,
  unmount,
} from './popupHarness';

const id = 'voyager.gemini-enterprise-timeline';
const show = async () => {
  await mount();
  await openRailOptions('Gemini Enterprise · Timeline');
};
const toggle = (selector: string) => {
  const input = container.querySelector<HTMLInputElement>(selector);
  expect(input, selector).toBeTruthy();
  expect(input!.closest('[hidden]'), selector).toBeNull();
  return input!;
};
const choice = (name: string) => {
  const buttons = [...container.querySelectorAll('button')].filter(
    (button) => button.textContent === name && !button.closest('[hidden]'),
  );
  expect(buttons, name).toHaveLength(1);
  return buttons[0];
};

it('edits one Enterprise rail, preserving its old style until levels require dots', async () => {
  extensionApi.tabs.query.mockResolvedValue([
    { id: 10, url: 'https://vertexaisearch.cloud.google.com/u/1/us/home/cid/demo/r/session/abc' },
  ]);
  local[StorageKeys.PLUGINS_STATE] = {
    [id]: { enabled: true, installedAt: 1, settings: { timelineStyle: 'ruler' } },
  };
  sync[StorageKeys.TIMELINE_STYLE] = 'compact';
  await show();
  expect(toggle('#draggable-timeline').checked).toBe(true);
  expect(toggle('#hide-container').disabled).toBe(true);
  await act(async () => toggle('#marker-level-enabled').click());
  expect(choice(en.timelineStyleCompact).disabled).toBe(true);
  for (const selector of ['#draggable-timeline', '#hide-container', '#timeline-preview-pinned']) {
    await act(async () => toggle(selector).click());
  }
  await act(async () => choice(en.jump).click());
  expect(local[StorageKeys.PLUGINS_STATE]).toMatchObject({
    [id]: {
      enabled: true,
      installedAt: 1,
      settings: {
        timelineStyle: 'dots',
        compactView: false,
        markerLevel: true,
        draggable: false,
        hideContainer: true,
        previewPinned: true,
        scrollMode: 'jump',
      },
    },
  });
  expect(sync[StorageKeys.TIMELINE_STYLE]).toBe('compact');
  expect(sync).not.toHaveProperty('geminiTimelineMarkerLevel');
  await unmount();
  await show();
  expect(toggle('#timeline-preview-pinned').checked).toBe(true);
  expect(toggle('#draggable-timeline').checked).toBe(false);
  expect(toggle('#hide-container').checked).toBe(true);
  expect(toggle('#marker-level-enabled').checked).toBe(true);
});
