import type { Block, Conversation, Message, ParseOptions, ParseResult } from '../types';
import { MAX_BLOCK_CHARS, firstSentence, firstUserText, isObject, linkToolResults, makeTitle, normalizeContent, str } from './content';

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
          const name = str(f.file_name) ?? str(f.name) ?? 'file';
          blocks.push({ kind: 'attachment', text: `[Attached file: ${name}]` });
        }
      }
      if (blocks.length === 0) {
        // A reply that was stopped or failed. It has nothing to show, but it is counted.
        emptyMessages++;
        return;
      }
      messages.push({
        id: str(raw.uuid) ?? `${index}-${i}`,
        role,
        timestamp: str(raw.created_at) ?? str(raw.updated_at),
        blocks,
      });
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
      warnings: [`${fileName} does not look like a Claude website export. No conversations were found in it.`],
      parts: [],
    };
  }
  const parser = new ClaudeAiParser(fileName, options);
  for (const item of list) parser.addItem(item);
  return parser.finish();
}
