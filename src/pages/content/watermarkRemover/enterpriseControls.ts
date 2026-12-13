import { createLucideIcon } from '@/core/icons/lucideIcon';
import { isUserEvent } from '@/core/utils/userEvent';
import { ENTERPRISE_WATERMARK_DOWNLOAD_MANIFEST as manifest } from '@/features/plugins/builtin/enterpriseTools';
import { getCachedLanguage } from '@/utils/i18n';

function saveButton(size: 32 | 40, save: () => void) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'gv-enterprise-image-download';
  button.title = manifest.i18n?.[getCachedLanguage() ?? 'en']?.name ?? manifest.name;
  button.setAttribute('aria-label', button.title);
  button.style.cssText =
    `display:grid;place-items:center;box-sizing:border-box;width:${size}px;height:${size}px;flex:none;border-radius:50%;padding:0;border:0;cursor:pointer;` +
    (size === 32 ? 'background:#25272de6;color:white' : 'background:transparent;color:inherit');
  button.append(
    createLucideIcon(
      'image-down',
      [
        [
          'path',
          {
            d: 'M10 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5M3 17l5-5 4 4M18 13v9m-4-4 4 4 4-4',
          },
        ],
        ['circle', { cx: '9', cy: '8', r: '1' }],
      ],
      size === 32 ? 18 : 22,
    ),
  );
  button.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (isUserEvent(event)) save();
  });
  return button;
}

function preview(image: HTMLImageElement, url: string) {
  const style = image.style;
  const prior = style.getPropertyValue('content');
  const priority = style.getPropertyPriority('content');
  // Leave src/currentSrc intact for native copy, download and the page's renderer.
  style.setProperty('content', 'url("' + url + '")', 'important');
  const applied = style.getPropertyValue('content');
  return () => {
    if (style.getPropertyValue('content') === applied)
      style.setProperty('content', prior, priority);
  };
}

export function imageControls(
  owner: Element,
  source: HTMLImageElement,
  enabled: (tool: 'preview' | 'download') => boolean,
  current: () => boolean,
) {
  let url: string | undefined;
  const previews = new Map<HTMLImageElement, () => void>();
  const buttons = new Map<Element, HTMLButtonElement>();
  function refresh() {
    if (!url) return;
    const root = owner.shadowRoot;
    const targets = new Set([source]);
    const dialog = root?.querySelector('md-dialog[open]');
    const zoom = dialog?.querySelector<HTMLImageElement>('.dialog-image-slot > img');
    if (zoom?.src === source.src && !zoom.hasAttribute('srcset')) targets.add(zoom);
    for (const [image, restore] of previews) {
      if (targets.has(image) && enabled('preview')) continue;
      restore();
      previews.delete(image);
    }
    if (enabled('preview'))
      for (const image of targets) {
        if (!previews.has(image)) previews.set(image, preview(image, url));
      }

    const actions = new Map<Element, 32 | 40>();
    if (enabled('download')) {
      const inline = root?.querySelector('.image-actions > md-filled-icon-button.download-button');
      if (inline) actions.set(inline, 32);
      if (dialog && (dialog.contains(source) || (zoom && targets.has(zoom)))) {
        const native = dialog.querySelectorAll('.dialog-actions .right-actions > md-icon-button');
        for (const action of native) {
          if (
            action.classList.contains('download-button') ||
            action.querySelector('md-icon')?.textContent?.trim() === 'arrow_circle_down'
          )
            actions.set(action, 40);
        }
      }
    }
    for (const [anchor, button] of buttons) {
      if (
        actions.has(anchor) &&
        button.parentElement === anchor.parentElement &&
        button.isConnected
      )
        continue;
      button.remove();
      buttons.delete(anchor);
    }
    for (const [anchor, size] of actions) {
      if (buttons.has(anchor)) continue;
      const control = saveButton(size, () => {
        if (
          !url ||
          !enabled('download') ||
          !current() ||
          !anchor.isConnected ||
          control.parentElement !== anchor.parentElement
        )
          return;
        const link = document.createElement('a');
        link.href = url;
        link.download = 'Voyager.png';
        link.click();
      });
      buttons.set(anchor, control);
      anchor.after(control);
    }
  }
  return {
    refresh,
    mount(blob: Blob) {
      const handle = URL.createObjectURL(blob);
      url = handle;
      refresh();
      return () => {
        url = undefined;
        for (const restore of previews.values()) restore();
        for (const button of buttons.values()) button.remove();
        previews.clear();
        buttons.clear();
        URL.revokeObjectURL(handle);
      };
    },
  };
}
