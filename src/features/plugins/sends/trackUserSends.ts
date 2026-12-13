/**
 * When the user sent a message, in which conversation, and which user turn it
 * produced: the one signal folder Activity and catalog timeline timestamps
 * share. Only a send counts: opening a chat, the host re-rendering its
 * transcript or loading older messages never reports one.
 *
 * A send is a submit from the site's composer (Enter, its send button or the
 * form) with a prompt or a file in it. An Enterprise home submission must
 * also prove active generation and the first session assigned in its workspace.
 * It is reported once the message it produced shows up as the newest user
 * turn, holding exactly the prompt that was submitted. Leaving the chat
 * forgets the send, and so does waiting 30 seconds. Chats the host keeps
 * nowhere (ChatGPT's temporary chats) report nothing. Everything here fails
 * closed: a missed send is fine, a send pinned to the wrong turn is not.
 */
import { getPageSelectorSiteId, getSiteSelectorView } from '@/core/selectors';
import { hasComposerAttachments, readComposerText } from '@/core/services/composer/draft';
import { ENTERPRISE_SITE_ID } from '@/core/services/enterpriseChatRoute';
import { textWithLatexSource } from '@/core/utils/userLatexSource';
import { isTemporaryChat } from '@/features/plugins/builtin/chatgptTemporaryHandoff/handoff';
import type { PluginScope } from '@/features/plugins/runtime/pluginScope';
import { matchesAnyPattern } from '@/features/plugins/sites/matchPattern';
import { parseSiteConversation } from '@/features/plugins/sites/siteConversation';
import type { SiteAdapter } from '@/features/plugins/types';
import { enterprisePromptBody } from '@/features/timeline/enterprisePromptBody';
import { isSendActionButton } from '@/pages/content/sendBehavior/sendButton';

import { enterpriseFirstSend } from './enterpriseFirstSend';
import { watchEnterpriseSendIntent } from './enterpriseSendIntent';
import { NEW_CHAT, startPendingSend } from './pendingSend';
import { sendInputsOf } from './sendInputs';
import { prepareSendTargets, type TrackingTargets, type SendTargetSource } from './sendTargets';

/** A site's send inputs (`sendInputsOf`), plus how to tell a chat the host keeps nowhere. */
export interface SendSite extends SendTargetSource {
  /** Whether the open chat is one the host keeps nowhere. */
  readonly isEphemeral?: () => boolean;
  /** When set, accept only a first send that still includes the supplied draft at the start. */
  readonly homeDraft?: string;
}

export interface UserSend {
  /** `<site>:conv:<id>`, read from the route. */
  readonly conversationKey: string;
  /** The host's key for the user turn the send produced. */
  readonly turnKey: string;
  /** When the user sent it. */
  readonly at: number;
  /** The original prompt may still be mounted under the home page when its first session is assigned. */
  readonly fromHome?: true;
}

/** Chats a site keeps nowhere, by site id; a send there is never reported. */
const EPHEMERAL_CHECKS: Readonly<Record<string, () => boolean>> = { chatgpt: isTemporaryChat };

/** Whether the chat open on `siteId` is one the host keeps nowhere (ChatGPT's temporary chats). */
export function isEphemeralChat(siteId: string): boolean {
  return EPHEMERAL_CHECKS[siteId]?.() === true;
}

/** `adapter`'s send inputs, or `null` when it lacks any (see `sendInputsOf`). */
export function sendSiteOf(adapter: SiteAdapter | null): SendSite | null {
  // Keep capability discovery usable by Node; page snapshots belong to the send owner.
  const inputs = sendInputsOf(adapter);
  if (!inputs) return null;
  // Freeze candidates, not today's proof: Angular/React may mount the repaired editor later.
  const selectorView =
    typeof document !== 'undefined' && getPageSelectorSiteId(document) === inputs.siteId
      ? getSiteSelectorView(inputs.siteId)
      : undefined;
  return { ...inputs, selectorView, isEphemeral: EPHEMERAL_CHECKS[inputs.siteId] };
}

/** The key `attributes` give the user turn `turn`, from it or its nearest ancestor holding one. */
export function readTurnKey(turn: Element, attributes: readonly string[]): string | null {
  const holder = turn.closest(attributes.map((name) => `[${name}]`).join(', '));
  if (!holder) return null;
  for (const name of attributes) {
    const key = holder.getAttribute(name);
    if (key !== null) return key;
  }
  return null;
}

/** The conversation sends at `href` are reported under, or `null` where none can be. */
export function sendConversationKey(site: SendSite, href: string): string | null {
  if (!matchesAnyPattern(href, site.matches)) return null;
  const namespace = { siteId: site.siteId, conversationIdPattern: site.conversationIdPattern };
  return parseSiteConversation(namespace, href)?.key ?? null;
}

/** Text compared without whitespace, which the composer and the rendered message lay out differently. */
const compact = (text: string): string => text.replace(/[\s\u200b]+/g, '');

/**
 * Calls `report` once per send, with its conversation, the turn it produced
 * and when it was sent. Everything it starts is paid back with `scope`.
 */
export function trackUserSends(
  scope: PluginScope,
  site: SendSite,
  report: (send: UserSend) => void,
  doc: Document = document,
): void {
  const targetsFor = prepareSendTargets(site, doc);
  const enterprise = site.siteId === ENTERPRISE_SITE_ID;
  let stopPending: (() => void) | null = null;
  scope.effect(() => () => {
    stopPending?.();
    stopPending = null;
  });
  /** Set while one submission's events arrive: its Enter or click, then its form's submit. */
  let submitting = false;

  const keyedTurns = (selector: string, onlyTurn = false) => {
    const turns = doc.querySelectorAll(selector);
    if (onlyTurn && turns.length !== 1) return [];
    return Array.from(turns, (turn) => ({
      turn,
      key: readTurnKey(turn, site.turnKeyAttributes),
    })).filter((entry): entry is { turn: Element; key: string } => entry.key !== null);
  };
  const routeConversation = (): string | null => sendConversationKey(site, location.href);

  /** Whether a submit carries a prompt or a file; the host sends nothing from an empty composer. */
  const hasDraft = (fields: readonly Element[], form: Element | null): boolean =>
    fields.some((field) => field instanceof HTMLElement && readComposerText(field).trim() !== '') ||
    (form !== null && hasComposerAttachments(form));

  const onSend = (
    fields: readonly Element[],
    form: Element | null,
    targets: TrackingTargets,
  ): void => {
    if (scope.isDisposed || submitting || site.isEphemeral?.()) return;
    // An empty submit sends nothing; armed, it would claim whichever chat's turn mounted next.
    if (!hasDraft(fields, form)) return;
    const conversationKey = routeConversation();
    if (!conversationKey && !enterprise) return;
    const prompt = compact(
      fields.map((field) => (field instanceof HTMLElement ? readComposerText(field) : '')).join(''),
    );
    const first =
      !conversationKey && form && !doc.querySelector(targets.userTurn)
        ? enterpriseFirstSend(doc, form, prompt)
        : null;
    if (!conversationKey && !first) return;
    if (site.homeDraft !== undefined && (!first || !prompt.startsWith(compact(site.homeDraft))))
      return;
    // One submission dispatches its events in one task; a later send is its own, with its own time.
    submitting = true;
    scope.timer(() => (submitting = false), 0);
    stopPending?.();
    stopPending = startPendingSend(
      {
        sentAt: Date.now(),
        conversationKey: conversationKey ?? NEW_CHAT,
        known: new Set(keyedTurns(targets.userTurn).map(({ key }) => key)),
        prompt,
      },
      {
        doc,
        signal: scope.signal,
        conversation: first?.destination ?? routeConversation,
        report: first ? (sent) => report({ ...sent, fromHome: true }) : report,
        newest: () => {
          if (first && !first.generating()) return null;
          const selector = targetsFor.readUserTurn?.() ?? targetsFor.bundled.userTurn;
          const newest = keyedTurns(selector, !!first).at(-1);
          if (!newest) return null;
          const { key, turn } = newest;
          return {
            key,
            readPrompt: () => {
              // Enterprise renders the prompt inside a shadow root beside its navigation icons.
              const body =
                enterprise && turn instanceof HTMLElement ? enterprisePromptBody(turn) : null;
              return compact(textWithLatexSource(body ?? turn));
            },
          };
        },
      },
    );
  };

  if (enterprise) {
    watchEnterpriseSendIntent(scope, doc, targetsFor, (field, root, targets) =>
      onSend([field], root, targets),
    );
    return;
  }

  const composerForm = (target: Element, selectors: TrackingTargets): Element | null => {
    // A repaired editor may no longer match the bundled root selector; keep its proved owner.
    const form = selectors.remoteComposer ? selectors.provedRoot : target.closest('form');
    if (selectors.remoteComposer && !form?.contains(target)) return null;
    return form?.querySelector(selectors.composer) ? form : null;
  };
  const sendFrom = (form: Element, targets: TrackingTargets): void =>
    onSend(Array.from(form.querySelectorAll(targets.composer)), form, targets);

  // Capture phase: these run before the host handles the send and renders its message.
  scope.on(
    doc,
    'keydown',
    (event) => {
      if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
      if (!(event.target instanceof Element)) return;
      // One event owns one proof; later DOM mutations only need to prove the resulting turns.
      const targets = targetsFor.read?.() ?? targetsFor.bundled;
      const field = event.target.closest(targets.composer);
      if (field) {
        onSend(
          [field],
          targets.remoteComposer ? composerForm(field, targets) : field.closest('form'),
          targets,
        );
      }
    },
    { capture: true },
  );
  scope.on(
    doc,
    'click',
    (event) => {
      if (!(event.target instanceof Element)) return;
      const nativeButton = event.target.closest('button');
      const isBundledSend =
        nativeButton instanceof HTMLButtonElement &&
        !nativeButton.disabled &&
        isSendActionButton(nativeButton);
      // Sidebar/menu clicks must never run the remote transcript and composer proofs.
      if (
        !isBundledSend &&
        (!targetsFor.candidateSendButton || !event.target.closest(targetsFor.candidateSendButton))
      )
        return;
      const targets = targetsFor.read?.() ?? targetsFor.bundled;
      const selector = targets.remoteComposer ? targets.sendButton : 'button';
      const button =
        targets.remoteComposer && selector ? event.target.closest(selector) : nativeButton;
      if (targets.remoteComposer) {
        if (!button || button.matches(':disabled, [aria-disabled="true"]')) return;
      } else if (!isBundledSend) {
        return;
      }
      if (!button) return;
      const form = composerForm(button, targets);
      if (form) sendFrom(form, targets);
    },
    { capture: true },
  );
  scope.on(
    doc,
    'submit',
    (event) => {
      if (!(event.target instanceof Element)) return;
      const targets = targetsFor.read?.() ?? targetsFor.bundled;
      const form = composerForm(event.target, targets);
      if (form) sendFrom(form, targets);
    },
    { capture: true },
  );
}
