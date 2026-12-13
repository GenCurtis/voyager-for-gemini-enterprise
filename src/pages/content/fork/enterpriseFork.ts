import {
  enterpriseComposerContent,
  findEnterpriseComposer,
} from '@/core/services/composer/enterprise';
import {
  enterpriseChatRoute,
  enterpriseSession,
  ENTERPRISE_SITE_ID,
} from '@/core/services/enterpriseChatRoute';
import { askConfirm } from '@/core/ui/confirm';
import { createToaster } from '@/core/ui/toast/toaster';
import { isUserEvent } from '@/core/utils/userEvent';
import { ENTERPRISE_FORK_MANIFEST as manifest } from '@/features/plugins/builtin/enterpriseTools';
import { requireBundledSiteAdapter } from '@/features/plugins/catalog/sites';
import type { PluginScope } from '@/features/plugins/runtime/pluginScope';
import { startMachine } from '@/features/plugins/runtime/stateMachine';
import { sendSiteOf, trackUserSends } from '@/features/plugins/sends/trackUserSends';
import { getCachedLanguage, getTranslationSync as t } from '@/utils/i18n';

import { enterpriseCreationTarget } from '../createMode/enterprise';
import { FILL_MESSAGES, startCreationFill } from '../createMode/fill';
import { createEnterpriseAnswerActions } from '../enterpriseAnswerActions';
import { readEnterpriseDialogue } from '../enterpriseDialogue';
import { branchStyles, createEnterpriseBranches, changeBranch } from './enterpriseBranches';
import { composeForkInputWithContext } from './forkContext';
import { FORK_ICON } from './forkIcon';
import { buildForkMarkdown, buildForkMarkdownFilename, downloadMarkdownFile } from './markdown';

type Choice = 'download' | 'paste';
type Source = {
  turnId: string;
  button: HTMLButtonElement;
  current: () => boolean;
  href: string;
  home: string;
};
type State =
  | { status: 'idle' }
  | { status: 'choosing'; source: Source }
  | { status: 'reading'; source: Source; mode: Choice }
  | { status: 'filling'; source: Source; message: string }
  | {
      status: 'draft';
      home: string;
      parent: string;
      sourceTurn: string;
      message: string;
      assigned?: string;
    };
type Event =
  | { type: 'ask'; source: Source }
  | { type: 'chosen'; mode: Choice }
  | { type: 'fill'; message: string }
  | { type: 'route'; href: string; scope?: string; path?: string }
  | { type: 'filled'; parent: string }
  | { type: 'done' };

function transition(state: State, event: Event): State {
  if (event.type === 'done') return { status: 'idle' };
  if (state.status === 'idle')
    return event.type === 'ask' ? { status: 'choosing', source: event.source } : state;
  if (state.status === 'draft') {
    if (event.type === 'ask') return { status: 'choosing', source: event.source };
    if (event.type !== 'route') return state;
    if (
      event.scope !== state.home ||
      event.path === state.parent ||
      (state.assigned && event.path !== state.assigned)
    )
      return { status: 'idle' };
    return event.path && !state.assigned ? { ...state, assigned: event.path } : state;
  }
  const { source } = state;
  if (event.type === 'route') {
    if (
      event.href === source.href ||
      (state.status === 'filling' && !event.path && event.scope === source.home)
    )
      return state;
    return { status: 'idle' };
  }
  if (state.status === 'filling' && event.type === 'filled')
    return {
      status: 'draft',
      home: source.home,
      parent: event.parent,
      sourceTurn: source.turnId,
      message: state.message,
    };
  if (state.status === 'choosing' && event.type === 'chosen')
    return { status: 'reading', source, mode: event.mode };
  if (state.status === 'reading' && event.type === 'fill')
    return { status: 'filling', source, message: event.message };
  return state;
}

const className = 'gv-enterprise-fork';
const empty = (field: HTMLElement) => enterpriseComposerContent(field) === 'empty';

export function activateEnterpriseFork(scope: PluginScope): void {
  if (window.top !== window) return;
  scope.effect(() => {
    const toast = createToaster();
    const failed = () =>
      toast.show({ message: t('researchPackCaptureFailed'), tone: 'error', durationMs: 6000 });
    const machine = startMachine<State, Event>(
      {
        id: 'enterpriseFork',
        transition,
        effects: {
          choosing({ state, signal, send }) {
            const { button } = state().source;
            void askConfirm<Choice>({
              message: t('forkConfirm'),
              anchor: button,
              side: 'above',
              tone: 'neutral',
              details: [
                manifest.i18n?.[getCachedLanguage() ?? 'en']?.description ?? manifest.description,
              ],
              requireTrusted: true,
              choices: [
                { id: 'download', label: t('forkMarkdownBtn'), emphasis: 'secondary' },
                { id: 'paste', label: t('forkConfirmBtn') },
              ],
              signal,
            }).then(
              (mode) => send(mode ? { type: 'chosen', mode } : { type: 'done' }),
              () => send({ type: 'done' }),
            );
          },
          reading({ state, signal, send }) {
            const { source, mode } = state();
            const canProceed = () => {
              if (signal.aborted || !source.current() || source.href !== location.href)
                return false;
              if (mode === 'download') return true;
              const field = findEnterpriseComposer();
              const reason = !field
                ? 'no-composer'
                : !empty(field)
                  ? 'busy'
                  : !enterpriseCreationTarget.link(document)
                    ? 'no-new-chat'
                    : null;
              if (reason)
                toast.show({ message: t(FILL_MESSAGES[reason]), tone: 'error', durationMs: 6000 });
              return !reason;
            };
            const read = async () => {
              if (!canProceed()) return;
              const turns = await readEnterpriseDialogue(signal, source.turnId);
              if (!canProceed()) return;
              if (!turns) {
                failed();
                return;
              }
              const title = t('forkConversation');
              const message = composeForkInputWithContext(
                buildForkMarkdown(title, turns, true),
                getCachedLanguage() ?? undefined,
              );
              if (mode === 'download')
                downloadMarkdownFile(message, buildForkMarkdownFilename(title));
              else send({ type: 'fill', message });
            };
            void read()
              .catch(() => {
                if (!signal.aborted) failed();
              })
              .finally(() => send({ type: 'done' }));
          },
          draft(stay) {
            const site = sendSiteOf(requireBundledSiteAdapter(ENTERPRISE_SITE_ID));
            if (!site) return stay.send({ type: 'done' });
            const { message, sourceTurn, parent } = stay.state();
            stay.scope.timer(() => stay.send({ type: 'done' }), 120_000);
            trackUserSends(stay.scope, { ...site, homeDraft: message }, (sent) => {
              const child = enterpriseSession(location.href);
              if (
                !stay.signal.aborted &&
                sent.fromHome &&
                child &&
                child.key === sent.conversationKey &&
                child.path !== parent
              ) {
                void changeBranch('link', {
                  parent,
                  sourceTurn,
                  child: child.path,
                  firstTurn: sent.turnKey,
                }).then((ok) => {
                  if (
                    !ok &&
                    !scope.isDisposed &&
                    enterpriseSession(location.href)?.key === child.key
                  )
                    failed();
                });
              }
              stay.send({ type: 'done' });
            });
          },
          filling(stay) {
            stay.scope.effect(
              () =>
                startCreationFill(stay.state().message, {
                  target: enterpriseCreationTarget,
                  find: findEnterpriseComposer,
                  empty,
                  notify(result) {
                    if (result !== 'left')
                      toast.show({
                        message: t(FILL_MESSAGES[result]),
                        tone: result === 'filled' ? 'success' : 'error',
                        durationMs: 6000,
                      });
                  },
                  settled(result) {
                    const parent = enterpriseSession(stay.state().source.href);
                    stay.send(
                      result === 'filled' && parent
                        ? { type: 'filled', parent: parent.path }
                        : { type: 'done' },
                    );
                  },
                }),
              'fill',
            );
          },
        },
      },
      { status: 'idle' },
    );
    const branches = createEnterpriseBranches(
      () => controls.refresh(),
      failed,
      () => toast.show({ message: t(FILL_MESSAGES.busy), tone: 'error', durationMs: 6000 }),
    );
    const controls = createEnterpriseAnswerActions({
      extraStyles: branchStyles,
      className,
      styleId: 'gv-enterprise-fork-style',
      mount({ turnId }, current) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = className;
        button.dataset.gvComponent = 'fork';
        button.title = t('forkConversation');
        button.setAttribute('aria-label', button.title);
        button.appendChild(
          new DOMParser().parseFromString(FORK_ICON, 'image/svg+xml').documentElement,
        );
        button.onclick = (event) => {
          event.stopPropagation();
          const route = enterpriseChatRoute(location.pathname);
          if (!isUserEvent(event) || !route?.session || !current()) return;
          machine.send({
            type: 'ask',
            source: { turnId, button, current, href: location.href, home: route.scope },
          });
        };
        const row = branches.mount(button, turnId, current);
        return {
          button,
          relabel: row.refresh,
          remove() {
            row.remove();
            button.onclick = null;
            button.remove();
          },
        };
      },
    });
    controls.observe(() => {
      branches.route();
      const route = enterpriseChatRoute(location.pathname);
      machine.send({
        type: 'route',
        href: location.href,
        scope: route?.scope,
        path: enterpriseSession(location.href)?.path,
      });
    });
    return () => {
      controls.destroy();
      branches.stop();
      toast.destroy();
      return machine.stop();
    };
  }, 'enterprise-fork');
}
