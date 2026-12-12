import site from '@/features/plugins/catalog/sites/gemini-enterprise/site.json';

// Owned by ucs-summary, outside the Markdown document authored by the model.
const cancelledIndicator = '.summary > .cancelled-indicator';

export function hasEnterpriseResponseStatus(turn: Element): boolean {
  return (
    (turn.shadowRoot ?? turn).querySelector(cancelledIndicator + ', ucs-banned-answer') !== null
  );
}

export function hasMountedEnterpriseStatus(siteId: string): boolean {
  if (siteId !== site.id) return false;
  return Array.from(document.querySelectorAll(site.selectors.assistantTurn)).some(
    hasEnterpriseResponseStatus,
  );
}

export function formatEnterpriseStopIndicator(summary: HTMLElement): void {
  for (const indicator of summary.querySelectorAll(cancelledIndicator)) {
    const label = indicator.querySelector(':scope > span')?.textContent?.trim();
    if (!label) continue;
    const quote = document.createElement('blockquote');
    const paragraph = document.createElement('p');
    paragraph.textContent = label;
    quote.append(paragraph);
    indicator.replaceWith(quote);
  }
}
