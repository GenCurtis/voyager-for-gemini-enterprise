import { describe, expect, it } from 'vitest';

import {
  hasControlChar,
  hasNonWhitespaceControlChar,
  replaceIllegalFilenameChars,
  stripControlCharsAndSpaces,
  stripXmlIllegalControlChars,
} from '../controlChars';

describe('controlChars', () => {
  it('detects C0 control chars and DEL', () => {
    expect(hasControlChar('plain text')).toBe(false);
    expect(hasControlChar('a\tb')).toBe(true);
    expect(hasControlChar('a\nb')).toBe(true);
    expect(hasControlChar('a\u0000b')).toBe(true);
    expect(hasControlChar('a\u007fb')).toBe(true);
  });

  it('allows tab, LF, and CR in instruction text while rejecting other control chars and DEL', () => {
    expect(hasNonWhitespaceControlChar('line1\tcol\nline2\r\n')).toBe(false);
    expect(hasNonWhitespaceControlChar('bad\u0008text')).toBe(true);
    expect(hasNonWhitespaceControlChar('bad\u007ftext')).toBe(true);
  });

  it('strips XML 1.0 illegal control chars while preserving tab, LF, and CR', () => {
    expect(stripXmlIllegalControlChars('a\u0000b\tc\nd\re\u001ff')).toBe('ab\tc\nd\ref');
    expect(stripXmlIllegalControlChars('clean')).toBe('clean');
  });

  it('strips ASCII control chars and spaces for URL pre-parsing', () => {
    expect(stripControlCharsAndSpaces(' \tjava\nscript:alert(1)')).toBe('javascript:alert(1)');
    expect(stripControlCharsAndSpaces('https://example.com')).toBe('https://example.com');
  });

  it('collapses runs of illegal filename and control chars into replacement', () => {
    expect(replaceIllegalFilenameChars('a/b:c\u0000\u0001*?"<>|d')).toBe('a-b-c-d');
    expect(replaceIllegalFilenameChars('safe-name')).toBe('safe-name');
  });
});
