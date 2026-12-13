// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/demo/r/session/1" }
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { isUserEvent } from '@/core/utils/userEvent';
import { PluginScope } from '@/features/plugins/runtime/pluginScope';

import { installEnterpriseShadowDomSupport } from '../enterpriseShadowDom';
import { activateEnterpriseDownload, activateEnterprisePreview } from './enterprise';
import { WatermarkEngine } from './watermarkEngine';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn(() => false) }));
vi.mock('@/utils/i18n', () => ({ getCachedLanguage: () => 'en' }));
const base = '/u/1/us/home/cid/demo/r/';
const original = 'blob:' + location.origin + '/original';
const cssUrl = 'blob:' + location.origin + '/processed';
const button = '.gv-enterprise-image-download';
let download: PluginScope;
let preview: PluginScope;
let owner: Element;
let root: ShadowRoot;
let img: HTMLImageElement;
let modal: HTMLImageElement;
const paint = vi.fn();
const toBlob = vi.fn((cb: BlobCallback) => cb(new Blob(['PNG'], { type: 'image/png' })));
const process = vi.fn<WatermarkEngine['removeWatermarkFromImage']>();
const revoke = vi.fn();
const objectUrl = vi.fn(() => cssUrl);
function route(path: string) {
  history.replaceState({}, '', base + path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}
function sized(image: HTMLImageElement, width = 1408) {
  Object.defineProperties(image, {
    complete: { value: true },
    naturalWidth: { value: width, configurable: true },
    naturalHeight: { value: 768 },
  });
  image.width = 512;
  image.src = original;
  return image;
}
const settle = async () => {
  for (let i = 0; i < 15; i++) await Promise.resolve();
};
beforeEach(() => {
  vi.clearAllMocks();
  installEnterpriseShadowDomSupport();
  route('session/1');
  document.body.innerHTML =
    '<ucs-summary><ucs-summary-attachments><ucs-markdown-image><img></ucs-markdown-image></ucs-summary-attachments></ucs-summary>';
  owner = document.querySelector('ucs-markdown-image')!;
  img = sized(owner.firstElementChild as HTMLImageElement);
  root = owner.attachShadow({ mode: 'open' });
  root.innerHTML =
    '<div class="image-actions"><md-filled-icon-button class="download-button"></md-filled-icon-button></div><md-dialog><div class="dialog-actions"><div class="right-actions"><md-icon-button class="download-button"></md-icon-button></div></div><div class="dialog-image-slot"><img></div></md-dialog>';
  modal = sized(root.querySelector<HTMLImageElement>('.dialog-image-slot img')!);
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = objectUrl;
      static revokeObjectURL = revoke;
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: paint,
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(toBlob);
  vi.spyOn(WatermarkEngine, 'create').mockResolvedValue({
    removeWatermarkFromImage: process,
  } as unknown as WatermarkEngine);
  process.mockImplementation(async (image, observe) => {
    observe?.('reliable');
    return image as HTMLCanvasElement;
  });
  preview = new PluginScope();
  download = new PluginScope();
});

afterEach(async () => {
  await preview.dispose();
  await download.dispose();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('shares the full-resolution result across card, dialog and tools without modifying the native image', async () => {
  const native = root.querySelector('.image-actions .download-button')!;
  const save = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  // jsdom drops !important for the content property even before a plugin mounts.
  img.style.content = 'normal';
  vi.spyOn(img.style, 'getPropertyPriority').mockReturnValueOnce('important');
  const style = vi.spyOn(img.style, 'setProperty');
  activateEnterprisePreview(preview);
  await settle();
  expect(img.style.content).toContain(cssUrl);
  expect(root.querySelector(button)).toBeNull();
  activateEnterpriseDownload(download);
  const control = root.querySelector<HTMLButtonElement>(button)!;
  control.click();
  expect(save).not.toHaveBeenCalled();
  vi.mocked(isUserEvent).mockReturnValueOnce(true);
  control.click();
  expect(save).toHaveBeenCalledTimes(1);
  root.querySelector('md-dialog')!.setAttribute('open', '');
  await settle();
  expect(root.querySelectorAll(button)).toHaveLength(2);
  expect(modal.style.content).toContain(cssUrl);
  expect(process).toHaveBeenCalledTimes(1);
  expect(process.mock.calls[0][0]).toMatchObject({ width: 1408, height: 768 });
  expect(objectUrl).toHaveBeenCalledTimes(1);
  expect(img.src).toBe(original);
  expect(modal.src).toBe(original);
  await preview.dispose();
  expect(img.style.content).toBe('normal');
  expect(style).toHaveBeenLastCalledWith('content', 'normal', 'important');
  expect(modal.style.content).toBe('');
  expect(root.querySelectorAll(button)).toHaveLength(2);
  expect(revoke).not.toHaveBeenCalled();
  await download.dispose();
  expect(root.querySelector(button)).toBeNull();
  expect(native.isConnected).toBe(true);
  expect(revoke).toHaveBeenCalledExactlyOnceWith(cssUrl);
});

it.each(['none', 'difficult', 'retained'] as const)(
  'keeps %s evidence unmodified',
  async (evidence) => {
    process.mockImplementationOnce(async (image, observe) => {
      observe?.(evidence);
      return image as HTMLCanvasElement;
    });
    activateEnterpriseDownload(download);
    activateEnterprisePreview(preview);
    await settle();
    expect(process).toHaveBeenCalledTimes(1);
    expect(toBlob).not.toHaveBeenCalled();
    expect(root.querySelector(button)).toBeNull();
    expect(img.style.content).toBe('');
  },
);

it('ignores uploads, foreign blob URLs, responsive images and unrelated routes', async () => {
  const parent = owner.parentElement!;
  document.body.append(owner);
  activateEnterprisePreview(preview);
  await settle();
  img.src = 'blob:https://example.org/asset';
  parent.append(owner);
  await settle();
  img.src = original;
  img.srcset = 'other.png';
  await settle();
  route('research/1');
  img.removeAttribute('srcset');
  await settle();
  expect(process).not.toHaveBeenCalled();
  route('session/2');
  await settle();
  expect(process).toHaveBeenCalledTimes(1);
});

it('drops a result after replacement, rejects stale saves and restores on navigation', async () => {
  let finish!: BlobCallback;
  toBlob.mockImplementationOnce((cb) => {
    finish = cb;
  });
  activateEnterpriseDownload(download);
  activateEnterprisePreview(preview);
  await settle();
  img.src = original + '2';
  await settle();
  finish(new Blob(['stale']));
  await settle();
  expect(objectUrl).toHaveBeenCalledTimes(1);
  const save = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  const control = root.querySelector<HTMLButtonElement>(button)!;
  img.src = original + '3';
  vi.mocked(isUserEvent).mockReturnValueOnce(true);
  control.click();
  expect(save).not.toHaveBeenCalled();
  route('agents');
  await settle();
  expect(img.style.content).toBe('');
  expect(revoke).toHaveBeenCalledOnce();
  expect(root.querySelector(button)).toBeNull();
});

it('only uses an open gallery image and releases it on close', async () => {
  route('image-and-video');
  document.body.innerHTML = '<ucs-media-carousel></ucs-media-carousel>';
  root = document.querySelector('ucs-media-carousel')!.attachShadow({ mode: 'open' });
  root.innerHTML =
    '<div class="media-item"><img></div><md-dialog><div class="asset-container"><img></div><div class="dialog-actions"><div class="right-actions"><md-icon-button><md-icon>arrow_circle_down</md-icon></md-icon-button></div></div></md-dialog>';
  const thumb = sized(root.querySelector<HTMLImageElement>('.media-item img')!);
  const asset = sized(root.querySelector<HTMLImageElement>('.asset-container img')!);
  activateEnterpriseDownload(download);
  activateEnterprisePreview(preview);
  await settle();
  expect(process).not.toHaveBeenCalled();
  const dialog = root.querySelector('md-dialog')!;
  dialog.setAttribute('open', '');
  await settle();
  expect(thumb.style.content).toBe('');
  expect(asset.style.content).toContain(cssUrl);
  expect(root.querySelectorAll(button)).toHaveLength(1);
  dialog.removeAttribute('open');
  await settle();
  expect(revoke).toHaveBeenCalledOnce();
  expect(asset.style.content).toBe('');
  expect(root.querySelector(button)).toBeNull();
});

it('does not reuse a retained card while the next conversation is loading', async () => {
  activateEnterprisePreview(preview);
  await settle();
  expect(img.style.content).toContain(cssUrl);
  route('session/2');
  await settle();
  expect(img.style.content).toBe('');
  expect(process).toHaveBeenCalledTimes(1);
  img.src = original + '-new';
  await settle();
  expect(process).toHaveBeenCalledTimes(2);
  expect(img.style.content).toContain(cssUrl);
});

it('never installs a URL for a pending conversion after both tools stop', async () => {
  let finish!: BlobCallback;
  toBlob.mockImplementationOnce((cb) => {
    finish = cb;
  });
  activateEnterprisePreview(preview);
  activateEnterpriseDownload(download);
  await settle();
  await preview.dispose();
  await download.dispose();
  finish(new Blob(['late']));
  await settle();
  expect(objectUrl).not.toHaveBeenCalled();
  expect(img.style.content).toBe('');
  expect(root.querySelector(button)).toBeNull();
});

it('keeps the original when canvas access fails and retries on a new source', async () => {
  process.mockRejectedValueOnce(new Error('Unreadable pixels'));
  activateEnterprisePreview(preview);
  await settle();
  expect(objectUrl).not.toHaveBeenCalled();
  expect(img.src).toBe(original);
  img.src = original + '-retry';
  await settle();
  expect(img.style.content).toContain(cssUrl);
  img.style.setProperty('content', 'none');
  await preview.dispose();
  expect(img.style.content).toBe('none');
});

it('skips tiny placeholders and oversized frames before allocating pixel buffers', async () => {
  img.removeAttribute('src');
  activateEnterpriseDownload(download);
  for (const width of [64, 33000]) {
    Object.defineProperty(img, 'naturalWidth', { value: width, configurable: true });
    img.src = original + width;

    await settle();
  }
  expect(paint).not.toHaveBeenCalled();
  expect(process).not.toHaveBeenCalled();
});
