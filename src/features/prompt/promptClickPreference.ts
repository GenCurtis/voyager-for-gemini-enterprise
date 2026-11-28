import enterpriseSite from '@/features/plugins/catalog/sites/gemini-enterprise/site.json';
import { matchesAnyPattern } from '@/features/plugins/sites/matchPattern';

/** An explicit sync value applies across sites. Enterprise inserts when no preference was saved. */
export function resolvePromptInsertOnClick(value: unknown, url: string): boolean {
  return value == null ? matchesAnyPattern(url, enterpriseSite.matches) : value === true;
}
