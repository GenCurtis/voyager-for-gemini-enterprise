import { expect } from 'vitest';

export function query<T extends Element = HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  expect(element, selector).not.toBeNull();
  return element!;
}

export function mountList(): HTMLElement {
  document.body.innerHTML = `
    <div class="gv-folder-list">
      <div data-folder-id="parent">
        <div class="gv-folder-item-header"><span class="gv-folder-name">Original</span></div>
        <div class="gv-folder-content"><div class="existing-conversation"></div></div>
      </div>
    </div>`;
  return query('.gv-folder-list');
}

export const clickAt = () => new MouseEvent('click', { clientX: 30, clientY: 45 });
