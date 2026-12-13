// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/demo/r/session/s1" }
import { expect, it } from 'vitest';

import { installEnterpriseShadowDomSupport } from '@/pages/content/enterpriseShadowDom';

import { clearSearchHighlights, highlightSearchText } from '../timelineSearchHighlight';

it('marks literal matches in the Enterprise question renderer and restores its exact text', () => {
  installEnterpriseShadowDomSupport();
  const scroller = document.createElement('section');
  scroller.innerHTML = `
    <div class="question-wrapper"><button>A.b</button><ucs-fast-markdown></ucs-fast-markdown></div>
    <div class="question-wrapper"><button>A.b</button></div>
    <div class="markdown-document">A.b</div>
  `;
  const questions = scroller.querySelectorAll<HTMLElement>('.question-wrapper');
  const renderer = questions[0].querySelector('ucs-fast-markdown')!.attachShadow({ mode: 'open' });
  renderer.innerHTML = `<div class="markdown-document">
    <p>A.b axb a.b</p><span aria-hidden="true">A.b</span><button>A.b</button>
    <span class="gv-user-latex-inline">A.b</span><style>/* A.b */</style>
  </div>`;
  const original = renderer.innerHTML;
  highlightSearchText(questions, 'a.b');
  expect(Array.from(renderer.querySelectorAll('p mark'), (mark) => mark.textContent)).toEqual([
    'A.b',
    'a.b',
  ]);
  expect(scroller.querySelectorAll('mark')).toHaveLength(2);
  clearSearchHighlights(scroller);
  expect(renderer.innerHTML).toBe(original);
  expect(renderer.querySelector('p')!.childNodes).toHaveLength(1);
});
