/// <reference lib="webworker" />
// Runs file reading in the background so the page never freezes.
// This worker has no network access: the page's security policy blocks it.
import { mergeResults, parseBytes } from './parsers';
import type { ParseResult } from './types';

export type WorkerRequest = { type: 'parse'; files: File[] };
export type WorkerResponse =
  | { type: 'progress'; fraction: number; label: string }
  | { type: 'done'; result: ParseResult }
  | { type: 'error'; message: string };

const ctx = self as unknown as DedicatedWorkerGlobalScope;

ctx.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { files } = event.data;
  try {
    const results: ParseResult[] = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      post({ type: 'progress', fraction: i / files.length, label: `Opening ${file.name}` });
      const bytes = new Uint8Array(await file.arrayBuffer());
      results.push(
        parseBytes(file.name, bytes, (f) => post({ type: 'progress', fraction: (i + f) / files.length, label: `Reading ${file.name}` })),
      );
    }
    post({ type: 'done', result: mergeResults(results) });
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};

function post(msg: WorkerResponse) {
  ctx.postMessage(msg);
}
