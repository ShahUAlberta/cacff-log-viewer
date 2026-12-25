/**
 * Readers for the parts of a Claude export that are not ordinary website chats:
 * cloud Claude Code, Claude Design chats, projects, memory, shared items and sign-in history.
 */
import { labelled, t } from '../i18n';
import type { Block, Conversation, MemoryFile, Message, ParseResult, PartKind, Project, Records, Routine, RoutineRun, SharedItem, SignIn } from '../types';
import { clipText, contentToText, isObject, linkToolResults, makeTitle, num, str } from './content';
import { toolTarget } from './target';

type Obj = Record<string, unknown>;

export function listOf(v: unknown): Obj[] {
  return Array.isArray(v) ? v.filter(isObject) : [];
}

function result(fileName: string, kind: PartKind, count: number, records?: Partial<Records>, conversations: Conversation[] = []): ParseResult {
  return { conversations, skipped: 0, total: 0, files: [fileName], warnings: [], parts: [{ kind, count }], records };
}

const text = (v: unknown, max = 100_000) => {
  const s = str(v);
  return s ? clipText(s).slice(0, max) : undefined;
};

/* ---------- Cloud Claude Code ---------- */

/** Tool input in cloud sessions is JSON kept as text. It is read back into an object when possible. */
function parseInput(input: unknown): unknown {
  if (typeof input !== 'string') return input;
  try {
    return JSON.parse(input);
  } catch {
    return input;
  }
}

function pretty(v: unknown): string {
  if (v === undefined) return '';
  if (typeof v === 'string') return v;
  try {
    return JSON.stringify(v, null, 2);
  } catch {
    return String(v);
  }
}

function cloudTranscripts(records: Obj[], fileName: string): Conversation[] {
  const sessions = new Map<string, Message[]>();
  records.forEach((r, i) => {
    const sessionId = str(r.session_id);
    if (!sessionId) return;
    const blocks: Block[] = [];
    for (const part of listOf(r.content)) {
      const type = str(part.type);
      const body = contentToText(part.content) || str(part.text) || '';
      // A long step can be split across records. The next piece carries on the last block.
      if (part.continues_previous_block === true && blocks.length) {
        blocks[blocks.length - 1].text = clipText(blocks[blocks.length - 1].text + body);
        continue;
      }
      if (type === 'tool_use') {
        const input = parseInput(part.input);
        const name = str(part.name) ?? 'unknown tool';
        const block: Block = { kind: 'tool_use', toolName: name, text: clipText(pretty(input)), toolUseId: str(part.tool_use_id) ?? str(part.id) };
        const target = toolTarget(name, input);
        if (target) block.target = target;
        blocks.push(block);
      } else if (type === 'tool_result') {
        blocks.push({ kind: 'tool_result', text: clipText(body), isError: part.is_error === true, toolUseId: str(part.tool_use_id) });
      } else if (body.trim()) {
        blocks.push({ kind: 'text', text: clipText(body) });
      }
    }
    if (blocks.length === 0) return;
    const role = str(r.role) === 'user' ? 'user' : str(r.role) === 'assistant' ? 'assistant' : 'system';
    const list = sessions.get(sessionId) ?? [];
    list.push({ id: `${sessionId}-${i}`, role, timestamp: str(r.created_at), blocks });
    sessions.set(sessionId, list);
  });
  const out: Conversation[] = [];
  for (const [sessionId, messages] of sessions) {
    linkToolResults(messages);
    const stamps = messages.map((m) => m.timestamp).filter((x): x is string => !!x).sort();
    out.push({
      id: `cloud:${sessionId}`,
      // The store gives this a better title when it knows which scheduled task started the session.
      title: t('Cloud session'),
      source: 'claude-cloud',
      fileName,
      startedAt: stamps[0],
      updatedAt: stamps[stamps.length - 1],
      messages,
      cloudSessionId: sessionId,
    });
  }
  return out;
}

/** Posts in a shared work space, shown as one conversation with replies under the post they answer. */
function channelPosts(records: Obj[], fileName: string): Conversation[] {
  const posts = records.filter((r) => str(r.message_id));
  if (posts.length === 0) return [];
  const byTime = (a: Obj, b: Obj) => (str(a.created_at) ?? '').localeCompare(str(b.created_at) ?? '');
  const roots = posts.filter((p) => !str(p.thread_root_message_id) || str(p.thread_root_message_id) === str(p.message_id)).sort(byTime);
  const replies = new Map<string, Obj[]>();
  for (const p of posts) {
    const root = str(p.thread_root_message_id);
    if (!root || root === str(p.message_id)) continue;
    replies.set(root, [...(replies.get(root) ?? []), p]);
  }
  const rootIds = new Set(roots.map((r) => str(r.message_id)));
  const ordered: { post: Obj; reply: boolean }[] = [];
  for (const r of roots) {
    ordered.push({ post: r, reply: false });
    for (const reply of (replies.get(str(r.message_id)!) ?? []).sort(byTime)) ordered.push({ post: reply, reply: true });
  }
  // Replies whose first post is missing are still shown, at the end.
  for (const [root, list] of replies) if (!rootIds.has(root)) for (const reply of list.sort(byTime)) ordered.push({ post: reply, reply: true });

  const messages: Message[] = [];
  for (const { post, reply } of ordered) {
    const blocks: Block[] = [];
    const notice = isObject(post.notice) ? str(post.notice.text) : undefined;
    if (str(post.body_format) === 'notice' || notice) {
      const body = notice ?? str(post.text) ?? '';
      if (body.trim()) blocks.push({ kind: 'notice', text: clipText(body) });
    } else {
      const body = str(post.text) ?? '';
      if (body.trim()) blocks.push({ kind: 'text', text: clipText(body) });
    }
    for (const a of listOf(post.attachments)) blocks.push({ kind: 'attachment', text: `[${labelled(t('Attached file'), str(a.name) ?? str(a.filename) ?? t('file'))}]` });
    if (blocks.length === 0) continue;
    const fromAgent = !!str(post.author_agent_id);
    const message: Message = { id: str(post.message_id)!, role: fromAgent ? 'assistant' : 'user', timestamp: str(post.created_at), blocks };
    message.author = `${fromAgent ? t('An agent') : t('A person')}${reply ? `, ${t('in reply')}` : ''}`;
    messages.push(message);
  }
  if (messages.length === 0) return [];
  // The folder name tells shared spaces apart when there is more than one.
  const folder = /([^/›]+)\/messages\.json$/i.exec(fileName)?.[1]?.trim();
  const stamps = messages.map((m) => m.timestamp).filter((x): x is string => !!x).sort();
  return [
    {
      id: `channel:${folder ?? fileName}`,
      title: t('Posts in a shared space'),
      source: 'claude-cloud',
      fileName,
      project: folder,
      startedAt: stamps[0],
      updatedAt: stamps[stamps.length - 1],
      messages,
    },
  ];
}

export function parseCloud(v: unknown, fileName: string): ParseResult {
  const records = isObject(v) ? listOf(v.claude_code_cloud) : [];
  const first = records[0] ?? {};
  // The files in this part all look alike from the outside. They are told apart by their fields.
  if (records.some((r) => Array.isArray(r.content) && str(r.session_id))) {
    const conversations = cloudTranscripts(records, fileName);
    return result(fileName, 'cloud-sessions', conversations.length, undefined, conversations);
  }
  if (records.some((r) => str(r.message_id))) {
    const conversations = channelPosts(records, fileName);
    return result(fileName, 'cloud-sessions', 0, undefined, conversations);
  }
  if (str(first.routine_id) && (str(first.session_id) || 'status' in first || 'scheduled_for' in first)) {
    const routineRuns: RoutineRun[] = records
      .filter((r) => str(r.routine_id))
      .map((r) => ({ routineId: str(r.routine_id)!, sessionId: str(r.session_id), scheduledFor: str(r.scheduled_for), startedAt: str(r.started_at), finishedAt: str(r.finished_at), status: str(r.status) }));
    return result(fileName, 'cloud-sessions', 0, { routineRuns });
  }
  if (str(first.routine_id)) {
    const routines: Routine[] = records
      .filter((r) => str(r.routine_id))
      .map((r) => {
        const schedule = isObject(r.schedule) ? r.schedule : {};
        return { id: str(r.routine_id)!, name: str(r.name)?.trim() || t('Unnamed task'), prompt: text(r.prompt, 20_000), cron: str(schedule.cron), runOnceAt: str(schedule.run_once_at), enabled: r.enabled !== false };
      });
    return result(fileName, 'cloud-sessions', 0, { routines });
  }
  if (str(first.path) && 'content' in first && ('channel' in first || 'memory' in first)) {
    // Memory files kept by a shared space. They are as private as any other memory.
    const files: MemoryFile[] = records.filter((r) => str(r.path)).map((r) => ({ path: labelled(t('Shared space'), str(r.path)!), content: text(r.content) ?? '', updatedAt: str(r.updated_at) ?? str(r.saved_at) }));
    return result(fileName, 'cloud-sessions', 0, { memories: { files, projects: [] } });
  }
  // Agents, file lists, space settings and memberships: recognised, nothing kept.
  return result(fileName, 'cloud-sessions', 0);
}

/* ---------- Claude Design chats ---------- */

export function parseDesignChat(v: unknown, fileName: string): ParseResult {
  if (!isObject(v)) return result(fileName, 'design-chats', 0);
  const messages: Message[] = [];
  listOf(v.messages).forEach((raw, i) => {
    const c = isObject(raw.content) ? raw.content : {};
    const blocks: Block[] = [];
    for (const b of listOf(c.contentBlocks)) {
      const type = str(b.type);
      if (type === 'text') {
        const body = str(b.text) ?? '';
        if (body.trim()) blocks.push({ kind: 'text', text: clipText(body) });
      } else if (type === 'thinking') {
        const body = str(b.text) ?? str(b.thinking) ?? '';
        if (body.trim()) blocks.push({ kind: 'thinking', text: clipText(body) });
      } else if (type === 'tool_call' && isObject(b.toolCall)) {
        // Design chats keep the call and its result together. They are split so they read like other tools.
        const call = b.toolCall;
        const name = str(call.name) ?? 'unknown tool';
        const id = str(call.id);
        const use: Block = { kind: 'tool_use', toolName: name, text: clipText(pretty(call.input)), toolUseId: id };
        const target = toolTarget(name, call.input);
        if (target) use.target = target;
        blocks.push(use);
        const output = pretty(call.output);
        if (output.trim()) blocks.push({ kind: 'tool_result', toolName: name, text: clipText(output), toolUseId: id });
      } else if (type === 'error') {
        blocks.push({ kind: 'other', text: `[${str(b.text) ? labelled(t('An error happened here'), str(b.text)!) : t('An error happened here')}]` });
      }
    }
    if (blocks.length === 0) {
      const body = str(c.content) ?? '';
      if (body.trim()) blocks.push({ kind: 'text', text: clipText(body) });
    }
    for (const a of listOf(c.attachments)) blocks.push({ kind: 'attachment', text: `[${labelled(t('Attached file'), str(a.name) ?? str(a.path) ?? t('file'))}]` });
    if (blocks.length === 0) return;
    const role = str(raw.role) === 'user' ? 'user' : str(raw.role) === 'assistant' ? 'assistant' : 'system';
    const message: Message = { id: str(raw.uuid) ?? `design-${i}`, role, timestamp: str(raw.created_at) ?? str(c.timestamp), blocks };
    const tokens = num(c.turnInputTokens);
    if (tokens) message.usage = { input: tokens, output: 0, cacheRead: 0, cacheWrite: 0 };
    messages.push(message);
  });
  const project = isObject(v.project) ? str(v.project.name) : undefined;
  const conv: Conversation = {
    id: `design:${str(v.uuid) ?? fileName}`,
    title: makeTitle(str(v.title)?.trim() || undefined),
    source: 'claude-design',
    fileName,
    project,
    startedAt: str(v.created_at) ?? messages[0]?.timestamp,
    updatedAt: str(v.updated_at) ?? messages[messages.length - 1]?.timestamp,
    messages,
  };
  return result(fileName, 'design-chats', 1, undefined, [conv]);
}

/* ---------- Projects ---------- */

export const isProject = (p: Obj) => Array.isArray(p.docs) && 'prompt_template' in p;

export function parseProjects(v: unknown, fileName: string): ParseResult {
  const raw = Array.isArray(v) ? listOf(v).filter(isProject) : isObject(v) ? [v] : [];
  const projects: Project[] = raw.map((p, i) => ({
    id: str(p.uuid) ?? `${fileName}-${i}`,
    name: str(p.name)?.trim() || t('Unnamed project'),
    description: text(p.description, 5000),
    instructions: text(p.prompt_template),
    createdAt: str(p.created_at),
    updatedAt: str(p.updated_at),
    docs: listOf(p.docs).map((d, j) => ({ id: str(d.uuid) ?? `${i}-${j}`, filename: str(d.filename) ?? t('file'), content: clipText(str(d.content) ?? ''), createdAt: str(d.created_at) })),
  }));
  return result(fileName, 'projects', projects.length, { projects });
}

/* ---------- Memory ---------- */

export function parseMemories(v: unknown, fileName: string): ParseResult {
  if (!isObject(v)) return result(fileName, 'memories', 0);
  const files: MemoryFile[] = listOf(v.memory_files)
    .filter((f) => str(f.path))
    .map((f) => ({ path: str(f.path)!, content: text(f.content) ?? '', updatedAt: str(f.updated_at) }));
  const projects = isObject(v.project_memories)
    ? Object.entries(v.project_memories).flatMap(([projectId, content]) => (typeof content === 'string' && content.trim() ? [{ projectId, content: clipText(content) }] : []))
    : [];
  const summary = text(v.conversations_memory);
  return result(fileName, 'memories', files.length, { memories: { summary: summary?.trim() ? summary : undefined, files, projects } });
}

/* ---------- Pages and artifacts the person made ---------- */

export function parseSharedItems(v: unknown, fileName: string): ParseResult {
  const sharedItems: SharedItem[] = (isObject(v) ? listOf(v.artifacts) : []).map((a, i) => ({
    id: str(a.id) ?? `${fileName}-${i}`,
    title: str(a.title)?.trim() || t('Untitled'),
    kind: str(a.kind),
    type: str(a.type),
    visibility: str(a.visibility),
    views: num(a.view_count),
    publicViews: num(a.public_view_count),
    viewers: num(a.unique_viewer_count),
    createdAt: str(a.created_at),
    updatedAt: str(a.updated_at),
    // The link is left out on purpose. A printed or shared screen must not carry it.
  }));
  return result(fileName, 'shared-items', sharedItems.length, { sharedItems });
}

/* ---------- Account details and sign-in history ---------- */

export function parseAccount(v: unknown, fileName: string): ParseResult {
  if (!isObject(v) || !Array.isArray(v.login_events)) {
    // users.json: name, email and phone. Recognised, and nothing is kept.
    return result(fileName, 'account', 0);
  }
  const signIns: SignIn[] = listOf(v.login_events).map((e) => {
    const place = isObject(e.location_info) ? e.location_info : {};
    const agent = isObject(e.user_agent) ? e.user_agent : {};
    const clean = (x: unknown) => str(x)?.trim().slice(0, 80) || undefined;
    return {
      timestamp: str(e.timestamp),
      method: clean(e.method),
      country: clean(place.country),
      region: clean(place.region),
      city: clean(place.city),
      browser: clean(agent.browser_family),
      os: clean(agent.os_family),
      device: clean(agent.device_family),
      ip: clean(e.ip_address),
      // The account id is never kept.
    };
  });
  return result(fileName, 'account', signIns.length, { signIns });
}


