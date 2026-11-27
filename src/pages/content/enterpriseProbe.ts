(() => {
  const root = document.documentElement;
  const write = (key: string, value: unknown): void => {
    try {
      root.dataset[key] = String(value).slice(0, 800);
    } catch {
      // A diagnostic must never break the page.
    }
  };
  write('gvProbe', 'started');
  try {
    const runtime = (globalThis as unknown as { chrome?: { runtime?: { id?: string } } }).chrome
      ?.runtime;
    write('gvProbeRuntime', runtime?.id || 'none');
  } catch (error) {
    write('gvProbeRuntimeError', error);
  }
  window.addEventListener('error', (event) => {
    write('gvProbeError', event.message || event.error || 'error');
    write(
      'gvProbeErrorWhere',
      `${event.filename || '?'}:${event.lineno || 0}:${event.colno || 0}`,
    );
    const stack = (event.error as { stack?: unknown } | undefined)?.stack;
    if (stack) write('gvProbeErrorStack', stack);
  });
  window.addEventListener('unhandledrejection', (event) => {
    write('gvProbeRejection', event.reason || 'rejection');
    const stack = (event.reason as { stack?: unknown } | undefined)?.stack;
    if (stack) write('gvProbeRejectionStack', stack);
  });
  setTimeout(() => {
    write('gvProbeUi', document.querySelectorAll('#gv-pm-trigger').length);
    write('gvProbeGv', document.querySelectorAll('[class*="gv-"], [id^="gv-"]').length);
  }, 5000);
})();
