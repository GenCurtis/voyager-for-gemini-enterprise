import { createToaster } from '@/core/ui/toast/toaster';
import { getTranslationSync, onCachedLanguageChange } from '@/utils/i18n';

import type messages from './messages/en.json';

declare module '@/utils/translations' {
  interface PrimitiveMessages {
    responseSnapshot: typeof messages;
  }
}

const CSS = `
:host {
  display: block; margin: 8px 0 24px; padding: 18px 20px;
  border-radius: 16px; border: 1px solid var(--gv-ui-border, currentColor);
  color: var(--gv-ui-text, inherit); background: var(--gv-ui-surface, transparent);
  text-align: start; overflow-wrap: anywhere;
}
header { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
section { flex: 1 1 240px; }
strong { font: 600 16px/1.5 var(--gv-ui-font, system-ui); }
small { display: block; font-size: 13px; line-height: 1.6; color: var(--gv-ui-text-muted, inherit); }
button {
  font: inherit; font-size: 14px; color: inherit; background: transparent;
  border: 1px solid var(--gv-ui-border, currentColor); cursor: pointer;
  border-radius: 20px; padding: 6px 14px; min-height: 34px;
}
button:hover { background: var(--gv-ui-surface-hover, transparent); }
article { margin-top: 16px; white-space: pre-wrap; font-size: 16px; line-height: 1.75; }
`;

export function showSnapshot(reply: Element, text: string): () => void {
  const doc = reply.ownerDocument;
  const panel = doc.createElement('aside');
  panel.className = 'gv-response-snapshot';
  const root = panel.attachShadow({ mode: 'open' });
  const style = doc.createElement('style');
  style.textContent = CSS;
  const header = doc.createElement('header');
  const labels = doc.createElement('section');
  const title = doc.createElement('strong');
  const note = doc.createElement('small');
  const copy = doc.createElement('button');
  const toggle = doc.createElement('button');
  const body = doc.createElement('article');
  body.id = 'gv-snapshot-text';
  body.dir = 'auto';
  body.textContent = text;
  copy.type = toggle.type = 'button';
  toggle.setAttribute('aria-controls', body.id);
  const relabel = () => {
    title.textContent = getTranslationSync('responseSnapshotTitle');
    panel.setAttribute('aria-label', title.textContent);
    note.textContent = getTranslationSync('responseSnapshotNote');
    copy.textContent = getTranslationSync('pm_copy');
    toggle.textContent = getTranslationSync(body.hidden ? 'pm_expand' : 'pm_collapse');
    toggle.setAttribute('aria-expanded', String(!body.hidden));
  };
  relabel();
  const stopLanguage = onCachedLanguageChange(relabel);
  const toaster = createToaster();
  toggle.onclick = () => {
    body.hidden = !body.hidden;
    relabel();
  };
  copy.onclick = async () => {
    let copied = false;
    try {
      await navigator.clipboard.writeText(body.textContent ?? '');
      copied = true;
    } catch {
      // Clipboard access may be unavailable in an unfocused tab.
    }
    if (panel.isConnected) {
      toaster.show({
        message: getTranslationSync(copied ? 'copyButtonCopied' : 'copyButtonFailed'),
        tone: copied ? 'success' : 'error',
        channel: 'response-snapshot',
        durationMs: 2000,
      });
    }
  };
  labels.append(title, note);
  header.append(labels, copy, toggle);
  root.append(style, header, body);
  reply.after(panel);
  return () => {
    stopLanguage();
    toaster.destroy();
    copy.onclick = toggle.onclick = null;
    body.textContent = '';
    panel.remove();
  };
}
