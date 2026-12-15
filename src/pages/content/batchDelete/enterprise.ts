import { watchRouteChanges } from '@/core/runtime/routeWatcher';
import { createToaster } from '@/core/ui/toast/toaster';
import { isUserEvent } from '@/core/utils/userEvent';
import { ENTERPRISE_BATCH_DELETE_MANIFEST as manifest } from '@/features/plugins/builtin/enterpriseTools';
import type { PluginScope } from '@/features/plugins/runtime/pluginScope';
import { sectionToolbarIcon } from '@/features/plugins/verbs/folders/sectionHeader';
import { getCachedLanguage, getTranslationSyncUnsafe as t } from '@/utils/i18n';

import { type NativeChat, recentChats, recentList, sidebarChanged } from '../enterpriseRecentMenu';
import { SelectionToolbarHost } from '../folder/selectionToolbar';
import { navigationApi } from '../utils/navigationApi';
import { MAX_BATCH_DELETE_COUNT } from './constants';
import css from './enterprise.css?raw';
import { createEnterpriseDelete } from './enterpriseDelete';
import { publishSelection } from './enterpriseSelection';

function mount(list: HTMLElement) {
  const toast = createToaster();
  const header = document.createElement('div');
  header.className = 'gv-enterprise-batch';
  header.dataset.gvComponent = 'batch-delete';
  const style = document.createElement('style');
  style.textContent = css;
  const start = document.createElement('button');
  start.className = 'gv-enterprise-batch-select';
  start.type = 'button';
  const name = manifest.i18n?.[getCachedLanguage() ?? 'en']?.name ?? manifest.name;
  start.append(sectionToolbarIcon('check_circle'), name.split(' · ').at(-1) ?? name);
  const toolbar = new SelectionToolbarHost({
    host: () => header,
    placement: 'inline',
    icon: sectionToolbarIcon,
  });
  const indicator = toolbar.createIndicator();
  indicator.hidden = true;
  header.append(style, start, indicator);
  list.before(header);
  const inputs = new Map<HTMLInputElement, NativeChat>();
  const selected = new Set<NativeChat>();
  const machine = createEnterpriseDelete(list, (success, total) => {
    const message =
      success === total
        ? t('batch_delete_success').replace('{count}', String(total))
        : t('batch_delete_partial')
            .replace('{success}', String(success))
            .replace('{failed}', String(total - success));
    toast.show({ message, tone: success === total ? 'success' : 'error', durationMs: 5000 });
    clear();
  });

  let withdraw: (() => void) | undefined;
  function clear() {
    withdraw?.();
    withdraw = undefined;
    selected.clear();
    for (const input of inputs.keys()) {
      input.onclick = null;
      input.remove();
    }
    inputs.clear();
    start.hidden = false;
    indicator.hidden = true;
    toolbar.render({ active: false, count: 0, source: null, onExit: () => {}, onDelete: () => {} });
  }
  function render() {
    withdraw?.();
    withdraw = undefined;
    const picking = machine.state.status === 'idle';
    for (const [input, chat] of inputs) {
      input.disabled = !picking;
      input.checked = selected.has(chat);
    }
    toolbar.render({
      active: true,
      count: selected.size,
      source: picking && selected.size ? 'native' : null,
      onExit: () => {
        machine.send({ type: 'reset' });
        clear();
      },
      onDelete: (anchor) => {
        withdraw?.();
        machine.send({ type: 'ask', batch: { chats: [...selected], index: 0, anchor } });
      },
    });
    const actions = indicator.querySelector<HTMLElement>('[data-multi-select-actions]');
    if (picking && selected.size && actions)
      withdraw = publishSelection(list, actions, inputs, selected, clear);
  }
  const unsub = machine.subscribe((state, prev) => {
    if (inputs.size && state.status !== 'confirm' && prev.status !== state.status) render();
  });
  header.addEventListener(
    'click',
    (event) => {
      if (!isUserEvent(event)) event.stopImmediatePropagation();
    },
    true,
  );
  start.onclick = () => {
    if (inputs.size || list !== recentList()) return;
    for (const chat of recentChats(list, 'delete')) {
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.className = 'gv-enterprise-batch-check';
      input.setAttribute('aria-label', chat.label);
      input.onclick = (event) => {
        event.stopPropagation();
        if (!isUserEvent(event) || machine.state.status !== 'idle') {
          event.preventDefault();
          return;
        }
        if (selected.has(chat)) selected.delete(chat);
        else if (selected.size === MAX_BATCH_DELETE_COUNT) {
          toast.show({
            message: t('batch_delete_limit_reached').replace(
              '{max}',
              String(MAX_BATCH_DELETE_COUNT),
            ),
            tone: 'info',
            durationMs: 3500,
          });
        } else selected.add(chat);
        render();
      };
      chat.row.prepend(input);
      inputs.set(input, chat);
    }
    if (!inputs.size) return;
    start.hidden = true;
    indicator.hidden = false;
    render();
  };
  return {
    header,
    destroy() {
      unsub();
      void machine.stop();
      clear();
      toolbar.unmount();
      start.onclick = null;
      header.remove();
      toast.destroy();
    },
  };
}

export function activateEnterpriseBatchDelete(scope: PluginScope): void {
  if (window.top !== window) return;
  scope.effect(() => {
    let current: ReturnType<typeof mount> | undefined;
    let path = '',
      list: HTMLElement | null = null;
    const scan = () => {
      const next = recentList();
      if (next === list && path === location.pathname && (!next || current?.header.isConnected))
        return;
      current?.destroy();
      path = location.pathname;
      list = next;
      if (list) {
        // A host may clone the sidebar, including controls whose listeners did not survive.
        for (const copy of list.querySelectorAll('.gv-enterprise-batch-check')) copy.remove();
        if (list.previousElementSibling?.classList.contains('gv-enterprise-batch'))
          list.previousElementSibling.remove();
      }
      current = next ? mount(next) : undefined;
    };
    const observer = new MutationObserver((records) => {
      if (
        (list && (!list.isConnected || !current?.header.isConnected)) ||
        sidebarChanged(records, !!list)
      )
        scan();
    });
    observer.observe(document.body, { childList: true, subtree: true, attributeFilter: ['class'] });
    const unwatch = watchRouteChanges(scan);
    const nav = navigationApi();
    nav?.addEventListener('currententrychange', scan);
    scan();
    return () => {
      observer.disconnect();
      unwatch();
      nav?.removeEventListener('currententrychange', scan);
      current?.destroy();
    };
  }, 'enterprise-batch-delete');
}
