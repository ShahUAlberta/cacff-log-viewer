import { labelled, t } from '../i18n';
import type { Block, Conversation, Message, ParseOptions, ParseResult, Role } from '../types';
import { clipText, firstUserText, isObject, makeTitle, str } from './content';
import { toolTarget } from './target';

/**
 * Reads conversations from a ChatGPT data export (beta).
 *
 * ChatGPT keeps each chat as a tree of messages. When someone edits a message or asks for
 * another answer, the tree branches. The final version is the path that ends at "current_node".
 * OpenAI does not publish this format, so it may change. Conversations read here are marked "Beta".
 */
type Obj = Record<string, unknown>;

export const isChatGptConversation = (v: unknown): v is Obj => isObject(v) && isObject(v.mapping) && ('current_node' in v || 'conversation_id' in v || 'create_time' in v);

function isoFromSeconds(v: unknown): string | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return undefined;
  return new Date(v * 1000).toISOString();
}

function partsToText(parts: unknown): string {
  if (!Array.isArray(parts)) return '';
  return parts
    .map((p) => {
      if (typeof p === 'string') return p;
      if (isObject(p)) {
        const type = str(p.content_type) ?? '';
        if (type.includes('image')) return t('[Picture]');
        if (type.includes('audio')) return str(p.text) ?? t('[Audio]');
        return str(p.text) ?? '';
      }
      return '';
    })
    .filter((s) => s.trim())
    .join('\n');
}

function messageBlocks(msg: Obj): { role: Role; blocks: Block[] } | undefined {
  const author = isObject(msg.author) ? msg.author : {};
  const authorRole = str(author.role) ?? '';
  const content = isObject(msg.content) ? msg.content : {};
  const type = str(content.content_type) ?? 'text';
  const meta = isObject(msg.metadata) ? msg.metadata : {};
  const recipient = str(msg.recipient);
  const blocks: Block[] = [];
  let role: Role = authorRole === 'user' ? 'user' : authorRole === 'assistant' ? 'assistant' : 'system';

  if (type === 'user_editable_context') {
    // The person's custom instructions. Shown as a closed note, like other text the app adds.
    const body = [str(content.user_profile), str(content.user_instructions)].filter(Boolean).join('\n\n');
    if (body.trim()) blocks.push({ kind: 'notice', text: clipText(body) });
    role = 'system';
  } else if (type === 'thoughts' && Array.isArray(content.thoughts)) {
    const body = content.thoughts.map((x) => (isObject(x) ? [str(x.summary), str(x.content)].filter(Boolean).join('\n') : '')).filter(Boolean).join('\n\n');
    if (body.trim()) blocks.push({ kind: 'thinking', text: clipText(body) });
  } else if (type === 'reasoning_recap') {
    // "Thought for 12 seconds". Nothing to read.
  } else if (authorRole === 'tool') {
    const body = str(content.text) ?? str(content.result) ?? partsToText(content.parts);
    if (body.trim()) blocks.push({ kind: 'tool_result', toolName: str(author.name), text: clipText(body) });
    role = 'assistant';
  } else if (authorRole === 'assistant' && (type === 'code' || (recipient && recipient !== 'all'))) {
    // The assistant calling a tool such as the browser or the code runner.
    const body = str(content.text) ?? partsToText(content.parts);
    const name = recipient && recipient !== 'all' ? recipient : 'code';
    const block: Block = { kind: 'tool_use', toolName: name, text: clipText(body) };
    let input: unknown = body;
    try {
      input = JSON.parse(body);
    } catch {
      /* Not JSON. Code or search words. */
    }
    const target = toolTarget(name, input);
    if (target) block.target = target;
    if (body.trim()) blocks.push(block);
  } else {
    const body = str(content.text) ?? partsToText(content.parts);
    if (body.trim()) blocks.push({ kind: 'text', text: clipText(body) });
    for (const a of Array.isArray(meta.attachments) ? meta.attachments.filter(isObject) : []) blocks.push({ kind: 'attachment', text: `[${labelled(t('Attached file'), str(a.name) ?? t('file'))}]` });
  }
  // System messages that the ChatGPT app hides are hidden here too.
  if (role === 'system' && (meta.is_visually_hidden_from_conversation === true || blocks.every((b) => b.kind === 'text'))) return undefined;
  return blocks.length ? { role, blocks } : undefined;
}

export class ChatGptParser {
  private result: ParseResult;
  private index = 0;
  private onlyId?: string;

  constructor(
    private fileName = 'conversations.json',
    options: ParseOptions = {},
  ) {
    this.result = { conversations: [], skipped: 0, total: 0, files: [fileName], warnings: [], parts: [] };
    if (options.only?.startsWith('gpt:')) this.onlyId = options.only.slice(4);
  }

  skip(): void {
    this.result.total++;
    this.result.skipped++;
    this.index++;
  }

  addItem(item: unknown): void {
    const index = this.index++;
    this.result.total++;
    if (!isChatGptConversation(item)) {
      this.result.skipped++;
      return;
    }
    const id = str(item.conversation_id) ?? str(item.id) ?? String(index);
    if (this.onlyId !== undefined && id !== this.onlyId) return;
    const mapping = item.mapping as Record<string, unknown>;
    const node = (nodeId: string | undefined) => (nodeId && isObject(mapping[nodeId]) ? (mapping[nodeId] as Obj) : undefined);

    // The final version: walk from the current node back to the start.
    const finalPath = new Set<string>();
    let cur = str(item.current_node);
    while (cur && node(cur) && !finalPath.has(cur)) {
      finalPath.add(cur);
      cur = str(node(cur)!.parent);
    }
    const hasPath = finalPath.size > 0;

    // Walk the tree from its roots. Earlier versions come before the final one at each branch.
    const roots = Object.keys(mapping).filter((k) => isObject(mapping[k]) && !node(str((mapping[k] as Obj).parent)));
    const messages: Message[] = [];
    const seen = new Set<string>();
    const stack = [...roots].reverse();
    while (stack.length) {
      const nodeId = stack.pop()!;
      if (seen.has(nodeId)) continue;
      seen.add(nodeId);
      const n = node(nodeId);
      if (!n) continue;
      if (isObject(n.message)) {
        const read = messageBlocks(n.message);
        if (read) {
          const meta = isObject(n.message.metadata) ? n.message.metadata : {};
          const message: Message = { id: str(n.message.id) ?? nodeId, role: read.role, timestamp: isoFromSeconds(n.message.create_time), blocks: read.blocks };
          const model = str(meta.model_slug);
          if (model && read.role === 'assistant') message.model = model;
          if (hasPath && !finalPath.has(nodeId)) message.earlier = true;
          messages.push(message);
        }
      }
      const children = Array.isArray(n.children) ? n.children.filter((c): c is string => typeof c === 'string') : [];
      // Pushed in reverse, so the final-path child is pushed first and handled last.
      const ordered = [...children].sort((a, b) => Number(finalPath.has(a)) - Number(finalPath.has(b)));
      for (const c of ordered.reverse()) stack.push(c);
    }

    const conv: Conversation = {
      id: `gpt:${id}`,
      title: makeTitle(str(item.title)?.trim() || firstUserText(messages)),
      source: 'chatgpt',
      fileName: this.fileName,
      startedAt: isoFromSeconds(item.create_time) ?? messages[0]?.timestamp,
      updatedAt: isoFromSeconds(item.update_time) ?? messages[messages.length - 1]?.timestamp,
      messages,
      beta: true,
    };
    this.result.conversations.push(conv);
  }

  finish(): ParseResult {
    this.result.parts = [{ kind: 'chatgpt', count: this.result.conversations.length }];
    return this.result;
  }
}

export function parseChatGptData(data: unknown, fileName = 'conversations.json', options: ParseOptions = {}): ParseResult {
  const parser = new ChatGptParser(fileName, options);
  for (const item of Array.isArray(data) ? data : []) parser.addItem(item);
  return parser.finish();
}
