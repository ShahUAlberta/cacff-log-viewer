import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ALL_TYPES, conversationMatches, countMatches, visibleBlocks } from '../src/filters';
import { conversationToMarkdown } from '../src/markdown';
import { safeFileName } from '../src/ui/dom';
import { mergeResults, parseBytes } from '../src/parsers';
import { computeStats, fillDays } from '../src/stats';

const all = mergeResults([
  parseBytes('a.jsonl', new Uint8Array(readFileSync(new URL('../samples/claude-code-sample.jsonl', import.meta.url)))),
  parseBytes('conversations.json', new Uint8Array(readFileSync(new URL('../samples/claude-ai-conversations.json', import.meta.url)))),
]).conversations;

describe('summary numbers', () => {
  it('counts conversations, messages, tools and tokens', () => {
    const s = computeStats(all);
    expect(s.conversations).toBe(4);
    expect(s.toolCalls).toBe(4);
    expect(s.emptyReplies).toBe(1);
    expect(s.tools).toEqual([
      { name: 'Bash', count: 1 },
      { name: 'search_threads', count: 1 },
      { name: 'web_search', count: 1 },
      { name: 'Write', count: 1 },
    ]);
    expect(s.hasTokens).toBe(true);
    expect(s.tokens.output).toBe(64 + 90 + 40 + 30 + 12);
    expect(s.tokens.cacheRead).toBe(200 + 300 + 420 + 500);
    expect(s.firstDay).toBe('2026-11-28');
    expect(s.lastDay).toBe('2026-12-03');
  });

  it('respects a date range', () => {
    const s = computeStats(all, '2026-12-01', '2026-12-01');
    expect(s.conversations).toBe(1);
    expect(s.perDay).toEqual([{ day: '2026-12-01', count: 4 }]);
  });

  it('fills empty days for the chart', () => {
    const filled = fillDays([{ day: '2026-11-28', count: 2 }, { day: '2026-12-01', count: 1 }]);
    expect(filled.map((d) => d.day)).toEqual(['2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01']);
    expect(filled[1].count).toBe(0);
  });
});

describe('search and filters', () => {
  it('matches words in any message', () => {
    const f = { query: 'GIFT CARDS', types: ALL_TYPES };
    expect(all.filter((c) => conversationMatches(c, f))).toHaveLength(1);
    expect(countMatches('Gift cards, gift CARDS', 'gift cards')).toBe(2);
  });

  it('hides thinking and tools when asked', () => {
    const c = all.find((x) => x.source === 'claude-code')!;
    const f = { query: '', types: { ...ALL_TYPES, thinking: false, tools: false } };
    const kinds = c.messages.flatMap((m) => visibleBlocks(m, f)).map((b) => b.kind);
    expect(kinds).not.toContain('thinking');
    expect(kinds).not.toContain('tool_use');
    expect(kinds).toContain('text');
  });
});

describe('Markdown export', () => {
  it('writes a readable document', () => {
    const c = all.find((x) => x.source === 'claude-code')!;
    const md = conversationToMarkdown(c, { includeThinking: true, includeTools: true });
    expect(md).toMatch(/^# Checking a suspicious bank text message/);
    expect(md).toContain('## You');
    expect(md).toContain('## Claude');
    expect(md).toContain("**Claude's thinking:**");
    expect(md).toContain('**Claude used a tool: Write**');
  });

  it('can leave out thinking and tools', () => {
    const c = all.find((x) => x.source === 'claude-code')!;
    const md = conversationToMarkdown(c, { includeThinking: false, includeTools: false });
    expect(md).not.toContain('thinking');
    expect(md).not.toContain('Tool result');
  });

  it('uses a fence longer than backticks inside the text', () => {
    const c = structuredClone(all[0]);
    c.messages = [{ id: 'x', role: 'assistant', blocks: [{ kind: 'tool_result', text: 'has ``` inside' }] }];
    const md = conversationToMarkdown(c, { includeThinking: true, includeTools: true });
    expect(md).toContain('````\nhas ``` inside\n````');
  });

  it('makes safe file names', () => {
    const c = { ...all[0], title: 'Is this "real"? / café: yes!' };
    expect(safeFileName(c.title, 'md')).toBe('Is this real cafe yes.md');
  });
});
