/** Shared data shapes. Everything here lives only in browser memory. */

export type BlockKind = 'text' | 'thinking' | 'tool_use' | 'tool_result' | 'image' | 'attachment' | 'other';

export interface Block {
  kind: BlockKind;
  text: string;
  /** Name of the tool, for tool_use and (when known) tool_result blocks. */
  toolName?: string;
  /** True when a tool reported an error. */
  isError?: boolean;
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
  /** Lower-case copy of all text, used for fast searching. */
  searchText: string;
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
}

export type ProgressFn = (fraction: number, label: string) => void;
