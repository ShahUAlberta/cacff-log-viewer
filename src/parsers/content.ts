import type { Block, Conversation, Message } from '../types';

/** Longest text kept for a single block. Bigger blocks are cut to keep the page fast. */
export const MAX_BLOCK_CHARS = 200_000;

export function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function str(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined;
}

export function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

function clip(text: string): string {
  if (text.length <= MAX_BLOCK_CHARS) return text;
  return text.slice(0, MAX_BLOCK_CHARS) + `\n\n[This part was very long. The last ${(text.length - MAX_BLOCK_CHARS).toLocaleString('en-CA')} characters are not shown.]`;
}

function safeJson(v: unknown): string {
  if (v === undefined) return '';
  if (typeof v === 'string') return v;
  try {
    return JSON.stringify(v, null, 2);
  } catch {
    return String(v);
  }
}

/** Turns the many shapes of tool result content into plain text. */
export function contentToText(content: unknown): string {
  if (content == null) return '';
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (isObject(part)) {
          if (typeof part.text === 'string') return part.text;
          if (part.type === 'image') return '[Picture]';
          if (typeof part.title === 'string' && typeof part.url === 'string') return `${part.title}\n${part.url}`;
          return safeJson(part);
        }
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }
  if (isObject(content) && typeof content.text === 'string') return content.text;
  return safeJson(content);
}

/** Normalizes Anthropic-style message content (a string or a list of parts) into blocks. */
export function normalizeContent(content: unknown): Block[] {
  if (typeof content === 'string') {
    return content.trim() ? [{ kind: 'text', text: clip(content) }] : [];
  }
  if (!Array.isArray(content)) return [];
  const blocks: Block[] = [];
  for (const part of content) {
    if (typeof part === 'string') {
      if (part.trim()) blocks.push({ kind: 'text', text: clip(part) });
      continue;
    }
    if (!isObject(part)) continue;
    const type = str(part.type) ?? '';
    switch (type) {
      case 'text': {
        const t = str(part.text) ?? '';
        if (t.trim()) blocks.push({ kind: 'text', text: clip(t) });
        break;
      }
      case 'thinking': {
        const t = str(part.thinking) ?? str(part.text) ?? '';
        if (t.trim()) blocks.push({ kind: 'thinking', text: clip(t) });
        break;
      }
      case 'redacted_thinking':
        blocks.push({ kind: 'thinking', text: '(This thinking was hidden for safety reasons.)' });
        break;
      case 'tool_use':
      case 'server_tool_use':
        blocks.push({ kind: 'tool_use', toolName: str(part.name) ?? 'unknown tool', text: clip(safeJson(part.input)) });
        break;
      case 'tool_result':
      case 'web_search_tool_result':
      case 'web_fetch_tool_result':
        blocks.push({
          kind: 'tool_result',
          toolName: str(part.name),
          isError: part.is_error === true,
          text: clip(contentToText(part.content)),
        });
        break;
      case 'image':
        blocks.push({ kind: 'image', text: '[Picture]' });
        break;
      case 'document':
        blocks.push({ kind: 'attachment', text: '[Document]' });
        break;
      default:
        if (typeof part.text === 'string' && part.text.trim()) {
          blocks.push({ kind: 'text', text: clip(part.text) });
        } else if (type) {
          blocks.push({ kind: 'other', text: `[${type}]` });
        }
    }
  }
  return blocks;
}

export function firstUserText(messages: Message[]): string | undefined {
  for (const m of messages) {
    if (m.role !== 'user') continue;
    const b = m.blocks.find((x) => x.kind === 'text' && x.text.trim());
    if (b) return b.text;
  }
  return undefined;
}

export function makeTitle(text: string | undefined): string {
  if (!text) return 'Untitled conversation';
  const oneLine = text.replace(/<[^>]{1,40}>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!oneLine) return 'Untitled conversation';
  return oneLine.length > 80 ? oneLine.slice(0, 77).trimEnd() + '...' : oneLine;
}

export function buildSearchText(c: Pick<Conversation, 'title' | 'messages'>): string {
  const parts: string[] = [c.title];
  for (const m of c.messages) for (const b of m.blocks) parts.push(b.toolName ?? '', b.text);
  return parts.join('\n').toLowerCase();
}

/** Sorts newest first, using the last activity time. */
export function sortConversations(list: Conversation[]): Conversation[] {
  return list.sort((a, b) => (b.updatedAt ?? b.startedAt ?? '').localeCompare(a.updatedAt ?? a.startedAt ?? ''));
}
