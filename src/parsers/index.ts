import { unzipSync } from 'fflate';
import type { ParseResult, ProgressFn } from '../types';
import { ClaudeCodeParser } from './claudeCode';
import { parseClaudeAiData } from './claudeAi';
import { sortConversations } from './content';

export { parseClaudeCodeText, ClaudeCodeParser } from './claudeCode';
export { parseClaudeAiData } from './claudeAi';

const noop: ProgressFn = () => {};

export function emptyResult(): ParseResult {
  return { conversations: [], skipped: 0, total: 0, files: [], warnings: [] };
}

export function mergeResults(results: ParseResult[]): ParseResult {
  const out = emptyResult();
  const seen = new Set<string>();
  for (const r of results) {
    for (const c of r.conversations) {
      // The same conversation may be opened twice. Keep only the first copy.
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      out.conversations.push(c);
    }
    out.skipped += r.skipped;
    out.total += r.total;
    out.files.push(...r.files);
    out.warnings.push(...r.warnings);
  }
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

function parseText(text: string, fileName: string, onProgress: ProgressFn): ParseResult {
  const lower = fileName.toLowerCase();
  const first = firstChar(text);
  if (!first) {
    const r = emptyResult();
    r.files.push(fileName);
    r.warnings.push(`${fileName} is empty.`);
    return r;
  }
  if (lower.endsWith('.jsonl')) return parseJsonl(text, fileName, onProgress);
  if (first === '[' || lower.endsWith('.json')) {
    try {
      const data: unknown = JSON.parse(text);
      onProgress(1, fileName);
      return parseClaudeAiData(data, fileName);
    } catch {
      if (first === '[') {
        const r = emptyResult();
        r.files.push(fileName);
        r.total = 1;
        r.skipped = 1;
        r.warnings.push(`${fileName} could not be read. It may be damaged or cut off. Try downloading your export again.`);
        return r;
      }
      // Not a single JSON document. It may be JSON Lines with a .json name.
    }
  }
  return parseJsonl(text, fileName, onProgress);
}

/** Reads one file of any supported kind: .jsonl, conversations.json, or an export .zip. */
export function parseBytes(fileName: string, bytes: Uint8Array, onProgress: ProgressFn = noop): ParseResult {
  const decoder = new TextDecoder('utf-8');
  if (!isZip(bytes)) return parseText(decoder.decode(bytes), fileName, onProgress);

  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes, {
      filter: (f) => {
        const n = f.name.toLowerCase();
        return !n.startsWith('__macosx/') && (n.endsWith('conversations.json') || n.endsWith('.jsonl'));
      },
    });
  } catch {
    const r = emptyResult();
    r.files.push(fileName);
    r.warnings.push(`${fileName} could not be opened. The ZIP file may be damaged. Try downloading it again.`);
    return r;
  }
  const names = Object.keys(entries);
  if (names.length === 0) {
    const r = emptyResult();
    r.files.push(fileName);
    r.warnings.push(`${fileName} does not contain a conversations.json file or any .jsonl log files.`);
    return r;
  }
  const results = names.map((name, i) =>
    parseText(decoder.decode(entries[name]), `${fileName} › ${name}`, (f) => onProgress((i + f) / names.length, fileName)),
  );
  const merged = mergeResults(results);
  merged.files = [fileName];
  return merged;
}
