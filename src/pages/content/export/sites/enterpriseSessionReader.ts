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

import { type CatalogSnapshot, snapshotFingerprint } from './catalogReaderMerge';
import type {
  EnterpriseApiSession,
  EnterpriseApiTurn,
  EnterpriseSessionPayload,
} from './enterpriseSessionBridgeClient';
import { requestEnterpriseSession } from './enterpriseSessionBridgeClient';

interface ApiPair {
  readonly turnId: string;
  readonly userText: string;
  readonly assistantText: string;
}

function textOfQuery(turn: EnterpriseApiTurn): string {
  if (typeof turn.query?.text === 'string') return turn.query.text;
  const parts = turn.query?.parts ?? [];
  return parts
    .map((part) => (typeof part.text === 'string' ? part.text : ''))
    .filter(Boolean)
    .join('\n');
}

function isAssistantTurn(turn: EnterpriseApiTurn): boolean {
  return Boolean(turn.detailedAssistAnswer || turn.detailedAnswer || turn.assistAnswer);
}

/** The visible answer is the last non-thought model text; earlier entries are reasoning/tool turns. */
function finalAnswerText(turn: EnterpriseApiTurn): string {
  const replies = turn.detailedAssistAnswer?.replies ?? turn.detailedAnswer?.replies ?? [];
  const texts = replies
    .map((reply) => reply.groundedContent?.content)
    .filter((content): content is NonNullable<typeof content> =>
      Boolean(content && typeof content.text === 'string' && !content.thought),
    )
    .map((content) => content.text!.trim())
    .filter(Boolean);
  return texts.length > 0 ? texts[texts.length - 1] : '';
}

function pairTurns(turns: ReadonlyArray<EnterpriseApiTurn>): ApiPair[] {
  const pairs: ApiPair[] = [];
  let pendingUser: { text: string; turnId?: string } | null = null;

  for (const turn of turns) {
    const queryText = textOfQuery(turn);
    if (!isAssistantTurn(turn)) {
      pendingUser = { text: queryText, turnId: turn.turnId };
      continue;
    }
    const userText = pendingUser?.text || queryText;
    const assistantText = finalAnswerText(turn);
    if (!userText && !assistantText) {
      pendingUser = null;
      continue;
    }
    pairs.push({
      turnId: turn.turnId || pendingUser?.turnId || `api-${pairs.length + 1}`,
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
  const nativeId = `${messageKey}:${turnId}:${role}`;
  return {
    id: nativeId,
    ...(nativeId ? { nativeId } : {}),
    role,
    content,
    text: content.text,
    element: host,
    host: new WeakRef(host),
    fingerprint: snapshotFingerprint(role, content),
  };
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
): Promise<CatalogSnapshot[] | null> {
  if (site.id !== enterpriseSite.id) return null;

  const payload: EnterpriseSessionPayload | null = await requestEnterpriseSession();
  const session: EnterpriseApiSession | undefined = payload?.ok ? payload.session : undefined;
  const turns = session?.turns;
  if (!turns?.length) return null;

  const currentId = site.conversationIdPattern
    ? new RegExp(site.conversationIdPattern).exec(location.pathname)?.[1]
    : undefined;
  if (payload?.sessionId && currentId && payload.sessionId !== currentId) return null;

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
    if (userContent.text || userContent.html) {
      snapshots.push(snapshotFor('user', messageKey, pair.turnId, userContent, userHost));
    }
    if (assistantContent.text || assistantContent.html) {
      snapshots.push(
        snapshotFor('assistant', messageKey, pair.turnId, assistantContent, assistantHost),
      );
    }
  }

  return snapshots.length > 0 ? snapshots : null;
}
