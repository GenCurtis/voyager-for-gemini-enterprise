export interface ForkExtractedTurn {
  user: string;
  assistant?: string;
}

export function buildForkMarkdown(
  title: string,
  turns: ForkExtractedTurn[],
  dropLastAssistant: boolean,
): string {
  if (!turns.length) return '';

  const normalizedTurns = turns.map((turn) => ({ ...turn }));
  if (dropLastAssistant && normalizedTurns.length > 0) {
    normalizedTurns[normalizedTurns.length - 1].assistant = '';
  }

  const lines: string[] = [];
  lines.push(`# ${title || 'Untitled'}`);
  lines.push('');

  for (const turn of normalizedTurns) {
    lines.push('### 👤 User');
    lines.push('');
    lines.push(turn.user || '');
    lines.push('');

    if (turn.assistant?.trim()) {
      lines.push('### 🤖 Assistant');
      lines.push('');
      lines.push(turn.assistant);
      lines.push('');
    }
  }

  return lines.join('\n');
}

function sanitizeFilenamePart(value: string): string {
  const cleaned = value
    .trim()
    // oxlint-disable-next-line no-control-regex -- control characters are illegal in filenames and must be matched to be stripped
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-')
    .replace(/\s+/g, ' ')
    .slice(0, 80)
    .replace(/^\.+$/, '');
  return cleaned || 'fork';
}

export function buildForkMarkdownFilename(title: string): string {
  return `gemini-voyager-fork-${sanitizeFilenamePart(title)}-${Date.now()}.md`;
}

export function downloadMarkdownFile(content: string, filename: string): void {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();

  setTimeout(() => {
    anchor.remove();
    URL.revokeObjectURL(url);
  }, 100);
}
