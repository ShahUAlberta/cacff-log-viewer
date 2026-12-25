import { t } from '../i18n';
import type { ParseOptions, ParseResult, PartKind } from '../types';
import { isChatGptConversation, parseChatGptData } from './chatgpt';
import { parseClaudeAiData } from './claudeAi';
import { isObject } from './content';
import { isProject, listOf, parseAccount, parseCloud, parseDesignChat, parseMemories, parseProjects, parseSharedItems } from './parts';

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

/** The small file that lists the download links. It holds no conversations. */
const manifest: JsonReader = {
  id: 'manifest',
  detect: (v) => (isObject(v) && Array.isArray(v.data_files) && (v.data_files.length === 0 || listOf(v.data_files).some((f) => 'export_url' in f)) ? 1 : 0),
  parse: (v, fileName) => {
    const n = isObject(v) && Array.isArray(v.data_files) ? v.data_files.length : 0;
    // The download links are private. They are never shown or kept.
    return result(fileName, 'manifest', n, [
      t('{name} is the list of your downloads, not your conversations. Open the zip files you downloaded instead. The download links stop working after 24 hours.', { name: fileName }),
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

const cloudSessions: JsonReader = {
  id: 'cloud-sessions',
  detect: (v) => (isObject(v) && Array.isArray(v.claude_code_cloud) ? 1 : 0),
  parse: (v, fileName) => parseCloud(v, fileName),
};

const designChats: JsonReader = {
  id: 'design-chats',
  detect: (v) =>
    isObject(v) && listOf(v.messages).some((m) => isObject(m.content) && Array.isArray(m.content.contentBlocks)) ? 1 : 0,
  parse: (v, fileName) => parseDesignChat(v, fileName),
};

const projects: JsonReader = {
  id: 'projects',
  detect: (v) => ((isObject(v) && isProject(v)) || listOf(v).some(isProject) ? 1 : 0),
  parse: (v, fileName) => parseProjects(v, fileName),
};

const memories: JsonReader = {
  id: 'memories',
  detect: (v) => (isObject(v) && (Array.isArray(v.memory_files) || 'conversations_memory' in v) ? 1 : 0),
  parse: (v, fileName) => parseMemories(v, fileName),
};

const sharedItems: JsonReader = {
  id: 'shared-items',
  detect: (v) => (isObject(v) && Array.isArray(v.artifacts) ? 1 : 0),
  parse: (v, fileName) => parseSharedItems(v, fileName),
};

const account: JsonReader = {
  id: 'account',
  detect: (v) => {
    if (isObject(v) && Array.isArray(v.login_events)) return 1;
    const first = listOf(v)[0];
    return first && ('email_address' in first || ('full_name' in first && 'uuid' in first)) ? 0.8 : 0;
  },
  parse: (v, fileName) => parseAccount(v, fileName),
};

/** The feedback part has not been mapped yet, so it is recognised by its file name only. */
const feedback: JsonReader = {
  id: 'feedback',
  detect: (_v, fileName) => (/feedback/i.test(fileName) ? 0.3 : 0),
  parse: (v, fileName) => result(fileName, 'feedback', Array.isArray(v) ? v.length : 0),
};

/** ChatGPT exports (beta). */
const chatgpt: JsonReader = {
  id: 'chatgpt',
  detect: (v) => (Array.isArray(v) && v.some(isChatGptConversation) ? 1 : 0),
  parse: (v, fileName, options) => parseChatGptData(v, fileName, options),
};

/** ChatGPT's user.json holds an email address and phone number. Recognised, and nothing is kept. */
const chatgptAccount: JsonReader = {
  id: 'account',
  detect: (v) => (isObject(v) && 'email' in v && ('chatgpt_plus_user' in v || 'phone_number' in v) ? 0.9 : 0),
  parse: (_v, fileName) => result(fileName, 'account', 0),
};

/** ChatGPT's list of chats shared by link. Only the title is kept. */
const chatgptShared: JsonReader = {
  id: 'shared-items',
  detect: (v) => (listOf(v).some((x) => 'conversation_id' in x && 'is_anonymous' in x) ? 0.9 : 0),
  parse: (v, fileName) => {
    const sharedItems = listOf(v).map((x, i) => ({ id: `gpt-share:${typeof x.id === 'string' ? x.id : i}`, title: (typeof x.title === 'string' && x.title.trim()) || t('Untitled'), kind: 'chat', type: 'chatgpt_share', visibility: 'shared link', views: 0, publicViews: 0, viewers: 0 }));
    return { ...result(fileName, 'shared-items', sharedItems.length), records: { sharedItems } };
  },
};

export const jsonReaders: JsonReader[] = [chatgpt, chatgptAccount, chatgptShared, manifest, conversations, cloudSessions, designChats, projects, memories, sharedItems, account, feedback];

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
