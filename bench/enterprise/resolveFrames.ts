/**
 * Map the hottest extension frames of a bench result back to source.
 *
 *   bun bench/enterprise/resolveFrames.ts <label> [--build=<dir>] [--top=15]
 *
 * Needs a build made with source maps (`bun run build:chrome --sourcemap`);
 * `--build` defaults to the result's own extension directory.
 */
import { TraceMap, originalPositionFor } from '@jridgewell/trace-mapping';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const BENCH_DIR = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const label = process.argv[2];
if (!label) throw new Error('usage: resolveFrames.ts <label> [--build=dir] [--top=15]');
const option = (name: string) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const report = JSON.parse(readFileSync(path.join(BENCH_DIR, '.results', `${label}.json`), 'utf8'));
const build = option('build') ?? report.ext;
const top = Number(option('top') ?? '15');
const maps = new Map<string, TraceMap | null>();

function mapFor(file: string): TraceMap | null {
  if (!maps.has(file)) {
    const mapPath = path.join(build, 'assets', `${file}.map`);
    maps.set(file, existsSync(mapPath) ? new TraceMap(readFileSync(mapPath, 'utf8')) : null);
  }
  return maps.get(file)!;
}

interface ScenarioCpu {
  cpu?: { extensionMs: number; topExtension: Array<{ frame: string; ms: number }> };
}

for (const [scenario, value] of Object.entries(report.runs[0] as Record<string, ScenarioCpu>)) {
  const frames = value?.cpu?.topExtension;
  if (!frames) continue;
  process.stdout.write(`== ${scenario}: extension ${value.cpu!.extensionMs} ms\n`);
  const byFile = new Map<string, number>();
  const lines: string[] = [];
  for (const { frame, ms } of frames) {
    const match = /^(.*) (\S+):(\d+):(\d+)$/.exec(frame);
    let where = frame;
    if (match) {
      const map = mapFor(match[2]);
      const position = map
        ? originalPositionFor(map, { line: Number(match[3]), column: Number(match[4]) - 1 })
        : null;
      if (position?.source) {
        const source = position.source.replace(/^.*?\/src\//, 'src/');
        where = `${position.name ?? match[1]} ${source}:${position.line}`;
      }
    }
    const file = where.split(' ').pop()!.replace(/:\d+$/, '');
    byFile.set(file, (byFile.get(file) ?? 0) + ms);
    if (lines.length < top) lines.push(`${String(ms).padStart(9)}  ${where}`);
  }
  process.stdout.write(lines.join('\n') + '\n');
  if (option('by-file') !== undefined) {
    process.stdout.write('  -- by file (top 80 frames)\n');
    for (const [file, ms] of [...byFile].sort((a, b) => b[1] - a[1]).slice(0, 15)) {
      process.stdout.write(`${ms.toFixed(1).padStart(9)}  ${file}\n`);
    }
  }
}
