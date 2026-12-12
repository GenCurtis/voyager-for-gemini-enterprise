// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/demo/r/session/123" }
import { afterEach, expect, it, vi } from 'vitest';

import { requireBundledSiteAdapter } from '@/features/plugins/catalog/sites';
import { turnSummary } from '@/features/timeline/adapters/catalog/turnHash';
import { userTurnText } from '@/features/timeline/userTurnText';

import { installEnterpriseShadowDomSupport } from '../../enterpriseShadowDom';
import { buildCatalogExportAdapter } from '../../export/adapter/platform/catalog';
import { captureCatalogWindow } from '../../export/sites/catalogMountedSnapshots';
import { startSentPromptChips, type SentPromptChipsController } from '../SentPromptChips';

const prompt = { id: 'brief', name: 'Brief', text: 'Summarize {{subject}} in one line.' };
const message = 'Summarize water in one line. Use English.';
let chips: SentPromptChipsController | undefined;

afterEach(() => {
  chips?.destroy();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

it.each([true, false])(
  'labels the Enterprise question and keeps the original export (shadow=%s)',
  (shadow) => {
    installEnterpriseShadowDomSupport();
    const site = requireBundledSiteAdapter('gemini-enterprise');
    const adapter = buildCatalogExportAdapter(site);
    document.body.innerHTML =
      '<div data-turn-id="t"><div class="question-wrapper"><button>chevron_left</button></div><ucs-summary></ucs-summary></div>';
    const bubble = document.querySelector<HTMLElement>('.question-wrapper')!;
    const renderer = document.createElement('ucs-fast-markdown');
    if (shadow) bubble.append(renderer);
    const root = shadow ? renderer.attachShadow({ mode: 'open' }) : bubble;
    const body = document.createElement('div');
    body.className = 'markdown-document';
    body.innerHTML = shadow
      ? `<p dir="auto" style="font-size: 14px"><span data-markdown-start-index="0">${message}</span></p>`
      : `<p>${message}</p>`;
    root.append(body);
    const original = () =>
      captureCatalogWindow(site, adapter).find((row) => row.role === 'user')?.text;
    const before = original();
    expect(before).toContain(message);

    const identity = turnSummary(bubble);
    const attached = vi.spyOn(Element.prototype, 'attachShadow');
    chips = startSentPromptChips({ prompts: [prompt], scheme: () => 'light' });
    chips.refresh();
    expect(attached).toHaveBeenCalledTimes(1);
    expect(turnSummary(bubble)).toBe(identity);
    expect(bubble.outerHTML).not.toContain(prompt.name);
    expect(root.innerHTML).not.toContain(prompt.name);
    const view = () => attached.mock.results.at(-1)?.value as ShadowRoot;
    expect(view().mode).toBe('closed');
    const chip = view().querySelector<HTMLButtonElement>('.gv-pm-sent-chip');
    expect(chip?.textContent).toBe('Brief');
    expect(view().querySelector('.gv-pm-sent-rest')?.textContent).toBe('Use English.');
    chip?.click();
    expect(chip?.getAttribute('aria-expanded')).toBe('true');
    expect(view().querySelector('mark')?.textContent).toBe('water');
    expect(userTurnText(bubble)).toBe(message);
    expect(original()).toBe(before);

    body.textContent = message.replace('water', 'rain');
    chips.refresh();
    expect(view().querySelector('mark')?.textContent).toBe('rain');
    expect(root.querySelectorAll('[data-gv-component="sent-prompt"]')).toHaveLength(1);
    chips.setPrompts([]);
    expect(root.querySelector('[data-gv-component="sent-prompt"]')).toBeNull();
    expect(body.hidden).toBe(false);
    expect(body.className).toBe('markdown-document');
  },
);

it('never replaces a link, an answer or a navigation label with a template', () => {
  document.body.innerHTML = `<div class="question-wrapper"><button>${message}</button></div>
    <div class="question-wrapper"><div class="markdown-document"><a href="/help">${message}</a></div></div>
    <div class="question-wrapper"><div class="markdown-document"><p>${message}</p><p>More</p></div></div>
    <div class="question-wrapper"><div class="markdown-document"><p hidden>${message}</p></div></div>
    <div class="question-wrapper"><div class="markdown-document" hidden><p>${message}</p></div></div>
    <div class="question-wrapper"><div class="markdown-document" aria-hidden="true">${message}</div></div>
    <div class="question-wrapper"><div class="markdown-document"><p><span data-markdown-start-index="0" style="display:none">${message}</span></p></div></div>
    <ucs-summary><div class="markdown-document">${message}</div></ucs-summary>`;
  chips = startSentPromptChips({ prompts: [prompt], scheme: () => 'dark' });
  expect(document.querySelector('[data-gv-component="sent-prompt"]')).toBeNull();
});
