import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { makeMatcher } from '../src/filters';
import { parseBytes, parseFile } from '../src/parsers';
import { TOOL_RESULT_CHARS } from '../src/parsers/content';
import { Store } from '../src/store';
import * as fx from './fixtures/exportParts';

const sampleJson = new Uint8Array(readFileSync(new URL('../samples/claude-ai-conversations.json', import.meta.url)));
const sampleJsonl = new Uint8Array(readFileSync(new URL('../samples/claude-code-sample.jsonl', import.meta.url)));
const sampleZip = new Uint8Array(readFileSync(new URL('../samples/claude-ai-export-sample.zip', import.meta.url)));
const json = (v: unknown) => strToU8(JSON.stringify(v));
const file = (name: string, bytes: Uint8Array) => new File([bytes as Uint8Array<ArrayBuffer>], name);

/** A fake conversation with one long tool result, the kind that fills real exports. */
function longToolConversation(id: string, resultChars: number) {
  return {
    uuid: id,
    name: `Long tool chat ${id}`,
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:01:00Z',
    chat_messages: [
      { uuid: `${id}-1`, sender: 'human', text: 'Search my files', created_at: '2026-12-01T10:00:00Z' },
      {
        uuid: `${id}-2`,
        sender: 'assistant',
        created_at: '2026-12-01T10:01:00Z',
        content: [
          { type: 'tool_use', id: `${id}-t`, name: 'search', input: { q: 'files' } },
          { type: 'tool_result', tool_use_id: `${id}-t`, content: [{ type: 'text', text: 'START ' + 'x'.repeat(resultChars) + ' ENDMARK' }], structured_content: { copy: 'y'.repeat(1000) } },
          { type: 'text', text: 'Here is what I found.' },
        ],
      },
    ],
  };
}

describe('reading in small pieces', () => {
  it('gives the same result whatever the size of the pieces', () => {
    const inputs: [string, Uint8Array][] = [
      ['conversations.json', sampleJson],
      ['session.jsonl', sampleJsonl],
      ['export.zip', sampleZip],
    ];
    for (const [name, bytes] of inputs) {
      const whole = parseBytes(name, bytes);
      for (const size of [1, 7, 64, 4096]) {
        expect(parseBytes(name, bytes, undefined, {}, size), `${name} in pieces of ${size}`).toEqual(whole);
      }
    }
  });

  it('handles brackets, quotes and accents inside text that is split across pieces', () => {
    const tricky = [{ uuid: 't', name: 'Tricky', chat_messages: [{ sender: 'human', text: 'A "quote", a \\ slash, ]} brackets [{ and café ☕ 日本語' }] }];
    for (const size of [1, 2, 3, 5]) {
      const r = parseBytes('conversations.json', json(tricky), undefined, {}, size);
      expect(r.conversations[0].messages[0].blocks[0].text).toBe('A "quote", a \\ slash, ]} brackets [{ and café ☕ 日本語');
    }
  });

  it('reads a File from disk without holding it whole', async () => {
    const seen: number[] = [];
    const r = await parseFile(file('export.zip', sampleZip), (f) => seen.push(f));
    expect(r.conversations).toHaveLength(3);
    expect(seen.at(-1)).toBe(1);
  });

  it('keeps the conversations that were read before a file was cut off', () => {
    const data = json([fx.conversationsPart('a')[0], fx.conversationsPart('b')[0], fx.conversationsPart('c')[0]]);
    const r = parseBytes('conversations.json', data.subarray(0, data.length - 40));
    expect(r.conversations.map((c) => c.id)).toEqual(['ai:fake-conv-a', 'ai:fake-conv-b']);
    expect(r.warnings[0]).toMatch(/could not be read to the end/);
  });

  it('skips one conversation that is nested too deeply and keeps the others', () => {
    const deep = `{"uuid":"deep","chat_messages":[{"content":${'['.repeat(80)}${']'.repeat(80)}}]}`;
    const text = `[${JSON.stringify(fx.conversationsPart('a')[0])},${deep},${JSON.stringify(fx.conversationsPart('b')[0])}]`;
    const r = parseBytes('conversations.json', strToU8(text));
    expect(r.conversations).toHaveLength(2);
    expect(r.skipped).toBe(1);
    expect(r.warnings[0]).toMatch(/unusual way/);
  });

  it('reads a zip that was written as a stream (sizes stored after each file)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cacff-'));
    const out = join(dir, 'stream.zip');
    const script = [
      'import io, sys, zipfile',
      'class NoSeek(io.RawIOBase):',
      '    def __init__(self, f): self.f = f',
      '    def writable(self): return True',
      '    def write(self, b): return self.f.write(b)',
      'with open(sys.argv[1], "wb") as f:',
      '    z = zipfile.ZipFile(NoSeek(f), "w", zipfile.ZIP_DEFLATED)',
      '    with z.open("conversations.json", "w") as e: e.write(sys.stdin.buffer.read())',
      '    z.close()',
    ].join('\n');
    try {
      execFileSync('python3', ['-c', script, out], { input: sampleJson });
    } catch {
      return; // Python is not on this machine. The other zip tests still run.
    }
    expect(parseBytes('stream.zip', new Uint8Array(readFileSync(out))).conversations).toHaveLength(3);
  });

  it('says so when a zip stops in the middle of a file', () => {
    const zip = zipSync({ 'conversations.json': sampleJson });
    const r = parseBytes('cut.zip', zip.subarray(0, Math.floor(zip.length / 2)));
    expect(r.warnings.join(' ')).toMatch(/could not be read to the end/);
  });
});

describe('long tool results', () => {
  const conv = longToolConversation('long', 100_000);
  const bytes = json([fx.conversationsPart('a')[0], conv]);

  it('are shortened in memory, with a note of how much was left out', () => {
    const c = parseBytes('conversations.json', bytes).conversations.find((x) => x.id === 'ai:long')!;
    const result = c.messages[1].blocks[1];
    expect(result.text).toHaveLength(TOOL_RESULT_CHARS);
    expect(result.cut).toBe('START '.length + 100_000 + ' ENDMARK'.length - TOOL_RESULT_CHARS);
    expect(result.text.startsWith('START x')).toBe(true);
  });

  it('can be read again in full, from a plain file or from inside a zip', async () => {
    for (const f of [file('conversations.json', bytes), file('conversations-000.zip', zipSync({ 'conversations.json': bytes }))]) {
      const store = new Store();
      await store.load([f]);
      expect(store.get('ai:long')!.messages[1].blocks[1].cut).toBeGreaterThan(0);
      const full = (await store.getFull('ai:long'))!;
      expect(full.messages[1].blocks[1].cut).toBeUndefined();
      expect(full.messages[1].blocks[1].text.endsWith(' ENDMARK')).toBe(true);
      // The copy kept in memory is still the short one.
      expect(store.get('ai:long')!.messages[1].blocks[1].text).toHaveLength(TOOL_RESULT_CHARS);
    }
  });

  it('can be read again in full from a Claude Code log', async () => {
    const lines = [
      { type: 'assistant', sessionId: 's1', uuid: 'a', timestamp: '2026-12-01T10:00:00Z', message: { id: 'm1', role: 'assistant', content: [{ type: 'tool_use', id: 'tu1', name: 'Read', input: { file_path: 'big.txt' } }] } },
      { type: 'user', sessionId: 's1', uuid: 'b', timestamp: '2026-12-01T10:00:01Z', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu1', content: 'z'.repeat(50_000) + 'ENDMARK' }] } },
      { type: 'user', sessionId: 's2', uuid: 'c', timestamp: '2026-12-01T11:00:00Z', message: { role: 'user', content: 'Another session' } },
    ];
    const store = new Store();
    await store.load([file('log.jsonl', strToU8(lines.map((l) => JSON.stringify(l)).join('\n')))]);
    expect(store.get('cc:s1')!.messages[1].blocks[0].cut).toBe(50_007 - TOOL_RESULT_CHARS);
    const full = (await store.getFull('cc:s1'))!;
    expect(full.messages[1].blocks[0].text.endsWith('ENDMARK')).toBe(true);
    expect(full.messages).toHaveLength(2);
  });
});

describe('the store in the worker', () => {
  it('gives the page a light list, and one conversation at a time', async () => {
    const store = new Store();
    const summary = await store.load([file('conversations.json', sampleJson), file('a.jsonl', sampleJsonl)]);
    expect(summary.found).toBe(4);
    expect(summary.index).toHaveLength(4);
    expect(summary.index[0]).toEqual({ id: 'ai:sample-conv-0002', title: 'How do I make a strong password I can remember?', source: 'claude-ai', fileName: 'conversations.json', startedAt: '2026-12-03T14:00:00.000000Z', updatedAt: '2026-12-03T14:01:00.000000Z', messageCount: 2 });
    expect(JSON.stringify(summary)).not.toContain('gift cards');
    expect(store.get('ai:sample-conv-0001')!.messages).toHaveLength(4);
  });

  it('searches without regard to letter case and counts the matches', async () => {
    const store = new Store();
    await store.load([file('conversations.json', sampleJson), file('a.jsonl', sampleJsonl)]);
    expect(store.query({ query: '' })).toHaveLength(4);
    expect(store.query({ query: 'GIFT CARDS' })).toEqual([{ id: 'ai:sample-conv-0001', matches: 2 }]);
    expect(store.query({ query: 'gmail' }).map((h) => h.id)).toEqual(['ai:sample-conv-0003']);
    expect(store.query({ query: '', from: '2026-12-02', to: '2026-12-02' }).map((h) => h.id)).toEqual(['ai:sample-conv-0003']);
    expect(store.query({ query: 'a.b' })).toEqual([]); // A dot is a dot, not "any letter".
    expect(makeMatcher('(')('a ( b ( c')).toBe(2);
  });

  it('adds new files to what is open, and forgets everything on clear', async () => {
    const store = new Store();
    await store.load([file('conversations.json', sampleJson)]);
    const again = await store.load([file('conversations.json', sampleJson), file('a.jsonl', sampleJsonl)]);
    expect(again.index).toHaveLength(4);
    expect(store.stats().conversations).toBe(4);
    store.clear();
    expect(store.index()).toEqual([]);
    expect(store.get('ai:sample-conv-0001')).toBeUndefined();
    expect(store.stats().conversations).toBe(0);
  });
});
