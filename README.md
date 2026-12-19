# Voyager for Gemini Enterprise

A browser extension for the standalone Gemini Enterprise app. Save prompts, jump between conversation turns, adjust the reading width, and export a conversation or selected turns.

[简体中文](.github/README_ZH.md) · [GitHub Releases](https://github.com/GenCurtis/voyager-for-gemini-enterprise/releases) · [Contributing](.github/CONTRIBUTING.md)

> **Chromium release.** Get the browser-ready ZIP and installation instructions from the [latest release](https://github.com/GenCurtis/voyager-for-gemini-enterprise/releases/latest). Verified in Brave on one Enterprise deployment.

## What you get

| Feature               | What it does                                                                                                                                                                                            |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prompt Manager        | Keeps reusable prompts in a floating library. On Enterprise, clicking a prompt is configured to insert by default when the library is enabled for the site. Existing click preferences take precedence. |
| Conversation timeline | Shows markers for conversation turns and jumps to the corresponding message.                                                                                                                            |
| Reading width         | Sets an adjustable maximum width for reading and composing. Turning the feature off restores the host layout.                                                                                           |
| Conversation export   | Supports whole conversations and selected messages or turns. JSON, Markdown, and PNG were generated in Brave. The PDF option uses browser printing and still needs end-to-end verification.             |

Open the Enterprise model menu and star a model to use it for new chats. Click the star again to clear the preference. Preferences are local to each account, region and organization.

The composer also supports saved-prompt completion, send shortcuts, local drafts scoped to the account and organization, and an optional live draft counter.

If the prompt panel is missing, check that `vertexaisearch.cloud.google.com` is included in Prompt Manager’s website coverage. See the [feature matrix](.github/docs/enterprise/FEATURE_PARITY.md) for browser evidence and the differences from upstream Voyager.

### Enterprise features in 2.4.3.1

- These optional Enterprise tools are off by default. Turn them on individually in the popup.
  - **Answer outline** adds a collapsible directory to structured answers. Click a heading to scroll to and highlight it; turning the plugin off removes the directory and injected styles.
  - **Preserve retracted responses** keeps the partial text already shown in the current tab. You can expand or copy it while the host notice stays visible. Leaving the chat or switching the plugin off clears the snapshot.
  - **Quote replies** appends selected answer text to the current draft as a Markdown quote. It never sends the message.
  - **Highlights** saves a passage from a completed answer. Select text, choose a color, then click the mark to add a note or delete it. Saved Library groups marks and stars by conversation. Enterprise marks stay in local extension storage. The site can read a note while you edit it on the page.
  - **Research Pack** collects completed answers or selected passages across chats in the same account, region and organization. Use the button below an answer, then open the pack to reorder items, add instructions, copy or download Markdown, or append it to a draft. The pack stays in local extension storage. The page can read it while open. Review prompts and source links before sharing. You can reuse instruction templates within your workspace.
  - **Fork** starts from the question above a completed answer. Download the conversation up to that question as Markdown or open a new draft in the same workspace. Voyager leaves the answer out and never sends the draft. After a confirmed send, you can navigate between linked chats or remove the local link.
  - **Context sync** is optional. Allow local access, check the CoBridge port and click **Sync to IDE** to send the entire text conversation to the listening application on this computer. Only use a trusted local service. Voyager omits the session URL and refuses incomplete or attachment-bearing histories. The text itself can contain sensitive links or identifiers.
  - **Formula Copy** copies rendered math and preserves LaTeX when copying a selection. It needs the original formula source.
  - **Code Folding** adds bulk controls above the first of two or more foldable blocks. Native copy and fold buttons stay in place.
  - **Vim Input** starts in insert mode. Press `Esc` for normal mode and `i` to resume typing. Drafts with mentions or rich formatting keep the native editor.
  - **Folders** adds a local filing area above recent chats. Drag a chat into a folder or use the folder menu. When the sidebar is collapsed, use the floating button. JSON imports merge within the same workspace.
  - **Sidebar width** and **Sidebar auto-hide** adjust the expanded width and open the sidebar on hover. You can use either on its own.
  - **Fully hide sidebar** frees up the remaining strip and keeps the site's menu button available.
  - **Input Collapse** shrinks an empty editor when it loses focus in an existing chat. Click the bar or press `Ctrl+I` (`Cmd+I` on macOS) to resume. Collapsing text drafts takes a separate opt-in.
  - **Prevent auto-scroll to bottom** helps you keep your place when the page tries to scroll to the end of a chat. You can still scroll or navigate to a turn.
  - **Markdown rendering fix** repairs bold spans next to punctuation in plain paragraphs of completed replies. It keeps the original text for copying and export. Code and rich text are skipped.
  - **Prompt history** saves text locally when you try to send it from the main input, even if the site refuses the request. Reuse, copy or delete entries from the clock button. Each workspace retains up to 500 entries or 2 MiB, with a 50,000-character limit per entry.
  - **Response completion notifications** asks for notification permission. In an existing chat, switch away while a reply is generating to receive a generic completion alert. Clicking returns to the verified chat when available. It omits chat text and links. The first reply in a new chat is excluded.
  - **LaTeX in Your Messages** renders formulas in sent prompts. **Mermaid**, **ECharts** and **WaveDrom** let you switch between diagrams and code. Markdown export keeps the source.
  - **Voyager palette** applies Nord colours to Voyager controls in light and dark mode.
- In the Voyager panel, **Create** can prepare a plugin request in an empty new Enterprise chat. Review the draft and send it yourself. Existing text or detected attachments block the handoff.
- Turn on Prompt Manager for the Enterprise site to fold a matching sent prompt into a label. Click it to see the template and filled values. Rich text stays visible, and exports keep the original message.
- Enable message timestamps to record new sends from the Enterprise editor. Stars and send times are scoped by account route, region, organization and conversation. Exports keep consecutive questions and named attachments, and flag incomplete captures.
- Enable **Site check** in the popup to diagnose missing controls. Preview the report before sharing it in a [bug report](https://github.com/GenCurtis/voyager-for-gemini-enterprise/issues/new?template=bug_report.yml). Nothing is submitted automatically.

## Compatibility

The verified deployment uses `vertexaisearch.cloud.google.com` and organization routes shaped like `/u/<account>/<region>/home/cid/<organization>`. Browser verification covers Brave and one Enterprise deployment. Other browsers and Enterprise deployments have their own verification status in the [feature matrix](.github/docs/enterprise/FEATURE_PARITY.md).

The release loads its main content script on Enterprise by default. The development build also loads it on standard Gemini and AI Studio. ChatGPT access is optional in both builds. Supported sites share editor improvements, and Markdown exports on Gemini and ChatGPT use this fork’s footer and include the local UTC offset.

Local folders, batch actions for recent chats, recent agents and completed Deep Research report exports are available on supported layouts. Google Drive sync remains unavailable on Enterprise. See the [Chromium checklist](.github/docs/enterprise/CHROMIUM.md) for remaining gaps.

## Feature settings and privacy

Enterprise folders and prompt history use the account slot in the URL, region and organization. Google can reuse a slot after sign-out. Use separate browser profiles on a shared computer. Disabling history stops new captures. Clear the history first if you want to remove existing entries.

Enterprise enables its timeline, reading width and export controls by default. Turn on the draft counter in the popup if you want a live count as you type. For other sites, the [upstream availability table](https://github.com/voyager-crew/voyager/blob/01b5ea09f6b813ba81d50c4dcca9fdee24225422/README.md#what-you-get) marks supported features with a check. Check the popup for enabled features and site access on your installation.

When online plugin updates are enabled, Voyager requests the current site's catalog from `voyager.nagi.fun` without cookies or conversation content. Remote announcements use a separately configurable public feed from upstream Voyager on GitHub. The optional CLI bridge connects to the local computer at `127.0.0.1`. See the [upstream privacy policy](https://voyager.nagi.fun/en/privacy) for the shared extension's network behavior.

## Install

For a published build, open [GitHub Releases](https://github.com/GenCurtis/voyager-for-gemini-enterprise/releases) and follow the installation instructions for that version. The release’s browser-ready package will be listed under **Assets**.

To test a GitHub build, download the `voyager-enterprise-<version>-chromium` artifact from a [CI run](https://github.com/GenCurtis/voyager-for-gemini-enterprise/actions/workflows/ci.yml). Extract the CI artifact, then extract the Chromium ZIP inside and load the directory containing `manifest.json` in Chrome or Brave.

To build from source, first install Bun. Then run the commands below.

```sh
git clone https://github.com/GenCurtis/voyager-for-gemini-enterprise.git
cd voyager-for-gemini-enterprise
bun install --frozen-lockfile
bun run build:chrome
```

In Chrome or Brave, open `chrome://extensions` or `brave://extensions`, enable **Developer mode**, and choose **Load unpacked**. Select the checkout’s `dist_chrome/` directory, then reload the Enterprise tab. Keep the build directory at a stable path if you plan to reuse the unpacked extension and its settings.

## Development

Run `bun run dev:chrome` to develop against `dist_chrome_dev/`. Run `bun run lint:check`, `bun run typecheck`, and `bun run test:changed` before submitting a change. The [contribution guide](.github/CONTRIBUTING.md) covers branch and test conventions. [Maintainer notes](FORK.md) track the release plan, ownership, and upstream history.

## License and credits

Voyager for Gemini Enterprise is an independent project based on [Voyager](https://github.com/voyager-crew/voyager) by Jesse Zhang and the Voyager contributors. It is distributed under the [GNU GPL v3](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) for additional attribution.
