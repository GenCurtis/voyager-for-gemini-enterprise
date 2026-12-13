import { type Mock, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StorageKeys } from '@/core/types/common';
import { CHATGPT_RESPONSE_NOTIFICATION_PLUGIN_ID } from '@/features/plugins/builtin/chatgptResponseNotification/manifest';
import { ENTERPRISE_RESPONSE_NOTIFICATION_PLUGIN_ID } from '@/features/plugins/builtin/enterpriseResponseNotification/manifest';

import { createResponseNotifications } from '../responseNotifications';

const api = vi.hoisted(() => ({
  createNotification: vi.fn(async (_id: string) => 'id'),
  clear: vi.fn(async (_id: string) => true),
  update: vi.fn(),
  focus: vi.fn(),
  open: vi.fn(),
  permission: vi.fn(async () => true),
}));
vi.mock('webextension-polyfill', () => ({
  default: {
    notifications: { create: api.createNotification, clear: api.clear },
    tabs: { update: api.update, create: api.open },
    windows: { update: api.focus },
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
    vi.clearAllMocks();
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
    documentId?: string,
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
      {
        id: chrome.runtime.id,
        frameId,
        documentId,
        url,
        tab: { id: 7, url: tabUrl } as chrome.tabs.Tab,
      },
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
        await addListener.mock.lastCall![0](id);
        expect(api.clear).toHaveBeenCalledWith(id);
        expect(api.update).not.toHaveBeenCalled();
        api.clear.mockClear();
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  describe('return to the document that received the Enterprise completion', () => {
    const home = enterprise.split('/r/session/')[0];
    const tab: Pick<chrome.tabs.Tab, 'id' | 'url' | 'windowId' | 'pendingUrl'> = {
      id: 7,
      url: enterprise,
      windowId: 5,
    };
    const bindings = new Map<string, unknown>();
    const get = vi.fn(async () => ({ ...tab }));
    const sendMessage = vi.fn(async (_id: number, request: { receipt: string }) => request.receipt);
    const click = vi.fn<(fn: (id: string) => void) => void>();
    const close = vi.fn<(fn: (id: string) => void) => void>();
    const set = vi.fn(async (values: Record<string, unknown>) => {
      for (const [key, value] of Object.entries(values)) bindings.set(key, value);
    });
    beforeEach(() => {
      storeSettings({ geminiSwitch: false, enterprisePlugin: true });
      bindings.clear();
      vi.stubGlobal('chrome', {
        ...chrome,
        notifications: { onClicked: { addListener: click }, onClosed: { addListener: close } },
        tabs: { get, sendMessage },
        storage: {
          ...chrome.storage,
          session: {
            get: async (key: string) => ({ [key]: bindings.get(key) }),
            set,
            remove: async (key: string) => {
              bindings.delete(key);
            },
          },
        },
      });
      api.update.mockResolvedValue(tab);
    });
    afterEach(() => vi.unstubAllGlobals());

    it('registers on the first delivery if the optional notification API was absent at startup', async () => {
      const service = createResponseNotifications();
      const notifications = chrome.notifications;
      vi.stubGlobal('chrome', { ...chrome, notifications: undefined });
      service.registerClickListener();
      vi.stubGlobal('chrome', { ...chrome, notifications });
      await fromEnterprise(enterprise, 0, enterprise, service, 'doc-1');
      expect(click).toHaveBeenCalledOnce();
      await click.mock.lastCall![0](api.createNotification.mock.calls[0][0]);
      expect(api.focus).toHaveBeenCalledOnce();
    });

    it('forgets the document if the system refuses the notification', async () => {
      api.createNotification.mockRejectedValueOnce(new Error('notifications unavailable'));
      await expect(
        fromEnterprise(enterprise, 0, enterprise, createResponseNotifications(), 'doc-1'),
      ).resolves.toEqual({ ok: false });
      expect(bindings.size).toBe(0);
    });

    async function alert() {
      const result = await fromEnterprise(
        home,
        0,
        enterprise,
        createResponseNotifications(),
        'doc-1',
      );
      const [[id]] = api.createNotification.mock.calls;
      // The service worker may have restarted since delivery.
      createResponseNotifications().registerClickListener();
      return { result, id, activate: () => click.mock.lastCall![0](id) };
    }

    it('focuses only the original top document, with no URL or chat text in storage or the system alert', async () => {
      const { result, id, activate } = await alert();
      expect(result).toEqual({ ok: true, receipt: id });
      expect([...bindings.values()]).toEqual([{ tabId: 7, documentId: 'doc-1' }]);
      expect(JSON.stringify([api.createNotification.mock.calls, set.mock.calls])).not.toMatch(
        /Secret|https:|acme/,
      );
      get.mockResolvedValueOnce({ ...tab, url: enterprise + '#section' });
      await activate();
      expect(sendMessage).toHaveBeenCalledWith(
        7,
        { type: 'gv.responseComplete.confirm', receipt: id },
        { frameId: 0, documentId: 'doc-1' },
      );
      expect(api.update).toHaveBeenCalledWith(7, { active: true });
      expect(api.focus).toHaveBeenCalledWith(5, { focused: true });
      expect(bindings.size).toBe(0);
      await activate();
      expect(api.update).toHaveBeenCalledOnce();
    });

    it.each([
      'workspace',
      'session',
      'pending',
      'no reply',
      'wrong receipt',
      'disabled',
      'dismissed',
      'permission lost',
      'storage unavailable',
    ])('only clears when the document cannot confirm (%s)', async (reason) => {
      if (reason === 'storage unavailable') set.mockRejectedValueOnce(new Error('unavailable'));
      const { result, id, activate } = await alert();
      if (reason === 'storage unavailable') expect(result).toEqual({ ok: true });
      if (reason === 'disabled') storeSettings({ geminiSwitch: true, enterprisePlugin: false });
      if (reason === 'dismissed') await close.mock.lastCall?.[0](id);
      if (reason === 'permission lost') api.permission.mockResolvedValueOnce(false);
      if (reason === 'no reply') sendMessage.mockRejectedValueOnce(new Error('No receiving end'));
      if (reason === 'wrong receipt') sendMessage.mockResolvedValueOnce('other');
      if (reason === 'pending') get.mockResolvedValueOnce({ ...tab, pendingUrl: home });
      if (reason === 'workspace' || reason === 'session') {
        get.mockResolvedValueOnce(tab).mockResolvedValueOnce({
          ...tab,
          url:
            reason === 'workspace'
              ? enterprise.replace('acme', 'other')
              : enterprise.replace('123', '456'),
        });
      }
      await activate();
      expect(api.clear).toHaveBeenCalledWith(id);
      expect(api.update).not.toHaveBeenCalled();
      expect(api.focus).not.toHaveBeenCalled();
      expect(api.open).not.toHaveBeenCalled();
      expect(bindings.size).toBe(0);
    });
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
