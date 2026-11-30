/** Use the offset for this instant, including local daylight saving rules. */
export function formatExportDate(iso: string): string {
  try {
    return new Date(iso)
      .toLocaleString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZoneName: 'shortOffset',
      })
      .replace(/\bGMT$/, 'UTC+0')
      .replace(/\bGMT(?=[+-])/, 'UTC');
  } catch {
    return iso;
  }
}
