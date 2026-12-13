import {
  ENTERPRISE_CONVERSATION_PREFIX,
  ENTERPRISE_ORIGIN,
  ENTERPRISE_SITE_ID,
  enterprisePage,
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
  const scope = enterprisePage(pageUrl)?.scope;
  if (!scope) return null;
  const bucket = `${site}:${encodeURIComponent(scope)}`;
  const base = catalogFolderBucket(
    site,
    {
      hosts: [new URL(origin).hostname],
      folderStorageKey: `gvFolderData:${bucket}`,
      backupNamespace: `${bucket}-folders`,
      pageBackups: false,
    },
    bucket,
  );
  const row: typeof base = {
    ...base,
    tree: {
      ...base.tree,
      refusedOps: base.tree.refusedOps.filter((op) => op !== 'setFolderInstructions'),
    },
  };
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
    overrides: (apply, save) => ({
      removeConversations: save,
      addConversations: (body) =>
        body.via === 'picker' ? save(body) : apply(body, { notReady: 'not_loaded' }),
    }),
    transfer: createSiteTransfer({ platform: site, scope, origin, read: identity.read }),
  };
  return { row, route };
}
