// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/demo/r/session/123" }
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { installEnterpriseShadowDomSupport } from '@/pages/content/enterpriseShadowDom';
import { buildCatalogExportAdapter } from '@/pages/content/export/adapter/platform/catalog';
import { captureCatalogWindow } from '@/pages/content/export/sites/catalogMountedSnapshots';

import { requireBundledSiteAdapter } from '../catalog/sites';
import { PluginHost } from '../runtime/PluginHost';
import { StaticSource, fireStateChange, mockState } from '../runtime/PluginHost.testHarness';
import { BundledCatalogPluginSource } from '../sources/BundledCatalogPluginSource';
import { readDiagramExport } from './diagramExportRegistry';

vi.mock('@/pages/content/mermaid/isolatedRender', () => ({
  renderInIsolatedDocument: async ({ theme }: { theme: string }) => ({
    kind: 'rendered',
    diagram: {
      errorMessage: null,
      theme,
      svg: `<svg viewBox="0 0 10 10"><text>${theme}</text></svg>`,
      lightExportSvg: '<svg viewBox="0 0 10 10"><text>light</text></svg>',
    },
  }),
}));
vi.mock('@/pages/content/echarts/runtime', () => ({
  init: (container: HTMLElement) => ({
    setOption: () => container.append(document.createElement('canvas')),
    dispose: vi.fn(),
    resize: vi.fn(),
    getDataURL: () => 'data:image/png;base64,Q0hBUlQ=',
  }),
}));

const site = requireBundledSiteAdapter('gemini-enterprise');
const source = {
  mermaid: 'flowchart TD\n  Start --> End',
  echarts: '{"xAxis":{},"yAxis":{},"series":[{"type":"bar","data":[1,2]}]}',
  wavedrom: '{"signal":[{"name":"clk","wave":"p...."}]}',
};
const id = (kind: string) => `voyager.gemini-enterprise-${kind}`;
const kinds = Object.keys(source);
let host: PluginHost;
let reply: ShadowRoot;

function shadow(parent: ParentNode, tag: string): ShadowRoot {
  return parent.appendChild(document.createElement(tag)).attachShadow({ mode: 'open' });
}

function markdown() {
  const root = shadow(shadow(reply, 'ucs-response-markdown'), 'ucs-fast-markdown');
  root.innerHTML = '<div class="markdown-document"></div>';
  return root.querySelector<HTMLElement>('.markdown-document')!;
}

function block(parent: HTMLElement, language: string, text: string) {
  const host = parent.appendChild(document.createElement('ucs-code-block'));
  host.setAttribute('language', language);
  host.innerHTML = '<pre><code></code></pre>';
  const code = host.querySelector('code')!;
  code.textContent = text;
  host.attachShadow({ mode: 'open' }).innerHTML =
    '<md-icon-button class="collapse-button"></md-icon-button><pre><slot></slot></pre>';
  return host;
}

async function activate(...plugins: string[]) {
  fireStateChange(
    Object.fromEntries(plugins.map((kind) => [id(kind), { enabled: true, installedAt: 1 }])),
  );
  await host.whenSettled();
  await vi.dynamicImportSettled();
  await vi.advanceTimersByTimeAsync(2500);
}

beforeEach(async () => {
  vi.useFakeTimers();
  installEnterpriseShadowDomSupport();
  reply = shadow(document.body, 'ucs-summary');
  const ids = new Set([...kinds, 'code-collapse'].map(id));
  const plugins = (await new BundledCatalogPluginSource().list()).filter((p) => ids.has(p.id));
  mockState({});
  host = new PluginHost({
    url: location.href,
    sources: [new StaticSource(plugins)],
    doc: document,
    requestCatalogRefresh: () => {},
  });
  await host.start();
});

afterEach(() => {
  host.stop();
  document.body.replaceChildren();
  document.documentElement.removeAttribute('data-gv-scheme');
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('draws each opted-in diagram outside the native slot and exports drawings with fenced sources', async () => {
  const root = markdown();
  for (const [kind, text] of Object.entries(source)) {
    block(root, kind, text).querySelector('code')!.className = 'language-' + kind;
  }
  await vi.advanceTimersByTimeAsync(1500);
  expect(root.querySelector('.gv-diagram-panel')).toBeNull();
  await activate(...kinds);
  const exported = () => captureCatalogWindow(site, buildCatalogExportAdapter(site))[0].content;
  for (const [kind, text] of Object.entries(source)) {
    const panel = root.querySelector(`[data-gv-diagram="${kind}"]`);
    expect(panel, kind).not.toBeNull();
    const native = panel!.nextElementSibling!;
    expect(native.localName).toBe('ucs-code-block');
    expect(native.hasAttribute('data-gv-diagram-hidden')).toBe(true);
    expect(native.querySelector('code')!.textContent).toBe(text);
    const image = readDiagramExport(native);
    expect(image?.text).toBe('```' + kind + '\n' + text + '\n```');
    expect(exported().text).toContain(image!.text);
    expect(exported().html).toContain('gv-export-' + kind);
    panel!.shadowRoot!.querySelector<HTMLButtonElement>('.gv-segments button:last-child')!.click();
    expect(native.hasAttribute('data-gv-diagram-hidden')).toBe(false);
    expect(readDiagramExport(native)).toBeNull();
  }
  await activate();
  expect(root.querySelector('.gv-diagram-panel, [data-gv-diagram-owner]')).toBeNull();
  expect(root.parentNode?.querySelector('style')).toBeNull();
});

it('tracks late answers and theme changes without moving the fold controls or redrawing in a loop', async () => {
  const root = markdown();
  const first = block(root, 'mermaid', source.mermaid);
  block(markdown(), 'python', source.mermaid);
  const thought = root.appendChild(document.createElement('div'));
  thought.className = 'thinking-group';
  block(thought, 'mermaid', source.mermaid);
  await activate('code-collapse');
  await activate('code-collapse', 'mermaid');
  const panel = root.querySelector('.gv-diagram-panel');
  expect(panel).not.toBeNull();
  expect(reply.querySelectorAll('.gv-diagram-panel')).toHaveLength(1);
  expect(panel!.previousElementSibling?.classList.contains('gv-code-collapse-all')).toBe(true);
  expect(first.previousElementSibling).toBe(panel);
  expect(root.parentNode?.querySelector('style#gv-diagram-style')?.textContent).toContain(
    'data-gv-diagram-hidden',
  );
  await vi.advanceTimersByTimeAsync(4000);
  expect(first.previousElementSibling).toBe(panel);
  document.documentElement.setAttribute('data-gv-scheme', 'dark');
  await vi.advanceTimersByTimeAsync(1200);
  expect(panel!.shadowRoot!.querySelector('.gv-diagram')?.textContent).toBe('dark');
  const added = block(markdown(), 'mermaid', source.mermaid);
  await vi.advanceTimersByTimeAsync(1500);
  expect(readDiagramExport(added)?.text).toContain(source.mermaid);
  added.querySelector('code')!.textContent = 'flowchart LR\nA-->B';
  expect(readDiagramExport(added)).toBeNull();
  await vi.advanceTimersByTimeAsync(1500);
  expect(readDiagramExport(added)?.text).toContain('flowchart LR');
  added.remove();
  await vi.advanceTimersByTimeAsync(1500);
  expect(reply.querySelectorAll('.gv-diagram-panel')).toHaveLength(1);
});
