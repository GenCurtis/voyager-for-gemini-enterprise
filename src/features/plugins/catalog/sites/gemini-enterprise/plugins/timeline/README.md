# Gemini Enterprise Timeline

A compact conversation timeline for the Gemini Enterprise app. It reads
`div.turn` nodes rendered inside `ucs-conversation` and the scroll viewport
`div.chat-mode-scroller` inside `ucs-results`.

Both elements live behind open shadow roots; the Enterprise content script
makes `querySelectorAll`, `closest` and `contains` composed across those roots
in Voyager's isolated world before the timeline mounts.
