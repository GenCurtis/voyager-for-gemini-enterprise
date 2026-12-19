// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/acme/r/session/123?hl=en_US" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ENTERPRISE_SITE_ID } from '@/core/services/enterpriseChatRoute';
import type { FolderData } from '@/core/types/folder';
import { enterpriseFolders } from '@/features/folder/sites/enterpriseFolders';
import { requireBundledSiteAdapter } from '@/features/plugins/catalog/sites';
import { PluginScope } from '@/features/plugins/runtime/pluginScope';
import { installEnterpriseShadowDomSupport } from '@/pages/content/enterpriseShadowDom';
import { createMemoryStorage } from '@/tests/memoryStorage';

import { foldersPrimitive } from '../index';
import { siteFoldersFromData } from '../siteData';

vi.mock('webextension-polyfill', () => ({
  default: {
    get storage() {
      return globalThis.chrome.storage;
    },
    runtime: { id: 'test-extension-id', getURL: (path: string) => path },
    i18n: { getUILanguage: () => 'en' },
  },
}));

const adapter = requireBundledSiteAdapter(ENTERPRISE_SITE_ID);
const path = '/u/1/us/home/cid/acme/r/session/123';
const url = location.origin + path;
const original = chrome.storage;
const section = '.gv-gemini-enterprise-folder-section';
let scope: PluginScope;

beforeEach(() => {
  history.replaceState(null, '', url);
  chrome.storage = createMemoryStorage().api;
  scope = new PluginScope();
  document.body.innerHTML = `<div class="nav-panel"><div class="sections-container">
    <ul class="conversation-list">
      <li class="conversation-container"><a class="list-item" href="${url}?hl=en_US">
        <span class="conversation-title">Engineers</span><span>more_vert</span></a></li>
      <li class="conversation-container"><a class="list-item" href="${path.replace('acme', 'other')}">Foreign</a></li>
    </ul></div></div>`;
});

afterEach(async () => {
  await scope.dispose();
  document.body.replaceChildren();
  chrome.storage = original;
});

describe('Gemini Enterprise local folders', () => {
  it('requires the exporting workspace even when a folder has no conversation URLs', () => {
    const { transfer } = enterpriseFolders(url)!.route;
    const file = transfer.export({
      folders: [
        {
          id: 'f1',
          name: 'Research',
          parentId: null,
          isExpanded: true,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      folderContents: { f1: [] },
    });
    expect(transfer.read(file).ok).toBe(true);
    expect(transfer.read({ ...file, scope: undefined }).ok).toBe(false);
    for (const other of [
      url.replace('/1/', '/2/'),
      url.replace('/us/', '/eu/'),
      url.replace('acme', 'else'),
    ]) {
      expect(enterpriseFolders(other)!.route.transfer.read(file)).toMatchObject({
        ok: false,
        reason: 'wrong-site',
      });
    }
    const foreign = url.replace('acme', 'else');
    file.data.folderContents.f1.push({
      title: 'Foreign',
      url: foreign,
      conversationId: 'gemini-enterprise:conv:' + new URL(foreign).pathname,
      addedAt: 1,
    });
    expect(transfer.read(file).ok).toBe(false);
  });

  it('files the native absolute link under the exact session key and rejects other scopes', () => {
    const site = siteFoldersFromData(adapter)!;
    expect(site).not.toBeNull();
    expect(site.sidebar.list(site.sidebar.find()!)).toHaveLength(1);
    expect(site.page.current('Untitled')).toMatchObject({
      title: 'Engineers',
      url,
      conversationId: `gemini-enterprise:conv:${path}`,
    });
    for (const other of [
      url.replace('/1/', '/2/'),
      url.replace('/us/', '/eu/'),
      url.replace('acme', 'else'),
    ]) {
      expect(site.identity.conversationIdOf(other)).toBeNull();
      expect(siteFoldersFromData(adapter, other)?.prefsKeys).not.toEqual(site.prefsKeys);
    }
    for (const foreign of [
      url.replace('https:', 'http:'),
      url.replace('https://', 'https://user@'),
      url.replace('.com/', '.com.invalid/'),
      location.origin + '/search',
    ]) {
      expect(siteFoldersFromData(adapter, foreign)).toBeNull();
    }
  });

  it('switches the mounted folder tree on an organization change and never opens cloud tools', async () => {
    const memory = createMemoryStorage();
    for (const org of ['acme', 'other']) {
      memory.values.local.set(
        'gvFolderData:gemini-enterprise:' + encodeURIComponent('/u/1/us/home/cid/' + org),
        {
          folders: [
            {
              id: 'f1',
              name: 'Folder ' + org,
              parentId: null,
              isExpanded: true,
              createdAt: 1,
              updatedAt: 1,
            },
          ],
          folderContents: { f1: [] },
        },
      );
    }
    chrome.storage = memory.api;
    foldersPrimitive.activate(
      scope,
      {},
      {
        doc: document,
        adapter,
        pluginId: 'voyager.gemini-enterprise-folders',
        settings: {},
        setTargetCounter: () => {},
      },
    );
    const tree = () => document.querySelector(section)?.shadowRoot;
    await vi.waitFor(() => expect(tree()?.textContent).toContain('Folder acme'));
    expect(tree()?.querySelector('.gv-folder-cloud-btn')).toBeNull();
    const nav = document.querySelector('.nav-panel')!;
    nav.classList.add('collapsed');
    await vi.waitFor(() => expect(tree()).toBeUndefined());
    nav.classList.remove('collapsed');
    await vi.waitFor(() => expect(tree()?.textContent).toContain('Folder acme'));
    history.pushState(null, '', path.replace('acme', 'other'));
    window.dispatchEvent(new PopStateEvent('popstate'));
    await vi.waitFor(() => expect(tree()?.textContent).toContain('Folder other'));
    expect(tree()?.textContent).not.toContain('Folder acme');
    expect(document.querySelectorAll(section)).toHaveLength(1);
    history.pushState(null, '', '/search');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await vi.waitFor(() => expect(tree()).toBeUndefined());
  });

  it('keeps filed rows scoped to the current workspace and updates inside the native shadow tree', async () => {
    installEnterpriseShadowDomSupport();
    const memory = createMemoryStorage();
    chrome.storage = memory.api;
    const local = siteFoldersFromData(adapter)!.localBucket!;
    memory.values.local.set(local, {
      folders: [
        { id: 'work', name: 'Study', parentId: null, isExpanded: true, createdAt: 1, updatedAt: 1 },
      ],
      folderContents: {
        work: [
          { conversationId: 'gemini-enterprise:conv:' + path, title: 'Engineers', url, addedAt: 1 },
        ],
      },
    });
    const panel = document.querySelector<HTMLElement>('.nav-panel')!;
    // Keep the :scope mount anchor in light DOM for jsdom. The native rows
    // live behind an open shadow boundary, as they do in the browser.
    const list = panel.querySelector('ul')!;
    const [row, foreign] = panel.querySelectorAll('li');
    const root = list
      .appendChild(document.createElement('ucs-nav-panel'))
      .attachShadow({ mode: 'open' });
    root.append(row, foreign);
    const attr = 'data-gv-gemini-enterprise-filed';
    const sheet = () =>
      [...root.querySelectorAll('style')].filter((style) => style.textContent.includes(attr));
    const instance = await foldersPrimitive.activate(
      scope,
      {},
      {
        doc: document,
        adapter,
        pluginId: 'voyager.gemini-enterprise-folders',
        settings: { hideFiledChats: true },
        setTargetCounter: () => {},
      },
    );
    const tree = () => panel.querySelector(section);
    await vi.waitFor(() => expect(tree()?.shadowRoot?.textContent).toContain('Study'));
    const first = tree();
    expect(row.hasAttribute(attr)).toBe(true);
    expect(foreign.hasAttribute(attr)).toBe(false);
    expect(sheet()).toHaveLength(1);
    expect(sheet()[0].textContent).toContain('.selected');
    instance?.updateSettings?.({ hideFiledChats: false });
    await vi.waitFor(() => expect(row.hasAttribute(attr)).toBe(false));
    expect(sheet()).toHaveLength(0);
    expect(tree()).toBe(first);
    const change = (org: string) => {
      history.pushState(null, '', path.replace('acme', org));
      window.dispatchEvent(new PopStateEvent('popstate'));
    };
    change('other');
    await vi.waitFor(() => expect(tree() && tree() !== first).toBe(true));
    instance?.updateSettings?.({ hideFiledChats: true });
    expect(foreign.hasAttribute(attr)).toBe(false);
    change('acme');
    await vi.waitFor(() => expect(row.hasAttribute(attr)).toBe(true));
    expect(sheet()).toHaveLength(1);
    await scope.dispose();
    expect(sheet()).toHaveLength(0);
    expect(row.hasAttribute(attr)).toBe(false);
  });
});

describe('Enterprise folder activity and new conversations', () => {
  const home = path.split('/r/session/')[0];
  const fresh = home + '/r/session/456';

  const navigate = (next: string) => {
    history.pushState(null, '', next);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  async function mount(at: string, instructions?: string) {
    installEnterpriseShadowDomSupport();
    history.replaceState(null, '', at);
    const memory = createMemoryStorage();
    chrome.storage = memory.api;
    const bucket = siteFoldersFromData(adapter)!.localBucket!;
    memory.values.local.set(bucket, {
      folders: [
        {
          id: 'f',
          name: 'Racing',
          instructions,
          parentId: null,
          isExpanded: true,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      folderContents: {
        f: [
          { conversationId: 'gemini-enterprise:conv:' + path, title: 'Engineers', url, addedAt: 1 },
        ],
      },
    });
    const bar = document.body.appendChild(document.createElement('ucs-search-bar'));
    const surface = bar.attachShadow({ mode: 'open' });
    surface.innerHTML =
      '<ucs-prosemirror-editor></ucs-prosemirror-editor><button class="send-button submit">Send</button>';
    surface.firstElementChild!.attachShadow({ mode: 'open' }).innerHTML =
      '<div class="ProseMirror" contenteditable="true"><p>Tyres</p></div>';
    const send = surface.querySelector('button')!;
    const submitted = () => {
      send.click();
      send.classList.replace('submit', 'stop');
    };
    const turn = (text = 'Tyres') => {
      const entry = document.body.appendChild(document.createElement('div'));
      entry.dataset.turnId = 'new-turn';
      entry.innerHTML =
        '<div class="question-wrapper"><ucs-fast-markdown></ucs-fast-markdown></div>';
      entry.querySelector('ucs-fast-markdown')!.attachShadow({ mode: 'open' }).innerHTML =
        '<div class="markdown-document">' + text + '</div>';
    };
    foldersPrimitive.activate(
      scope,
      {},
      {
        doc: document,
        adapter,
        pluginId: 'voyager.gemini-enterprise-folders',
        settings: {},
        setTargetCounter: () => {},
      },
    );
    await vi.waitFor(() =>
      expect(document.querySelector(section)?.shadowRoot?.textContent).toContain('Racing'),
    );
    const rows = () => (memory.values.local.get(bucket) as FolderData).folderContents.f;
    const choose = async () => {
      const chip = () => surface.querySelector('.gv-new-chat-folder-chip')?.shadowRoot;
      await vi.waitFor(() => expect(chip()?.querySelector('.pick')).toBeTruthy());
      chip()!.querySelector<HTMLButtonElement>('.pick')!.click();
      const picker = document.querySelector('.gv-chatgpt-folder-picker')!.shadowRoot!;
      picker.querySelector<HTMLButtonElement>('button.gv-item')!.click();
      expect(chip()!.textContent).toContain('Racing');
      return chip()!;
    };
    return { rows, submitted, turn, choose };
  }

  it('publishes each batch of folder additions or removals only after the write succeeds', async () => {
    const site = siteFoldersFromData(adapter)!;
    const { store, commands } = site.createFolders(() => {});
    await store.init({ cloud: false });
    try {
      await commands.run({ kind: 'createFolder', folderId: 'team', name: 'Team', parentId: null });
      const target = store.data.folders[0].id;
      const seeds = ['224', '225'].map((id) => ({
        conversationId: site.identity.storedId(id),
        title: id,
        url: url.replace('123', id),
      }));
      const op = { kind: 'addConversations', via: 'picker', seeds, target } as const;
      const write = vi.spyOn(store, 'replaceData').mockResolvedValueOnce(false);
      expect(await commands.run(op)).toMatchObject({ kind: 'failed', reason: 'storage_error' });
      expect(store.data.folderContents[target] ?? []).toHaveLength(0);
      expect(await commands.run(op)).toMatchObject({ kind: 'saved' });
      expect(write).toHaveBeenCalledTimes(2);
      expect(store.data.folderContents[target].map((c) => c.title).sort()).toEqual(['224', '225']);
      const remove = {
        kind: 'removeConversations',
        folderId: target,
        ids: seeds.map((seed) => seed.conversationId),
      } as const;
      write.mockResolvedValueOnce(false);
      expect(await commands.run(remove)).toMatchObject({ kind: 'failed', reason: 'storage_error' });
      expect(store.data.folderContents[target]).toHaveLength(2);
      expect(await commands.run(remove)).toMatchObject({ kind: 'saved' });
      expect(store.data.folderContents[target]).toEqual([]);
    } finally {
      await store.close();
    }
  });

  it('keeps project instructions in the workspace file, including edits and removal', async () => {
    const site = siteFoldersFromData(adapter)!;
    const { store, commands } = site.createFolders(() => {});
    await store.init({ cloud: false });
    try {
      const folderId = 'race';
      const body = { kind: 'setFolderInstructions' } as const;
      await commands.run({ kind: 'createFolder', folderId, name: 'Tyres', parentId: null });
      const id = store.data.folders[0].id;
      expect(site.section.tree.refusedOps).not.toContain('setFolderInstructions');
      const replace = vi.spyOn(store, 'replaceData').mockResolvedValueOnce(false);
      expect(
        await commands.run({ ...body, folderId: id, instructions: 'Do not publish' }),
      ).toMatchObject({ kind: 'failed', reason: 'storage_error' });
      expect(store.data.folders[0].instructions).toBeUndefined();
      replace.mockRestore();
      for (const instructions of ['Warm up', 'Rain only', null]) {
        expect(await commands.run({ ...body, folderId: id, instructions })).toMatchObject({
          kind: 'saved',
        });
        const file = site.transfer.export(store.data);
        expect(file.data.folders[0].instructions).toBe(instructions ?? undefined);
        const imported = await enterpriseFolders(location.href)!.route.transfer.importInto(file, {
          folders: [],
          folderContents: {},
        });
        expect(imported.ok && imported.data.folders[0]?.instructions).toBe(
          instructions ?? undefined,
        );
      }
    } finally {
      await store.close();
    }
  });

  it('only offers explicit insertion for a selected project with available instructions', async () => {
    const { choose } = await mount(home, 'Use SI units');
    const chip = await choose();
    const insert = chip.querySelector<HTMLButtonElement>('.instructions');
    expect(insert?.hidden).toBe(false);
    const field = document.querySelector('.ProseMirror')!;
    expect(field.textContent).toBe('Tyres');
    insert!.click(); // A synthetic click cannot authorize a draft edit.
    expect(field.textContent).toBe('Tyres');
    chip.querySelector<HTMLButtonElement>('.clear')!.click();
    expect(insert!.hidden).toBe(true);
  });

  it('updates activity in the scoped bucket only when a new turn confirms the send', async () => {
    const { rows, submitted, turn } = await mount(path);
    expect(rows()[0].lastTurnAt).toBeUndefined();
    const at = Date.now();
    submitted();
    expect(rows()[0].lastTurnAt).toBeUndefined();
    turn();
    await vi.waitFor(() => expect(rows()[0].lastTurnAt).toBeGreaterThanOrEqual(at));
  });

  it.each(['route first', 'turn before poll'])(
    'files just once with the first send time (%s)',
    async (order) => {
      const { rows, submitted, turn, choose } = await mount(home);
      const chip = await choose();
      const at = Date.now();
      submitted();
      if (order === 'route first') navigate(fresh);
      else history.pushState(null, '', fresh);
      expect(rows()).toHaveLength(1);
      turn();
      await vi.waitFor(() => expect(rows()).toHaveLength(2));
      expect(chip.host.isConnected).toBe(false);
      const created = rows().find((row) => row.url === location.origin + fresh);
      expect(created?.conversationId).toBe('gemini-enterprise:conv:' + fresh);
      expect(created?.lastTurnAt).toBeGreaterThanOrEqual(at);
    },
  );

  it.each(['clear', 'different prompt', 'workspace', 'existing session', 'no send'])(
    'drops a pending folder on %s',
    async (scenario) => {
      const { rows, submitted, turn, choose } = await mount(home);
      const chip = await choose();
      if (scenario === 'clear') chip.querySelector<HTMLButtonElement>('.clear')!.click();
      if (scenario !== 'no send') submitted();
      if (scenario === 'workspace') navigate(home.replace('acme', 'other'));
      if (scenario === 'existing session') navigate(path);
      navigate(fresh);
      turn(scenario === 'different prompt' ? 'Other' : 'Tyres');
      await Promise.resolve();
      await scope.dispose();
      expect(rows()).toHaveLength(1);
      expect(rows()[0].lastTurnAt).toBeUndefined();
    },
  );
});
