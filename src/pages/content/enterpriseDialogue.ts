import { ENTERPRISE_SITE_ID, enterpriseSession } from '@/core/services/enterpriseChatRoute';
import { requireBundledSiteAdapter } from '@/features/plugins/catalog/sites';
import { turnSummary } from '@/features/timeline/adapters/catalog/turnHash';
import { enterprisePromptBody } from '@/features/timeline/enterprisePromptBody';

import { buildCatalogExportAdapter } from './export/adapter/platform/catalog';
import { readCatalogConversation } from './export/sites/catalogReader';
import { type CatalogSnapshot, catalogMessageIdentity } from './export/sites/catalogSnapshot';
import { hasMountedEnterpriseStatus } from './export/sites/enterpriseResponseStatus';

const site = requireBundledSiteAdapter(ENTERPRISE_SITE_ID);

interface Exchange {
  user: string;
  assistant?: string;
}

function matchesPrompt(row: HTMLElement, snapshot: CatalogSnapshot): boolean {
  const wrapper = row.querySelector<HTMLElement>(site.selectors.userTurn);
  if (!wrapper) return false;
  const text = turnSummary(enterprisePromptBody(wrapper) ?? wrapper);
  if (!text) return false;
  if (text === snapshot.text.replace(/\s+/g, ' ').trim()) return true;
  // A question can be displayed as rich text. Read the export renderer's inert fragment only.
  const template = document.createElement('template');
  template.innerHTML = snapshot.content.html;
  return text === template.content.textContent?.replace(/\s+/g, ' ').trim();
}

/** Fork and IDE transfers require a complete, ordered text history from the same tab.
 * Unlike a human-readable export they cannot substitute labels for files or guess a turn. */
export async function readEnterpriseDialogue(
  signal: AbortSignal,
  through?: string,
): Promise<Exchange[] | null> {
  const expectedUrl = location.href;
  const key = site.export?.messageKey;
  const generating = site.export?.generating;
  const blocked = () =>
    signal.aborted ||
    location.href !== expectedUrl ||
    hasMountedEnterpriseStatus(site.id) ||
    !!(generating && document.querySelector(generating));
  if (!key || !enterpriseSession(expectedUrl) || blocked()) return null;
  const { snapshots, completeness } = await readCatalogConversation(
    site,
    buildCatalogExportAdapter(site),
    { expectedUrl, signal },
  );
  if (blocked() || completeness !== 'complete' || !snapshots.length) return null;
  const ids = new Set<string>();
  const history: Exchange[] = [];
  const target = through === undefined ? undefined : catalogMessageIdentity(key, through, 'user');
  const mounted = new Map<string, HTMLElement>();
  for (const row of document.querySelectorAll<HTMLElement>('div.turn[data-turn-id]')) {
    const id = catalogMessageIdentity(key, row.dataset.turnId ?? '', 'user');
    if (mounted.has(id)) return null;
    mounted.set(id, row);
  }
  if (target !== undefined && !mounted.has(target)) return null;
  for (let i = 0; i < snapshots.length; i += 2) {
    const question = snapshots[i],
      reply = snapshots[i + 1];
    const id = question.nativeId;
    if (
      question.role !== 'user' ||
      !id?.endsWith(':user') ||
      ids.has(id) ||
      !question.text.trim() ||
      question.content.attachments.length ||
      question.content.hasImages
    )
      return null;
    ids.add(id);
    const row = mounted.get(id);
    if (row && !matchesPrompt(row, question)) return null;
    if (id === target) {
      if (snapshots.slice(i + 1).some((s) => s.nativeId === id)) return null;
      history.push({ user: question.text });
      return history;
    }
    if (
      !reply ||
      reply.role !== 'assistant' ||
      reply.nativeId !== id.replace(/:user$/, ':assistant') ||
      !reply.text.trim() ||
      reply.content.attachments.length ||
      reply.content.hasImages
    )
      return null;
    history.push({ user: question.text, assistant: reply.text });
  }
  if (target !== undefined) return null;
  // A session capture may predate the latest send. Never transmit that stale prefix as a full chat.
  if (!mounted.size || [...mounted.keys()].some((id) => !ids.has(id))) return null;
  return history;
}
