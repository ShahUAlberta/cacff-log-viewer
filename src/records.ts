import type { Memories, Records } from './types';

export function emptyRecords(): Records {
  return { projects: [], routines: [], routineRuns: [], memories: null, sharedItems: [], signIns: [] };
}

function byKey<T>(a: T[], b: T[], key: (x: T) => string): T[] {
  const map = new Map<string, T>();
  for (const x of a) map.set(key(x), x);
  // The same item opened twice is kept once. The newer copy wins.
  for (const x of b) map.set(key(x), x);
  return [...map.values()];
}

function mergeMemories(a: Memories | null, b: Memories | null | undefined): Memories | null {
  if (!b) return a;
  if (!a) return { summary: b.summary, files: [...b.files], projects: [...b.projects] };
  return {
    summary: b.summary ?? a.summary,
    files: byKey(a.files, b.files, (f) => f.path),
    projects: byKey(a.projects, b.projects, (p) => p.projectId),
  };
}

/** Adds the records from one file to what is already known. */
export function mergeRecords(into: Records, more: Partial<Records> | undefined): Records {
  if (!more) return into;
  return {
    projects: byKey(into.projects, more.projects ?? [], (p) => p.id),
    routines: byKey(into.routines, more.routines ?? [], (r) => r.id),
    routineRuns: byKey(into.routineRuns, more.routineRuns ?? [], (r) => `${r.routineId}|${r.sessionId ?? ''}|${r.scheduledFor ?? ''}`),
    memories: mergeMemories(into.memories, more.memories),
    sharedItems: byKey(into.sharedItems, more.sharedItems ?? [], (s) => s.id),
    signIns: byKey(into.signIns, more.signIns ?? [], (s) => `${s.timestamp ?? ''}|${s.ip ?? ''}|${s.browser ?? ''}`),
  };
}
