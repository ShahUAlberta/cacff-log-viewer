import { readFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { ALL_TYPES, conversationMatchCount, makeMatcher, visibleBlocks } from '../src/filters';
import { MAX_JSON_DEPTH, MAX_ZIP_FILES, jsonTooDeep } from '../src/limits';
import { conversationToMarkdown } from '../src/markdown';
import { mergeResults, parseBytes, parseClaudeAiData, parseClaudeCodeText } from '../src/parsers';
import { UNKNOWN_PART_NOTE, firstSentence } from '../src/parsers/content';
import { findReader } from '../src/parsers/registry';
import { computeStats } from '../src/stats';
import type { Records } from '../src/types';
import * as fx from './fixtures/exportParts';

const json = (v: unknown) => strToU8(JSON.stringify(v));
const sample: unknown = JSON.parse(readFileSync(new URL('../samples/claude-ai-conversations.json', import.meta.url), 'utf8'));
const newConv = () => parseClaudeAiData(sample).conversations.find((c) => c.id === 'ai:sample-conv-0003')!;

describe('format registry', () => {
  it('recognises every export part from its content, not its file name', () => {
    const cases: [unknown, string][] = [
      [fx.manifest, 'manifest'],
      [fx.conversationsPart('a'), 'conversations'],
      [fx.cloudTranscripts, 'cloud-sessions'],
      [fx.cloudRoutines, 'cloud-sessions'],
      [fx.designChat, 'design-chats'],
      [fx.project, 'projects'],
      [fx.memories, 'memories'],
      [fx.frames, 'shared-items'],
      [fx.loginHistory, 'account'],
      [fx.users, 'account'],
    ];
    for (const [value, kind] of cases) expect(findReader(value, 'anything.json')?.id).toBe(kind);
  });

  it('recognises nothing in a file that is not part of an export', () => {
    expect(findReader({ hello: 'world' }, 'x.json')).toBeUndefined();
    expect(findReader([1, 2, 3], 'x.json')).toBeUndefined();
  });

  it('keeps the field lists the readers depend on (contract test)', () => {
    const keys = (v: object) => Object.keys(v).sort();
    expect(keys(fx.manifest)).toEqual(fx.contract.manifest);
    expect(keys(fx.manifest.data_files[0])).toEqual(fx.contract.manifestFile);
    expect(keys(fx.conversationsPart('a')[0])).toEqual(fx.contract.conversation);
    expect(keys(fx.conversationsPart('a')[0].chat_messages[0])).toEqual(fx.contract.message);
    expect(keys(fx.memories)).toEqual(fx.contract.memories);
    expect(keys(fx.loginHistory)).toEqual(fx.contract.loginHistory);
    expect(keys(fx.loginHistory.login_events[0])).toEqual(fx.contract.loginEvent);
    expect(keys(fx.users[0])).toEqual(fx.contract.user);
    expect(keys(fx.project)).toEqual(fx.contract.project);
    expect(keys(fx.designChat)).toEqual(fx.contract.designChat);
    expect(keys(fx.cloudTranscripts)).toEqual(fx.contract.cloud);
    expect(keys(fx.frames)).toEqual(fx.contract.frames);
    expect(keys(fx.frames.artifacts[0])).toEqual(fx.contract.frame);
  });
});

describe('the manifest file', () => {
  it('is explained in plain words and its links are never kept', () => {
    const r = parseBytes('manifest-2026.json', json(fx.manifest));
    expect(r.conversations).toHaveLength(0);
    expect(r.warnings[0]).toMatch(/list of your downloads/);
    expect(r.warnings[0]).toMatch(/24 hours/);
    expect(JSON.stringify(r)).not.toContain(fx.PRIVATE_MARK);
    expect(JSON.stringify(r)).not.toContain('https://');
  });
});

describe('export part zips', () => {
  const zips = {
    'conversations-000.zip': zipSync({ 'conversations.json': json(fx.conversationsPart('a')) }),
    'conversations-001.zip': zipSync({ 'conversations.json': json(fx.conversationsPart('b')) }),
    'memories-000.zip': zipSync({ 'memories.json': json(fx.memories) }),
    'light_metadata-000.zip': zipSync({ 'users.json': json(fx.users), 'login_history.json': json(fx.loginHistory) }),
    'projects-000.zip': zipSync({ 'a.json': json(fx.project), 'b.json': json({ ...fx.project, uuid: 'fake-project-2' }) }),
    'design_chats-000.zip': zipSync({ 'fake-design.json': json(fx.designChat) }),
    'claude_code_cloud-000.zip': zipSync({ 'channel_session_transcripts.json': json(fx.cloudTranscripts), 'routines.json': json(fx.cloudRoutines), 'routine_runs.json': json(fx.cloudRuns), 'agents.json': json(fx.cloudAgents), 'team-space/messages.json': json(fx.cloudPosts) }),
    'frames-000.zip': zipSync({ 'frames.json': json(fx.frames) }),
    'feedback-000.zip': zipSync({ 'feedback.json': json([{ rating: 'good' }]) }),
  };
  const all = mergeResults(Object.entries(zips).map(([name, bytes]) => parseBytes(name, bytes)));
  const count = (kind: string) => all.parts?.find((p) => p.kind === kind)?.count;

  it('merges several conversation parts opened together', () => {
    expect(all.conversations.filter((c) => c.source === 'claude-ai').map((c) => c.id).sort()).toEqual(['ai:fake-conv-a', 'ai:fake-conv-b']);
    expect(count('conversations')).toBe(2);
  });

  it('says which other parts were found', () => {
    expect(count('memories')).toBe(2);
    expect(count('account')).toBe(3);
    expect(count('projects')).toBe(2);
    expect(count('design-chats')).toBe(1);
    expect(count('cloud-sessions')).toBe(2);
    expect(count('shared-items')).toBe(2);
    expect(count('feedback')).toBe(1);
    expect(all.warnings).toEqual([]);
  });

  it('never keeps links, email addresses, names or account ids', () => {
    const text = JSON.stringify(all);
    expect(text).not.toContain(fx.NEVER_MARK);
    expect(text).not.toContain('Sample Person');
    expect(text).not.toContain('fake-account');
    expect(text).not.toContain('555 0100');
  });

  it('keeps the other parts as records, apart from the conversations', () => {
    const r = all.records as Records;
    expect(r.projects.map((p) => p.name)).toEqual(['Garden plan', 'Garden plan']);
    expect(r.projects[0].docs[0].filename).toBe('notes.md');
    expect(r.memories!.files.map((f) => f.path)).toEqual(['/profile.md', '/topics/garden.md']);
    expect(r.memories!.projects).toHaveLength(1);
    expect(r.sharedItems.map((x) => x.title)).toEqual(['Budget', 'Flyer']);
    expect(r.signIns).toHaveLength(3);
    expect(r.routines[0]).toMatchObject({ id: 'fake-routine', name: 'Morning check', cron: '0 6 * * *', enabled: true });
    expect(r.routineRuns).toHaveLength(2);
    // Nothing private leaks into the conversations themselves.
    expect(JSON.stringify(all.conversations.filter((c) => c.source === 'claude-ai'))).not.toContain(fx.PRIVATE_MARK);
  });

  it('reads cloud sessions, shared space posts and design chats as conversations', () => {
    const cloud = all.conversations.find((c) => c.id === 'cloud:fake-session-1')!;
    expect(cloud.source).toBe('claude-cloud');
    expect(cloud.messages[0].blocks[0]).toMatchObject({ kind: 'tool_use', toolName: 'WebFetch', target: { action: 'fetch', value: 'https://example.com' } });
    expect(cloud.messages[1].blocks[0]).toMatchObject({ kind: 'tool_result', toolName: 'WebFetch' });
    const posts = all.conversations.find((c) => c.id === 'channel:team-space')!;
    // The reply sits under the post it answers, before the later notice.
    expect(posts.messages.map((m) => m.blocks[0].text)).toEqual(['Morning report is ready', 'Thanks. Please also check the calendar.', 'A task was paused']);
    expect(posts.messages[0].author).toBe('An agent');
    expect(posts.messages[2].blocks[0].kind).toBe('notice');
    const design = all.conversations.find((c) => c.id === 'design:fake-design')!;
    expect(design).toMatchObject({ source: 'claude-design', title: 'Poster', project: 'Posters' });
    expect(design.messages[1].blocks.map((b) => b.kind)).toEqual(['thinking', 'tool_use', 'tool_result', 'text']);
    expect(design.messages[0].usage?.input).toBe(12);
  });

  it('does not count a conversation twice when the same part is opened twice', () => {
    const twice = mergeResults([parseBytes('a.zip', zips['conversations-000.zip']), parseBytes('b.zip', zips['conversations-000.zip'])]);
    expect(twice.conversations).toHaveLength(1);
    expect(twice.parts).toEqual([{ kind: 'conversations', count: 1 }]);
  });

  it('counts files nobody recognises and ignores empty ones', () => {
    const zip = zipSync({ 'conversations.json': json(fx.conversationsPart('a')), 'mystery.json': json({ hello: 'world' }), 'empty.json': json([]) });
    const r = parseBytes('x.zip', zip);
    expect(r.conversations).toHaveLength(1);
    expect(r.unknownFiles).toBe(1);
  });

  it('reads Claude Code logs inside a zip too', () => {
    const jsonl = readFileSync(new URL('../samples/claude-code-sample.jsonl', import.meta.url));
    const r = parseBytes('logs.zip', zipSync({ 'project/session.jsonl': new Uint8Array(jsonl) }));
    expect(r.conversations).toHaveLength(1);
    expect(r.parts).toEqual([{ kind: 'claude-code', count: 1 }]);
  });
});

describe('newer conversation content', () => {
  it('titles a chat from its summary when the name is empty', () => {
    const c = newConv();
    expect(c.title).toBe('The person asked Claude to check a letter that claimed to be from their bank.');
    expect(c.summary).toContain('three warning signs');
  });

  it('takes the first real sentence of a summary', () => {
    expect(firstSentence('# Overview\n\nFirst sentence here. Second one.')).toBe('First sentence here.');
    expect(firstSentence('**Conversation overview**\n\nOne line without a period')).toBe('One line without a period');
    expect(firstSentence('')).toBeUndefined();
  });

  it('shows the thinking summary when the full thinking is hidden', () => {
    const b = newConv().messages[1].blocks.find((x) => x.kind === 'thinking')!;
    expect(b.isSummary).toBe(true);
    expect(b.text).toContain('Planning to search the inbox');
    expect(b.text).toContain('Checking the sender address');
  });

  it('turns app-added instructions into a note that follows the system notes filter', () => {
    const m = newConv().messages[0];
    expect(m.blocks.map((b) => b.kind)).toEqual(['notice', 'text']);
    const hidden = visibleBlocks(m, { query: '', types: { ...ALL_TYPES, system: false } });
    expect(hidden.map((b) => b.kind)).toEqual(['text']);
  });

  it('hides token_budget and shows one friendly note for unknown parts', () => {
    const blocks = newConv().messages[1].blocks;
    expect(blocks.map((b) => b.kind)).toEqual(['thinking', 'tool_use', 'tool_result', 'other', 'text']);
    expect(blocks[3].text).toBe(UNKNOWN_PART_NOTE);
    expect(JSON.stringify(blocks)).not.toContain('token_budget');
    expect(JSON.stringify(blocks)).not.toContain('sample_future_block');
    const twoUnknown = parseClaudeAiData([{ uuid: 'u', chat_messages: [{ sender: 'assistant', content: [{ type: 'new_a' }, { type: 'new_b' }] }] }]);
    expect(twoUnknown.conversations[0].messages[0].blocks).toHaveLength(1);
  });

  it('names every tool result from its call, with the app name and status', () => {
    const [, use, result] = newConv().messages[1].blocks;
    expect(use).toMatchObject({ toolName: 'search_threads', appName: 'Gmail', statusText: 'Searching your email', toolUseId: 'toolu_sample_01' });
    expect(result).toMatchObject({ toolName: 'search_threads', appName: 'Gmail', statusText: 'Found 1 email' });
  });

  it('leaves the heavy extra copies of tool results behind', () => {
    const c = newConv();
    expect(conversationMatchCount(c, makeMatcher('urgent: confirm your account'))).toBe(1);
    expect(JSON.stringify(c)).not.toContain('SAMPLE-STRUCTURED-COPY');
    expect(JSON.stringify(c)).not.toContain('SAMPLE-DISPLAY-COPY');
  });

  it('counts stopped or empty replies', () => {
    expect(newConv().emptyMessages).toBe(1);
    expect(newConv().messages).toHaveLength(2);
    expect(computeStats(parseClaudeAiData(sample).conversations).emptyReplies).toBe(1);
  });

  it('links Claude Code tool results to their calls across messages', () => {
    const lines = [
      { type: 'assistant', sessionId: 's', uuid: 'a', message: { id: 'm1', role: 'assistant', content: [{ type: 'tool_use', id: 'tu1', name: 'Read', input: { file_path: 'notes.txt' } }] } },
      { type: 'user', sessionId: 's', uuid: 'b', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu1', content: 'file text' }] } },
    ];
    const r = parseClaudeCodeText(lines.map((l) => JSON.stringify(l)).join('\n'));
    expect(r.conversations[0].messages[1].blocks[0].toolName).toBe('Read');
  });
});

describe('saving', () => {
  it('uses the new labels', () => {
    const md = conversationToMarkdown(newConv(), { includeThinking: true, includeTools: true });
    expect(md).toContain("**Summary of Claude's thinking:**");
    expect(md).toContain('**Claude used Gmail: search_threads**');
    expect(md).toContain('**Tool result from search_threads:**');
    expect(md).toContain('**Instructions added by the Claude app:**');
  });

  it('leaves app-added instructions out when tools are left out', () => {
    const md = conversationToMarkdown(newConv(), { includeThinking: false, includeTools: false });
    expect(md).not.toContain('Instructions added');
    expect(md).not.toContain('Gmail');
  });

  it('follows the date range that is on screen', () => {
    const c = parseClaudeAiData([
      { uuid: 'd', name: 'Two days', chat_messages: [
        { sender: 'human', text: 'day one message', created_at: '2026-12-01T12:00:00Z' },
        { sender: 'assistant', text: 'day two message', created_at: '2026-12-02T12:00:00Z' },
      ] },
    ]).conversations[0];
    const md = conversationToMarkdown(c, { includeThinking: true, includeTools: true, from: '2026-12-02', to: '2026-12-02' });
    expect(md).not.toContain('day one message');
    expect(md).toContain('day two message');
    expect(md).toContain('Only messages inside the chosen date range');
  });
});

describe('safety limits', () => {
  it('measures nesting depth and ignores brackets inside text', () => {
    expect(jsonTooDeep('[[[1]]]', 3)).toBe(false);
    expect(jsonTooDeep('[[[[1]]]]', 3)).toBe(true);
    expect(jsonTooDeep(JSON.stringify({ a: '[[[[[[[[ {{{{ \\" ]]' }), 1)).toBe(false);
  });

  it('skips a JSON file that is nested too deeply', () => {
    const deep = '['.repeat(MAX_JSON_DEPTH + 1) + ']'.repeat(MAX_JSON_DEPTH + 1);
    const r = parseBytes('conversations.json', strToU8(deep));
    expect(r.conversations).toHaveLength(0);
    expect(r.warnings[0]).toMatch(/unusual way/);
  });

  it('skips a deeply nested line in a Claude Code log and keeps the rest', () => {
    const deep = `{"type":"user","sessionId":"s","pad":"${'x'.repeat(5000)}","message":{"content":${'['.repeat(80)}${']'.repeat(80)}}}`;
    const ok = JSON.stringify({ type: 'user', sessionId: 's', uuid: 'u', message: { role: 'user', content: 'Hello' } });
    const r = parseBytes('a.jsonl', strToU8(`${deep}\n${ok}`));
    expect(r.conversations[0].messages).toHaveLength(1);
    expect(r.skipped).toBe(1);
    expect(r.warnings[0]).toMatch(/unusual way/);
  });

  it('refuses a zip that unpacks to far more than its size (zip bomb)', () => {
    const bomb = zipSync({ 'conversations.json': new Uint8Array(30 * 1024 * 1024).fill(32) }, { level: 9 });
    expect(bomb.length).toBeLessThan(300 * 1024);
    const r = parseBytes('bomb.zip', bomb);
    expect(r.conversations).toHaveLength(0);
    expect(r.warnings[0]).toMatch(/may be damaged or unsafe/);
  });

  it('refuses a zip with too many files', () => {
    const files: Record<string, Uint8Array> = {};
    for (let i = 0; i <= MAX_ZIP_FILES; i++) files[`f${i}.txt`] = new Uint8Array(0);
    const r = parseBytes('many.zip', zipSync(files, { level: 0 }));
    expect(r.warnings[0]).toMatch(/too many files/);
  });
});
