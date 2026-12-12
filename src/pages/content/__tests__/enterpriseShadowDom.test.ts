// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/" }
import { expect, it, vi } from 'vitest';

import { installEnterpriseShadowDomSupport } from '../enterpriseShadowDom';

it('observes streaming inside an already nested renderer mounted after startup, until disconnect', async () => {
  installEnterpriseShadowDomSupport();
  const renderer = document.createElement('ucs-response-markdown');
  const inner = renderer
    .attachShadow({ mode: 'open' })
    .appendChild(document.createElement('ucs-fast-markdown'));
  const root = inner.attachShadow({ mode: 'open' });
  const text = root.appendChild(document.createTextNode('flowchart TD'));
  const changes = vi.fn();
  const observer = new MutationObserver((records) =>
    records.forEach(({ target }) => changes(target)),
  );
  try {
    observer.observe(document.body, { childList: true, characterData: true, subtree: true });
    document.body.append(renderer);
    await Promise.resolve();
    changes.mockClear();
    text.appendData('\nA-->B');
    await Promise.resolve();
    expect(changes).toHaveBeenCalledExactlyOnceWith(text);
    observer.disconnect();
    text.appendData('\nB-->C');
    await Promise.resolve();
    expect(changes).toHaveBeenCalledTimes(1);
  } finally {
    observer.disconnect();
    renderer.remove();
  }
});
