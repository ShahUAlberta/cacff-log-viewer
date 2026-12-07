import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseClaudeAiData } from '../src/parsers';

const data: unknown = JSON.parse(readFileSync(new URL('../samples/claude-ai-conversations.json', import.meta.url), 'utf8'));

describe('claude.ai export parser', () => {
  it('reads every fake conversation', () => {
    const r = parseClaudeAiData(data);
    expect(r.conversations).toHaveLength(2);
    expect(r.skipped).toBe(0);
    expect(r.total).toBe(2);
  });

  it('uses the content list when present, including thinking and tools', () => {
    const c = parseClaudeAiData(data).conversations.find((x) => x.id === 'ai:sample-conv-0001')!;
    expect(c.title).toBe('Is this grandparent phone call real?');
    expect(c.messages).toHaveLength(4);
    expect(c.messages[0].role).toBe('user');
    expect(c.messages[1].blocks.map((b) => b.kind)).toEqual(['thinking', 'text']);
    expect(c.messages[3].blocks.map((b) => b.kind)).toEqual(['tool_use', 'tool_result', 'text']);
    expect(c.messages[3].blocks[1].text).toContain('Canadian Anti-Fraud Centre');
  });

  it('falls back to plain text and lists attachments', () => {
    const c = parseClaudeAiData(data).conversations.find((x) => x.id === 'ai:sample-conv-0001')!;
    const m = c.messages[2];
    expect(m.blocks[0]).toEqual({ kind: 'text', text: 'Who can I report it to?' });
    expect(m.blocks[1].text).toBe('[Attached file: call-notes.txt]');
  });

  it('makes a title from the first message when the name is empty', () => {
    const c = parseClaudeAiData(data).conversations.find((x) => x.id === 'ai:sample-conv-0002')!;
    expect(c.title).toBe('How do I make a strong password I can remember?');
  });

  it('skips broken conversations and counts them', () => {
    const r = parseClaudeAiData([null, { name: 'no messages' }, { uuid: 'ok', chat_messages: [] }]);
    expect(r.skipped).toBe(2);
    expect(r.conversations).toHaveLength(1);
  });

  it('warns when the file is not an export', () => {
    const r = parseClaudeAiData({ hello: 'world' });
    expect(r.conversations).toHaveLength(0);
    expect(r.warnings[0]).toMatch(/does not look like/);
  });
});
