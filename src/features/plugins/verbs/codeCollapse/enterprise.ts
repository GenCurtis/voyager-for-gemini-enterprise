import packaged from '../../catalog/sites/gemini-enterprise/selector-data/code-packaged.json';

const wrapper = packaged['code.host'].join(',');
const collapse = packaged['code.collapse'].join(',');
const expand = packaged['code.expand'].join(',');

/** Only the host's own unambiguous, enabled toggle is safe to press. */
function readControl(host: HTMLElement) {
  const root = host.shadowRoot;
  if (!root) return null;
  const buttons = root.querySelectorAll<HTMLElement>([collapse, expand].join(','));
  const button = buttons[0];
  if (
    buttons.length !== 1 ||
    button.getRootNode() !== root ||
    button.matches('[hidden], [disabled], [aria-disabled="true"]')
  )
    return null;
  const collapsed = button.matches(expand);
  if (collapsed === button.matches(collapse)) return null;
  return { host, button, collapsed };
}

/** Enterprise slots code into its own folding widget. Keep those blocks out of the clip engine. */
export function createEnterpriseCodeBlocks(onChange: () => void) {
  const candidates = new Map<HTMLElement, HTMLElement>();
  const observer = new MutationObserver(onChange);

  function reset() {
    observer.disconnect();
    candidates.clear();
  }

  function standalone(blocks: HTMLElement[]) {
    reset();
    return blocks.filter((block) => {
      const host = block.closest<HTMLElement>(wrapper);
      if (!host) return true;
      if (host === block.parentElement && host.shadowRoot) {
        candidates.set(host, block);
        // A native fold can change only the button class, leaving the slotted code intact.
        observer.observe(host.shadowRoot, {
          subtree: true,
          attributes: true,
          attributeFilter: ['class', 'disabled', 'hidden', 'aria-disabled'],
        });
      }
      return false;
    });
  }

  function controls(accepts: (block: HTMLElement) => boolean) {
    return Array.from(candidates).flatMap(([host, block]) => {
      if (!host.isConnected || block.parentElement !== host || !accepts(block)) return [];
      const control = readControl(host);
      return control ? [control] : [];
    });
  }

  return { standalone, controls, dispose: reset };
}
