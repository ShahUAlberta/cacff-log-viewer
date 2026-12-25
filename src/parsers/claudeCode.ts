import { t } from '../i18n';
import type { Conversation, Message, ParseOptions, ParseResult, Role, Usage } from '../types';
import { jsonTooDeep } from '../limits';
import { MAX_BLOCK_CHARS, firstUserText, isObject, linkToolResults, makeTitle, normalizeContent, num, str } from './content';

interface Draft {
  id: string;
  project?: string;
  messages: Message[];
  /** Assistant message id of the last message, used to merge streamed parts. */
  lastApiId?: string;
}

/**
 * Reads Claude Code session logs (.jsonl). Each line is one JSON record.
 * Feed lines one at a time with addLine(), then call finish().
 */
export class ClaudeCodeParser {
  private drafts = new Map<string, Draft>();
  private summaries: { leafUuid?: string; summary: string }[] = [];
  private customTitles = new Map<string, string>();
  skipped = 0;
  total = 0;
  /** Lines skipped because they were nested too deeply. */
  tooDeep = 0;

  private onlySession?: string;
  private toolCap?: number;

  constructor(
    private fileName: string,
    options: ParseOptions = {},
  ) {
    if (options.only?.startsWith('cc:')) {
      this.onlySession = options.only.slice(3);
      // When one session is asked for by name, its tool results are kept whole.
      this.toolCap = MAX_BLOCK_CHARS;
    }
  }

  addLine(raw: string): void {
    const line = raw.trim();
    if (!line) return;
    this.total++;
    // Only long lines can be nested deeply enough to matter, so short lines skip the check.
    if (line.length > 4096 && jsonTooDeep(line)) {
      this.skipped++;
      this.tooDeep++;
      return;
    }
    let rec: unknown;
    try {
      rec = JSON.parse(line);
    } catch {
      this.skipped++;
      return;
    }
    if (!isObject(rec)) {
      this.skipped++;
      return;
    }
    const type = str(rec.type);

    if (type === 'summary') {
      const summary = str(rec.summary);
      if (summary) this.summaries.push({ leafUuid: str(rec.leafUuid), summary });
      return;
    }
    if (type === 'custom-title' || type === 'ai-title') {
      const t = str(rec.customTitle) ?? str(rec.title) ?? str(rec.aiTitle);
      const sid = str(rec.sessionId);
      if (t && sid && (type === 'custom-title' || !this.customTitles.has(sid))) this.customTitles.set(sid, t);
      return;
    }
    if (type !== 'user' && type !== 'assistant' && type !== 'system') {
      // Other record kinds (file snapshots, queue updates and so on) are not part of the chat.
      return;
    }

    const sessionId = str(rec.sessionId) ?? this.fileName;
    if (this.onlySession !== undefined && sessionId !== this.onlySession) return;
    let draft = this.drafts.get(sessionId);
    if (!draft) {
      draft = { id: sessionId, messages: [] };
      this.drafts.set(sessionId, draft);
    }
    if (!draft.project && str(rec.cwd)) draft.project = str(rec.cwd);

    const timestamp = str(rec.timestamp);
    const uuid = str(rec.uuid) ?? `${sessionId}-${this.total}`;

    if (type === 'system') {
      const text = str(rec.content) ?? '';
      if (!text.trim()) return;
      draft.messages.push({ id: uuid, role: 'system', timestamp, blocks: [{ kind: 'text', text }] });
      draft.lastApiId = undefined;
      return;
    }

    const msg = rec.message;
    if (!isObject(msg)) {
      this.skipped++;
      return;
    }

    let role: Role = type === 'assistant' ? 'assistant' : 'user';
    if (rec.isMeta === true) role = 'system';
    const blocks = normalizeContent(msg.content, this.toolCap);
    const apiId = role === 'assistant' ? str(msg.id) : undefined;
    const usage = readUsage(msg.usage);
    const model = str(msg.model);

    // Claude Code writes one line per part of a streamed reply. Join them back together.
    const last = draft.messages[draft.messages.length - 1];
    if (apiId && last && last.role === 'assistant' && draft.lastApiId === apiId) {
      last.blocks.push(...blocks);
      if (usage) last.usage = usage;
      return;
    }

    if (blocks.length === 0 && !usage) return;
    draft.messages.push({
      id: uuid,
      role,
      timestamp,
      blocks,
      model: model && model !== '<synthetic>' ? model : undefined,
      usage,
    });
    draft.lastApiId = apiId;
  }

  finish(): ParseResult {
    const conversations: Conversation[] = [];
    const drafts = [...this.drafts.values()].filter((d) => d.messages.length > 0);
    for (const d of drafts) {
      d.messages = d.messages.filter((m) => m.blocks.length > 0 || m.usage);
      linkToolResults(d.messages);
      const ids = new Set(d.messages.map((m) => m.id));
      const summary =
        this.summaries.findLast((s) => s.leafUuid && ids.has(s.leafUuid))?.summary ??
        (drafts.length === 1 ? this.summaries[this.summaries.length - 1]?.summary : undefined);
      const title = makeTitle(this.customTitles.get(d.id) ?? summary ?? firstUserText(d.messages));
      const stamps = d.messages.map((m) => m.timestamp).filter((t): t is string => !!t);
      const conv: Conversation = {
        id: `cc:${d.id}`,
        title,
        source: 'claude-code',
        fileName: this.fileName,
        project: d.project,
        startedAt: stamps[0],
        updatedAt: stamps[stamps.length - 1],
        messages: d.messages,
      };
      conversations.push(conv);
    }
    return {
      conversations,
      skipped: this.skipped,
      total: this.total,
      files: [this.fileName],
      warnings: this.tooDeep ? [t('{name}: part of this file is built in an unusual way and was skipped.', { name: this.fileName })] : [],
      parts: conversations.length ? [{ kind: 'claude-code', count: conversations.length }] : [],
    };
  }
}

function readUsage(u: unknown): Usage | undefined {
  if (!isObject(u)) return undefined;
  const usage: Usage = {
    input: num(u.input_tokens),
    output: num(u.output_tokens),
    cacheRead: num(u.cache_read_input_tokens),
    cacheWrite: num(u.cache_creation_input_tokens),
  };
  return usage.input || usage.output || usage.cacheRead || usage.cacheWrite ? usage : undefined;
}

/** Convenience wrapper for tests and small files. */
export function parseClaudeCodeText(text: string, fileName = 'session.jsonl', options: ParseOptions = {}): ParseResult {
  const p = new ClaudeCodeParser(fileName, options);
  for (const line of text.split(/\r?\n/)) p.addLine(line);
  return p.finish();
}
