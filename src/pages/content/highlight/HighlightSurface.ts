import { isEnterpriseDocument } from '@/core/services/enterpriseChatRoute';
import { DARK_READER_SKIP_CLASS } from '@/core/ui/darkReader';
import { createShadowStyles } from '@/core/ui/shadowStyles';
import { composedEventTarget } from '@/core/utils/composedTarget';
import { isUserEvent } from '@/core/utils/userEvent';

import highlightStyles from './highlight.css?inline';

const STYLE_ID = 'gv-highlight-style';

/** Own the page editor's stylesheet and only those answer roots that contain our marks. */
export class HighlightSurface {
  private readonly shadow = createShadowStyles(highlightStyles, STYLE_ID);
  private style?: HTMLStyleElement;

  constructor(
    private readonly marks: ReadonlyMap<string, readonly HTMLElement[]>,
    private readonly edit: (id: string, mark: HTMLElement) => void,
  ) {}

  private readonly activate = (event: MouseEvent | KeyboardEvent) => {
    if (event instanceof KeyboardEvent && event.key !== 'Enter' && event.key !== ' ') return;
    const target = composedEventTarget(event);
    if (!(target instanceof Element)) return;
    const mark = target.closest<HTMLElement>('.gv-highlight-mark[data-gv-highlight-id]');
    const id = mark?.dataset.gvHighlightId;
    if (!mark || !id || !this.marks.get(id)?.includes(mark)) return;
    if (isEnterpriseDocument(document) && !isUserEvent(event)) return;
    event.preventDefault();
    if (event.type === 'click') event.stopPropagation();
    this.edit(id, mark);
  };

  mount(): void {
    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement('style');
      style.id = STYLE_ID;
      style.classList.add(DARK_READER_SKIP_CLASS);
      style.textContent = highlightStyles;
      document.head.appendChild(style);
      this.style = style;
    }
    document.addEventListener('click', this.activate, true);
    document.addEventListener('keydown', this.activate, true);
  }

  sync(): void {
    this.shadow.sync(Array.from(this.marks.values()).flat());
  }

  destroy(): void {
    document.removeEventListener('click', this.activate, true);
    document.removeEventListener('keydown', this.activate, true);
    this.style?.remove();
    this.shadow.dispose();
  }
}
