import { readFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { mergeResults, parseBytes } from '../src/parsers';

const jsonl = readFileSync(new URL('../samples/claude-code-sample.jsonl', import.meta.url));
const convJson = readFileSync(new URL('../samples/claude-ai-conversations.json', import.meta.url));
const zipFile = readFileSync(new URL('../samples/claude-ai-export-sample.zip', import.meta.url));

describe('file type detection', () => {
  it('reads a .jsonl file and reports progress', () => {
    const seen: number[] = [];
    const r = parseBytes('a.jsonl', new Uint8Array(jsonl), (f) => seen.push(f));
    expect(r.conversations).toHaveLength(1);
    expect(seen.at(-1)).toBe(1);
  });

  it('reads conversations.json', () => {
    const r = parseBytes('conversations.json', new Uint8Array(convJson));
    expect(r.conversations).toHaveLength(2);
  });

  it('reads the sample export ZIP', () => {
    const r = parseBytes('export.zip', new Uint8Array(zipFile));
    expect(r.conversations).toHaveLength(2);
    expect(r.files).toEqual(['export.zip']);
  });

  it('finds conversations.json inside a sub-folder of a ZIP', () => {
    const zip = zipSync({ 'data-2026/conversations.json': new Uint8Array(convJson), 'data-2026/users.json': strToU8('[]') });
    expect(parseBytes('x.zip', zip).conversations).toHaveLength(2);
  });

  it('explains when a ZIP has nothing to read', () => {
    const zip = zipSync({ 'photo.txt': strToU8('hi') });
    const r = parseBytes('x.zip', zip);
    expect(r.conversations).toHaveLength(0);
    expect(r.warnings[0]).toMatch(/does not contain/);
  });

  it('explains when a ZIP is damaged', () => {
    const bad = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5, 6]);
    const r = parseBytes('bad.zip', bad);
    expect(r.warnings[0]).toMatch(/could not be opened/);
  });

  it('reports a cut-off conversations.json instead of crashing', () => {
    const r = parseBytes('conversations.json', new Uint8Array(convJson.subarray(0, 200)));
    expect(r.conversations).toHaveLength(0);
    expect(r.skipped).toBe(1);
    expect(r.warnings[0]).toMatch(/could not be read/);
  });

  it('warns about empty files', () => {
    expect(parseBytes('empty.jsonl', new Uint8Array()).warnings[0]).toMatch(/empty/);
  });

  it('merges files and drops duplicate conversations', () => {
    const a = parseBytes('a.jsonl', new Uint8Array(jsonl));
    const b = parseBytes('b.jsonl', new Uint8Array(jsonl));
    const c = parseBytes('conversations.json', new Uint8Array(convJson));
    const m = mergeResults([a, b, c]);
    expect(m.conversations).toHaveLength(3);
    expect(m.skipped).toBe(2);
    expect(m.files).toEqual(['a.jsonl', 'b.jsonl', 'conversations.json']);
    // Newest first.
    expect(m.conversations[0].id).toBe('ai:sample-conv-0002');
  });

  it('handles a large generated log quickly', () => {
    const lines: string[] = [];
    for (let i = 0; i < 50_000; i++) {
      lines.push(JSON.stringify({ type: i % 2 ? 'assistant' : 'user', sessionId: 'big', uuid: `u${i}`, timestamp: '2026-06-01T12:00:00Z', message: { id: `m${i}`, role: i % 2 ? 'assistant' : 'user', content: `Fake message number ${i}` } }));
      if (i % 10_000 === 0) lines.push('{broken');
    }
    const r = parseBytes('big.jsonl', strToU8(lines.join('\n')));
    expect(r.conversations[0].messages).toHaveLength(50_000);
    expect(r.skipped).toBe(5);
  });
});
