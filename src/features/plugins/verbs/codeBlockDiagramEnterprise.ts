import packaged from '../catalog/sites/gemini-enterprise/selector-data/code-packaged.json';
import { querySafe } from './codeBlockDiagramRead';

const nativeHost = packaged['code.host'].join(',');

/** The reply owns an open shadow root. Its native code widget slots a light-DOM pre.
 * Mount beside the widget so its toolbar and slot stay together in code view. */
export function enterpriseDiagramBlocks(
  replies: Element[],
  selector: string,
  excluded: string | undefined,
): Element[] {
  const blocks = new Set<Element>();
  for (const reply of replies) {
    for (const block of querySafe(reply.shadowRoot ?? reply, selector)) {
      if (excluded && block.closest(excluded)) continue;
      if (block instanceof HTMLElement && block.isContentEditable) continue;
      const host = block.closest(nativeHost);
      if (!host) blocks.add(block);
      else if (block.parentElement === host) blocks.add(host);
    }
  }
  return Array.from(blocks);
}
