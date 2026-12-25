import ParserWorker from './worker?worker&inline';
import type { WorkerRequest, WorkerResponse } from './worker';
import { STORE_METHODS, Store, type StoreMethod } from './store';
import type { LoadSummary, ProgressFn } from './types';

/**
 * What the page can ask for. Everything that is open stays behind this.
 * Each store method becomes a function that returns a promise.
 */
export type Backend = {
  load(files: File[], onProgress: ProgressFn): Promise<LoadSummary>;
} & {
  [K in StoreMethod]: (...args: Parameters<Store[K]>) => Promise<Awaited<ReturnType<Store[K]>>>;
};

const WORKER_FAILED = 'worker-failed';

interface Transport {
  load(files: File[], onProgress: ProgressFn): Promise<LoadSummary>;
  call(method: StoreMethod, args: unknown[]): Promise<unknown>;
  stop(): void;
}

class WorkerTransport implements Transport {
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

  private ask(req: { type: 'load'; files: File[] } | { type: 'call'; method: StoreMethod; args: unknown[] }): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (this.dead) {
        reject(new Error(WORKER_FAILED));
        return;
      }
      const id = this.nextId++;
      this.waiting.set(id, { resolve, reject });
      this.worker.postMessage({ ...req, id } as WorkerRequest);
    });
  }

  load(files: File[], onProgress: ProgressFn) {
    this.onProgress = onProgress;
    return this.ask({ type: 'load', files }) as Promise<LoadSummary>;
  }
  call(method: StoreMethod, args: unknown[]) {
    return this.ask({ type: 'call', method, args });
  }
  stop() {
    this.worker.terminate();
  }
}

/** Backup plan if the browser cannot run a background worker. Slower, but still private. */
class PageTransport implements Transport {
  private store = new Store();
  load(files: File[], onProgress: ProgressFn) {
    return this.store.load(files, onProgress);
  }
  async call(method: StoreMethod, args: unknown[]) {
    return (this.store[method] as (...a: unknown[]) => unknown)(...args);
  }
  stop() {}
}

/**
 * Uses the background worker when the browser allows it.
 * If the worker cannot start, or fails before anything was opened, the page does the work itself.
 */
export function createBackend(): Backend {
  let inner: Transport;
  let usingWorker = true;
  let hasData = false;
  /** Calls that set things up (the language) are replayed if the page has to take over. */
  let language: unknown[] | undefined;
  try {
    inner = new WorkerTransport();
  } catch {
    inner = new PageTransport();
    usingWorker = false;
  }
  const takeOver = async () => {
    inner.stop();
    inner = new PageTransport();
    usingWorker = false;
    if (language) await inner.call('setLanguage', language);
  };
  const workerDied = (err: unknown) => usingWorker && !hasData && err instanceof Error && err.message === WORKER_FAILED;

  const backend = {
    async load(files: File[], onProgress: ProgressFn) {
      try {
        const r = await inner.load(files, onProgress);
        hasData = true;
        return r;
      } catch (err) {
        if (!workerDied(err)) throw err;
        await takeOver();
        const r = await inner.load(files, onProgress);
        hasData = true;
        return r;
      }
    },
  } as Record<string, unknown>;
  for (const method of STORE_METHODS) {
    backend[method] = async (...args: unknown[]) => {
      if (method === 'setLanguage') language = args;
      if (method === 'clear') hasData = false;
      try {
        return await inner.call(method, args);
      } catch (err) {
        if (!workerDied(err)) throw err;
        await takeOver();
        return inner.call(method, args);
      }
    };
  }
  return backend as Backend;
}
