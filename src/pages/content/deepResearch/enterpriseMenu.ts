import { createDownloadIcon, createFileTextIcon } from '@/core/icons/promptManagerIcons';
import { watchRouteChanges } from '@/core/runtime/routeWatcher';
import { showExportAlert } from '@/features/export/ui/exportToasts';
import site from '@/features/plugins/catalog/sites/gemini-enterprise/site.json';
import type { PluginScope } from '@/features/plugins/runtime/pluginScope';
import { getTranslationSync as t, onCachedLanguageChange } from '@/utils/i18n';

import { enterpriseMenuItem } from '../shared/enterpriseMenuItem';
import { navigationApi } from '../utils/navigationApi';
import {
  captureResearchSection,
  isResearchPage,
  researchSurface,
  sameSurface,
  type ResearchSurface,
} from './enterpriseReport';
import { saveResearchReport } from './menuButton';

const HOST = 'ucs-research-summary';
const SAVE = 'gv-deep-research-save-report';
const STEPS = 'gv-deep-research-download';

function mount(surface: ResearchSurface) {
  const { menu, trigger, host, details, report } = surface;
  const lifetime = new AbortController();
  const current = () =>
    !lifetime.signal.aborted && isResearchPage() && sameSurface(surface, researchSurface(host));
  const create = (steps: boolean) => {
    const label = () => t(steps ? 'enterpriseResearchSteps' : 'deepResearchSaveReport');
    const { entry, headline } = enterpriseMenuItem(
      steps ? createDownloadIcon(20) : createFileTextIcon(20),
      () => {
        if (entry.parentElement !== menu || !menu.hasAttribute('open') || !current()) return;
        const section = steps ? details : report;
        if (!section) return;
        const root = document.querySelector(site.export.generating)
          ? null
          : captureResearchSection(section, steps);
        if (!root) {
          showExportAlert(t('enterpriseResearchIncomplete'), t, 'warning');
          return;
        }
        const title = steps
          ? section.querySelector('.section-header')?.textContent.trim()
          : document.querySelector('h1.chat-title')?.textContent.trim();
        const request = {
          root,
          title: title || label(),
          url: location.href,
          steps,
          current,
          signal: lifetime.signal,
        };
        trigger.click();
        void saveResearchReport(request);
      },
    );
    entry.classList.add(steps ? STEPS : SAVE);
    const relabel = () => {
      headline.textContent = label();
    };
    relabel();
    menu.append(entry);
    return { entry, relabel };
  };
  for (const copy of menu.querySelectorAll(`.${SAVE},.${STEPS}`)) copy.remove();
  const items = details ? [create(false), create(true)] : [create(false)];
  return {
    surface,
    intact: () => items.every(({ entry }) => entry.parentElement === menu),
    relabel: () => items.forEach((item) => item.relabel()),
    remove() {
      lifetime.abort();
      for (const { entry } of items) entry.remove();
    },
  };
}

export function activateEnterpriseResearch(scope: PluginScope) {
  const entries = new Map<HTMLElement, ReturnType<typeof mount>>();
  // Navigation can change the URL before the previous turn unmounts.
  const owners = new WeakMap<HTMLElement, { path: string; turnId: string }>();
  const scan = () => {
    if (scope.isDisposed) return;
    const live = new Set(isResearchPage() ? document.querySelectorAll<HTMLElement>(HOST) : []);
    for (const [host, entry] of entries) {
      if (live.has(host) && entry.intact() && sameSurface(entry.surface, researchSurface(host)))
        continue;
      entry.remove();
      entries.delete(host);
    }
    for (const host of live) {
      if (entries.has(host)) continue;
      const surface = researchSurface(host);
      if (!surface) continue;
      const owner = owners.get(host);
      if (owner?.turnId === surface.turnId && owner.path !== surface.path) continue;
      owners.set(host, { path: surface.path, turnId: surface.turnId });
      entries.set(host, mount(surface));
    }
  };
  scope.effect(() => {
    const unwatch = watchRouteChanges(scan);
    const language = onCachedLanguageChange(() => {
      for (const entry of entries.values()) entry.relabel();
    });
    const navigation = navigationApi();
    navigation?.addEventListener('currententrychange', scan);
    return () => {
      unwatch();
      language();
      navigation?.removeEventListener('currententrychange', scan);
      for (const entry of entries.values()) entry.remove();
      entries.clear();
    };
  }, 'enterprise-research:menus');
  scope.observe(
    document.body,
    {
      subtree: true,
      childList: true,
      attributeFilter: [
        'anchor',
        'id',
        'disabled',
        'aria-disabled',
        'hidden',
        'aria-busy',
        'data-turn-id',
      ],
    },
    (records) => {
      if (!isResearchPage() && !entries.size) return;
      // Citation popovers may contain hundreds of nodes. Only rescan when a
      // report or its menu changes, never for an unrelated animation or tooltip.
      if (
        records.some((record) => {
          const target = record.target instanceof ShadowRoot ? record.target.host : record.target;
          return (
            (target instanceof Element &&
              target.matches(
                '.turn,ucs-research-summary,ucs-answer-footer,.summary-container,.summary,md-menu.export-menu,.export-button-container,.export-button,.research-report,.research-details,.section-blocks',
              )) ||
            [...record.addedNodes, ...record.removedNodes].some(
              (n) => n instanceof HTMLElement && (n.matches(HOST) || n.querySelector(HOST)),
            )
          );
        }) ||
        [...entries.values()].some((e) => !e.surface.menu.isConnected || !e.intact())
      )
        scan();
    },
  );
  scan();
}
