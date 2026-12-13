import {
  type HighlightColor,
  type HighlightPresetColor,
  type HighlightRecordV1,
  getHighlightColorHex,
  isHighlightPresetColor,
} from '@/core/types/highlight';
import {
  type TimelineAnnotation,
  timelineAnnotations,
} from '@/features/timeline/timelineAnnotations';

import { readServerTurnId } from '../fork/turnId';
import { type HighlightTurnDom, isVisibleHighlightMark } from './dom';
import { translate } from './messages';

const SOURCE = 'highlight';
/** The Gemini turn element whose id `readServerTurnId` turns into the timeline marker id. */
const TURN_CONTAINER_SELECTOR = '.conversation-container';
/** Deeper than the text tints: a tick a few pixels wide needs the extra contrast. */
const TICK_COLORS: Record<HighlightPresetColor, string> = {
  yellow: '#e8b400',
  green: '#24a148',
  blue: '#1a73e8',
  pink: '#d9468f',
};

function tickColor(color: HighlightColor): string {
  return isHighlightPresetColor(color) ? TICK_COLORS[color] : getHighlightColorHex(color);
}

/** How far down its turn the mark starts, 0 = turn top, 1 = turn bottom. */
function progressInTurn(mark: HTMLElement, turn: HTMLElement): number {
  const turnRect = turn.getBoundingClientRect();
  const progress = (mark.getBoundingClientRect().top - turnRect.top) / turnRect.height;
  return Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
}

/** Publishes each visible highlight to the timeline, which places and draws its tick. */
export class HighlightTimelineAnnotations {
  private enabled = true;
  private destroyed = false;

  constructor(
    private readonly records: ReadonlyMap<string, HighlightRecordV1>,
    private readonly marks: ReadonlyMap<string, readonly HTMLElement[]>,
    private readonly onActivate: (id: string) => void,
    private readonly enterpriseTurns?: () => ReadonlyMap<string, HighlightTurnDom>,
  ) {}

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.render();
  }

  render(mounted?: ReadonlyMap<string, HighlightTurnDom>): void {
    const annotations: TimelineAnnotation[] = [];
    if (this.enabled && !this.destroyed && this.marks.size) {
      // Share the mark renderer’s exact row set. A settings-only change has no render pass.
      const byId = mounted ?? this.enterpriseTurns?.();
      for (const [id, record] of this.records) {
        const mark = this.marks.get(id)?.find(isVisibleHighlightMark);
        if (!mark) continue;
        const annotation = {
          id,
          color: tickColor(record.color),
          label: translate('highlightTimelineAriaLabel', 'Open saved highlight'),
        };
        if (this.enterpriseTurns) {
          const answer = byId?.get(record.turnId);
          const row = answer?.userElement.closest<HTMLElement>('[data-turn-id]');
          if (!answer || !row || !answer.assistantRoot.contains(mark)) continue;
          // The host's turn key and the rail's repeated-prompt IDs are different.
          // Leave the quote in its existing shadow tree, out of the page-wide tooltip.
          annotations.push({
            ...annotation,
            prompt: answer.userElement,
            progress: progressInTurn(mark, row),
          });
          continue;
        }
        const turn = mark.closest<HTMLElement>(TURN_CONTAINER_SELECTOR);
        const turnId = readServerTurnId(turn);
        if (!turn || !turnId) continue;
        annotations.push({
          ...annotation,
          turnId,
          progress: progressInTurn(mark, turn),
          title: record.anchor.quote.exact.replace(/\s+/g, ' ').trim().slice(0, 160),
        });
      }
    }
    timelineAnnotations.publish(SOURCE, annotations, this.onActivate);
  }

  clear(): void {
    timelineAnnotations.publish(SOURCE, [], this.onActivate);
  }

  destroy(): void {
    this.destroyed = true;
    this.clear();
  }
}
