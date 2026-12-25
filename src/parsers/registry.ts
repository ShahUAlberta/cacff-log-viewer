import type { ParseOptions, ParseResult, PartKind } from '../types';
import { parseClaudeAiData } from './claudeAi';
import { isObject } from './content';

/**
 * A reader for one kind of JSON file.
 * detect() looks at the content, not the file name, and returns how sure it is (0 to 1).
 * New export parts and other AI tools can be added here without touching existing readers.
 */
export interface JsonReader {
  id: PartKind;
  detect(value: unknown, fileName: string): number;
  parse(value: unknown, fileName: string, options?: ParseOptions): ParseResult;
}

function result(fileName: string, kind: PartKind, count: number, warnings: string[] = []): ParseResult {
  return { conversations: [], skipped: 0, total: 0, files: [fileName], warnings, parts: [{ kind, count }] };
}

function listOf(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v) ? v.filter(isObject) : [];
}

/** The small file that lists the download links. It holds no conversations. */
const manifest: JsonReader = {
  id: 'manifest',
  detect: (v) => (isObject(v) && Array.isArray(v.data_files) && (v.data_files.length === 0 || listOf(v.data_files).some((f) => 'export_url' in f)) ? 1 : 0),
  parse: (v, fileName) => {
    const n = isObject(v) && Array.isArray(v.data_files) ? v.data_files.length : 0;
    // The download links are private. They are never shown or kept.
    return result(fileName, 'manifest', n, [
      `${fileName} is the list of your downloads, not your conversations. Open the zip files you downloaded instead. The download links stop working after 24 hours.`,
    ]);
  },
};

const conversations: JsonReader = {
  id: 'conversations',
  detect: (v, fileName) => {
    if (Array.isArray(v)) {
      if (listOf(v).some((c) => Array.isArray(c.chat_messages))) return 1;
      return v.length === 0 && /conversations[^/]*\.json$/i.test(fileName) ? 0.5 : 0;
    }
    return isObject(v) && Array.isArray(v.conversations) ? 0.9 : 0;
  },
  parse: (v, fileName, options) => parseClaudeAiData(v, fileName, options),
};

/*
 * The readers below recognise the other parts of the export.
 * In this version they only say what was found. Nothing from these parts is kept in memory,
 * because some of them are very private (memory, sign-in history).
 */

const cloudSessions: JsonReader = {
  id: 'cloud-sessions',
  detect: (v) => (isObject(v) && Array.isArray(v.claude_code_cloud) ? 1 : 0),
  parse: (v, fileName) => {
    const records = isObject(v) ? listOf(v.claude_code_cloud) : [];
    const sessions = new Set(records.map((r) => r.session_id).filter((id) => typeof id === 'string'));
    const isTranscript = records.some((r) => Array.isArray(r.content));
    return result(fileName, 'cloud-sessions', isTranscript ? sessions.size : 0);
  },
};

const designChats: JsonReader = {
  id: 'design-chats',
  detect: (v) =>
    isObject(v) && listOf(v.messages).some((m) => isObject(m.content) && Array.isArray(m.content.contentBlocks)) ? 1 : 0,
  parse: (_v, fileName) => result(fileName, 'design-chats', 1),
};

const isProject = (p: Record<string, unknown>) => Array.isArray(p.docs) && 'prompt_template' in p;
const projects: JsonReader = {
  id: 'projects',
  detect: (v) => ((isObject(v) && isProject(v)) || listOf(v).some(isProject) ? 1 : 0),
  parse: (v, fileName) => result(fileName, 'projects', Array.isArray(v) ? listOf(v).filter(isProject).length : 1),
};

const memories: JsonReader = {
  id: 'memories',
  detect: (v) => (isObject(v) && (Array.isArray(v.memory_files) || 'conversations_memory' in v) ? 1 : 0),
  parse: (v, fileName) => result(fileName, 'memories', isObject(v) && Array.isArray(v.memory_files) ? v.memory_files.length : 0),
};

const sharedItems: JsonReader = {
  id: 'shared-items',
  detect: (v) => (isObject(v) && Array.isArray(v.artifacts) ? 1 : 0),
  parse: (v, fileName) => result(fileName, 'shared-items', isObject(v) && Array.isArray(v.artifacts) ? v.artifacts.length : 0),
};

const account: JsonReader = {
  id: 'account',
  detect: (v) => {
    if (isObject(v) && Array.isArray(v.login_events)) return 1;
    const first = listOf(v)[0];
    return first && ('email_address' in first || ('full_name' in first && 'uuid' in first)) ? 0.8 : 0;
  },
  parse: (v, fileName) => result(fileName, 'account', isObject(v) && Array.isArray(v.login_events) ? v.login_events.length : 0),
};

/** The feedback part has not been mapped yet, so it is recognised by its file name only. */
const feedback: JsonReader = {
  id: 'feedback',
  detect: (_v, fileName) => (/feedback/i.test(fileName) ? 0.3 : 0),
  parse: (v, fileName) => result(fileName, 'feedback', Array.isArray(v) ? v.length : 0),
};

export const jsonReaders: JsonReader[] = [manifest, conversations, cloudSessions, designChats, projects, memories, sharedItems, account, feedback];

/** Picks the reader that is most sure about this file, or none. */
export function findReader(value: unknown, fileName: string): JsonReader | undefined {
  let best: JsonReader | undefined;
  let bestScore = 0;
  for (const r of jsonReaders) {
    const score = r.detect(value, fileName);
    if (score > bestScore) {
      best = r;
      bestScore = score;
    }
  }
  return best;
}
