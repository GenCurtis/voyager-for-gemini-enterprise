/**
 * Minimal DevTools protocol client and CPU-profile summary for the
 * Enterprise bench (`run.ts`).
 */

export type Json = Record<string, unknown>;
export interface CdpMessage {
  id?: number;
  method?: string;
  params?: Json;
  sessionId?: string;
  result?: Json;
  error?: Json;
}

export class Cdp {
  private nextId = 0;
  private readonly waiting = new Map<number, (message: CdpMessage) => void>();
  private readonly listeners = new Set<(message: CdpMessage) => void>();

  private constructor(private readonly socket: WebSocket) {
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data)) as CdpMessage;
      if (message.id !== undefined) this.waiting.get(message.id)?.(message);
      else for (const listener of this.listeners) listener(message);
    });
  }

  static async connect(url: string): Promise<Cdp> {
    const socket = new WebSocket(url);
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener('open', () => resolve(), { once: true });
      socket.addEventListener('error', () => reject(new Error(`cannot connect ${url}`)), {
        once: true,
      });
    });
    return new Cdp(socket);
  }

  send<T = Json>(
    method: string,
    params: Json = {},
    sessionId?: string,
    timeoutMs = 60_000,
  ): Promise<T> {
    const id = ++this.nextId;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, timeoutMs);
      this.waiting.set(id, (message) => {
        clearTimeout(timer);
        this.waiting.delete(id);
        if (message.error) reject(new Error(`${method}: ${JSON.stringify(message.error)}`));
        else resolve((message.result ?? {}) as T);
      });
      this.socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }

  on(listener: (message: CdpMessage) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  close(): void {
    this.socket.close();
  }
}

export interface ProfileNode {
  id: number;
  callFrame: { functionName: string; url: string; lineNumber: number; columnNumber: number };
}
export interface CpuProfile {
  nodes: ProfileNode[];
  samples: number[];
  timeDeltas: number[];
  startTime: number;
  endTime: number;
}

export interface CpuSummary {
  windowMs: number;
  extensionMs: number;
  pageMs: number;
  gcMs: number;
  programMs: number;
  idleMs: number;
  topExtension: Array<{ frame: string; ms: number }>;
}

export function summarizeProfile(profile: CpuProfile): CpuSummary {
  const byId = new Map(profile.nodes.map((node) => [node.id, node]));
  const totals = { extension: 0, page: 0, gc: 0, program: 0, idle: 0 };
  const frames = new Map<string, number>();
  for (let i = 0; i < profile.samples.length; i++) {
    const node = byId.get(profile.samples[i]);
    if (!node) continue;
    const micros = profile.timeDeltas[i + 1] ?? 0;
    const { functionName, url, lineNumber, columnNumber } = node.callFrame;
    if (url.startsWith('chrome-extension://')) {
      totals.extension += micros;
      const file = url.slice(url.lastIndexOf('/') + 1);
      const key = `${functionName || '(anonymous)'} ${file}:${lineNumber + 1}:${columnNumber + 1}`;
      frames.set(key, (frames.get(key) ?? 0) + micros);
    } else if (url) totals.page += micros;
    else if (functionName === '(garbage collector)') totals.gc += micros;
    else if (functionName === '(idle)') totals.idle += micros;
    else totals.program += micros;
  }
  const ms = (micros: number) => Math.round(micros / 100) / 10;
  return {
    windowMs: ms(profile.endTime - profile.startTime),
    extensionMs: ms(totals.extension),
    pageMs: ms(totals.page),
    gcMs: ms(totals.gc),
    programMs: ms(totals.program),
    idleMs: ms(totals.idle),
    topExtension: [...frames.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 80)
      .map(([frame, micros]) => ({ frame, ms: ms(micros) })),
  };
}

export const METRICS = [
  'TaskDuration',
  'ScriptDuration',
  'LayoutDuration',
  'RecalcStyleDuration',
] as const;
export type Metrics = Record<(typeof METRICS)[number], number>;

export async function metrics(cdp: Cdp, session: string): Promise<Metrics> {
  const { metrics: list } = await cdp.send<{ metrics: Array<{ name: string; value: number }> }>(
    'Performance.getMetrics',
    {},
    session,
  );
  const out = {} as Metrics;
  for (const name of METRICS) out[name] = (list.find((m) => m.name === name)?.value ?? 0) * 1000;
  return out;
}

export function diffMetrics(after: Metrics, before: Metrics): Metrics {
  const out = {} as Metrics;
  for (const name of METRICS) out[name] = Math.round((after[name] - before[name]) * 10) / 10;
  return out;
}
