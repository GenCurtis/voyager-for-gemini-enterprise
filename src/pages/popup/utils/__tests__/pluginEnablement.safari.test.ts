import { type Mock, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StorageKeys } from '@/core/types/common';
import { importLocalPlugin } from '@/features/plugins/local/localPluginImport';
import { listPluginManifestsWithSources } from '@/features/plugins/sources/defaultSources';
import type { PluginManifest } from '@/features/plugins/types';

import { setPluginEnabledWithSiteAccess } from '../pluginEnablement';

const { containsMock, requestMock, browserKind, polyfill } = vi.hoisted(() => {
  const containsMock = vi.fn();
  const requestMock = vi.fn();
  return {
    containsMock,
    requestMock,
    browserKind: { firefox: false, safari: false, dynamicRegistration: true },
    polyfill: {
      permissions: { contains: containsMock, request: requestMock } as
        | { contains: typeof containsMock; request: typeof requestMock }
        | undefined,
      runtime: { sendMessage: vi.fn().mockResolvedValue({ ok: true }) },
    },
  };
});

vi.mock('webextension-polyfill', () => ({ default: polyfill }));

vi.mock('@/core/utils/browser', () => ({
  getVoyagerBuildTarget: () =>
    browserKind.firefox ? 'firefox' : browserKind.safari ? 'safari' : 'chrome',
  isFirefox: () => browserKind.firefox,
  browserSupportsDynamicContentScriptRegistration: () => browserKind.dynamicRegistration,
  // A frame without the permissions API lacks scripting too, as Firefox's panel does.
  supportsDynamicContentScriptRegistration: () =>
    browserKind.dynamicRegistration && polyfill.permissions !== undefined,
}));

const STATE = StorageKeys.PLUGINS_STATE;
const ID = 'local.me.wide-chat';
const CLAUDE = 'https://claude.ai/chat/1';

function authored(css: string): Record<string, unknown> {
  return {
    id: 'me.wide-chat',
    name: 'Wide chat',
    version: '1.0.0',
    description: 'Widen the Claude chat column',
    author: 'Me',
    category: 'layout',
    license: 'MIT',
    engine: '>=1.0.0',
    tier: 'declarative',
    matches: ['https://claude.ai/*'],
    i18n: { zh: { name: '宽聊天', settings: { width: { label: '宽度' } } } },
    contributes: {
      settings: { width: { type: 'number', label: 'Width', default: 60, min: 40, max: 100 } },
      styles: [{ css }],
    },
  };
}

let memory: Record<string, unknown>;

beforeEach(() => {
  memory = {};
  (chrome.storage.local.get as unknown as Mock).mockImplementation(
    async (defaults: Record<string, unknown>) => {
      const out: Record<string, unknown> = {};
      for (const [key, fallback] of Object.entries(defaults)) {
        out[key] = key in memory ? structuredClone(memory[key]) : fallback;
      }
      return out;
    },
  );
  (chrome.storage.local.set as unknown as Mock).mockImplementation(
    async (items: Record<string, unknown>) => {
      Object.assign(memory, structuredClone(items));
    },
  );
});

afterEach(() => {
  (chrome.storage.local.get as unknown as Mock).mockReset();
  (chrome.storage.local.set as unknown as Mock).mockReset();
  containsMock.mockReset();
  requestMock.mockReset();
  browserKind.firefox = false;
  browserKind.safari = false;
  browserKind.dynamicRegistration = true;
  polyfill.permissions = { contains: containsMock, request: requestMock };
});

/** The manifest the popup renders, listed the way `usePopupPlugins` lists it. */
async function shownManifest(): Promise<PluginManifest> {
  const records = await listPluginManifestsWithSources(undefined, {
    url: CLAUDE,
    host: 'claude.ai',
  });
  const record = records.find(({ manifest }) => manifest.id === ID);
  if (!record) throw new Error('local plugin not listed');
  return record.manifest;
}

function enabled(): boolean {
  const state = memory[STATE] as Record<string, { enabled: boolean }> | undefined;
  return state?.[ID]?.enabled === true;
}

describe('turning a site plugin on in Safari, which grants access only within the click', () => {
  it('asks for the site before any other await, then saves the switch', async () => {
    browserKind.safari = true;
    await importLocalPlugin(authored('.gv-wide{max-width:none}'));
    const writesBeforeAsk = (chrome.storage.local.set as unknown as Mock).mock.calls.length;
    let writesWhenAsked = -1;
    requestMock.mockImplementation(async () => {
      writesWhenAsked = (chrome.storage.local.set as unknown as Mock).mock.calls.length;
      return true;
    });

    // Not awaited: the request has to start in the click's own synchronous turn.
    const outcome = setPluginEnabledWithSiteAccess(await shownManifest(), true, CLAUDE, vi.fn());
    expect(requestMock).toHaveBeenCalledOnce();

    expect(await outcome).toBe('enabled');
    expect(writesWhenAsked).toBe(writesBeforeAsk);
    expect(enabled()).toBe(true);
  });

  it('leaves the switch off when Safari refuses', async () => {
    browserKind.safari = true;
    await importLocalPlugin(authored('.gv-wide{max-width:none}'));
    requestMock.mockRejectedValue(
      new Error('Invalid call to permissions.request(). Must be called during a user gesture.'),
    );

    const outcome = await setPluginEnabledWithSiteAccess(
      await shownManifest(),
      true,
      CLAUDE,
      vi.fn(),
    );

    expect(outcome).toBe('denied');
    expect(enabled()).toBe(false);
  });

  it('writes nothing when Safari refuses, so no switch entry appears', async () => {
    browserKind.safari = true;
    await importLocalPlugin(authored('.gv-wide{max-width:none}'));
    const before = structuredClone(memory[STATE]);
    const set = chrome.storage.local.set as unknown as Mock;
    const writesBefore = set.mock.calls.length;
    requestMock.mockRejectedValue(new Error('Must be called during a user gesture.'));

    await setPluginEnabledWithSiteAccess(await shownManifest(), true, CLAUDE, vi.fn());

    expect(set.mock.calls.length).toBe(writesBefore);
    expect(memory[STATE]).toEqual(before);
  });

  it('keeps a switch that is already on when Safari refuses a repeated turn-on', async () => {
    browserKind.safari = true;
    await importLocalPlugin(authored('.gv-wide{max-width:none}'));
    requestMock.mockResolvedValueOnce(true);
    await setPluginEnabledWithSiteAccess(await shownManifest(), true, CLAUDE, vi.fn());
    expect(enabled()).toBe(true);
    requestMock.mockRejectedValueOnce(new Error('Must be called during a user gesture.'));
    const onEnabledChange = vi.fn();

    const outcome = await setPluginEnabledWithSiteAccess(
      await shownManifest(),
      true,
      CLAUDE,
      onEnabledChange,
    );

    expect(outcome).toBe('denied');
    expect(enabled()).toBe(true);
    expect(onEnabledChange).not.toHaveBeenCalledWith(false);
  });
});
