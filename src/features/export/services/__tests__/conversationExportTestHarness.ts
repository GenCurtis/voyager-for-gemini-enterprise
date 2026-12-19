import { vi } from 'vitest';

import { resolveExportAdapter } from '@/pages/content/export/adapter/platformAdapters';

import type { ChatTurn, ConversationMetadata } from '../../types/export';
import { createContentExtractor, extractTurnContent } from '../DOMContentExtractor';

const extractor = createContentExtractor(resolveExportAdapter());

export const extracted = (turns: ChatTurn[]): ChatTurn[] =>
  turns.map((turn) => extractTurnContent(turn, extractor));

export const mockMetadata: ConversationMetadata = {
  url: 'https://gemini.google.com/app/test',
  exportedAt: '2025-01-15T10:30:00.000Z',
  count: 2,
  title: 'Premier League Fantasy',
};

export const mockTurns: ChatTurn[] = [
  {
    user: 'Test question',
    assistant: 'Test answer',
    starred: false,
  },
];

export function setUserAgentVendor(userAgent: string, vendor: string): void {
  Object.defineProperty(global.navigator, 'userAgent', {
    value: userAgent,
    configurable: true,
  });
  Object.defineProperty(global.navigator, 'vendor', {
    value: vendor,
    configurable: true,
  });
}

export function installConversationExportDomMocks(): void {
  document.body.innerHTML = '';
  setUserAgentVendor(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'Google Inc.',
  );

  global.URL.createObjectURL = vi.fn(() => 'blob:test');
  global.URL.revokeObjectURL = vi.fn();

  (global.window as Window & { print: () => void }).print = vi.fn();

  const originalCreateElement = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation((tagName) => {
    const element = originalCreateElement(tagName);
    if (tagName === 'a') {
      element.click = vi.fn();
    }
    return element;
  });
}
