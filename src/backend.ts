import ParserWorker from './worker?worker&inline';
import type { WorkerRequest, WorkerResponse } from './worker';
import { Store, type Query } from './store';
import type { Stats } from './stats';
import type { Conversation, Hit, LoadSummary, ProgressFn } from './types';

/** What the page can ask for. The conversations themselves stay behind this. */
export interface Backend {
  load(files: File[], onProgress: ProgressFn): Promise<LoadSummary>;
  query(query: Query): Promise<Hit[]>;
  /** One conversation. With full = true, its tool results are read again from the file and kept whole. */
  get(id: string, full?: boolean): Promise<Conversation | undefined>;
  stats(from?: string, to?: string): Promise<Stats>;
  clear(): Promise<void>;
}

const WORKER_FAILED = 'worker-failed';

type Ask = WorkerRequest extends infer R ? (R extends { id: number } ? Omit<R, 'id'> : never) : never;

class WorkerBackend implements Backend {
  private worker: Worker;
  private nextId = 1;
  private waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  private onProgress: ProgressFn = () => {};
  /** Set when the worker could not start or stopped. Every later request then fails at once. */
  private dead = false;

  constructor() {
    this.worker = new ParserWorker();
    this.worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const msg = e.data;
      if (msg.type === 'progress') {
        this.onProgress(msg.fraction, msg.label);
        return;
      }
      const w = this.waiting.get(msg.id);
      if (!w) return;
      this.waiting.delete(msg.id);
      if (msg.type === 'done') w.resolve(msg.result);
      else w.reject(new Error(msg.message));
    };
    this.worker.onerror = (e) => {
      e.preventDefault();
      this.dead = true;
      for (const w of this.waiting.values()) w.reject(new Error(WORKER_FAILED));
      this.waiting.clear();
    };
  }

  private ask<T>(req: Ask): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (this.dead) {
        reject(new Error(WORKER_FAILED));
        return;
      }
      const id = this.nextId++;
      this.waiting.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.worker.postMessage({ ...req, id } as WorkerRequest);
    });
  }

  load(files: File[], onProgress: ProgressFn) {
    this.onProgress = onProgress;
    return this.ask<LoadSummary>({ type: 'load', files });
  }
  query(query: Query) {
    return this.ask<Hit[]>({ type: 'query', query });
  }
  get(id: string, full = false) {
    return this.ask<Conversation | undefined>({ type: 'get', convId: id, full });
  }
  stats(from?: string, to?: string) {
    return this.ask<Stats>({ type: 'stats', from, to });
  }
  clear() {
    return this.ask<void>({ type: 'clear' });
  }
  stop() {
    this.worker.terminate();
  }
}

/** Backup plan if the browser cannot run a background worker. Slower, but still private. */
class PageBackend implements Backend {
  private store = new Store();
  load(files: File[], onProgress: ProgressFn) {
    return this.store.load(files, onProgress);
  }
  async query(query: Query) {
    return this.store.query(query);
  }
  async get(id: string, full = false) {
    return full ? this.store.getFull(id) : this.store.get(id);
  }
  async stats(from?: string, to?: string) {
    return this.store.stats(from, to);
  }
  async clear() {
    this.store.clear();
  }
}

/**
 * Uses the background worker when the browser allows it.
 * If the worker cannot start, or fails before anything was opened, the page does the work itself.
 */
export function createBackend(): Backend {
  let inner: Backend;
  let usingWorker = true;
  let hasData = false;
  try {
    inner = new WorkerBackend();
  } catch {
    inner = new PageBackend();
    usingWorker = false;
  }
  return {
    async load(files, onProgress) {
      try {
        const r = await inner.load(files, onProgress);
        hasData = true;
        return r;
      } catch (err) {
        const workerDied = usingWorker && err instanceof Error && err.message === WORKER_FAILED;
        if (!workerDied || hasData) throw err;
        (inner as WorkerBackend).stop();
        inner = new PageBackend();
        usingWorker = false;
        const r = await inner.load(files, onProgress);
        hasData = true;
        return r;
      }
    },
    query: (q) => inner.query(q),
    get: (id, full) => inner.get(id, full),
    stats: (from, to) => inner.stats(from, to),
    async clear() {
      hasData = false;
      await inner.clear();
    },
  };
}
