import { logger } from '@/core/services/LoggerService';
import { enterpriseChatRoute } from '@/core/services/enterpriseChatRoute';
import { StorageKeys } from '@/core/types/common';
import site from '@/features/plugins/catalog/sites/gemini-enterprise/site.json';
import { startMachine } from '@/features/plugins/runtime/stateMachine';
import { getTranslationSync } from '@/utils/i18n';

import { navigationApi } from './researchPack/navigationApi';

const pickerSelector = 'ucs-model-selector';
const itemSelector = 'md-menu.model-selector-menu > md-menu-item';
const starClass = 'gv-enterprise-default-model';
type Preference = { status: 'loading' } | { status: 'ready'; model: string | null };
type Loaded = { type: 'value'; value: unknown };

function watchPreference(key: string, refresh: () => void) {
  const machine = startMachine<Preference, Loaded>(
    {
      id: 'enterprise-default-model',
      transition: (_state, event) => ({
        status: 'ready',
        model: typeof event.value === 'string' ? event.value : null,
      }),
      effects: {
        loading: (stay) => {
          void chrome.storage.local
            .get(key)
            .then((items) => stay.send({ type: 'value', value: items[key] }))
            .catch(() => stay.send({ type: 'value', value: null }));
        },
      },
    },
    { status: 'loading' },
  );
  const change = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'local' && Object.hasOwn(changes, key))
      machine.send({ type: 'value', value: changes[key].newValue });
  };
  chrome.storage.onChanged.addListener(change);
  machine.subscribe(refresh);
  return {
    get: () => machine.state,
    stop: () => {
      chrome.storage.onChanged.removeListener(change);
      void machine.stop();
    },
  };
}

function modelName(row: HTMLElement): string {
  return (
    Array.from(row.children)
      .find((child) => child.slot === 'headline')
      ?.textContent?.trim() ?? ''
  );
}

export function startEnterpriseDefaultModel(): () => void {
  if (!site.matches.includes(location.origin + '/*')) return () => {};
  let scope = '';
  let path = '';
  let applied = false;
  let frame = 0;
  let picker: Element | null = null;
  let preference: ReturnType<typeof watchPreference> | undefined;
  const stars = new Map<HTMLElement, HTMLButtonElement>();
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(render);
  };
  const menuObserver = new MutationObserver(schedule);
  const keyFor = (org: string) => StorageKeys.ENTERPRISE_DEFAULT_MODEL_PREFIX + org;

  function decorate(row: HTMLElement, current: string | null) {
    const name = modelName(row);
    if (!name) return;
    let star = stars.get(row);
    if (!star) {
      star = document.createElement('button');
      star.type = 'button';
      star.className = starClass;
      star.slot = 'end';
      star.style.cssText =
        'font:inherit;font-size:1.25em;color:inherit;background:transparent;border:0;cursor:pointer;padding:0 .4em;';
      star.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        const value = preference?.get();
        const target = modelName(row);
        if (
          !target ||
          scope !== enterpriseChatRoute(location.pathname)?.scope ||
          value?.status !== 'ready'
        )
          return;
        const key = keyFor(scope);
        const write =
          value.model === target
            ? chrome.storage.local.remove(key)
            : chrome.storage.local.set({ [key]: target });
        void write.catch((error) =>
          logger.warn('Enterprise default model could not be saved', { error: String(error) }),
        );
      });
      stars.set(row, star);
      row.append(star);
    }
    const selected = name === current;
    const glyph = selected ? '★' : '☆';
    if (star.textContent !== glyph) star.textContent = glyph;
    star.title = getTranslationSync(selected ? 'cancelDefaultModel' : 'setAsDefaultModel');
    star.setAttribute('aria-label', star.title + ' · ' + name);
    star.setAttribute('aria-pressed', String(selected));
  }

  function render() {
    frame = 0;
    const route = enterpriseChatRoute(location.pathname);
    if (location.pathname !== path) {
      path = location.pathname;
      applied = false;
    }
    if (scope !== (route?.scope ?? '')) {
      preference?.stop();
      scope = route?.scope ?? '';
      preference = scope ? watchPreference(keyFor(scope), schedule) : undefined;
    }
    const next = route
      ? picker?.isConnected
        ? picker
        : document.querySelector(pickerSelector)
      : null;
    if (next !== picker) {
      menuObserver.disconnect();
      for (const star of stars.values()) star.remove();
      stars.clear();
      picker = next;
      if (picker)
        menuObserver.observe(picker.shadowRoot ?? picker, { childList: true, subtree: true });
    }
    const state = preference?.get();
    if (!picker?.shadowRoot || state?.status !== 'ready') return;
    const rows = Array.from(picker.shadowRoot.querySelectorAll<HTMLElement>(itemSelector));
    for (const [row, star] of stars)
      if (!rows.includes(row)) {
        star.remove();
        stars.delete(row);
      }
    if (!rows.length) return;
    for (const row of rows) decorate(row, state.model);
    // Rows exist before the menu opens. Apply once on home and respect later manual choices.
    if (!route || route.session || applied) return;
    const target = rows.find((row) => modelName(row) === state.model);
    if (state.model && !target) return;
    applied = true;
    if (
      target &&
      !target.matches('[disabled],[aria-disabled="true"]') &&
      !target.querySelector('.model-selected-icon')
    )
      target.click();
  }
  const routeObserver = new MutationObserver(() => {
    if (location.pathname !== path || !picker?.isConnected) schedule();
  });
  routeObserver.observe(document, { childList: true, subtree: true });
  const nav = navigationApi();
  nav?.addEventListener('currententrychange', schedule);
  window.addEventListener('popstate', schedule);
  schedule();
  return () => {
    cancelAnimationFrame(frame);
    routeObserver.disconnect();
    menuObserver.disconnect();
    preference?.stop();
    nav?.removeEventListener('currententrychange', schedule);
    window.removeEventListener('popstate', schedule);
    for (const star of stars.values()) star.remove();
    stars.clear();
  };
}
