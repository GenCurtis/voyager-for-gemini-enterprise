import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChatTurn } from '../../types/export';
import { ExportFormat } from '../../types/export';
import { ConversationExportService } from '../ConversationExportService';
import { MarkdownFormatter } from '../MarkdownFormatter';
import {
  extracted,
  installConversationExportDomMocks,
  mockMetadata,
  mockTurns,
  setUserAgentVendor,
} from './conversationExportTestHarness';

describe('ConversationExportService packaging', () => {
  beforeEach(installConversationExportDomMocks);

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('JSON export with DOM elements', () => {
    it('should use fallback text when no DOM elements are provided', async () => {
      const turnsWithoutDom: ChatTurn[] = [
        {
          user: 'Plain text user',
          assistant: 'Plain text assistant',
          starred: false,
        },
      ];

      const downloadSpy = vi.spyOn(
        ConversationExportService as unknown as { downloadJSON: (...args: unknown[]) => unknown },
        'downloadJSON',
      );
      const result = await ConversationExportService.export(turnsWithoutDom, mockMetadata, {
        format: ExportFormat.JSON,
      });

      expect(result.success).toBe(true);
      expect(result.format).toBe('json');

      expect(downloadSpy).toHaveBeenCalledOnce();
      const payload = downloadSpy.mock.calls[0][0] as Record<string, unknown>;
      const items = payload.items as Array<Record<string, unknown>>;

      expect(items).toHaveLength(1);
      expect(items[0].user).toBe('Plain text user');
      expect(items[0].assistant).toBe('Plain text assistant');

      expect(items[0].userElement).toBeUndefined();
    });

    it('keeps JSON roles and object shape unchanged when speaker labels are provided', async () => {
      const downloadSpy = vi.spyOn(
        ConversationExportService as unknown as { downloadJSON: (...args: unknown[]) => unknown },
        'downloadJSON',
      );

      await ConversationExportService.export(mockTurns, mockMetadata, {
        format: ExportFormat.JSON,
        speakerLabels: { user: 'Erik', assistant: 'Nova' },
      });

      const payload = downloadSpy.mock.calls[0][0] as {
        items: Array<Record<string, unknown>>;
      };
      expect(payload.items[0]).toEqual({
        user: 'Test question',
        assistant: 'Test answer',
        starred: false,
      });
      expect(payload.items[0]).not.toHaveProperty('speakerLabels');
    });

    it('includes structured attachment metadata without serializing DOM elements', async () => {
      const userElement = document.createElement('div');
      userElement.innerHTML = `
        <user-query-file-preview>
          <div data-test-id="uploaded-file">
            <button class="new-file-preview-file" aria-label="research.pdf">PDF</button>
          </div>
        </user-query-file-preview>
        <p class="query-text-line">Summarize this</p>
      `;
      const downloadSpy = vi.spyOn(
        ConversationExportService as unknown as { downloadJSON: (...args: unknown[]) => unknown },
        'downloadJSON',
      );

      const result = await ConversationExportService.export(
        extracted([{ user: '', assistant: 'Done', starred: false, userElement }]),
        mockMetadata,
        { format: ExportFormat.JSON },
      );

      expect(result.success).toBe(true);
      const payload = downloadSpy.mock.calls[0][0] as {
        items: Array<Record<string, unknown>>;
      };
      expect(payload.items[0]).toMatchObject({
        user: '📎 research.pdf\n\nSummarize this',
        attachments: [{ name: 'research.pdf', type: 'pdf' }],
      });
      expect(payload.items[0].userElement).toBeUndefined();
    });
  });

  describe('markdown zip packaging', () => {
    it('uses the normal image-packaging path on Safari', async () => {
      setUserAgentVendor(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7_1) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
        'Apple Computer, Inc.',
      );

      const downloadSpy = vi.spyOn(MarkdownFormatter, 'download').mockImplementation(() => {});
      const fetchSpy = vi.spyOn(
        ConversationExportService as unknown as {
          fetchImageForMarkdownPackaging: () => Promise<unknown>;
        },
        'fetchImageForMarkdownPackaging',
      );
      fetchSpy.mockResolvedValue(null);

      const turnsWithImage: ChatTurn[] = [
        {
          user: '',
          assistant: 'Summary ![chart](https://example.com/chart.png)',
          starred: false,
          omitEmptySections: true,
        },
      ];

      const result = await ConversationExportService.export(turnsWithImage, mockMetadata, {
        format: ExportFormat.MARKDOWN,
      });

      expect(result.success).toBe(true);
      expect(result.filename).toMatch(/\.zip$/);
      expect(downloadSpy).not.toHaveBeenCalled();
      expect(fetchSpy).toHaveBeenCalledWith(
        'https://example.com/chart.png',
        expect.objectContaining({ remainingBytes: expect.any(Number) }),
        undefined,
      );
    });

    it('should assign image filenames in source order even when fetch resolves out of order', async () => {
      const imageUrls = ['https://example.com/slow.png', 'https://example.com/fast.png'];
      vi.spyOn(MarkdownFormatter, 'extractImageUrls').mockReturnValue(imageUrls);

      const rewriteSpy = vi
        .spyOn(MarkdownFormatter, 'rewriteImageUrls')
        .mockImplementation((markdown) => markdown);

      vi.spyOn(
        ConversationExportService as unknown as {
          fetchImageForMarkdownPackaging: (url: unknown) => Promise<unknown>;
        },
        'fetchImageForMarkdownPackaging',
      ).mockImplementation(async (rawUrl: unknown) => {
        const url = String(rawUrl);
        if (url.includes('slow')) {
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
        return {
          blob: new Blob([new TextEncoder().encode(url)], { type: 'image/png' }),
          contentType: 'image/png',
        };
      });

      await (
        ConversationExportService as unknown as Record<string, (...args: unknown[]) => unknown>
      ).downloadMarkdownOrZip(
        '![a](https://example.com/slow.png)\n![b](https://example.com/fast.png)',
        'chat.md',
        'chat.md',
      );

      expect(rewriteSpy).toHaveBeenCalledOnce();
      const mapping = rewriteSpy.mock.calls[0][1] as Map<string, string>;
      expect(mapping.get('https://example.com/slow.png')).toBe('assets/img-001.png');
      expect(mapping.get('https://example.com/fast.png')).toBe('assets/img-002.png');
    });

    it('stores image bytes in the zip without a 40-image cutoff', async () => {
      const imageUrls = Array.from(
        { length: 41 },
        (_, index) => `https://example.com/photo-${index}.jpg`,
      );
      vi.spyOn(MarkdownFormatter, 'extractImageUrls').mockReturnValue(imageUrls);
      vi.spyOn(MarkdownFormatter, 'rewriteImageUrls').mockImplementation(
        (markdown, mapping) => `${markdown}\n${mapping.size}`,
      );

      vi.spyOn(
        ConversationExportService as unknown as {
          fetchImageForMarkdownPackaging: () => Promise<unknown>;
        },
        'fetchImageForMarkdownPackaging',
      ).mockImplementation(async () => ({
        blob: new Blob(['jpeg-bytes'], { type: 'image/jpeg' }),
        contentType: 'image/jpeg',
      }));

      const archived = (await (
        ConversationExportService as unknown as Record<string, (...args: unknown[]) => unknown>
      ).downloadMarkdownOrZip(
        imageUrls.map((url) => `![](${url})`).join('\n'),
        'chat.md',
        'chat.md',
      )) as { filename: string; omittedImageCount: number };

      expect(archived).toEqual({ filename: 'chat.zip', omittedImageCount: 0 });
      const createObjectURLMock = global.URL.createObjectURL as unknown as {
        mock: { calls: Array<[Blob]> };
      };
      const zip = await JSZip.loadAsync(createObjectURLMock.mock.calls[0][0]);
      expect(Object.keys(zip.files).filter((name) => name.startsWith('assets/'))).toHaveLength(41);
      expect(await zip.file('assets/img-041.jpg')?.async('string')).toBe('jpeg-bytes');
    });

    it('packages inline data images as zip assets instead of leaving base64 in markdown', async () => {
      const dataUrl = 'data:image/png;base64,aGVsbG8=';

      const archived = (await (
        ConversationExportService as unknown as Record<string, (...args: unknown[]) => unknown>
      ).downloadMarkdownOrZip(`![Interactive UI](${dataUrl})`, 'chat.md', 'chat.md')) as {
        filename: string;
      };

      expect(archived.filename).toBe('chat.zip');

      const createObjectURLMock = global.URL.createObjectURL as unknown as {
        mock: { calls: Array<[Blob]> };
      };
      const zipBlob = createObjectURLMock.mock.calls[0][0];
      const zip = await JSZip.loadAsync(zipBlob);
      const packagedMarkdown = await zip.file('chat.md')?.async('string');
      const imageFile = zip.file('assets/img-001.png');

      expect(packagedMarkdown).toBe('![Interactive UI](assets/img-001.png)');
      expect(packagedMarkdown).not.toContain('data:image');
      expect(imageFile).not.toBeNull();
      expect(await imageFile?.async('string')).toBe('hello');
    });

    it('does not append -s0 to Google authuser query params', () => {
      const toOriginalSizeUrl = (
        ConversationExportService as unknown as Record<string, (url: string) => string>
      ).toOriginalSizeUrl;
      const result = toOriginalSizeUrl(
        'https://lh3.googleusercontent.com/gg/export-image?authuser=2',
      );
      const parsed = new URL(result);

      expect(result).not.toContain('authuser=2-s0');
      expect(parsed.searchParams.get('authuser')).toBe('2');
      expect(parsed.searchParams.get('s')).toBe('0');
    });

    it('should fallback to gv.fetchImageViaPage when direct and background fetch fail', async () => {
      const imageUrl = 'https://lh3.googleusercontent.com/export-image.png';
      vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network blocked'));

      const sendMessageMock = vi.fn(
        (
          message: { type?: string; url?: string },
          callback?: (response: unknown) => void,
        ): void => {
          if (message.type === 'gv.fetchImage') {
            callback?.({ ok: false, error: 'fetch_failed' });
            return;
          }
          if (message.type === 'gv.fetchImageViaPage') {
            callback?.({
              ok: true,
              base64: 'aGVsbG8=',
              contentType: 'image/png',
            });
            return;
          }
          callback?.(null);
        },
      );

      chrome.runtime.sendMessage = sendMessageMock as unknown as typeof chrome.runtime.sendMessage;

      const fetched = (await (
        ConversationExportService as unknown as Record<string, (...args: unknown[]) => unknown>
      ).fetchImageForMarkdownPackaging(imageUrl)) as { contentType: string } | null;

      expect(fetched).not.toBeNull();
      expect(fetched?.contentType).toBe('image/png');
      expect(sendMessageMock).toHaveBeenCalledWith(
        { type: 'gv.fetchImage', url: imageUrl },
        expect.any(Function),
      );
      expect(sendMessageMock).toHaveBeenCalledWith(
        { type: 'gv.fetchImageViaPage', url: imageUrl },
        expect.any(Function),
      );
    });

    it('should skip extension-runtime fetching for blob urls', async () => {
      const blobUrl = 'blob:https://gemini.google.com/abc-123';
      vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('blob fetch blocked'));

      const sendMessageMock = vi.fn(
        (
          message: { type?: string; url?: string },
          callback?: (response: unknown) => void,
        ): void => {
          if (message.type === 'gv.fetchImage') {
            callback?.({ ok: false, error: 'invalid_url' });
            return;
          }
          callback?.(null);
        },
      );
      chrome.runtime.sendMessage = sendMessageMock as unknown as typeof chrome.runtime.sendMessage;

      const fetched = await (
        ConversationExportService as unknown as Record<string, (...args: unknown[]) => unknown>
      ).fetchImageForMarkdownPackaging(blobUrl);

      expect(fetched).toBeNull();
      expect(sendMessageMock).not.toHaveBeenCalled();
    });
  });
});
