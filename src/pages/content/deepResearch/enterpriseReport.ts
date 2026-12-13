import { enterpriseChatRoute, isEnterpriseDocument } from '@/core/services/enterpriseChatRoute';
import { stripExportArtifacts } from '@/features/export/services/exportDomPolicy';

import {
  cloneMountedTurn,
  rewriteEnterpriseCitationChips,
} from '../export/sites/catalogMountedSnapshots';

/** Research has its own URL. Do not admit it to the chat storage or history readers. */
export function isResearchPage(): boolean {
  const base = /^(.+)\/r\/research\/[^/]+\/?$/.exec(location.pathname)?.[1];
  const route = base && enterpriseChatRoute(base);
  return !!route && !route.session && isEnterpriseDocument(document);
}

function only(root: ParentNode | null | undefined, selector: string): HTMLElement | null {
  const nodes = root?.querySelectorAll<HTMLElement>(selector);
  return nodes?.length === 1 ? nodes[0] : null;
}

export function researchSurface(host: HTMLElement) {
  const turn = host.parentElement;
  const turnId = turn?.getAttribute('data-turn-id');
  if (
    !turnId ||
    !turn?.matches('.turn') ||
    !host.isConnected ||
    host.closest('[hidden],[inert],[aria-hidden=true],[aria-busy=true]')
  )
    return null;
  const root = host.shadowRoot;
  const report = only(root, '.summary > .research-report');
  if (!report || report.closest('[hidden],[inert],[aria-hidden=true],[aria-busy=true]'))
    return null;
  const footer = only(root, '.summary-container > ucs-answer-footer')?.shadowRoot;
  const container = only(footer, '.export-button-container');
  const menu = only(container, 'md-menu.export-menu');
  const trigger = only(container, 'md-icon-button.export-button');
  if (
    !trigger?.id ||
    !menu ||
    menu.getAttribute('anchor') !== trigger.id ||
    trigger.matches('[disabled],[aria-disabled=true]') ||
    menu.matches('[disabled],[aria-disabled=true]') ||
    !menu.querySelector('md-menu-item.export-to-pdf,md-menu-item.export-to-docx')
  )
    return null;
  const details = only(root, '.summary > .research-details:has(.section-blocks > .section-block)');
  return { host, turnId, report, details, menu, trigger, path: location.pathname };
}

export type ResearchSurface = NonNullable<ReturnType<typeof researchSurface>>;

export function sameSurface(surface: ResearchSurface, next: ResearchSurface | null) {
  return (
    next?.path === surface.path &&
    next.turnId === surface.turnId &&
    next.host === surface.host &&
    next.report === surface.report &&
    next.details === surface.details &&
    next.trigger === surface.trigger &&
    next.menu === surface.menu
  );
}

/** Only the ordered blocks inside the chosen section. The research plan,
 * neighboring turns, player, navigation and action menu are never copied. */
export function captureResearchSection(section: HTMLElement, steps = false): HTMLElement | null {
  const blocks = section.querySelectorAll<HTMLElement>('.section-blocks > .section-block');
  if (!blocks.length || section.matches('[hidden],[inert],[aria-hidden=true],[aria-busy=true]'))
    return null;
  const content = document.createElement('div');
  for (const block of blocks) {
    const streamer = only(block, '.block-content > ucs-text-streamer');
    const answer = only(streamer?.shadowRoot, 'ucs-response-markdown');
    const fast = only(answer?.shadowRoot, 'ucs-fast-markdown');
    const body = only(fast?.shadowRoot, '.markdown-document');
    if (
      !body ||
      block.matches('[hidden],[aria-busy=true]') ||
      (!steps && block.classList.contains('collapsed'))
    )
      return null;
    const copy = cloneMountedTurn(body);
    rewriteEnterpriseCitationChips(copy);
    stripExportArtifacts(copy);
    for (const control of copy.querySelectorAll(
      '[data-gv-component],[data-gv-layer],.sr-only,[role=button],iframe',
    ))
      control.remove();
    for (const a of copy.querySelectorAll<HTMLAnchorElement>('a[href]')) {
      const href = a.getAttribute('href')!;
      const url = URL.canParse(href) ? new URL(href) : null;
      if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password)
        a.replaceWith(...Array.from(a.childNodes));
    }
    if (!copy.textContent.trim()) return null;
    if (steps) {
      const heading = only(block, '.block-header .header-text')?.textContent.trim();
      if (heading) {
        const h = document.createElement('h2');
        h.textContent = heading;
        content.append(h);
      }
    }
    content.append(...Array.from(copy.childNodes));
  }
  return content;
}
