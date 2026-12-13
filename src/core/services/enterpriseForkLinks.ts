import { StorageKeys } from '@/core/types/common';

import { ENTERPRISE_SITE_ID, enterprisePage } from './enterpriseChatRoute';

export const ENTERPRISE_FORK_MESSAGE = 'gv.fork.enterprise';

/** A local edge, independent of Gemini's profile-wide, cloud-synced group index. */
export interface EnterpriseForkLink {
  parent: string;
  sourceTurn: string;
  child: string;
  firstTurn: string;
}

export function enterpriseForkKey(scope: string) {
  return `${StorageKeys.FORK_NODES}:${ENTERPRISE_SITE_ID}:${encodeURIComponent(scope)}`;
}

export function readForkLink(value: unknown, scope: string): EnterpriseForkLink | null {
  if (!value || typeof value !== 'object') return null;
  const { parent, sourceTurn, child, firstTurn } = value as Partial<EnterpriseForkLink>;
  const inScope = (path: unknown): path is string => {
    const page = typeof path === 'string' ? enterprisePage(path, true) : null;
    return !!page?.session && page.path === path && page.scope === scope;
  };
  const turn = (id: unknown): id is string =>
    typeof id === 'string' && id.length > 0 && id.trim() === id;
  return inScope(parent) &&
    inScope(child) &&
    parent !== child &&
    turn(sourceTurn) &&
    turn(firstTurn)
    ? { parent, sourceTurn, child, firstTurn }
    : null;
}

/** A child has exactly one parent. Never overwrite malformed data or introduce a loop. */
export function readForkLinks(value: unknown, scope: string): EnterpriseForkLink[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return null;
  const byChild = new Map<string, EnterpriseForkLink>();
  for (const item of value) {
    const link = readForkLink(item, scope);
    if (!link || byChild.has(link.child)) return null;
    byChild.set(link.child, link);
  }
  return [...byChild.values()];
}

export function wouldLoop(links: EnterpriseForkLink[], link: EnterpriseForkLink) {
  const parents = new Map(links.map(({ parent, child }) => [child, parent]));
  const visited = new Set([link.child]);
  let node: string | undefined = link.parent;
  while (node) {
    if (visited.has(node)) return true;
    visited.add(node);
    node = parents.get(node);
  }
  return false;
}
