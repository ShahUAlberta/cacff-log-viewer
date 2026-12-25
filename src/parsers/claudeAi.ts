import { labelled, t } from '../i18n';
import type { Block, Conversation, Message, ParseOptions, ParseResult } from '../types';
import { MAX_BLOCK_CHARS, clipText, firstSentence, firstUserText, isObject, linkToolResults, makeTitle, normalizeContent, str } from './content';

/**
 * Reads conversations from a claude.ai data export, one at a time.
 * Feed each item of conversations.json to addItem(), then call finish().
 * Reading one at a time means the whole file never has to be in memory at once.
 */
export class ClaudeAiParser {
  private result: ParseResult;
  private index = 0;
  private onlyUuid?: string;
  private toolCap?: number;

  constructor(
    private fileName = 'conversations.json',
    options: ParseOptions = {},
  ) {
    this.result = { conversations: [], skipped: 0, total: 0, files: [fileName], warnings: [], parts: [] };
    if (options.only?.startsWith('ai:')) {
      this.onlyUuid = options.only.slice(3);
      // When one conversation is asked for by name, its tool results are kept whole.
      this.toolCap = MAX_BLOCK_CHARS;
    }
  }

  /** Counts something that could not be read. */
  skip(): void {
    this.result.total++;
    this.result.skipped++;
    this.index++;
  }

  addItem(item: unknown): void {
    const index = this.index++;
    this.result.total++;
    if (!isObject(item) || !Array.isArray(item.chat_messages)) {
      this.result.skipped++;
      return;
    }
    const uuid = str(item.uuid) ?? String(index);
    if (this.onlyUuid !== undefined && uuid !== this.onlyUuid) return;

    const messages: Message[] = [];
    let emptyMessages = 0;
    const active = finalPath(item.chat_messages);
    item.chat_messages.forEach((raw, i) => {
      if (!isObject(raw)) return;
      const sender = str(raw.sender);
      const role = sender === 'human' || sender === 'user' ? 'user' : sender === 'assistant' ? 'assistant' : 'system';
      let blocks: Block[] = Array.isArray(raw.content) && raw.content.length ? normalizeContent(raw.content, this.toolCap) : [];
      if (blocks.length === 0) blocks = normalizeContent(str(raw.text) ?? '');
      for (const listName of ['attachments', 'files'] as const) {
        const files = raw[listName];
        if (!Array.isArray(files)) continue;
        for (const f of files) {
          if (!isObject(f)) continue;
          const name = str(f.file_name) ?? str(f.name) ?? t('file');
          const block: Block = { kind: 'attachment', text: `[${labelled(t('Attached file'), name)}]` };
          const inside = str(f.extracted_content);
          if (inside && inside.trim()) block.detail = clipText(inside);
          blocks.push(block);
        }
      }
      if (blocks.length === 0) {
        // A reply that was stopped or failed. It has nothing to show, but it is counted.
        emptyMessages++;
        return;
      }
      const message: Message = {
        id: str(raw.uuid) ?? `${index}-${i}`,
        role,
        timestamp: str(raw.created_at) ?? str(raw.updated_at),
        blocks,
      };
      // A message that was later edited or retried is kept, but marked as an earlier version.
      if (active && !active.has(message.id)) message.earlier = true;
      messages.push(message);
    });

    linkToolResults(messages);
    const summary = str(item.summary)?.trim() || undefined;
    const conv: Conversation = {
      id: `ai:${uuid}`,
      title: makeTitle(str(item.name)?.trim() || firstSentence(summary) || firstUserText(messages)),
      source: 'claude-ai',
      fileName: this.fileName,
      startedAt: str(item.created_at) ?? messages[0]?.timestamp,
      updatedAt: str(item.updated_at) ?? messages[messages.length - 1]?.timestamp,
      messages,
    };
    if (summary) conv.summary = summary.length > 4000 ? summary.slice(0, 3997) + '...' : summary;
    if (emptyMessages) conv.emptyMessages = emptyMessages;
    this.result.conversations.push(conv);
  }

  finish(): ParseResult {
    this.result.parts = [{ kind: 'conversations', count: this.result.conversations.length }];
    return this.result;
  }
}

/**
 * Finds the final version of a chat.
 * Each message names the message before it. When someone edits a message or asks Claude to try again,
 * the chat branches. The final version is the path from the newest message back to the start.
 * Returns undefined when the export has no such links, which means every message is shown.
 */
function finalPath(rawMessages: unknown[]): Set<string> | undefined {
  const parentOf = new Map<string, string | undefined>();
  let newest: { id: string; at: string } | undefined;
  let linked = false;
  for (const raw of rawMessages) {
    if (!isObject(raw)) continue;
    const id = str(raw.uuid);
    if (!id) return undefined;
    const parent = str(raw.parent_message_uuid);
    if (parent) linked = true;
    parentOf.set(id, parent);
    const at = str(raw.created_at) ?? '';
    // The newest message wins. With equal times, the later one in the file wins.
    if (!newest || at >= newest.at) newest = { id, at };
  }
  if (!linked || !newest) return undefined;
  const path = new Set<string>();
  let cur: string | undefined = newest.id;
  while (cur && parentOf.has(cur) && !path.has(cur)) {
    path.add(cur);
    cur = parentOf.get(cur);
  }
  return path;
}

/**
 * Reads a whole parsed conversations.json value.
 * The file is a list of conversations, each with a list of chat_messages.
 */
export function parseClaudeAiData(data: unknown, fileName = 'conversations.json', options: ParseOptions = {}): ParseResult {
  let list: unknown[] | undefined;
  if (Array.isArray(data)) list = data;
  else if (isObject(data) && Array.isArray(data.conversations)) list = data.conversations;
  if (!list) {
    return {
      conversations: [],
      skipped: 0,
      total: 0,
      files: [fileName],
      warnings: [t('{name} does not look like a Claude website export. No conversations were found in it.', { name: fileName })],
      parts: [],
    };
  }
  const parser = new ClaudeAiParser(fileName, options);
  for (const item of list) parser.addItem(item);
  return parser.finish();
}
