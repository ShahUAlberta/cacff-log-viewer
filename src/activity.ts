/**
 * "What Claude did": a plain list of the actions an AI agent took in a conversation,
 * with the ones that deserve a closer look marked.
 *
 * The marks are simple rules about what an action can do (delete files, install software,
 * reach the internet, touch passwords). A mark does not mean something went wrong.
 */
import { finalMessages } from './filters';
import type { Conversation, TargetAction } from './types';

export type Risk = 'delete' | 'elevated' | 'install' | 'network' | 'credentials' | 'run-download';

export interface Action {
  /** Position of the message among the final messages, starting at 1. */
  message: number;
  timestamp?: string;
  action: TargetAction;
  value: string;
  tool: string;
  risks: Risk[];
  /** True when the tool reported a problem. */
  failed: boolean;
}

const COMMAND_RISKS: [Risk, RegExp][] = [
  ['run-download', /\|\s*(sudo\s+)?((ba|z|k|da)?sh|python3?|node|perl|ruby|pwsh|powershell)\b|\biex\s*\(|\bInvoke-Expression\b|\beval\s+"?\$\(\s*(curl|wget)/i],
  ['delete', /(^|[\s;&|(])(rm|rmdir|unlink|shred|del|erase|rd)\s|\bRemove-Item\b|\bgit\s+(reset\s+--hard|clean\s+-[a-z]*f|push\s+(-f\b|--force))|\b(drop|truncate)\s+(table|database|schema)\b|\bmkfs(\.\w+)?\b|\bdd\s+if=|\bformat\s+[a-z]:/i],
  ['elevated', /(^|[\s;&|(])sudo\s|(^|[\s;&|(])su\s+-|\brunas\b|\bchmod\s+(-R\s+)?(777|a\+rwx)|\bchown\b|\bStart-Process\b.*-Verb\s+RunAs/i],
  ['install', /\b(npm|pnpm|yarn|bun)\s+(i|install|add|ci)\b|\bnpx\s|\bpip3?\s+install\b|\buv\s+(pip\s+install|add)\b|\b(apt|apt-get|dnf|yum|pacman|zypper|apk)\s+(-\S+\s+)*(install|add|-S)\b|\b(brew|cargo|gem|go|choco|winget|scoop)\s+install\b/i],
  ['network', /(^|[\s;&|(])(curl|wget|nc|ncat|ssh|scp|sftp|ftp|telnet|rsync)\s|\bInvoke-(WebRequest|RestMethod)\b|\biwr\s|https?:\/\//i],
];

const CREDENTIALS = /(^|[\/\\\s"'=])\.env(\.[\w.-]+)?($|[\s"'])|[\/\\]\.ssh([\/\\]|$)|\bid_(rsa|ed25519|ecdsa)\b|[\/\\]\.aws([\/\\]|$)|\bcredentials?(\.\w+)?\b|\.npmrc\b|\.netrc\b|\.pem\b|\.p12\b|\.pfx\b|\.keystore\b|\bsecrets?(\.\w+|[\/\\])|\bpasswords?\b|\bkeychain\b|\bwallet\.dat\b|[\/\\]\.gnupg([\/\\]|$)|\bapi[_-]?keys?\b|\btokens?\.(json|txt)\b/i;

function risksFor(action: TargetAction, value: string): Risk[] {
  const risks = new Set<Risk>();
  if (action === 'run') for (const [risk, re] of COMMAND_RISKS) if (re.test(value)) risks.add(risk);
  if (action === 'fetch') risks.add('network');
  if (action === 'delete') risks.add('delete');
  if ((action === 'read' || action === 'write' || action === 'edit' || action === 'run' || action === 'other') && CREDENTIALS.test(value)) risks.add('credentials');
  return [...risks];
}

/** Every action in a conversation, in order. */
export function listActions(conv: Conversation): Action[] {
  const actions: Action[] = [];
  const failedIds = new Set<string>();
  const messages = finalMessages(conv);
  for (const m of messages) for (const b of m.blocks) if (b.kind === 'tool_result' && b.isError && b.toolUseId) failedIds.add(b.toolUseId);
  messages.forEach((m, i) => {
    for (const b of m.blocks) {
      if (b.kind !== 'tool_use' || !b.target) continue;
      actions.push({
        message: i + 1,
        timestamp: m.timestamp,
        action: b.target.action,
        value: b.target.value,
        tool: b.toolName ?? '',
        risks: risksFor(b.target.action, b.target.value),
        failed: !!b.toolUseId && failedIds.has(b.toolUseId),
      });
    }
  });
  return actions;
}

export interface Changes {
  filesWritten: string[];
  filesEdited: string[];
  filesRead: number;
  commands: number;
  webPages: string[];
  searches: number;
  apps: string[];
  agents: number;
}

const unique = (list: string[]) => [...new Set(list)];

/** A short account of what changed and what was touched. */
export function summarize(actions: Action[]): Changes {
  const of = (a: TargetAction) => actions.filter((x) => x.action === a);
  return {
    filesWritten: unique(of('write').map((x) => x.value)),
    filesEdited: unique(of('edit').map((x) => x.value)),
    filesRead: unique(of('read').map((x) => x.value)).length,
    commands: of('run').length,
    webPages: unique(of('fetch').map((x) => x.value)),
    searches: of('search').length,
    apps: unique(of('app').map((x) => x.value.split(':')[0])),
    agents: of('agent').length,
  };
}
