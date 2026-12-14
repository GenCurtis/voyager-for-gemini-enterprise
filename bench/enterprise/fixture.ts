/**
 * Synthetic Gemini Enterprise page for the performance bench.
 *
 * Mirrors the nesting recorded from the live app: the whole chat surface sits in
 * open shadow roots (`ucs-standalone-app` > `ucs-results` > `ucs-conversation`),
 * each answer adds `ucs-summary` > `ucs-response-markdown` > `ucs-fast-markdown`
 * > `.markdown-document`, and Material buttons carry their own focus-ring and
 * ripple roots. Sizes are parameters so a run can sweep conversation length.
 *
 * The page exposes `window.__gveBench` for the driver: stats, streaming,
 * scrolling and a composed-tree search that does not depend on Voyager.
 */

export interface FixtureOptions {
  turns: number;
  navRows: number;
  paragraphs: number;
  listItems: number;
  codeBlocks: number;
  chips: number;
  footerButtons: number;
  dark: boolean;
}

export const DEFAULT_FIXTURE: FixtureOptions = {
  turns: 60,
  navRows: 60,
  paragraphs: 8,
  listItems: 4,
  codeBlocks: 1,
  chips: 3,
  footerButtons: 5,
  dark: false,
};

const PAGE_STYLE = `
html,body{margin:0;height:100%;font:16px/1.5 'Segoe UI',Arial,sans-serif}
body{background:#fff;color:#1f1f1f}
body.dark-theme{background:#131314;color:#e3e3e3}
ucs-standalone-app{display:block;height:100%}
`;

/* The page script is plain ES2019 so it runs unchanged in any Chromium. */
const PAGE_SCRIPT = String.raw`
(() => {
  const opts = window.__gveFixtureOptions;
  const words = 'the quick model reads a long enterprise answer with sources tables and code while the user keeps typing'.split(' ');
  let seed = 7;
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const sentence = (n) => { const out = []; for (let i = 0; i < n; i++) out.push(words[Math.floor(rand() * words.length)]); return out.join(' '); };

  const shadow = (host, html) => { const root = host.attachShadow({ mode: 'open' }); root.innerHTML = html; return root; };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

  function upgradeButtons(scope) {
    for (const btn of scope.querySelectorAll('md-icon-button, md-filled-tonal-icon-button')) {
      if (btn.shadowRoot) continue;
      const root = shadow(btn, '<md-focus-ring part="focus-ring"></md-focus-ring><md-ripple></md-ripple><span class="touch"></span><button class="icon-button" aria-label="' + (btn.getAttribute('aria-label') || 'action') + '"><span class="icon"><slot></slot></span></button>');
      shadow(root.querySelector('md-focus-ring'), '');
      shadow(root.querySelector('md-ripple'), '<div class="surface"></div>');
      for (const icon of btn.querySelectorAll('md-icon')) if (!icon.shadowRoot) shadow(icon, '<slot></slot>');
    }
  }
  const button = (cls, icon) => '<md-icon-button class="' + cls + '" aria-label="' + icon + '"><md-icon>' + icon + '</md-icon></md-icon-button>';

  function upgradeChips(scope) {
    for (const chip of scope.querySelectorAll('ucs-source-chip')) {
      if (chip.shadowRoot) continue;
      const root = shadow(chip, '<a class="chip" href="https://example.com/source/' + chip.dataset.n + '" target="_blank"><span class="label"><slot></slot></span><md-ripple></md-ripple></a>');
      shadow(root.querySelector('md-ripple'), '<div class="surface"></div>');
    }
  }
  function upgradeCode(scope) {
    for (const block of scope.querySelectorAll('ucs-code-block')) {
      if (block.shadowRoot) continue;
      const root = shadow(block, '<div class="code-block"><header><span class="lang">python</span>' + button('copy-code-button', 'content_copy') + button('collapse-button', 'unfold_less') + '</header><pre><slot></slot></pre></div>');
      upgradeButtons(root);
    }
  }

  function paragraphHtml() {
    let html = '<p>' + sentence(18) + ' <strong>' + sentence(3) + '</strong> ' + sentence(10) + ' <code>' + words[2] + '()</code> ' + sentence(8);
    return html + '</p>';
  }
  function answerDocumentHtml() {
    let html = '<style>.markdown-document p{margin:0 0 12px}ucs-code-block{display:block}</style><div class="markdown-document"><h3>' + sentence(4) + '</h3>';
    for (let i = 0; i < opts.paragraphs; i++) {
      html += paragraphHtml();
      if (i === 2) {
        html += '<ul>';
        for (let j = 0; j < opts.listItems; j++) html += '<li>' + sentence(9) + '</li>';
        html += '</ul>';
      }
      if (i === 4) for (let j = 0; j < opts.codeBlocks; j++) html += '<ucs-code-block><pre><code>def f(x):\n    return x * ' + j + '\n</code></pre></ucs-code-block>';
    }
    html += '<p class="sources">';
    for (let i = 0; i < opts.chips; i++) html += '<ucs-source-chip data-n="' + i + '">source ' + i + '</ucs-source-chip> ';
    return html + '</p></div>';
  }

  function buildAnswer(summary, documentHtml) {
    const root = shadow(summary, '<div class="summary-container"><div class="summary-avatar"></div><ucs-text-streamer><ucs-response-markdown></ucs-response-markdown></ucs-text-streamer><ucs-answer-footer></ucs-answer-footer></div>');
    const response = shadow(root.querySelector('ucs-response-markdown'), '<ucs-fast-markdown></ucs-fast-markdown>');
    const markdown = shadow(response.querySelector('ucs-fast-markdown'), documentHtml);
    upgradeChips(markdown);
    upgradeCode(markdown);
    let footerHtml = '<div class="answer-footer"><div class="utility-buttons">';
    for (let i = 0; i < opts.footerButtons; i++) footerHtml += button('utility-button' + (i === opts.footerButtons - 1 ? ' more-options-button' : ''), 'icon' + i);
    const footer = shadow(root.querySelector('ucs-answer-footer'), footerHtml + '</div></div>');
    upgradeButtons(footer);
    return markdown;
  }

  function buildTurn(index, documentHtml) {
    const turn = el('div', 'turn');
    turn.dataset.turnId = 'turn-' + index;
    const question = el('div', 'question-wrapper');
    const questionMarkdown = el('ucs-fast-markdown');
    question.appendChild(questionMarkdown);
    question.insertAdjacentHTML('beforeend', button('copy-prompt-button', 'content_copy'));
    turn.appendChild(question);
    const summary = el('ucs-summary');
    turn.appendChild(summary);
    shadow(questionMarkdown, '<div class="markdown-document"><p>' + sentence(14) + '?</p></div>');
    upgradeButtons(question);
    const markdown = buildAnswer(summary, documentHtml);
    return { turn, markdown };
  }

  // ---- page skeleton ----------------------------------------------------
  const app = document.querySelector('ucs-standalone-app');
  const appRoot = shadow(app, '<style>.app{display:flex;height:100%}ucs-nav-panel{width:288px;flex:none;overflow:auto}ucs-results{flex:1;display:flex;flex-direction:column;min-width:0}</style><div class="app"><ucs-nav-panel></ucs-nav-panel><ucs-results></ucs-results></div>');

  let navHtml = '<div class="nav-panel">' + button('nav-panel-menu-button-in-container', 'menu') + '<div class="sections-container"><ul class="conversation-list">';
  for (let i = 0; i < opts.navRows; i++) {
    navHtml += '<li class="conversation-container"><a class="list-item' + (i === 0 ? ' selected' : '') + '" href="/u/0/global/home/cid/demo/r/session/s' + i + '"><span class="conversation-title">' + sentence(4) + '</span></a>' + button('conversation-menu', 'more_vert') + '</li>';
  }
  const navRoot = shadow(appRoot.querySelector('ucs-nav-panel'), navHtml + '</ul></div></div>');
  upgradeButtons(navRoot);

  const resultsRoot = shadow(appRoot.querySelector('ucs-results'), '<style>.chat-mode-scroller{flex:1;overflow:auto;height:calc(100vh - 120px)}ucs-conversation{display:block;max-width:760px;margin:0 auto}ucs-search-bar{display:block;max-width:760px;margin:0 auto;height:110px}</style><div class="chat-mode-scroller"><ucs-conversation></ucs-conversation></div><ucs-search-bar></ucs-search-bar>');
  const conversationRoot = shadow(resultsRoot.querySelector('ucs-conversation'), '<div class="main"></div>');
  const main = conversationRoot.querySelector('.main');
  for (let i = 0; i < opts.turns; i++) main.appendChild(buildTurn(i, answerDocumentHtml()).turn);

  const barRoot = shadow(resultsRoot.querySelector('ucs-search-bar'), '<form class="search-bar"><ucs-prosemirror-editor></ucs-prosemirror-editor><md-filled-tonal-icon-button class="send-button submit" aria-label="send"><md-icon>send</md-icon></md-filled-tonal-icon-button></form>');
  shadow(barRoot.querySelector('ucs-prosemirror-editor'), '<style>.ProseMirror{min-height:48px;outline:none;white-space:pre-wrap}p{margin:0}</style><div class="ProseMirror" contenteditable="true" translate="no"><p><br class="ProseMirror-trailingBreak"></p></div>');
  upgradeButtons(barRoot);
  const sendButton = barRoot.querySelector('.send-button');
  const scroller = resultsRoot.querySelector('.chat-mode-scroller');

  // ---- driver API -------------------------------------------------------
  function composedRoots() {
    const roots = [document];
    for (let i = 0; i < roots.length; i++) for (const node of roots[i].querySelectorAll('*')) if (node.shadowRoot) roots.push(node.shadowRoot);
    return roots;
  }
  const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  let streamed = opts.turns;
  window.__gveBench = {
    stats() {
      const roots = composedRoots();
      let elements = 0;
      for (const root of roots) elements += root.querySelectorAll('*').length;
      return { shadowRoots: roots.length - 1, elements, turns: main.querySelectorAll('div.turn').length };
    },
    deepCount(selector) {
      let n = 0;
      for (const root of composedRoots()) n += root.querySelectorAll(selector).length;
      return n;
    },
    composer() { return barRoot.querySelector('ucs-prosemirror-editor').shadowRoot.querySelector('.ProseMirror'); },
    focusComposer() { const c = this.composer(); c.focus(); const r = document.createRange(); r.selectNodeContents(c.querySelector('p')); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); return document.activeElement === app; },
    async stream({ durationMs, hz }) {
      const index = streamed++;
      const { turn, markdown } = buildTurn(index, '<style>.markdown-document p{margin:0 0 12px}</style><div class="markdown-document"><p></p></div>');
      main.appendChild(turn);
      sendButton.classList.remove('submit');
      sendButton.classList.add('stop');
      const documentNode = markdown.querySelector('.markdown-document');
      let paragraph = documentNode.querySelector('p');
      let text = document.createTextNode('');
      paragraph.appendChild(text);
      const ticks = Math.max(1, Math.round((durationMs / 1000) * hz));
      const start = performance.now();
      for (let tick = 1; tick <= ticks; tick++) {
        text.data += (text.data ? ' ' : '') + sentence(3);
        if (tick % 8 === 0) {
          paragraph = el('p');
          text = document.createTextNode('');
          paragraph.appendChild(text);
          documentNode.appendChild(paragraph);
        }
        if (tick % 40 === 0) {
          documentNode.insertAdjacentHTML('beforeend', '<ucs-code-block><pre><code>print(' + tick + ')\n</code></pre></ucs-code-block><p class="sources"><ucs-source-chip data-n="' + tick + '">source ' + tick + '</ucs-source-chip></p>');
          upgradeCode(markdown);
          upgradeChips(markdown);
        }
        scroller.scrollTop = scroller.scrollHeight;
        const wait = start + (tick * 1000) / hz - performance.now();
        if (wait > 0) await sleep(wait);
      }
      sendButton.classList.remove('stop');
      sendButton.classList.add('submit');
      await frame();
      return { ticks, elapsedMs: Math.round(performance.now() - start) };
    },
    async scrollThrough({ durationMs }) {
      const start = performance.now();
      scroller.scrollTop = 0;
      await frame();
      const max = scroller.scrollHeight - scroller.clientHeight;
      let frames = 0;
      while (performance.now() - start < durationMs) {
        const t = (performance.now() - start) / durationMs;
        scroller.scrollTop = Math.round(max * t);
        frames++;
        await frame();
      }
      scroller.scrollTop = max;
      await frame();
      return { frames, elapsedMs: Math.round(performance.now() - start) };
    },
    async frameLatency(samples) {
      const out = [];
      for (let i = 0; i < samples; i++) {
        const t = performance.now();
        await new Promise((resolve) => setTimeout(resolve, 0));
        out.push(performance.now() - t);
        await frame();
      }
      out.sort((a, b) => a - b);
      return { p50: out[Math.floor(out.length / 2)], p95: out[Math.floor(out.length * 0.95)], max: out[out.length - 1] };
    },
  };
  window.__gveReady = true;
})();
`;

export function enterpriseFixtureHtml(options: Partial<FixtureOptions> = {}): string {
  const opts: FixtureOptions = { ...DEFAULT_FIXTURE, ...options };
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Gemini Enterprise</title><style>${PAGE_STYLE}</style></head><body class="${opts.dark ? 'dark-theme' : ''}"><ucs-standalone-app></ucs-standalone-app><script>window.__gveFixtureOptions=${JSON.stringify(opts)};</script><script>${PAGE_SCRIPT}</script></body></html>`;
}
