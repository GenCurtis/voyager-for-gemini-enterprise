import { QUOTE_PREFIX_PATTERN } from '@/core/utils/quotedText';

const LINE = 'gv-composer-quote-line';
const START = 'gv-composer-quote-start';
const END = 'gv-composer-quote-end';
export const COMPOSER_QUOTE_CLASSES = [LINE, START, END] as const;

/** A null entry separates runs at an unsupported block without shifting its siblings. */
export function composerQuoteClasses(lines: readonly (string | null)[]): string[][] {
  const quoted = lines.map((text) => text !== null && QUOTE_PREFIX_PATTERN.test(text));
  return quoted.map((yes, i) => {
    if (!yes) return [];
    const classes = [LINE];
    if (!quoted[i - 1]) classes.push(START);
    if (!quoted[i + 1]) classes.push(END);
    return classes;
  });
}
