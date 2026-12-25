import { conversationInRange, conversationMatchCount, makeMatcher, normalizeQuery } from './filters';
import { mergeResults, parseFile } from './parsers';
import { sortConversations } from './parsers/content';
import { computeStats, type Stats } from './stats';
import type { Conversation, ConversationInfo, FileLike, Hit, LoadSummary, ParseResult, ProgressFn } from './types';

export interface Query {
  query: string;
  from?: string;
  to?: string;
}

/**
 * Holds every open conversation. There is one store, and it lives in the background worker.
 * The page never gets a copy of everything. It asks for the list, for one conversation, or for numbers.
 */
export class Store {
  private byId = new Map<string, Conversation>();
  private order: Conversation[] = [];
  /** The file each conversation came from, so a shortened tool result can be read again in full. */
  private sources = new Map<string, FileLike>();

  async load(files: FileLike[], onProgress: ProgressFn = () => {}): Promise<LoadSummary> {
    const results: ParseResult[] = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const result = await parseFile(file, (f) => onProgress((i + f) / files.length, `Reading ${file.name}`));
      for (const c of result.conversations) if (!this.sources.has(c.id)) this.sources.set(c.id, file);
      results.push(result);
    }
    const merged = mergeResults(results);
    for (const c of merged.conversations) {
      // Opening more files adds to what is already open. A conversation that is already open is kept as it is.
      if (this.byId.has(c.id)) continue;
      this.byId.set(c.id, c);
      this.order.push(c);
    }
    sortConversations(this.order);
    return {
      found: merged.conversations.length,
      skipped: merged.skipped,
      total: merged.total,
      files: merged.files,
      warnings: merged.warnings,
      parts: merged.parts ?? [],
      unknownFiles: merged.unknownFiles ?? 0,
      index: this.index(),
    };
  }

  index(): ConversationInfo[] {
    return this.order.map((c) => ({
      id: c.id,
      title: c.title,
      source: c.source,
      fileName: c.fileName,
      startedAt: c.startedAt,
      updatedAt: c.updatedAt,
      messageCount: c.messages.length,
    }));
  }

  /** Conversations that match the search words and dates, newest first. */
  query(q: Query): Hit[] {
    const searching = !!normalizeQuery(q.query);
    const count = makeMatcher(q.query);
    const hits: Hit[] = [];
    for (const c of this.order) {
      if (!conversationInRange(c, q.from, q.to)) continue;
      const matches = searching ? conversationMatchCount(c, count) : 0;
      if (searching && matches === 0) continue;
      hits.push({ id: c.id, matches });
    }
    return hits;
  }

  get(id: string): Conversation | undefined {
    return this.byId.get(id);
  }

  /**
   * Reads one conversation again from its file, this time keeping its tool results whole.
   * Nothing else from the file is kept, so this stays light on memory.
   */
  async getFull(id: string): Promise<Conversation | undefined> {
    const file = this.sources.get(id);
    if (!file) return this.byId.get(id);
    const result = await parseFile(file, () => {}, { only: id });
    return result.conversations.find((c) => c.id === id) ?? this.byId.get(id);
  }

  stats(from?: string, to?: string): Stats {
    return computeStats(this.order, from, to);
  }

  clear(): void {
    this.byId.clear();
    this.order = [];
    this.sources.clear();
  }
}
