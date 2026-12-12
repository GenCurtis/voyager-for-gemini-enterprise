import { enterpriseSession, isEnterpriseDocument } from '@/core/services/enterpriseChatRoute';
import site from '@/features/plugins/catalog/sites/gemini-enterprise/site.json';
import type { PluginScope } from '@/features/plugins/runtime/pluginScope';

import { hasEnterpriseResponseStatus } from '../export/sites/enterpriseResponseStatus';

const { assistantTurn, thinkingBlock } = site.selectors;
const exclude = [
  thinkingBlock,
  '[contenteditable], [role="button"], [role="textbox"], [hidden], [aria-hidden="true"], [data-gv-component]',
  'a, button, pre, code, math, .katex, .math-inline, .math-block, [data-latex], [data-math]',
].join(', ');

// CommonMark cannot open emphasis between a letter and punctuation, or close it
// between punctuation and a letter. Require that specific failure at every pair.
// Ambiguous notation, rich text, escaped markers and partial pairs stay literal.
function punctuatedBold(text: string): string[] | undefined {
  if (!text.includes('**') || /[\\`$<>[\]\r\n]/u.test(text)) return;
  const parts = text.split('**');
  if (parts.length % 2 === 0 || parts.some((part) => part.includes('*'))) return;
  for (let i = 1; i < parts.length; i += 2) {
    const phrase = parts[i];
    // Keep adjacent runs literal. Splitting off whitespace alone would let the
    // exporter's inline serializer collapse it into a single space.
    if (i > 1 && !parts[i - 1].trim()) return;
    if (phrase.trim() !== phrase || !/\p{L}/u.test(phrase)) return;
    const opening = /\p{L}$/u.test(parts[i - 1]) && /^[「『《【（“‘]/u.test(phrase);
    const closing = /^\p{L}/u.test(parts[i + 1]) && /[」』》】）”’，。；：？！]$/u.test(phrase);
    if (!opening && !closing) return;
  }
  return parts;
}

// Keep the literal markers in the selection and in the exporter's inline text.
// A <strong> here would introduce a second pair of Markdown delimiters.
function render(p: HTMLParagraphElement, parts: string[]): HTMLSpanElement[] {
  const fragment = document.createDocumentFragment();
  const spans: HTMLSpanElement[] = [];
  function append(text: string, style: string) {
    const span = document.createElement('span');
    span.className = 'gv-enterprise-markdown-fix';
    span.style.cssText = style;
    span.textContent = text;
    spans.push(span);
    fragment.append(span);
  }
  const markerStyle = 'font-size:0;line-height:0;letter-spacing:0';
  parts.forEach((part, i) => {
    if (i % 2 === 0) {
      if (part) fragment.append(part);
      return;
    }
    append('**', markerStyle);
    append(part, 'font-weight:700');
    append('**', markerStyle);
  });
  p.replaceChildren(fragment);
  return spans;
}

export function activateEnterpriseMarkdownFix(scope: PluginScope): void {
  if (scope.isDisposed || !isEnterpriseDocument(document)) return;
  const repaired = new Map<HTMLParagraphElement, HTMLSpanElement[]>();
  const restore = (p: HTMLParagraphElement, spans: HTMLSpanElement[]) => {
    repaired.delete(p);
    // Unwrap the current content only. The host may have replaced or edited it.
    if (spans.every((span) => span.parentNode !== p)) return;
    for (const span of spans) {
      if (span.parentNode === p) span.replaceWith(...span.childNodes);
    }
    if (!p.childElementCount) p.normalize();
  };

  function scan(summary: Element) {
    if (!summary.isConnected || !summary.shadowRoot || !enterpriseSession(location.href)) return;
    const footer = summary.shadowRoot.querySelector('ucs-answer-footer');
    if (
      !footer?.shadowRoot?.querySelector('.utility-buttons.more-options-button') ||
      hasEnterpriseResponseStatus(summary)
    )
      return;
    for (const response of summary.shadowRoot.querySelectorAll('ucs-response-markdown')) {
      const fast = response.shadowRoot?.querySelector('ucs-fast-markdown');
      if (!fast?.shadowRoot) continue;
      for (const p of fast.shadowRoot.querySelectorAll<HTMLParagraphElement>(
        '.markdown-document > p',
      )) {
        if (p.childNodes.length !== 1 || !(p.firstChild instanceof Text)) continue;
        const parts = punctuatedBold(p.firstChild.data);
        if (parts && !p.matches('[tabindex], [role]') && !p.closest(exclude)) {
          repaired.set(p, render(p, parts));
        }
      }
    }
  }

  const pending = new Set<Element>();
  scope.effect(() => () => {
    pending.clear();
    repaired.forEach((spans, p) => restore(p, spans));
  });
  document.querySelectorAll(assistantTurn).forEach(scan);
  const flush = () => {
    pending.forEach(scan);
    pending.clear();
  };
  scope.observe(
    document.body,
    { childList: true, characterData: true, subtree: true },
    (records) => {
      if (scope.isDisposed) return;
      if (records.some((record) => record.removedNodes.length)) {
        for (const [p, spans] of repaired) {
          if (!p.isConnected || spans.some((span) => span.parentNode !== p)) restore(p, spans);
        }
      }
      const scheduled = pending.size > 0;
      for (const record of records) {
        const node = record.target;
        const target =
          node instanceof ShadowRoot
            ? node.host
            : node instanceof Element
              ? node
              : node.parentElement;
        // A host update inside a marker must not inherit its zero font size.
        const parent = target?.parentElement;
        if (parent instanceof HTMLParagraphElement) {
          const spans = repaired.get(parent);
          if (spans) restore(parent, spans);
        }
        const summary = target?.closest(assistantTurn);
        if (summary) {
          pending.add(summary);
          continue;
        }
        for (const child of record.addedNodes) {
          if (!(child instanceof Element)) continue;
          if (child.matches(assistantTurn)) pending.add(child);
          else
            (child.shadowRoot ?? child)
              .querySelectorAll(assistantTurn)
              .forEach((turn) => pending.add(turn));
        }
      }
      if (!scheduled && pending.size) scope.timer(flush, 120);
    },
  );
}
