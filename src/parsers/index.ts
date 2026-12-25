import { unzipSync } from 'fflate';
import { MAX_UNZIPPED_BYTES, MAX_ZIP_FILES, MAX_ZIP_RATIO, ZIP_RATIO_MIN_BYTES, jsonTooDeep } from '../limits';
import type { ParseResult, PartKind, ProgressFn } from '../types';
import { ClaudeCodeParser } from './claudeCode';
import { parseClaudeAiData } from './claudeAi';
import { isObject, sortConversations } from './content';
import { findReader } from './registry';

export { parseClaudeCodeText, ClaudeCodeParser } from './claudeCode';
export { parseClaudeAiData } from './claudeAi';

const noop: ProgressFn = () => {};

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
  for (const r of results) {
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
  sortConversations(out.conversations);
  return out;
}

function isZip(bytes: Uint8Array): boolean {
  return bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

function firstChar(text: string): string {
  const m = /\S/.exec(text);
  return m ? m[0] : '';
}

/** Reads JSON Lines text, reporting progress as it goes. */
export function parseJsonl(text: string, fileName: string, onProgress: ProgressFn = noop): ParseResult {
  const parser = new ClaudeCodeParser(fileName);
  const len = text.length;
  let start = 0;
  let nextReport = 0;
  while (start <= len) {
    let end = text.indexOf('\n', start);
    if (end === -1) end = len;
    parser.addLine(text.slice(start, end));
    start = end + 1;
    if (start >= nextReport) {
      onProgress(Math.min(start / Math.max(len, 1), 1), fileName);
      nextReport = start + Math.max(len / 50, 65536);
    }
  }
  onProgress(1, fileName);
  return parser.finish();
}

/** Sends parsed JSON to the reader that recognises it. */
function routeJson(data: unknown, fileName: string, insideZip: boolean): ParseResult {
  const reader = findReader(data, fileName);
  if (reader) return reader.parse(data, fileName);
  if (!insideZip) return parseClaudeAiData(data, fileName);
  // Inside a zip, a file nobody recognises is only counted. Empty files are ignored.
  const r = emptyResult();
  const isEmpty = (Array.isArray(data) && data.length === 0) || (isObject(data) && Object.keys(data).length === 0);
  if (!isEmpty) r.unknownFiles = 1;
  return r;
}

function parseText(text: string, fileName: string, onProgress: ProgressFn, insideZip = false): ParseResult {
  const lower = fileName.toLowerCase();
  const first = firstChar(text);
  if (!first) return insideZip ? emptyResult() : warningResult(fileName, `${fileName} is empty.`);
  if (lower.endsWith('.jsonl')) return parseJsonl(text, fileName, onProgress);
  if (first === '[' || lower.endsWith('.json')) {
    if (jsonTooDeep(text)) {
      const r = warningResult(fileName, `${fileName}: this file is built in an unusual way and was skipped.`);
      r.total = r.skipped = 1;
      return r;
    }
    let data: unknown;
    let parsed = false;
    try {
      data = JSON.parse(text);
      parsed = true;
    } catch {
      if (first === '[') {
        const r = warningResult(fileName, `${fileName} could not be read. It may be damaged or cut off. Try downloading your export again.`);
        r.total = r.skipped = 1;
        return r;
      }
      // Not a single JSON document. It may be JSON Lines with a .json name.
    }
    if (parsed) {
      onProgress(1, fileName);
      return routeJson(data, fileName, insideZip);
    }
  }
  return parseJsonl(text, fileName, onProgress);
}

function decode(bytes: Uint8Array): string | undefined {
  try {
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    // Browsers cannot hold text beyond a certain size in one piece.
    return undefined;
  }
}

const tooLarge = (fileName: string) => `${fileName} is too large for this version to open on this device. A later version will read very large files in pieces.`;

class ZipLimit extends Error {}

/** Reads one file of any supported kind: .jsonl, a .json export part, or an export .zip. */
export function parseBytes(fileName: string, bytes: Uint8Array, onProgress: ProgressFn = noop): ParseResult {
  if (!isZip(bytes)) {
    const text = decode(bytes);
    return text === undefined ? warningResult(fileName, tooLarge(fileName)) : parseText(text, fileName, onProgress);
  }

  let entries: Record<string, Uint8Array>;
  let fileCount = 0;
  let unzippedBytes = 0;
  try {
    entries = unzipSync(bytes, {
      filter: (f) => {
        // These checks use the sizes written in the zip. The unzipper never writes past them.
        if (++fileCount > MAX_ZIP_FILES) throw new ZipLimit(`${fileName} holds too many files. It was not opened.`);
        const n = f.name.toLowerCase();
        if (n.startsWith('__macosx/') || !(n.endsWith('.json') || n.endsWith('.jsonl'))) return false;
        unzippedBytes += f.originalSize;
        const ratio = f.originalSize / Math.max(f.size, 1);
        if (unzippedBytes > MAX_UNZIPPED_BYTES || (f.originalSize > ZIP_RATIO_MIN_BYTES && ratio > MAX_ZIP_RATIO)) {
          throw new ZipLimit(`${fileName} unpacks to far more than its size on disk. It may be damaged or unsafe. It was not opened.`);
        }
        return true;
      },
    });
  } catch (err) {
    if (err instanceof ZipLimit) return warningResult(fileName, err.message);
    return warningResult(fileName, `${fileName} could not be opened. The ZIP file may be damaged. Try downloading it again.`);
  }
  const names = Object.keys(entries);
  if (names.length === 0) {
    return warningResult(fileName, `${fileName} does not contain any Claude conversations or export files.`);
  }
  const results = names.map((name, i) => {
    const label = `${fileName} › ${name}`;
    const text = decode(entries[name]);
    delete entries[name]; // Let the browser free each file as soon as it has been read.
    if (text === undefined) return warningResult(label, tooLarge(label));
    return parseText(text, label, (f) => onProgress((i + f) / names.length, fileName), true);
  });
  const merged = mergeResults(results);
  merged.files = [fileName];
  const found = (merged.parts ?? []).length > 0;
  if (!found && merged.warnings.length === 0) {
    merged.warnings.push(`${fileName} does not contain any Claude conversations or export files.`);
  }
  return merged;
}
