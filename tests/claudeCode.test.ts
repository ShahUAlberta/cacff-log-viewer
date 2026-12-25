import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { conversationMatchCount, makeMatcher } from '../src/filters';
import { parseClaudeCodeText } from '../src/parsers';

const sample = readFileSync(new URL('../samples/claude-code-sample.jsonl', import.meta.url), 'utf8');

describe('Claude Code log parser', () => {
  it('reads the fake sample session', () => {
    const r = parseClaudeCodeText(sample, 'claude-code-sample.jsonl');
    expect(r.conversations).toHaveLength(1);
    const c = r.conversations[0];
    expect(c.title).toBe('Checking a suspicious bank text message');
    expect(c.source).toBe('claude-code');
    expect(c.project).toBe('/home/sample-user/notes');
    expect(c.startedAt).toBe('2026-11-28T15:02:10.000Z');
    expect(c.updatedAt).toBe('2026-11-30T09:13:03.000Z');
  });

  it('counts the broken line as skipped and keeps going', () => {
    const r = parseClaudeCodeText(sample);
    expect(r.skipped).toBe(1);
    expect(r.total).toBe(14);
    expect(r.conversations[0].messages.length).toBeGreaterThan(5);
  });

  it('joins streamed parts of one reply and keeps the latest token usage', () => {
    const c = parseClaudeCodeText(sample).conversations[0];
    const first = c.messages[1];
    expect(first.role).toBe('assistant');
    expect(first.blocks.map((b) => b.kind)).toEqual(['thinking', 'text']);
    expect(first.usage).toEqual({ input: 120, output: 64, cacheRead: 0, cacheWrite: 0 });
    expect(first.model).toBe('claude-sample-model');
  });

  it('reads tool use and tool results', () => {
    const c = parseClaudeCodeText(sample).conversations[0];
    const blocks = c.messages.flatMap((m) => m.blocks);
    const uses = blocks.filter((b) => b.kind === 'tool_use');
    expect(uses.map((b) => b.toolName)).toEqual(['Write', 'Bash']);
    expect(uses[1].text).toContain('scam-tips.txt');
    const results = blocks.filter((b) => b.kind === 'tool_result');
    expect(results).toHaveLength(2);
    expect(results[0].text).toContain('File created successfully');
  });

  it('finds words in messages and tool names, whatever the letter case', () => {
    const c = parseClaudeCodeText(sample).conversations[0];
    expect(conversationMatchCount(c, makeMatcher('CALL YOUR BANK'))).toBeGreaterThan(0);
    expect(conversationMatchCount(c, makeMatcher('bash'))).toBeGreaterThan(0);
    expect(conversationMatchCount(c, makeMatcher('no such words here'))).toBe(0);
  });

  it('splits several sessions in one file and falls back to the first message for a title', () => {
    const text = [
      JSON.stringify({ type: 'user', sessionId: 'a', uuid: '1', timestamp: '2026-01-01T00:00:00Z', message: { role: 'user', content: 'Hello from session A' } }),
      JSON.stringify({ type: 'user', sessionId: 'b', uuid: '2', timestamp: '2026-01-02T00:00:00Z', message: { role: 'user', content: 'Hello from session B' } }),
      JSON.stringify({ type: 'assistant', sessionId: 'b', uuid: '3', timestamp: '2026-01-02T00:00:01Z', message: { id: 'm1', role: 'assistant', content: [{ type: 'text', text: 'Hi B' }] } }),
    ].join('\n');
    const r = parseClaudeCodeText(text);
    expect(r.conversations.map((c) => c.title).sort()).toEqual(['Hello from session A', 'Hello from session B']);
    expect(r.skipped).toBe(0);
  });

  it('skips lines that are valid JSON but not log records', () => {
    const text = ['[1,2,3]', '"just a string"', '{"type":"user","sessionId":"x"}', ''].join('\n');
    const r = parseClaudeCodeText(text);
    expect(r.skipped).toBe(3);
    expect(r.conversations).toHaveLength(0);
  });

  it('handles Windows line endings and blank lines', () => {
    const line = JSON.stringify({ type: 'user', sessionId: 's', uuid: '1', message: { role: 'user', content: 'Hi' } });
    const r = parseClaudeCodeText(`\r\n${line}\r\n\r\n`);
    expect(r.conversations).toHaveLength(1);
    expect(r.total).toBe(1);
    expect(r.skipped).toBe(0);
  });

  it('treats meta messages as system notes and hides synthetic model names', () => {
    const text = [
      JSON.stringify({ type: 'user', isMeta: true, sessionId: 's', uuid: '1', message: { role: 'user', content: 'Caveat: local command' } }),
      JSON.stringify({ type: 'assistant', sessionId: 's', uuid: '2', message: { id: 'z', role: 'assistant', model: '<synthetic>', content: [{ type: 'text', text: 'No response requested.' }] } }),
    ].join('\n');
    const c = parseClaudeCodeText(text).conversations[0];
    expect(c.messages[0].role).toBe('system');
    expect(c.messages[1].model).toBeUndefined();
  });
});
