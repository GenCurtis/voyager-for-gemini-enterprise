import enterprise from '@/features/plugins/catalog/sites/gemini-enterprise/site.json';

// JSON imports widen string literals. The persisted platform discriminator must stay stable.
export const ENTERPRISE_SITE_ID = enterprise.id as 'gemini-enterprise';
export const ENTERPRISE_CONVERSATION_PREFIX = `${ENTERPRISE_SITE_ID}:conv:`;
export const ENTERPRISE_ORIGIN = new URL(enterprise.matches[0]).origin;

/** Detached extracts have no location. Never infer the host from a Markdown class. */
export function isEnterpriseDocument(doc: Document): boolean {
  return doc.location?.origin === ENTERPRISE_ORIGIN;
}

/** Enterprise home and conversation routes share the account, region and organization prefix. */
export function enterpriseChatRoute(pathname: string): { scope: string; session?: string } | null {
  const match = /^(\/u\/\d+\/[^/]+\/home\/cid\/[^/]+)(?:\/r\/session\/([^/]+))?\/?$/.exec(pathname);
  return match ? { scope: match[1], session: match[2] } : null;
}

/** Browser and storage boundaries must reject raw paths that URL normalization rewrites. */
export function canonicalEnterprisePage(href: string) {
  if (typeof href !== 'string' || !href.startsWith(ENTERPRISE_ORIGIN + '/')) return null;
  const raw = href.slice(ENTERPRISE_ORIGIN.length).split(/[?#]/, 1)[0];
  const page = enterprisePage(href);
  if (!page || !Number.isSafeInteger(Number(page.scope.split('/')[2])) || /[%\\]/.test(raw))
    return null;
  return raw === page.path || raw === page.path + '/' ? page : null;
}

/**
 * Initial documents observed before an in-app transition into a chat.
 * These pages can establish the workspace only, never a session or storage key.
 */
export function enterpriseToolDocument(href: string) {
  if (typeof href !== 'string') return null;
  const path = href.split(/[?#]/, 1)[0];
  const match =
    /^(.+)\/r\/(agents|image-and-video|research\/[0-9]{1,32}|agent\/[0-9]{1,32}\/session\/-)\/?$/.exec(
      path,
    );
  if (!match) return null;
  const home = canonicalEnterprisePage(match[1]);
  if (!home || home.session || match[1] !== ENTERPRISE_ORIGIN + home.scope) return null;
  return { scope: home.scope, tool: match[2] };
}

/** A legacy star carries a full URL, while links in the site adapter can be root-relative. */
export function enterprisePage(href: string, allowRelative = false) {
  let url: URL;
  try {
    const relative = allowRelative && href.startsWith('/') && !href.startsWith('//');
    url = relative ? new URL(href, ENTERPRISE_ORIGIN) : new URL(href);
  } catch {
    return null;
  }
  if (url.origin !== ENTERPRISE_ORIGIN || url.username || url.password) return null;
  const route = enterpriseChatRoute(url.pathname);
  return route ? { ...route, path: url.pathname.replace(/\/$/, '') } : null;
}

export function enterpriseSession(href: string, allowRelative = false) {
  const route = enterprisePage(href, allowRelative);
  if (!route?.session) return null;
  const { path } = route;
  return { id: route.session, path, key: `${ENTERPRISE_CONVERSATION_PREFIX}${path}` };
}
