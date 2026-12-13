import {
  ENTERPRISE_SITE_ID,
  ENTERPRISE_ORIGIN,
  canonicalEnterprisePage,
} from '@/core/services/enterpriseChatRoute';
import { StorageKeys } from '@/core/types/common';
import { startMachine } from '@/features/plugins/runtime/stateMachine';

import { watchLocalValue } from '../utils/watchLocalValue';
import { type GemMetadata, type GemMruEntry, upsertMru, MRU_CAP } from './catalog';

export function agentWorkspace() {
  // Gallery, landing and chat routes share a workspace. An agent is never a chat id.
  const base = location.pathname.replace(/(\/home\/cid\/[^/]+)\/r\/.*$/, '$1');
  return canonicalEnterprisePage(location.origin + base)?.scope;
}

export function agentPath(raw: string | null, workspace: string) {
  const path = raw?.split(/[?#]/, 1)[0];
  if (!path) return null;
  const href = path.startsWith(ENTERPRISE_ORIGIN + '/')
    ? path.slice(ENTERPRISE_ORIGIN.length)
    : path;
  const prefix = workspace + '/r/';
  if (!href.startsWith(prefix)) return null;
  const id = href.slice(prefix.length);
  return /^(?:agent\/[0-9]{1,32}\/session\/-|notebook|research\/-)$/.test(id) ? { id, href } : null;
}

export function agentName(raw: unknown) {
  const name = typeof raw === 'string' ? raw.trim() : '';
  return name.length <= 256 ? name : '';
}

function decode(raw: unknown, workspace: string): GemMruEntry[] {
  if (!Array.isArray(raw)) return [];
  const items: GemMruEntry[] = [];
  for (const entry of raw.slice(0, MRU_CAP)) {
    if (
      !entry ||
      typeof entry.href !== 'string' ||
      !Number.isSafeInteger(entry.lastUsedAt) ||
      entry.lastUsedAt < 0
    )
      continue;
    const target = agentPath(entry.href, workspace);
    const name = agentName(entry.name);
    if (
      name &&
      target &&
      target.href === entry.href &&
      target.id === entry.id &&
      !items.some((i) => i.id === entry.id)
    ) {
      items.push({ ...target, name, lastUsedAt: entry.lastUsedAt });
    }
  }
  return items;
}

export function watchAgents(workspace: string, refresh: () => void) {
  const key = `${StorageKeys.GV_GEMS_MRU}:${ENTERPRISE_SITE_ID}:${encodeURIComponent(workspace)}`;
  const history = watchLocalValue(key, (raw) => decode(raw, workspace), refresh);
  const controller = new AbortController();
  async function edit(agent: GemMetadata, remove = false) {
    const active = () => !controller.signal.aborted && agentWorkspace() === workspace;
    const persist = async () => {
      if (!active()) return;
      const data = await chrome.storage.local.get(key);
      if (!active()) return;
      const old = decode(data[key], workspace);
      const next = remove
        ? old.filter((v) => v.id !== agent.id)
        : upsertMru(old, agent, Date.now());
      if (next.length) await chrome.storage.local.set({ [key]: next });
      else await chrome.storage.local.remove(key);
    };
    try {
      if (navigator.locks)
        await navigator.locks.request(key, { signal: controller.signal }, persist);
      else await persist();
    } catch {
      if (active()) console.warn('[Voyager] Recent agents could not be updated');
    }
  }

  type State = { status: 'idle' } | { status: 'opening'; agent: GemMetadata; from: string };
  type Event = { type: 'choose'; agent: GemMetadata; from: string } | { type: 'cancel' };
  const pending = startMachine<State, Event>(
    {
      id: 'enterpriseRecentAgent',
      transition: (_state, event) =>
        event.type === 'choose'
          ? { status: 'opening', agent: event.agent, from: event.from }
          : { status: 'idle' },
      effects: {
        opening: (stay) => {
          stay.scope.timer(() => stay.send({ type: 'cancel' }), 5000);
        },
      },
    },
    { status: 'idle' },
  );

  function confirm() {
    if (pending.state.status !== 'opening' || controller.signal.aborted) return;
    const { agent, from } = pending.state;
    if (location.pathname !== agent.href) {
      if (location.pathname !== from) pending.send({ type: 'cancel' });
      return;
    }
    if (agent.id.startsWith('agent/')) {
      const titles = document
        .querySelector('ucs-agent-landing')
        ?.shadowRoot?.querySelectorAll('h1.header-title');
      if (titles?.length !== 1 || agentName(titles[0].textContent) !== agent.name) return;
    }
    pending.send({ type: 'cancel' });
    void edit(agent);
  }
  return {
    workspace,
    entries: history.get,
    choose(agent: GemMetadata) {
      pending.send({ type: 'cancel' });
      pending.send({ type: 'choose', agent, from: location.pathname });
    },
    confirm,
    cancel: () => pending.send({ type: 'cancel' }),
    opening: () => pending.state.status === 'opening',
    remove: (agent: GemMetadata) => void edit(agent, true),
    stop() {
      controller.abort();
      history.stop();
      void pending.stop();
    },
  };
}
