/**
 * Selection checkboxes are appended to message hosts. On Gemini Enterprise the
 * hosts live inside open shadow roots, so the document-level selection styles
 * never match them. Install the same rules in each host root with
 * `:host-context(...)` for the body-level selection mode class.
 */
const STYLE_ATTR = 'data-gv-export-selection-style';

const SHADOW_SELECTION_CSS = `
:host-context(.gv-export-select-mode):host(.gv-export-msg-host),
:host-context(.gv-export-select-mode) .gv-export-msg-host {
  position: relative;
  cursor: pointer;
}
/* The question bubble can set its own padding, and outer host rules beat
   normal :host declarations on a response. Keep the column inside both. */
:host-context(.gv-export-select-mode):host(.gv-export-msg-room),
:host-context(.gv-export-select-mode) .gv-export-msg-host.gv-export-msg-room {
  box-sizing: border-box !important;
  padding-left: 36px !important;
}
.gv-export-msg-selector {
  display: none;
  position: absolute;
  left: 8px;
  top: 6px;
  z-index: 30;
}
:host-context(.gv-export-select-mode) .gv-export-msg-selector {
  display: flex;
  align-items: center;
  justify-content: center;
}
.gv-export-msg-checkbox {
  box-sizing: border-box;
  width: 20px;
  height: 20px;
  margin: 0;
  padding: 0;
  border: 1.5px solid color-mix(in srgb, var(--gv-ui-text, #e3e3e3) 32%, transparent);
  border-radius: 6px;
  background: var(--gv-theme-surface, var(--gv-ui-surface, #1e1f20));
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition:
    background-color 0.12s ease,
    border-color 0.12s ease;
}
.gv-export-msg-checkbox:hover {
  border-color: var(--gv-ui-primary, #8ab4f8);
}
.gv-export-msg-checkbox:focus-visible {
  outline: 2px solid var(--gv-ui-focus-ring, #8ab4f8);
  outline-offset: 2px;
}
.gv-export-msg-checkbox-mark {
  width: 8px;
  height: 4px;
  border-left: 2px solid transparent;
  border-bottom: 2px solid transparent;
  transform: rotate(-45deg) translate(0, -1px);
}
.gv-export-msg-checkbox[data-selected='true'] {
  border-color: var(--gv-ui-primary, #8ab4f8);
  background: var(--gv-ui-primary, #8ab4f8);
}
.gv-export-msg-checkbox[data-selected='true'] .gv-export-msg-checkbox-mark {
  border-left-color: var(--gv-ui-primary-fg, #062e6f);
  border-bottom-color: var(--gv-ui-primary-fg, #062e6f);
}
.gv-export-msg-selected {
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--gv-ui-primary, #8ab4f8) 55%, transparent);
}
`;

/** Ensure `root` has one selection stylesheet; returns its cleanup. */
export function ensureShadowSelectionStyles(root: Node): () => void {
  if (!(root instanceof ShadowRoot)) return () => {};
  const existing = root.querySelector<HTMLStyleElement>(`style[${STYLE_ATTR}]`);
  if (existing) return () => {};
  const style = document.createElement('style');
  style.setAttribute(STYLE_ATTR, 'true');
  style.textContent = SHADOW_SELECTION_CSS;
  root.appendChild(style);
  return () => style.remove();
}
