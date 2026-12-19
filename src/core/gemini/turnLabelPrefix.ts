// Anchored to the start, so it only strips leading invisible characters and can
// never split an emoji sequence in the label body.
export const TURN_LABEL_PREFIXES =
  // oxlint-disable-next-line no-misleading-character-class -- anchored to start; only strips leading invisible chars before a turn label
  /^[\u200B\u200C\u200D\u200E\u200F\uFEFF]*(?:you said|you wrote|user message|your prompt|you asked)[:\s]*/i;
