/**
 * What a declarative re-application pass has to do, so the passes a streaming
 * answer triggers every frame stay cheap (see `DeclarativeEngine`).
 *
 * - A batch that only added text nodes adds no target; a removal may detach a
 *   tracked element or make a sibling or `:empty` selector match.
 * - Each op remembers the elements it styled. A pass that new nodes trigger
 *   styles only new matches; every FULL_REAPPLY_MS a full pass re-asserts all
 *   of them, re-healing values a host stripped in place.
 * - Rendered templates are remembered per settings object, which a settings
 *   change replaces.
 */
import { renderSettingTemplate } from '../manifest/sinkGuards';
import type { DomOperation, PluginManifest, PluginSettings } from '../types';

/** How often a pass that new nodes trigger also re-asserts styled elements. */
export const FULL_REAPPLY_MS = 2000;

interface PluginState {
  readonly manifest: PluginManifest;
  readonly settings: PluginSettings;
}

function hasElement(nodes: NodeList): boolean {
  for (let i = 0; i < nodes.length; i++) if (nodes[i].nodeType === Node.ELEMENT_NODE) return true;
  return false;
}

export class ReapplyPolicy<Entry extends PluginState> {
  private lastFull = 0;
  private removed = true;
  private readonly applied = new WeakMap<
    Entry,
    { settings: PluginSettings; byOp: Map<DomOperation, WeakSet<Element>> }
  >();
  private readonly rendered = new WeakMap<
    Entry,
    { manifest: PluginManifest; settings: PluginSettings; values: Map<string, string> }
  >();

  /** Whether observed records call for a pass. */
  needsPass(records: readonly MutationRecord[]): boolean {
    let relevant = false;
    for (const record of records) {
      if (record.removedNodes.length) {
        this.removed = true;
        relevant = true;
      }
      if (!relevant && hasElement(record.addedNodes)) relevant = true;
    }
    return relevant;
  }

  fullPassDue(): boolean {
    return Date.now() - this.lastFull >= FULL_REAPPLY_MS;
  }

  startFullPass(): void {
    this.lastFull = Date.now();
    this.removed = false;
  }

  /** Whether nodes left the page since the last pass; clears the flag. */
  takeRemoved(): boolean {
    const removed = this.removed;
    this.removed = false;
    return removed;
  }

  /** Elements `op` has styled for `entry` under its current settings. */
  elements(entry: Entry, op: DomOperation): WeakSet<Element> {
    let record = this.applied.get(entry);
    if (!record || record.settings !== entry.settings) {
      record = { settings: entry.settings, byOp: new Map() };
      this.applied.set(entry, record);
    }
    let elements = record.byOp.get(op);
    if (!elements) {
      elements = new WeakSet();
      record.byOp.set(op, elements);
    }
    return elements;
  }

  /** `value` with `entry`'s current settings substituted. */
  render(entry: Entry, value: string): string {
    let cache = this.rendered.get(entry);
    if (!cache || cache.settings !== entry.settings || cache.manifest !== entry.manifest) {
      cache = { manifest: entry.manifest, settings: entry.settings, values: new Map() };
      this.rendered.set(entry, cache);
    }
    let out = cache.values.get(value);
    if (out === undefined) {
      out = renderSettingTemplate(value, entry.manifest.contributes.settings, entry.settings);
      cache.values.set(value, out);
    }
    return out;
  }
}
