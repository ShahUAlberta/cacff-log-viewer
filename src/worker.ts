/// <reference lib="webworker" />
// The background worker reads the files and keeps the conversations.
// The page only receives what is on screen: the list, one conversation, or summary numbers.
// This worker has no network access: the page's security policy blocks it.
import { Store, type Query } from './store';

export type WorkerRequest =
  | { id: number; type: 'load'; files: File[] }
  | { id: number; type: 'query'; query: Query }
  | { id: number; type: 'get'; convId: string; full: boolean }
  | { id: number; type: 'stats'; from?: string; to?: string }
  | { id: number; type: 'clear' };

export type WorkerResponse =
  | { type: 'progress'; fraction: number; label: string }
  | { type: 'done'; id: number; result: unknown }
  | { type: 'error'; id: number; message: string };

const ctx = self as unknown as DedicatedWorkerGlobalScope;
const store = new Store();
const post = (msg: WorkerResponse) => ctx.postMessage(msg);

async function handle(req: WorkerRequest): Promise<unknown> {
  switch (req.type) {
    case 'load':
      return store.load(req.files, (fraction, label) => post({ type: 'progress', fraction, label }));
    case 'query':
      return store.query(req.query);
    case 'get':
      return req.full ? store.getFull(req.convId) : store.get(req.convId);
    case 'stats':
      return store.stats(req.from, req.to);
    case 'clear':
      return store.clear();
  }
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
