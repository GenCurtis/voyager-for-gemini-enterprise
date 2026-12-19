import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { NATIVE_OPEN_CONVERSATION_MESSAGE } from '../nativeOpenConversation';

function readText(relPath: string): string {
  return readFileSync(resolve(process.cwd(), relPath), 'utf8');
}

function capture(source: string, pattern: RegExp, label: string): string {
  const match = pattern.exec(source);
  expect(match?.[1], `Could not find ${label}`).toBeTruthy();
  return match![1];
}

describe('cross-boundary string contracts', () => {
  it('matches native Safari notification message name between TS and Swift', () => {
    const swift = readText('Voyager/Shared/NativeSupport.swift');
    const swiftName = capture(
      swift,
      /static let openConversationMessageName\s*=\s*"([^"]+)"/,
      'VoyagerNotificationDestination.openConversationMessageName',
    );
    expect(NATIVE_OPEN_CONVERSATION_MESSAGE).toBe(swiftName);
  });

  it('matches prevent-auto-scroll bridge element ID between TS and MAIN-world script', () => {
    const ts = readText('src/pages/content/preventAutoScroll/bridge.ts');
    const js = readText('public/prevent-auto-scroll.js');
    expect(capture(ts, /const GV_BRIDGE_ID\s*=\s*'([^']+)'/, 'GV_BRIDGE_ID')).toBe(
      capture(js, /const BRIDGE_ID\s*=\s*'([^']+)'/, 'BRIDGE_ID'),
    );
  });

  it('matches history observer channel names between TS and gemini-network-observer.js', () => {
    const ts = readText('src/pages/content/timestamp/historyTimestamps.ts');
    const js = readText('public/gemini-network-observer.js');
    expect(capture(ts, /export const OBS_SRC\s*=\s*'([^']+)'/, 'OBS_SRC')).toBe(
      capture(js, /var HISTORY_SOURCE\s*=\s*'([^']+)'/, 'HISTORY_SOURCE'),
    );
    expect(capture(ts, /const OBS_CMD\s*=\s*'([^']+)'/, 'OBS_CMD')).toBe(
      capture(js, /var CMD\s*=\s*'([^']+)'/, 'CMD'),
    );
  });

  it('matches usage observer channel names between TS and MAIN-world observers', () => {
    const ts = readText('src/pages/content/usageStatus/usageRefresh.ts');
    const usageJs = readText('public/usage-observer.js');
    const netJs = readText('public/gemini-network-observer.js');
    const obsSrc = capture(ts, /const OBS_SRC\s*=\s*'([^']+)'/, 'usage OBS_SRC');
    const obsCmd = capture(ts, /const OBS_CMD\s*=\s*'([^']+)'/, 'usage OBS_CMD');
    expect(obsSrc).toBe(capture(usageJs, /var SRC\s*=\s*'([^']+)'/, 'usage-observer SRC'));
    expect(obsCmd).toBe(capture(usageJs, /var CMD\s*=\s*'([^']+)'/, 'usage-observer CMD'));
    expect(netJs).toContain(`source: '${obsSrc}'`);
  });
});
