import { expect, it } from 'vitest';
import { Store } from '../../src/store';
import type { FileLike } from '../../src/types';

/**
 * Memory budget check.
 *
 * It builds a fake export of about 250 MB, shaped like a real one, and reads it the way the
 * browser does: as a stream of small pieces. The test fails if memory use goes over the budget.
 * The fake file is made piece by piece too, so it never sits in memory itself.
 *
 * Shape (from the real export measured in December 2026): about 1,250 conversations,
 * about 26 tool steps each, tool results near 39% of the bytes, and a second copy of each
 * result (structured_content) near 22%.
 */
const CONVERSATIONS = 1250;
const TARGET_BYTES = 250 * 1024 * 1024;
// Measured in December 2026: about 170 MB at the peak. The budget leaves room, and should only go down.
const PEAK_BUDGET_MB = 300;
const KEPT_BUDGET_MB = 250;

const filler = (n: number, seed: number) => {
  // Mixed words, so the text does not compress into one repeated letter in memory.
  const words = ['account', 'transfer', 'meeting', 'invoice', 'reminder', 'password', 'delivery', 'statement', 'calendar', 'receipt'];
  let out = '';
  for (let i = seed; out.length < n; i++) out += words[i % words.length] + ' ' + (i * 7919) % 100000 + ' ';
  return out.slice(0, n);
};

function fakeConversation(i: number): string {
  const content: unknown[] = [{ type: 'thinking', thinking: '', summaries: [{ summary: filler(200, i) }] }];
  for (let t = 0; t < 26; t++) {
    const id = `tool-${i}-${t}`;
    // A few results are very long, like real file reads and web pages.
    const size = t === 0 && i % 10 === 0 ? 120_000 : 3900;
    content.push({ type: 'tool_use', id, name: 'search_threads', input: { query: filler(60, t) }, integration_name: 'Gmail', message: 'Searching' });
    content.push({
      type: 'tool_result',
      tool_use_id: id,
      integration_name: 'Gmail',
      content: [{ type: 'text', text: filler(size, i + t) }],
      structured_content: { threads: [{ body: filler(Math.round(size * 0.56), i + t + 1) }] },
      display_content: { type: 'table', rows: [[filler(Math.round(size * 0.13), t)]] },
      meta: { a: 1 },
    });
  }
  content.push({ type: 'text', text: filler(3000, i) });
  return JSON.stringify({
    uuid: `mem-${i}`,
    name: `Fake conversation ${i}`,
    summary: filler(300, i),
    created_at: '2026-06-01T12:00:00Z',
    updated_at: '2026-06-01T12:05:00Z',
    chat_messages: [
      { uuid: `mem-${i}-1`, sender: 'human', text: filler(400, i), created_at: '2026-06-01T12:00:00Z' },
      { uuid: `mem-${i}-2`, sender: 'assistant', text: '', content, created_at: '2026-06-01T12:05:00Z' },
    ],
  });
}

/** A pretend file that makes its bytes on demand, 64 KB at a time, like a browser File. */
function fakeExport(onPiece: () => void): FileLike & { written: () => number } {
  const enc = new TextEncoder();
  let i = 0;
  let written = 0;
  let pending: Uint8Array | null = enc.encode('[');
  return {
    name: 'conversations.json',
    size: TARGET_BYTES,
    written: () => written,
    stream: () =>
      new ReadableStream<Uint8Array>({
        pull(controller) {
          if (!pending) {
            if (i >= CONVERSATIONS) {
              controller.close();
              return;
            }
            const text = fakeConversation(i);
            pending = enc.encode((i ? ',' : '') + text + (i === CONVERSATIONS - 1 ? ']' : ''));
            i++;
          }
          const piece = pending.subarray(0, 65536);
          pending = pending.length > 65536 ? pending.subarray(65536) : null;
          written += piece.length;
          onPiece();
          controller.enqueue(piece);
        },
      }),
  };
}

const mb = (n: number) => Math.round(n / 1024 / 1024);
const used = () => {
  const m = process.memoryUsage();
  return m.heapUsed + m.arrayBuffers;
};

it(`reads a large fake export within the memory budget`, async () => {
  const gc = (globalThis as { gc?: () => void }).gc;
  gc?.();
  const before = used();
  let peak = before;
  let pieces = 0;
  const file = fakeExport(() => {
    if (++pieces % 200 === 0) peak = Math.max(peak, used());
  });
  const store = new Store();
  const start = Date.now();
  const summary = await store.load([file]);
  const seconds = (Date.now() - start) / 1000;
  peak = Math.max(peak, used());
  gc?.();
  const kept = used() - before;

  console.log(
    `Memory check: file ${mb(file.written())} MB, ${summary.found} conversations, ${seconds.toFixed(1)} s, ` +
      `peak ${mb(peak - before)} MB, kept after reading ${mb(kept)} MB${gc ? '' : ' (no gc, kept number is rough)'}`,
  );

  expect(summary.found).toBe(CONVERSATIONS);
  expect(summary.warnings).toEqual([]);
  expect(file.written()).toBeGreaterThan(240 * 1024 * 1024);
  expect(mb(peak - before)).toBeLessThan(PEAK_BUDGET_MB);
  if (gc) expect(mb(kept)).toBeLessThan(KEPT_BUDGET_MB);
  // Searching must not build a second copy of the text.
  const hits = store.query({ query: 'statement' });
  expect(hits.length).toBe(CONVERSATIONS);
  gc?.();
  if (gc) expect(mb(used() - before)).toBeLessThan(KEPT_BUDGET_MB);
});
