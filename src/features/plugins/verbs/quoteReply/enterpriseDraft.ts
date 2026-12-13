import { findEnterpriseComposer } from '@/core/services/composer/enterprise';
import { COMPOSER_QUOTE_CLASSES, composerQuoteClasses } from '@/core/ui/composerQuotes';
import { DARK_READER_SKIP_CLASS } from '@/core/ui/darkReader';
import type { SiteAdapter } from '@/features/plugins/types';
import composerCss from '@/styles/contentStyle/021-quote-composer.css?raw';

function plainParagraph(block: Element): string | null {
  if (!(block instanceof HTMLParagraphElement)) return null;
  if (
    block.childElementCount &&
    !(
      block.childElementCount === 1 &&
      block.lastChild instanceof HTMLBRElement &&
      block.lastChild.classList.contains('ProseMirror-trailingBreak')
    )
  )
    return null;
  const text = block.textContent ?? '';
  return /[\r\n]/.test(text) ? null : text;
}

// ProseMirror owns the editable DOM. Target the same runs as Gemini with numeric
// positions in a sibling sheet. No draft content or editor attributes enter CSS.
function quoteCss(field: HTMLElement): string {
  const classes = composerQuoteClasses(Array.from(field.children, plainParagraph));
  if (!classes.some((line) => line.length)) return '';
  let css = composerCss;
  for (const name of COMPOSER_QUOTE_CLASSES) {
    const selectors = classes.flatMap((line, i) =>
      line.includes(name) ? [`.ProseMirror > p:nth-child(${i + 1})`] : [],
    );
    css = css.replaceAll('.' + name, selectors.join(', '));
  }
  return css;
}

export function enterpriseDraftQuotes(doc: Document, adapter: SiteAdapter) {
  if (!adapter.selectors.composer) return null;
  const selector = adapter.selectors.composer;
  const style = doc.createElement('style');
  style.dataset.gvPluginScope = 'quoteReply';
  style.classList.add(DARK_READER_SKIP_CLASS);
  let field: HTMLElement | null = null;

  function paint() {
    const root = field?.getRootNode();
    const css = field && root instanceof ShadowRoot ? quoteCss(field) : '';
    if (
      !css ||
      !(root instanceof ShadowRoot) ||
      root.querySelectorAll('.ProseMirror').length !== 1
    ) {
      style.remove();
      return;
    }
    if (style.textContent !== css) style.textContent = css;
    if (style.parentNode !== root) root.append(style);
  }

  const editorChanged = (node: Node) =>
    node instanceof Element &&
    node !== style &&
    (node.matches(selector) ||
      node.shadowRoot?.querySelector(selector) ||
      node.querySelector(selector));

  function sync(records?: MutationRecord[]) {
    // Resolve the page-wide unique editor on mount changes only. Ordinary typing
    // and streaming replies should never cause a fresh scan of the entire page.
    if (
      !records ||
      (field && !field.isConnected) ||
      (!field &&
        records.some(({ target }) =>
          (target instanceof Element ? target : target.parentElement)?.closest(selector),
        )) ||
      records.some(
        (r) =>
          Array.from(r.addedNodes).some(editorChanged) ||
          Array.from(r.removedNodes).some(editorChanged),
      )
    ) {
      field = findEnterpriseComposer(adapter, doc);
    } else if (!records.some(({ target }) => field?.contains(target))) {
      return;
    }
    paint();
  }

  sync();
  return { sync, stop: () => style.remove() };
}
