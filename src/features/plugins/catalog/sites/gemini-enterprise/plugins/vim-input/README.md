# Gemini Enterprise · Vim Input

Turn on **Vim Input** in the extension popup to edit the Enterprise composer with Vim commands.
It starts in insert mode. Press `Esc` for normal mode, move with `h`, `l`, `w` and `b`, select with
`v`, delete a character with `x` or undo with `u`. Press `i` to return to insert mode.

This plugin is off by default. It uses the shared `vimInput` editor and the Enterprise composer
selector. It requires no additional site access.

Drafts with mentions, hard line breaks or rich formatting stay in the native editor. Switching conversations clears Vim history.
