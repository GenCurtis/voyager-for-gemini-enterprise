import type { TrustMap } from './types';

/** Enterprise uses the sidebar for placement. The other selectors affect input or turn data. */
export const GEMINI_ENTERPRISE_TRUST = {
  assistantTurn: { tier: 'A' },
  'code.host': {
    tier: 'A',
    why: 'The native fold action requires a bundled host identity and its directly slotted code.',
  },
  'code.collapse': {
    tier: 'A',
    why: 'Only a packaged collapse button may receive a click in an expanded code block.',
  },
  'code.expand': {
    tier: 'A',
    why: 'The paired expand button proves the folded state before a bulk action can click it.',
  },
  codeBlock: { tier: 'A' },
  composer: { tier: 'A' },
  composerRoot: { tier: 'A' },
  scrollContainer: { tier: 'A' },
  sendButton: { tier: 'A' },
  sidebar: { tier: 'B' },
  thinkingBlock: { tier: 'A' },
  'timeline.userText': {
    tier: 'A',
    why: 'The bundled Enterprise reader must identify the prompt inside the renderer shadow root independently of toolbar text.',
  },
  userTurn: { tier: 'A' },
} satisfies TrustMap;
