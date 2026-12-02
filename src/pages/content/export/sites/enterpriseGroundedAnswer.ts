import { isRecord } from '@/features/plugins/manifest/jsonGuards';

function sourceLink(reference: unknown): string | undefined {
  if (!isRecord(reference) || !isRecord(reference.documentMetadata)) return;
  const uri = reference.documentMetadata.uri;
  if (typeof uri !== 'string') return;
  try {
    const url = new URL(uri);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return;
    return `[${url.hostname}](<${url.href}>)`;
  } catch {
    return;
  }
}

function byteOffset(value: unknown): number {
  return typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value))
    ? Number(value)
    : NaN;
}

/** Grounding can arrive in a reply of its own. Its offsets address the untrimmed final answer in UTF-8 bytes. */
export function withEnterpriseCitations(text: string, metadata: unknown): string {
  if (
    !text ||
    !isRecord(metadata) ||
    !Array.isArray(metadata.references) ||
    !Array.isArray(metadata.segments)
  )
    return text;
  const links = metadata.references.map(sourceLink);
  const bytes = new TextEncoder().encode(text);
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
  const insertions = new Map<number, Set<string>>();
  const unplaced = new Set<string>();
  for (const segment of metadata.segments) {
    if (!isRecord(segment) || !Array.isArray(segment.referenceIndices)) continue;
    const start = byteOffset(segment.startIndex ?? 0);
    const end = byteOffset(segment.endIndex);
    const matches =
      Number.isSafeInteger(start) &&
      Number.isSafeInteger(end) &&
      start >= 0 &&
      end > start &&
      end <= bytes.length &&
      typeof segment.text === 'string' &&
      decoder.decode(bytes.subarray(start, end)) === segment.text;
    const group = matches ? (insertions.get(end) ?? new Set<string>()) : unplaced;
    for (const index of segment.referenceIndices) {
      if (typeof index === 'number' && Number.isSafeInteger(index) && links[index])
        group.add(links[index]);
    }
    if (matches && group.size) insertions.set(end, group);
  }
  const parts: string[] = [];
  let from = 0;
  for (const [end, group] of [...insertions].sort(([a], [b]) => a - b)) {
    parts.push(decoder.decode(bytes.subarray(from, end)), ' ', [...group].join(' '));
    for (const link of group) unplaced.delete(link);
    from = end;
  }
  parts.push(decoder.decode(bytes.subarray(from)));
  if (unplaced.size) parts.push('\n\n', [...unplaced].join(' '));
  return parts.join('');
}
