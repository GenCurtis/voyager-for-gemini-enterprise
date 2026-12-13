import {
  enterpriseComposerContent,
  findEnterpriseComposer,
} from '@/core/services/composer/enterprise';
import { enterpriseChatRoute, enterpriseSession } from '@/core/services/enterpriseChatRoute';
import {
  ENTERPRISE_FORK_MESSAGE,
  enterpriseForkKey,
  readForkLinks,
  type EnterpriseForkLink,
} from '@/core/services/enterpriseForkLinks';
import { askConfirm } from '@/core/ui/confirm';
import { isUserEvent } from '@/core/utils/userEvent';
import site from '@/features/plugins/catalog/sites/gemini-enterprise/site.json';
import { getTranslationSync as t } from '@/utils/i18n';

import { navigateInApp } from '../createMode/newChat';
import { recentList } from '../enterpriseRecentMenu';
import { watchLocalValue } from '../utils/watchLocalValue';

export const branchStyles = `
.gv-enterprise-branches{display:inline-flex;align-items:center;align-self:center;max-inline-size:190px;overflow-x:auto;gap:4px;scrollbar-width:thin}
.gv-enterprise-branch{display:inline-flex;align-items:center;flex:none;background:color-mix(in srgb,currentColor 7%,transparent);border-radius:16px}
.gv-enterprise-branch button{background:transparent;font:inherit;font-size:14px;line-height:28px;white-space:nowrap;cursor:pointer;color:inherit;border:0;border-radius:16px;padding:0 8px}
.gv-enterprise-branch button:hover{background:color-mix(in srgb,currentColor 10%,transparent)}
.gv-enterprise-branch button:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
`;

export async function changeBranch(
  op: 'link' | 'remove',
  link: EnterpriseForkLink,
): Promise<boolean> {
  try {
    const response = await chrome.runtime.sendMessage({
      type: ENTERPRISE_FORK_MESSAGE,
      payload: { op, link },
    });
    return response?.ok === true;
  } catch {
    return false;
  }
}

function openBranch(path: string) {
  const rows = recentList()?.querySelectorAll<HTMLAnchorElement>(site.folders.rows.link);
  const native = Array.from(rows ?? []).find(
    (a) =>
      enterpriseSession(a.getAttribute('href') ?? '', true)?.path === path &&
      !a.hasAttribute('download') &&
      (!a.target || a.target === '_self'),
  );
  if (native) {
    native.click();
    return true;
  }
  const locale = new URLSearchParams(location.search).get('hl');
  return navigateInApp(path + (locale ? '?hl=' + encodeURIComponent(locale) : ''));
}

function action(name: string, title: string, text: string) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'gv-enterprise-branch-' + name;
  button.title = title;
  button.setAttribute('aria-label', title);
  button.textContent = text;
  return button;
}

export function createEnterpriseBranches(
  refresh: () => void,
  failed: () => void,
  busy: () => void,
) {
  let workspace: string | undefined;
  let data: ReturnType<typeof watchLocalValue<EnterpriseForkLink[]>> | undefined;
  function route() {
    const scope = enterpriseChatRoute(location.pathname)?.scope;
    if (workspace === scope) return;
    data?.stop();
    workspace = scope;
    data = scope
      ? watchLocalValue(enterpriseForkKey(scope), (raw) => readForkLinks(raw, scope) ?? [], refresh)
      : undefined;
  }
  function mount(anchor: HTMLButtonElement, turn: string, current: () => boolean) {
    const path = enterpriseSession(location.href)?.path;
    const group = document.createElement('span');
    group.className = 'gv-enterprise-branches';
    let drawn: EnterpriseForkLink[] | undefined;
    let lifetime = new AbortController();
    function clear() {
      lifetime.abort();
      group.remove();
      group.replaceChildren();
    }
    function render() {
      const snapshot = data?.get();
      if (!path || snapshot?.status !== 'ready' || !anchor.parentElement) return;
      const links = snapshot.value;
      if (drawn === links) {
        if (group.childElementCount && group.parentElement !== anchor.parentElement)
          anchor.after(group);
        return;
      }
      clear();
      lifetime = new AbortController();
      const { signal } = lifetime;
      drawn = links;
      let number = 1;
      for (const link of links) {
        const up = link.child === path && link.firstTurn === turn;
        if (!up && (link.parent !== path || link.sourceTurn !== turn)) continue;
        const target = up ? link.parent : link.child;
        const label = up ? '↖ 1' : '↗ ' + ++number;
        const branch = document.createElement('span');
        branch.className = 'gv-enterprise-branch';
        const open = action('open', t('forkBranch') + ' ' + label, label);
        const remove = action('remove', t('forkDeleteData') + ' ' + label, '×');
        const valid = () =>
          !signal.aborted && current() && enterpriseSession(location.href)?.path === path;
        open.onclick = (event) => {
          event.stopPropagation();
          if (!isUserEvent(event) || !valid()) return;
          const field = findEnterpriseComposer();
          if (!field || enterpriseComposerContent(field) !== 'empty') return busy();
          if (!openBranch(target)) failed();
        };
        remove.onclick = async (event) => {
          event.stopPropagation();
          if (!isUserEvent(event) || !valid()) return;
          const confirm = await askConfirm({
            message: t('forkDeleteDataConfirm'),
            anchor: remove,
            side: 'above',
            tone: 'danger',
            requireTrusted: true,
            choices: [{ id: 'confirm', label: t('pm_delete') }],
            signal,
          });
          if (!confirm || !valid()) return;
          if (!(await changeBranch('remove', link)) && valid()) failed();
        };
        branch.append(open, remove);
        group.append(branch);
      }
      if (group.childElementCount) anchor.after(group);
    }
    queueMicrotask(() => {
      if (anchor.isConnected) render();
    });
    return { refresh: render, remove: clear };
  }
  return { route, mount, stop: () => data?.stop() };
}
