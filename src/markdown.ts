import type { Block, Conversation, Message } from './types';

export interface ExportOptions {
  includeThinking: boolean;
  includeTools: boolean;
}

export function formatDateTime(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-CA', { dateStyle: 'long', timeStyle: 'short' });
}

/** Wraps text in a code fence that is longer than any run of backticks inside it. */
function fence(text: string, lang = ''): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const f = '`'.repeat(longest + 1);
  return `${f}${lang}\n${text}\n${f}`;
}

function quote(text: string): string {
  return text
    .split('\n')
    .map((l) => `> ${l}`)
    .join('\n');
}

export function speaker(m: Message): string {
  if (m.role === 'user') return 'You';
  if (m.role === 'assistant') return 'Claude';
  return 'System note';
}

function blockToMarkdown(b: Block, o: ExportOptions): string | null {
  switch (b.kind) {
    case 'thinking':
      return o.includeThinking ? `**Claude's thinking:**\n\n${quote(b.text)}` : null;
    case 'tool_use':
      return o.includeTools ? `**Claude used a tool: ${b.toolName ?? 'unknown'}**\n\n${fence(b.text, 'json')}` : null;
    case 'tool_result':
      return o.includeTools ? `**Tool result${b.isError ? ' (error)' : ''}:**\n\n${fence(b.text)}` : null;
    default:
      return b.text;
  }
}

/** Turns one conversation into a Markdown document. */
export function conversationToMarkdown(c: Conversation, o: ExportOptions): string {
  const lines: string[] = [`# ${c.title}`, ''];
  const src = c.source === 'claude-code' ? 'Claude Code' : 'Claude website or app';
  lines.push(`- Source: ${src}`);
  if (c.project) lines.push(`- Folder: ${c.project}`);
  if (c.startedAt) lines.push(`- Started: ${formatDateTime(c.startedAt)}`);
  if (c.updatedAt) lines.push(`- Last message: ${formatDateTime(c.updatedAt)}`);
  lines.push(`- Saved with the CACFF Claude Log Viewer`, '');
  for (const m of c.messages) {
    const parts = m.blocks.map((b) => blockToMarkdown(b, o)).filter((x): x is string => x !== null && x.trim() !== '');
    if (parts.length === 0) continue;
    const when = formatDateTime(m.timestamp);
    lines.push('---', '', `## ${speaker(m)}${when ? ` (${when})` : ''}`, '', parts.join('\n\n'), '');
  }
  return lines.join('\n');
}

/** A safe file name made from the conversation title. */
export function fileNameFor(c: Conversation): string {
  const base = c.title
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N} _-]+/gu, '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 60)
    .trim();
  return `${base || 'conversation'}.md`;
}
