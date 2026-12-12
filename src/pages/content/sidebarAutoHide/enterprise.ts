import { enterpriseChatRoute } from '@/core/services/enterpriseChatRoute';
import site from '@/features/plugins/catalog/sites/gemini-enterprise/site.json';

const toggle = 'md-icon-button.nav-panel-menu-button-in-container';

/** Never look for a clickable menu button in conversation content. */
export function enterpriseNav(): HTMLElement | null {
  if (!enterpriseChatRoute(location.pathname)) return null;
  const shell = document.querySelector('ucs-standalone-app')?.shadowRoot;
  const nav = shell?.querySelector(site.selectors.sidebar)?.shadowRoot;
  return nav?.querySelector<HTMLElement>('.nav-panel') ?? null;
}

export function enterpriseToggle(): HTMLButtonElement | null {
  const controls = enterpriseNav()?.querySelectorAll(toggle);
  if (controls?.length !== 1) return null;
  const control = controls[0];
  const button = control.shadowRoot?.querySelector('button');
  if (
    !button ||
    button.disabled ||
    control.closest('[disabled],[inert],[hidden],[aria-disabled="true"]')
  )
    return null;
  const { width, height } = button.getBoundingClientRect();
  return width > 0 && height > 0 ? button : null;
}
