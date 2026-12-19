# Gemini Enterprise Reading Width

Sets the host app's `--ucs-conversation-max-width` custom property and writes
the same width as an inline `max-width` on `ucs-conversation`, `ucs-search-bar`
and the chat form.

The custom property alone is not enough: the Enterprise components currently
hard-code `max-width: 760px` on those elements, and the answer shadow root adds
its own caps (`ucs-summary` and `.main.chat-mode` at 1250px, `.summary-container`
at 708px, and the user bubble at 484px). Inline styles win over the component
stylesheets, and Voyager's deep query support lets the declarative engine reach
every open shadow root. Removing the inner caps lets the answer column fill the
same centered width as the conversation and composer instead of staying narrow
and left-aligned when the width is increased.

The value is adjustable from the plugin settings; the default is 980px.
