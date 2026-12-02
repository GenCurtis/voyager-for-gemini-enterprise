// @vitest-environment-options {"url":"https://vertexaisearch.cloud.google.com/"}
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { StorageKeys } from '@/core/types/common';

import { startEnterpriseDefaultModel } from '../enterpriseDefaultModel';

const home = '/u/1/us/home/cid/test-org';
const key = StorageKeys.ENTERPRISE_DEFAULT_MODEL_PREFIX + home;
const local: { get: (key: string) => Promise<Record<string, unknown>> } = chrome.storage.local;
const tick = () => vi.advanceTimersByTimeAsync(45);
let stop: () => void;
let picker: HTMLElement;
let row: HTMLElement;
let selected: ReturnType<typeof vi.fn<() => void>>;
beforeEach(() => {
  vi.useFakeTimers();
  history.replaceState({}, '', home);
  picker = document.createElement('ucs-model-selector');
  picker.attachShadow({ mode: 'open' }).innerHTML =
    '<md-menu class="model-selector-menu"><md-menu-item><div slot="headline">Tenant model</div></md-menu-item></md-menu>';
  row = picker.shadowRoot!.querySelector('md-menu-item')!;
  selected = vi.fn<() => void>();
  row.addEventListener('click', selected);
  document.body.append(picker);
});
afterEach(() => {
  stop?.();
  picker.remove();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('applies a saved model once per visit to home, respecting manual switches and existing sessions', async () => {
  vi.spyOn(local, 'get').mockResolvedValue({ [key]: 'Tenant model' });
  history.replaceState({}, '', home + '/r/session/123');
  stop = startEnterpriseDefaultModel();
  await tick();
  expect(selected).not.toHaveBeenCalled();
  history.replaceState({}, '', home);
  window.dispatchEvent(new PopStateEvent('popstate'));
  await tick();
  expect(selected).toHaveBeenCalledTimes(1);
  row.append(document.createElement('span'));
  await tick();
  expect(selected).toHaveBeenCalledTimes(1);
  const star = row.querySelector('button')!;
  expect(star.getAttribute('aria-pressed')).toBe('true');
  const remove = vi.spyOn(chrome.storage.local, 'remove').mockResolvedValue();
  star.click();
  expect(remove).toHaveBeenCalledWith(key);
  expect(selected).toHaveBeenCalledTimes(1);
  stop();
  expect(row.querySelector('button')).toBeNull();
});

it('ignores a late preference read from a previous account and stores stars under the new scope', async () => {
  let finish!: (items: Record<string, string>) => void;
  vi.spyOn(local, 'get')
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValue({});
  stop = startEnterpriseDefaultModel();
  await tick();
  const other = home.replace('/u/1/', '/u/2/');
  history.replaceState({}, '', other);
  window.dispatchEvent(new PopStateEvent('popstate'));
  await tick();
  finish({ [key]: 'Tenant model' });
  await tick();
  expect(selected).not.toHaveBeenCalled();
  const save = vi.spyOn(chrome.storage.local, 'set').mockResolvedValue();
  row.querySelector('button')!.click();
  expect(save).toHaveBeenCalledWith({
    [StorageKeys.ENTERPRISE_DEFAULT_MODEL_PREFIX + other]: 'Tenant model',
  });
  expect(selected).not.toHaveBeenCalled();
});
