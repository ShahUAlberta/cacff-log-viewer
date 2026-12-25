// Fake data only. These fixtures copy the field shapes of each part of a real claude.ai export,
// as mapped in December 2026. No real names, addresses or links are used.
// PRIVATE_MARK strings stand in for private content. Tests check they are never kept.

export const PRIVATE_MARK = 'PRIVATE-MARK-7f3a';
/** Stands in for things that must never be kept at all: links, email addresses, account ids. */
export const NEVER_MARK = 'NEVER-MARK-91c2';

export const manifest = {
  instructions: 'Download each file below.',
  created_at: '2026-12-07T10:00:00Z',
  total_files: 2,
  version: 1,
  data_files: [
    { batch_index: 0, export_url: `https://downloads.example/${NEVER_MARK}/a`, category: 'conversations', part: 0, filename: 'conversations-000.zip' },
    { batch_index: 0, export_url: `https://downloads.example/${NEVER_MARK}/b`, category: 'memories', part: 0, filename: 'memories-000.zip' },
  ],
};

export const memories = {
  account_uuid: 'fake-account',
  conversations_memory: `The person likes gardening. ${PRIVATE_MARK}`,
  memory_files: [
    { path: '/profile.md', content: `Fake memory ${PRIVATE_MARK}`, updated_at: '2026-12-01T00:00:00Z' },
    { path: '/topics/garden.md', content: 'Fake memory two', updated_at: '2026-12-02T00:00:00Z' },
  ],
  project_memories: { 'fake-project': `Project memory ${PRIVATE_MARK}` },
};

export const users = [{ uuid: 'fake-account', full_name: 'Sample Person', email_address: `sample.${NEVER_MARK}@example.com`, verified_phone_number: '+1 555 0100' }];

export const loginHistory = {
  login_events: [
    { timestamp: '2026-12-01T09:00:00Z', method: 'magic_link', account_uuid: 'fake-account', ip_address: `192.0.2.1 ${PRIVATE_MARK}`, location_info: { country: 'CA', region: '', city: '' }, user_agent: { browser_family: 'Firefox', browser_version: '140', os_family: 'Windows', os_version: '11', device_family: 'Other' } },
    { timestamp: '2026-12-02T09:00:00Z', method: 'sso', account_uuid: 'fake-account', ip_address: '192.0.2.2', location_info: { country: 'CA', region: '', city: '' }, user_agent: { browser_family: 'Safari', browser_version: '26', os_family: 'iOS', os_version: '26', device_family: 'iPhone' } },
    { timestamp: '2026-12-03T03:00:00Z', method: 'magic_link', account_uuid: 'fake-account', ip_address: '198.51.100.7', location_info: { country: 'ZZ', region: '', city: '' }, user_agent: { browser_family: 'Chrome', browser_version: '149', os_family: 'Linux', os_version: '', device_family: 'Other' } },
  ],
};

export const project = {
  uuid: 'fake-project',
  name: 'Garden plan',
  description: 'Fake project',
  prompt_template: `Always answer in plain words. ${PRIVATE_MARK}`,
  is_private: true,
  is_starter_project: false,
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-02T00:00:00Z',
  creator: { uuid: 'fake-account', full_name: 'Sample Person' },
  docs: [{ uuid: 'fake-doc', filename: 'notes.md', content: `Fake notes ${PRIVATE_MARK}`, created_at: '2026-11-01T00:00:00Z' }],
};

export const designChat = {
  uuid: 'fake-design',
  title: 'Poster',
  created_at: '2026-11-05T00:00:00Z',
  updated_at: '2026-11-05T00:10:00Z',
  project: { uuid: 'fake-design-project', name: 'Posters' },
  messages: [
    {
      uuid: 'fake-design-msg-1',
      role: 'user',
      created_at: '2026-11-05T00:00:00Z',
      content: { role: 'user', content: 'Make a poster', timestamp: '2026-11-05T00:00:00Z', authorName: 'Sample Person', turnInputTokens: 12, attachments: [], contentBlocks: [{ type: 'text', text: 'Make a poster' }] },
    },
    {
      uuid: 'fake-design-msg-2',
      role: 'assistant',
      created_at: '2026-11-05T00:01:00Z',
      content: { role: 'assistant', content: 'Done', timestamp: '2026-11-05T00:01:00Z', attachments: [], contentBlocks: [{ type: 'thinking', text: 'Plan the layout' }, { type: 'tool_call', toolCall: { id: 't1', name: 'edit', type: 'edit', input: { path: 'poster.html' }, output: 'ok' } }, { type: 'text', text: 'Done' }] },
    },
  ],
};

export const cloudTranscripts = {
  claude_code_cloud: [
    { session_id: 'fake-session-1', role: 'assistant', created_at: '2026-12-01T06:00:00Z', part: 0, parts: 1, content: [{ type: 'tool_use', name: 'WebFetch', input: '{"url":"https://example.com"}', tool_use_id: 'c1', tool_origin: 'builtin' }] },
    { session_id: 'fake-session-1', role: 'user', created_at: '2026-12-01T06:00:02Z', part: 0, parts: 1, content: [{ type: 'tool_result', tool_use_id: 'c1', is_error: false, content: ["Fake page text"] }] },
    { session_id: 'fake-session-2', role: 'assistant', created_at: '2026-12-02T06:00:00Z', part: 0, parts: 1, content: [{ type: 'text', content: ['All done'] }] },
  ],
};

export const cloudRoutines = {
  claude_code_cloud: [{ routine_id: 'fake-routine', name: 'Morning check', prompt: `Check my inbox ${PRIVATE_MARK}`, schedule: { cron: '0 6 * * *' }, enabled: true, agent_id: 'fake-agent' }],
};

export const cloudRuns = {
  claude_code_cloud: [
    { routine_id: 'fake-routine', session_id: 'fake-session-1', scheduled_for: '2026-12-01T06:00:00Z', started_at: '2026-12-01T06:00:01Z', finished_at: '2026-12-01T06:02:00Z', status: 'succeeded' },
    { routine_id: 'fake-routine', session_id: 'fake-session-9', scheduled_for: '2026-12-03T06:00:00Z', started_at: '2026-12-03T06:00:01Z', finished_at: '2026-12-03T06:00:09Z', status: 'failed' },
  ],
};

export const cloudPosts = {
  claude_code_cloud: [
    { message_id: 'p1', text: 'Morning report is ready', body_format: 'text', author_agent_id: 'fake-agent', created_at: '2026-12-01T06:02:00Z', attachments: [], reactions: [] },
    { message_id: 'p3', text: '', body_format: 'notice', notice: { text: 'A task was paused' }, created_at: '2026-12-02T08:00:00Z' },
    { message_id: 'p2', text: 'Thanks. Please also check the calendar.', body_format: 'text', thread_root_message_id: 'p1', in_reply_to_message_id: 'p1', created_at: '2026-12-01T09:00:00Z' },
  ],
};

export const cloudAgents = {
  claude_code_cloud: [{ agent_id: 'fake-agent', name: 'Helper', description: 'Fake agent', instructions: `Do the morning check ${PRIVATE_MARK}`, instructions_withheld: false }],
};

export const frames = {
  artifacts: [
    { id: 'fake-1', title: 'Budget', description: '', kind: 'artifact', type: 'code', link: `https://share.example/${NEVER_MARK}`, visibility: 'private', view_count: 2, unique_viewer_count: 1, public_view_count: 0, owner_account: 'fake-account', created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z', last_used_on: '2026-11-02' },
    { id: 'fake-2', title: 'Flyer', description: '', kind: 'page', type: 'claude_docs', link: 'https://share.example/2', visibility: 'public', view_count: 9, unique_viewer_count: 4, public_view_count: 3, owner_account: 'fake-account', created_at: '2026-11-03T00:00:00Z', updated_at: '2026-11-03T00:00:00Z', last_used_on: '2026-11-04' },
  ],
};

/** A small conversations file. `id` keeps the two part files different. */
export function conversationsPart(id: string) {
  return [
    {
      uuid: `fake-conv-${id}`,
      name: `Fake chat ${id}`,
      summary: '',
      created_at: '2026-12-01T10:00:00Z',
      updated_at: '2026-12-01T10:01:00Z',
      account: { uuid: 'fake-account' },
      chat_messages: [
        { uuid: `fake-msg-${id}-1`, parent_message_uuid: '00000000-0000-4000-8000-000000000000', sender: 'human', text: 'Hello', content: [{ type: 'text', text: 'Hello' }], created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-01T10:00:00Z', attachments: [], files: [] },
        { uuid: `fake-msg-${id}-2`, parent_message_uuid: `fake-msg-${id}-1`, sender: 'assistant', text: 'Hi there', content: [{ type: 'text', text: 'Hi there' }], created_at: '2026-12-01T10:01:00Z', updated_at: '2026-12-01T10:01:00Z', attachments: [], files: [] },
      ],
    },
  ];
}

/**
 * The fields each reader depends on. If Anthropic changes the export, update the fixture
 * to match the new shape and this list will show which reader needs attention.
 */
export const contract: Record<string, string[]> = {
  manifest: ['created_at', 'data_files', 'instructions', 'total_files', 'version'],
  manifestFile: ['batch_index', 'category', 'export_url', 'filename', 'part'],
  conversation: ['account', 'chat_messages', 'created_at', 'name', 'summary', 'updated_at', 'uuid'],
  message: ['attachments', 'content', 'created_at', 'files', 'parent_message_uuid', 'sender', 'text', 'updated_at', 'uuid'],
  memories: ['account_uuid', 'conversations_memory', 'memory_files', 'project_memories'],
  loginHistory: ['login_events'],
  loginEvent: ['account_uuid', 'ip_address', 'location_info', 'method', 'timestamp', 'user_agent'],
  user: ['email_address', 'full_name', 'uuid', 'verified_phone_number'],
  project: ['created_at', 'creator', 'description', 'docs', 'is_private', 'is_starter_project', 'name', 'prompt_template', 'updated_at', 'uuid'],
  designChat: ['created_at', 'messages', 'project', 'title', 'updated_at', 'uuid'],
  cloud: ['claude_code_cloud'],
  frames: ['artifacts'],
  frame: ['created_at', 'description', 'id', 'kind', 'last_used_on', 'link', 'owner_account', 'public_view_count', 'title', 'type', 'unique_viewer_count', 'updated_at', 'view_count', 'visibility'],
};
