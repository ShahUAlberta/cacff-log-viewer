import { inDateRange } from './filters';
import { showHidden } from './hiddenChars';
import { formatDateTime, k, labelled, t } from './i18n';
import type { Block, Conversation, Message, Source } from './types';

export interface ExportOptions {
  includeThinking: boolean;
  includeTools: boolean;
  /** Optional date range (YYYY-MM-DD, local time). Dated messages outside it are left out. */
  from?: string;
  to?: string;
  /** Also save earlier versions of messages that were edited or tried again. */
  includeEarlier?: boolean;
}

/**
 * Makes text from a log safe to put in a Markdown file.
 * Hidden characters become visible markers. The start of anything that looks like an HTML tag is
 * written as &lt;, so a program that turns the Markdown into a web page shows it as text instead of running it.
 */
export function safeMarkdown(text: string): string {
  return showHidden(text).replace(/<(?=[A-Za-z/!?])/g, '&lt;');
}

/** Wraps text in a code fence that is longer than any run of backticks inside it. Inside a fence, nothing runs. */
function fence(text: string, lang = ''): string {
  const shown = showHidden(text);
  const longest = Math.max(2, ...[...shown.matchAll(/`+/g)].map((m) => m[0].length));
  const f = '`'.repeat(longest + 1);
  return `${f}${lang}\n${shown}\n${f}`;
}

function quote(text: string): string {
  return safeMarkdown(text)
    .split('\n')
    .map((l) => `> ${l}`)
    .join('\n');
}

/** The English name of who is speaking. Pass it through t() to show it. */
export function speaker(m: Message): string {
  if (m.role === 'user') return k('You');
  if (m.role === 'assistant') return k('Claude');
  return k('System note');
}

export function sourceName(source: Source): string {
  switch (source) {
    case 'claude-code':
      return t('Claude Code');
    case 'claude-cloud':
      return t('Claude Code in the cloud');
    case 'claude-design':
      return t('Claude Design');
    case 'chatgpt':
      return t('ChatGPT');
    default:
      return t('Claude website');
  }
}

function blockToMarkdown(b: Block, o: ExportOptions): string | null {
  switch (b.kind) {
    case 'thinking':
      return o.includeThinking ? `**${labelled(b.isSummary ? t("Summary of Claude's thinking") : t("Claude's thinking"))}**\n\n${quote(b.text)}` : null;
    case 'tool_use': {
      const name = safeMarkdown(b.toolName ?? t('unknown'));
      const title = b.appName ? t('Claude used {app}: {tool}', { app: safeMarkdown(b.appName), tool: name }) : t('Claude used a tool: {tool}', { tool: name });
      return o.includeTools ? `**${title}**\n\n${fence(b.text, 'json')}` : null;
    }
    case 'tool_result': {
      const from = b.toolName ? t('Tool result from {tool}', { tool: safeMarkdown(b.toolName) }) : t('Tool result');
      return o.includeTools ? `**${labelled(`${from}${b.isError ? ` (${t('error')})` : ''}`)}**\n\n${fence(b.text)}` : null;
    }
    case 'notice':
      return o.includeTools ? `**${labelled(t('Instructions added by the Claude app'))}**\n\n${quote(b.text)}` : null;
    case 'attachment': {
      const note = safeMarkdown(b.text);
      return b.detail && o.includeTools ? `${note}\n\n${fence(b.detail)}` : note;
    }
    default: {
      let out = safeMarkdown(b.text);
      if (b.sources?.length) {
        // Web addresses go in code marks, so they stay plain text and are not turned into links.
        out += `\n\n**${labelled(t('Web pages Claude cited'))}**\n\n${b.sources.map((s) => `- ${s.title ? `${safeMarkdown(s.title)}: ` : ''}\`${showHidden(s.url).replace(/`/g, '')}\``).join('\n')}`;
      }
      return out;
    }
  }
}

/** Turns one conversation into a Markdown document. */
export function conversationToMarkdown(c: Conversation, o: ExportOptions): string {
  const lines: string[] = [`# ${safeMarkdown(c.title)}`, ''];
  lines.push(`- ${labelled(t('Source'), sourceName(c.source))}`);
  if (c.project) lines.push(`- ${t('Folder: {folder}', { folder: safeMarkdown(c.project) })}`);
  if (c.startedAt) lines.push(`- ${t('Started: {when}', { when: formatDateTime(c.startedAt) })}`);
  if (c.updatedAt) lines.push(`- ${t('Last message: {when}', { when: formatDateTime(c.updatedAt) })}`);
  const ranged = !!(o.from || o.to);
  if (ranged) lines.push(`- ${t('Only messages inside the chosen date range are included')}`);
  lines.push(`- ${t('Saved with the CACFF Claude Log Viewer')}`, '');
  for (const m of c.messages) {
    if (m.earlier && !o.includeEarlier) continue;
    if (ranged && m.timestamp && !inDateRange(m.timestamp, o.from, o.to)) continue;
    const parts = m.blocks.map((b) => blockToMarkdown(b, o)).filter((x): x is string => x !== null && x.trim() !== '');
    if (parts.length === 0) continue;
    const when = formatDateTime(m.timestamp);
    const who = m.author ? safeMarkdown(m.author) : t(speaker(m));
    lines.push('---', '', `## ${who}${m.earlier ? ` (${t('Earlier version')})` : ''}${when ? ` (${when})` : ''}`, '', parts.join('\n\n'), '');
  }
  return lines.join('\n');
}
