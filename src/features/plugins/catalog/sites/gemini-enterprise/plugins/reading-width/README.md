# Gemini Enterprise Reading Width

Sets the host app's `--ucs-conversation-max-width` custom property and writes
the same width as an inline `max-width` on `ucs-conversation`, `ucs-search-bar`
and the chat form.

The custom property alone is not enough: the Enterprise components currently
hard-code `max-width: 760px` on those elements. Inline styles win over the
component stylesheet, and Voyager's deep query support lets the declarative
engine reach them inside the open shadow roots.

The value is adjustable from the plugin settings; the default is 980px.
