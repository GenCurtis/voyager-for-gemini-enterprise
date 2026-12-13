import { afterEach, describe, expect, it, vi } from 'vitest';

import { resolveExportAdapter } from '@/pages/content/export/adapter/platformAdapters';

import type { ChatTurn } from '../../types/export';
import { createContentExtractor, extractTurnContent } from '../DOMContentExtractor';
import { renderElementToImageBlob } from '../ImageRenderService';
import { PDFPrintService } from '../PDFPrintService';

vi.mock('../ImageRenderService', () => ({
  renderElementToImageBlob: vi.fn(async () => new Blob(['png'], { type: 'image/png' })),
}));

const extractor = createContentExtractor(resolveExportAdapter());
const extracted = (turns: ChatTurn[]): ChatTurn[] =>
  turns.map((turn) => extractTurnContent(turn, extractor));

describe('printed conversation content', () => {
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

  it('restores ordered-list markers hidden by host page resets', async () => {
    window.print = vi.fn();
    const assistantElement = document.createElement('div');
    assistantElement.innerHTML = `
      <message-content>
        <div class="markdown">
          <ol start="22"><li>今天的空气有些凉。</li><li>一封邮件刚刚到达。</li></ol>
        </div>
      </message-content>
    `;

    await PDFPrintService.export(
      extracted([
        { user: '', assistant: '', assistantElement, starred: false, omitEmptySections: true },
      ]),
      {
        url: 'https://chatgpt.com/c/x',
        exportedAt: new Date().toISOString(),
        count: 1,
        title: 'Numbered list',
        platform: 'ChatGPT',
      },
    );

    const list = document.querySelector<HTMLOListElement>('.gv-print-turn-text ol');
    const styleText = document.getElementById('gv-pdf-print-styles')?.textContent || '';
    expect(list?.start).toBe(22);
    expect(styleText).toMatch(
      /\.gv-print-turn-text ol\s*\{[^}]*list-style-type:\s*decimal !important;/s,
    );
    expect(styleText).toMatch(
      /\.gv-print-turn-text ul\s*\{[^}]*list-style-type:\s*disc !important;/s,
    );
  });

  it('renders uploaded file placeholders in conversation PDFs', async () => {
    window.print = vi.fn();
    const userElement = document.createElement('div');
    userElement.innerHTML = `
      <user-query-file-preview>
        <div data-test-id="uploaded-file">
          <button class="new-file-preview-file" aria-label="proposal.pdf">PDF</button>
        </div>
      </user-query-file-preview>
    `;

    await PDFPrintService.export(
      extracted([{ user: '', assistant: 'Reviewed', starred: false, userElement }]),
      {
        url: 'https://gemini.google.com/app/x',
        exportedAt: new Date().toISOString(),
        count: 1,
        title: 'Attachment',
      },
    );

    const attachment = document.querySelector('.gv-export-attachment');
    const styleText = document.getElementById('gv-pdf-print-styles')?.textContent ?? '';
    expect(attachment?.textContent).toContain('proposal.pdf');
    expect(styleText).toContain('.gv-print-turn-text .gv-export-attachment');
  });

  it('renders Mermaid SVG with print-safe scoped styles', async () => {
    window.print = vi.fn();
    const assistantElement = document.createElement('div');
    assistantElement.innerHTML = `
      <message-content>
        <div class="markdown">
          <div class="gv-mermaid-wrapper" data-gv-mermaid-theme="dark">
            <code-block style="display: none;">
              <div class="code-block-decoration">mermaid</div>
              <pre><code role="text">flowchart TD\nA --&gt; B</code></pre>
            </code-block>
            <div class="gv-mermaid-toggle"><button>Diagram</button></div>
            <div class="gv-mermaid-diagram">
              <svg data-render-theme="dark" viewBox="0 0 640 1190"><g><text>A</text><text>B</text></g></svg>
            </div>
            <template class="gv-mermaid-light-export">
              <svg data-export-theme="light" viewBox="0 0 640 1190">
                <foreignObject width="160" height="24">
                  <div xmlns="http://www.w3.org/1999/xhtml" style="display: table-cell">
                    <span class="nodeLabel"><p>核心能力构建</p></span>
                  </div>
                </foreignObject>
              </svg>
            </template>
          </div>
        </div>
      </message-content>
    `;

    await PDFPrintService.export(
      extracted([{ user: 'Diagram', assistant: '', starred: false, assistantElement }]),
      {
        url: 'https://gemini.google.com/app/x',
        exportedAt: new Date().toISOString(),
        count: 1,
        title: 'Mermaid Export',
      },
    );

    const turnText = document.querySelector('.gv-print-turn-assistant .gv-print-turn-text');
    const styleText = document.getElementById('gv-pdf-print-styles')?.textContent ?? '';
    const mermaidImage = turnText?.querySelector<HTMLImageElement>(
      '.gv-export-mermaid img.gv-export-mermaid-image',
    );
    const dataUrl = mermaidImage?.getAttribute('src') || '';
    expect(mermaidImage).toBeTruthy();
    expect(dataUrl).toMatch(/^data:image\/png;base64,/);
    expect(turnText?.querySelector('.gv-export-mermaid svg')).toBeNull();
    expect(turnText?.querySelector('pre, code-block, .gv-mermaid-toggle')).toBeNull();
    expect(styleText).toContain('.gv-print-turn-text .gv-export-mermaid');
    expect(styleText).toContain('.gv-print-turn-text .gv-export-mermaid > img {');
    expect(styleText).toContain('display: block !important;');
    expect(styleText).toContain('break-inside: avoid;');
    expect(styleText).toContain('page-break-inside: avoid;');
    expect(styleText).toContain('max-width: 100%;');
    expect(styleText).toContain('height: auto;');
    expect(styleText).toContain('max-height: 160mm;');
    expect(styleText).toContain('object-fit: contain;');
    expect(vi.mocked(renderElementToImageBlob)).toHaveBeenCalledWith(
      expect.any(HTMLElement),
      expect.objectContaining({ pixelRatio: 2 }),
    );
    expect(turnText?.textContent).not.toContain('核心能力构建');
    expect(
      turnText?.querySelector('.gv-export-mermaid')?.getAttribute('data-gv-mermaid-theme'),
    ).toBe('light');
    expect(styleText).not.toContain('.gv-export-mermaid[data-gv-mermaid-theme="dark"]');
    expect(styleText).not.toContain('background: #1f2020;');
    expect(styleText).toContain('print-color-adjust: exact;');
    expect(styleText).toContain('-webkit-print-color-adjust: exact;');
  });

  it('falls back to an isolated Mermaid SVG image when rasterization fails', async () => {
    window.print = vi.fn();
    vi.mocked(renderElementToImageBlob).mockRejectedValueOnce(
      new Error('Mermaid rasterization failed'),
    );
    const assistantElement = document.createElement('div');
    assistantElement.innerHTML = `
      <message-content>
        <div class="markdown">
          <div class="gv-mermaid-wrapper" data-gv-mermaid-theme="light">
            <code-block style="display: none;">
              <div class="code-block-decoration">mermaid</div>
              <pre><code role="text">flowchart TD\nA --&gt; B</code></pre>
            </code-block>
            <div class="gv-mermaid-diagram">
              <svg aria-label="Workflow diagram" viewBox="0 0 640 480">
                <g><text>A</text><text>B</text></g>
              </svg>
            </div>
          </div>
        </div>
      </message-content>
    `;

    await PDFPrintService.export(
      extracted([{ user: 'Diagram', assistant: '', starred: false, assistantElement }]),
      {
        url: 'https://gemini.google.com/app/x',
        exportedAt: new Date().toISOString(),
        count: 1,
        title: 'Mermaid Fallback Export',
      },
    );

    const wrapper = document.querySelector<HTMLElement>(
      '.gv-print-turn-assistant .gv-export-mermaid',
    );
    const image = wrapper?.querySelector<HTMLImageElement>('img.gv-export-mermaid-image');
    expect(image?.src).toMatch(/^data:image\/svg\+xml(?:;charset=utf-8,|;base64,)/);
    expect(image?.alt).toBe('Workflow diagram');
    expect(wrapper?.querySelector('svg')).toBeNull();
    expect(wrapper?.getAttribute('data-gv-mermaid-theme')).toBe('light');
  });

  it('keeps an already-rendered image when best-effort inlining fails', async () => {
    window.print = vi.fn();
    const originalFetch = global.fetch;
    global.fetch = vi.fn().mockRejectedValue(new Error('CORS blocked')) as typeof fetch;

    try {
      await PDFPrintService.export(
        [
          {
            user: '',
            assistant: 'Image response',
            starred: false,
            omitEmptySections: true,
            assistantContent: {
              text: 'Image response',
              html: '<img src="https://blocked.example/image.png" alt="kept" />',
              attachments: [],
              hasImages: true,
              hasFormulas: false,
              hasTables: false,
              hasCode: false,
            },
          },
        ],
        {
          url: 'https://chatgpt.com/c/x',
          exportedAt: new Date().toISOString(),
          count: 1,
          title: 'Image fallback',
          platform: 'ChatGPT',
        },
      );
    } finally {
      global.fetch = originalFetch;
    }

    expect(
      document.querySelector<HTMLImageElement>('.gv-print-turn-text img')?.getAttribute('src'),
    ).toBe('https://blocked.example/image.png');
  });

  it('preserves images beyond the inlining fetch cap', async () => {
    window.print = vi.fn();
    const originalFetch = global.fetch;
    global.fetch = vi.fn().mockRejectedValue(new Error('CORS blocked')) as typeof fetch;
    const images = Array.from(
      { length: 41 },
      (_, index) => `<img src="https://blocked.example/${index}.png" alt="${index}" />`,
    ).join('');

    try {
      await PDFPrintService.export(
        [
          {
            user: '',
            assistant: 'Image gallery',
            starred: false,
            omitEmptySections: true,
            assistantContent: {
              text: 'Image gallery',
              html: images,
              attachments: [],
              hasImages: true,
              hasFormulas: false,
              hasTables: false,
              hasCode: false,
            },
          },
        ],
        {
          url: 'https://chatgpt.com/c/x',
          exportedAt: new Date().toISOString(),
          count: 1,
          title: 'Image cap',
          platform: 'ChatGPT',
        },
      );
    } finally {
      global.fetch = originalFetch;
    }

    expect(document.querySelectorAll('.gv-print-turn-text img')).toHaveLength(41);
  });
});
