import type { FileLike, ParseOptions, ParseResult, ProgressFn } from '../types';
import { FilePipeline } from './stream';

export { parseClaudeCodeText, ClaudeCodeParser } from './claudeCode';
export { parseClaudeAiData, ClaudeAiParser } from './claudeAi';
export { emptyResult, mergeResults, FilePipeline } from './stream';

const noop: ProgressFn = () => {};

/**
 * Reads one file that is already in memory: .jsonl, a .json export part, or an export .zip.
 * The bytes are still fed in small pieces, the same way a file from disk is read.
 */
export function parseBytes(fileName: string, bytes: Uint8Array, onProgress: ProgressFn = noop, options: ParseOptions = {}, chunkSize = 1 << 20): ParseResult {
  const pipeline = new FilePipeline(fileName, options);
  for (let at = 0; at < bytes.length; at += chunkSize) {
    pipeline.push(bytes.subarray(at, at + chunkSize));
    onProgress(Math.min((at + chunkSize) / bytes.length, 1), fileName);
  }
  const result = pipeline.finish();
  onProgress(1, fileName);
  return result;
}

/** Reads one file from disk, piece by piece. The whole file is never held in memory. */
export async function parseFile(file: FileLike, onProgress: ProgressFn = noop, options: ParseOptions = {}): Promise<ParseResult> {
  const pipeline = new FilePipeline(file.name, options);
  const reader = file.stream().getReader();
  let read = 0;
  let lastReport = -1;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    read += value.length;
    pipeline.push(value);
    const fraction = Math.min(read / Math.max(file.size, 1), 1);
    // Report about a hundred times per file, not once per piece.
    if (fraction - lastReport >= 0.01) {
      lastReport = fraction;
      onProgress(fraction, file.name);
    }
  }
  const result = pipeline.finish();
  onProgress(1, file.name);
  return result;
}
