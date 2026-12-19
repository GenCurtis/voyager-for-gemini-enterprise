import { vi } from 'vitest';

type StorageCallback = (items: Record<string, unknown>) => void;
type Spy = ReturnType<typeof vi.fn>;

export const syncGet = () => chrome.storage.sync.get as unknown as Spy;
export const syncSet = () => chrome.storage.sync.set as unknown as Spy;
export const syncRemove = () => chrome.storage.sync.remove as unknown as Spy;

/**
 * An in-memory sync area. `holdFrom(n)` parks every read after the first `n`
 * until `release()`, to stop a run in the middle of its storage reads.
 */
export function useSyncStore(initial: Record<string, unknown>) {
  const store: Record<string, unknown> = { ...initial };
  const parked: Array<() => void> = [];
  let served = 0;
  let holdAfter = Number.POSITIVE_INFINITY;
  syncGet().mockImplementation((keys: string[], callback: StorageCallback) => {
    const answer = () =>
      callback(Object.fromEntries(keys.filter((key) => key in store).map((k) => [k, store[k]])));
    if (served >= holdAfter) {
      parked.push(answer);
      return;
    }
    served += 1;
    answer();
  });
  syncSet().mockImplementation((items: Record<string, unknown>, callback?: () => void) => {
    Object.assign(store, items);
    callback?.();
  });
  syncRemove().mockImplementation((key: string | string[], callback?: () => void) => {
    for (const k of Array.isArray(key) ? key : [key]) delete store[k];
    callback?.();
  });
  return {
    store,
    holdFrom(reads: number) {
      holdAfter = served + reads;
    },
    release() {
      holdAfter = Number.POSITIVE_INFINITY;
      for (const answer of parked.splice(0)) answer();
    },
  };
}

export async function startRuntime() {
  const { startDefaultModelRuntime } = await import('../runtime');
  const controller = new AbortController();
  const started = startDefaultModelRuntime({ signal: controller.signal });
  return { started, stop: () => controller.abort() };
}

export function mountTrigger(pill = 'Flash') {
  const trigger = document.createElement('button');
  trigger.setAttribute('data-test-id', 'bard-mode-menu-button');
  trigger.textContent = pill;
  const click = vi.spyOn(trigger, 'click').mockImplementation(() => {});
  document.body.appendChild(trigger);
  return { trigger, click };
}

/** The classic model menu: one row per model. */
export function buildModelMenu(rows: Array<{ name: string; id: string; selected?: boolean }>) {
  const panel = document.createElement('div');
  panel.className = 'mat-mdc-menu-panel gds-mode-switch-menu';
  panel.setAttribute('role', 'menu');
  const items = rows.map(({ name, id, selected }) => {
    const item = document.createElement('button');
    item.setAttribute('role', 'menuitemradio');
    item.setAttribute('data-mode-id', id);
    if (selected) item.setAttribute('aria-checked', 'true');
    item.innerHTML = `<div class="title-and-description"><div class="mode-title">${name}</div></div>`;
    panel.appendChild(item);
    return { item, click: vi.spyOn(item, 'click').mockImplementation(() => {}) };
  });
  return { panel, items };
}

/** The 2026 overlay layout, where a star needs a `.gv-title-wrapper` around the label. */
export function buildOverlayMenu() {
  const pane = document.createElement('div');
  pane.className = 'cdk-overlay-pane';
  const item = document.createElement('gem-menu-item');
  item.setAttribute('role', 'menuitem');
  item.setAttribute('data-mode-id', 'pro-id');
  item.innerHTML =
    '<gem-menu-item-content><div class="label-container"><span class="label">Pro</span></div></gem-menu-item-content>';
  pane.appendChild(item);
  return { pane, item };
}

export function mountComposer() {
  const main = document.createElement('main');
  const richTextarea = document.createElement('rich-textarea');
  const input = document.createElement('div');
  input.setAttribute('contenteditable', 'true');
  input.setAttribute('role', 'textbox');
  richTextarea.appendChild(input);
  main.appendChild(richTextarea);
  document.body.appendChild(main);
  return { focus: vi.spyOn(input, 'focus').mockImplementation(() => {}) };
}

export function buildThinkingMenu() {
  const mainPane = document.createElement('div');
  mainPane.className = 'cdk-overlay-pane';
  const modelItem = document.createElement('gem-menu-item');
  modelItem.setAttribute('role', 'menuitem');
  modelItem.setAttribute('data-mode-id', '56fdd199312815e2');
  modelItem.innerHTML =
    '<gem-menu-item-content><div class="label-container"><span class="label">3 Flash</span></div></gem-menu-item-content>';
  const thinkingRow = document.createElement('gem-menu-item');
  thinkingRow.setAttribute('role', 'menuitem');
  thinkingRow.setAttribute('value', 'thinking_level');
  thinkingRow.setAttribute('aria-haspopup', 'true');
  thinkingRow.setAttribute('aria-controls', 'ng-menu-thinking-stop');
  thinkingRow.innerHTML =
    '<gem-menu-item-content><div class="label-container"><span class="label">Thinking level</span></div></gem-menu-item-content>';
  const rowClick = vi.spyOn(thinkingRow, 'click').mockImplementation(() => {});
  mainPane.append(modelItem, thinkingRow);

  const submenuPane = document.createElement('div');
  submenuPane.className = 'cdk-overlay-pane';
  const submenuList = document.createElement('div');
  submenuList.id = 'ng-menu-thinking-stop';
  const level = (label: string, selected: boolean) => {
    const item = document.createElement('gem-menu-item');
    item.setAttribute('role', 'menuitem');
    if (selected) item.classList.add('selected');
    item.innerHTML = `<gem-menu-item-content><div class="label-container"><span class="label">${label}</span></div></gem-menu-item-content>`;
    submenuList.appendChild(item);
    return vi.spyOn(item, 'click').mockImplementation(() => {});
  };
  const standardClick = level('Standard', true);
  const extendedClick = level('Extended', false);
  submenuPane.appendChild(submenuList);
  return { mainPane, submenuPane, rowClick, standardClick, extendedClick };
}
