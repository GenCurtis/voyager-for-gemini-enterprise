import { exportRepositoryUrl } from './exportAttribution';
import { isolateMermaidSvgImages } from './mermaidSvgImage';

export interface PrintableDocumentContent {
  title: string;
  url: string;
  exportedAt: string;
  markdown: string;
  html: string;
}

export function createReportPrintContainer(
  content: PrintableDocumentContent,
  title: string,
  containerId: string,
): HTMLElement {
  const container = document.createElement('div');
  container.id = containerId;
  container.className = 'gv-print-only gv-deep-research-print-only';

  const sanitizedHtml = sanitizePrintableHtml(content.html);
  const fallbackText = extractPlainTextFromHtml(content.html) || content.markdown.trim();
  const bodyHtml = sanitizedHtml || formatPlainTextAsHtml(fallbackText || 'No content');
  const date = formatDate(content.exportedAt);

  // prettier-ignore -- Print snapshots preserve the whitespace of the generated document.
  container.innerHTML = `
      <div class="gv-dr-print-document">
        <div class="gv-dr-print-cover-page">
          <div class="gv-dr-print-cover-content">
            <h1 class="gv-dr-print-cover-title">${escapeHTML(title)}</h1>
            <div class="gv-dr-print-meta">
              <p>${escapeHTML(date)}</p>
              <p><a href="${escapeAttribute(content.url)}">${escapeHTML(content.url)}</a></p>
              <p>Deep Research Report</p>
            </div>
          </div>
        </div>
        <div class="gv-dr-print-content">
          <div class="gv-dr-print-report">${bodyHtml}</div>
        </div>
        <div class="gv-dr-print-footer">
          <p>Exported from <a href="${exportRepositoryUrl}">Voyager</a></p>
          <p>Generated on ${escapeHTML(date)}</p>
        </div>
      </div>
    `;

  return container;
}

function sanitizePrintableHtml(html: string): string {
  const trimmed = html.trim();
  if (!trimmed) return '';

  const container = document.createElement('div');
  container.innerHTML = trimmed;
  isolateMermaidSvgImages(container);
  container.querySelectorAll('script, style, template').forEach((element) => element.remove());

  const elements = Array.from(container.querySelectorAll<HTMLElement>('*'));
  elements.forEach((element) => {
    const attributes = Array.from(element.attributes);
    attributes.forEach((attribute) => {
      if (attribute.name.toLowerCase().startsWith('on')) {
        element.removeAttribute(attribute.name);
      }
    });
  });

  return container.innerHTML.trim();
}

function extractPlainTextFromHtml(html: string): string {
  const trimmed = html.trim();
  if (!trimmed) return '';
  const container = document.createElement('div');
  container.innerHTML = trimmed;
  container.querySelectorAll('script, style, template').forEach((element) => element.remove());
  return normalizeWhitespace(container.textContent || '');
}

function normalizeWhitespace(text: string): string {
  return text
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function formatPlainTextAsHtml(text: string): string {
  if (!text.trim()) return '';
  const escaped = escapeHTML(text);
  return escaped
    .split('\n\n')
    .map((paragraph) => `<p>${paragraph.replace(/\n/g, '<br>')}</p>`)
    .join('\n');
}

function formatDate(isoString: string): string {
  try {
    const date = new Date(isoString);
    return date.toLocaleString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return isoString;
  }
}

function escapeHTML(text: string): string {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function escapeAttribute(text: string): string {
  return escapeHTML(text).replace(/"/g, '&quot;');
}
