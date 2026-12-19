import { describe, expect, it, vi } from 'vitest';

import { setupModelLockerTests } from './modelLockerHarness';
import {
  buildModelMenu,
  buildThinkingMenu,
  mountComposer,
  mountTrigger,
  startRuntime,
  syncSet,
  useSyncStore,
} from './runtimeTestHarness';

describe('default model runtime lifecycle', () => {
  setupModelLockerTests();

  it('does not click a model or write the default when the runtime stops while waiting for the model menu', async () => {
    // Unselected: the pick would click the row. Selected: it would close the
    // menu and learn the pill label into storage.
    for (const selected of [false, true]) {
      document.body.innerHTML = '';
      useSyncStore({ gvDefaultModel: { id: 'flash-38', name: '3.8 Flash' } });
      history.replaceState({}, '', '/app');
      const trigger = mountTrigger('Flash');
      const runtime = await startRuntime();
      await runtime.started;

      await vi.advanceTimersByTimeAsync(1000);
      expect(trigger.click).toHaveBeenCalledTimes(1);
      runtime.stop();

      syncSet().mockClear();
      const bodyClick = vi.spyOn(document.body, 'click');
      const { panel, items } = buildModelMenu([{ name: '3.8 Flash', id: 'flash-38', selected }]);
      document.body.appendChild(panel);
      await vi.advanceTimersByTimeAsync(3000);

      expect(items[0].click).not.toHaveBeenCalled();
      expect(bodyClick).not.toHaveBeenCalled();
      expect(syncSet()).not.toHaveBeenCalled();
      bodyClick.mockRestore();
    }
  });

  it('does not open the thinking submenu or write the level when the runtime stops while waiting for it', async () => {
    for (const stopPoint of ['model menu', 'thinking submenu'] as const) {
      document.body.innerHTML = '';
      useSyncStore({ gvDefaultThinkingLevel: { index: 1, label: 'Extended' } });
      history.replaceState({}, '', '/app');
      const trigger = mountTrigger('Flash');
      const menu = buildThinkingMenu();
      if (stopPoint === 'thinking submenu') document.body.appendChild(menu.mainPane);
      const runtime = await startRuntime();
      await runtime.started;

      await vi.advanceTimersByTimeAsync(1000);
      expect(trigger.click).toHaveBeenCalledTimes(1);
      expect(menu.rowClick).toHaveBeenCalledTimes(stopPoint === 'thinking submenu' ? 1 : 0);
      runtime.stop();

      syncSet().mockClear();
      const bodyClick = vi.spyOn(document.body, 'click');
      if (stopPoint === 'model menu') document.body.appendChild(menu.mainPane);
      document.body.appendChild(menu.submenuPane);
      await vi.advanceTimersByTimeAsync(3000);

      expect(menu.rowClick).toHaveBeenCalledTimes(stopPoint === 'thinking submenu' ? 1 : 0);
      expect(menu.extendedClick).not.toHaveBeenCalled();
      expect(menu.standardClick).not.toHaveBeenCalled();
      expect(bodyClick).not.toHaveBeenCalled();
      expect(syncSet()).not.toHaveBeenCalled();
      bodyClick.mockRestore();
    }
  });

  it('does not focus the composer when the runtime stops inside the refocus delay', async () => {
    useSyncStore({ gvDefaultModel: { id: 'pro-id', name: 'Pro' } });
    history.replaceState({}, '', '/app');
    mountTrigger('Flash');
    const { panel, items } = buildModelMenu([{ name: 'Pro', id: 'pro-id' }]);
    document.body.appendChild(panel);
    const { focus } = mountComposer();
    const runtime = await startRuntime();
    await runtime.started;

    await vi.advanceTimersByTimeAsync(1000);
    expect(items[0].click).toHaveBeenCalledTimes(1);
    runtime.stop();
    await vi.advanceTimersByTimeAsync(1000);

    expect(focus).not.toHaveBeenCalled();
  });

  it('does not focus the next page composer when the route changes inside the refocus delay', async () => {
    useSyncStore({ gvDefaultModel: { id: 'pro-id', name: 'Pro' } });
    history.replaceState({}, '', '/app');
    mountTrigger('Flash');
    const { panel, items } = buildModelMenu([{ name: 'Pro', id: 'pro-id' }]);
    document.body.appendChild(panel);
    const { focus } = mountComposer();
    const runtime = await startRuntime();
    await runtime.started;

    await vi.advanceTimersByTimeAsync(1000);
    expect(items[0].click).toHaveBeenCalledTimes(1);
    // The user opens a conversation before the 120ms refocus fires.
    history.pushState({}, '', '/app/0123456789abcdef');
    await vi.advanceTimersByTimeAsync(1000);
    runtime.stop();

    expect(focus).not.toHaveBeenCalled();
  });

  it('keeps the lock loop of a newer chat running when an older pick finishes its label write late', async () => {
    const storage = useSyncStore({ gvDefaultModel: { id: 'flash-38', name: '3.8 Flash' } });
    // Writes wait until released, as a slow sync write would.
    const parkedWrites: Array<() => void> = [];
    syncSet().mockImplementation((items: Record<string, unknown>, callback?: () => void) => {
      parkedWrites.push(() => {
        Object.assign(storage.store, items);
        callback?.();
      });
    });
    history.replaceState({}, '', '/app');
    const trigger = mountTrigger('Flash');
    // Already on the starred model: the pick closes the menu and learns the pill label.
    const { panel } = buildModelMenu([{ name: '3.8 Flash', id: 'flash-38', selected: true }]);
    document.body.appendChild(panel);
    const runtime = await startRuntime();
    await runtime.started;

    await vi.advanceTimersByTimeAsync(1000);
    expect(trigger.click).toHaveBeenCalledTimes(1);
    expect(parkedWrites).toHaveLength(1);

    // Another new chat starts its own lock loop while that write is in flight.
    history.pushState({}, '', '/u/1/app');
    await vi.advanceTimersByTimeAsync(600);
    for (const write of parkedWrites.splice(0)) write();
    await vi.advanceTimersByTimeAsync(0);
    trigger.click.mockClear();

    await vi.advanceTimersByTimeAsync(1000);
    runtime.stop();
    expect(trigger.click).toHaveBeenCalledTimes(1);
  });

  it('reports a pick cancelled when its lock loop ended during the label write', async () => {
    const storage = useSyncStore({ gvDefaultModel: { id: 'flash-38', name: '3.8 Flash' } });
    const parkedWrites: Array<() => void> = [];
    syncSet().mockImplementation((items: Record<string, unknown>, callback?: () => void) => {
      parkedWrites.push(() => {
        Object.assign(storage.store, items);
        callback?.();
      });
    });
    mountTrigger('Flash');
    const { panel } = buildModelMenu([{ name: '3.8 Flash', id: 'flash-38', selected: true }]);
    document.body.appendChild(panel);
    const { DefaultModelPreferences } = await import('../preferences');
    const { ModelPicker } = await import('../modelPicker');
    const preferences = new DefaultModelPreferences();
    await preferences.reloadDefaults();
    let current = true;
    const stop = vi.fn();

    const picked = new ModelPicker(preferences).selectModel(preferences.model!, {
      isCurrent: () => current,
      shouldYield: () => false,
      stop,
      failed: vi.fn(),
      resetFailures: vi.fn(),
      focusInput: vi.fn(),
    });
    await vi.advanceTimersByTimeAsync(100);
    expect(parkedWrites).toHaveLength(1);
    current = false;
    for (const write of parkedWrites.splice(0)) write();

    await expect(picked).resolves.toBe('cancelled');
  });

  it('ignores a pick result that arrives after a newer chat started its own lock loop', async () => {
    useSyncStore({ gvDefaultModel: { id: 'pro-id', name: 'Pro' } });
    history.replaceState({}, '', '/app');
    mountTrigger('Flash');
    const { DefaultModelPreferences } = await import('../preferences');
    const { ModelPicker } = await import('../modelPicker');
    const { DefaultModelAutoApply } = await import('../autoApply');
    const { createToaster } = await import('@/core/ui/toast/toaster');
    const preferences = new DefaultModelPreferences();
    const picker = new ModelPicker(preferences);
    // A pick that answers whenever the test says so.
    const answers: Array<(result: 'already-selected' | 'switched') => void> = [];
    const selectModel = vi
      .spyOn(picker, 'selectModel')
      .mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    const toaster = createToaster();
    const autoApply = new DefaultModelAutoApply(preferences, picker, toaster);
    autoApply.start();

    await vi.advanceTimersByTimeAsync(1000);
    expect(selectModel).toHaveBeenCalledTimes(1);
    history.pushState({}, '', '/u/1/app');
    await vi.advanceTimersByTimeAsync(1600);
    expect(selectModel).toHaveBeenCalledTimes(2);

    answers[0]('already-selected');
    // The newer loop ticks again only once its own pick settles; ticks never overlap.
    answers[1]('switched');
    await vi.advanceTimersByTimeAsync(1000);
    autoApply.stop();
    toaster.destroy();
    expect(selectModel).toHaveBeenCalledTimes(3);
  });
});
