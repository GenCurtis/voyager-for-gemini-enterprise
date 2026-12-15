import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DataBackupService } from '@/core/services/DataBackupService';
import { dataBackupKey } from '@/core/services/dataBackupKeys';
import { validateFolderData } from '@/features/folder/model/folderData';
import { enterpriseFolders } from '@/features/folder/sites/enterpriseFolders';
import { FOLDER_SITE_TABLE } from '@/features/folder/sites/folderSiteTable';
import {
  AISTUDIO_FOLDER_CONFIG,
  GEMINI_FOLDER_CONFIG,
  type PlatformFolderConfig,
} from '@/features/folder/sites/platformFolderConfig';

import { FolderRepository } from './FolderRepository';
import { AIStudioFolderStorageAdapter } from './storage/AIStudioFolderStorageAdapter';
import { LocalStorageFolderAdapter } from './storage/FolderStorageAdapter';
import type { FolderData } from './types';

vi.mock('webextension-polyfill', () => ({
  default: {
    get storage() {
      return chrome.storage;
    },
    get runtime() {
      return chrome.runtime;
    },
  },
}));

type Listener = (changes: Record<string, { newValue?: unknown }>, area: string) => void;
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}
function folder(name: string): FolderData {
  return {
    folders: [{ id: 'f', name, parentId: null, isExpanded: true, createdAt: 1, updatedAt: 1 }],
    folderContents: { f: [] },
  };
}

let originalStorage: typeof chrome.storage;
let stored: Record<string, unknown>;
let listeners: Set<Listener>;
let repository: FolderRepository | undefined;
const get = vi.fn<(keys: string | string[]) => Promise<Record<string, unknown>>>();
const set = vi.fn<(items: Record<string, unknown>) => Promise<void>>();
const recovery = vi.fn();
const saveFailed = vi.fn();
function read(keys: string | string[]) {
  return structuredClone(
    Object.fromEntries((Array.isArray(keys) ? keys : [keys]).map((key) => [key, stored[key]])),
  );
}
function emit(key: string, value: unknown) {
  stored[key] = structuredClone(value);
  for (const listener of listeners)
    listener({ [key]: { newValue: structuredClone(value) } }, 'local');
}
function create(config: PlatformFolderConfig): FolderRepository {
  repository = new FolderRepository(
    config,
    config === GEMINI_FOLDER_CONFIG
      ? new LocalStorageFolderAdapter()
      : new AIStudioFolderStorageAdapter(),
    {
      onChange: () => {},
      onAccountReleased: () => {},
      onRecovery: recovery,
      onSaveFailed: saveFailed,
      isEnabled: () => true,
      onExternalChange: () => void repository?.loadData(),
    },
  );
  return repository;
}

beforeEach(() => {
  vi.useFakeTimers();
  originalStorage = chrome.storage;
  stored = {};
  listeners = new Set();
  recovery.mockReset();
  saveFailed.mockReset();
  get.mockReset().mockImplementation(async (keys) => read(keys));
  set.mockReset().mockImplementation(async (items) => {
    for (const [key, value] of Object.entries(items)) emit(key, value);
  });
  chrome.storage = {
    local: { get, set, remove: vi.fn(async () => {}) },
    sync: { get: vi.fn(async () => ({})), set: vi.fn(async () => {}) },
    onChanged: {
      addListener: (listener: Listener) => listeners.add(listener),
      removeListener: (listener: Listener) => listeners.delete(listener),
    },
  } as unknown as typeof chrome.storage;
  localStorage.clear();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  repository?.destroy();
  repository = undefined;
  chrome.storage = originalStorage;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('Enterprise folders on an origin shared by organizations', () => {
  const { config } = enterpriseFolders(
    'https://vertexaisearch.cloud.google.com/u/1/us/home/cid/team',
  )!.row;

  it('keeps loads, edits and unload snapshots out of the host page', async () => {
    stored[config.storageKey] = folder('Private project');
    const repo = create(config);
    await repo.init();
    repo.data = folder('New title');
    expect(await repo.saveData()).toBe(true);
    window.dispatchEvent(new Event('beforeunload'));
    await repo.destroy();

    expect(stored[config.storageKey]).toMatchObject({ folders: [{ name: 'New title' }] });
    for (const slot of ['primary', 'emergency', 'beforeUnload', 'metadata'] as const) {
      expect(localStorage.getItem(dataBackupKey(config.backupNamespace, slot))).toBeNull();
    }
  });

  it('never restores page-supplied folders over a damaged private bucket', async () => {
    const repo = create(config);
    stored[config.storageKey] = folder('Private project');
    await repo.init();
    const key = dataBackupKey(config.backupNamespace, 'primary');
    const foreign = JSON.stringify({
      data: folder('Other organization'),
      metadata: { timestamp: new Date().toISOString() },
    });
    localStorage.setItem(key, foreign);
    const broken = { folders: [], folderContents: [] };
    stored[config.storageKey] = broken;
    await repo.loadData();

    expect(repo.data.folders[0]?.name).toBe('Private project');
    expect(repo.canEdit).toBe(false);
    expect(recovery).toHaveBeenCalledWith('unreadable');
    expect(stored[config.storageKey]).toEqual(broken);
    expect(localStorage.getItem(key)).toBe(foreign);
    await vi.advanceTimersByTimeAsync(1000);
    expect(recovery).toHaveBeenCalledTimes(1);
    stored[config.storageKey] = folder('Recovered project');
    await vi.advanceTimersByTimeAsync(2000);
    expect(repo.canEdit).toBe(true);
    expect(repo.data.folders[0]?.name).toBe('Recovered project');
  });

  it('reports a failed extension write and keeps the edit in memory without a page fallback', async () => {
    const repo = create(config);
    await repo.init();
    set.mockRejectedValue(new Error('Quota reached'));
    repo.data = folder('Unsaved');
    expect(await repo.saveData()).toBe(false);
    expect(saveFailed).toHaveBeenCalledTimes(1);
    expect(repo.data.folders[0]?.name).toBe('Unsaved');
    expect(stored[config.storageKey]).toBeUndefined();
    await repo.destroy();
    expect(localStorage.getItem(dataBackupKey(config.backupNamespace, 'emergency'))).toBeNull();
  });
});

describe.each([GEMINI_FOLDER_CONFIG, AISTUDIO_FOLDER_CONFIG, FOLDER_SITE_TABLE.chatgpt.config])(
  'recovery freshness for $storageKey',
  (config) => {
    it.each(config.recoverMissingData ? ['corrupt', 'missing'] : ['corrupt'])(
      'ordinary-load recovery does not overwrite a newer external folder write when primary data is %s',
      async (primary) => {
        await new DataBackupService<FolderData>(
          config.backupNamespace,
          validateFolderData,
        ).createPrimaryBackup(folder('Older backup'));
        if (primary === 'corrupt') stored[config.storageKey] = { folders: [], folderContents: [] };
        const hydrationStarted = deferred<void>();
        const hydration = deferred<Record<string, unknown>>();
        get.mockImplementation(async (keys) => {
          if (Array.isArray(keys) && keys.some((key) => key.startsWith('gvBackup_'))) {
            hydrationStarted.resolve();
            return hydration.promise;
          }
          return read(keys);
        });
        const repo = create(config);
        const loading = repo.init();
        await hydrationStarted.promise;
        const newer = folder('Saved elsewhere');
        emit(config.storageKey, newer);
        hydration.resolve({});
        await loading;

        expect(stored[config.storageKey]).toEqual(newer);
        expect(recovery).not.toHaveBeenCalledWith('recovered');
        // The deferred fresh read must reopen editing, rather than leave a startup session stuck.
        await vi.advanceTimersByTimeAsync(1000);
        expect(repo.canEdit).toBe(true);
        expect(repo.data.folders[0].name).toBe('Saved elsewhere');
        expect(stored[config.storageKey]).toEqual(newer);
        expect(set.mock.calls.some(([items]) => Object.hasOwn(items, config.storageKey))).toBe(
          false,
        );
      },
    );

    if (!config.recoverMissingData) {
      it('starts an absent bucket empty without recovering an older backup', async () => {
        await new DataBackupService<FolderData>(
          config.backupNamespace,
          validateFolderData,
        ).createPrimaryBackup(folder('Older backup'));
        const repo = create(config);
        await repo.init();

        expect(repo.canEdit).toBe(true);
        expect(repo.data).toEqual({ folders: [], folderContents: {} });
        expect(stored[config.storageKey]).toBeUndefined();
        expect(recovery).not.toHaveBeenCalled();
        expect(
          get.mock.calls.some(
            ([keys]) => Array.isArray(keys) && keys.some((key) => key.startsWith('gvBackup_')),
          ),
        ).toBe(false);
      });
    }
  },
);
