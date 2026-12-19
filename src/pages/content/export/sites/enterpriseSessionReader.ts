/**
 * API-backed conversation read for Gemini Enterprise.
 *
 * The app already fetches the whole session through `widgetGetSession`
 * (`session.turns`). The MAIN-world bridge captures that response, so export
 * does not have to scroll the DOM or depend on every turn staying mounted.
 * DOM turns are still mapped in as selection hosts, keyed by the same
 * `data-turn-id` identity the DOM reader uses.
 */
import type {
  ContentExtractor,
  ExtractedContent,
} from '@/features/export/services/DOMContentExtractor';
import { escapeHtml } from '@/features/export/services/exportDomPolicy';
import type { ExportAttachment } from '@/features/export/types/export';
import enterpriseSite from '@/features/plugins/catalog/sites/gemini-enterprise/site.json';
import type { SiteAdapter } from '@/features/plugins/types';
import { escapeInlineMarkdown } from '@/features/researchPack/services/markdown';
import { renderPromptMarkdown } from '@/pages/content/prompt/promptMarkdownLoader';

import { throwIfExportCancelled } from '../exportCancellation';
import { extractMountedTurnContent } from './catalogMountedSnapshots';
import { createCatalogSnapshotAccumulator } from './catalogReaderMerge';
import {
  type CatalogSnapshot,
  catalogMessageIdentity,
  createCatalogSnapshot,
} from './catalogSnapshot';
import { withEnterpriseCitations } from './enterpriseGroundedAnswer';
import { hasEnterpriseResponseStatus } from './enterpriseResponseStatus';
import { requestEnterpriseSession } from './enterpriseSessionBridgeClient';

interface ApiQuery {
  readonly text: string;
  readonly attachments: ExportAttachment[];
  readonly partial: boolean;
}

interface ApiTurn {
  readonly id?: string;
  readonly query: ApiQuery;
  readonly answer: string;
  readonly hasAnswer: boolean;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function readQuery(value: unknown): ApiQuery | null {
  const query = asRecord(value);
  if (value != null && !query) return null;
  const parts = query?.parts ?? [];
  if (!Array.isArray(parts)) return null;
  const lines: string[] = [];
  const attachments: ExportAttachment[] = [];
  let partial = false;
  for (const raw of parts) {
    const part = asRecord(raw);
    if (!part) return null;
    if (typeof part.text === 'string' && part.text) lines.push(part.text);
    // Only the visible file label belongs in the export. Never copy a file URI or inline payload.
    const label = asRecord(part.fileData)?.displayName;
    if (typeof label === 'string' && label.trim()) {
      const name = label.trim().replace(/[\r\n]+/g, ' ');
      attachments.push({
        name,
        type: name.match(/\.([a-z0-9]{1,12})$/i)?.[1].toLowerCase() ?? 'file',
      });
    } else if (typeof part.text !== 'string' || part.fileData != null || part.inlineData != null) {
      partial = true;
    }
  }
  const text = typeof query?.text === 'string' && query.text.trim() ? query.text : lines.join('\n');
  if (query && !text.trim() && !attachments.length) {
    partial ||= Object.keys(query).some((key) => key !== 'text' && key !== 'parts');
    // Keep the question boundary so its answer cannot attach to the preceding prompt.
    if (partial) return { text: '📎', attachments, partial };
  }
  return { text, attachments, partial };
}

/** Enterprise occasionally embeds internal `[[section:...]]` markers inside reply text. */
function stripEnterpriseSectionMarkers(text: string): string {
  if (!text.includes('[[section:')) return text;
  let inFence = false;
  const lines = text.split('\n').map((line) => {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      return line;
    }
    if (inFence) return line;
    return line.replace(/\[\[section:[^\]\r\n]*\]\]/g, '\n\n');
  });
  return lines.join('\n').replace(/\n{3,}/g, '\n\n');
}

/** The visible answer is the last non-thought model text. */
function answerText(rawReplies: unknown): string | null {
  if (rawReplies == null) return '';
  if (!Array.isArray(rawReplies)) return null;
  let answer = '';
  let metadata: unknown;
  for (const rawReply of rawReplies) {
    const reply = asRecord(rawReply);
    if (!reply) return null;
    const grounded = asRecord(reply.groundedContent);
    const content = asRecord(grounded?.content);
    if (!content?.thought && grounded?.textGroundingMetadata)
      metadata = grounded.textGroundingMetadata;
    if (!content?.thought && typeof content?.text === 'string')
      answer = content.text.trim() ? content.text : answer;
  }
  return stripEnterpriseSectionMarkers(withEnterpriseCitations(answer, metadata));
}

function readTurns(raw: unknown): ApiTurn[] | null {
  if (!Array.isArray(raw)) return null;
  const turns: ApiTurn[] = [];
  for (const item of raw) {
    const turn = asRecord(item);
    if (!turn) return null;
    const query = readQuery(turn.query);
    const answer = answerText(
      asRecord(turn.detailedAssistAnswer)?.replies ?? asRecord(turn.detailedAnswer)?.replies,
    );
    if (query === null || answer === null) return null;
    turns.push({
      id: typeof turn.turnId === 'string' && turn.turnId.trim() ? turn.turnId : undefined,
      query,
      answer,
      hasAnswer: Boolean(turn.detailedAssistAnswer || turn.detailedAnswer || turn.assistAnswer),
    });
  }
  return turns;
}

/** An answer can omit the question or echo the same keyed prompt, including its files. */
function isSeparateAnswer(turn: ApiTurn, next: ApiTurn | undefined): boolean {
  if (turn.hasAnswer || !next?.hasAnswer || next.query.partial) return false;
  const { text, attachments } = next.query;
  if (!text && !attachments.length) return true;
  if (!turn.id || turn.id !== next.id || turn.query.partial) return false;
  return (
    text === turn.query.text &&
    attachments.length === turn.query.attachments.length &&
    attachments.every(({ name }, index) => name === turn.query.attachments[index].name)
  );
}

/** Only consume an adjacent answer. A later question must never replace an unanswered one. */
function pairTurns(turns: readonly ApiTurn[]) {
  const pairs = [];
  for (let index = 0; index < turns.length; index++) {
    const turn = turns[index];
    const next = turns[index + 1];
    const separateAnswer = isSeparateAnswer(turn, next);
    const reply = separateAnswer ? next : turn;
    if (separateAnswer) index++;
    pairs.push({
      turnId: reply.id || turn.id || `api-${pairs.length + 1}`,
      query: turn.query,
      assistantText: reply.answer,
    });
  }
  return pairs;
}

/** The API keeps the user's pasted Markdown escapes (`\#`, `\[`); the DOM view does not. */
function normalizeUserMarkdown(text: string): string {
  let inFence = false;
  return text
    .split('\n')
    .map((line) => {
      if (/^\s*```/.test(line)) {
        inFence = !inFence;
        return line;
      }
      if (inFence) return line;
      return line.replace(/\\([\\`*_{}[\]()#+\-.!>|~])/g, '$1');
    })
    .join('\n');
}

async function contentFor(
  text: string,
  attachments: ExportAttachment[] = [],
): Promise<ExtractedContent> {
  const value = text.trim();
  let html = '';
  if (value) {
    try {
      html = await renderPromptMarkdown(value);
    } catch {
      html = `<pre>${escapeHtml(value)}</pre>`;
    }
  }
  const labels = attachments.map(({ name }) => `📎 ${name}`);
  return {
    text: [labels.map(escapeInlineMarkdown).join('\n'), value].filter(Boolean).join('\n\n'),
    html: labels.map((label) => `<p>${escapeHtml(label)}</p>`).join('') + html,
    attachments,
    hasImages: false,
    hasFormulas: /\$[^$\n]+\$|\\\(|\\\[|\\begin\{/.test(value),
    hasTables: /(^|\n)\s*\|.*\|/.test(value),
    hasCode: /```/.test(value),
  };
}

function snapshotFor(
  role: 'user' | 'assistant',
  messageKey: string,
  turnId: string,
  content: ExtractedContent,
  host: HTMLElement,
): CatalogSnapshot {
  const nativeId = catalogMessageIdentity(messageKey, turnId, role);
  return createCatalogSnapshot({ id: nativeId, nativeId, role, content, element: host });
}

function hostTurnMap(): Map<string, HTMLElement> {
  const hosts = new Map<string, HTMLElement>();
  for (const element of Array.from(
    document.querySelectorAll<HTMLElement>('div.turn[data-turn-id]'),
  )) {
    const id = element.getAttribute('data-turn-id');
    if (id) hosts.set(id, element);
  }
  return hosts;
}

/**
 * Map mounted stopped/banned assistant hosts by `data-turn-id`. Returns `null`
 * when any status turn lacks a unique turn key, signaling full DOM fallback.
 */
function mountedStatusHosts(site: SiteAdapter): Map<string, HTMLElement> | null {
  const hosts = new Map<string, HTMLElement>();
  for (const summary of Array.from(
    document.querySelectorAll<HTMLElement>(site.selectors.assistantTurn),
  )) {
    if (!hasEnterpriseResponseStatus(summary)) continue;
    const turnId = summary.closest('div.turn[data-turn-id]')?.getAttribute('data-turn-id')?.trim();
    if (!turnId || hosts.has(turnId)) return null;
    hosts.set(turnId, summary);
  }
  return hosts;
}

/**
 * Read the current session through the app's own API response.
 *
 * When a mounted turn carries a host stopped/policy-violation banner, only
 * that turn is overridden from the DOM so unaffected turns keep their raw
 * API Markdown. Null means "not available / stale / wrong conversation" or an
 * unkeyed status banner; the caller then keeps the DOM virtual read fallback.
 */
export async function readEnterpriseSessionSnapshots(
  site: SiteAdapter,
  signal?: AbortSignal,
  extractor?: ContentExtractor,
): Promise<{ snapshots: CatalogSnapshot[]; partial: boolean } | null> {
  if (site.id !== enterpriseSite.id) return null;
  const initialStatusHosts = mountedStatusHosts(site);
  // Cannot map a status banner to a single API turn (or no DOM extractor provided).
  if (initialStatusHosts === null || (initialStatusHosts.size > 0 && !extractor)) return null;

  const pathname = location.pathname;
  const currentId = site.conversationIdPattern
    ? new RegExp(site.conversationIdPattern).exec(pathname)?.[1]
    : undefined;
  if (!currentId) return null;
  const payload = await requestEnterpriseSession(signal);
  throwIfExportCancelled(signal);
  if (payload?.pathname !== pathname || location.pathname !== pathname) return null;
  const statusHosts = mountedStatusHosts(site);
  if (statusHosts === null || (statusHosts.size > 0 && !extractor)) return null;
  const session = asRecord(payload.session);
  const requestId = payload.sessionId?.split('/').at(-1);
  const responseId = typeof session?.name === 'string' ? session.name.split('/').at(-1) : undefined;
  if ((requestId || responseId) !== currentId || (responseId && responseId !== currentId))
    return null;
  const turns = readTurns(session?.turns);
  if (!turns?.length) return null;

  const pairs = pairTurns(turns);
  const pairIds = new Set(pairs.map((pair) => pair.turnId));
  for (const turnId of statusHosts.keys()) {
    if (!pairIds.has(turnId)) return null;
  }

  const messageKey = site.export?.messageKey ?? 'data-turn-id';
  const hostMap = hostTurnMap();
  const overridden = new Set<string>();
  const snapshots: CatalogSnapshot[] = [];

  for (const pair of pairs) {
    const turnHost = hostMap.get(pair.turnId);
    const statusHost = statusHosts.get(pair.turnId);
    const userHost =
      turnHost?.querySelector<HTMLElement>('.question-wrapper') ??
      turnHost ??
      document.createElement('div');
    const assistantHost =
      statusHost ??
      turnHost?.querySelector<HTMLElement>('ucs-summary') ??
      turnHost ??
      document.createElement('div');
    const statusOverride =
      statusHost && extractor
        ? extractMountedTurnContent(site, statusHost, 'assistant', extractor)
        : undefined;
    if (statusOverride) overridden.add(pair.turnId);
    const [userContent, assistantContent] = await Promise.all([
      contentFor(normalizeUserMarkdown(pair.query.text), pair.query.attachments),
      statusOverride ? Promise.resolve(statusOverride.content) : contentFor(pair.assistantText),
    ]);
    throwIfExportCancelled(signal);
    if (location.pathname !== pathname) return null;
    if (userContent.text || userContent.html) {
      snapshots.push(snapshotFor('user', messageKey, pair.turnId, userContent, userHost));
    }
    if (assistantContent.text || assistantContent.html) {
      snapshots.push(
        snapshotFor('assistant', messageKey, pair.turnId, assistantContent, assistantHost),
      );
    }
  }

  const finalStatusHosts = mountedStatusHosts(site);
  if (!snapshots.length || finalStatusHosts === null) return null;
  for (const turnId of finalStatusHosts.keys()) {
    if (!overridden.has(turnId)) return null;
  }
  // A session is one ordered window. Apply the same conflicting-key policy as virtual reads.
  const accumulator = createCatalogSnapshotAccumulator();
  accumulator.collect(snapshots);
  return {
    snapshots: accumulator.snapshots(),
    partial: accumulator.uncertain() || turns.some((turn) => turn.query.partial),
  };
}
