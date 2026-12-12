import { enterpriseChatRoute } from '@/core/services/enterpriseChatRoute';
import site from '@/features/plugins/catalog/sites/gemini-enterprise/site.json';

const toggle = 'md-icon-button.nav-panel-menu-button-in-container';

// The only way to reopen this sidebar lives inside the rail itself. Keep that
// native control in the header, including its keyboard bindings and localized label.
export const enterpriseFullHideCss = `
  :host {
    inline-size: 0 !important;
    min-inline-size: 0 !important;
    max-inline-size: 0 !important;
    flex: 0 0 0 !important;
  }
  .nav-panel.collapsed { visibility: hidden !important; }
  .nav-panel.collapsed ${toggle} {
    visibility: visible !important;
    position: fixed !important;
    inset-inline-start: 8px;
    top: 4px;
    z-index: 10;
  }
`;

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
