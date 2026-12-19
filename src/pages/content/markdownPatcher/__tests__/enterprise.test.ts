// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/fixture/r/session/123" }
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';

import { ENTERPRISE_SITE_ID } from '@/core/services/enterpriseChatRoute';
import { StorageKeys } from '@/core/types/common';
import { requireBundledSiteAdapter } from '@/features/plugins/catalog/sites';
import { PluginHost } from '@/features/plugins/runtime/PluginHost';
import { BuiltinPluginSource } from '@/features/plugins/sources/BuiltinPluginSource';
import { setPluginEnabled } from '@/features/plugins/storage/pluginState';
import {
  type LifecycleHarness,
  installLifecycleHarness,
} from '@/pages/content/__tests__/lifecycleHarness';
import { installEnterpriseShadowDomSupport } from '@/pages/content/enterpriseShadowDom';
import { buildCatalogExportAdapter } from '@/pages/content/export/adapter/platform/catalog';
import { captureCatalogWindow } from '@/pages/content/export/sites/catalogMountedSnapshots';
import { registerBuiltinNativeHandlers } from '@/pages/content/pluginNativeRegistration';

const ID = 'voyager.gemini-enterprise-markdown-fix';
const source = '采用**方案（甲）**时比较**「备选」**与现状。';
const site = requireBundledSiteAdapter(ENTERPRISE_SITE_ID);
const path = location.pathname;
let harness: LifecycleHarness;
let host: PluginHost;

function shadow(root: ParentNode, tag: string): ShadowRoot {
  const el = document.createElement(tag);
  root.append(el);
  return el.attachShadow({ mode: 'open' });
}

function answer(text = source, indexed = false) {
  const summary = shadow(document.body, 'ucs-summary');
  const response = shadow(summary, 'ucs-response-markdown');
  const markdown = shadow(response, 'ucs-fast-markdown');
  markdown.innerHTML = '<div class="markdown-document"><p></p></div>';
  const p = markdown.querySelector('p')!;
  const run = indexed ? document.createElement('span') : p;
  if (indexed) {
    run.dataset.markdownStartIndex = '32';
    p.append(run);
  }
  run.textContent = text;
  const finish = () => {
    shadow(summary, 'ucs-answer-footer').innerHTML =
      '<div class="utility-buttons more-options-button"></div>';
  };
  return { summary, markdown, p, run, finish };
}

async function flip(enabled: boolean) {
  await setPluginEnabled(ID, enabled);
  const key = StorageKeys.PLUGINS_STATE;
  harness.emitStorageChange(
    { [key]: { newValue: (await chrome.storage.local.get(key))[key] } },
    'local',
  );
  await host.whenSettled();
}

beforeAll(() => {
  installEnterpriseShadowDomSupport();
  return registerBuiltinNativeHandlers();
});

beforeEach(async () => {
  vi.useFakeTimers();
  history.replaceState(null, '', path);
  harness = installLifecycleHarness();
  harness.storage.sync.set(StorageKeys.MARKDOWN_FIX_ENABLED, true);
  host = new PluginHost({
    url: location.href,
    sources: [new BuiltinPluginSource()],
    doc: document,
    isTopFrame: true,
    requestCatalogRefresh: () => {},
  });
  await host.start();
  await host.whenSettled();
});

afterEach(async () => {
  host.stop();
  await host.whenSettled();
  harness.restore();
  vi.useRealTimers();
  document.body.replaceChildren();
});

it.each(['direct', 'indexed'])(
  'repairs %s text independently without changing copy or export',
  async (kind) => {
    const { p, run, finish } = answer(source, kind === 'indexed');
    const original = p.innerHTML;
    finish();
    await vi.advanceTimersByTimeAsync(300);
    expect(run.childElementCount).toBe(0);
    const capture = () => captureCatalogWindow(site, buildCatalogExportAdapter(site))[0].content;
    const before = capture();
    expect(before.text).toContain(source);

    await flip(true);
    const visible = Array.from(run.children, (el) => el as HTMLElement);
    expect(
      visible.filter((el) => el.style.fontWeight === '700').map((el) => el.textContent),
    ).toEqual(['方案（甲）', '「备选」']);
    expect(visible.filter((el) => el.style.fontSize === '0px').map((el) => el.textContent)).toEqual(
      ['**', '**', '**', '**'],
    );
    const selection = document.createRange();
    selection.selectNodeContents(p);
    expect(selection.toString()).toBe(source);
    expect(capture()).toEqual(before);

    await flip(false);
    expect(p.innerHTML).toBe(original);
    await flip(true);
    expect(p.contains(run)).toBe(true);
    expect(run.childElementCount).toBe(6);
    expect(capture()).toEqual(before);
  },
);

it('leaves formulas, controls, rich text, literal syntax, user turns and status replies intact', async () => {
  const { p, finish } = answer('**按时完成。**随后跟进。');
  finish();
  const untouched = answer();
  untouched.finish();
  const root = untouched.markdown.querySelector('.markdown-document')!;
  root.innerHTML = [
    '<p>2**3**4</p>',
    '<p>使用 ** 符号 ** 举例。</p>',
    '<p>普通 **词语** 原文</p>',
    '<p>尝试***「示例」***时</p>',
    '<p>对照**「甲」****「乙」**时</p>',
    '<p>对照**「甲」**    **「乙」**时</p>',
    '<p>尝试\\**「示例」**时</p>',
    '<p>尝试**「示例」** 时**</p>',
    '<p>尝试 **「空格 」 **时</p>',
    '<p>尝试**「 」**时</p>',
    '<p>尝试 **「示例」** 时</p>',
    '<p><a href="/a">采用**方案（甲）**时</a></p>',
    '<p><span>采用**方案（甲）**时</span></p>',
    '<p><span data-markdown-start-index="bad">采用**方案（甲）**时</span></p>',
    '<p><span data-markdown-start-index="0" role="button">采用**方案（甲）**时</span></p>',
    '<p><span data-markdown-start-index="0">采用**方案（甲）**时</span><em>强调</em></p>',
    '<p><span data-markdown-start-index="0"><code>采用**方案（甲）**时</code></span></p>',
    '<p>采用**<strong>方案（甲）</strong>**时</p>',
    '<p><code>采用**方案（甲）**时</code></p>',
    '<p>采用**方案（甲）**时<button>More</button></p>',
    '<p class="math-inline" data-latex="m">采用**方案（甲）**时</p>',
    '<p role="button">采用**方案（甲）**时</p>',
    '<p contenteditable="true">采用**方案（甲）**时</p>',
    '<div class="thinking-group"><p>采用**方案（甲）**时</p></div>',
    '<pre><p>采用**方案（甲）**时</p></pre>',
  ].join('');
  const original = root.innerHTML;
  const button = root.querySelector('button');
  const stopped = answer();
  stopped.finish();
  stopped.summary.append(document.createElement('ucs-banned-answer'));
  const user = shadow(document.body, 'ucs-fast-markdown');
  user.innerHTML = '<div class="markdown-document"><p>采用**方案（甲）**时</p></div>';
  await flip(true);

  expect(p.childElementCount).toBe(3);
  expect(root.innerHTML).toBe(original);
  expect(root.querySelector('button')).toBe(button);
  expect(stopped.p.innerHTML).toBe(source);
  expect(user.querySelector('p')!.childElementCount).toBe(0);
});

it('waits for completion, handles recycled text, and leaves host updates alone on disable', async () => {
  await flip(true);
  const { p, finish } = answer('streaming');
  await vi.advanceTimersByTimeAsync(300);
  p.firstChild!.nodeValue = source;
  await vi.advanceTimersByTimeAsync(300);
  expect(p.innerHTML).toBe(source);
  finish();
  await vi.advanceTimersByTimeAsync(300);
  expect(p.childElementCount).toBe(6);

  p.textContent = 'recycled';
  await vi.advanceTimersByTimeAsync(300);
  p.firstChild!.nodeValue = source;
  await vi.advanceTimersByTimeAsync(300);
  expect(p.childElementCount).toBe(6);
  p.textContent = 'new version';
  const queued = answer();
  queued.finish();
  await flip(false);
  await vi.advanceTimersByTimeAsync(300);
  expect(p.innerHTML).toBe('new version');
  expect(queued.p.innerHTML).toBe(source);
});

it.each(['direct', 'indexed'])(
  'does not hide new %s host text when a delimiter node is reused',
  async (kind) => {
    const { run, finish } = answer('**按时完成。**随后跟进。', kind === 'indexed');
    finish();
    await flip(true);
    const marker = run.firstElementChild!;
    expect(marker.textContent).toBe('**');
    marker.firstChild!.nodeValue = '新内容';
    await vi.advanceTimersByTimeAsync(300);
    expect(run.innerHTML).toBe('新内容按时完成。**随后跟进。');
  },
);

it('repairs punctuated bold markers inside ucs-markdown-table cells', async () => {
  const { markdown, finish } = answer('plain');
  const root = markdown.querySelector('.markdown-document')!;
  const tableHost = document.createElement('ucs-markdown-table');
  tableHost.innerHTML =
    '<table><tr><th>采用**方案（甲）**时</th></tr><tr><td>是**“承诺未来的废墟”**，继续。</td></tr><tr><td><code>**“保留”**</code></td></tr><tr><td><a href="/a">**“链接”**</a></td></tr></table>';
  root.append(tableHost);
  finish();
  await flip(true);

  const th = tableHost.querySelector('th')!;
  const td = tableHost.querySelector('td')!;
  expect(
    Array.from(th.querySelectorAll<HTMLElement>('.gv-enterprise-markdown-fix'))
      .filter((el) => el.style.fontWeight === '700')
      .map((el) => el.textContent),
  ).toEqual(['方案（甲）']);
  expect(
    Array.from(td.querySelectorAll<HTMLElement>('.gv-enterprise-markdown-fix'))
      .filter((el) => el.style.fontWeight === '700')
      .map((el) => el.textContent),
  ).toEqual(['“承诺未来的废墟”']);
  expect(tableHost.querySelector('code')?.textContent).toBe('**“保留”**');
  expect(tableHost.querySelector('a')?.childElementCount).toBe(0);
});
