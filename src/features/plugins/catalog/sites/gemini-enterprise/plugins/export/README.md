# Gemini Enterprise conversation export

Adds Voyager's export toolbar to Gemini Enterprise conversation pages. The
catalog exporter reads the `.question-wrapper` / `ucs-summary` pair for each turn
and runs it through the shared Markdown/JSON/PDF/image export flow.

The primary read uses the SPA's own `widgetGetSession` response. A MAIN-world
bridge captures that request/response; the content script reads `session.turns`
directly, so the complete history is available without scrolling. Each turn is
identified by its `data-turn-id` container; the user and assistant halves append
their role, matching the DOM reader's identity for selection checkboxes.

If the bridge is missing or the cached session belongs to another conversation,
the read falls back to `virtual`: Voyager scrolls the `.chat-mode-scroller` from
top to bottom in half-viewport windows, deduplicates overlapping turns, and
restores the scroll position. `userBlockBreaks` keeps paragraph, list,
line-break and table-cell boundaries inside long user prompts instead of
collapsing them into one line.

Selection checkboxes for partial export are injected into the message's actual
render root. On Enterprise, assistant checkboxes live inside `ucs-summary`'s
shadow root, and the selection stylesheet is installed there as well.

The manifest only invokes the `conversationExport` primitive; it contains no
executable code and no site selectors of its own.
