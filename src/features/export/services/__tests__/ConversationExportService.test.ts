/**
 * ConversationExportService unit tests
 */
import { toBlob } from 'html-to-image';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChatTurn, ExportLayout } from '../../types/export';
import { ExportFormat } from '../../types/export';
import { ConversationExportService } from '../ConversationExportService';
import { DeepResearchPDFPrintService } from '../DeepResearchPDFPrintService';
import { ImageExportService } from '../ImageExportService';
import { MarkdownFormatter } from '../MarkdownFormatter';
import { PDFPrintService } from '../PDFPrintService';
import {
  installConversationExportDomMocks,
  mockMetadata,
  mockTurns,
} from './conversationExportTestHarness';

vi.mock('html-to-image', () => {
  return {
    toBlob: vi.fn(),
  };
});

describe('ConversationExportService', () => {
  beforeEach(installConversationExportDomMocks);

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('export', () => {
    it('should export as JSON', async () => {
      const result = await ConversationExportService.export(mockTurns, mockMetadata, {
        format: ExportFormat.JSON,
      });

      expect(result.success).toBe(true);
      expect(result.format).toBe('json');
      expect(result.filename).toMatch(/\.json$/);
    });

    it('should export as Markdown', async () => {
      const result = await ConversationExportService.export(mockTurns, mockMetadata, {
        format: ExportFormat.MARKDOWN,
      });

      expect(result.success).toBe(true);
      expect(result.format).toBe('markdown');
      expect(result.filename).toBe('Premier-League-Fantasy.md');
    });

    it('applies prompt headings only when requested for Markdown', async () => {
      const downloadSpy = vi.spyOn(MarkdownFormatter, 'download').mockImplementation(() => {});

      await ConversationExportService.export(mockTurns, mockMetadata, {
        format: ExportFormat.MARKDOWN,
        usePromptAsTurnHeading: true,
      });

      const markdown = downloadSpy.mock.calls[0][0];
      expect(markdown).toContain('## Turn 1: Test question');
      expect(markdown).not.toContain('### 👤 User');
    });

    it('passes custom speaker labels to Markdown formatting', async () => {
      const formatSpy = vi.spyOn(MarkdownFormatter, 'format');
      const speakerLabels = { user: 'Erik', assistant: 'Nova' };

      await ConversationExportService.export(mockTurns, mockMetadata, {
        format: ExportFormat.MARKDOWN,
        speakerLabels,
      });

      expect(formatSpy).toHaveBeenCalledWith(mockTurns, mockMetadata, {
        usePromptAsTurnHeading: undefined,
        speakerLabels,
      });
    });

    it('should export as PDF', async () => {
      const result = await ConversationExportService.export(mockTurns, mockMetadata, {
        format: ExportFormat.PDF,
      });

      expect(result.success).toBe(true);
      expect(result.format).toBe('pdf');
      expect((global.window as Window & { print: () => void }).print).toHaveBeenCalled();
      expect(result.filename).toBe('Premier-League-Fantasy.pdf');
    });

    it('triggers print for PDF export', async () => {
      (global.window as Window & { print: () => void }).print = vi.fn();

      await ConversationExportService.export(mockTurns, mockMetadata, {
        format: ExportFormat.PDF,
      });

      expect((global.window as Window & { print: () => void }).print).toHaveBeenCalled();
    });

    it('passes custom speaker labels to PDF export', async () => {
      const exportSpy = vi.spyOn(PDFPrintService, 'export').mockResolvedValue(undefined);
      const speakerLabels = { user: 'Erik', assistant: 'Nova' };

      await ConversationExportService.export(mockTurns, mockMetadata, {
        format: ExportFormat.PDF,
        fontSize: 14,
        speakerLabels,
      });

      expect(exportSpy).toHaveBeenCalledWith(mockTurns, mockMetadata, {
        fontSize: 14,
        speakerLabels,
      });
    });

    it('should export as Image', async () => {
      (toBlob as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(
        new Blob(['x'], { type: 'image/png' }),
      );

      const result = await ConversationExportService.export(mockTurns, mockMetadata, {
        format: ExportFormat.IMAGE,
      });

      expect(result.success).toBe(true);
      expect(result.format).toBe('image');
      expect(result.filename).toBe('Premier-League-Fantasy.png');
    });

    it('passes custom speaker labels to image export', async () => {
      const exportSpy = vi.spyOn(ImageExportService, 'export').mockResolvedValue(undefined);
      const speakerLabels = { user: 'Erik', assistant: 'Nova' };

      await ConversationExportService.export(mockTurns, mockMetadata, {
        format: ExportFormat.IMAGE,
        fontSize: 22,
        imageWidth: 960,
        speakerLabels,
      });

      expect(exportSpy).toHaveBeenCalledWith(mockTurns, mockMetadata, {
        filename: 'Premier-League-Fantasy.png',
        fontSize: 22,
        imageWidth: 960,
        speakerLabels,
      });
    });

    it('should export report markdown without turn wrappers in document layout', async () => {
      const downloadSpy = vi.spyOn(MarkdownFormatter, 'download').mockImplementation(() => {});

      const result = await ConversationExportService.export(
        [
          {
            user: '',
            assistant: '# Report title\n\nBody paragraph.',
            starred: false,
            omitEmptySections: true,
          },
        ],
        mockMetadata,
        {
          format: ExportFormat.MARKDOWN,
          layout: 'document' as ExportLayout,
          filename: 'report.md',
        },
      );

      expect(result.success).toBe(true);
      expect(result.format).toBe('markdown');
      expect(downloadSpy).toHaveBeenCalledOnce();
      const markdown = downloadSpy.mock.calls[0][0];
      expect(markdown).toContain('# Report title');
      expect(markdown).not.toContain('## Turn 1');
      expect(markdown).not.toContain('### 🤖 Assistant');
    });

    it('should avoid duplicating heading for document markdown when content already has title', async () => {
      const downloadSpy = vi.spyOn(MarkdownFormatter, 'download').mockImplementation(() => {});

      await ConversationExportService.export(
        [
          {
            user: '',
            assistant: '# Revenue Deep Research Report\n\n正文内容',
            starred: false,
            omitEmptySections: true,
          },
        ],
        {
          ...mockMetadata,
          title: 'Revenue Deep Research Report',
        },
        {
          format: ExportFormat.MARKDOWN,
          layout: 'document' as ExportLayout,
          filename: 'report.md',
        },
      );

      const markdown = downloadSpy.mock.calls[0][0];
      const titleMatches = String(markdown).match(/^# Revenue Deep Research Report$/gm) ?? [];
      expect(titleMatches).toHaveLength(1);
    });

    it('should export report JSON payload in document layout', async () => {
      const downloadSpy = vi.spyOn(
        ConversationExportService as unknown as { downloadJSON: (...args: unknown[]) => unknown },
        'downloadJSON',
      );

      const result = await ConversationExportService.export(
        [
          {
            user: '',
            assistant: 'Body paragraph.',
            starred: false,
            omitEmptySections: true,
          },
        ],
        mockMetadata,
        {
          format: ExportFormat.JSON,
          layout: 'document' as ExportLayout,
          filename: 'report.json',
        },
      );

      expect(result.success).toBe(true);
      expect(result.format).toBe('json');
      expect(downloadSpy).toHaveBeenCalledOnce();
      const payload = downloadSpy.mock.calls[0][0] as Record<string, unknown>;
      expect(payload.format).toBe('gemini-voyager.report.v1');
      expect(payload).toHaveProperty('content');
      expect(payload).not.toHaveProperty('items');
    });

    it('should use document PDF export path when layout is document', async () => {
      const deepResearchPdfSpy = vi
        .spyOn(DeepResearchPDFPrintService as unknown as { export: () => Promise<void> }, 'export')
        .mockResolvedValue(undefined);

      const result = await ConversationExportService.export(mockTurns, mockMetadata, {
        format: ExportFormat.PDF,
        layout: 'document' as ExportLayout,
        fontSize: 15,
        speakerLabels: { user: 'Erik', assistant: 'Nova' },
      });

      expect(result.success).toBe(true);
      expect(deepResearchPdfSpy).toHaveBeenCalledOnce();
      expect(deepResearchPdfSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          title: mockMetadata.title,
          url: mockMetadata.url,
          exportedAt: mockMetadata.exportedAt,
        }),
        { fontSize: 15 },
      );
    });

    it('should use document image export path when layout is document', async () => {
      const imageDocumentSpy = vi
        .spyOn(
          ImageExportService as unknown as { exportDocument: () => Promise<void> },
          'exportDocument',
        )
        .mockResolvedValue(undefined);

      const result = await ConversationExportService.export(mockTurns, mockMetadata, {
        format: ExportFormat.IMAGE,
        layout: 'document' as ExportLayout,
        fontSize: 24,
        imageWidth: 1360,
        speakerLabels: { user: 'Erik', assistant: 'Nova' },
      });

      expect(result.success).toBe(true);
      expect(imageDocumentSpy).toHaveBeenCalledOnce();
      expect(imageDocumentSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          title: mockMetadata.title,
          url: mockMetadata.url,
          exportedAt: mockMetadata.exportedAt,
        }),
        {
          filename: 'Premier-League-Fantasy.png',
          fontSize: 24,
          imageWidth: 1360,
        },
      );
    });

    it('should handle unsupported format', async () => {
      const result = await ConversationExportService.export(mockTurns, mockMetadata, {
        format: 'invalid' as ExportFormat,
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain('Unsupported format');
    });

    it('should use custom filename if provided', async () => {
      const customFilename = 'my-export.json';
      const result = await ConversationExportService.export(mockTurns, mockMetadata, {
        format: ExportFormat.JSON,
        filename: customFilename,
      });

      expect(result.success).toBe(true);
      expect(result.filename).toBe(customFilename);
    });

    it('should handle export errors gracefully', async () => {
      // Mock an error by throwing in the format method
      const invalidTurns: ChatTurn[] = [
        {
          user: 'test',
          assistant: 'test',
          starred: false,
        },
      ];

      // Mock JSON.stringify to throw
      const originalStringify = JSON.stringify;
      vi.spyOn(JSON, 'stringify').mockImplementationOnce(() => {
        throw new Error('Stringify error');
      });

      const result = await ConversationExportService.export(invalidTurns, mockMetadata, {
        format: ExportFormat.JSON,
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain('Stringify error');

      // Restore
      JSON.stringify = originalStringify;
    });

    it('does not download after the export is cancelled', async () => {
      const downloadSpy = vi.spyOn(
        ConversationExportService as unknown as { downloadJSON: (...args: unknown[]) => unknown },
        'downloadJSON',
      );
      const controller = new AbortController();
      controller.abort();

      const result = await ConversationExportService.export(mockTurns, mockMetadata, {
        format: ExportFormat.JSON,
        signal: controller.signal,
      });

      expect(result).toMatchObject({ success: false });
      expect(result.error).toContain('Export cancelled');
      expect(downloadSpy).not.toHaveBeenCalled();
    });

    it('normalizes image export Event errors for UI handling', async () => {
      const imageExportSpy = vi
        .spyOn(ImageExportService as unknown as { export: () => Promise<void> }, 'export')
        .mockRejectedValue(new Event('error'));

      const result = await ConversationExportService.export(mockTurns, mockMetadata, {
        format: ExportFormat.IMAGE,
      });

      expect(imageExportSpy).toHaveBeenCalledOnce();
      expect(result.success).toBe(false);
      expect(result.error).toBe('image_render_event_error');
    });
  });

  describe('getAvailableFormats', () => {
    it('should return all available formats', () => {
      const formats = ConversationExportService.getAvailableFormats();

      expect(formats).toHaveLength(4);
      expect(formats.map((f) => f.format)).toEqual(['json', 'markdown', 'pdf', 'image']);
    });

    it('should mark Markdown as recommended', () => {
      const formats = ConversationExportService.getAvailableFormats();
      const markdown = formats.find((f) => f.format === 'markdown');

      expect(markdown?.recommended).toBe(true);
    });

    it('should include descriptions', () => {
      const formats = ConversationExportService.getAvailableFormats();

      formats.forEach((format) => {
        expect(format.label).toBeTruthy();
        expect(format.description).toBeTruthy();
      });
    });
  });
});
