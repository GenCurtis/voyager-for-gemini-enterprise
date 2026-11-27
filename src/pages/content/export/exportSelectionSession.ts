import { resolveExportErrorMessage } from '../../../features/export/ui/ExportErrorMessage';
import { showExportAlert } from '../../../features/export/ui/exportToasts';
/**
 * Message selection mode shown before an export is written.
 *
 * Puts a checkbox on every message and a bar with Select all / Only user /
 * Only AI / count / Export / Cancel at the top of the conversation, keeps both
 * in sync while the host lazy-loads more messages, and ends on Export, Cancel,
 * Escape or a route change. The session's phases and data live in the state
 * machine of `exportSelectionMachine.ts`; this module owns the DOM: it mounts
 * the UI once, renders every state into it, and removes it synchronously when
 * the machine leaves the statuses that show it.
 */
import { startMachine } from '../../../features/plugins/runtime/stateMachine';
import type { ChatGptTurnRole } from './adapter/type';
import type { ExportMessage, ExportMessageRole } from './conversationCollector';
import type { ExportTranslate } from './exportLocale';
import { type ConversationAnchors, alignToConversationCenter } from './exportOverlayUi';
import {
  type ExportSelectionEvent,
  type ExportSelectionState,
  type SelectionUiState,
  exportSelectionMachine,
  hasSelectionUi,
  initialSelectionState,
  isAllSelected,
  isOnlyRoleSelected,
  toSelectionMessages,
} from './exportSelectionMachine';
import { dockGrokSelectionBar, placeGrokCheckboxes } from './grokSelectionBar';
import { parseMessageId, reconcileExistingSelectionHost } from './selectionUtils';
import { ensureShadowSelectionStyles } from './shadowSelectionStyles';

export interface ExportSelectionConfirmation {
  /**
   * Snapshot the selected message ids and remove the selection UI. Call it
   * after any work that needs the user gesture and before capturing the page.
   */
  takeSelection: () => ReadonlySet<string>;
}

export interface ExportSelectionSessionOptions {
  t: ExportTranslate;
  /** Signal of the export operation; aborting it ends the session. */
  signal?: AbortSignal;
  /** Abort the export operation. Called on Cancel, Escape and a route change. */
  abortExport: () => void;
  /** Selectable messages currently on the page, in reading order. */
  readMessages: () => ExportMessage[];
  /** Message to preselect once it appears (e.g. from a response menu). */
  initialSelectedMessageId: string | null;
  /** Start with every message selected: the source read the whole conversation. */
  selectAllInitially?: boolean;
  /** Conversation landmarks: the bar is centred on them and the root is observed. */
  anchors: ConversationAnchors;
  /** False once the page shows another conversation; the session then cancels itself. */
  isSameConversation: () => boolean;
  /**
   * Resolve roles for messages whose role is unknown (ChatGPT virtual list).
   * Called by the role filters only while some role is still unknown.
   */
  resolveRoles?: (messageIds: ReadonlySet<string>) => Promise<ReadonlyMap<string, ChatGptTurnRole>>;
  /**
   * Export the selection. Runs once, when Export is clicked with at least one
   * message selected; must handle its own errors. The session ends after it
   * settles.
   */
  onConfirm: (confirmation: ExportSelectionConfirmation) => Promise<void>;
}

export interface ExportSelectionSession {
  /** Resolves when the session ends: after export settles, on cancel, or on route change. */
  readonly done: Promise<void>;
  /** Remove the selection UI and end the session without exporting. */
  cancel: () => void;
}

interface SelectionView {
  /** Bind a checkbox to each message and drop bindings of messages that left the page. */
  bind(messages: readonly ExportMessage[]): void;
  render(state: SelectionUiState): void;
  /** Remove every node, class and listener the view added; a no-op once removed. */
  remove(): void;
}

interface MessageBinding {
  readonly host: HTMLElement;
  readonly selector: HTMLElement;
  readonly checkbox: HTMLButtonElement;
  readonly cleanup: () => void;
}

/** Gap between the shared left edge and every checkbox; matches `.gv-export-msg-selector`. */
const SELECTOR_INSET_PX = 8;
/** Width of `.gv-export-msg-checkbox`. */
const CHECKBOX_SIZE_PX = 20;
/** Room the checkbox column takes with a gap on each side; `.gv-export-msg-room` pads by it. */
const COLUMN_ROOM_PX = CHECKBOX_SIZE_PX + 2 * SELECTOR_INSET_PX;
const ROOM_CLASS = 'gv-export-msg-room';
const SVG_NS = 'http://www.w3.org/2000/svg';

function createCloseIcon(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M18 6 6 18M6 6l12 12');
  svg.appendChild(path);
  return svg;
}

const PAINT_CONTAINMENT = /\b(?:paint|strict|content)\b/;

function clipsHorizontalPaint(el: Element): boolean {
  const style = window.getComputedStyle(el);
  const contentVisibility = style.getPropertyValue('content-visibility');
  if (contentVisibility === 'auto' || contentVisibility === 'hidden') return true;
  if (PAINT_CONTAINMENT.test(style.getPropertyValue('contain'))) return true;
  return style.overflowX !== '' && style.overflowX !== 'visible';
}

/**
 * Whether an element between a message and the conversation root would cut off
 * a checkbox placed at `columnLeft`: one that clips its paint and starts right
 * of that column.
 */
function clipsGutterColumn(
  hosts: readonly HTMLElement[],
  root: HTMLElement,
  columnLeft: number,
): boolean {
  const seen = new Set<Element>();
  for (const host of hosts) {
    for (let el: Element | null = host; el && el !== root; el = el.parentElement) {
      if (el === document.body || el === document.documentElement || seen.has(el)) break;
      seen.add(el);
      // A Gemini turn is `content-visibility: auto`, which clips paint and hit-testing to its box,
      // so a checkbox moved into the gutter outside it was invisible and clicks fell through.
      if (el.getBoundingClientRect().left > columnLeft && clipsHorizontalPaint(el)) return true;
    }
  }
  return false;
}

function swallow(ev: Event): void {
  try {
    ev.preventDefault();
  } catch {}
  try {
    ev.stopPropagation();
  } catch {}
}

function createBarButton(className: string, action: string | null, text: string) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  if (action) button.dataset.gvExportAction = action;
  button.textContent = text;
  return button;
}

interface TurnGroup {
  readonly turnId: string;
  readonly index: number;
  readonly messages: readonly ExportMessage[];
  readonly user?: ExportMessage;
  readonly assistant?: ExportMessage;
}

function messageTurnIdentity(message: ExportMessage): {
  turnId: string;
  role: ExportMessageRole;
} {
  const { turnId, roleHint } = parseMessageId(message.messageId);
  return { turnId, role: roleHint ?? message.role };
}

/** Group selectable messages into the turns the exporter pairs them into. */
function groupMessagesByTurn(messages: readonly ExportMessage[]): TurnGroup[] {
  const groups = new Map<
    string,
    {
      turnId: string;
      index: number;
      messages: ExportMessage[];
      user?: ExportMessage;
      assistant?: ExportMessage;
    }
  >();
  const order: string[] = [];
  for (const message of messages) {
    const { turnId, role } = messageTurnIdentity(message);
    let group = groups.get(turnId);
    if (!group) {
      group = { turnId, index: order.length + 1, messages: [] };
      groups.set(turnId, group);
      order.push(turnId);
    }
    group.messages.push(message);
    if (role === 'user' && !group.user) group.user = message;
    if (role === 'assistant' && !group.assistant) group.assistant = message;
  }
  return order.map((turnId) => groups.get(turnId) as TurnGroup);
}

function previewText(text: string, maxLength = 92): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  return normalized.length > maxLength ? `${normalized.slice(0, maxLength)}…` : normalized;
}

/** Rebuild panel rows only when their turn/message content changes, not on selection classes. */
function turnSignature(groups: readonly TurnGroup[]): string {
  return groups
    .map((group) =>
      group.messages.map((message) => `${message.messageId}\u0000${message.text}`).join('\u0001'),
    )
    .join('\u0002');
}

function createSelectionView(
  t: ExportTranslate,
  anchors: ConversationAnchors,
  current: () => ExportSelectionState,
  send: (event: ExportSelectionEvent) => void,
): SelectionView {
  const cleanupTasks: Array<() => void> = [];
  const bindings = new Map<string, MessageBinding>();
  const styledRoots = new Set<ShadowRoot>();
  let latestMessages: readonly ExportMessage[] = [];
  let turnGroups: TurnGroup[] = [];
  const turnRows: Array<{
    group: TurnGroup;
    row: HTMLDivElement;
    checkbox: HTMLButtonElement;
  }> = [];

  const isSelected = (id: string) => {
    const state = current();
    return hasSelectionUi(state) && state.selected.has(id);
  };

  document.body.classList.add('gv-export-select-mode');
  cleanupTasks.push(() => document.body.classList.remove('gv-export-select-mode'));

  const bar = document.createElement('div');
  bar.className = 'gv-export-select-bar';
  bar.dataset.gvExportSelectBar = 'true';

  const selectAllBtn = createBarButton(
    'gv-export-select-all-toggle',
    'selectAll',
    t('export_select_mode_select_all'),
  );
  const selectUserBtn = createBarButton(
    'gv-export-select-role-btn',
    'selectUser',
    t('export_select_mode_only_user'),
  );
  const selectAIBtn = createBarButton(
    'gv-export-select-role-btn',
    'selectAI',
    t('export_select_mode_only_ai'),
  );
  const turnsBtn = createBarButton('gv-export-turns-toggle', null, t('export_turn_panel_toggle'));
  turnsBtn.setAttribute('aria-expanded', 'false');
  turnsBtn.setAttribute('aria-controls', 'gv-export-turn-panel');

  const count = document.createElement('div');
  count.className = 'gv-export-select-count';
  count.dataset.gvExportSelectionCount = 'true';
  count.textContent = t('export_select_mode_count').replace('{count}', '0');

  const exportBtn = createBarButton('gv-export-select-export-btn', 'export', t('pm_export'));
  exportBtn.disabled = true;

  const cancelBtn = createBarButton('gv-export-select-cancel-btn', null, '');
  cancelBtn.title = t('pm_cancel');
  cancelBtn.setAttribute('aria-label', t('pm_cancel'));
  cancelBtn.appendChild(createCloseIcon());

  bar.append(selectAllBtn, selectUserBtn, selectAIBtn, turnsBtn, count, exportBtn, cancelBtn);
  document.body.appendChild(bar);
  cleanupTasks.push(() => bar.remove());
  // Grok's title and the first message share the top of the column, so a
  // viewport-fixed bar covers both. Dock it between them on Grok only.
  const releaseGrokDock = dockGrokSelectionBar(bar);
  cleanupTasks.push(releaseGrokDock ?? alignToConversationCenter(bar, anchors));

  selectAllBtn.addEventListener('click', (ev) => {
    swallow(ev);
    send({ type: 'selectAll' });
  });
  selectUserBtn.addEventListener('click', (ev) => {
    swallow(ev);
    send({ type: 'selectRole', role: 'user' });
  });
  selectAIBtn.addEventListener('click', (ev) => {
    swallow(ev);
    send({ type: 'selectRole', role: 'assistant' });
  });
  cancelBtn.addEventListener('click', (ev) => {
    swallow(ev);
    send({ type: 'cancel' });
  });
  exportBtn.addEventListener('click', (ev) => {
    swallow(ev);
    const state = current();
    if (state.status === 'selecting' && state.selected.size === 0) {
      showExportAlert(t('export_select_mode_empty'), t, 'warning');
      return;
    }
    send({ type: 'exportClicked' });
  });

  const attach = (msg: ExportMessage): MessageBinding => {
    const host = msg.hostElement;
    // Custom elements such as Enterprise's `ucs-summary` render their own
    // shadow root and do not render an unslotted light-DOM child. Put the
    // checkbox where it actually paints, then style that root.
    const renderRoot: HTMLElement | ShadowRoot = host.shadowRoot ?? host;
    const styleRoot = renderRoot instanceof ShadowRoot ? renderRoot : host.getRootNode();
    if (styleRoot instanceof ShadowRoot && !styledRoots.has(styleRoot)) {
      styledRoots.add(styleRoot);
      const releaseStyle = ensureShadowSelectionStyles(styleRoot);
      cleanupTasks.push(releaseStyle);
    }
    host.classList.add('gv-export-msg-host');

    const selector = document.createElement('div');
    selector.className = 'gv-export-msg-selector';
    selector.dataset.gvExportMessageId = msg.messageId;

    const checkbox = document.createElement('button');
    checkbox.type = 'button';
    checkbox.className = 'gv-export-msg-checkbox';
    checkbox.setAttribute('aria-pressed', 'false');
    checkbox.title = t('export_select_mode_toggle');

    const mark = document.createElement('span');
    mark.className = 'gv-export-msg-checkbox-mark';
    checkbox.appendChild(mark);

    const toggle = () => send({ type: 'toggle', id: msg.messageId });
    checkbox.addEventListener('click', (ev) => {
      swallow(ev);
      toggle();
    });
    host.addEventListener('click', toggle);

    selector.appendChild(checkbox);
    renderRoot.appendChild(selector);

    return {
      host,
      selector,
      checkbox,
      cleanup: () => {
        host.removeEventListener('click', toggle);
        host.classList.remove('gv-export-msg-host', 'gv-export-msg-selected', ROOM_CLASS);
        selector.remove();
      },
    };
  };

  const removeBinding = (id: string) => {
    bindings.get(id)?.cleanup();
    bindings.delete(id);
  };

  // A user bubble and a response start at different x (Gemini right-aligns the bubble), so each
  // checkbox is moved onto the leftmost message edge to keep them in one column. A ChatGPT reply's
  // text starts at that edge, so a checkbox inside it covered the reply: when the conversation
  // leaves a gutter left of the edge, the column goes there instead. Otherwise the column stays
  // inside the messages, and a message starting under it gets room so its first characters show.
  const alignSelectors = () => {
    const placed = Array.from(bindings.values()).flatMap((binding) => {
      const rect = binding.host.getBoundingClientRect();
      return rect.width > 0 ? [{ binding, left: rect.left }] : [];
    });
    if (placed.length === 0) return;
    if (
      placeGrokCheckboxes(
        placed.map(({ binding }) => binding),
        anchors.conversationRoot(),
        clipsGutterColumn,
      )
    ) {
      return;
    }
    const edge = placed.reduce((min, { left }) => Math.min(min, left), Infinity);
    const root = anchors.conversationRoot();
    const gutter = edge - root.getBoundingClientRect().left;
    const gutterOffset = -(CHECKBOX_SIZE_PX + SELECTOR_INSET_PX);
    // Custom-element hosts (Enterprise's ucs-summary) live in a shadow root and
    // their paint/hit area does not extend into the page gutter. Keep their
    // checkboxes inside the host box instead of moving them to a shared column.
    const preferInside = placed.some(
      ({ binding }) =>
        binding.host.shadowRoot !== null || binding.selector.getRootNode() instanceof ShadowRoot,
    );
    const inGutter =
      !preferInside &&
      gutter >= COLUMN_ROOM_PX &&
      !clipsGutterColumn(
        placed.map(({ binding }) => binding.host),
        root,
        edge + gutterOffset,
      );
    const offset = inGutter ? gutterOffset : SELECTOR_INSET_PX;
    placed.forEach(({ binding, left }) => {
      binding.selector.style.left = preferInside
        ? `${SELECTOR_INSET_PX}px`
        : `${Math.round(edge - left) + offset}px`;
      // A Gemini reply's text starts at the turn's left edge, which clips paint, so the checkbox
      // inside covered the reply's first characters. Padding only during selection keeps both.
      const needsRoom = preferInside || (!inGutter && Math.round(left - edge) < COLUMN_ROOM_PX);
      if (binding.host.classList.contains(ROOM_CLASS) !== needsRoom) {
        binding.host.classList.toggle(ROOM_CLASS, needsRoom);
      }
    });
  };
  window.addEventListener('resize', alignSelectors);
  cleanupTasks.push(() => window.removeEventListener('resize', alignSelectors));
  if (typeof ResizeObserver === 'function') {
    const rootResize = new ResizeObserver(() => alignSelectors());
    rootResize.observe(anchors.conversationRoot());
    cleanupTasks.push(() => rootResize.disconnect());
  }

  const panel = document.createElement('div');
  panel.className = 'gv-export-turn-panel';
  panel.id = 'gv-export-turn-panel';
  panel.dataset.gvExportTurnPanel = 'true';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', t('export_turn_panel_title'));

  const panelHeader = document.createElement('div');
  panelHeader.className = 'gv-export-turn-panel-header';
  const panelTitle = document.createElement('div');
  panelTitle.className = 'gv-export-turn-panel-title';
  panelTitle.textContent = t('export_turn_panel_title');
  const panelCount = document.createElement('div');
  panelCount.className = 'gv-export-turn-panel-count';
  const panelClose = document.createElement('button');
  panelClose.type = 'button';
  panelClose.className = 'gv-export-turn-panel-close';
  panelClose.title = t('commonClose');
  panelClose.setAttribute('aria-label', t('commonClose'));
  panelClose.appendChild(createCloseIcon());
  panelHeader.append(panelTitle, panelCount, panelClose);

  const panelControls = document.createElement('div');
  panelControls.className = 'gv-export-turn-panel-controls';
  const panelAll = createBarButton(
    'gv-export-turn-panel-btn',
    null,
    t('export_select_mode_select_all'),
  );
  const panelNone = createBarButton('gv-export-turn-panel-btn', null, t('export_turn_panel_none'));
  const panelInvert = createBarButton(
    'gv-export-turn-panel-btn',
    null,
    t('export_turn_panel_invert'),
  );
  panelControls.append(panelAll, panelNone, panelInvert);

  const panelList = document.createElement('div');
  panelList.className = 'gv-export-turn-panel-list';
  panel.append(panelHeader, panelControls, panelList);
  document.body.appendChild(panel);
  cleanupTasks.push(() => panel.remove());

  function toggleTurn(group: TurnGroup): void {
    const state = current();
    if (!hasSelectionUi(state) || state.status !== 'selecting') return;
    const ids = group.messages.map((message) => message.messageId);
    const allSelected = ids.length > 0 && ids.every((id) => state.selected.has(id));
    const target = !allSelected;
    for (const id of ids) {
      if (state.selected.has(id) !== target) send({ type: 'toggle', id });
    }
  }

  function updateTurnPanel(state: ExportSelectionState): void {
    if (panel.hidden) return;
    const data = hasSelectionUi(state) ? state : null;
    const canEdit = data?.status === 'selecting';
    let selectedTurns = 0;
    let partialTurns = 0;
    for (const entry of turnRows) {
      const ids = entry.group.messages.map((message) => message.messageId);
      let selectedCount = 0;
      if (data) {
        for (const id of ids) if (data.selected.has(id)) selectedCount += 1;
      }
      const all = ids.length > 0 && selectedCount === ids.length;
      const mixed = selectedCount > 0 && !all;
      entry.checkbox.disabled = !canEdit;
      const checkState = all ? 'true' : mixed ? 'mixed' : 'false';
      entry.checkbox.setAttribute('aria-checked', checkState);
      entry.checkbox.dataset.selected = checkState;
      entry.row.dataset.selected = checkState;
      if (all) selectedTurns += 1;
      else if (mixed) partialTurns += 1;
    }
    panelCount.textContent = t('export_turn_panel_count')
      .replace('{selected}', String(selectedTurns))
      .replace('{total}', String(turnGroups.length));
    panelAll.disabled = !canEdit || turnGroups.length === 0 || selectedTurns === turnGroups.length;
    panelNone.disabled = !canEdit || (selectedTurns === 0 && partialTurns === 0);
    panelInvert.disabled = !canEdit || turnGroups.length === 0;
  }

  function refreshTurnRows(): void {
    if (panel.hidden) return;
    const scrollTop = panelList.scrollTop;
    turnRows.length = 0;
    panelList.replaceChildren();
    for (const group of turnGroups) {
      const row = document.createElement('div');
      row.className = 'gv-export-turn-row';
      row.dataset.gvExportTurnId = group.turnId;

      const checkbox = document.createElement('button');
      checkbox.type = 'button';
      checkbox.className = 'gv-export-msg-checkbox gv-export-turn-check';
      checkbox.setAttribute('role', 'checkbox');
      checkbox.title = t('export_turn_panel_select_turn').replace('{n}', String(group.index));
      checkbox.setAttribute('aria-label', checkbox.title);
      const mark = document.createElement('span');
      mark.className = 'gv-export-msg-checkbox-mark';
      checkbox.appendChild(mark);

      const copy = document.createElement('div');
      copy.className = 'gv-export-turn-copy';
      const label = document.createElement('div');
      label.className = 'gv-export-turn-label';
      label.textContent = t('export_turn_panel_turn').replace('{n}', String(group.index));
      copy.appendChild(label);

      const lines: Array<{ label: string; message: ExportMessage }> = [];
      if (group.user) {
        lines.push({ label: t('export_turn_panel_user'), message: group.user });
      }
      if (group.assistant) {
        lines.push({ label: t('export_turn_panel_assistant'), message: group.assistant });
      }
      if (lines.length === 0) {
        for (const message of group.messages) {
          lines.push({
            label:
              message.role === 'user'
                ? t('export_turn_panel_user')
                : t('export_turn_panel_assistant'),
            message,
          });
        }
      }
      for (const line of lines) {
        const preview = document.createElement('div');
        preview.className = 'gv-export-turn-preview';
        preview.textContent = `${line.label}: ${previewText(line.message.text)}`;
        copy.appendChild(preview);
      }

      checkbox.addEventListener('click', (ev) => {
        swallow(ev);
        toggleTurn(group);
      });
      row.addEventListener('click', (ev) => {
        if ((ev.target as Element).closest('.gv-export-turn-check')) return;
        swallow(ev);
        toggleTurn(group);
      });
      row.append(checkbox, copy);
      panelList.appendChild(row);
      turnRows.push({ group, row, checkbox });
    }
    panelList.scrollTop = scrollTop;
    updateTurnPanel(current());
  }

  const setPanelOpen = (open: boolean): void => {
    panel.hidden = !open;
    turnsBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) refreshTurnRows();
  };

  turnsBtn.addEventListener('click', (ev) => {
    swallow(ev);
    setPanelOpen(panel.hidden);
  });
  panelClose.addEventListener('click', (ev) => {
    swallow(ev);
    setPanelOpen(false);
  });
  panelAll.addEventListener('click', (ev) => {
    swallow(ev);
    const state = current();
    if (!hasSelectionUi(state) || state.status !== 'selecting') return;
    for (const message of latestMessages) {
      if (!state.selected.has(message.messageId)) {
        send({ type: 'toggle', id: message.messageId });
      }
    }
  });
  panelNone.addEventListener('click', (ev) => {
    swallow(ev);
    const state = current();
    if (!hasSelectionUi(state) || state.status !== 'selecting') return;
    for (const message of latestMessages) {
      if (state.selected.has(message.messageId)) {
        send({ type: 'toggle', id: message.messageId });
      }
    }
  });
  panelInvert.addEventListener('click', (ev) => {
    swallow(ev);
    const state = current();
    if (!hasSelectionUi(state) || state.status !== 'selecting') return;
    for (const message of latestMessages) send({ type: 'toggle', id: message.messageId });
  });

  const onPanelKeyDown = (ev: KeyboardEvent): void => {
    if (ev.key !== 'Escape' || panel.hidden) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    setPanelOpen(false);
  };
  document.addEventListener('keydown', onPanelKeyDown, true);
  cleanupTasks.push(() => document.removeEventListener('keydown', onPanelKeyDown, true));

  return {
    bind(messages) {
      const nextGroups = groupMessagesByTurn(messages);
      const contentChanged = turnSignature(turnGroups) !== turnSignature(nextGroups);
      latestMessages = messages;
      turnGroups = nextGroups;
      if (!panel.hidden) {
        if (contentChanged) {
          refreshTurnRows();
        } else {
          for (let index = 0; index < turnRows.length; index += 1) {
            turnRows[index].group = turnGroups[index];
          }
          updateTurnPanel(current());
        }
      }
      const liveIds = new Set(messages.map((m) => m.messageId));
      for (const id of bindings.keys()) {
        if (!liveIds.has(id)) removeBinding(id);
      }
      for (const msg of messages) {
        // Virtual history stays selectable by role/all, but detached snapshots have no visible checkbox.
        if (!msg.hostElement.isConnected) {
          removeBinding(msg.messageId);
          continue;
        }
        const previous = bindings.get(msg.messageId);
        const selected = isSelected(msg.messageId);
        if (reconcileExistingSelectionHost(previous?.host, msg.hostElement, selected)) continue;
        removeBinding(msg.messageId);
        bindings.set(msg.messageId, attach(msg));
      }
      alignSelectors();
    },
    render(state) {
      updateTurnPanel(state);
      const frozen = state.status !== 'selecting';
      count.textContent = t('export_select_mode_count').replace(
        '{count}',
        String(state.selected.size),
      );
      exportBtn.disabled = frozen || state.selected.size === 0;
      selectAllBtn.disabled = frozen;
      selectAllBtn.dataset.checked = isAllSelected(state) ? 'true' : 'false';
      selectUserBtn.disabled = frozen;
      selectUserBtn.dataset.checked = isOnlyRoleSelected(state, 'user') ? 'true' : 'false';
      selectAIBtn.disabled = frozen;
      selectAIBtn.dataset.checked = isOnlyRoleSelected(state, 'assistant') ? 'true' : 'false';
      bindings.forEach(({ host, checkbox }, id) => {
        const selected = state.selected.has(id);
        checkbox.setAttribute('aria-pressed', selected ? 'true' : 'false');
        checkbox.dataset.selected = selected ? 'true' : 'false';
        checkbox.disabled = frozen;
        host.classList.toggle('gv-export-msg-selected', selected);
      });
    },
    remove() {
      for (const id of bindings.keys()) removeBinding(id);
      for (const task of cleanupTasks.splice(0)) {
        try {
          task();
        } catch {}
      }
    },
  };
}

/**
 * Show the selection UI. Throws (after removing the UI) only if reading the
 * initial messages throws.
 */
export function startExportSelectionSession(
  options: ExportSelectionSessionOptions,
): ExportSelectionSession {
  const { t } = options;
  let resolveDone: () => void = () => {};
  const done = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });

  const view = createSelectionView(
    t,
    options.anchors,
    () => machine.state,
    (event) => machine.send(event),
  );
  const bindMessages = () => {
    const messages = options.readMessages();
    view.bind(messages);
    return messages;
  };

  const machine = startMachine(
    exportSelectionMachine({
      signal: options.signal,
      conversationRoot: () => options.anchors.conversationRoot(),
      isSameConversation: options.isSameConversation,
      bindMessages,
      resolveRoles: options.resolveRoles,
      reportRoleError: (error) => showExportAlert(resolveExportErrorMessage(error, t), t),
      onConfirm: options.onConfirm,
      confirmSettled: () => machine.send({ type: 'confirmSettled' }),
      removeUi: () => view.remove(),
      abortExport: options.abortExport,
      ended: () => resolveDone(),
    }),
    initialSelectionState(options.initialSelectedMessageId, options.selectAllInitially),
  );
  machine.subscribe((state) => {
    if (hasSelectionUi(state)) view.render(state);
  });
  void done.then(() => machine.stop());

  // Initial sync. A failure here removes the half-built UI before rethrowing,
  // since the caller never receives a handle to cancel it.
  try {
    const messages = toSelectionMessages(bindMessages());
    machine.send({ type: 'refreshTick', sameConversation: true, messages });
  } catch (error) {
    machine.send({ type: 'initFailed' });
    throw error;
  }
  return { done, cancel: () => machine.send({ type: 'externalCancel' }) };
}
