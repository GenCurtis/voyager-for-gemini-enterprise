import { createLucideIcon } from '@/core/icons/lucideIcon';
import { watchRouteChanges } from '@/core/runtime/routeWatcher';
import { normalizeGemsSidebarCount } from '@/core/utils/gemsSidebarValues';
import { isUserEvent } from '@/core/utils/userEvent';
import { ENTERPRISE_GEMS_SIDEBAR_MANIFEST as manifest } from '@/features/plugins/builtin/enterpriseTools';
import site from '@/features/plugins/catalog/sites/gemini-enterprise/site.json';
import type { NativeHandler } from '@/features/plugins/runtime/nativeHandlers';
import { getCachedLanguage, getTranslationSync } from '@/utils/i18n';

import { navigateInApp } from '../createMode/newChat';
import { sidebarChanged } from '../enterpriseRecentMenu';
import { navigationApi } from '../utils/navigationApi';
import type { GemMetadata } from './catalog';
import css from './enterprise.css?raw';
import { agentName, agentPath, agentWorkspace, watchAgents } from './enterpriseAgents';

const SECTION = 'ucs-agents-nav-panel-section';
const PIN = 'ul.pinned-agents-list a.list-item[href]';
const CARD = 'md-text-button.agent-card[href]';
const UNSAFE = '[disabled],[aria-disabled=true],[download],[target]:not([target="_self"])';
const MENU =
  'ucs-agent-action-menu-button, ad-agent-action-menu-button, [role=menu], [role=menuitem], [aria-haspopup]';

function nativeAgent(
  path: Element[],
  workspace: string,
  section: Element | undefined,
): GemMetadata | null {
  if (path.some((el) => el.matches(MENU))) return null;
  const link = path.find((el) => el.matches(CARD) || el.matches(PIN));
  if (!link || !link.isConnected || link.matches(UNSAFE)) return null;
  const card = link.matches(CARD);
  if (
    card
      ? !path.some((el) => el.matches('ucs-agent-card')) ||
        !path.some((el) => el.matches('ucs-agent-gallery'))
      : !section || !path.includes(section)
  )
    return null;
  const target = agentPath(link.getAttribute('href'), workspace);
  const labels = link.querySelectorAll(card ? 'h3.title' : '.agent-title');
  const name = labels.length === 1 ? agentName(labels[0].textContent) : '';
  return target && name ? { ...target, name } : null;
}

function openAgent(agent: GemMetadata, workspace: string) {
  const gallery = document.querySelector('ucs-agent-gallery');
  const native = Array.from(gallery?.shadowRoot?.querySelectorAll<HTMLElement>(CARD) ?? []).find(
    (el) =>
      agentPath(el.getAttribute('href'), workspace)?.id === agent.id &&
      !el.matches(UNSAFE) &&
      agentName(el.querySelector('h3.title')?.textContent) === agent.name,
  );
  if (native) {
    const control = native.shadowRoot?.querySelector<HTMLAnchorElement>('a.button') ?? native;
    if (
      !control.matches(UNSAFE) &&
      agentPath(control.getAttribute('href'), workspace)?.id === agent.id
    ) {
      control.click();
      return;
    }
  }
  const locale = new URLSearchParams(location.search).get('hl');
  navigateInApp(agent.href + (locale ? '?hl=' + encodeURIComponent(locale) : ''));
}

function createList() {
  const host = document.createElement('div');
  host.className = 'gv-enterprise-recent-agents';
  const root = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = css;
  const list = document.createElement('ul');
  const heading = manifest.i18n?.[getCachedLanguage() ?? 'en']?.name ?? manifest.name;
  list.setAttribute('aria-label', heading);
  root.append(style, list);
  const actions = new WeakMap<Element, { agent: GemMetadata; remove: boolean }>();
  let last: GemMetadata[] = [];
  function row(agent: GemMetadata) {
    const item = document.createElement('li');
    const open = document.createElement('button');
    open.className = 'gv-agent-open';
    open.type = 'button';
    open.title = agent.name;
    const label = document.createElement('span');
    label.dir = 'auto';
    label.textContent = agent.name;
    const icon = createLucideIcon(
      'clock',
      [
        ['circle', { cx: '12', cy: '12', r: '9' }],
        ['path', { d: 'M12 7v5l3 2' }],
      ],
      20,
    );
    open.append(icon, label);
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'gv-agent-remove';
    remove.textContent = '×';
    remove.title = [
      getTranslationSync('folder_remove_conversation_action'),
      heading,
      agent.name,
    ].join(' · ');
    remove.setAttribute('aria-label', remove.title);
    actions.set(open, { agent, remove: false });
    actions.set(remove, { agent, remove: true });
    item.append(open, remove);
    return item;
  }
  return {
    clear() {
      host.remove();
      last = [];
      list.replaceChildren();
    },
    host,
    action(path: Element[]) {
      const button = path.find((el) => actions.has(el));
      return button && button.isConnected && root.contains(button)
        ? actions.get(button)
        : undefined;
    },
    render(section: Element, entries: GemMetadata[]) {
      if (!entries.length) {
        host.remove();
        return;
      }
      if (!entries.every((v, i) => v === last[i]) || last.length !== entries.length) {
        last = entries;
        list.replaceChildren(...entries.map(row));
      }
      if (section.nextElementSibling !== host) section.after(host);
    },
  };
}

export function createEnterpriseAgents(): NativeHandler {
  let update: ((value: unknown) => void) | undefined;
  return {
    activate(scope, settings) {
      let count = normalizeGemsSidebarCount(settings.count);
      const list = createList();
      let history: ReturnType<typeof watchAgents> | undefined;
      let section: Element | undefined;
      const refresh = () => {
        if (scope.signal.aborted) return;
        const workspace = count ? agentWorkspace() : undefined;
        if (history?.workspace !== workspace) {
          history?.stop();
          list.clear();
          history = workspace ? watchAgents(workspace, refresh) : undefined;
        }
        if (!history || !workspace) return;
        history.confirm();
        const snapshot = history.entries();
        if (!section?.isConnected)
          section =
            document
              .querySelector(site.selectors.sidebar)
              ?.shadowRoot?.querySelector('.pinned-agents-container > ' + SECTION) ?? undefined;
        const pins = section?.shadowRoot?.querySelectorAll(PIN);
        if (
          !section ||
          !pins ||
          snapshot.status !== 'ready' ||
          section.closest(site.folders.sidebar + '.collapsed')
        ) {
          list.host.remove();
          return;
        }
        const pinned = new Set(
          Array.from(pins, (el) => agentPath(el.getAttribute('href'), workspace)?.id),
        );
        list.render(section, snapshot.value.filter((v) => !pinned.has(v.id)).slice(0, count));
      };
      const change = (value: unknown) => {
        count = normalizeGemsSidebarCount(value);
        refresh();
      };
      update = change;
      scope.effect(() => () => {
        if (update === change) update = undefined;
        history?.stop();
        list.host.remove();
      });
      scope.on(
        document,
        'click',
        (event) => {
          if (scope.signal.aborted || !history || !isUserEvent(event)) return;
          history.cancel();
          if (
            event.button !== 0 ||
            event.metaKey ||
            event.ctrlKey ||
            event.altKey ||
            event.shiftKey ||
            event.defaultPrevented ||
            history.workspace !== agentWorkspace()
          )
            return;
          const path = event.composedPath().filter((el): el is Element => el instanceof Element);
          const action = list.action(path);
          if (action) {
            event.preventDefault();
            event.stopPropagation();
            if (agentPath(action.agent.href, history.workspace)?.id !== action.agent.id) return;
            if (action.remove) {
              history.remove(action.agent);
              return;
            }
            history.choose(action.agent);
            openAgent(action.agent, history.workspace);
          } else {
            const agent = nativeAgent(path, history.workspace, section);
            if (!agent) return;
            history.choose(agent);
          }
          queueMicrotask(refresh);
        },
        { capture: true },
      );
      scope.effect(() => watchRouteChanges(refresh));
      const navigation = navigationApi();
      if (navigation) scope.on(navigation, 'currententrychange', refresh);
      scope.observe(
        document.body,
        { childList: true, subtree: true, attributes: true, attributeFilter: ['href', 'class'] },
        (records) => {
          if (!count) return;
          if (history?.opening()) history.confirm();
          if (
            sidebarChanged(records, !!section?.isConnected) ||
            records.some(
              (r) =>
                r.target === section?.parentNode ||
                r.target.getRootNode() === section?.shadowRoot ||
                (!section?.isConnected &&
                  Array.from(r.addedNodes).some(
                    (n) => n instanceof Element && (n.matches(SECTION) || n.querySelector(SECTION)),
                  )),
            )
          )
            refresh();
        },
      );
      refresh();
    },
    updateSettings(settings) {
      update?.(settings.count);
    },
  };
}
