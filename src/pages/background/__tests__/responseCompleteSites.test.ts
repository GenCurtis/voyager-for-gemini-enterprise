import { type Mock, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StorageKeys } from '@/core/types/common';
import { CHATGPT_RESPONSE_NOTIFICATION_PLUGIN_ID } from '@/features/plugins/builtin/chatgptResponseNotification/manifest';
import { ENTERPRISE_RESPONSE_NOTIFICATION_PLUGIN_ID } from '@/features/plugins/builtin/enterpriseResponseNotification/manifest';

import { createResponseNotifications } from '../responseNotifications';

const api = vi.hoisted(() => ({
  createNotification: vi.fn(async (_id: string) => 'id'),
  clear: vi.fn(async (_id: string) => true),
  update: vi.fn(),
  permission: vi.fn(async () => true),
}));
vi.mock('webextension-polyfill', () => ({
  default: {
    notifications: { create: api.createNotification, clear: api.clear },
    tabs: { update: api.update },
  },
}));
vi.mock('@/core/utils/browser', () => ({
  getVoyagerBuildTarget: () => 'chrome',
  supportsExtensionNotifications: () => true,
}));
vi.mock('@/core/utils/notificationsPermission', () => ({
  hasNotificationsPermission: api.permission,
}));
const icon = vi.hoisted(() => ({ draw: vi.fn(async (): Promise<string | null> => null) }));
vi.mock('../notificationSiteIcon', () => ({ siteNotificationIcon: icon.draw }));
vi.mock('../allTranslations', () => ({
  getTranslation: async () => '{site} 思考完成',
}));

function storeSettings({
  geminiSwitch,
  chatgptPlugin,
  enterprisePlugin,
}: {
  geminiSwitch: boolean;
  chatgptPlugin?: boolean;
  enterprisePlugin?: boolean;
}): void {
  vi.mocked(chrome.storage.sync.get).mockImplementation((async () => ({
    [StorageKeys.RESPONSE_COMPLETE_NOTIFICATION_ENABLED]: geminiSwitch,
  })) as unknown as typeof chrome.storage.sync.get);
  vi.mocked(chrome.storage.local.get).mockImplementation((async () => ({
    [StorageKeys.PLUGINS_STATE]: {
      [CHATGPT_RESPONSE_NOTIFICATION_PLUGIN_ID]: { enabled: chatgptPlugin },
      [ENTERPRISE_RESPONSE_NOTIFICATION_PLUGIN_ID]: { enabled: enterprisePlugin },
    },
  })) as unknown as typeof chrome.storage.local.get);
}

function notifyFrom(url: string) {
  return createResponseNotifications().handle(
    {
      type: 'gv.responseComplete.notify',
      payload: { conversationUrl: url, conversationTitle: 'Reply OK', userPrompt: 'say OK' },
    },
    { url, tab: { id: 7, url } as chrome.tabs.Tab },
  );
}

describe('completion notifications per site', () => {
  beforeEach(() => {
    api.createNotification.mockClear();
  });

  afterEach(() => {
    api.permission.mockReset();
    (chrome.storage.sync.get as unknown as Mock).mockReset();
    (chrome.storage.local.get as unknown as Mock).mockReset();
  });

  const enterprise =
    'https://vertexaisearch.cloud.google.com/u/1/us/home/cid/acme/r/session/123?private';
  function fromEnterprise(
    url = enterprise,
    frameId = 0,
    tabUrl = url,
    service = createResponseNotifications(),
  ) {
    return service.handle(
      {
        type: 'gv.responseComplete.notify',
        payload: {
          conversationUrl: 'https://other.test/secret',
          conversationTitle: 'Secret title',
          userPrompt: 'Secret prompt',
        },
      },
      { id: chrome.runtime.id, frameId, url, tab: { id: 7, url: tabUrl } as chrome.tabs.Tab },
    );
  }

  it('omits even injected Enterprise titles and prompts from system notifications', async () => {
    storeSettings({ geminiSwitch: false, enterprisePlugin: true });
    await expect(fromEnterprise()).resolves.toEqual({ ok: true });
    expect(api.createNotification).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        title: 'Gemini Enterprise',
        message: 'Gemini Enterprise 思考完成',
      }),
    );
    expect(JSON.stringify(api.createNotification.mock.calls)).not.toContain('Secret');
  });

  it.each([
    enterprise.split('/r/session/')[0],
    enterprise.replace('123', '456'),
    enterprise.replace('session', 'research'),
  ])(
    'notifies after in-app navigation from %s without exposing a URL or a prompt',
    async (initial) => {
      storeSettings({ geminiSwitch: false, enterprisePlugin: true });
      await expect(fromEnterprise(initial, 0, enterprise)).resolves.toEqual({ ok: true });
      expect(api.createNotification).toHaveBeenCalledOnce();
      expect(JSON.stringify(api.createNotification.mock.calls)).not.toMatch(
        /Secret|https:|acme|private\?/,
      );
    },
  );

  it('rejects a live research document even if the original tab was a chat', async () => {
    storeSettings({ geminiSwitch: true, enterprisePlugin: true });
    const research = enterprise.replace('session', 'research');
    for (const initial of [enterprise, research]) {
      await expect(fromEnterprise(initial, 0, research)).resolves.toEqual({ ok: false });
    }
    expect(api.createNotification).not.toHaveBeenCalled();
  });

  it('requires both URLs to identify the same account, region and organization', async () => {
    storeSettings({ geminiSwitch: true, enterprisePlugin: true });
    for (const initial of [
      enterprise.replace('us', 'eu'),
      enterprise.replace('acme', 'wrong'),
      enterprise.replace('/acme/', '/other/../acme/'),
      enterprise.replace('123', '%31'),
      enterprise.replace('session', 'research').replace('acme', 'wrong'),
    ]) {
      await expect(fromEnterprise(initial, 0, enterprise)).resolves.toEqual({ ok: false });
    }
    expect(api.createNotification).not.toHaveBeenCalled();
  });

  it('dismisses private alerts without focusing a reused tab, even after worker restart', async () => {
    storeSettings({ geminiSwitch: false, enterprisePlugin: true });
    const service = createResponseNotifications();
    const addListener = vi.fn<(callback: (id: string) => void) => void>();
    vi.stubGlobal('chrome', { ...chrome, notifications: { onClicked: { addListener } } });
    try {
      await expect(fromEnterprise(enterprise, 0, enterprise, service)).resolves.toEqual({
        ok: true,
      });
      const [[id]] = api.createNotification.mock.calls;
      for (const worker of [service, createResponseNotifications()]) {
        worker.registerClickListener();
        addListener.mock.lastCall![0](id);
        await Promise.resolve();
        expect(api.clear).toHaveBeenCalledWith(id);
        expect(api.update).not.toHaveBeenCalled();
        api.clear.mockClear();
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('requires a top-frame Enterprise session, its own switch and the current permission', async () => {
    storeSettings({ geminiSwitch: true, chatgptPlugin: true });
    await expect(fromEnterprise()).resolves.toEqual({ ok: false });
    storeSettings({ geminiSwitch: true, enterprisePlugin: true });
    await expect(fromEnterprise(enterprise, 3)).resolves.toEqual({ ok: false });
    await expect(fromEnterprise(enterprise.split('/r/session/')[0])).resolves.toEqual({
      ok: false,
    });
    await expect(fromEnterprise(enterprise, 0, enterprise.replace('/1/', '/2/'))).resolves.toEqual({
      ok: false,
    });
    api.permission.mockResolvedValueOnce(false);
    await expect(fromEnterprise()).resolves.toEqual({ ok: false });
    expect(api.createNotification).not.toHaveBeenCalled();
  });

  it('names ChatGPT in a notification from a ChatGPT tab whose plugin is on', async () => {
    storeSettings({ geminiSwitch: false, chatgptPlugin: true });

    await expect(notifyFrom('https://chatgpt.com/c/abc')).resolves.toEqual({ ok: true });

    expect(api.createNotification).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ title: 'Reply OK', message: 'ChatGPT 思考完成: say OK' }),
    );
  });

  it('shows only the prompt beside the site logo', async () => {
    storeSettings({ geminiSwitch: false, chatgptPlugin: true });
    icon.draw.mockResolvedValueOnce('data:image/png;base64,TE9HTw==');

    await notifyFrom('https://chatgpt.com/c/abc');

    expect(icon.draw).toHaveBeenCalledWith('chatgpt');
    expect(api.createNotification).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ iconUrl: 'data:image/png;base64,TE9HTw==', message: 'say OK' }),
    );
  });

  it('titles an untitled conversation with its site', async () => {
    storeSettings({ geminiSwitch: false, chatgptPlugin: true });
    const url = 'https://chatgpt.com/';

    await createResponseNotifications().handle(
      {
        type: 'gv.responseComplete.notify',
        payload: { conversationUrl: url, conversationTitle: '', userPrompt: 'say OK' },
      },
      { url, tab: { id: 8, url } as chrome.tabs.Tab },
    );

    expect(api.createNotification).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ title: 'ChatGPT' }),
    );
  });

  it('keeps the Voyager icon where the site mark cannot be drawn', async () => {
    storeSettings({ geminiSwitch: false, chatgptPlugin: true });

    await notifyFrom('https://chatgpt.com/c/abc');

    expect(api.createNotification).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ iconUrl: 'chrome-extension://test-extension-id/icon-128.png' }),
    );
  });

  it('shows nothing for ChatGPT while its plugin is off, whatever the Gemini switch says', async () => {
    storeSettings({ geminiSwitch: true, chatgptPlugin: false });

    await expect(notifyFrom('https://chatgpt.com/c/abc')).resolves.toEqual({ ok: false });
    expect(api.createNotification).not.toHaveBeenCalled();
  });

  it('keeps naming Gemini and following its own switch on Gemini', async () => {
    storeSettings({ geminiSwitch: true, chatgptPlugin: false });

    await expect(notifyFrom('https://gemini.google.com/app/abc')).resolves.toEqual({ ok: true });
    expect(api.createNotification).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ message: 'Gemini 思考完成: say OK' }),
    );
  });
});
