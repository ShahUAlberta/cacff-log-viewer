import { conversationInRange, inDateRange, localDateKey } from './filters';
import type { Conversation } from './types';

export interface Stats {
  conversations: number;
  messages: number;
  userMessages: number;
  assistantMessages: number;
  toolCalls: number;
  tools: { name: string; count: number }[];
  /** Connected apps Claude used, such as Gmail. */
  apps: { name: string; count: number }[];
  perDay: { day: string; count: number }[];
  tokens: { input: number; output: number; cacheRead: number; cacheWrite: number };
  hasTokens: boolean;
  models: { name: string; count: number }[];
  /** Replies that were stopped or empty in the export. */
  emptyReplies: number;
  firstDay?: string;
  lastDay?: string;
}

function sortedCounts(map: Map<string, number>) {
  return [...map.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** Adds up the numbers shown on the Summary page. */
export function computeStats(list: Conversation[], from?: string, to?: string): Stats {
  const days = new Map<string, number>();
  const tools = new Map<string, number>();
  const models = new Map<string, number>();
  const apps = new Map<string, number>();
  const s: Stats = {
    conversations: 0,
    messages: 0,
    userMessages: 0,
    assistantMessages: 0,
    toolCalls: 0,
    tools: [],
    apps: [],
    perDay: [],
    tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    hasTokens: false,
    models: [],
    emptyReplies: 0,
  };
  for (const c of list) {
    if (!conversationInRange(c, from, to)) continue;
    s.conversations++;
    s.emptyReplies += c.emptyMessages ?? 0;
    for (const m of c.messages) {
      // An earlier version of an edited message is not counted.
      if (m.earlier) continue;
      if ((from || to) && m.timestamp && !inDateRange(m.timestamp, from, to)) continue;
      const toolUses = m.blocks.filter((b) => b.kind === 'tool_use');
      for (const b of toolUses) if (b.appName) apps.set(b.appName, (apps.get(b.appName) ?? 0) + 1);
      for (const b of toolUses) tools.set(b.toolName ?? 'unknown tool', (tools.get(b.toolName ?? 'unknown tool') ?? 0) + 1);
      s.toolCalls += toolUses.length;
      if (m.usage) {
        s.hasTokens = true;
        s.tokens.input += m.usage.input;
        s.tokens.output += m.usage.output;
        s.tokens.cacheRead += m.usage.cacheRead;
        s.tokens.cacheWrite += m.usage.cacheWrite;
      }
      if (m.model) models.set(m.model, (models.get(m.model) ?? 0) + 1);
      // Only count real chat messages, not messages that only carry tool results.
      const isChat = m.blocks.some((b) => b.kind === 'text' || b.kind === 'image' || b.kind === 'attachment');
      if (!isChat || m.role === 'system') continue;
      s.messages++;
      if (m.role === 'user') s.userMessages++;
      else s.assistantMessages++;
      const day = localDateKey(m.timestamp);
      if (day) days.set(day, (days.get(day) ?? 0) + 1);
    }
  }
  s.tools = sortedCounts(tools);
  s.models = sortedCounts(models);
  s.apps = sortedCounts(apps);
  s.perDay = [...days.entries()].map(([day, count]) => ({ day, count })).sort((a, b) => a.day.localeCompare(b.day));
  s.firstDay = s.perDay[0]?.day;
  s.lastDay = s.perDay[s.perDay.length - 1]?.day;
  return s;
}

/** Fills in days with no messages so the chart shows gaps honestly. */
export function fillDays(perDay: { day: string; count: number }[]): { day: string; count: number }[] {
  if (perDay.length < 2) return perDay;
  const map = new Map(perDay.map((d) => [d.day, d.count]));
  const out: { day: string; count: number }[] = [];
  const [y, m, d] = perDay[0].day.split('-').map(Number);
  const cur = new Date(y, m - 1, d);
  const last = perDay[perDay.length - 1].day;
  for (let guard = 0; guard < 5000; guard++) {
    const key = localDateKey(cur.toISOString()) ?? '';
    out.push({ day: key, count: map.get(key) ?? 0 });
    if (key >= last) break;
    cur.setDate(cur.getDate() + 1);
  }
  return out;
}
