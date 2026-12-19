// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/demo/r/session/abc" }
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { requireBundledSiteAdapter } from '@/features/plugins/catalog/sites';
import { PluginScope } from '@/features/plugins/runtime/pluginScope';
import { installEnterpriseShadowDomSupport } from '@/pages/content/enterpriseShadowDom';

import { answerOutlinePrimitive } from './index';

function activate(scope: PluginScope): void {
  answerOutlinePrimitive.activate(
    scope,
    {
      content: '.markdown-document',
      actions: 'ucs-answer-footer',
      versionAttribute: 'data-turn-id',
    },
    {
      doc: document,
      pluginId: 'test',
      settings: {},
      setTargetCounter: vi.fn(),
      adapter: requireBundledSiteAdapter('gemini-enterprise'),
    },
  );
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await vi.advanceTimersByTimeAsync(100);
}

describe('answerOutline in Enterprise shadow roots', () => {
  let scope: PluginScope;

  beforeAll(() => installEnterpriseShadowDomSupport());

  afterEach(async () => {
    await scope.dispose();
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  it('mounts before the footer, styles both roots, follows streaming and cleans up', async () => {
    vi.useFakeTimers();
    scope = new PluginScope();

    const app = document.body.appendChild(document.createElement('ucs-standalone-app'));
    const appRoot = app.attachShadow({ mode: 'open' });
    const conversation = appRoot.appendChild(document.createElement('ucs-conversation'));
    const conversationRoot = conversation.attachShadow({ mode: 'open' });
    const turn = conversationRoot.appendChild(document.createElement('div'));
    turn.className = 'turn';
    turn.dataset.turnId = 'turn-1';
    const summary = turn.appendChild(document.createElement('ucs-summary'));
    const summaryRoot = summary.attachShadow({ mode: 'open' });
    const main = summaryRoot.appendChild(document.createElement('div'));
    main.className = 'main chat-mode';
    const container = main.appendChild(document.createElement('div'));
    container.className = 'summary-container';
    const contents = container.appendChild(document.createElement('div'));
    contents.className = 'summary-contents';
    const answer = contents.appendChild(document.createElement('div'));
    answer.className = 'summary';
    const streamer = answer.appendChild(document.createElement('ucs-text-streamer'));
    const streamerRoot = streamer.attachShadow({ mode: 'open' });
    const response = streamerRoot.appendChild(document.createElement('ucs-response-markdown'));
    const responseRoot = response.attachShadow({ mode: 'open' });
    const fast = responseRoot.appendChild(document.createElement('ucs-fast-markdown'));
    const fastRoot = fast.attachShadow({ mode: 'open' });
    const body = fastRoot.appendChild(document.createElement('div'));
    body.className = 'markdown-document';
    body.innerHTML = '<h2>First section</h2><p>Body</p><h2>Second section</h2>';
    const footer = contents.appendChild(document.createElement('ucs-answer-footer'));

    activate(scope);
    await flush();

    const outline = summaryRoot.querySelector<HTMLElement>('.gv-answer-outline');
    expect(outline).not.toBeNull();
    expect(outline?.getAttribute('data-gv-component')).toBe('answer-outline');
    expect(outline?.nextElementSibling).toBe(footer);
    expect([...outline!.querySelectorAll('li button')].map((button) => button.textContent)).toEqual(
      ['First section', 'Second section'],
    );
    expect(summaryRoot.querySelectorAll('style')).toHaveLength(1);

    const target = body.querySelector('h2')!;
    const scroll = vi.fn();
    target.scrollIntoView = scroll;
    (outline!.querySelector('li button') as HTMLButtonElement).click();
    expect(scroll).toHaveBeenCalledOnce();
    expect(target.hasAttribute('data-gv-answer-outline-target')).toBe(true);
    expect(fastRoot.querySelectorAll('style')).toHaveLength(1);

    body.insertAdjacentHTML('beforeend', '<h2>Third section</h2>');
    await flush();
    expect(
      [...outline!.querySelectorAll('li button')].map((button) => button.textContent),
    ).toContain('Third section');

    await scope.dispose();
    expect(summaryRoot.querySelector('.gv-answer-outline')).toBeNull();
    expect(summaryRoot.querySelectorAll('style')).toHaveLength(0);
    expect(fastRoot.querySelectorAll('style')).toHaveLength(0);
  });
});
