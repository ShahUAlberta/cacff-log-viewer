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
  /** Characters left out of `text` to save memory. The full text can be read again from the file. */
  cut?: number;
  /** Web pages a reply cites. Shown as plain text, never as links. */
  sources?: WebSource[];
  /** The text inside an attached file, when the export has it. */
  detail?: string;
  /** How long a tool step took, in milliseconds. */
  durationMs?: number;
  /** What a tool call acted on: a file, a command, a web address and so on. */
  target?: Target;
}

export interface WebSource {
  url: string;
  title?: string;
}

export type TargetAction = 'read' | 'write' | 'edit' | 'delete' | 'run' | 'fetch' | 'search' | 'app' | 'agent' | 'other';

export interface Target {
  action: TargetAction;
  /** The file path, command, web address or search words. */
  value: string;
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
  /** True for an earlier version of a message that was later edited or retried. */
  earlier?: boolean;
  /** Who wrote it, when it is not simply the person or Claude: for example an agent in a shared space. */
  author?: string;
}

export type Source = 'claude-code' | 'claude-ai' | 'claude-cloud' | 'claude-design' | 'chatgpt';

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
  /** Cloud Claude Code: the session id, used to find the scheduled task that started it. */
  cloudSessionId?: string;
  /** Cloud Claude Code: name of the scheduled task that started this session. */
  routineName?: string;
  /** Cloud Claude Code: how the run ended, for example "succeeded" or "failed". */
  runStatus?: string;
  /** True when this reader is new and the format may change. */
  beta?: boolean;
}

/* ---------- Other parts of an export. They never mix with conversations. ---------- */

export interface ProjectDoc {
  id: string;
  filename: string;
  content: string;
  createdAt?: string;
}

export interface Project {
  id: string;
  name: string;
  description?: string;
  /** The project's custom instructions. */
  instructions?: string;
  createdAt?: string;
  updatedAt?: string;
  docs: ProjectDoc[];
}

/** A scheduled task that runs Claude in the cloud on its own. */
export interface Routine {
  id: string;
  name: string;
  prompt?: string;
  cron?: string;
  runOnceAt?: string;
  enabled: boolean;
}

export interface RoutineRun {
  routineId: string;
  sessionId?: string;
  scheduledFor?: string;
  startedAt?: string;
  finishedAt?: string;
  status?: string;
}

export interface MemoryFile {
  path: string;
  content: string;
  updatedAt?: string;
}

/** What Claude remembers about the person. The most private part of an export. */
export interface Memories {
  summary?: string;
  files: MemoryFile[];
  projects: { projectId: string; content: string }[];
}

/** A page or artifact the person made. Links are never kept. */
export interface SharedItem {
  id: string;
  title: string;
  kind?: string;
  type?: string;
  visibility?: string;
  views: number;
  publicViews: number;
  viewers: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface SignIn {
  timestamp?: string;
  method?: string;
  country?: string;
  region?: string;
  city?: string;
  browser?: string;
  os?: string;
  device?: string;
  /** Shown only behind "Show technical details". Never saved or printed. */
  ip?: string;
}

export interface Records {
  projects: Project[];
  routines: Routine[];
  routineRuns: RoutineRun[];
  memories: Memories | null;
  sharedItems: SharedItem[];
  signIns: SignIn[];
}

/** Counts for the "Your export" screen. No content. */
export interface Overview {
  conversations: { source: Source; count: number }[];
  projects: number;
  projectDocs: number;
  routines: number;
  failedRuns: number;
  memoryFiles: number;
  hasMemorySummary: boolean;
  sharedItems: number;
  publicItems: number;
  signIns: number;
  flaggedSignIns: number;
  feedback: number;
}

/** The light details of a conversation that the page keeps for its list. */
export interface ConversationInfo {
  id: string;
  title: string;
  source: Source;
  fileName: string;
  updatedAt?: string;
  startedAt?: string;
  messageCount: number;
  beta?: boolean;
}

/** A conversation that matches the current search and dates. */
export interface Hit {
  id: string;
  /** Number of times the search words appear. Zero when there is no search. */
  matches: number;
}

/** What the page is told after files are read. The conversations themselves stay in the worker. */
export interface LoadSummary {
  /** Conversations found in the files just read. */
  found: number;
  skipped: number;
  total: number;
  files: string[];
  warnings: string[];
  parts: PartFound[];
  unknownFiles: number;
  /** Every conversation now open, newest first. */
  index: ConversationInfo[];
}

/** Options for reading a file. */
export interface ParseOptions {
  /** Read only this conversation (its full id), and keep its tool results whole. */
  only?: string;
}

/** The parts of a File that the readers need. */
export interface FileLike {
  name: string;
  size: number;
  stream(): ReadableStream<Uint8Array>;
}

/** A part of a Claude export that was recognised. */
export type PartKind =
  | 'conversations'
  | 'claude-code'
  | 'chatgpt'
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
  /** Other parts of the export: projects, scheduled tasks, memory and so on. */
  records?: Partial<Records>;
}

export type ProgressFn = (fraction: number, label: string) => void;
