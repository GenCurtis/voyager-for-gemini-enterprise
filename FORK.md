# Voyager for Gemini Enterprise

This project extends the standalone Gemini Enterprise app. The fork lives in
[GenCurtis/voyager-for-gemini-enterprise](https://github.com/GenCurtis/voyager-for-gemini-enterprise)
and uses [Voyager](https://github.com/voyager-crew/voyager) as its upstream.
The verified deployment uses this route shape:

```text
https://vertexaisearch.cloud.google.com/u/<n>/<region>/home/cid/<cid>?hl=...
```

The bundled `gemini-enterprise` adapter runs Voyager's plugin host on this
standalone app. The [feature matrix](.github/docs/enterprise/FEATURE_PARITY.md)
records the deployment and browser checks. Other Enterprise deployments may
use different routes or page components.

## What works in this first cut

- **Prompt Manager** — floating prompt library. Clicking a prompt inserts it
  into the app's ProseMirror composer by default (the upstream "insert on click"
  setting); the popup can switch it back to copy-only.
- **Timeline** — a turn rail backed by `div.turn`, the `.chat-mode-scroller`
  viewport, and the shared `turnNavigator` primitive.
- **Comfortable Reading Width** — widens the conversation column, search bar
  and chat form to an adjustable centered width. The components hard-code
  760px, so the plugin writes inline `max-width` values through Voyager's deep
  shadow-DOM query support.
- **Turn selection panel** — the export selection bar has a **Turns** button
  that opens a panel of whole turns with user/assistant previews. Each row
  selects or clears both sides of its turn, shows a mixed state when only one
  side is selected, and the panel provides All / None / Invert controls. It
  stays in sync with the per-message checkboxes; Escape closes the panel
  without cancelling the export.
- **Conversation export** — the shared export toolbar and JSON / Markdown / PDF
  / image flow, backed by the app's own `widgetGetSession` response:
  `public/enterprise-session-bridge.js` captures it in the MAIN world and the
  content script reads `session.turns` through a postMessage bridge. This gives
  the complete history without scrolling when the captured request path and
  session identity match the current conversation. If the bridge is unavailable, export
  falls back to the virtual DOM read (overlapping windows, `data-turn-id`
  dedupe, scroll restore). User prompts and answer bodies are both rendered
  inside nested shadow roots, so the DOM clone flattens every open root and slot
  level; citation chips are rewritten into real Markdown/HTML links. Long user
  prompts keep their paragraph, list, line-break and table-cell boundaries.
  Partial exports use checkboxes on each message; on Enterprise the checkbox
  stylesheet is injected into the host shadow root and the assistant checkbox
  lives in `ucs-summary`'s shadow root where it actually paints.

Timeline, reading width and export use the bundled defaults. Prompt Manager
follows the saved website coverage list. When it is enabled, a missing click
preference defaults to insertion on Enterprise.

## Why it needed a DOM patch

The app renders the whole chat surface in nested **open shadow roots**:

```text
ucs-standalone-app
  └─ ucs-results
       └─ ucs-conversation
            └─ div.main > div.turn > .question-wrapper / ucs-summary
```

Voyager's selector engine assumes light-DOM Gemini pages. `src/pages/content/enterpriseShadowDom.ts`
widens `querySelector`, `querySelectorAll`, `closest`, `contains` and
`MutationObserver` in Voyager's isolated world, only on this host. The page's
own JavaScript is untouched.

## Build

```powershell
bun install
bun run build:chrome
```

The unpacked extension is written to `dist_chrome/`.

## Load in Brave

1. Open `brave://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select
   `E:\CurtisWang\GeminiEnterpriseVoyager\dist_chrome`.
4. Reload the Gemini Enterprise tab.

The fork intentionally has no `key` in `manifest.json`, so Brave assigns a new
extension ID instead of colliding with the store Voyager. Keep the build folder
at a stable path if you want the ID/settings to stay stable. Its content script
only matches `https://vertexaisearch.cloud.google.com/*`, so it does not run
alongside the store extension on `gemini.google.com`.

Content-script loaders keep CRXJS's content-hashed file names. Voyager's
dynamic plugin/custom-site registrations use `persistAcrossSessions: false`;
the background re-registers them on extension startup. This prevents a
persisted registration from loading a deleted loader after a rebuild, and
keeps freshly reloaded pages on the current hashed bundle.

## Not ported yet

- Folders / row menus in `ucs-nav-panel`
- Draft save, quote reply, send shortcuts, Gemini-only features (watermark,
  Deep Research export, Gems, default model, usage)
- Google Drive / cloud sync: the original OAuth client is tied to the upstream
  extension ID, so sign-in will not work in this fork without your own OAuth
  client.
