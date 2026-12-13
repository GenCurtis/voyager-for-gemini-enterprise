import { expect, it, vi } from 'vitest';

import { ImageExportService } from '../ImageExportService';
import { renderElementToImageBlob } from '../ImageRenderService';

vi.mock('../ImageRenderService', () => ({ renderElementToImageBlob: vi.fn() }));

it.each(['conversation', 'document'])(
  'allows a long %s source to wrap before rasterizing a narrow PNG',
  async (layout) => {
    const source =
      'https://vertexaisearch.cloud.google.com/u/1/us/home/cid/team/r/research/12345678900987654321?hl=en_US';
    const metadata = { url: source, exportedAt: '2026-12-12T12:00:00Z', title: 'Study', count: 1 };
    let rendered: unknown;
    vi.mocked(renderElementToImageBlob).mockImplementationOnce(async (node) => {
      const link = node.querySelector<HTMLAnchorElement>('.gv-image-export-meta a')!;
      rendered = {
        href: link.href,
        text: link.textContent,
        wrap: getComputedStyle(link).overflowWrap,
      };
      return new Blob(['png'], { type: 'image/png' });
    });
    if (layout === 'document')
      await ImageExportService.renderDocumentBlob(
        { ...metadata, markdown: 'Rain', html: '<p>Rain</p>' },
        620,
      );
    else
      await ImageExportService.renderConversationBlob(
        [{ user: 'Rain?', assistant: 'Rain.', starred: false }],
        metadata,
        { imageWidth: 620 },
      );
    expect(rendered).toEqual({ href: source, text: source, wrap: 'anywhere' });
  },
);
