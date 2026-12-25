import { conversationInRange, conversationMatchCount, finalMessages, makeMatcher, normalizeQuery, type SearchOptions } from './filters';
import { formatDate, setLang, t, type Lang } from './i18n';
import { mergeResults, parseFile } from './parsers';
import { sortConversations } from './parsers/content';
import './locales/fr';
import { emptyRecords, mergeRecords } from './records';
import { createSha256 } from './sha256.js';
import { findSigns, pressureSigns, type SignId } from './signs';
import { computeStats, type Stats } from './stats';
import type { Conversation, ConversationInfo, FileLike, Hit, LoadSummary, Memories, Overview, ParseResult, ProgressFn, ProjectDoc, Records, Routine, SharedItem, SignIn, Source } from './types';

export interface Query extends SearchOptions {
  query: string;
  from?: string;
  to?: string;
  /** Only conversations from this source. */
  source?: Source;
  /** Only conversations where Claude used this connected app. */
  app?: string;
  /** Only conversations where Claude used this tool. */
  tool?: string;
}

/** A project without the text of its documents. The text is fetched one document at a time. */
export interface ProjectInfo {
  id: string;
  name: string;
  description?: string;
  instructions?: string;
  createdAt?: string;
  updatedAt?: string;
  docs: { id: string; filename: string; createdAt?: string; chars: number }[];
}

export interface RoutineInfo extends Routine {
  runs: number;
  failed: number;
  lastRun?: string;
}

export interface SignInInfo extends SignIn {
  /** Gentle flags: a country other than the usual one, or a device seen only once. */
  differentCountry: boolean;
  seenOnce: boolean;
}

/** A conversation that has warning signs, for the "Things to look at" list. */
export interface SignsInfo {
  id: string;
  title: string;
  updatedAt?: string;
  signs: SignId[];
  /** How many different kinds of pressure sign it has. More kinds together matter more than one. */
  pressure: number;
}

export interface Fingerprint {
  fileName: string;
  bytes: number;
  sha256: string;
}

export interface Facets {
  sources: { name: Source; count: number }[];
  apps: { name: string; count: number }[];
  tools: { name: string; count: number }[];
}

const counted = <T extends string>(map: Map<T, number>) => [...map.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

/**
 * Holds everything that is open. There is one store, and it lives in the background worker.
 * The page never gets a copy of everything. It asks for the list, for one item, or for numbers.
 *
 * Two kinds of data are kept apart:
 *   conversations  can be searched, counted, saved and printed
 *   records        projects, scheduled tasks, memory, shared items and sign-ins.
 *                  They are only ever returned by their own methods. Search and Summary never see them.
 */
export class Store {
  private byId = new Map<string, Conversation>();
  private order: Conversation[] = [];
  /** The file each conversation came from, so a shortened tool result can be read again in full. */
  private sources = new Map<string, FileLike>();
  private records: Records = emptyRecords();
  private feedback = 0;
  /** Worked out once, then kept until files are opened or closed. */
  private signsCache: SignsInfo[] | null = null;

  setLanguage(lang: Lang): void {
    setLang(lang);
    this.nameCloudSessions();
  }

  async load(files: FileLike[], onProgress: ProgressFn = () => {}): Promise<LoadSummary> {
    const results: ParseResult[] = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const result = await parseFile(file, (f) => onProgress((i + f) / files.length, t('Reading {name}', { name: file.name })));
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
    this.signsCache = null;
    this.records = mergeRecords(this.records, merged.records);
    this.feedback += merged.parts?.find((p) => p.kind === 'feedback')?.count ?? 0;
    this.nameCloudSessions();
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

  /** Titles each cloud session from the scheduled task that started it, when that is known. */
  private nameCloudSessions(): void {
    const runBySession = new Map(this.records.routineRuns.filter((r) => r.sessionId).map((r) => [r.sessionId!, r]));
    const routineById = new Map(this.records.routines.map((r) => [r.id, r]));
    for (const c of this.order) {
      if (!c.cloudSessionId) continue;
      const run = runBySession.get(c.cloudSessionId);
      const routine = run ? routineById.get(run.routineId) : undefined;
      const when = formatDate(run?.scheduledFor ?? run?.startedAt ?? c.startedAt);
      c.routineName = routine?.name;
      c.runStatus = run?.status;
      c.title = `${routine?.name ?? t('Cloud session')}${when ? `, ${when}` : ''}`;
    }
  }

  index(): ConversationInfo[] {
    return this.order.map((c) => {
      const info: ConversationInfo = {
        id: c.id,
        title: c.title,
        source: c.source,
        fileName: c.fileName,
        startedAt: c.startedAt,
        updatedAt: c.updatedAt,
        messageCount: finalMessages(c).length,
      };
      if (c.beta) info.beta = true;
      return info;
    });
  }

  /** Conversations that match the search words, dates and other choices, newest first. */
  query(q: Query): Hit[] {
    const searching = !!normalizeQuery(q.query);
    const count = makeMatcher(q.query, q);
    const hits: Hit[] = [];
    for (const c of this.order) {
      if (q.source && c.source !== q.source) continue;
      if (!conversationInRange(c, q.from, q.to)) continue;
      if ((q.app || q.tool) && !c.messages.some((m) => m.blocks.some((b) => b.kind === 'tool_use' && (!q.app || b.appName === q.app) && (!q.tool || b.toolName === q.tool)))) continue;
      const matches = searching ? conversationMatchCount(c, count) : 0;
      if (searching && matches === 0) continue;
      hits.push({ id: c.id, matches });
    }
    return hits;
  }

  /** The sources, connected apps and tools that appear, for the filter lists. */
  facets(): Facets {
    const sources = new Map<Source, number>();
    const apps = new Map<string, number>();
    const tools = new Map<string, number>();
    for (const c of this.order) {
      sources.set(c.source, (sources.get(c.source) ?? 0) + 1);
      const seenApps = new Set<string>();
      const seenTools = new Set<string>();
      for (const m of c.messages) {
        for (const b of m.blocks) {
          if (b.kind !== 'tool_use') continue;
          if (b.appName) seenApps.add(b.appName);
          if (b.toolName) seenTools.add(b.toolName);
        }
      }
      for (const a of seenApps) apps.set(a, (apps.get(a) ?? 0) + 1);
      for (const n of seenTools) tools.set(n, (tools.get(n) ?? 0) + 1);
    }
    return { sources: counted(sources), apps: counted(apps), tools: counted(tools) };
  }

  get(id: string): Conversation | undefined {
    return this.byId.get(id);
  }

  /**
   * Reads one conversation again from its file, this time keeping its tool results whole.
   * Nothing else from the file is kept, so this stays light on memory.
   */
  async getFull(id: string): Promise<Conversation | undefined> {
    const kept = this.byId.get(id);
    const file = this.sources.get(id);
    if (!file || !kept) return kept;
    const result = await parseFile(file, () => {}, { only: id });
    const full = result.conversations.find((c) => c.id === id);
    if (!full) return kept;
    // Keep the title and run details the store worked out.
    full.title = kept.title;
    full.routineName = kept.routineName;
    full.runStatus = kept.runStatus;
    return full;
  }

  stats(from?: string, to?: string): Stats {
    return computeStats(this.order, from, to);
  }

  /** Conversations with warning signs. The ones with several different signs come first. */
  signsOverview(): SignsInfo[] {
    if (!this.signsCache) {
      const out: SignsInfo[] = [];
      for (const c of this.order) {
        const signs = findSigns(c);
        if (signs.length === 0) continue;
        out.push({ id: c.id, title: c.title, updatedAt: c.updatedAt ?? c.startedAt, signs: signs.map((s) => s.id), pressure: pressureSigns(signs).length });
      }
      this.signsCache = out.sort((a, b) => b.pressure - a.pressure || b.signs.length - a.signs.length || (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
    }
    return this.signsCache;
  }

  /**
   * The SHA-256 fingerprint of the file a conversation came from.
   * A report can carry it, so an investigator can check later that the file was not changed.
   */
  async fingerprint(id: string): Promise<Fingerprint | undefined> {
    const file = this.sources.get(id);
    if (!file) return undefined;
    const hash = createSha256();
    const reader = file.stream().getReader();
    let bytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      hash.update(value);
    }
    return { fileName: file.name, bytes, sha256: hash.digest() };
  }

  /* ---------- Other parts of the export. Each has its own method and its own screen. ---------- */

  overview(): Overview {
    const bySource = new Map<Source, number>();
    for (const c of this.order) bySource.set(c.source, (bySource.get(c.source) ?? 0) + 1);
    const r = this.records;
    return {
      conversations: [...bySource.entries()].map(([source, count]) => ({ source, count })),
      projects: r.projects.length,
      projectDocs: r.projects.reduce((n, p) => n + p.docs.length, 0),
      routines: r.routines.length,
      failedRuns: r.routineRuns.filter((x) => x.status === 'failed').length,
      memoryFiles: r.memories?.files.length ?? 0,
      hasMemorySummary: !!r.memories?.summary || (r.memories?.projects.length ?? 0) > 0,
      sharedItems: r.sharedItems.length,
      publicItems: r.sharedItems.filter(isPublic).length,
      signIns: r.signIns.length,
      flaggedSignIns: this.signIns().filter((s) => s.differentCountry || s.seenOnce).length,
      feedback: this.feedback,
    };
  }

  projects(): ProjectInfo[] {
    return this.records.projects
      .map((p) => ({ id: p.id, name: p.name, description: p.description, instructions: p.instructions, createdAt: p.createdAt, updatedAt: p.updatedAt, docs: p.docs.map((d) => ({ id: d.id, filename: d.filename, createdAt: d.createdAt, chars: d.content.length })) }))
      .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
  }

  projectDoc(projectId: string, docId: string): ProjectDoc | undefined {
    return this.records.projects.find((p) => p.id === projectId)?.docs.find((d) => d.id === docId);
  }

  routines(): RoutineInfo[] {
    return this.records.routines.map((r) => {
      const runs = this.records.routineRuns.filter((x) => x.routineId === r.id);
      const last = runs.map((x) => x.startedAt ?? x.scheduledFor ?? '').sort().pop();
      return { ...r, runs: runs.length, failed: runs.filter((x) => x.status === 'failed').length, lastRun: last || undefined };
    });
  }

  memories(): Memories | null {
    return this.records.memories;
  }

  sharedItems(): SharedItem[] {
    // Items other people have seen come first.
    return [...this.records.sharedItems].sort((a, b) => b.publicViews - a.publicViews || Number(isPublic(b)) - Number(isPublic(a)) || (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
  }

  signIns(): SignInInfo[] {
    const list = this.records.signIns;
    const countries = new Map<string, number>();
    const devices = new Map<string, number>();
    const deviceKey = (s: SignIn) => `${s.os ?? ''}|${s.device ?? ''}|${s.browser ?? ''}`;
    for (const s of list) {
      if (s.country) countries.set(s.country, (countries.get(s.country) ?? 0) + 1);
      devices.set(deviceKey(s), (devices.get(deviceKey(s)) ?? 0) + 1);
    }
    const usual = counted(countries)[0]?.name;
    return list
      .map((s) => ({
        ...s,
        differentCountry: !!usual && !!s.country && s.country !== usual,
        // With only a few sign-ins, "seen once" says nothing, so it is not flagged.
        seenOnce: list.length >= 4 && devices.get(deviceKey(s)) === 1,
      }))
      .sort((a, b) => (b.timestamp ?? '').localeCompare(a.timestamp ?? ''));
  }

  clear(): void {
    this.byId.clear();
    this.order = [];
    this.sources.clear();
    this.records = emptyRecords();
    this.feedback = 0;
    this.signsCache = null;
  }
}

export function isPublic(item: SharedItem): boolean {
  const v = (item.visibility ?? '').toLowerCase();
  return item.publicViews > 0 || v === 'public' || v === 'anyone' || v.includes('link');
}

/** The store methods the page may call. Anything else is refused by the worker. */
export const STORE_METHODS = ['setLanguage', 'query', 'facets', 'get', 'getFull', 'stats', 'signsOverview', 'fingerprint', 'overview', 'projects', 'projectDoc', 'routines', 'memories', 'sharedItems', 'signIns', 'clear'] as const;
export type StoreMethod = (typeof STORE_METHODS)[number];
