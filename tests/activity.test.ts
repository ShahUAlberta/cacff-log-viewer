import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { finalMessages, makeFinder } from '../src/filters';
import { parseClaudeAiData } from '../src/parsers';
import { toolTarget } from '../src/parsers/target';
import { Store } from '../src/store';
import * as fx from './fixtures/exportParts';

const json = (v: unknown) => strToU8(JSON.stringify(v));
const file = (name: string, bytes: Uint8Array) => new File([bytes as Uint8Array<ArrayBuffer>], name);
const ROOT = '00000000-0000-4000-8000-000000000000';

async function fullExport() {
  const store = new Store();
  await store.load([
    file('conversations-000.zip', zipSync({ 'conversations.json': json(fx.conversationsPart('a')) })),
    file('memories-000.zip', zipSync({ 'memories.json': json(fx.memories) })),
    file('light_metadata-000.zip', zipSync({ 'users.json': json(fx.users), 'login_history.json': json(fx.loginHistory) })),
    file('projects-000.zip', zipSync({ 'a.json': json(fx.project) })),
    file('design_chats-000.zip', zipSync({ 'fake-design.json': json(fx.designChat) })),
    file('claude_code_cloud-000.zip', zipSync({ 'channel_session_transcripts.json': json(fx.cloudTranscripts), 'routines.json': json(fx.cloudRoutines), 'routine_runs.json': json(fx.cloudRuns), 'team-space/messages.json': json(fx.cloudPosts) })),
    file('frames-000.zip', zipSync({ 'frames.json': json(fx.frames) })),
  ]);
  return store;
}

describe('edits and retries', () => {
  const chat = {
    uuid: 'branch',
    name: 'Edited chat',
    chat_messages: [
      { uuid: 'm1', parent_message_uuid: ROOT, sender: 'human', text: 'First try', created_at: '2026-12-01T10:00:00Z' },
      { uuid: 'm2', parent_message_uuid: 'm1', sender: 'assistant', text: 'Answer to the first try', created_at: '2026-12-01T10:00:05Z' },
      { uuid: 'm3', parent_message_uuid: ROOT, sender: 'human', text: 'Edited question', created_at: '2026-12-01T10:01:00Z' },
      { uuid: 'm4', parent_message_uuid: 'm3', sender: 'assistant', text: 'First answer', created_at: '2026-12-01T10:01:05Z' },
      { uuid: 'm5', parent_message_uuid: 'm3', sender: 'assistant', text: 'Retried answer', created_at: '2026-12-01T10:02:00Z' },
    ],
  };

  it('shows the final version and marks the earlier ones', () => {
    const c = parseClaudeAiData([chat]).conversations[0];
    expect(finalMessages(c).map((m) => m.blocks[0].text)).toEqual(['Edited question', 'Retried answer']);
    expect(c.messages.filter((m) => m.earlier).map((m) => m.id)).toEqual(['m1', 'm2', 'm4']);
  });

  it('treats an export without links between messages as one straight chat', () => {
    const plain = { uuid: 'p', chat_messages: chat.chat_messages.map(({ parent_message_uuid: _p, ...m }) => m) };
    const c = parseClaudeAiData([plain]).conversations[0];
    expect(c.messages.some((m) => m.earlier)).toBe(false);
  });

  it('counts only the final version in the list and the summary', async () => {
    const store = new Store();
    const summary = await store.load([file('conversations.json', json([chat]))]);
    expect(summary.index[0].messageCount).toBe(2);
    expect(store.stats().messages).toBe(2);
  });
});

describe('web sources, attached files and timing', () => {
  const c = parseClaudeAiData([
    {
      uuid: 'x',
      chat_messages: [
        { uuid: 'u', sender: 'human', text: 'Read this', attachments: [{ file_name: 'letter.txt', extracted_content: 'Dear customer, your account is locked.' }] },
        {
          uuid: 'a',
          sender: 'assistant',
          content: [
            { type: 'tool_use', id: 't1', name: 'web_search', input: { query: 'bank scam letters' }, start_timestamp: '2026-12-01T10:00:00Z', stop_timestamp: '2026-12-01T10:00:01Z' },
            { type: 'tool_result', tool_use_id: 't1', content: 'results', start_timestamp: '2026-12-01T10:00:01Z', stop_timestamp: '2026-12-01T10:00:05.500Z' },
            {
              type: 'text',
              text: 'This looks like a scam.',
              citations: [
                { details: { url: 'https://antifraudcentre-centreantifraude.ca/x', title: 'Anti-Fraud Centre' } },
                { details: { url: 'https://antifraudcentre-centreantifraude.ca/x' } },
                { details: { url: 'javascript:alert(1)' } },
              ],
            },
          ],
        },
      ],
    },
  ]).conversations[0];

  it('keeps the text of an attached file', () => {
    expect(c.messages[0].blocks[1]).toMatchObject({ kind: 'attachment', detail: 'Dear customer, your account is locked.' });
  });

  it('lists each web source once, and only real web addresses', () => {
    expect(c.messages[1].blocks[2].sources).toEqual([{ url: 'https://antifraudcentre-centreantifraude.ca/x', title: 'Anti-Fraud Centre' }]);
  });

  it('records how long a tool step took and what it acted on', () => {
    expect(c.messages[1].blocks[0].target).toEqual({ action: 'search', value: 'bank scam letters' });
    expect(c.messages[1].blocks[1].durationMs).toBe(4500);
  });
});

describe('what a tool acted on', () => {
  it('recognises files, commands, web pages and connected apps', () => {
    expect(toolTarget('Read', { file_path: '/home/a/.env' })).toEqual({ action: 'read', value: '/home/a/.env' });
    expect(toolTarget('Write', { file_path: 'tips.txt' })).toEqual({ action: 'write', value: 'tips.txt' });
    expect(toolTarget('Edit', { file_path: 'a.ts' })).toEqual({ action: 'edit', value: 'a.ts' });
    expect(toolTarget('Bash', { command: 'rm -rf build' })).toEqual({ action: 'run', value: 'rm -rf build' });
    expect(toolTarget('WebFetch', { url: 'https://example.com' })).toEqual({ action: 'fetch', value: 'https://example.com' });
    expect(toolTarget('mcp__Gmail__search_threads', { query: 'x' })).toEqual({ action: 'app', value: 'Gmail: search_threads' });
    expect(toolTarget('search_threads', {}, 'Gmail')).toEqual({ action: 'app', value: 'Gmail: search_threads' });
    expect(toolTarget('mystery', {})).toBeUndefined();
  });
});

describe('the whole export in the store', () => {
  it('titles a cloud session from its scheduled task and shows how the run ended', async () => {
    const store = await fullExport();
    const c = store.get('cloud:fake-session-1')!;
    expect(c.title).toBe('Morning check, December 1, 2026');
    expect(c.runStatus).toBe('succeeded');
    expect(store.get('cloud:fake-session-2')!.title).toBe('Cloud session, December 2, 2026');
  });

  it('gives an overview with counts and no content', async () => {
    const o = (await fullExport()).overview();
    expect(o).toMatchObject({ projects: 1, projectDocs: 1, routines: 1, failedRuns: 1, memoryFiles: 2, hasMemorySummary: true, sharedItems: 2, publicItems: 1, signIns: 3 });
    expect(o.conversations.find((x) => x.source === 'claude-cloud')!.count).toBe(3);
    expect(JSON.stringify(o)).not.toContain(fx.PRIVATE_MARK);
  });

  it('lists scheduled tasks with their runs', async () => {
    expect((await fullExport()).routines()).toEqual([expect.objectContaining({ name: 'Morning check', cron: '0 6 * * *', enabled: true, runs: 2, failed: 1, lastRun: '2026-12-03T06:00:01Z' })]);
  });

  it('lists projects without document text, and gives one document on request', async () => {
    const store = await fullExport();
    const [p] = store.projects();
    expect(p.docs).toEqual([{ id: 'fake-doc', filename: 'notes.md', createdAt: '2026-11-01T00:00:00Z', chars: expect.any(Number) }]);
    expect(JSON.stringify(p.docs)).not.toContain('Fake notes');
    expect(store.projectDoc('fake-project', 'fake-doc')!.content).toContain('Fake notes');
  });

  it('keeps private parts out of search, the list and the summary', async () => {
    const store = await fullExport();
    // These words exist only in memory, project instructions and sign-in records.
    for (const words of [fx.PRIVATE_MARK, 'gardening', 'Fake memory', 'Firefox', '192.0.2.1']) expect(store.query({ query: words }), words).toEqual([]);
    expect(JSON.stringify(store.index())).not.toContain(fx.PRIVATE_MARK);
    expect(JSON.stringify(store.stats())).not.toContain(fx.PRIVATE_MARK);
    expect(store.memories()!.files[0].content).toContain(fx.PRIVATE_MARK);
  });

  it('gently flags a sign-in from another country', async () => {
    const signIns = (await fullExport()).signIns();
    expect(signIns.map((s) => [s.country, s.differentCountry])).toEqual([
      ['ZZ', true],
      ['CA', false],
      ['CA', false],
    ]);
    // Three sign-ins are too few to say a device is unusual.
    expect(signIns.some((s) => s.seenOnce)).toBe(false);
  });

  it('puts items other people have seen first', async () => {
    expect((await fullExport()).sharedItems().map((x) => x.title)).toEqual(['Flyer', 'Budget']);
  });

  it('filters by source, connected app and tool', async () => {
    const store = await fullExport();
    expect(store.query({ query: '', source: 'claude-design' }).map((h) => h.id)).toEqual(['design:fake-design']);
    expect(store.query({ query: '', tool: 'WebFetch' }).map((h) => h.id)).toEqual(['cloud:fake-session-1']);
    expect(store.query({ query: '', app: 'Gmail' })).toEqual([]);
    expect(store.facets().tools.map((x) => x.name)).toEqual(['edit', 'WebFetch']);
    expect(store.facets().sources.find((x) => x.name === 'claude-ai')!.count).toBe(1);
  });

  it('forgets everything on clear, records included', async () => {
    const store = await fullExport();
    store.clear();
    expect(store.overview()).toMatchObject({ projects: 0, memoryFiles: 0, signIns: 0, sharedItems: 0, routines: 0 });
    expect(store.memories()).toBeNull();
  });
});

describe('search options', () => {
  it('finds whole words only when asked', () => {
    expect(makeFinder('card')('gift cards and a card')).toHaveLength(2);
    expect(makeFinder('card', { wholeWord: true })('gift cards and a card')).toEqual([[17, 4]]);
    expect(makeFinder('café', { wholeWord: true })('un café, des cafés')).toHaveLength(1);
  });

  it('can treat capital and small letters as different', () => {
    expect(makeFinder('CRA')('the cra and the CRA')).toHaveLength(2);
    expect(makeFinder('CRA', { matchCase: true })('the cra and the CRA')).toEqual([[16, 3]]);
  });
});
