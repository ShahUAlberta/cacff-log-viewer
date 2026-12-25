/** Shared data shapes. Everything here lives only in browser memory. */

export type BlockKind = 'text' | 'thinking' | 'tool_use' | 'tool_result' | 'image' | 'attachment' | 'notice' | 'other';

export interface Block {
  kind: BlockKind;
  text: string;
  /** Name of the tool, for tool_use and (when known) tool_result blocks. */
  toolName?: string;
  /** True when a tool reported an error. */
  isError?: boolean;
  /** Id that links a tool result to the tool call that caused it. */
  toolUseId?: string;
  /** Plain name of the connected app the tool belongs to, for example "Gmail". */
  appName?: string;
  /** Short readable status for a tool step, when the export has one. */
  statusText?: string;
  /** True when a thinking block holds a summary, because the full thinking is hidden. */
  isSummary?: boolean;
}

export type Role = 'user' | 'assistant' | 'system';

export interface Usage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export interface Message {
  id: string;
  role: Role;
  /** ISO 8601 timestamp, when the log has one. */
  timestamp?: string;
  blocks: Block[];
  model?: string;
  usage?: Usage;
}

export type Source = 'claude-code' | 'claude-ai';

export interface Conversation {
  id: string;
  title: string;
  source: Source;
  /** File the conversation came from. */
  fileName: string;
  /** Working folder for Claude Code sessions. */
  project?: string;
  startedAt?: string;
  updatedAt?: string;
  messages: Message[];
  /** Short summary written by Claude, when the export has one. */
  summary?: string;
  /** Replies that were stopped or empty, and so are not shown. */
  emptyMessages?: number;
  /** Lower-case copy of all text, used for fast searching. */
  searchText: string;
}

/** A part of a Claude export that was recognised. */
export type PartKind =
  | 'conversations'
  | 'claude-code'
  | 'manifest'
  | 'cloud-sessions'
  | 'design-chats'
  | 'projects'
  | 'memories'
  | 'shared-items'
  | 'account'
  | 'feedback';

export interface PartFound {
  kind: PartKind;
  /** How many items the part holds (chats, projects, files and so on). */
  count: number;
}

export interface ParseResult {
  conversations: Conversation[];
  /** Lines or items that could not be read and were skipped. */
  skipped: number;
  /** Total lines or items looked at. */
  total: number;
  /** Files that were read. */
  files: string[];
  /** Plain-language notes about problems, shown to the user. */
  warnings: string[];
  /** Export parts that were recognised, including ones this version cannot show yet. */
  parts?: PartFound[];
  /** Files inside a zip that no reader recognised. */
  unknownFiles?: number;
}

export type ProgressFn = (fraction: number, label: string) => void;
