import {
  ENTERPRISE_CONVERSATION_PREFIX,
  ENTERPRISE_ORIGIN,
  ENTERPRISE_SITE_ID,
  enterpriseChatRoute,
  enterpriseSession,
} from '@/core/services/enterpriseChatRoute';

import type { DerivedFolderPlatform } from './derivedFolderSites';
import { catalogFolderBucket } from './folderSiteTable';
import type { RouteFolderSite } from './routeFolderSites';
import type { SiteIdentity } from './siteIdentity';
import { createSiteTransfer } from './siteTransfer';

// Only this compiled-in id may use the scoped folder policy. It never joins
// the registry of profile-wide buckets used by Drive and the background.
const site = ENTERPRISE_SITE_ID as DerivedFolderPlatform;
const origin = ENTERPRISE_ORIGIN;

export function enterpriseFolders(pageUrl: string) {
  if (!URL.canParse(pageUrl)) return null;
  const page = new URL(pageUrl);
  if (page.origin !== origin || page.username || page.password) return null;
  const scope = enterpriseChatRoute(page.pathname)?.scope;
  if (!scope) return null;
  const bucket = `${site}:${encodeURIComponent(scope)}`;
  const row = catalogFolderBucket(
    site,
    {
      hosts: [page.hostname],
      folderStorageKey: `gvFolderData:${bucket}`,
      backupNamespace: `${bucket}-folders`,
      pageBackups: false,
    },
    bucket,
  );
  const prefix = `${ENTERPRISE_CONVERSATION_PREFIX}${scope}/r/session/`;
  const read = (href: string, relative = false) => {
    const session = enterpriseSession(href, relative);
    if (!session || session.key !== prefix + session.id) return null;
    return {
      id: session.id,
      path: session.path,
      conversationId: session.key,
      url: origin + session.path,
    };
  };
  const identity: SiteIdentity = {
    prefix,
    bareId: (key) => (key.startsWith(prefix) ? key.slice(prefix.length) : key),
    read: (href) => read(href),
    readPath: (href) => (href ? read(href, true) : null),
  };
  const route: RouteFolderSite = {
    identity,
    transfer: createSiteTransfer({ platform: site, scope, origin, read: identity.read }),
  };
  return { row, route };
}
