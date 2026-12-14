# Gemini Enterprise · Preserve retracted responses

Enable this plugin before sending a prompt. If Gemini Enterprise replaces a streaming
answer with a withdrawal notice, Voyager displays the last rendered text below
the notice. Expand, collapse or copy that partial answer. Normal answers are left alone.

Snapshots live only in the current page. Turning the plugin off, switching
conversations or accounts, refreshing, or removing the turn clears them. There
is nothing to recover if the page never rendered an answer. Copying explicitly
puts the text on the system clipboard, which has its own retention settings.

The plugin reads the rendered Markdown inside each assistant turn through the
Enterprise shadow DOM adapter. It does not change requests or the saved session.
