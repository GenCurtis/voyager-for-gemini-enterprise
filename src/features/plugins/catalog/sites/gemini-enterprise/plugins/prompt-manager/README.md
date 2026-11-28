# Gemini Enterprise Prompt Manager

The floating prompt library for the Gemini Enterprise app at
`https://vertexaisearch.cloud.google.com/`. It uses the shared Voyager prompt
store and inserts a selected prompt into the ProseMirror composer.

The app renders its chat surface in nested open shadow roots; Voyager's
Enterprise content script widens selectors in its isolated world before this
plugin starts.
