// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/team/r/session/first" }
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { ENTERPRISE_ORIGIN } from '@/core/services/enterpriseChatRoute';
import { parsePanelTabRequest } from '@/features/panel/tabRequests';
import { PluginScope } from '@/features/plugins/runtime/pluginScope';

import { readEnterpriseDialogue } from '../../enterpriseDialogue';
import { activateEnterpriseContextSync } from '../enterprise';

vi.mock('../../enterpriseDialogue', () => ({ readEnterpriseDialogue: vi.fn() }));

const path = location.pathname;
const popup = { id: chrome.runtime.id, url: chrome.runtime.getURL('src/pages/popup/index.html') };
const request = { action: 'sync_enterprise_to_ide', enterprisePath: path, port: 4040 };
const turns = [
  { user: 'Question', assistant: 'Reply' },
  { user: 'Second', assistant: 'Final' },
];
let listener: Parameters<typeof chrome.runtime.onMessage.addListener>[0];
let scope: PluginScope;
function dispatch(r: unknown = request, s: chrome.runtime.MessageSender = popup) {
  const reply = vi.fn();
  const result = listener(r, s, reply);
  return { reply, result };
}
beforeEach(() => {
  vi.clearAllMocks();
  history.replaceState({}, '', path);
  scope = new PluginScope();
  vi.mocked(readEnterpriseDialogue).mockResolvedValue(turns);
  vi.mocked(chrome.runtime.onMessage.addListener).mockImplementation((fn) => {
    listener = fn;
  });
  vi.mocked(chrome.runtime.sendMessage).mockResolvedValue({
    ok: true,
    data: { status: 'success', serverDetails: 'private' },
  } as never);
  vi.mocked(chrome.storage.sync.get).mockResolvedValue({ contextSyncPort: 4040 } as never);
  activateEnterpriseContextSync(scope);
});
afterEach(async () => {
  await scope.dispose();
  vi.restoreAllMocks();
});

it('requires the Enterprise popup action, current session and displayed port before a read', async () => {
  expect(parsePanelTabRequest(request)).toBeNull();
  expect(dispatch({ action: 'sync_to_ide' }).result).toBeUndefined();
  for (const field of [
    { enterprisePath: undefined },
    { enterprisePath: path + '/elsewhere' },
    { port: 0 },
    { port: '4040' },
    { port: 65536 },
  ]) {
    dispatch({ ...request, ...field });
  }
  for (const sender of [
    { ...popup, id: 'other' },
    { ...popup, url: location.href },
    { ...popup, tab: { url: location.href } as chrome.tabs.Tab },
  ]) {
    dispatch(request, sender);
  }
  await Promise.resolve();
  expect(readEnterpriseDialogue).not.toHaveBeenCalled();
  expect(chrome.runtime.sendMessage).not.toHaveBeenCalled();
});

it.each(['popup', 'options'])(
  'transfers ordered roles once from %s without session metadata or service response',
  async (source) => {
    const url = chrome.runtime.getURL('src/pages/options/index.html') + '?sourceTabId=12';
    const sent = dispatch(
      request,
      source === 'popup' ? popup : { id: chrome.runtime.id, url, tab: { url } as chrome.tabs.Tab },
    );
    expect(sent.result).toBe(true);
    const extra = dispatch();
    await vi.waitFor(() => expect(sent.reply).toHaveBeenCalledWith({ status: 'success' }));
    expect(extra.reply).toHaveBeenCalledWith(expect.objectContaining({ status: 'error' }));
    expect(chrome.runtime.sendMessage).toHaveBeenCalledTimes(1);
    const [message] = vi.mocked(chrome.runtime.sendMessage).mock.calls[0] as unknown as [
      { url: string; data: Array<Record<string, unknown>> },
    ];
    expect(message.url).toBe('http://127.0.0.1:4040/sync');
    expect(message.data.map((x) => [x.url, x.text, x.is_user_likely, x.is_ai_likely])).toEqual([
      [ENTERPRISE_ORIGIN, 'Question', true, false],
      [ENTERPRISE_ORIGIN, 'Reply', false, true],
      [ENTERPRISE_ORIGIN, 'Second', true, false],
      [ENTERPRISE_ORIGIN, 'Final', false, true],
    ]);
    expect(JSON.stringify(message)).not.toMatch(/cid|session|team/);
  },
);

it.each(['disable', 'route', 'port', 'partial'])(
  'never posts after %s while reading',
  async (reason) => {
    let resolve!: (v: typeof turns | null) => void;
    vi.mocked(readEnterpriseDialogue).mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    );
    const { reply } = dispatch();
    await vi.waitFor(() => expect(readEnterpriseDialogue).toHaveBeenCalled());
    if (reason === 'disable') await scope.dispose();
    if (reason === 'route') {
      history.pushState({}, '', path.replace('team', 'other'));
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
    if (reason === 'port')
      vi.mocked(chrome.storage.sync.get).mockResolvedValue({ contextSyncPort: 3030 } as never);
    resolve(reason === 'partial' ? null : turns);
    await vi.waitFor(() =>
      expect(reply).toHaveBeenCalledWith(expect.objectContaining({ status: 'error' })),
    );
    expect(chrome.runtime.sendMessage).not.toHaveBeenCalled();
    expect(reply).toHaveBeenCalledTimes(1);
  },
);
