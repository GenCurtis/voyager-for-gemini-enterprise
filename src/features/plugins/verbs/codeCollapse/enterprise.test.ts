// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/demo/r/session/123" }
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { installEnterpriseShadowDomSupport } from '@/pages/content/enterpriseShadowDom';
import { buildCatalogExportAdapter } from '@/pages/content/export/adapter/platform/catalog';
import { captureCatalogWindow } from '@/pages/content/export/sites/catalogMountedSnapshots';

import { requireBundledSiteAdapter } from '../../catalog/sites';
import { PluginHost } from '../../runtime/PluginHost';
import { StaticSource, fireStateChange, mockState } from '../../runtime/PluginHost.testHarness';
import { BundledCatalogPluginSource } from '../../sources/BundledCatalogPluginSource';

const id = 'voyager.gemini-enterprise-code-collapse';
const site = requireBundledSiteAdapter('gemini-enterprise');
const source = Array.from({ length: 32 }, (_, i) => `print(${i})`).join('\n');
const block = (text: string) => `<pre><code class="language-python">${text}</code></pre>`;
const userEvents = vi.hoisted(() => new WeakSet<Event>());
vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: (event: Event) => userEvents.has(event) }));

function press(button: Element) {
  const event = new MouseEvent('click', { bubbles: true, composed: true, cancelable: true });
  userEvents.add(event);
  button.dispatchEvent(event);
}

let host: PluginHost;
let summary: ShadowRoot;

function markdown(html: string) {
  const renderer = document.createElement('ucs-fast-markdown');
  const root = renderer.attachShadow({ mode: 'open' });
  root.innerHTML = `<div class="markdown-document">${html}</div>`;
  summary.append(renderer);
  return root;
}

function exported() {
  return captureCatalogWindow(site, buildCatalogExportAdapter(site)).find(
    (turn) => turn.role === 'assistant',
  )!.content;
}

beforeEach(async () => {
  vi.useFakeTimers();
  installEnterpriseShadowDomSupport();
  summary = document.body
    .appendChild(document.createElement('ucs-summary'))
    .attachShadow({ mode: 'open' });
  const plugins = (await new BundledCatalogPluginSource().list()).filter(
    (plugin) => plugin.id === id,
  );
  mockState({});
  host = new PluginHost({
    url: location.href,
    sources: [new StaticSource(plugins)],
    doc: document,
    requestCatalogRefresh: () => {},
  });
});

async function enable() {
  await host.start();
  expect(document.querySelector('.gv-code-block-toggle')).toBeNull();
  fireStateChange({ [id]: { enabled: true, installedAt: 1 } });
  await host.whenSettled();
  await vi.runAllTimersAsync();
}

afterEach(() => {
  host.stop();
  document.body.replaceChildren();
  vi.useRealTimers();
});

it('folds only long Enterprise reply blocks and preserves the full exported code', async () => {
  const root = markdown(`
    <button>Copy</button>${block(source)}${block('short')}
    <code>${source.replaceAll('print', 'inline')}</code><div class="thinking-group">${block(source)}</div>`);
  document.body.insertAdjacentHTML(
    'beforeend',
    `<div class="question-wrapper">${block(source)}</div>`,
  );
  const original = root.innerHTML;
  const copy = root.querySelector('button');
  const before = exported();
  expect(before.hasCode).toBe(true);
  expect(before.text).toContain(source);

  await enable();
  expect(document.querySelectorAll('.gv-code-block-toggle')).toHaveLength(1);
  const toggle = root.querySelector<HTMLButtonElement>('.gv-code-block-toggle')!;
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(root.querySelector('style')?.textContent ?? '').toContain('max-height');
  expect(root.querySelector('code')?.textContent).toBe(source);
  expect(root.querySelector('button')).toBe(copy);
  expect(exported()).toMatchObject({ text: before.text, html: before.html });

  toggle.click();
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  fireStateChange({ [id]: { enabled: false, installedAt: 1 } });
  await host.whenSettled();
  expect(root.innerHTML).toBe(original);
});

it('styles newly mounted renderers, tracks streaming code and releases recycled roots', async () => {
  const first = markdown(block('short'));
  await enable();
  expect(first.querySelector('.gv-code-block-toggle')).toBeNull();
  first.querySelector('code')!.textContent = source;
  const second = markdown(block(source) + block(source));
  await vi.runAllTimersAsync();

  expect(first.querySelectorAll('.gv-code-block-toggle')).toHaveLength(1);
  expect(second.querySelectorAll('.gv-code-block-toggle')).toHaveLength(2);
  expect(first.querySelectorAll('style')).toHaveLength(1);
  expect(second.querySelectorAll('style')).toHaveLength(1);
  const expand = document.querySelector<HTMLButtonElement>('.gv-code-collapse-all button')!;
  press(expand);
  expect(document.querySelector('.gv-code-block-collapsed')).toBeNull();
  second.host.remove();
  first.querySelector('code')!.append('\ncontinued');
  await vi.runAllTimersAsync();
  expect(second.querySelector('style, .gv-code-block-toggle')).toBeNull();
  expect(first.querySelector('.gv-code-block-collapsed, .gv-code-collapse-all')).toBeNull();
  expect(first.querySelectorAll('.gv-code-block-toggle')).toHaveLength(1);

  first.querySelector('code')!.remove();
  await vi.runAllTimersAsync();
  expect(first.querySelector('style, .gv-code-block-toggle')).toBeNull();
});

function nativeBlock(root: ShadowRoot, state: string) {
  const element = document.createElement('ucs-code-block');
  element.innerHTML = block(source);
  const shadow = element.attachShadow({ mode: 'open' });
  shadow.innerHTML = `
    <md-icon-button class="${state}"></md-icon-button>
    <md-icon-button class="copy-code-button"></md-icon-button>
    <md-icon-button class="download-code-button"></md-icon-button>
    <pre><slot></slot></pre>
    <md-text-button class="toggle-display-mode-button"></md-text-button>`;
  const control = shadow.querySelector('md-icon-button')!;
  const clicks = vi.fn();
  shadow.addEventListener('click', (event) => {
    clicks(event.target);
    if (event.target === control)
      control.className =
        control.className === 'expand-button' ? 'collapse-button' : 'expand-button';
  });
  root.querySelector('.markdown-document')!.append(element);
  return { element, control, clicks };
}

it('leaves slotted code alone and only presses a matching native control on an explicit bulk request', async () => {
  const root = markdown('');
  const open = nativeBlock(root, 'collapse-button');
  const original = open.element.innerHTML;
  await enable();
  expect(open.element.innerHTML).toBe(original);
  expect(root.querySelector('.gv-code-collapse-all')).toBeNull();

  const folded = nativeBlock(markdown(''), 'expand-button');
  const before = exported();
  expect(before.text).toContain(source);
  await vi.runAllTimersAsync();
  const buttons = root.querySelectorAll<HTMLButtonElement>('.gv-code-collapse-all button');
  expect(buttons).toHaveLength(2);
  expect(root.querySelector('.gv-code-block-toggle')).toBeNull();
  const [expand, collapse] = buttons;
  collapse.click();
  expect(open.clicks).not.toHaveBeenCalled();
  press(collapse);
  expect(open.clicks).toHaveBeenCalledExactlyOnceWith(open.control);
  expect(folded.clicks).not.toHaveBeenCalled();
  await vi.runAllTimersAsync();
  expect(collapse.disabled).toBe(true);
  expect(exported()).toMatchObject({ text: before.text, html: before.html });

  // Re-read native button state even before the next observer pass.
  open.control.className = 'collapse-button';
  press(expand);
  expect(open.clicks).toHaveBeenCalledTimes(1);
  expect(folded.clicks).toHaveBeenCalledExactlyOnceWith(folded.control);
  await vi.runAllTimersAsync();
  expect(expand.disabled).toBe(true);

  fireStateChange({ [id]: { enabled: false, installedAt: 1 } });
  await host.whenSettled();
  expect(root.querySelector('.gv-code-collapse-all, style')).toBeNull();
  expect(open.element.innerHTML).toBe(original);
  expect(folded.clicks).toHaveBeenCalledTimes(1);
});

it('positions bulk actions above the first reply even when a later plain block is tracked first', async () => {
  const earlier = markdown('');
  const native = nativeBlock(earlier, 'collapse-button');
  markdown(block(source));
  await enable();
  expect(native.element.previousElementSibling?.classList.contains('gv-code-collapse-all')).toBe(
    true,
  );
});

it('skips unavailable, ambiguous and unrelated native controls, even beside plain code', async () => {
  const root = markdown(block(source));
  const native = nativeBlock(root, 'expand-button');
  const unknown = nativeBlock(root, 'toggle-display-mode-button');
  const ambiguous = nativeBlock(root, 'expand-button collapse-button');
  const disabled = nativeBlock(root, 'expand-button');
  disabled.control.setAttribute('disabled', '');
  await enable();
  expect(root.querySelectorAll('.gv-code-block-toggle')).toHaveLength(1);
  press(root.querySelector('.gv-code-collapse-all button')!);
  expect(native.clicks).toHaveBeenCalledExactlyOnceWith(native.control);
  expect(root.querySelector('.gv-code-block-collapsed')).toBeNull();
  for (const ignored of [unknown, ambiguous, disabled])
    expect(ignored.clicks).not.toHaveBeenCalled();
  native.element.remove();
  await vi.runAllTimersAsync();
  expect(root.querySelector('.gv-code-collapse-all')).toBeNull();
});
