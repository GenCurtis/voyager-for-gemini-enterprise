/**
 * Send times shown in a catalog site's thread, above each user message that has
 * one, in Gemini's look (`.gv-timestamp` in `contentStyle.css`). A label sits
 * just before the message element the rail marks, as its sibling: inside the
 * host's turn, right-aligned with the bubble, and never inside the message, so
 * its text never joins the message's summary, send matching or export.
 */
import { createShadowStyles } from '@/core/ui/shadowStyles';
import { readTurnKey } from '@/features/plugins/sends/trackUserSends';
import timestampCss from '@/styles/contentStyle/241-message-timestamps.css?raw';

const LABEL_CLASS = 'gv-timestamp gv-timestamp-user';

/** One route's labels; `labelFor` gives a user turn's text, or `null` for none. */
export class InlineSendTimes {
  private readonly styles = createShadowStyles(timestampCss, 'gv-send-times-style');
  private elements: readonly HTMLElement[] = [];
  /** Each label by the message element it sits above. */
  private readonly labels = new Map<HTMLElement, HTMLElement>();

  constructor(
    private readonly turnKeyAttributes: readonly string[],
    private readonly labelFor: (turnKey: string) => string | null,
  ) {}

  update(elements: readonly HTMLElement[]): void {
    this.elements = elements;
    this.render();
  }

  /** Brings the labels in line with the mounted messages, their stored times and the setting. */
  render(): void {
    const wanted = new Map<HTMLElement, string>();
    for (const element of this.elements) {
      if (!element.isConnected || !element.parentElement) continue;
      const key = readTurnKey(element, this.turnKeyAttributes);
      const text = key === null ? null : this.labelFor(key);
      if (text) wanted.set(element, text);
    }
    // Keyed by element: a turn the host re-renders gets its label once, and the old one goes.
    for (const [element, label] of this.labels) {
      if (wanted.has(element)) continue;
      label.remove();
      this.labels.delete(element);
    }
    for (const [element, text] of wanted) {
      let label = this.labels.get(element);
      if (!label) {
        label = document.createElement('div');
        label.className = LABEL_CLASS;
        this.labels.set(element, label);
      }
      if (label.textContent !== text) label.textContent = text;
      if (label.nextSibling !== element) element.before(label);
    }
    this.styles.sync([...this.labels.values()]);
  }

  destroy(): void {
    this.styles.dispose();
    for (const label of this.labels.values()) label.remove();
    this.labels.clear();
    this.elements = [];
  }
}
