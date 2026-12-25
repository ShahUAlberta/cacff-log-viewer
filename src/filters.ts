import type { Block, Conversation, Message } from './types';

export interface TypeFilter {
  user: boolean;
  assistant: boolean;
  thinking: boolean;
  tools: boolean;
  system: boolean;
}

export interface Filters {
  query: string;
  /** Inclusive start date as YYYY-MM-DD, in local time. */
  from?: string;
  /** Inclusive end date as YYYY-MM-DD, in local time. */
  to?: string;
  types: TypeFilter;
}

export const ALL_TYPES: TypeFilter = { user: true, assistant: true, thinking: true, tools: true, system: true };

/** Local calendar date (YYYY-MM-DD) for a timestamp, or undefined if it cannot be read. */
export function localDateKey(iso: string | undefined): string | undefined {
  if (!iso) return undefined;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return undefined;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function inDateRange(iso: string | undefined, from?: string, to?: string): boolean {
  if (!from && !to) return true;
  const key = localDateKey(iso);
  if (!key) return false;
  if (from && key < from) return false;
  if (to && key > to) return false;
  return true;
}

export function blockVisible(m: Message, b: Block, t: TypeFilter): boolean {
  if (b.kind === 'thinking') return t.thinking;
  if (b.kind === 'tool_use' || b.kind === 'tool_result') return t.tools;
  if (b.kind === 'notice') return t.system;
  if (m.role === 'system') return t.system;
  if (m.role === 'user') return t.user;
  return t.assistant;
}

export function visibleBlocks(m: Message, f: Filters): Block[] {
  if ((f.from || f.to) && m.timestamp && !inDateRange(m.timestamp, f.from, f.to)) return [];
  return m.blocks.filter((b) => blockVisible(m, b, f.types));
}

export function conversationInRange(c: Conversation, from?: string, to?: string): boolean {
  if (!from && !to) return true;
  const stamped = c.messages.filter((m) => m.timestamp);
  if (stamped.length === 0) return inDateRange(c.startedAt, from, to);
  return stamped.some((m) => inDateRange(m.timestamp, from, to));
}

export function normalizeQuery(q: string): string {
  return q.trim().toLowerCase();
}

/**
 * Counts how often the search words appear in a piece of text, ignoring upper and lower case.
 * It searches the text as it is, so no second lower-case copy of every conversation is kept in memory.
 */
export function makeMatcher(query: string): (text: string | undefined) => number {
  const q = normalizeQuery(query);
  if (!q) return () => 0;
  const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  return (text) => {
    if (!text) return 0;
    let n = 0;
    re.lastIndex = 0;
    while (re.exec(text)) n++;
    return n;
  };
}

/** Number of matches in a conversation: its title, summary, tool and app names, and every part of every message. */
export function conversationMatchCount(c: Conversation, count: (text: string | undefined) => number): number {
  let n = count(c.title) + count(c.summary);
  for (const m of c.messages) for (const b of m.blocks) n += count(b.toolName) + count(b.appName) + count(b.text);
  return n;
}

export function conversationMatches(c: Conversation, f: Filters): boolean {
  if (normalizeQuery(f.query) && conversationMatchCount(c, makeMatcher(f.query)) === 0) return false;
  return conversationInRange(c, f.from, f.to);
}

export function countMatches(text: string, q: string): number {
  if (!q) return 0;
  const lower = text.toLowerCase();
  let n = 0;
  let i = lower.indexOf(q);
  while (i !== -1) {
    n++;
    i = lower.indexOf(q, i + q.length);
  }
  return n;
}
