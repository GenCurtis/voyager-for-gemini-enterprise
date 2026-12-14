/**
 * Gemini Enterprise performance bench: what the extension costs on a long
 * Enterprise conversation, measured in a throwaway headless browser.
 *
 *   bun bench/enterprise/run.ts --ext=dist_chrome --label=after
 *     [--plugins=default|all|none] [--turns=60] [--runs=1]
 *     [--scenarios=startup,idle,stream,scroll,type,query] [--browser=/path/to/brave]
 *   bun bench/enterprise/run.ts --ext=none --label=no-extension
 *
 * The page is a synthetic copy of the Enterprise DOM (`fixture.ts`) served for
 * https://vertexaisearch.cloud.google.com/ through DevTools request
 * interception, so the build's real content scripts inject as they do in the
 * app. Each scenario runs under the V8 CPU profiler; samples whose frame comes
 * from chrome-extension:// count as extension time. `query` times DOM queries
 * inside the extension's isolated world. Results go to `.results/<label>.json`.
 *
 * Opens no existing browser window and touches no real site.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import {
  Cdp,
  type CpuProfile,
  type CpuSummary,
  type Json,
  type Metrics,
  diffMetrics,
  metrics,
  summarizeProfile,
} from './cdp';
import { DEFAULT_FIXTURE, enterpriseFixtureHtml } from './fixture';

const BENCH_DIR = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const REPO_ROOT = path.resolve(BENCH_DIR, '..', '..');
const RESULTS_DIR = path.join(BENCH_DIR, '.results');
const PAGE_URL = 'https://vertexaisearch.cloud.google.com/u/0/global/home/cid/demo/r/session/s0';

const ENTERPRISE_PLUGINS = [
  'batch-delete',
  'chat-font-size',
  'chat-line-height',
  'code-collapse',
  'composer-counter',
  'context-sync',
  'ctrl-enter-send',
  'deep-research-export',
  'draft-save',
  'echarts',
  'export',
  'folders',
  'fork',
  'formula-copy',
  'gems-sidebar',
  'hide-input-halo',
  'highlight',
  'input-collapse',
  'markdown-fix',
  'mermaid',
  'palette',
  'prevent-auto-scroll',
  'prompt-history',
  'prompt-manager',
  'quote-reply',
  'reading-width',
  'research-pack',
  'response-notification',
  'sidebar-auto-hide',
  'sidebar-full-hide',
  'sidebar-width',
  'site-check',
  'timeline',
  'user-latex',
  'vim-input',
  'watermark-download',
  'watermark-preview',
  'wavedrom',
].map((name) => `voyager.gemini-enterprise-${name}`);

const BROWSER_CANDIDATES = [
  'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/brave-browser',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
];

function argument(name: string): string | undefined {
  const prefix = `--${name}=`;
  return process.argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
}

function log(message: string): void {
  process.stderr.write(`[enterprise-bench] ${message}\n`);
}

interface ScenarioResult {
  cpu: CpuSummary;
  metrics: Metrics;
  detail?: unknown;
}

async function main(): Promise<void> {
  const extArg = argument('ext') ?? 'dist_chrome';
  const ext = extArg === 'none' ? null : path.resolve(REPO_ROOT, extArg);
  const label = argument('label') ?? (ext ? path.basename(ext) : 'no-extension');
  const pluginMode = argument('plugins') ?? 'default';
  const runs = Math.max(1, Number(argument('runs') ?? '1') || 1);
  const scenarios = (argument('scenarios') ?? 'startup,idle,stream,scroll,type,query').split(',');
  const fixture = {
    ...DEFAULT_FIXTURE,
    turns: Number(argument('turns') ?? DEFAULT_FIXTURE.turns),
    navRows: Number(argument('nav-rows') ?? DEFAULT_FIXTURE.navRows),
  };
  const browserPath =
    argument('browser') ?? BROWSER_CANDIDATES.find((candidate) => existsSync(candidate));
  if (!browserPath) throw new Error('No Chromium browser found; pass --browser=');
  if (ext && !existsSync(path.join(ext, 'manifest.json'))) throw new Error(`No build at ${ext}`);
  const html = enterpriseFixtureHtml(fixture);

  const all: Array<Record<string, ScenarioResult | unknown>> = [];
  for (let run = 0; run < runs; run++) {
    log(`run ${run + 1}/${runs}: ${label} (${ext ?? 'no extension'}, plugins=${pluginMode})`);
    all.push(await runOnce({ browserPath, ext, pluginMode, html, scenarios }));
  }
  const report = { label, ext, pluginMode, fixture, browser: browserPath, runs: all };
  mkdirSync(RESULTS_DIR, { recursive: true });
  const file = path.join(RESULTS_DIR, `${label}.json`);
  writeFileSync(file, JSON.stringify(report, null, 2));
  log(`wrote ${path.relative(REPO_ROOT, file)}`);
  printSummary(label, all);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function printSummary(label: string, runs: Array<Record<string, unknown>>): void {
  const lines = [
    `\n${label}`,
    'scenario   window   ext-js   page-js   task     script   layout+style',
  ];
  for (const name of ['startup', 'idle', 'stream', 'scroll', 'type']) {
    const entries = runs.map((r) => r[name] as (ScenarioResult & { error?: string }) | undefined);
    const failed = entries.find((r) => r?.error);
    const results = entries.filter((r): r is ScenarioResult => Boolean(r?.cpu));
    if (!results.length) {
      if (failed) lines.push(`${name.padEnd(9)} FAILED: ${failed.error}`);
      continue;
    }
    const pick = (f: (r: ScenarioResult) => number) =>
      median(results.map(f)).toFixed(1).padStart(8);
    lines.push(
      `${name.padEnd(9)}${pick((r) => r.cpu.windowMs)}${pick((r) => r.cpu.extensionMs)}${pick((r) => r.cpu.pageMs)}${pick((r) => r.metrics.TaskDuration)}${pick((r) => r.metrics.ScriptDuration)}${pick((r) => r.metrics.LayoutDuration + r.metrics.RecalcStyleDuration)}`,
    );
  }
  const query = runs[0]?.query;
  if (query) lines.push(`query (ms per call, isolated world): ${JSON.stringify(query)}`);
  process.stdout.write(lines.join('\n') + '\n');
}

async function runOnce(options: {
  browserPath: string;
  ext: string | null;
  pluginMode: string;
  html: string;
  scenarios: string[];
}): Promise<Record<string, unknown>> {
  const { browserPath, ext, pluginMode, html, scenarios } = options;
  const profileDir = mkdtempSync(path.join(os.tmpdir(), 'gve-bench-'));
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-sync',
    '--disable-features=Translate,MediaRouter',
    '--window-size=1400,900',
    '--remote-debugging-port=0',
    `--user-data-dir=${profileDir}`,
  ];
  if (ext) args.push(`--disable-extensions-except=${ext}`, `--load-extension=${ext}`);
  args.push('about:blank');
  const child = spawn(browserPath, args, { stdio: 'ignore', windowsHide: true });
  let cdp: Cdp | undefined;
  try {
    const portFile = path.join(profileDir, 'DevToolsActivePort');
    for (let i = 0; i < 120 && !existsSync(portFile); i++) await delay(250);
    if (!existsSync(portFile)) throw new Error('browser did not open a DevTools port');
    const [port, browserPathname] = readFileSync(portFile, 'utf8').trim().split(/\r?\n/);
    cdp = await Cdp.connect(`ws://127.0.0.1:${port}${browserPathname}`);

    const extensionId = ext ? await prepareExtension(cdp, pluginMode) : null;

    const { targetId } = await cdp.send<{ targetId: string }>('Target.createTarget', {
      url: 'about:blank',
    });
    const { sessionId } = await cdp.send<{ sessionId: string }>('Target.attachToTarget', {
      targetId,
      flatten: true,
    });
    const contexts = new Map<number, { origin: string; type: string; frameId: string }>();
    let loaded = false;
    cdp.on((message) => {
      if (message.sessionId !== sessionId) return;
      if (message.method === 'Runtime.executionContextCreated') {
        const context = message.params?.context as {
          id: number;
          origin: string;
          auxData?: { type?: string; frameId?: string };
        };
        contexts.set(context.id, {
          origin: context.origin,
          type: context.auxData?.type ?? '',
          frameId: context.auxData?.frameId ?? '',
        });
      } else if (message.method === 'Runtime.executionContextsCleared') contexts.clear();
      else if (message.method === 'Page.loadEventFired') loaded = true;
      else if (message.method === 'Page.javascriptDialogOpening') {
        log(`dialog: ${JSON.stringify(message.params).slice(0, 200)}`);
        void cdp!.send('Page.handleJavaScriptDialog', { accept: false }, sessionId).catch(() => {});
      } else if (message.method === 'Fetch.requestPaused') {
        const params = message.params as { requestId: string; resourceType: string };
        const isDocument = params.resourceType === 'Document';
        void cdp!
          .send(
            'Fetch.fulfillRequest',
            {
              requestId: params.requestId,
              responseCode: isDocument ? 200 : 404,
              responseHeaders: [
                {
                  name: 'Content-Type',
                  value: isDocument ? 'text/html; charset=utf-8' : 'text/plain',
                },
              ],
              body: Buffer.from(isDocument ? html : '').toString('base64'),
            },
            sessionId,
          )
          .catch(() => {});
      }
    });
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send('Performance.enable', { timeDomain: 'threadTicks' }, sessionId);
    await cdp.send('Profiler.enable', {}, sessionId);
    await cdp.send('Profiler.setSamplingInterval', { interval: 200 }, sessionId);
    await cdp.send(
      'Fetch.enable',
      { patterns: [{ urlPattern: 'https://vertexaisearch.cloud.google.com/*' }] },
      sessionId,
    );

    const evaluate = async <T>(expression: string, contextId?: number): Promise<T> => {
      const result = await cdp!.send<{ result: { value: T }; exceptionDetails?: Json }>(
        'Runtime.evaluate',
        {
          expression,
          returnByValue: true,
          awaitPromise: true,
          ...(contextId ? { contextId } : {}),
        },
        sessionId,
        180_000,
      );
      if (result.exceptionDetails)
        throw new Error(
          `evaluate failed: ${JSON.stringify(result.exceptionDetails).slice(0, 400)}`,
        );
      return result.result.value;
    };

    const measure = async (body: () => Promise<unknown>): Promise<ScenarioResult> => {
      const before = await metrics(cdp!, sessionId);
      await cdp!.send('Profiler.start', {}, sessionId);
      const detail = await body();
      const { profile } = await cdp!.send<{ profile: CpuProfile }>('Profiler.stop', {}, sessionId);
      const after = await metrics(cdp!, sessionId);
      return { cpu: summarizeProfile(profile), metrics: diffMetrics(after, before), detail };
    };

    const out: Record<string, unknown> = {};
    const guarded = async (
      name: string,
      body: () => Promise<unknown>,
      limitMs = 90_000,
    ): Promise<void> => {
      const started = Date.now();
      log(`scenario ${name}...`);
      try {
        out[name] = await Promise.race([
          measure(body),
          delay(limitMs).then(() => {
            throw new Error(`timed out after ${limitMs} ms`);
          }),
        ]);
        log(`scenario ${name} done in ${Date.now() - started} ms`);
      } catch (error) {
        out[name] = { error: String(error) };
        log(`scenario ${name} failed: ${String(error)}`);
        await cdp!.send('Profiler.stop', {}, sessionId, 5000).catch(() => {});
      }
    };
    await guarded('startup', async () => {
      await cdp!.send('Page.navigate', { url: PAGE_URL }, sessionId);
      for (let i = 0; i < 200 && !loaded; i++) await delay(50);
      for (let i = 0; i < 100; i++) {
        const ready = await evaluate<boolean>('Boolean(window.__gveReady)').catch(() => false);
        if (ready) break;
        await delay(100);
      }
      await delay(8000);
      return null;
    });
    const injected = await evaluate<Json>(
      `({ scheme: document.documentElement.dataset.gvScheme || null, voyagerNodes: window.__gveBench.deepCount('[class*="gv-"],[id^="gv-"]'), stats: window.__gveBench.stats() })`,
    );
    out.injection = injected;
    log(`page ready: ${JSON.stringify(injected)}`);
    if (ext && !injected.scheme)
      log('warning: no Voyager theme stamp; the content script may not have injected');

    if (scenarios.includes('idle')) await guarded('idle', async () => delay(5000));
    if (scenarios.includes('stream'))
      await guarded('stream', async () => {
        const detail = await evaluate<Json>(
          'window.__gveBench.stream({ durationMs: 10000, hz: 20 })',
        );
        await delay(1000);
        return detail;
      });
    if (scenarios.includes('scroll'))
      await guarded('scroll', async () => {
        const detail = await evaluate<Json>(
          'window.__gveBench.scrollThrough({ durationMs: 5000 })',
        );
        await delay(1000);
        return detail;
      });
    if (scenarios.includes('type'))
      await guarded('type', async () => {
        await evaluate('window.__gveBench.focusComposer()');
        const latencies: number[] = [];
        for (let i = 0; i < 60; i++) {
          const started = performance.now();
          await cdp!.send(
            'Input.dispatchKeyEvent',
            { type: 'keyDown', key: 'a', code: 'KeyA', text: 'a', windowsVirtualKeyCode: 65 },
            sessionId,
          );
          await cdp!.send(
            'Input.dispatchKeyEvent',
            { type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65 },
            sessionId,
          );
          await evaluate('new Promise((r) => requestAnimationFrame(() => r(true)))');
          latencies.push(performance.now() - started);
          await delay(30);
        }
        await delay(1000);
        latencies.sort((a, b) => a - b);
        const typed = await evaluate<number>('window.__gveBench.composer().textContent.length');
        return { typed, p50: latencies[30], p95: latencies[57], max: latencies[59] };
      });
    if (scenarios.includes('query') && ext) {
      const isolated = [...contexts.entries()].find(
        ([, c]) => c.type === 'isolated' && c.origin === `chrome-extension://${extensionId}`,
      );
      if (isolated) {
        out.query = await evaluate<Json>(
          `(() => {
            const time = (fn, n) => { const t = performance.now(); for (let i = 0; i < n; i++) fn(); return Math.round((performance.now() - t) / n * 1000) / 1000; };
            const turn = document.querySelector('div.turn');
            return {
              turns: document.querySelectorAll('div.turn').length,
              allTurns: time(() => document.querySelectorAll('div.turn'), 20),
              allMarkdown: time(() => document.querySelectorAll('.markdown-document'), 20),
              missingOne: time(() => document.querySelector('.gve-not-there'), 20),
              firstComposer: time(() => document.querySelector('.ProseMirror[contenteditable="true"]'), 20),
              scopedInTurn: turn ? time(() => turn.querySelectorAll('p'), 50) : null,
            };
          })()`,
          isolated[0],
        );
      } else out.query = { error: 'no isolated world found' };
    }
    out.final = await evaluate<Json>('window.__gveBench.stats()');
    return out;
  } finally {
    try {
      await cdp?.send('Browser.close', {}, undefined, 5000);
    } catch {
      // The browser may already be gone.
    }
    cdp?.close();
    if (child.exitCode === null) child.kill();
    await delay(500);
    rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

/**
 * Find Voyager's own service worker (Brave runs built-in extensions with
 * workers too), switch the Enterprise plugins when asked, and return the
 * extension id. Throws when the switch does not take.
 */
async function prepareExtension(cdp: Cdp, pluginMode: string): Promise<string> {
  const loader = /^chrome-extension:\/\/([a-p]{32})\/service-worker-loader\.js$/;
  let worker: { targetId: string; url: string } | undefined;
  for (let i = 0; i < 80 && !worker; i++) {
    const { targetInfos } = await cdp.send<{
      targetInfos: Array<{ targetId: string; type: string; url: string }>;
    }>('Target.getTargets');
    worker = targetInfos.find((t) => t.type === 'service_worker' && loader.test(t.url));
    if (!worker) await delay(250);
  }
  if (!worker) throw new Error('Voyager service worker did not start');
  const extensionId = loader.exec(worker.url)![1];
  const { sessionId } = await cdp.send<{ sessionId: string }>('Target.attachToTarget', {
    targetId: worker.targetId,
    flatten: true,
  });
  const run = async <T>(expression: string): Promise<T> => {
    const { result } = await cdp.send<{ result: { value: T } }>(
      'Runtime.evaluate',
      { expression, awaitPromise: true, returnByValue: true },
      sessionId,
    );
    return result.value;
  };
  // The worker target can appear before its script has run.
  let name: string | undefined;
  for (let i = 0; i < 40 && !name; i++) {
    name = await run<string | undefined>('globalThis.chrome?.runtime?.getManifest?.().name').catch(
      () => undefined,
    );
    if (!name) await delay(250);
  }
  if (!name || !/voyager/i.test(name)) throw new Error(`unexpected extension worker: ${name}`);
  if (pluginMode !== 'default') {
    const enabled = pluginMode === 'all';
    const ids = JSON.stringify(ENTERPRISE_PLUGINS);
    const switched = await run<number>(`(async () => {
      const ids = ${ids};
      const current = (await chrome.storage.local.get('gvPluginsState')).gvPluginsState || {};
      const now = Date.now();
      for (const id of ids) current[id] = { ...(current[id] || {}), enabled: ${enabled}, installedAt: (current[id] && current[id].installedAt) || now };
      await chrome.storage.local.set({ gvPluginsState: current });
      const stored = (await chrome.storage.local.get('gvPluginsState')).gvPluginsState || {};
      return ids.filter((id) => stored[id] && stored[id].enabled === ${enabled}).length;
    })()`);
    if (switched !== ENTERPRISE_PLUGINS.length) {
      throw new Error(`plugins=${pluginMode} took for ${switched}/${ENTERPRISE_PLUGINS.length}`);
    }
    log(`plugins=${pluginMode}: all ${switched} Enterprise plugins switched in ${name}`);
  }
  // Let the background finish registering content scripts for the host.
  await delay(2500);
  return extensionId;
}

await main();
