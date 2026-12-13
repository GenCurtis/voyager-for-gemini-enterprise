import { afterEach, expect, it, vi } from 'vitest';

import { DeepResearchPDFPrintService } from '../DeepResearchPDFPrintService';
import { injectPDFPrintStyles, PDF_PRINT_BODY_CLASS, PDF_PRINT_STYLES_ID } from '../pdfPrintStyles';

afterEach(() => {
  window.dispatchEvent(new Event('afterprint'));
  document.getElementById(PDF_PRINT_STYLES_ID)?.remove();
  vi.restoreAllMocks();
});

function printStyles(id: string) {
  const style = document.getElementById(id) as HTMLStyleElement;
  const print = Array.from(style.sheet!.cssRules).find(
    (r): r is CSSMediaRule => r instanceof CSSMediaRule && r.media.mediaText === 'print',
  )!;
  return Array.from(print.cssRules).filter(
    (rule): rule is CSSStyleRule => rule instanceof CSSStyleRule,
  );
}

for (const [kind, body, styleId] of [
  ['conversation', PDF_PRINT_BODY_CLASS, PDF_PRINT_STYLES_ID],
  ['report', 'gv-deep-research-pdf-printing', 'gv-deep-research-pdf-print-styles'],
] as const) {
  it(`keeps the ${kind} cover on page one and long citation destinations within the page`, async () => {
    if (kind === 'conversation') injectPDFPrintStyles();
    else {
      vi.spyOn(window, 'print').mockImplementation(() => {});
      await DeepResearchPDFPrintService.export({
        title: 'Report',
        url: 'https://example.org/',
        exportedAt: new Date(0).toISOString(),
        markdown: 'Summary',
        html: '<p>Summary</p>',
      });
    }
    const rules = printStyles(styleId);
    // A stylesheet may outlive the print dialog. Never reset a normal host print.
    expect(
      rules.some((rule) =>
        rule.selectorText.split(',').some((selector) => /^(html|body)$/.test(selector.trim())),
      ),
    ).toBe(false);
    // A full-screen host with overflow hidden can leave just the cover in the PDF.
    for (const root of ['html', 'body']) {
      const unclipped = rules.find(
        (rule) =>
          rule.style.height &&
          rule.selectorText
            .split(',')
            .some(
              (selector) => selector.trim().startsWith(root) && selector.includes('body.' + body),
            ),
      );
      expect.soft(unclipped?.style.height).toBe('auto');
      expect.soft(unclipped?.style.getPropertyValue('max-height')).toBe('none');
      expect.soft(unclipped?.style.overflow).toBe('visible');
      expect.soft(unclipped?.style.background).toMatch(/^(#fff|rgb\(255, 255, 255\))$/);
      expect.soft(unclipped?.style.getPropertyPriority('background')).toBe('important');
    }
    // A full-height cover plus the host's default body margin produces a blank second page.
    const reset = rules.find((r) => r.selectorText === 'body.' + body && r.style.margin)!;
    for (const property of ['margin', 'padding']) {
      expect.soft(reset?.style.getPropertyValue(property)).toMatch(/^0(px)?$/);
      expect.soft(reset?.style.getPropertyPriority(property)).toBe('important');
    }
    expect(
      rules.some(
        (rule) =>
          rule.selectorText.startsWith('body.' + body + ' ') &&
          rule.selectorText.endsWith(' a') &&
          rule.style.getPropertyValue('overflow-wrap') === 'anywhere',
      ),
    ).toBe(true);
  });
}
