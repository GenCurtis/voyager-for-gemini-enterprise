/**
 * Evaluate a packaged classic page script (from `public/*.js`) in the test
 * realm's global scope so observer suites share one runner instead of
 * repeating `no-eval` suppressions across ten test files.
 */
export function runClassicScript(source: string): unknown {
  // oxlint-disable-next-line no-eval -- single test-only seam for executing packaged public/*.js classic scripts in the test window realm
  return (0, eval)(source);
}
