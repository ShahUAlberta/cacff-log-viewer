/**
 * Reads files in small pieces, so a very large export never has to sit in memory all at once.
 *
 * Every reader here is a "sink": bytes are pushed in as they arrive, and finish() returns the result.
 *   FilePipeline  looks at the first bytes and picks ZipSink or SniffSink
 *   ZipSink       unzips piece by piece and gives each file inside to its own SniffSink
 *   SniffSink     looks at the name and first character and picks one of the three below
 *   ArraySink     reads a JSON list one item at a time (conversations.json)
 *   LineSink      reads JSON Lines one line at a time (Claude Code logs)
 *   BufferSink    holds a small JSON object file whole (the other export parts)
 */
import { Unzip, UnzipInflate, type UnzipFile } from 'fflate';
import { MAX_ITEM_BYTES, MAX_JSON_DEPTH, MAX_UNZIPPED_BYTES, MAX_ZIP_FILES, MAX_ZIP_RATIO, ZIP_RATIO_MIN_BYTES, jsonTooDeep } from '../limits';
import type { ParseOptions, ParseResult, PartKind } from '../types';
import { t } from '../i18n';
import { emptyRecords, mergeRecords } from '../records';
import { ChatGptParser, isChatGptConversation } from './chatgpt';
import { ClaudeAiParser, parseClaudeAiData } from './claudeAi';
import { ClaudeCodeParser } from './claudeCode';
import { isObject, sortConversations } from './content';
import { findReader } from './registry';

export interface Sink {
  push(chunk: Uint8Array): void;
  finish(): ParseResult;
}

export function emptyResult(): ParseResult {
  return { conversations: [], skipped: 0, total: 0, files: [], warnings: [], parts: [], unknownFiles: 0 };
}

function warningResult(fileName: string, warning: string): ParseResult {
  const r = emptyResult();
  r.files.push(fileName);
  r.warnings.push(warning);
  return r;
}

export function mergeResults(results: ParseResult[]): ParseResult {
  const out = emptyResult();
  const seen = new Set<string>();
  const parts = new Map<PartKind, number>();
  let duplicates = 0;
  let records = emptyRecords();
  let hasRecords = false;
  for (const r of results) {
    if (r.records) {
      records = mergeRecords(records, r.records);
      hasRecords = true;
    }
    for (const c of r.conversations) {
      // The same conversation may be opened twice. Keep only the first copy.
      if (seen.has(c.id)) {
        duplicates++;
        continue;
      }
      seen.add(c.id);
      out.conversations.push(c);
    }
    out.skipped += r.skipped;
    out.total += r.total;
    out.files.push(...r.files);
    out.warnings.push(...r.warnings);
    out.unknownFiles = (out.unknownFiles ?? 0) + (r.unknownFiles ?? 0);
    for (const p of r.parts ?? []) parts.set(p.kind, (parts.get(p.kind) ?? 0) + p.count);
  }
  // Do not count the same conversation twice in the list of what was found.
  if (duplicates && parts.has('conversations')) {
    const ai = out.conversations.filter((c) => c.source === 'claude-ai').length;
    parts.set('conversations', Math.min(parts.get('conversations')!, ai));
  }
  if (duplicates && parts.has('claude-code')) {
    const cc = out.conversations.filter((c) => c.source === 'claude-code').length;
    parts.set('claude-code', Math.min(parts.get('claude-code')!, cc));
  }
  out.parts = [...parts.entries()].map(([kind, count]) => ({ kind, count }));
  if (hasRecords) out.records = records;
  sortConversations(out.conversations);
  return out;
}

const tooLarge = (name: string) => t('{name} is too large for this version to open on this device.', { name });
const unusual = (name: string) => t('{name}: part of this file is built in an unusual way and was skipped.', { name });
const cutOff = (name: string) => t('{name} could not be read to the end. It may be damaged or cut off. Try downloading your export again.', { name });

/** Sends parsed JSON to the reader that recognises it. */
function routeJson(data: unknown, fileName: string, insideZip: boolean, options: ParseOptions): ParseResult {
  const reader = findReader(data, fileName);
  if (reader) return reader.parse(data, fileName, options);
  if (!insideZip) return parseClaudeAiData(data, fileName, options);
  // Inside a zip, a file nobody recognises is only counted. Empty files are ignored.
  const r = emptyResult();
  const isEmpty = (Array.isArray(data) && data.length === 0) || (isObject(data) && Object.keys(data).length === 0);
  if (!isEmpty) r.unknownFiles = 1;
  return r;
}

/* ---------- JSON Lines, one line at a time ---------- */

class LineSink implements Sink {
  private parser: ClaudeCodeParser;
  private decoder = new TextDecoder('utf-8');
  private carry = '';
  private dropping = false;

  constructor(fileName: string, options: ParseOptions) {
    this.parser = new ClaudeCodeParser(fileName, options);
  }

  push(chunk: Uint8Array): void {
    this.feed(this.decoder.decode(chunk, { stream: true }));
  }

  feed(text: string): void {
    let start = 0;
    for (;;) {
      const end = text.indexOf('\n', start);
      if (end === -1) break;
      if (this.dropping) {
        // The end of a line that was too long to keep.
        this.parser.addLine('{too long');
        this.dropping = false;
      } else {
        this.parser.addLine(this.carry + text.slice(start, end));
      }
      this.carry = '';
      start = end + 1;
    }
    if (this.dropping) return;
    this.carry += text.slice(start);
    if (this.carry.length > MAX_ITEM_BYTES) {
      this.carry = '';
      this.dropping = true;
    }
  }

  finish(): ParseResult {
    this.feed(this.decoder.decode());
    if (this.dropping) this.parser.addLine('{too long');
    else if (this.carry) this.parser.addLine(this.carry);
    this.carry = '';
    return this.parser.finish();
  }
}

/* ---------- A JSON list, one item at a time ---------- */

class ArraySink implements Sink {
  // Where we are in the JSON.
  private depth = 0;
  private inString = false;
  private escaped = false;
  private rootClosed = false;
  // The item being collected.
  private inItem = false;
  private itemTooDeep = false;
  private itemTooBig = false;
  private acc = new Uint8Array(1 << 16);
  private accLen = 0;
  private decoder = new TextDecoder('utf-8');
  // What kind of list this is. Unknown until an item says so.
  private ai?: ClaudeAiParser | ChatGptParser;
  private held: unknown[] = [];
  private pendingSkips = 0;
  private deep = 0;
  private big = 0;

  constructor(
    private fileName: string,
    private insideZip: boolean,
    private options: ParseOptions,
  ) {}

  push(chunk: Uint8Array): void {
    // Start of the part of this chunk that belongs to the current item.
    let from = this.inItem ? 0 : -1;
    for (let i = 0; i < chunk.length; i++) {
      const c = chunk[i];
      if (this.inString) {
        if (this.escaped) this.escaped = false;
        else if (c === 92) this.escaped = true;
        else if (c === 34) this.inString = false;
        continue;
      }
      if (c === 34) this.inString = true;
      else if (c === 123 || c === 91) {
        this.depth++;
        if (this.depth === 2) {
          this.inItem = true;
          this.itemTooDeep = false;
          this.itemTooBig = false;
          this.accLen = 0;
          from = i;
        } else if (this.depth > MAX_JSON_DEPTH) this.itemTooDeep = true;
      } else if (c === 125 || c === 93) {
        this.depth--;
        if (this.depth === 1 && this.inItem) {
          this.endItem(chunk, from, i + 1);
          this.inItem = false;
          from = -1;
        } else if (this.depth === 0) this.rootClosed = true;
      }
    }
    if (this.inItem) this.keep(chunk.subarray(from));
  }

  /** Stores bytes of an item that continues in the next chunk. */
  private keep(bytes: Uint8Array): void {
    if (this.itemTooDeep || this.itemTooBig) return;
    const need = this.accLen + bytes.length;
    if (need > MAX_ITEM_BYTES) {
      this.itemTooBig = true;
      this.accLen = 0;
      return;
    }
    if (need > this.acc.length) {
      const bigger = new Uint8Array(Math.max(need, this.acc.length * 2));
      bigger.set(this.acc.subarray(0, this.accLen));
      this.acc = bigger;
    }
    this.acc.set(bytes, this.accLen);
    this.accLen = need;
  }

  private endItem(chunk: Uint8Array, from: number, to: number): void {
    if (this.itemTooDeep || this.itemTooBig) {
      if (this.itemTooDeep) this.deep++;
      else this.big++;
      this.skip();
      return;
    }
    let bytes = chunk.subarray(from, to);
    if (this.accLen > 0) {
      this.keep(bytes);
      if (this.itemTooBig) {
        this.big++;
        this.skip();
        return;
      }
      bytes = this.acc.subarray(0, this.accLen);
    }
    let value: unknown;
    try {
      value = JSON.parse(this.decoder.decode(bytes));
    } catch {
      this.skip();
      return;
    } finally {
      // Do not keep a very large buffer around after one big item.
      if (this.acc.length > 8 << 20) this.acc = new Uint8Array(1 << 16);
      this.accLen = 0;
    }
    this.item(value);
  }

  private skip(): void {
    if (this.ai) this.ai.skip();
    else this.pendingSkips++;
  }

  private item(value: unknown): void {
    if (this.ai) {
      this.ai.addItem(value);
      return;
    }
    this.held.push(value);
    const isClaude = isObject(value) && Array.isArray(value.chat_messages);
    if (isClaude || isChatGptConversation(value)) {
      // This is a list of conversations. From here on, each one is read and then let go.
      this.ai = isClaude ? new ClaudeAiParser(this.fileName, this.options) : new ChatGptParser(this.fileName, this.options);
      for (let i = 0; i < this.pendingSkips; i++) this.ai.skip();
      for (const h of this.held) this.ai.addItem(h);
      this.held = [];
      this.pendingSkips = 0;
    }
  }

  finish(): ParseResult {
    let result: ParseResult;
    if (this.ai) result = this.ai.finish();
    else {
      result = routeJson(this.held, this.fileName, this.insideZip, this.options);
      result.skipped += this.pendingSkips;
      result.total += this.pendingSkips;
      if (!result.files.includes(this.fileName)) result.files.push(this.fileName);
    }
    this.held = [];
    if (this.deep) result.warnings.push(unusual(this.fileName));
    if (this.big) result.warnings.push(this.big === 1 ? t('{name}: one item was too large and was skipped.', { name: this.fileName }) : t('{name}: {n} items were too large and were skipped.', { name: this.fileName, n: this.big }));
    if (!this.rootClosed) {
      result.skipped++;
      result.total++;
      result.warnings.push(cutOff(this.fileName));
    }
    return result;
  }
}

/* ---------- A small JSON file, held whole ---------- */

class BufferSink implements Sink {
  private chunks: Uint8Array[] = [];
  private size = 0;

  constructor(
    private fileName: string,
    private insideZip: boolean,
    private options: ParseOptions,
  ) {}

  push(chunk: Uint8Array): void {
    this.size += chunk.length;
    if (this.size > MAX_ITEM_BYTES) this.chunks = [];
    else this.chunks.push(chunk);
  }

  finish(): ParseResult {
    if (this.size > MAX_ITEM_BYTES) return warningResult(this.fileName, tooLarge(this.fileName));
    const all = new Uint8Array(this.size);
    let at = 0;
    for (const c of this.chunks) {
      all.set(c, at);
      at += c.length;
    }
    this.chunks = [];
    const text = new TextDecoder('utf-8').decode(all);
    if (jsonTooDeep(text)) {
      const r = warningResult(this.fileName, unusual(this.fileName));
      r.total = r.skipped = 1;
      return r;
    }
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      // Not a single JSON document. It may be JSON Lines with a .json name.
      const lines = new LineSink(this.fileName, this.options);
      lines.feed(text);
      return lines.finish();
    }
    return routeJson(data, this.fileName, this.insideZip, this.options);
  }
}

/* ---------- Picks the right reader for one file ---------- */

class SniffSink implements Sink {
  private inner?: Sink;

  constructor(
    private fileName: string,
    private insideZip: boolean,
    private options: ParseOptions,
  ) {}

  push(chunk: Uint8Array): void {
    if (this.inner) {
      this.inner.push(chunk);
      return;
    }
    // Find the first character that is not white space (or a byte-order mark).
    let i = 0;
    while (i < chunk.length) {
      const c = chunk[i];
      if (c === 32 || c === 9 || c === 10 || c === 13 || c === 0xef || c === 0xbb || c === 0xbf) i++;
      else break;
    }
    if (i === chunk.length) return; // Only white space so far. Nothing to keep.
    const lower = this.fileName.toLowerCase();
    if (lower.endsWith('.jsonl')) this.inner = new LineSink(this.fileName, this.options);
    else if (chunk[i] === 91) this.inner = new ArraySink(this.fileName, this.insideZip, this.options);
    else if (lower.endsWith('.json')) this.inner = new BufferSink(this.fileName, this.insideZip, this.options);
    else this.inner = new LineSink(this.fileName, this.options);
    this.inner.push(chunk.subarray(i));
  }

  finish(): ParseResult {
    if (this.inner) return this.inner.finish();
    return this.insideZip ? emptyResult() : warningResult(this.fileName, t('{name} is empty.', { name: this.fileName }));
  }
}

/* ---------- A zip file, unzipped piece by piece ---------- */

const ZIP_PIECE = 8192;

class ZipSink implements Sink {
  private unzip = new Unzip();
  private results: ParseResult[] = [];
  private open = new Map<SniffSink, string>();
  private seen = 0;
  private wanted = 0;
  private bytesIn = 0;
  private bytesOut = 0;
  private stop?: string;
  private damaged = false;

  constructor(
    private fileName: string,
    private options: ParseOptions,
  ) {
    this.unzip.register(UnzipInflate);
    this.unzip.onfile = (f) => this.onFile(f);
  }

  private onFile(f: UnzipFile): void {
    if (this.stop) return;
    if (++this.seen > MAX_ZIP_FILES) {
      this.stop = t('{name} holds too many files. It was not opened.', { name: this.fileName });
      return;
    }
    const n = f.name.toLowerCase();
    // A file name longer than this is not a real export file.
    if (n.length > 1024) return;
    if (n.startsWith('__macosx/') || !(n.endsWith('.json') || n.endsWith('.jsonl'))) return;
    this.wanted++;
    const label = `${this.fileName} › ${f.name}`;
    const sink = new SniffSink(label, true, this.options);
    this.open.set(sink, label);
    let bytes = 0;
    f.ondata = (err, data, final) => {
      if (this.stop || !this.open.has(sink)) return;
      if (err) {
        this.damaged = true;
        this.open.delete(sink);
        this.results.push(sink.finish());
        return;
      }
      bytes += data.length;
      this.bytesOut += data.length;
      // These checks count the bytes that really come out, so a zip cannot lie about its size.
      const fileRatio = f.size ? bytes / f.size : 0;
      const zipRatio = this.bytesOut / Math.max(this.bytesIn, 1);
      if (this.bytesOut > MAX_UNZIPPED_BYTES || (bytes > ZIP_RATIO_MIN_BYTES && Math.max(fileRatio, zipRatio) > MAX_ZIP_RATIO)) {
        this.stop = t('{name} unpacks to far more than its size on disk. It may be damaged or unsafe. It was not opened.', { name: this.fileName });
        f.terminate();
        return;
      }
      sink.push(data);
      if (final) {
        this.open.delete(sink);
        this.results.push(sink.finish());
      }
    };
    f.start();
  }

  push(chunk: Uint8Array): void {
    if (this.stop || this.damaged) return;
    this.bytesIn += chunk.length;
    try {
      // The unzipper is fed small pieces. With one big piece, a zip packed with thousands
      // of tiny files could make it run out of stack.
      for (let at = 0; at < chunk.length && !this.stop; at += ZIP_PIECE) this.unzip.push(chunk.subarray(at, at + ZIP_PIECE), false);
    } catch {
      this.damaged = true;
    }
  }

  finish(): ParseResult {
    if (!this.stop && !this.damaged) {
      try {
        this.unzip.push(new Uint8Array(0), true);
      } catch {
        this.damaged = true;
      }
    }
    if (this.stop) return warningResult(this.fileName, this.stop);
    // A file that never reached its end means the zip was cut short.
    for (const sink of this.open.keys()) {
      this.damaged = true;
      this.results.push(sink.finish());
    }
    this.open.clear();
    const badZip = t('{name} could not be opened. The ZIP file may be damaged. Try downloading it again.', { name: this.fileName });
    if (this.seen === 0 || (this.damaged && this.results.length === 0)) return warningResult(this.fileName, badZip);
    const nothing = t('{name} does not contain any conversations or export files.', { name: this.fileName });
    if (this.wanted === 0) return warningResult(this.fileName, nothing);
    const merged = mergeResults(this.results);
    merged.files = [this.fileName];
    if (this.damaged) merged.warnings.push(t('{name} could not be read to the end. The ZIP file may be damaged. Try downloading it again.', { name: this.fileName }));
    else if ((merged.parts ?? []).length === 0 && merged.warnings.length === 0) merged.warnings.push(nothing);
    return merged;
  }
}

/* ---------- One file of any kind ---------- */

export class FilePipeline implements Sink {
  private sink?: Sink;
  private first: Uint8Array[] = [];
  private firstLen = 0;

  constructor(
    private fileName: string,
    private options: ParseOptions = {},
  ) {}

  private start(): void {
    const head = new Uint8Array(Math.min(this.firstLen, 4));
    let at = 0;
    for (const c of this.first) {
      for (let i = 0; i < c.length && at < head.length; i++) head[at++] = c[i];
    }
    // A zip is recognised by its first four bytes, not by its file name.
    const isZip = head.length === 4 && head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
    this.sink = isZip ? new ZipSink(this.fileName, this.options) : new SniffSink(this.fileName, false, this.options);
    for (const c of this.first) this.sink.push(c);
    this.first = [];
  }

  push(chunk: Uint8Array): void {
    if (this.sink) {
      this.sink.push(chunk);
      return;
    }
    this.first.push(chunk);
    this.firstLen += chunk.length;
    if (this.firstLen >= 4) this.start();
  }

  finish(): ParseResult {
    if (!this.sink) this.start();
    return this.sink!.finish();
  }
}
