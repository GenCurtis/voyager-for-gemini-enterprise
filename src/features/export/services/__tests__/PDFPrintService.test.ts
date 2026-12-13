import { afterEach, describe, expect, it, vi } from 'vitest';

import { PDFPrintService } from '../PDFPrintService';
import { resolveNativeSidebarTitle } from '../pdfPrintTitles';

describe('PDFPrintService', () => {
  afterEach(() => {
    try {
      window.dispatchEvent(new Event('afterprint'));
    } catch {
      /* ignore */
    }
    vi.useRealTimers();
    vi.clearAllMocks();
    document.body.innerHTML = '';
    document.title = 'Gemini';
    try {
      window.history.pushState({}, '', '/');
    } catch {
      /* ignore */
    }
  });

  it('triggers print and cleans up container on afterprint', async () => {
    vi.useFakeTimers();
    window.print = vi.fn();

    const exportPromise = PDFPrintService.export([{ user: 'u', assistant: 'a', starred: false }], {
      url: 'https://gemini.google.com/app/x',
      exportedAt: new Date().toISOString(),
      count: 1,
      title: 'My Chat',
    });

    await vi.advanceTimersByTimeAsync(100);
    await exportPromise;

    expect(window.print).toHaveBeenCalledOnce();
    expect(document.getElementById('gv-pdf-print-container')).toBeTruthy();

    window.dispatchEvent(new Event('afterprint'));
    expect(document.getElementById('gv-pdf-print-container')).toBeNull();
  });

  it('renders custom speaker labels as escaped text', async () => {
    window.print = vi.fn();

    await PDFPrintService.export(
      [{ user: 'u', assistant: 'a', starred: false }],
      {
        url: 'https://gemini.google.com/app/x',
        exportedAt: new Date().toISOString(),
        count: 1,
        title: 'Safe labels',
      },
      {
        speakerLabels: {
          user: '<img src=x onerror=alert(1)>',
          assistant: 'Nova & Co.',
        },
      },
    );

    const labels = Array.from(document.querySelectorAll('.gv-print-turn-label'));
    expect(labels.map((label) => label.textContent)).toEqual([
      '👤 <img src=x onerror=alert(1)>',
      '🤖 Nova & Co.',
    ]);
    expect(document.querySelector('.gv-print-turn-label img')).toBeNull();
  });

  it('injects print rules scoped by pdf printing class', async () => {
    window.print = vi.fn();

    await PDFPrintService.export([{ user: 'u', assistant: 'a', starred: false }], {
      url: 'https://gemini.google.com/app/x',
      exportedAt: new Date().toISOString(),
      count: 1,
      title: 'Scoped Print Styles',
    });

    const style = document.getElementById('gv-pdf-print-styles');
    const styleText = style?.textContent || '';

    expect(styleText).toContain('body.gv-pdf-printing > *:not(#gv-pdf-print-container)');
  });

  it('injects descendant display override to survive immersive-mode print rules', async () => {
    window.print = vi.fn();

    await PDFPrintService.export([{ user: 'u', assistant: 'a', starred: false }], {
      url: 'https://gemini.google.com/app/x',
      exportedAt: new Date().toISOString(),
      count: 1,
      title: 'Immersive Print Override',
    });

    const style = document.getElementById('gv-pdf-print-styles');
    const styleText = style?.textContent || '';

    expect(styleText).toMatch(
      /body\.gv-pdf-printing #gv-pdf-print-container \*\s*\{\s*display:\s*revert !important;/,
    );
  });

  it('restores KaTeX layout primitives after immersive-mode display override', async () => {
    window.print = vi.fn();

    await PDFPrintService.export([{ user: 'u', assistant: 'a', starred: false }], {
      url: 'https://gemini.google.com/app/x',
      exportedAt: new Date().toISOString(),
      count: 1,
      title: 'KaTeX Print Layout',
    });

    const style = document.getElementById('gv-pdf-print-styles');
    const styleText = style?.textContent || '';

    expect(styleText).toContain('.katex .vlist-t');
    expect(styleText).toContain('display: inline-table !important;');
    expect(styleText).toContain('.katex .vlist-r');
    expect(styleText).toContain('display: table-row !important;');
    expect(styleText).toContain('.katex .vlist,');
    expect(styleText).toContain('.katex .vlist-s');
    expect(styleText).toContain('display: table-cell !important;');
    expect(styleText).toContain('.katex .base');
    expect(styleText).toContain('white-space: nowrap !important;');
    expect(styleText).toContain('width: min-content !important;');
    expect(styleText).toContain('.katex .vlist > span');
    expect(styleText).toContain('height: 0 !important;');
    expect(styleText).toContain('.katex .mfrac .frac-line');
    expect(styleText).toContain('.katex .sqrt > .root');
    expect(styleText).toContain('.katex svg');
    expect(styleText).toContain('fill: currentColor !important;');
    expect(styleText).toContain('position: absolute !important;');
    expect(styleText).toContain('.katex img.katex-svg');
    expect(styleText).toContain('max-width: none !important;');
    expect(styleText).toContain('object-fit: fill !important;');
    expect(styleText).toContain('.katex .hide-tail');
    expect(styleText).toContain('.gv-print-turn-text .katex');
    expect(styleText).toContain('line-height: 1.2 !important;');
  });

  it('keeps cover page centered under immersive-mode display override', async () => {
    window.print = vi.fn();

    await PDFPrintService.export([{ user: 'u', assistant: 'a', starred: false }], {
      url: 'https://gemini.google.com/app/x',
      exportedAt: new Date().toISOString(),
      count: 1,
      title: 'Centered Cover',
    });

    const style = document.getElementById('gv-pdf-print-styles');
    const styleText = style?.textContent || '';

    expect(styleText).toMatch(
      /body\.gv-pdf-printing #gv-pdf-print-container \.gv-print-cover-page\s*\{[\s\S]*display:\s*flex !important;/,
    );
  });

  it('uses classed div containers instead of semantic print tags', async () => {
    window.print = vi.fn();

    await PDFPrintService.export([{ user: 'u', assistant: 'a', starred: false }], {
      url: 'https://gemini.google.com/app/x',
      exportedAt: new Date().toISOString(),
      count: 1,
      title: 'No Semantic Tags',
    });

    const container = document.getElementById('gv-pdf-print-container');
    expect(container).toBeTruthy();
    expect(container?.querySelector('header, main, article, footer')).toBeNull();
  });

  it('normalizes metadata title suffix when page title is generic', async () => {
    document.title = 'Gemini';
    window.print = vi.fn();

    await PDFPrintService.export([{ user: 'u', assistant: 'a', starred: false }], {
      url: 'https://gemini.google.com/app/x',
      exportedAt: new Date().toISOString(),
      count: 1,
      title: '房贷还款方式对比分析 - Gemini',
    });

    const coverTitle = document.querySelector('.gv-print-cover-title');
    expect(coverTitle?.textContent).toBe('房贷还款方式对比分析');
  });

  it('prefers the adapter title over a generic ChatGPT page title', async () => {
    document.title = 'ChatGPT';
    window.print = vi.fn();

    await PDFPrintService.export([{ user: 'u', assistant: 'a', starred: false }], {
      url: 'https://chatgpt.com/c/abc12345',
      exportedAt: new Date().toISOString(),
      count: 1,
      title: 'AI学习设备选择指南',
      platform: 'ChatGPT',
    });

    expect(document.querySelector('.gv-print-cover-title')?.textContent).toBe('AI学习设备选择指南');
    expect(document.title).toBe('AI学习设备选择指南 - ChatGPT');
  });

  it('extracts title from native sidebar by conversation id and restores page title after print', async () => {
    vi.useFakeTimers();
    document.title = 'Google Gemini';
    window.print = vi.fn();

    window.history.pushState({}, '', '/app/abc12345');
    const nativeConversation = document.createElement('div');
    nativeConversation.setAttribute('data-test-id', 'conversation');
    nativeConversation.setAttribute('jslog', 'x c_abc12345 y');
    const link = document.createElement('a');
    link.setAttribute('href', '/app/abc12345');
    const text = document.createElement('span');
    text.className = 'conversation-title-text';
    text.textContent = '房贷还款方式对比分析';
    link.appendChild(text);
    nativeConversation.appendChild(link);
    document.body.appendChild(nativeConversation);

    const exportPromise = PDFPrintService.export([{ user: 'u', assistant: 'a', starred: false }], {
      url: 'https://gemini.google.com/app/abc12345',
      exportedAt: new Date().toISOString(),
      count: 1,
      title: 'Untitled Conversation',
    });

    await vi.advanceTimersByTimeAsync(100);
    await exportPromise;

    const coverTitle = document.querySelector('.gv-print-cover-title');
    expect(coverTitle?.textContent).toBe('房贷还款方式对比分析');
    expect(document.title).toBe('房贷还款方式对比分析 - Gemini');

    window.dispatchEvent(new Event('afterprint'));
    expect(document.title).toBe('Google Gemini');
  });

  it('keeps omitEmptySections behavior for selected exports', async () => {
    document.title = 'Original Title';
    window.print = vi.fn();

    await PDFPrintService.export(
      [
        {
          user: '',
          assistant: 'Assistant only message',
          starred: false,
          omitEmptySections: true,
        },
      ],
      {
        url: 'https://gemini.google.com/app/x',
        exportedAt: new Date().toISOString(),
        count: 1,
        title: 'Selection Export',
      },
    );

    const userSection = document.querySelector('.gv-print-turn-user');
    const assistantSection = document.querySelector('.gv-print-turn-assistant');
    expect(userSection).toBeNull();
    expect(assistantSection?.textContent).toContain('Assistant only message');
  });

  it('still calls window.print when bridge element exists but has no listener', async () => {
    window.print = vi.fn();
    const bridge = document.createElement('div');
    bridge.id = 'gv-print-bridge';
    document.body.appendChild(bridge);

    await PDFPrintService.export([{ user: 'u', assistant: 'a', starred: false }], {
      url: 'https://gemini.google.com/app/x',
      exportedAt: new Date().toISOString(),
      count: 1,
      title: 'Bridge Fallback',
    });

    expect(window.print).toHaveBeenCalledOnce();
  });

  it('escapes quotes in header link href attribute', async () => {
    window.print = vi.fn();

    await PDFPrintService.export([{ user: 'u', assistant: 'a', starred: false }], {
      url: 'https://gemini.google.com/app/x" onclick="alert(1)',
      exportedAt: new Date().toISOString(),
      count: 1,
      title: 'Attribute Escape',
    });

    const link = document.querySelector('.gv-print-meta a');
    expect(link).toBeTruthy();
    expect(link?.getAttribute('onclick')).toBeNull();
    expect(link?.getAttribute('href')).toContain('" onclick="');
  });

  it('restores page state through the fallback timer when afterprint never fires', async () => {
    vi.useFakeTimers();
    document.title = 'Original title';
    document.body.innerHTML = '<main id="host-content">Page content</main>';
    window.print = vi.fn();
    const cleanupEvent = vi.fn();
    window.addEventListener('gv-print-cleanup', cleanupEvent);
    const exportPromise = PDFPrintService.export([{ user: 'u', assistant: 'a', starred: false }], {
      url: 'https://gemini.google.com/app/x',
      exportedAt: '',
      count: 1,
      title: 'Print title',
    });
    await vi.advanceTimersByTimeAsync(100);
    await exportPromise;
    cleanupEvent.mockClear();
    await vi.advanceTimersByTimeAsync(59_999);
    expect(document.getElementById('gv-pdf-print-container')).toBeTruthy();
    await vi.advanceTimersByTimeAsync(1);
    expect(document.getElementById('gv-pdf-print-container')).toBeNull();
    expect(document.body.classList.contains('gv-pdf-printing')).toBe(false);
    expect(document.title).toBe('Original title');
    expect(document.getElementById('host-content')?.textContent).toBe('Page content');
    expect(document.getElementById('gv-pdf-print-styles')).toBeTruthy();
    expect(cleanupEvent).toHaveBeenCalledOnce();
    window.removeEventListener('gv-print-cleanup', cleanupEvent);
  });

  it.each(['before', 'during'])(
    'cleans up and skips printing when cancelled %s preparation',
    async (when) => {
      vi.useFakeTimers();
      document.title = 'Original title';
      window.print = vi.fn();
      const controller = new AbortController();
      if (when === 'before') controller.abort();
      const exportPromise = PDFPrintService.export(
        [{ user: 'u', assistant: 'a', starred: false }],
        {
          url: 'https://gemini.google.com/app/x',
          exportedAt: '',
          count: 1,
          title: 'Cancelled title',
        },
        { signal: controller.signal },
      );
      const rejected = expect(exportPromise).rejects.toMatchObject({ name: 'AbortError' });
      if (when === 'during') {
        await vi.advanceTimersByTimeAsync(99);
        expect(document.getElementById('gv-pdf-print-container')).toBeTruthy();
        controller.abort();
      }
      await vi.advanceTimersByTimeAsync(100);
      await rejected;
      expect(window.print).not.toHaveBeenCalled();
      expect(document.getElementById('gv-pdf-print-container')).toBeNull();
      expect(document.body.classList.contains('gv-pdf-printing')).toBe(false);
      expect(document.title).toBe('Original title');
    },
  );

  it('replaces the previous print document and applies the next export font size', async () => {
    window.print = vi.fn();
    const metadata = { url: 'https://gemini.google.com/app/x', exportedAt: '', count: 1 };
    await PDFPrintService.export([{ user: 'First', assistant: 'a', starred: false }], metadata);
    const first = document.getElementById('gv-pdf-print-container')!;
    await PDFPrintService.export([{ user: 'Next', assistant: 'a', starred: false }], metadata, {
      fontSize: 17,
    });
    expect(first.isConnected).toBe(false);
    expect(document.querySelectorAll('#gv-pdf-print-container')).toHaveLength(1);
    expect(document.querySelector('.gv-print-turn-user')?.textContent).toContain('Next');
    const styles = document.getElementById('gv-pdf-print-styles')?.textContent;
    expect(styles).toContain('font-size: 17pt;');
    expect(styles).toContain('font-size: 15pt;');
    window.dispatchEvent(new Event('afterprint'));
    expect(document.title).toBe('Gemini');
  });

  it('handles special CSS characters in conversation id selectors', () => {
    const conversationId = 'ab"]\\cd';
    const nativeConversation = document.createElement('div');
    nativeConversation.setAttribute('data-test-id', 'conversation');
    nativeConversation.setAttribute('jslog', `x c_${conversationId} y`);

    const link = document.createElement('a');
    link.setAttribute('href', `/app/${conversationId}`);
    const text = document.createElement('span');
    text.className = 'conversation-title-text';
    text.textContent = 'Escaped Selector Title';
    link.appendChild(text);
    nativeConversation.appendChild(link);
    document.body.appendChild(nativeConversation);

    let title: string | null = null;
    expect(() => {
      title = resolveNativeSidebarTitle(conversationId);
    }).not.toThrow();
    expect(title).toBe('Escaped Selector Title');
  });
});
