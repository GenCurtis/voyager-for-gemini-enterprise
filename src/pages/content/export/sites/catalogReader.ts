import { invalidateMounted } from '@/core/conversation/mounted';
import { catalogRoot, catalogGenerating } from '@/features/conversation/catalog';
import { createContentExtractor } from '@/features/export/services/DOMContentExtractor';
import type { SiteAdapter } from '@/features/plugins/types';

import { captureExportSite } from '../adapter/exportSiteSnapshot';
import type { ExportPlatformAdapter } from '../adapter/platformAdapters';
import type { ExportSelectionOptions } from '../adapter/type';
import { throwIfExportCancelled } from '../exportCancellation';
import { claimExportScroll } from '../scrollOwnership';
import { mountedSnapshots } from './catalogMountedSnapshots';
import { createCatalogSnapshotAccumulator } from './catalogReaderMerge';
import type { CatalogSnapshot } from './catalogSnapshot';
import { readEnterpriseSessionSnapshots } from './enterpriseSessionReader';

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

function routeKey(url: string): string {
  const parsed = new URL(url, location.href);
  return `${parsed.origin}${parsed.pathname}${parsed.search}`;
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
  const expectedRoute = routeKey(options.expectedUrl ?? location.href);
  const routeChanged = () => routeKey(location.href) !== expectedRoute;
  throwIfExportCancelled(options.signal);
  if (routeChanged()) return { snapshots: [], completeness: 'unknown', reason: 'route' };
  const extractor = createContentExtractor(adapter);
  // Prefer the captured Enterprise session, retaining any unsupported-content warning.
  const session = await readEnterpriseSessionSnapshots(site, options.signal, extractor);
  throwIfExportCancelled(options.signal);
  if (routeChanged()) return { snapshots: [], completeness: 'unknown', reason: 'route' };
  if (session && !(site.export?.generating && document.querySelector(site.export.generating)))
    return { snapshots: session.snapshots, completeness: session.partial ? 'partial' : 'complete' };
  const descriptor = site.export;
  const selector = site.selectors.scrollContainer;
  if (!descriptor || !selector || !site.selectors.userTurn || !site.selectors.assistantTurn) {
    return { snapshots: [], completeness: 'unknown' };
  }
  if (descriptor.read === 'virtual' && !descriptor.messageKey)
    return { snapshots: [], completeness: 'unknown', reason: 'identity' };
  const doc = document;
  const scroller = catalogRoot(site, doc);
  if (!scroller) return { snapshots: [], completeness: 'unknown' };
  const currentRoot = (): boolean => {
    if (!remoteKeys.has('scrollContainer')) return true;
    const currentSelector = site.selectors.scrollContainer;
    // A scroll wait can outlive the DOM proof; never continue in a reused or newly foreign root.
    return !!currentSelector && scroller.isConnected && catalogRoot(site, doc) === scroller;
  };
  if (descriptor.read === 'mounted') {
    throwIfExportCancelled(options.signal);
    const reason = routeChanged()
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
  throwIfExportCancelled(options.signal);
  const owner = claimExportScroll(scroller);
  const canRestore = () =>
    !owner.signal.aborted &&
    scroller.isConnected &&
    routeKey(location.href) === expectedRoute &&
    currentRoot();
  const initialTop = scroller.scrollTop;
  const initialLeft = scroller.scrollLeft;
  const scrollBehavior = scroller.style.getPropertyValue('scroll-behavior');
  const scrollPriority = scroller.style.getPropertyPriority('scroll-behavior');
  scroller.style.setProperty('scroll-behavior', 'auto', 'important');
  owner.signal.addEventListener(
    'abort',
    () => {
      if (scrollBehavior)
        scroller.style.setProperty('scroll-behavior', scrollBehavior, scrollPriority);
      else scroller.style.removeProperty('scroll-behavior');
    },
    { once: true },
  );
  const accumulator = createCatalogSnapshotAccumulator();
  const started = Date.now();
  let blocked: CatalogReadReason | undefined;
  let crawling = false;
  let topConfirmed = false;
  let bottomConfirmed = false;
  let latest: CatalogSnapshot[] = [];
  const detectInterruption = (): CatalogReadReason | undefined => {
    throwIfExportCancelled(options.signal);
    throwIfExportCancelled(owner.signal);
    if (blocked) return blocked;
    if (routeChanged()) blocked = 'route';
    else if (!currentRoot()) blocked = 'identity';
    else if (catalogGenerating(site, doc)) blocked = 'generating';
    else if (Date.now() - started >= timing.timeoutMs) blocked = 'timeout';
    return blocked;
  };
  const cache = new WeakMap<HTMLElement, CatalogSnapshot>();
  const hosts = [site.selectors.userTurn, site.selectors.assistantTurn].join(', ');
  let dirty = true;
  let capturedPosition = Number.NaN;
  const capture = (): void => {
    if (detectInterruption()) return;
    if (dirty || capturedPosition !== scroller.scrollTop) {
      latest = mountedSnapshots(site, scroller, extractor, cache);
      capturedPosition = scroller.scrollTop;
      dirty = false;
      if (latest.some((entry) => !entry.nativeId)) blocked = 'identity';
    }
    if (crawling) accumulator.collect(latest);
  };
  // Streaming mutations only invalidate the window; the existing poll coalesces extraction.
  const observer = new MutationObserver((records) => {
    invalidateMounted(cache, records, hosts);
    dirty = true;
  });
  observer.observe(scroller, {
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
      const before = accumulator.size;
      const step = Math.max(1, scroller.clientHeight * STEP_VIEWPORT_FRACTION);
      const maximum = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      scroller.scrollTop = Math.min(maximum, scroller.scrollTop + step);
      await waitForSample(timing.pollMs, options.signal);
      capture();
      if (blocked) break;
      const atBottom =
        scroller.clientHeight > 0 &&
        scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - EDGE_TOLERANCE;
      const signature = `${scroller.scrollHeight}:${accumulator.size}:${latest.at(-1)?.fingerprint ?? ''}`;
      if (atBottom && before === accumulator.size && signature === previousBottom) stableBottom++;
      else stableBottom = 0;
      previousBottom = signature;
      bottomConfirmed = stableBottom >= timing.stableSamples;
    }
    const snapshots = accumulator.snapshots();
    const uncertain = accumulator.uncertain();
    return {
      snapshots,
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
      if (canRestore()) {
        owner.watchInput();
        scroller.scrollTop = initialTop;
        scroller.scrollLeft = initialLeft;
      }
      // A virtualizer may correct scroll asynchronously; resolve preparation only after restoration settles.
      const restoreStarted = Date.now();
      let stable = 0;
      let height = scroller.scrollHeight;
      while (
        canRestore() &&
        stable < timing.stableSamples &&
        Date.now() - restoreStarted < timing.topTimeoutMs
      ) {
        await waitForSample(timing.pollMs);
        if (!canRestore()) break;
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
      owner.release();
    }
  }
}
