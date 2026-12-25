import type { Block, Conversation, Message, ParseResult } from '../types';
import { buildSearchText, firstSentence, firstUserText, isObject, linkToolResults, makeTitle, normalizeContent, str } from './content';

/**
 * Reads conversations.json from a claude.ai data export.
 * The file is a list of conversations, each with a list of chat_messages.
 */
export function parseClaudeAiData(data: unknown, fileName = 'conversations.json'): ParseResult {
  let list: unknown[] | undefined;
  if (Array.isArray(data)) list = data;
  else if (isObject(data) && Array.isArray(data.conversations)) list = data.conversations;

  const result: ParseResult = { conversations: [], skipped: 0, total: 0, files: [fileName], warnings: [], parts: [] };
  if (!list) {
    result.warnings.push(`${fileName} does not look like a Claude website export. No conversations were found in it.`);
    return result;
  }

  list.forEach((item, index) => {
    result.total++;
    if (!isObject(item) || !Array.isArray(item.chat_messages)) {
      result.skipped++;
      return;
    }
    const messages: Message[] = [];
    let emptyMessages = 0;
    item.chat_messages.forEach((raw, i) => {
      if (!isObject(raw)) return;
      const sender = str(raw.sender);
      const role = sender === 'human' || sender === 'user' ? 'user' : sender === 'assistant' ? 'assistant' : 'system';
      let blocks: Block[] = Array.isArray(raw.content) && raw.content.length ? normalizeContent(raw.content) : [];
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
      id: `ai:${str(item.uuid) ?? index}`,
      title: makeTitle(str(item.name)?.trim() || firstSentence(summary) || firstUserText(messages)),
      source: 'claude-ai',
      fileName,
      startedAt: str(item.created_at) ?? messages[0]?.timestamp,
      updatedAt: str(item.updated_at) ?? messages[messages.length - 1]?.timestamp,
      messages,
      searchText: '',
    };
    if (summary) conv.summary = summary.length > 4000 ? summary.slice(0, 3997) + '...' : summary;
    if (emptyMessages) conv.emptyMessages = emptyMessages;
    conv.searchText = buildSearchText(conv);
    result.conversations.push(conv);
  });
  result.parts = [{ kind: 'conversations', count: result.conversations.length }];
  return result;
}
