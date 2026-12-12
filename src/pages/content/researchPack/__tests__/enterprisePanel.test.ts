// @vitest-environment-options { "url": "https://vertexaisearch.cloud.google.com/u/1/us/home/cid/demo/r/session/123" }
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { ENTERPRISE_SITE_ID } from '@/core/services/enterpriseChatRoute';
import { isUserEvent } from '@/core/utils/userEvent';
import { requireBundledSiteAdapter } from '@/features/plugins/catalog/sites';
import { PluginHost } from '@/features/plugins/runtime/PluginHost';
import { fireStateChange, mockState } from '@/features/plugins/runtime/PluginHost.testHarness';
import { registerNativeHandler } from '@/features/plugins/runtime/nativeHandlers';
import { BuiltinPluginSource } from '@/features/plugins/sources/BuiltinPluginSource';
import { enterpriseResearchPackKey } from '@/features/researchPack/services/enterprisePack';
import { NATIVE_HANDLER_BINDINGS } from '@/pages/content/pluginNativeRegistration';
import { confirmDriver } from '@/tests/confirmDriver';

import { startResearchPack } from '../index';
import { emitStorageChange, sharedStorage, shownItems } from './fixtures';

vi.mock('@/core/utils/userEvent', () => ({ isUserEvent: vi.fn(() => true) }));

const id = 'voyager.gemini-enterprise-research-pack';
const sourceUrl = location.href;
const key = enterpriseResearchPackKey(sourceUrl)!;
const other = sourceUrl.replace('/demo/', '/other/');
const launcher = () => document.querySelector<HTMLButtonElement>('.gv-rp-launcher')!;
const copy = () => document.querySelectorAll<HTMLButtonElement>('.gv-rp-actions button')[1];
const writeText = vi.fn(async (_text: string) => {});
const sent = vi.fn(async () => undefined);
let stop: (() => void) | undefined;
let db: ReturnType<typeof sharedStorage>;
const settle = () => vi.advanceTimersByTimeAsync(1);

beforeEach(async () => {
  vi.useFakeTimers();
  vi.mocked(isUserEvent).mockReset().mockReturnValue(true);
  history.replaceState(null, '', sourceUrl);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  db = sharedStorage();
  await db.store.apply(key, {
    kind: 'add',
    draft: {
      platform: ENTERPRISE_SITE_ID,
      sourceUrl,
      sourceTitle: 'Study',
      text: 'Workspace note',
      prompt: 'Explain',
      excerpt: false,
      citations: [{ url: 'https://example.org/a', title: 'Paper' }],
    },
  });
});

afterEach(() => {
  stop?.();
  stop = undefined;
  vi.useRealTimers();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function start() {
  stop = startResearchPack({
    store: db.store,
    continueIn: { send: sent, writeClipboard: writeText },
  });
  await settle();
}

it('runs only when the packaged Enterprise plugin is enabled and removes its UI on disable', async () => {
  const plugin = (await new BuiltinPluginSource().list()).find((m) => m.id === id);
  expect(plugin?.matches).toEqual(requireBundledSiteAdapter(ENTERPRISE_SITE_ID).matches);
  mockState({});
  registerNativeHandler(id, NATIVE_HANDLER_BINDINGS[id]);
  const host = new PluginHost({
    doc: document,
    url: location.href,
    sources: [new BuiltinPluginSource()],
    initialAdapter: Promise.resolve(requireBundledSiteAdapter(ENTERPRISE_SITE_ID)),
    requestCatalogRefresh: () => {},
  });
  stop = () => host.stop();
  await host.start();
  expect(document.querySelector('.gv-rp-root')).toBeNull();
  for (const enabled of [true, false, true, false]) {
    fireStateChange({ [id]: { enabled, installedAt: 1 } });
    await host.whenSettled();
    expect(document.querySelectorAll('.gv-rp-root')).toHaveLength(enabled ? 1 : 0);
  }
});

it('exposes the draft only while open and never contacts cross-site handoff or shared templates', async () => {
  await start();
  expect(launcher().hidden).toBe(false);
  expect(shownItems()).toEqual([]);
  vi.mocked(isUserEvent).mockReturnValueOnce(false);
  launcher().click();
  expect(shownItems()).toEqual([]);
  launcher().click();
  expect(shownItems()).toEqual(['Workspace note']);
  expect(document.querySelector('.gv-rp-continue, .gv-rp-templates')).toBeNull();
  expect(sent).not.toHaveBeenCalled();
  const input = document.querySelector<HTMLTextAreaElement>('.gv-rp-instruction')!;
  input.value = 'Compare costs';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  copy().click();
  await settle();
  const markdown = writeText.mock.calls[0][0];
  expect(markdown).toContain('Gemini Enterprise');
  expect(markdown).toContain('## Instruction\n\nCompare costs');
  expect(markdown).toContain('[Paper](https://example.org/a)');
  expect(db.instruction(key)).toBe('Compare costs');
  document.querySelector<HTMLButtonElement>('.gv-rp-close')!.click();
  expect(document.body.textContent).not.toContain('Workspace note');
});

it('keeps the pack on home, rejects an old action before route polling and clears on workspace change', async () => {
  await start();
  history.pushState(null, '', sourceUrl.split('/r/session/')[0]);
  window.dispatchEvent(new PopStateEvent('popstate'));
  launcher().click();
  expect(shownItems()).toEqual(['Workspace note']);
  const stale = copy();
  history.replaceState(null, '', other);
  stale.click();
  expect(writeText).not.toHaveBeenCalled();
  window.dispatchEvent(new PopStateEvent('popstate'));
  await settle();
  expect(shownItems()).toEqual([]);
  expect(launcher().hidden).toBe(true);
  expect(db.at(key)).toHaveLength(1);
});

it('does not update a retained panel while closed or accept detached control clicks', async () => {
  await start();
  launcher().click();
  const old = document.querySelector('.gv-rp-panel')!;
  const orphan = copy();
  document.body.append(orphan);
  orphan.click();
  expect(writeText).not.toHaveBeenCalled();
  document.querySelector<HTMLButtonElement>('.gv-rp-close')!.click();
  const snapshot = await db.store.apply(key, {
    kind: 'setInstruction',
    instruction: 'New private instruction',
  });
  emitStorageChange({ [key]: { newValue: snapshot.pack } }, 'local');
  expect(old.textContent).not.toContain('New private instruction');
  expect(old.textContent).not.toContain('Workspace note');
  expect(old.querySelector('textarea')!.value).toBe('');
  launcher().click();
  expect(document.querySelector('textarea')!.value).toBe('New private instruction');
});

it('keeps the last user edit through immediate teardown, ignoring later changes to the DOM', async () => {
  await start();
  launcher().click();
  const input = document.querySelector<HTMLTextAreaElement>('.gv-rp-instruction')!;
  input.value = 'last edit';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.value = 'not typed';
  stop?.();
  stop = undefined;
  await settle();
  expect(db.instruction(key)).toBe('last edit');
});

it('requires a user choice to clear the pack even after opening the confirmation', async () => {
  await start();
  launcher().click();
  document.querySelector<HTMLButtonElement>('.gv-rp-actions .gv-rp-btn-quiet')!.click();
  const choice = confirmDriver.labels().at(-1)!;
  vi.mocked(isUserEvent).mockReturnValueOnce(false);
  confirmDriver.answer(choice);
  await settle();
  expect(db.at(key)).toHaveLength(1);
  confirmDriver.answer(choice);
  await settle();
  expect(db.at(key)).toHaveLength(0);
});

it('hides the launcher outside a chat workspace and resumes on return', async () => {
  await start();
  launcher().click();
  history.replaceState(null, '', '/u/1/us/settings');
  window.dispatchEvent(new PopStateEvent('popstate'));
  await settle();
  expect(launcher().hidden).toBe(true);
  expect(shownItems()).toEqual([]);
  history.replaceState(null, '', sourceUrl);
  window.dispatchEvent(new PopStateEvent('popstate'));
  await settle();
  launcher().click();
  expect(shownItems()).toEqual(['Workspace note']);
});

it('locks on a mismatched storage event and recovers by rereading the active workspace', async () => {
  await start();
  launcher().click();
  const spoof = { ...db.stored(key), workspaceKey: enterpriseResearchPackKey(other), revision: 50 };
  emitStorageChange({ [key]: { newValue: spoof } }, 'local');
  expect(shownItems()).toEqual([]);
  expect(copy().disabled).toBe(true);
  document.querySelector<HTMLButtonElement>('.gv-rp-load-error button')!.click();
  await settle();
  expect(shownItems()).toEqual(['Workspace note']);
});
