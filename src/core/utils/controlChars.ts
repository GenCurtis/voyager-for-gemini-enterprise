/**
 * Pure character-code helpers for ASCII control characters so callers do not
 * need regexes suppressed with `no-control-regex`.
 */

function isXmlWhitespace(code: number): boolean {
  return code === 0x09 || code === 0x0a || code === 0x0d;
}

/** True when `value` contains any C0 control char (0x00–0x1F) or DEL (0x7F). */
export function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/** True when `value` contains a control char other than tab, LF, or CR. */
export function hasNonWhitespaceControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if ((code <= 0x1f && !isXmlWhitespace(code)) || code === 0x7f) return true;
  }
  return false;
}

/** Removes C0 control characters disallowed in XML 1.0 §2.2 (keeps tab, LF, CR). */
export function stripXmlIllegalControlChars(value: string): string {
  let result = '';
  let start = 0;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f && !isXmlWhitespace(code)) {
      result += value.slice(start, i);
      start = i + 1;
    }
  }
  return start === 0 ? value : result + value.slice(start);
}

/** Removes ASCII control characters and spaces (0x00–0x20), matching URL pre-parsing. */
export function stripControlCharsAndSpaces(value: string): string {
  let result = '';
  let start = 0;
  for (let i = 0; i < value.length; i++) {
    if (value.charCodeAt(i) <= 0x20) {
      result += value.slice(start, i);
      start = i + 1;
    }
  }
  return start === 0 ? value : result + value.slice(start);
}

const ILLEGAL_FILENAME_CHARS = new Set(['\\', '/', ':', '*', '?', '"', '<', '>', '|']);

/** Collapses runs of control or reserved filename characters into `replacement`. */
export function replaceIllegalFilenameChars(value: string, replacement = '-'): string {
  let result = '';
  let inIllegal = false;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    const illegal = code <= 0x1f || ILLEGAL_FILENAME_CHARS.has(value[i]);
    if (illegal) {
      if (!inIllegal) {
        result += replacement;
        inIllegal = true;
      }
    } else {
      result += value[i];
      inIllegal = false;
    }
  }
  return result;
}
