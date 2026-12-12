/**
 * Expand-all / collapse-all controls of the `codeCollapse` primitive: one
 * small bar right before the first collapsible block in document order, shown
 * once a page has two or more, including host-owned blocks.
 */
import { isCollapsed } from '@/pages/content/codeBlockCollapse/toggle';
import { getTranslationSync } from '@/utils/i18n';

import { PANEL_CLASS } from '../codeBlockDiagramStyles';
import { DIAGRAM_OWNER_ATTR } from '../diagramExportRegistry';
import { createCollapseAllIcon, createExpandAllIcon } from './icons';
import type messages from './messages/en.json';

declare module '@/utils/translations' {
  interface PrimitiveMessages {
    codeCollapse: typeof messages;
  }
}

export const COLLAPSE_ALL_CLASS = 'gv-code-collapse-all';

export interface CollapseAllBar {
  /** Returns the mounted bar so its shadow root can receive the controls' stylesheet. */
  sync(
    blocks: readonly HTMLElement[],
    native: readonly { host: HTMLElement; collapsed: boolean }[],
  ): HTMLElement | null;
  relabel(): void;
  remove(): void;
}

// A plain block and a host-owned block can come from separate renderer trees.
// Compare their shadow hosts in the nearest shared tree in that case.
function shadowPath(element: Element): Element[] {
  const path = [element];
  let root = element.getRootNode();
  while (root instanceof ShadowRoot) {
    path.unshift(root.host);
    root = root.host.getRootNode();
  }
  return path;
}

function firstInDocument(blocks: readonly HTMLElement[]): HTMLElement {
  return blocks.reduce((first, block) => {
    let order = first.compareDocumentPosition(block);
    if (order & Node.DOCUMENT_POSITION_DISCONNECTED) {
      const left = shadowPath(first);
      const right = shadowPath(block);
      const index = left.findIndex((node, i) => node !== right[i]);
      if (index < 0 || !right[index]) return first;
      order = left[index].compareDocumentPosition(right[index]);
    }
    return order & Node.DOCUMENT_POSITION_PRECEDING ? block : first;
  });
}

export function createCollapseAllBar(
  doc: Document,
  setAll: (collapse: boolean, event: MouseEvent) => void,
): CollapseAllBar {
  const bar = doc.createElement('div');
  bar.className = COLLAPSE_ALL_CLASS;
  bar.dataset.gvComponent = 'code-collapse-all';
  const button = (icon: SVGSVGElement, collapse: boolean): HTMLButtonElement => {
    const element = doc.createElement('button');
    element.type = 'button';
    element.append(icon);
    element.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      setAll(collapse, event);
    });
    bar.append(element);
    return element;
  };
  const expandAll = button(createExpandAllIcon(), false);
  const collapseAll = button(createCollapseAllIcon(), true);

  const relabel = (): void => {
    for (const [element, key] of [
      [expandAll, 'codeBlockExpandAll'],
      [collapseAll, 'codeBlockCollapseAll'],
    ] as const) {
      const label = getTranslationSync(key);
      element.title = label;
      element.setAttribute('aria-label', label);
    }
  };
  relabel();

  return {
    sync(managed, native) {
      const blocks = [...managed, ...native.map(({ host }) => host)];
      if (blocks.length < 2) {
        bar.remove();
        return null;
      }
      const first = firstInDocument(blocks);
      // Breaking the panel/source pair forces a redraw and moves the bar again on every scan.
      const panel = first.previousElementSibling;
      const anchor =
        first.hasAttribute(DIAGRAM_OWNER_ATTR) && panel?.classList.contains(PANEL_CLASS)
          ? panel
          : first;
      if (bar.nextElementSibling !== anchor) anchor.before(bar);
      const collapsed =
        managed.filter(isCollapsed).length + native.filter((b) => b.collapsed).length;
      expandAll.disabled = collapsed === 0;
      collapseAll.disabled = collapsed === blocks.length;
      return bar;
    },
    relabel,
    remove: () => bar.remove(),
  };
}
