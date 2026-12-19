# Gemini Enterprise Answer outline

Shows a compact, collapsible outline between a structured Gemini Enterprise
answer and its action footer. It is off by default. Turn it on under the content
plugins in Voyager. Selecting a heading scrolls to that part of the current
answer.

The plugin reuses the standard answer-outline primitive and parser. Gemini
Enterprise renders each final answer inside nested open shadow roots, so the
outline is mounted before `ucs-answer-footer` in the answer's shadow root and
its stylesheet is injected into that root. The heading highlight stylesheet is
injected into the Markdown panel root where the target heading lives. No
answer Markdown is rewritten.
