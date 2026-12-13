import { ENTERPRISE_ORIGIN, canonicalEnterprisePage } from '@/core/services/enterpriseChatRoute';
import { PluginScope } from '@/features/plugins/runtime/pluginScope';
import { startMachine } from '@/features/plugins/runtime/stateMachine';

import { navigationApi } from '../utils/navigationApi';
import { watchRouteChanges } from '../utils/routeWatcher';
import { imageControls } from './enterpriseControls';
import { WatermarkEngine } from './watermarkEngine';

type Tool = 'preview' | 'download';
type State = { status: 'processing' } | { status: 'ready'; blob: Blob } | { status: 'skipped' };
type Result = { type: 'processed'; blob: Blob | null };
const CARD = 'ucs-markdown-image';
const GALLERY = 'ucs-media-carousel';
const OWNER = CARD + ',' + GALLERY;

function surface() {
  const { origin, pathname, href } = location;
  if (canonicalEnterprisePage(href)?.session) return CARD;
  const base = pathname.replace(/\/r\/image-and-video\/?$/, '');
  if (base !== pathname && canonicalEnterprisePage(origin + base)?.scope === base) return GALLERY;
  return null;
}

// Only a response attachment or an open gallery asset owns a full-size generated image.
// The Enterprise selector bridge traverses open roots in the content script's world.
function imageOf(owner: Element) {
  const root = owner.shadowRoot;
  if (!root) return null;
  if (owner.localName === GALLERY)
    return root.querySelector<HTMLImageElement>('md-dialog[open] .asset-container > img');
  if (!owner.closest('ucs-summary-attachments')?.closest('ucs-summary')) return null;
  const [image] = owner.children;
  return owner.childElementCount === 1 && image instanceof HTMLImageElement ? image : null;
}

function eligible(image: HTMLImageElement) {
  return !image.hasAttribute('srcset') && image.src.startsWith('blob:' + ENTERPRISE_ORIGIN + '/');
}

async function processImage(
  image: HTMLImageElement,
  engine: () => Promise<WatermarkEngine>,
  valid: () => boolean,
) {
  if (!image.complete) await image.decode();
  const { naturalWidth: width, naturalHeight: height } = image;
  // The engine reads full RGBA buffers, so bound work before allocating a canvas.
  if (
    !valid() ||
    (image.currentSrc && image.currentSrc !== image.src) ||
    Math.min(width, height) < 256 ||
    width * height > 4096 * 4096
  )
    return null;
  const processor = await engine();
  if (!valid()) return null;
  // The rendered card is 512px wide even when its blob is full size.
  const frame = document.createElement('canvas');
  frame.width = width;
  frame.height = height;
  const context = frame.getContext('2d');
  if (!context) return null;
  context.drawImage(image, 0, 0);
  let reliable = false;
  const canvas = await processor.removeWatermarkFromImage(frame, (presence) => {
    reliable = presence === 'reliable';
  });
  if (!reliable || !valid()) return null;
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
}

function track(
  owner: Element,
  image: HTMLImageElement,
  engine: () => Promise<WatermarkEngine>,
  enabled: (tool: Tool) => boolean,
) {
  const path = location.pathname;
  const src = image.src;
  const current = () =>
    location.pathname === path &&
    image.isConnected &&
    image.src === src &&
    eligible(image) &&
    imageOf(owner) === image;
  const controls = imageControls(owner, image, enabled, current);
  const machine = startMachine<State, Result>(
    {
      id: 'enterpriseGeneratedImage',
      transition: (state, { blob }) =>
        state.status !== 'processing'
          ? state
          : blob
            ? { status: 'ready', blob }
            : { status: 'skipped' },
      effects: {
        processing(stay) {
          processImage(image, engine, () => !stay.signal.aborted && current())
            .catch(() => null)
            .then((blob) => stay.send({ type: 'processed', blob }));
        },
        ready(stay) {
          if (!current()) return;
          stay.scope.effect(() => controls.mount(stay.state().blob));
        },
      },
    },
    { status: 'processing' },
  );
  return { current, refresh: controls.refresh, stop: machine.stop };
}

function watchImages(enabled: (tool: Tool) => boolean) {
  const scope = new PluginScope();
  const active = new Map<Element, ReturnType<typeof track>>();
  // A router can leave the old conversation in place while the new one loads.
  const seen = new WeakMap<HTMLImageElement, { path: string; src: string }>();
  let engine: Promise<WatermarkEngine> | undefined;
  const load = () =>
    (engine ??= WatermarkEngine.create().catch((error: unknown) => {
      engine = undefined;
      throw error;
    }));
  const refresh = () => {
    if (scope.signal.aborted) return;
    for (const [owner, item] of active) {
      if (item.current()) {
        item.refresh();
        continue;
      }
      active.delete(owner);
      void item.stop();
    }
    const selector = surface();
    if (!selector) return;
    for (const owner of document.querySelectorAll(selector)) {
      if (active.has(owner)) continue;
      const image = imageOf(owner);
      if (!image || !eligible(image)) continue;
      const prior = seen.get(image);
      if (prior?.src === image.src && prior.path !== location.pathname) continue;
      seen.set(image, { path: location.pathname, src: image.src });
      active.set(owner, track(owner, image, load, enabled));
    }
  };
  scope.effect(() => watchRouteChanges(refresh));
  const nav = navigationApi();
  if (nav) scope.on(nav, 'currententrychange', refresh);
  scope.observe(
    document.body,
    {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['src', 'srcset', 'open'],
    },
    (records) => {
      if (!surface() && !active.size) return;
      if (
        records.some((record) => {
          if (record.target instanceof Element && record.target.closest(OWNER)) return true;
          if (
            record.removedNodes.length &&
            Array.from(active.keys()).some((node) => !node.isConnected)
          )
            return true;
          return Array.from(record.addedNodes).some(
            (node) => node instanceof Element && (node.matches(OWNER) || node.querySelector(OWNER)),
          );
        })
      )
        refresh();
    },
  );
  scope.effect(() => () => {
    for (const entry of active.values()) void entry.stop();
    active.clear();
  });
  refresh();
  return { refresh, stop: () => scope.dispose() };
}

// Two independently switchable tools share one pass per image, including its zoom dialog.
const tools = new Map<PluginScope, Tool>();
let viewer: ReturnType<typeof watchImages> | undefined;
function activate(scope: PluginScope, tool: Tool) {
  tools.set(scope, tool);
  if (viewer) viewer.refresh();
  else viewer = watchImages((feature) => Array.from(tools.values()).includes(feature));
  scope.effect(() => () => {
    tools.delete(scope);
    if (tools.size) return viewer?.refresh();
    const last = viewer;
    viewer = undefined;
    return last?.stop();
  });
}
export const activateEnterprisePreview = (scope: PluginScope) => activate(scope, 'preview');
export const activateEnterpriseDownload = (scope: PluginScope) => activate(scope, 'download');
