import { describe, expect, it, vi } from 'vitest';

import { toastDriver } from '@/tests/toastDriver';

import { setupModelLockerTests } from './modelLockerHarness';
import {
  buildModelMenu,
  buildOverlayMenu,
  mountTrigger,
  startRuntime,
  syncRemove,
  syncSet,
  useSyncStore,
} from './runtimeTestHarness';

describe('default model runtime stars and teardown', () => {
  setupModelLockerTests();

  it('starts no lock loop after the runtime stops during the preferences load', async () => {
    for (const readsBeforeStop of [0, 2]) {
      document.body.innerHTML = '';
      const storage = useSyncStore({ gvDefaultModel: { id: 'pro-id', name: 'Pro' } });
      history.replaceState({}, '', '/app');
      const trigger = mountTrigger('Flash');
      storage.holdFrom(readsBeforeStop);
      const runtime = await startRuntime();
      await vi.advanceTimersByTimeAsync(0);
      runtime.stop();
      storage.release();
      await runtime.started;

      await vi.advanceTimersByTimeAsync(5000);
      expect(trigger.click).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    }
  });

  it('stops retrying star injection after the runtime stops', async () => {
    useSyncStore({});
    history.replaceState({}, '', '/app/0123456789abcdef');
    const runtime = await startRuntime();
    await runtime.started;
    const { panel } = buildModelMenu([]);
    panel.innerHTML = '<div class="mode-title"></div>';
    document.body.appendChild(panel);
    await vi.advanceTimersByTimeAsync(120);

    runtime.stop();

    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('removes every star it injected on stop, including stars in a detached menu pane that comes back', async () => {
    useSyncStore({});
    history.replaceState({}, '', '/app/0123456789abcdef');
    const runtime = await startRuntime();
    await runtime.started;
    const open = buildModelMenu([{ name: 'Pro', id: 'pro-id' }]);
    const detached = buildModelMenu([{ name: 'Flash', id: 'flash-id' }]);
    document.body.append(open.panel, detached.panel);
    await vi.advanceTimersByTimeAsync(200);
    expect(document.querySelectorAll('.gv-default-star-btn')).toHaveLength(2);

    detached.panel.remove();
    runtime.stop();
    document.body.appendChild(detached.panel);
    await vi.advanceTimersByTimeAsync(200);

    expect(document.querySelectorAll('.gv-default-star-btn')).toHaveLength(0);
  });

  it('restores the model title markup it wrapped when the runtime stops', async () => {
    useSyncStore({});
    history.replaceState({}, '', '/app/0123456789abcdef');
    const runtime = await startRuntime();
    await runtime.started;
    const { pane, item } = buildOverlayMenu();
    const original = pane.innerHTML;
    document.body.appendChild(pane);
    await vi.advanceTimersByTimeAsync(200);
    expect(item.querySelector('.gv-title-wrapper .gv-default-star-btn')).not.toBeNull();

    runtime.stop();

    expect(pane.innerHTML).toBe(original);
  });

  it('leaves no hover or focus listener on host menu items after five on and off cycles', async () => {
    useSyncStore({});
    history.replaceState({}, '', '/app/0123456789abcdef');
    const { pane, item } = buildOverlayMenu();
    const added: Array<{ type: string; signal?: AbortSignal }> = [];
    const addEventListener = item.addEventListener.bind(item);
    item.addEventListener = ((
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions,
    ) => {
      added.push({ type, signal: typeof options === 'object' ? options.signal : undefined });
      addEventListener(type, listener, options);
    }) as typeof item.addEventListener;
    const hoverTypes = ['mouseenter', 'mouseleave', 'focusin', 'focusout'];
    const openHoverListeners = () =>
      added.filter(({ type, signal }) => hoverTypes.includes(type) && !signal?.aborted).length;

    for (let cycle = 0; cycle < 5; cycle += 1) {
      const runtime = await startRuntime();
      await runtime.started;
      document.body.appendChild(pane);
      await vi.advanceTimersByTimeAsync(200);
      expect(openHoverListeners()).toBe(4);
      pane.remove();
      runtime.stop();
    }

    expect(openHoverListeners()).toBe(0);
  });

  it('ignores a click on a star left from a stopped runtime without writing the default', async () => {
    useSyncStore({});
    history.replaceState({}, '', '/app/0123456789abcdef');
    const runtime = await startRuntime();
    await runtime.started;
    const { panel, items } = buildModelMenu([{ name: 'Pro', id: 'pro-id' }]);
    document.body.appendChild(panel);
    await vi.advanceTimersByTimeAsync(200);
    const star = items[0].item.querySelector<HTMLButtonElement>('.gv-default-star-btn')!;
    expect(star).not.toBeNull();

    runtime.stop();
    star.click();
    await vi.advanceTimersByTimeAsync(0);

    expect(syncSet()).not.toHaveBeenCalled();
    expect(syncRemove()).not.toHaveBeenCalled();
    expect(toastDriver.all()).toEqual([]);
  });

  it('keeps the starred default model and thinking level stored when the runtime stops', async () => {
    const stored = {
      gvDefaultModel: { id: 'pro-id', name: 'Pro' },
      gvDefaultThinkingLevel: { index: 1, label: 'Extended' },
    };
    const storage = useSyncStore(stored);
    history.replaceState({}, '', '/app/0123456789abcdef');
    const runtime = await startRuntime();
    await runtime.started;
    const { panel } = buildModelMenu([{ name: 'Pro', id: 'pro-id' }]);
    document.body.appendChild(panel);
    await vi.advanceTimersByTimeAsync(200);
    expect(panel.querySelector('.gv-default-star-btn.gv-is-default')).not.toBeNull();

    runtime.stop();
    await vi.advanceTimersByTimeAsync(1000);

    expect(storage.store).toEqual(stored);
  });

  it('starts the runtime again when it is turned off and on before the first start finished', async () => {
    const storage = useSyncStore({ gvDefaultModel: { id: 'pro-id', name: 'Pro' } });
    history.replaceState({}, '', '/app');
    const trigger = mountTrigger('Flash');
    storage.holdFrom(0);
    const first = await startRuntime();
    first.stop();
    const second = await startRuntime();
    storage.release();
    await Promise.all([first.started, second.started]);

    const { panel, items } = buildModelMenu([{ name: 'Pro', id: 'pro-id' }]);
    document.body.appendChild(panel);
    await vi.advanceTimersByTimeAsync(1000);

    expect(trigger.click).toHaveBeenCalledTimes(1);
    expect(items[0].click).toHaveBeenCalledTimes(1);
    expect(items[0].item.querySelectorAll('.gv-default-star-btn')).toHaveLength(1);
    second.stop();
  });

  it('scope teardown restores menu markup and prevents stars in a later pane', async () => {
    useSyncStore({});
    history.replaceState({}, '', '/app/0123456789abcdef');
    const { PluginScope } = await import('@/features/plugins/runtime/pluginScope');
    const { activateGeminiDefaultModel } = await import('../pluginHandler');
    const scope = new PluginScope();
    await activateGeminiDefaultModel(scope);
    const { pane, item } = buildOverlayMenu();
    const original = pane.innerHTML;
    document.body.appendChild(pane);
    await vi.advanceTimersByTimeAsync(200);
    expect(item.querySelector('.gv-default-star-btn')).not.toBeNull();
    await scope.dispose();

    expect(pane.innerHTML).toBe(original);
    expect(vi.getTimerCount()).toBe(0);
    const next = buildModelMenu([{ name: 'Flash', id: 'flash-id' }]);
    document.body.appendChild(next.panel);
    await vi.advanceTimersByTimeAsync(200);
    expect(document.querySelectorAll('.gv-default-star-btn')).toHaveLength(0);
  });
});
