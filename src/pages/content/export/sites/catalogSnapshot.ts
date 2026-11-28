import { hashString53 } from '@/core/utils/hash';
import type { ExtractedContent } from '@/features/export/services/DOMContentExtractor';

export interface CatalogSnapshot {
  readonly id: string;
  readonly role: 'user' | 'assistant';
  readonly content: ExtractedContent;
  readonly text: string;
  readonly element: HTMLElement;
  /** Selection may rebind a live host, without retaining an unmounted message subtree. */
  readonly host: WeakRef<HTMLElement>;
  readonly nativeId?: string;
  readonly fingerprint: string;
}

interface SnapshotInput {
  readonly id: string;
  readonly nativeId?: string;
  readonly role: CatalogSnapshot['role'];
  readonly content: ExtractedContent;
  readonly element: HTMLElement;
  readonly host?: HTMLElement;
}

/** The same turn attribute can identify both roles, depending on the site contract. */
export function catalogMessageIdentity(
  attribute: string,
  value: string,
  role?: CatalogSnapshot['role'],
): string {
  return role ? `${attribute}:${value}:${role}` : `${attribute}:${value}`;
}

export function createCatalogSnapshot({
  id,
  nativeId,
  role,
  content,
  element,
  host = element,
}: SnapshotInput): CatalogSnapshot {
  return {
    id,
    ...(nativeId ? { nativeId } : {}),
    role,
    content,
    text: content.text,
    element,
    host: new WeakRef(host),
    fingerprint: hashString53(
      `${role}\u0000${content.text}\u0000${content.html}\u0000${JSON.stringify(content.attachments)}`,
    ),
  };
}
