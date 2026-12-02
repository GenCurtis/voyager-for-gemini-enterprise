/**
 * API-backed conversation read for Gemini Enterprise.
 *
 * The app already fetches the whole session through `widgetGetSession`
 * (`session.turns`). The MAIN-world bridge captures that response, so export
 * does not have to scroll the DOM or depend on every turn staying mounted.
 * DOM turns are still mapped in as selection hosts, keyed by the same
 * `data-turn-id` identity the DOM reader uses.
 */
import type { ExtractedContent } from '@/features/export/services/DOMContentExtractor';
import enterpriseSite from '@/features/plugins/catalog/sites/gemini-enterprise/site.json';
import type { SiteAdapter } from '@/features/plugins/types';
import { renderPromptMarkdown } from '@/pages/content/prompt/promptMarkdownLoader';

import { throwIfExportCancelled } from '../exportCancellation';
import {
  type CatalogSnapshot,
  catalogMessageIdentity,
  createCatalogSnapshot,
} from './catalogSnapshot';
import { withEnterpriseCitations } from './enterpriseGroundedAnswer';
import { hasMountedEnterpriseStatus } from './enterpriseResponseStatus';
import { requestEnterpriseSession } from './enterpriseSessionBridgeClient';

interface ApiPair {
  readonly turnId: string;
  readonly userText: string;
  readonly assistantText: string;
}

interface ApiTurn {
  readonly id?: string;
  readonly query: string;
  readonly answer: string;
  readonly hasAnswer: boolean;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function queryText(query: Record<string, unknown> | undefined): string | null {
  if (typeof query?.text === 'string') return query.text;
  if (query?.parts == null) return '';
  if (!Array.isArray(query.parts)) return null;
  const parts = query.parts.map((part: unknown) => asRecord(part));
  if (parts.some((part) => !part)) return null;
  return parts
    .flatMap((part) => (typeof part?.text === 'string' && part.text ? [part.text] : []))
    .join('\n');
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
  return withEnterpriseCitations(answer, metadata);
}

function readTurns(raw: unknown): ApiTurn[] | null {
  if (!Array.isArray(raw)) return null;
  const turns: ApiTurn[] = [];
  for (const item of raw) {
    const turn = asRecord(item);
    if (!turn) return null;
    const query = queryText(asRecord(turn.query));
    const answer = answerText(
      asRecord(turn.detailedAssistAnswer)?.replies ?? asRecord(turn.detailedAnswer)?.replies,
    );
    if (query === null || answer === null) return null;
    turns.push({
      id: typeof turn.turnId === 'string' ? turn.turnId : undefined,
      query,
      answer,
      hasAnswer: Boolean(turn.detailedAssistAnswer || turn.detailedAnswer || turn.assistAnswer),
    });
  }
  return turns;
}

function pairTurns(turns: readonly ApiTurn[]): ApiPair[] {
  const pairs: ApiPair[] = [];
  let pendingUser: { text: string; turnId?: string } | null = null;

  for (const turn of turns) {
    if (!turn.hasAnswer) {
      pendingUser = { text: turn.query, turnId: turn.id };
      continue;
    }
    const userText = pendingUser?.text || turn.query;
    const assistantText = turn.answer;
    if (!userText && !assistantText) {
      pendingUser = null;
      continue;
    }
    pairs.push({
      turnId: turn.id || pendingUser?.turnId || `api-${pairs.length + 1}`,
      userText,
      assistantText,
    });
    pendingUser = null;
  }

  // A trailing user turn without an answer is still a real prompt in the session.
  if (pendingUser?.text) {
    pairs.push({
      turnId: pendingUser.turnId || `api-${pairs.length + 1}`,
      userText: pendingUser.text,
      assistantText: '',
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

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function contentFor(text: string): Promise<ExtractedContent> {
  const value = text.trim();
  let html = '';
  if (value) {
    try {
      html = await renderPromptMarkdown(value);
    } catch {
      html = `<pre>${escapeHtml(value)}</pre>`;
    }
  }
  return {
    text: value,
    html,
    attachments: [],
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
 * Read the current session through the app's own API response.
 *
 * Null means "not available / stale / wrong conversation"; the caller then
 * keeps the existing DOM virtual read as a fallback.
 */
export async function readEnterpriseSessionSnapshots(
  site: SiteAdapter,
  signal?: AbortSignal,
): Promise<CatalogSnapshot[] | null> {
  if (site.id !== enterpriseSite.id) return null;
  // The host's final stopped/withdrawn presentation takes precedence over a session snapshot.
  if (hasMountedEnterpriseStatus(site.id)) return null;

  const pathname = location.pathname;
  const currentId = site.conversationIdPattern
    ? new RegExp(site.conversationIdPattern).exec(pathname)?.[1]
    : undefined;
  if (!currentId) return null;
  const payload = await requestEnterpriseSession(signal);
  throwIfExportCancelled(signal);
  if (payload?.pathname !== pathname || location.pathname !== pathname) return null;
  const session = asRecord(payload.session);
  const requestId = payload.sessionId?.split('/').at(-1);
  const responseId = typeof session?.name === 'string' ? session.name.split('/').at(-1) : undefined;
  if ((requestId || responseId) !== currentId || (responseId && responseId !== currentId))
    return null;
  const turns = readTurns(session?.turns);
  if (!turns?.length) return null;

  const pairs = pairTurns(turns);
  if (pairs.length === 0) return null;

  const messageKey = site.export?.messageKey ?? 'data-turn-id';
  const hostMap = hostTurnMap();
  const snapshots: CatalogSnapshot[] = [];

  for (const pair of pairs) {
    const turnHost = hostMap.get(pair.turnId);
    const userHost =
      turnHost?.querySelector<HTMLElement>('.question-wrapper') ??
      turnHost ??
      document.createElement('div');
    const assistantHost =
      turnHost?.querySelector<HTMLElement>('ucs-summary') ??
      turnHost ??
      document.createElement('div');
    const [userContent, assistantContent] = await Promise.all([
      contentFor(normalizeUserMarkdown(pair.userText)),
      contentFor(pair.assistantText),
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

  return snapshots.length > 0 && !hasMountedEnterpriseStatus(site.id) ? snapshots : null;
}
