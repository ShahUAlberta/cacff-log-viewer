import { fmt, k, t } from '../i18n';
import type { Block, Conversation, Message, WebSource } from '../types';
import { toolTarget } from './target';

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

/**
 * Longest tool result kept in memory. Tool results are the biggest part of a real export.
 * The rest can be read again from the file when the reader asks for it.
 */
export const TOOL_RESULT_CHARS = 20_000;

/**
 * Makes a fresh copy of the start of a long text.
 * A plain slice() can keep the whole long text alive in memory. This copy does not.
 */
function freshStart(text: string, chars: number): string {
  return new TextDecoder().decode(new TextEncoder().encode(text.slice(0, chars)));
}

function clip(text: string): string {
  if (text.length <= MAX_BLOCK_CHARS) return text;
  return freshStart(text, MAX_BLOCK_CHARS) + `\n\n${t('[This part was very long. The last {n} characters are not shown.]', { n: fmt(text.length - MAX_BLOCK_CHARS) })}`;
}

/** Shortens a tool result to the given length and records how much was left out. */
function clipResult(block: Block, cap: number): Block {
  if (block.text.length > cap) {
    block.cut = block.text.length - cap;
    block.text = freshStart(block.text, cap);
  }
  return block;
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
          if (part.type === 'image') return t('[Picture]');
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
export function normalizeContent(content: unknown, toolCap = TOOL_RESULT_CHARS): Block[] {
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
        if (!t.trim()) break;
        const block: Block = { kind: 'text', text: clip(t) };
        const sources = webSources(part.citations);
        if (sources.length) block.sources = sources;
        blocks.push(block);
        break;
      }
      case 'thinking': {
        const t = str(part.thinking) ?? str(part.text) ?? '';
        if (t.trim()) {
          blocks.push({ kind: 'thinking', text: clip(t) });
          break;
        }
        // Newer exports hide the full thinking and keep short summaries instead.
        const summary = thinkingSummary(part.summaries);
        if (summary) blocks.push({ kind: 'thinking', text: clip(summary), isSummary: true });
        break;
      }
      case 'redacted_thinking':
        blocks.push({ kind: 'thinking', text: t('(This thinking was hidden for safety reasons.)') });
        break;
      case 'tool_use':
      case 'server_tool_use':
        blocks.push(
          withToolDetails(
            { kind: 'tool_use', toolName: str(part.name) ?? 'unknown tool', text: clip(safeJson(part.input)) },
            str(part.id),
            part,
          ),
        );
        break;
      case 'tool_result':
      case 'web_search_tool_result':
      case 'web_fetch_tool_result':
        // Only the readable content is kept. Large extra copies of the same result
        // (structured_content, display_content, meta) are left behind on purpose.
        blocks.push(
          clipResult(
            withToolDetails(
              { kind: 'tool_result', toolName: str(part.name), isError: part.is_error === true, text: clip(contentToText(part.content)) },
              str(part.tool_use_id),
              part,
            ),
            toolCap,
          ),
        );
        break;
      case 'image':
        blocks.push({ kind: 'image', text: t('[Picture]') });
        break;
      case 'document':
        blocks.push({ kind: 'attachment', text: t('[Document]') });
        break;
      case 'injected_prompt_block': {
        const t = str(part.prompt) ?? str(part.text) ?? '';
        if (t.trim()) blocks.push({ kind: 'notice', text: clip(t) });
        break;
      }
      case 'token_budget':
        // Internal bookkeeping. Nothing a reader needs to see.
        break;
      default:
        if (typeof part.text === 'string' && part.text.trim()) {
          blocks.push({ kind: 'text', text: clip(part.text) });
        } else if (type && !blocks.some((b) => b.kind === 'other' && b.text === t(UNKNOWN_PART_NOTE))) {
          // One friendly note per message, not the raw type name.
          blocks.push({ kind: 'other', text: t(UNKNOWN_PART_NOTE) });
        }
    }
  }
  return blocks;
}

export const UNKNOWN_PART_NOTE = k('[Part of this message is a kind this viewer cannot show yet.]');

function thinkingSummary(summaries: unknown): string {
  if (!Array.isArray(summaries)) return '';
  return summaries
    .map((s) => (isObject(s) ? (str(s.summary) ?? '') : typeof s === 'string' ? s : ''))
    .map((s) => s.trim())
    .filter(Boolean)
    .join('\n\n');
}

function withToolDetails(block: Block, toolUseId: string | undefined, part: Record<string, unknown>): Block {
  if (toolUseId) block.toolUseId = toolUseId;
  const app = str(part.integration_name)?.trim();
  if (app) block.appName = app;
  const status = str(part.message)?.trim();
  if (status) block.statusText = status.length > 300 ? status.slice(0, 297) + '...' : status;
  const ms = Date.parse(str(part.stop_timestamp) ?? '') - Date.parse(str(part.start_timestamp) ?? '');
  if (Number.isFinite(ms) && ms >= 0) block.durationMs = ms;
  if (block.kind === 'tool_use') {
    const target = toolTarget(block.toolName, part.input, block.appName);
    if (target) block.target = target;
  }
  return block;
}

/** The web pages a reply cites, without repeats. Only http and https addresses are kept. */
function webSources(citations: unknown): WebSource[] {
  if (!Array.isArray(citations)) return [];
  const seen = new Set<string>();
  const out: WebSource[] = [];
  for (const c of citations) {
    if (!isObject(c)) continue;
    const details = isObject(c.details) ? c.details : c;
    const url = str(details.url) ?? str(c.url);
    if (!url || !/^https?:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);
    const title = (str(details.title) ?? str(c.title))?.trim();
    out.push(title ? { url: url.slice(0, 500), title: title.slice(0, 200) } : { url: url.slice(0, 500) });
    if (out.length >= 50) break;
  }
  return out;
}

/** Shortens long text for a block the same way everywhere. */
export function clipText(text: string): string {
  return clip(text);
}

/**
 * Gives every tool result the name of the tool call that caused it.
 * Results are linked to calls by id, so a result can be named even when it sits in a later message.
 */
export function linkToolResults(messages: Message[]): void {
  const calls = new Map<string, Block>();
  for (const m of messages) {
    for (const b of m.blocks) {
      if (!b.toolUseId) continue;
      if (b.kind === 'tool_use') calls.set(b.toolUseId, b);
      else if (b.kind === 'tool_result') {
        const call = calls.get(b.toolUseId);
        if (!call) continue;
        if (!b.toolName) b.toolName = call.toolName;
        if (!b.appName) b.appName = call.appName;
      }
    }
  }
}

/** The first sentence of a summary, with headings and bold marks removed. Used as a title. */
export function firstSentence(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const lines = text
    .split('\n')
    .map((l) => l.replace(/[*_`]/g, '').trim())
    .filter((l) => l && !l.startsWith('#'));
  // Skip a short label line such as "Conversation overview" when real text follows it.
  const isLabel = (l: string) => l.length < 40 && !/[.!?]$/.test(l);
  const first = lines.find((l, i) => !isLabel(l) || i === lines.length - 1);
  if (!first) return undefined;
  const m = /^(.+?[.!?])(\s|$)/.exec(first);
  return (m ? m[1] : first).trim() || undefined;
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
  if (!text) return t('Untitled conversation');
  const oneLine = text.replace(/<[^>]{1,40}>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!oneLine) return t('Untitled conversation');
  return oneLine.length > 80 ? oneLine.slice(0, 77).trimEnd() + '...' : oneLine;
}

/** Sorts newest first, using the last activity time. */
export function sortConversations(list: Conversation[]): Conversation[] {
  return list.sort((a, b) => (b.updatedAt ?? b.startedAt ?? '').localeCompare(a.updatedAt ?? a.startedAt ?? ''));
}
