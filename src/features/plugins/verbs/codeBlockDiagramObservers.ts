import { createShadowStyles } from '@/core/ui/shadowStyles';
import { SCHEME_ATTR, getScheme } from '@/pages/content/platformTheme/scheme';

import { PAGE_CSS } from './codeBlockDiagramStyles';
import { DIAGRAM_OWNER_ATTR } from './diagramExportRegistry';

export const RESCAN_DELAY_MS = 1_000;

interface DiagramHubSubscriber {
  onContent(): void;
  onScheme(): void;
}

class SharedDiagramObserverHub {
  private readonly subscribers = new Set<DiagramHubSubscriber>();
  private readonly shadowPanels = new Set<HTMLElement>();
  private readonly styles = createShadowStyles(PAGE_CSS, 'gv-diagram-style');
  private contentObserver: MutationObserver | null = null;
  private ownerObserver: MutationObserver | null = null;
  private schemeObserver: MutationObserver | null = null;
  private contentTimer: ReturnType<typeof setTimeout> | null = null;
  private lastChange = 0;

  constructor(private readonly doc: Document) {}

  // One sheet per occupied Markdown root, even when several renderers share it.
  trackPanel(panel: HTMLElement): void {
    if (!(panel.getRootNode() instanceof ShadowRoot)) return;
    this.shadowPanels.add(panel);
    panel.setAttribute(SCHEME_ATTR, getScheme(this.doc));
    this.styles.sync(Array.from(this.shadowPanels));
  }

  forgetPanel(panel: HTMLElement): void {
    if (this.shadowPanels.delete(panel)) this.styles.sync(Array.from(this.shadowPanels));
  }

  subscribe(sub: DiagramHubSubscriber): () => void {
    this.subscribers.add(sub);
    if (this.subscribers.size === 1) this.start();
    return () => {
      this.subscribers.delete(sub);
      if (this.subscribers.size === 0) this.stop();
    };
  }

  // A streamed token only moves the deadline. Share the trailing timer across
  // all diagram types, including when a stream outlives the first timeout.
  private readonly flushContent = (): void => {
    const remaining = RESCAN_DELAY_MS - (performance.now() - this.lastChange);
    if (remaining > 0) {
      this.contentTimer = setTimeout(this.flushContent, Math.ceil(remaining));
      return;
    }
    this.contentTimer = null;
    for (const sub of this.subscribers) sub.onContent();
  };

  private start(): void {
    if (this.doc.body) {
      const schedule = () => {
        this.lastChange = performance.now();
        this.contentTimer ??= setTimeout(this.flushContent, RESCAN_DELAY_MS);
      };
      this.contentObserver = new MutationObserver(schedule);
      this.contentObserver.observe(this.doc.body, {
        childList: true,
        subtree: true,
        characterData: true,
      });
      this.ownerObserver = new MutationObserver((records) => {
        const freed = records.some(
          ({ target }) => target instanceof Element && !target.hasAttribute(DIAGRAM_OWNER_ATTR),
        );
        if (freed) schedule();
      });
      this.ownerObserver.observe(this.doc.body, {
        attributes: true,
        subtree: true,
        attributeFilter: [DIAGRAM_OWNER_ATTR],
      });
    }
    this.schemeObserver = new MutationObserver(() => {
      for (const panel of this.shadowPanels) panel.setAttribute(SCHEME_ATTR, getScheme(this.doc));
      for (const sub of this.subscribers) sub.onScheme();
    });
    this.schemeObserver.observe(this.doc.documentElement, {
      attributes: true,
      attributeFilter: [SCHEME_ATTR],
    });
  }

  private stop(): void {
    if (this.contentTimer !== null) clearTimeout(this.contentTimer);
    this.contentTimer = null;
    this.contentObserver?.disconnect();
    this.contentObserver = null;
    this.ownerObserver?.disconnect();
    this.ownerObserver = null;
    this.schemeObserver?.disconnect();
    this.schemeObserver = null;
  }
}

const diagramHubs = new WeakMap<Document, SharedDiagramObserverHub>();

export function getSharedDiagramObserverHub(doc: Document): SharedDiagramObserverHub {
  let hub = diagramHubs.get(doc);
  if (!hub) {
    hub = new SharedDiagramObserverHub(doc);
    diagramHubs.set(doc, hub);
  }
  return hub;
}
