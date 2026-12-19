import { compareComposedOrder } from '@/core/utils/composedOrder';
import { renderedUserLatexSource } from '@/core/utils/userLatexSource';
import {
  type ContentExtractor,
  type ExtractedContent,
  createContentExtractor,
} from '@/features/export/services/DOMContentExtractor';
import { stripExportArtifacts } from '@/features/export/services/exportDomPolicy';
import enterpriseSite from '@/features/plugins/catalog/sites/gemini-enterprise/site.json';
import type { SiteAdapter } from '@/features/plugins/types';
import {
  DIAGRAM_OWNER_ATTR,
  provideDiagramExport,
  readDiagramExport,
} from '@/features/plugins/verbs/diagramExportRegistry';

import { exportSiteSnapshot } from '../adapter/exportSiteSnapshot';
import type { ExportPlatformAdapter } from '../adapter/platformAdapters';
import {
  type CatalogSnapshot,
  catalogMessageIdentity,
  createCatalogSnapshot,
} from './catalogSnapshot';
import { formatEnterpriseStopIndicator } from './enterpriseResponseStatus';

/** Block containers whose boundary must survive a textContent read of user turns. */
const USER_BLOCK_TAGS = new Set([
  'ADDRESS',
  'ARTICLE',
  'ASIDE',
  'BLOCKQUOTE',
  'DD',
  'DETAILS',
  'DIALOG',
  'DIV',
  'DL',
  'DT',
  'FIELDSET',
  'FIGCAPTION',
  'FIGURE',
  'FOOTER',
  'FORM',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'HEADER',
  'HGROUP',
  'HR',
  'LI',
  'MAIN',
  'NAV',
  'OL',
  'P',
  'PRE',
  'SECTION',
  'SUMMARY',
  'TABLE',
  'TBODY',
  'TFOOT',
  'THEAD',
  'TR',
  'UL',
]);
const USER_CELL_TAGS = new Set(['TD', 'TH']);

/**
 * Clone one mounted turn with every rendered open shadow root flattened into
 * the clone. `cloneNode(true)` does not copy shadow content, which would erase
 * the answer body on hosts like Gemini Enterprise (`ucs-summary` renders inside
 * `ucs-response-markdown` -> `ucs-fast-markdown`). The user turn is also a
 * light-DOM wrapper whose `ucs-fast-markdown` child owns the actual text, so
 * this must recurse even when the turn host itself has no shadow root.
 */
export function cloneMountedTurn(host: HTMLElement, preserveUserBlocks = false): HTMLElement {
  const copiedSlots = new WeakSet<HTMLSlotElement>();

  const copyComposed = (node: Node): Node => {
    if (node.nodeType !== Node.ELEMENT_NODE) return node.cloneNode(true);
    const element = node as Element;

    if (typeof HTMLSlotElement !== 'undefined' && element instanceof HTMLSlotElement) {
      // `flatten: true` resolves nested `<slot slot="...">` chains; the
      // Enterprise citation chips use two levels of slotted content.
      if (copiedSlots.has(element)) return document.createDocumentFragment();
      copiedSlots.add(element);
      const assigned = element.assignedNodes({ flatten: true });
      const fragment = document.createDocumentFragment();
      const source = assigned.length > 0 ? assigned : Array.from(element.childNodes);
      for (const child of source) fragment.appendChild(copyComposed(child));
      return fragment;
    }

    const clone = element.cloneNode(false);
    const original = preserveUserBlocks ? renderedUserLatexSource(element) : null;
    if (original !== null) clone.textContent = original;
    else {
      const source = element.shadowRoot ?? element;
      for (const child of Array.from(source.childNodes)) clone.appendChild(copyComposed(child));
    }
    if (preserveUserBlocks) {
      // textContent has no block boundaries. A user prompt is often a long
      // report with paragraphs and tables; without this it exports as one line.
      if (USER_CELL_TAGS.has(element.tagName)) {
        clone.appendChild(document.createTextNode('\t'));
      } else if (element.tagName === 'BR' || USER_BLOCK_TAGS.has(element.tagName)) {
        clone.appendChild(document.createTextNode('\n'));
      }
    }
    return clone;
  };

  const copy = copyComposed(host) as HTMLElement;
  // Voyager marks act like buttons, but their children are part of the original answer.
  copy
    .querySelectorAll('mark.gv-highlight-mark[data-gv-highlight-id]')
    .forEach((mark) => mark.replaceWith(...Array.from(mark.childNodes)));
  return copy;
}

/**
 * Gemini Enterprise renders citations as `ucs-citation-chips` ->
 * `md-assist-chip[href]`, with a hidden `md-menu.citation-popover` holding the
 * full source list. The generic inline serializer only understands `<a>`, so
 * convert each chip into real anchors and drop the popover/favicon chrome.
 */
export function rewriteEnterpriseCitationChips(root: HTMLElement): void {
  const labelOf = (element: Element | null, fallback: string): string => {
    const text = (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
    return text || fallback;
  };

  const hostOf = (href: string): string => {
    try {
      return new URL(href, location.href).hostname.replace(/^www\./, '');
    } catch {
      return '';
    }
  };

  const prettyHost = (host: string): string => {
    if (!host) return host;
    // reddit.com -> Reddit, forum.gamer.com.tw -> Gamer, steamcommunity.com ->
    // Steamcommunity. Only used when the chip exposes no domain label.
    const parts = host.split('.');
    const base = parts.length >= 3 ? parts[parts.length - 3] : parts[0];
    return base ? base.charAt(0).toUpperCase() + base.slice(1) : host;
  };

  const prettyLabel = (label: string): string =>
    /^[a-z0-9.-]+$/i.test(label) && label.includes('.') ? prettyHost(label) : label;

  const sourceLabelOf = (item: Element): string => {
    const aria = item.getAttribute('data-aria-label') ?? item.getAttribute('aria-label') ?? '';
    const match = /^Source\s+\d+\s*,\s*([^,]+)\s*,/i.exec(aria);
    return match?.[1]?.trim() ?? '';
  };

  const linksFor = (
    group: Element,
    chip: Element | null,
  ): Array<{ href: string; label: string }> => {
    const links = new Map<string, string>();
    const menu = group.querySelector('md-menu.citation-popover');
    if (menu) {
      let index = 0;
      for (const item of Array.from(menu.querySelectorAll('md-menu-item[href], a[href]'))) {
        index += 1;
        const href = item.getAttribute('href')?.trim();
        if (!href || /^javascript:/i.test(href) || links.has(href)) continue;
        const label = labelOf(
          item.querySelector('.popover-domain'),
          sourceLabelOf(item) || prettyHost(hostOf(href)) || `Source ${index}`,
        );
        links.set(href, label);
      }
      menu.remove();
    }
    if (links.size === 0 && chip) {
      const href = chip.getAttribute('href')?.trim();
      if (href && !/^javascript:/i.test(href)) {
        const chipText = prettyLabel(labelOf(chip, '').replace(/\s*\+\s*\d+\s*$/, ''));
        const label = labelOf(
          chip.querySelector('.label-text'),
          chipText || prettyHost(hostOf(href)) || 'Source',
        );
        links.set(href, label);
      }
    }
    return Array.from(links, ([href, label]) => ({ href, label }));
  };

  for (const group of Array.from(root.querySelectorAll('ucs-citation-chips'))) {
    const chip = group.querySelector('md-assist-chip[href]');
    const links = linksFor(group, chip);
    if (links.length === 0) {
      group.remove();
      continue;
    }
    const container = document.createElement('span');
    container.className = 'gv-citation-links';
    for (const [index, link] of links.entries()) {
      if (index > 0) container.appendChild(document.createTextNode(' '));
      const anchor = document.createElement('a');
      anchor.setAttribute('href', link.href);
      anchor.textContent = link.label;
      container.appendChild(anchor);
    }
    if (chip) chip.replaceWith(container);
    else group.replaceChildren(container);
  }

  // Chips outside a `ucs-citation-chips` group still carry the URL.
  for (const chip of Array.from(root.querySelectorAll('md-assist-chip[href]'))) {
    if (chip.closest('ucs-citation-chips')) continue;
    const href = chip.getAttribute('href')?.trim();
    if (!href || /^javascript:/i.test(href)) continue;
    const anchor = document.createElement('a');
    anchor.setAttribute('href', href);
    const chipText = prettyLabel(labelOf(chip, '').replace(/\s*\+\s*\d+\s*$/, ''));
    anchor.textContent = labelOf(
      chip.querySelector('.label-text'),
      chipText || prettyHost(hostOf(href)) || 'Source',
    );
    chip.replaceWith(anchor);
  }

  root.querySelectorAll('md-menu.citation-popover').forEach((menu) => menu.remove());
  root.querySelectorAll('#ucs-markdown-new-tab-hint').forEach((hint) => hint.remove());
  root
    .querySelectorAll('img[src*="faviconV2"], img[src*="vertexaisearch/icons"]')
    .forEach((icon) => icon.remove());
  // The policy-violation banner has a heading and body in adjacent divs; keep
  // their words apart once the warning icon is stripped.
  root
    .querySelectorAll('ucs-banned-answer .content-text')
    .forEach((content) => content.prepend(document.createTextNode(' ')));
}

export interface MountedTurnExtraction {
  element: HTMLElement;
  content: ExtractedContent;
  hasLiveDiagrams: boolean;
}

/**
 * Clone and extract one mounted turn's content using the same stripping and
 * Shadow DOM flattening rules for both full DOM reads and per-turn overrides.
 */
export function extractMountedTurnContent(
  site: SiteAdapter,
  hostElement: HTMLElement,
  role: 'user' | 'assistant',
  extractor: ContentExtractor,
): MountedTurnExtraction {
  const element = cloneMountedTurn(
    hostElement,
    role === 'user' && site.export?.userBlockBreaks === true,
  );
  if (site.id === enterpriseSite.id && role === 'assistant') formatEnterpriseStopIndicator(element);
  rewriteEnterpriseCitationChips(element);
  const liveRoot =
    site.id === enterpriseSite.id ? (hostElement.shadowRoot ?? hostElement) : hostElement;
  const liveBlocks = Array.from(liveRoot.querySelectorAll(`[${DIAGRAM_OWNER_ATTR}]`));
  const clonedBlocks = Array.from(element.querySelectorAll(`[${DIAGRAM_OWNER_ATTR}]`));
  stripExportArtifacts(element);
  element
    .querySelectorAll('.gv-export-msg-selector, [data-gv-component], [data-gv-layer]')
    .forEach((control) => control.remove());
  for (const node of [element, ...Array.from(element.querySelectorAll('*'))]) {
    node.classList.remove('gv-export-msg-host', 'gv-export-msg-selected', 'gv-export-msg-room');
  }
  element.querySelectorAll('[role="button"]').forEach((control) => control.remove());
  if (site.selectors.thinkingBlock) {
    element.querySelectorAll(site.selectors.thinkingBlock).forEach((thought) => thought.remove());
  }
  const withdraw = clonedBlocks.map((block, index) => {
    const drawn = liveBlocks[index] ? readDiagramExport(liveBlocks[index]) : null;
    return drawn && element.contains(block) ? provideDiagramExport(block, () => drawn) : () => {};
  });
  let content: ExtractedContent;
  try {
    content =
      role === 'user'
        ? extractor.extractUserContent(element)
        : extractor.extractAssistantContent(element);
  } finally {
    withdraw.forEach((release) => release());
  }
  return { element, content, hasLiveDiagrams: liveBlocks.length > 0 };
}

/** Capture rich content while mounted; later recycling cannot change the exported body. */
export function mountedSnapshots(
  site: SiteAdapter,
  root: ParentNode,
  extractor: ContentExtractor,
  cache?: WeakMap<HTMLElement, CatalogSnapshot>,
): CatalogSnapshot[] {
  const user = site.selectors.userTurn;
  const assistant = site.selectors.assistantTurn;
  if (!user || !assistant) return [];
  const elements = Array.from(root.querySelectorAll<HTMLElement>(`${user}, ${assistant}`));
  // Complex :has selector lists must keep DOM order even across open shadow roots.
  elements.sort(compareComposedOrder);
  const ids = new Set<string>();
  return elements
    .filter((element) => !elements.some((other) => other !== element && other.contains(element)))
    .map((hostElement, index) => {
      const role = hostElement.matches(user) ? 'user' : 'assistant';
      const messageKey = site.export?.messageKey;
      const messageValue = messageKey
        ? hostElement.closest(`[${messageKey}]`)?.getAttribute(messageKey)
        : undefined;
      const messageIdentity =
        messageKey && messageValue != null
          ? catalogMessageIdentity(
              messageKey,
              messageValue,
              site.export?.messageKeyIncludesRole ? role : undefined,
            )
          : undefined;
      const nativeKey =
        site.export?.read === 'mounted'
          ? site.turnKeyAttributes
              ?.map((attribute) => {
                const owner = hostElement.closest(`[${attribute}]`);
                const value =
                  owner?.getAttribute(attribute) ??
                  hostElement.querySelector(`[${attribute}]`)?.getAttribute(attribute);
                return value ? `${attribute}:${value}` : undefined;
              })
              .find((value) => value !== undefined)
          : undefined;
      const nativeId = messageIdentity ?? (nativeKey ? `${role}:${nativeKey}` : undefined);
      const id = nativeId && !ids.has(nativeId) ? nativeId : `catalog-mounted-${index}`;
      ids.add(id);
      const prior = cache?.get(hostElement);
      if (nativeId && prior?.nativeId === nativeId && prior.role === role)
        return prior.id === id ? prior : { ...prior, id };
      const { element, content, hasLiveDiagrams } = extractMountedTurnContent(
        site,
        hostElement,
        role,
        extractor,
      );

      const snapshot = createCatalogSnapshot({
        id,
        nativeId,
        role,
        content,
        element,
        host: hostElement,
      });
      if (nativeId && !hasLiveDiagrams) cache?.set(hostElement, snapshot);
      return snapshot;
    });
}

/** Current window for reanchoring the selection UI after the host remounts its messages. */
export function captureCatalogWindow(
  site: SiteAdapter,
  adapter: ExportPlatformAdapter,
  root: ParentNode = document,
): CatalogSnapshot[] {
  return mountedSnapshots(exportSiteSnapshot(site), root, createContentExtractor(adapter));
}
