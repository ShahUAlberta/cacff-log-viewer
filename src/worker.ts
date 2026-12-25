/// <reference lib="webworker" />
// The background worker reads the files and keeps everything that is open.
// The page only receives what is on screen: the list, one item, or summary numbers.
// This worker has no network access: the page's security policy blocks it.
import { STORE_METHODS, Store, type StoreMethod } from './store';

export type WorkerRequest = { id: number; type: 'load'; files: File[] } | { id: number; type: 'call'; method: StoreMethod; args: unknown[] };

export type WorkerResponse =
  | { type: 'progress'; fraction: number; label: string }
  | { type: 'done'; id: number; result: unknown }
  | { type: 'error'; id: number; message: string };

const ctx = self as unknown as DedicatedWorkerGlobalScope;
const store = new Store();
const post = (msg: WorkerResponse) => ctx.postMessage(msg);

async function handle(req: WorkerRequest): Promise<unknown> {
  if (req.type === 'load') return store.load(req.files, (fraction, label) => post({ type: 'progress', fraction, label }));
  if (!STORE_METHODS.includes(req.method)) throw new Error('Unknown request');
  return (store[req.method] as (...args: unknown[]) => unknown)(...req.args);
}

// Requests are handled one at a time, in order.
let queue: Promise<void> = Promise.resolve();
ctx.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  queue = queue.then(async () => {
    try {
      post({ type: 'done', id: req.id, result: await handle(req) });
    } catch (err) {
      post({ type: 'error', id: req.id, message: err instanceof Error ? err.message : String(err) });
    }
  });
};
