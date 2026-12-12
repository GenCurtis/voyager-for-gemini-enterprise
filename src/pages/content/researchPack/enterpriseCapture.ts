import { ENTERPRISE_SITE_ID, enterpriseSession } from '@/core/services/enterpriseChatRoute';
import { createContentExtractor } from '@/features/export/services/DOMContentExtractor';
import { stripExportArtifacts } from '@/features/export/services/exportDomPolicy';
import { requireBundledSiteAdapter } from '@/features/plugins/catalog/sites';
import { normalizeCitationUrl } from '@/features/researchPack/services/citations';
import { enterpriseResearchPackPage } from '@/features/researchPack/services/enterprisePack';
import type {
  ResearchPackCitation,
  ResearchPackDraftItem,
} from '@/features/researchPack/services/types';
import { enterprisePromptBody } from '@/features/timeline/enterprisePromptBody';

import { EnterpriseAnswerDom, allowsEnterpriseRange } from '../enterpriseAnswerDom';
import { buildCatalogExportAdapter } from '../export/adapter/platform/catalog';
import {
  cloneMountedTurn,
  rewriteEnterpriseCitationChips,
} from '../export/sites/catalogMountedSnapshots';

const site = requireBundledSiteAdapter(ENTERPRISE_SITE_ID);
const controls = [
  site.selectors.thinkingBlock,
  '[role="button"]:not(.gv-highlight-mark), [hidden], [inert], [aria-hidden="true"]',
  '[data-gv-component], [data-gv-layer], [contenteditable], [role="status"]',
].join(',');

/** Only flatten the confirmed Markdown root, never the summary or question toolbar. */
function copyBody(root: HTMLElement, user: boolean): HTMLElement {
  const body = cloneMountedTurn(root, user);
  if (!user) rewriteEnterpriseCitationChips(body);
  stripExportArtifacts(body);
  body.querySelectorAll(controls).forEach((node) => node.remove());
  return body;
}

/** A selection may begin and end inside the link's text node. Partial labels are not citations. */
function fullySelected(link: HTMLAnchorElement, range: Range): boolean {
  if (!range.intersectsNode(link)) return false;
  const walker = document.createTreeWalker(link, NodeFilter.SHOW_TEXT);
  let found = false;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent?.trim()) continue;
    if (!range.isPointInRange(node, 0) || !range.isPointInRange(node, node.textContent.length))
      return false;
    found = true;
  }
  return found;
}

/** Only the full-answer branch may edit links, on a detached clone before serialization. */
function readLinks(root: HTMLElement, range?: Range): ResearchPackCitation[] {
  const sources: ResearchPackCitation[] = [];
  for (const link of root.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    if (range && !fullySelected(link, range)) continue;
    const url = normalizeCitationUrl(link.getAttribute('href') ?? '');
    const target = url && new URL(url);
    if (
      !target ||
      target.hostname === location.hostname ||
      link.username ||
      link.password ||
      target.username ||
      target.password
    ) {
      if (!range) link.removeAttribute('href');
      continue;
    }
    // Never carry a redirect's own query string into the answer Markdown.
    if (!range && link.hostname !== target.hostname) link.href = target.href;
    sources.push({ url: target.href, title: link.textContent?.trim() ?? '' });
  }
  return sources;
}

/** Synchronous click-time read. A failed excerpt must never fall back to the full answer. */
export function captureEnterpriseAnswer(
  host: HTMLElement,
  selectedText: string,
  validatedRange?: Range,
): ResearchPackDraftItem | null {
  const session = enterpriseSession(location.href);
  if (
    !session ||
    !host.isConnected ||
    enterpriseResearchPackPage(location.href)?.session !== session.id
  )
    return null;
  const dom = new EnterpriseAnswerDom();
  const turn = dom.answerFor(host);
  if (!turn) return null;

  const excerpt = selectedText.length > 0;
  let text = selectedText.trim();
  let citations: ResearchPackCitation[] = [];
  if (validatedRange) {
    if (
      !allowsEnterpriseRange(turn.assistantRoot, validatedRange, { allowLinks: true }) ||
      !text ||
      validatedRange.toString().trim() !== text
    )
      return null;
    citations = readLinks(turn.assistantRoot, validatedRange);
  } else if (!excerpt) {
    const answer = copyBody(turn.assistantRoot, false);
    citations = readLinks(answer);
    text = createContentExtractor(buildCatalogExportAdapter(site))
      .extractAssistantContent(answer)
      .text.trim();
  }
  if (!text) return null;
  const prompt = enterprisePromptBody(turn.userElement);
  return {
    text,
    excerpt,
    prompt: prompt && !prompt.closest(controls) ? copyBody(prompt, true).textContent.trim() : '',
    sourceTitle: dom.titleFor(session.key) ?? '',
    sourceUrl: location.origin + session.path,
    platform: ENTERPRISE_SITE_ID,
    citations,
  };
}
