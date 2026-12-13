import { afterEach, describe, expect, it, vi } from 'vitest';

import { type ConversationAnchors, alignToConversationCenter } from '../exportOverlayUi';

const noAnchors: ConversationAnchors = {
  topUserElement: () => null,
  conversationRoot: () => document.body,
};

function placeAt(el: HTMLElement, left: number, width: number, top = 0, height = 600): void {
  el.getBoundingClientRect = () =>
    ({
      left,
      width,
      top,
      height,
      right: left + width,
      bottom: top + height,
      x: left,
      y: top,
      toJSON: () => ({}),
    }) as DOMRect;
}

function mount(html: string): void {
  document.body.innerHTML = html;
}

describe('alignToConversationCenter', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.useRealTimers();
  });

  it('centres on the visible chat canvas rather than the window', () => {
    mount('<div id="chat-history"></div><div class="bar"></div>');
    placeAt(document.querySelector<HTMLElement>('#chat-history')!, 300, 600);
    const bar = document.querySelector<HTMLElement>('.bar')!;

    const stop = alignToConversationCenter(bar, noAnchors);

    expect(bar.style.left).toBe('600px');
    expect(bar.style.transform).toBe('translateX(-50%)');
    stop();
  });

  it('ignores a chat-history candidate that lives in the sidebar', () => {
    mount(`
      <nav><div class="chat-history-scroll-container"></div></nav>
      <div id="chat-history"></div>
      <div class="bar"></div>
    `);
    placeAt(document.querySelector<HTMLElement>('nav .chat-history-scroll-container')!, 0, 900);
    placeAt(document.querySelector<HTMLElement>('#chat-history')!, 400, 500);
    const bar = document.querySelector<HTMLElement>('.bar')!;

    const stop = alignToConversationCenter(bar, noAnchors);

    expect(bar.style.left).toBe('650px');
    stop();
  });

  it('falls back to the top user turn when no canvas or composer is visible', () => {
    mount('<div class="turn"></div><div class="bar"></div>');
    const turn = document.querySelector<HTMLElement>('.turn')!;
    placeAt(turn, 500, 400, 0, 40);
    const bar = document.querySelector<HTMLElement>('.bar')!;

    const stop = alignToConversationCenter(bar, {
      topUserElement: () => turn,
      conversationRoot: () => document.body,
    });

    expect(bar.style.left).toBe('700px');
    stop();
  });

  it('keeps both ends inside the viewport when a narrow question anchors a growing toolbar', () => {
    vi.useFakeTimers();
    mount('<div class="turn"></div><div class="bar"></div>');
    const turn = document.querySelector<HTMLElement>('.turn')!;
    const bar = document.querySelector<HTMLElement>('.bar')!;
    const viewport = window.innerWidth;
    placeAt(turn, viewport - 100, 80, 0, 48);
    placeAt(bar, 0, 360, 10, 42);
    const stop = alignToConversationCenter(bar, { ...noAnchors, topUserElement: () => turn });
    try {
      expect.soft(parseFloat(bar.style.left) + 180).toBeLessThanOrEqual(viewport - 16);
      placeAt(bar, 0, viewport - 32, 10, 42);
      vi.advanceTimersByTime(250);
      expect.soft(parseFloat(bar.style.left)).toBeCloseTo(viewport / 2, 0);
      placeAt(turn, 10, 48, 0, 40);
      placeAt(bar, 0, 510, 10, 42);
      window.dispatchEvent(new Event('resize'));
      expect(parseFloat(bar.style.left) - 255).toBeGreaterThanOrEqual(16);
    } finally {
      stop();
    }
  });

  it('stops following resizes after cleanup', () => {
    mount('<div id="chat-history"></div><div class="bar"></div>');
    const canvas = document.querySelector<HTMLElement>('#chat-history')!;
    placeAt(canvas, 300, 600);
    const bar = document.querySelector<HTMLElement>('.bar')!;
    const stop = alignToConversationCenter(bar, noAnchors);

    placeAt(canvas, 100, 600);
    window.dispatchEvent(new Event('resize'));
    expect(bar.style.left).toBe('400px');

    stop();
    placeAt(canvas, 300, 600);
    window.dispatchEvent(new Event('resize'));
    expect(bar.style.left).toBe('400px');
  });
});
