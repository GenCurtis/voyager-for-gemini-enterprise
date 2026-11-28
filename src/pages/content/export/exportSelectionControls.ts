import { showExportAlert } from '../../../features/export/ui/exportToasts';
import type { ExportMessage, ExportMessageRole } from './conversationCollector';
import type { ExportTranslate } from './exportLocale';
import { type ConversationAnchors, alignToConversationCenter } from './exportOverlayUi';
import {
  type ExportSelectionEvent,
  type ExportSelectionState,
  type SelectionUiState,
  hasSelectionUi,
  isAllSelected,
  isOnlyRoleSelected,
} from './exportSelectionMachine';
import { dockGrokSelectionBar } from './grokSelectionBar';
import { parseMessageId } from './selectionUtils';

interface SelectionControls {
  bind(messages: readonly ExportMessage[]): void;
  render(state: SelectionUiState): void;
  remove(): void;
}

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

/**
 * Owns the selection bar and whole-turn dialog, including their mounted listeners.
 * The session machine remains authoritative for the selected message IDs.
 */
export function createExportSelectionControls(
  t: ExportTranslate,
  anchors: ConversationAnchors,
  current: () => ExportSelectionState,
  send: (event: ExportSelectionEvent) => void,
): SelectionControls {
  const cleanupTasks: Array<() => void> = [];
  let latestMessages: readonly ExportMessage[] = [];
  let turnGroups: TurnGroup[] = [];
  const turnRows: Array<{
    group: TurnGroup;
    row: HTMLDivElement;
    checkbox: HTMLButtonElement;
  }> = [];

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
    },
    remove() {
      for (const task of cleanupTasks.splice(0)) {
        try {
          task();
        } catch {}
      }
    },
  };
}
