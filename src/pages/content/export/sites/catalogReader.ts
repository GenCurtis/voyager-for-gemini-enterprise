import {
  type ContentExtractor,
  type ExtractedContent,
  createContentExtractor,
} from '@/features/export/services/DOMContentExtractor';
import { stripExportArtifacts } from '@/features/export/services/exportDomPolicy';
import type { SiteAdapter } from '@/features/plugins/types';
import {
  DIAGRAM_OWNER_ATTR,
  provideDiagramExport,
  readDiagramExport,
} from '@/features/plugins/verbs/diagramExportRegistry';

import { captureExportSite, exportSiteSnapshot } from '../adapter/exportSiteSnapshot';
import type { ExportPlatformAdapter } from '../adapter/platformAdapters';
import type { ExportSelectionOptions } from '../adapter/type';
import { throwIfExportCancelled } from '../exportCancellation';
import {
  type CatalogMountedSnapshot,
  type CatalogSnapshot,
  createCatalogSnapshotAccumulator,
  snapshotFingerprint,
} from './catalogReaderMerge';
import { readEnterpriseSessionSnapshots } from './enterpriseSessionReader';

export type { CatalogSnapshot } from './catalogReaderMerge';
export type CatalogCompleteness = 'complete' | 'partial' | 'unknown';
export type CatalogReadReason = 'generating' | 'route' | 'timeout' | 'identity' | 'top';

export interface CatalogReadResult {
  readonly snapshots: CatalogSnapshot[];
  readonly completeness: CatalogCompleteness;
  readonly reason?: CatalogReadReason;
}

export interface CatalogReadTiming {
  readonly pollMs: number;
  readonly stableSamples: number;
  readonly topTimeoutMs: number;
  readonly timeoutMs: number;
}

const DEFAULT_TIMING: CatalogReadTiming = {
  pollMs: 150,
  stableSamples: 3,
  topTimeoutMs: 6_000,
  timeoutMs: 120_000,
};
const EDGE_TOLERANCE = 2;
const STEP_VIEWPORT_FRACTION = 0.5;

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

function routeKey(url: string): string {
  const parsed = new URL(url, location.href);
  return `${parsed.origin}${parsed.pathname}${parsed.search}`;
}

/**
 * Clone one mounted turn with every rendered open shadow root flattened into
 * the clone. `cloneNode(true)` does not copy shadow content, which would erase
 * the answer body on hosts like Gemini Enterprise (`ucs-summary` renders inside
 * `ucs-response-markdown` -> `ucs-fast-markdown`). The user turn is also a
 * light-DOM wrapper whose `ucs-fast-markdown` child owns the actual text, so
 * this must recurse even when the turn host itself has no shadow root.
 */
function cloneMountedTurn(host: HTMLElement, preserveUserBlocks = false): HTMLElement {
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
    const source = element.shadowRoot ?? element;
    for (const child of Array.from(source.childNodes)) clone.appendChild(copyComposed(child));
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

  return copyComposed(host) as HTMLElement;
}

/**
 * Gemini Enterprise renders citations as `ucs-citation-chips` ->
 * `md-assist-chip[href]`, with a hidden `md-menu.citation-popover` holding the
 * full source list. The generic inline serializer only understands `<a>`, so
 * convert each chip into real anchors and drop the popover/favicon chrome.
 */
function rewriteEnterpriseCitationChips(root: HTMLElement): void {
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

  const linksFor = (group: Element, chip: Element | null): Array<{ href: string; label: string }> => {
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
        const chipText = prettyLabel(
          labelOf(chip, '').replace(/\s*\+\s*\d+\s*$/, ''),
        );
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
    const chipText = prettyLabel(
      labelOf(chip, '').replace(/\s*\+\s*\d+\s*$/, ''),
    );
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

/** Capture rich content while mounted; later recycling cannot change the exported body. */
function mountedSnapshots(
  site: SiteAdapter,
  root: ParentNode,
  extractor: ContentExtractor,
): CatalogMountedSnapshot[] {
  const user = site.selectors.userTurn;
  const assistant = site.selectors.assistantTurn;
  if (!user || !assistant) return [];
  const elements = Array.from(root.querySelectorAll<HTMLElement>(`${user}, ${assistant}`));
  // Complex :has selector lists must keep DOM order even in engines that group their matches.
  elements.sort((a, b) =>
    a === b ? 0 : a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
  );
  const ids = new Set<string>();
  return elements
    .filter((element) => !elements.some((other) => other !== element && other.contains(element)))
    .map((hostElement, index) => {
      const role = hostElement.matches(user) ? 'user' : 'assistant';
      const element = cloneMountedTurn(
        hostElement,
        role === 'user' && site.export?.userBlockBreaks === true,
      );
      rewriteEnterpriseCitationChips(element);
      const liveBlocks = Array.from(hostElement.querySelectorAll(`[${DIAGRAM_OWNER_ATTR}]`));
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
        element
          .querySelectorAll(site.selectors.thinkingBlock)
          .forEach((thought) => thought.remove());
      }
      const withdraw = clonedBlocks.map((block, index) => {
        const drawn = liveBlocks[index] ? readDiagramExport(liveBlocks[index]) : null;
        return drawn && element.contains(block)
          ? provideDiagramExport(block, () => drawn)
          : () => {};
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
      const messageKey = site.export?.messageKey;
      const messageValue = messageKey
        ? hostElement.closest(`[${messageKey}]`)?.getAttribute(messageKey)
        : undefined;
      const messageIdentity =
        messageValue === undefined
          ? undefined
          : site.export?.messageKeyIncludesRole
            ? `${messageKey}:${messageValue}:${role}`
            : `${messageKey}:${messageValue}`;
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
      const fingerprint = snapshotFingerprint(role, content);
      const id = nativeId && !ids.has(nativeId) ? nativeId : `catalog-mounted-${index}`;
      ids.add(id);
      return {
        id,
        ...(nativeId ? { nativeId } : {}),
        role,
        content,
        text: content.text,
        fingerprint,
        element,
        host: new WeakRef(hostElement),
      } satisfies CatalogMountedSnapshot;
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

function waitForSample(delay: number, signal?: AbortSignal): Promise<void> {
  throwIfExportCancelled(signal);
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      reject(new DOMException('Export cancelled', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      resolve();
    }, delay);
    signal?.addEventListener('abort', abort, { once: true });
  });
}

/** Read a catalog site's mounted DOM or crawl its virtual list without retaining live bodies. */
export async function readCatalogConversation(
  provided: SiteAdapter,
  adapter: ExportPlatformAdapter,
  options: ExportSelectionOptions,
  timingOverrides: Partial<CatalogReadTiming> = {},
): Promise<CatalogReadResult> {
  const { site, remoteKeys } = captureExportSite(provided);
  const timing = { ...DEFAULT_TIMING, ...timingOverrides };
  // The Enterprise SPA already holds the complete session. Prefer that API
  // response; the virtual DOM read below remains the fallback.
  const apiSnapshots = await readEnterpriseSessionSnapshots(site);
  if (apiSnapshots) return { snapshots: apiSnapshots, completeness: 'complete' };
  const descriptor = site.export;
  const selector = site.selectors.scrollContainer;
  if (!descriptor || !selector || !site.selectors.userTurn || !site.selectors.assistantTurn) {
    return { snapshots: [], completeness: 'unknown' };
  }
  if (descriptor.read === 'virtual' && !descriptor.messageKey)
    return { snapshots: [], completeness: 'unknown', reason: 'identity' };
  const doc = document;
  const scroller = doc.querySelector<HTMLElement>(selector);
  if (!scroller) return { snapshots: [], completeness: 'unknown' };
  const currentRoot = (): boolean => {
    if (!remoteKeys.has('scrollContainer')) return true;
    const currentSelector = site.selectors.scrollContainer;
    // A scroll wait can outlive the DOM proof; never continue in a reused or newly foreign root.
    return (
      !!currentSelector && scroller.isConnected && doc.querySelector(currentSelector) === scroller
    );
  };
  const expectedRoute = routeKey(options.expectedUrl ?? location.href);
  const extractor = createContentExtractor(adapter);
  if (descriptor.read === 'mounted') {
    throwIfExportCancelled(options.signal);
    const reason =
      routeKey(location.href) !== expectedRoute
        ? 'route'
        : descriptor.generating && doc.querySelector(descriptor.generating)
          ? 'generating'
          : undefined;
    // One DOM pass preserves every mounted occurrence; it cannot prove historical completeness.
    return {
      snapshots: reason ? [] : mountedSnapshots(site, scroller, extractor),
      completeness: 'unknown',
      ...(reason ? { reason } : {}),
    };
  }
  const initialTop = scroller.scrollTop;
  const initialLeft = scroller.scrollLeft;
  const scrollBehavior = scroller.style.getPropertyValue('scroll-behavior');
  const scrollPriority = scroller.style.getPropertyPriority('scroll-behavior');
  scroller.style.setProperty('scroll-behavior', 'auto', 'important');
  const accumulator = createCatalogSnapshotAccumulator();
  const started = Date.now();
  let blocked: CatalogReadReason | undefined;
  let crawling = false;
  let topConfirmed = false;
  let bottomConfirmed = false;
  let latest: CatalogMountedSnapshot[] = [];
  const detectInterruption = (): CatalogReadReason | undefined => {
    throwIfExportCancelled(options.signal);
    if (blocked) return blocked;
    if (routeKey(location.href) !== expectedRoute) blocked = 'route';
    else if (!currentRoot()) blocked = 'identity';
    else if (descriptor.generating && doc.querySelector(descriptor.generating))
      blocked = 'generating';
    else if (Date.now() - started >= timing.timeoutMs) blocked = 'timeout';
    return blocked;
  };
  let dirty = true;
  let capturedPosition = Number.NaN;
  const capture = (): void => {
    if (detectInterruption()) return;
    if (dirty || capturedPosition !== scroller.scrollTop) {
      latest = mountedSnapshots(site, scroller, extractor);
      capturedPosition = scroller.scrollTop;
      dirty = false;
      if (latest.some((entry) => !entry.nativeId)) blocked = 'identity';
    }
    if (crawling) accumulator.collect(latest);
  };
  // Streaming mutations only invalidate the window; the existing poll coalesces extraction.
  const observer = new MutationObserver(() => {
    dirty = true;
  });
  observer.observe(doc.body, {
    childList: true,
    subtree: true,
    attributes: true,
    characterData: true,
  });
  try {
    capture();
    let previousTop = '';
    let stableTop = 0;
    const topStarted = Date.now();
    while (!detectInterruption() && Date.now() - topStarted < timing.topTimeoutMs) {
      scroller.scrollTop = 0;
      await waitForSample(timing.pollMs, options.signal);
      capture();
      if (blocked) break;
      const first = latest[0];
      const signature = `${scroller.scrollHeight}:${first?.nativeId ?? first?.fingerprint ?? ''}`;
      if (scroller.scrollTop <= EDGE_TOLERANCE && latest.length > 0 && signature === previousTop)
        stableTop++;
      else stableTop = 0;
      previousTop = signature;
      if (stableTop >= timing.stableSamples) {
        topConfirmed = true;
        break;
      }
    }
    accumulator.collect(latest);
    if (!topConfirmed && !blocked) blocked = 'top';
    crawling = true;
    let stableBottom = 0;
    let previousBottom = '';
    while (!detectInterruption() && topConfirmed && !bottomConfirmed) {
      const before = accumulator.snapshots().length;
      const step = Math.max(1, scroller.clientHeight * STEP_VIEWPORT_FRACTION);
      const maximum = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      scroller.scrollTop = Math.min(maximum, scroller.scrollTop + step);
      await waitForSample(timing.pollMs, options.signal);
      capture();
      if (blocked) break;
      const atBottom =
        scroller.clientHeight > 0 &&
        scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - EDGE_TOLERANCE;
      const signature = `${scroller.scrollHeight}:${accumulator.snapshots().length}:${latest.at(-1)?.fingerprint ?? ''}`;
      if (atBottom && before === accumulator.snapshots().length && signature === previousBottom)
        stableBottom++;
      else stableBottom = 0;
      previousBottom = signature;
      bottomConfirmed = stableBottom >= timing.stableSamples;
    }
    const uncertain = accumulator.uncertain();
    return {
      snapshots: accumulator.snapshots(),
      completeness:
        !blocked &&
        topConfirmed &&
        bottomConfirmed &&
        !uncertain &&
        descriptor.generating !== undefined
          ? 'complete'
          : blocked
            ? 'partial'
            : 'unknown',
      ...(blocked ? { reason: blocked } : uncertain ? { reason: 'identity' as const } : {}),
    };
  } finally {
    observer.disconnect();
    try {
      if (currentRoot()) {
        scroller.scrollTop = initialTop;
        scroller.scrollLeft = initialLeft;
      }
      // A virtualizer may correct scroll asynchronously; resolve preparation only after restoration settles.
      const restoreStarted = Date.now();
      let stable = 0;
      let height = scroller.scrollHeight;
      while (
        scroller.isConnected &&
        currentRoot() &&
        stable < timing.stableSamples &&
        Date.now() - restoreStarted < timing.topTimeoutMs
      ) {
        await waitForSample(timing.pollMs);
        if (!currentRoot()) break;
        const top = Math.min(
          initialTop,
          Math.max(0, scroller.scrollHeight - scroller.clientHeight),
        );
        if (
          Math.abs(scroller.scrollTop - top) <= EDGE_TOLERANCE &&
          Math.abs(scroller.scrollLeft - initialLeft) <= EDGE_TOLERANCE &&
          height === scroller.scrollHeight
        ) {
          stable++;
        } else {
          stable = 0;
          scroller.scrollTop = top;
          scroller.scrollLeft = initialLeft;
        }
        height = scroller.scrollHeight;
      }
    } finally {
      if (scrollBehavior)
        scroller.style.setProperty('scroll-behavior', scrollBehavior, scrollPriority);
      else scroller.style.removeProperty('scroll-behavior');
    }
  }
}
