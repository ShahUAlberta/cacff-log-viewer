import './styles.css';
import { createBackend } from './backend';
import { ALL_TYPES, normalizeQuery, visibleBlocks, type Filters, type TypeFilter } from './filters';
import { conversationToMarkdown, fileNameFor, formatDateTime, speaker } from './markdown';
import { fillDays } from './stats';
import { WARN_FILE_BYTES } from './limits';
import type { Block, Conversation, ConversationInfo, Hit, LoadSummary, Message, PartFound } from './types';
import sampleCodeLog from '../samples/claude-code-sample.jsonl?raw';
import sampleAiExport from '../samples/claude-ai-conversations.json?raw';

/* ---------- Small helpers ---------- */

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: { class?: string; text?: string; attrs?: Record<string, string> } = {},
  ...children: (Node | string | null | undefined)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.class) node.className = props.class;
  if (props.text !== undefined) node.textContent = props.text;
  if (props.attrs) for (const [k, v] of Object.entries(props.attrs)) node.setAttribute(k, v);
  for (const c of children) if (c != null) node.append(c);
  return node;
}

const nf = new Intl.NumberFormat('en-CA');
const fmt = (n: number) => nf.format(n);
const plural = (n: number, one: string, many: string) => `${fmt(n)} ${n === 1 ? one : many}`;

function announce(text: string) {
  const s = $('status');
  s.textContent = '';
  window.setTimeout(() => (s.textContent = text), 50);
}

/** Shows text with search words highlighted. Never uses innerHTML, so log content cannot run as code. */
function highlighted(text: string, q: string): DocumentFragment {
  const frag = document.createDocumentFragment();
  const lower = q ? text.toLowerCase() : '';
  // A few letters change length when lower-cased. Then positions no longer line up, so skip highlighting.
  if (!q || lower.length !== text.length) {
    frag.append(text);
    return frag;
  }
  let pos = 0;
  let i = lower.indexOf(q);
  while (i !== -1) {
    if (i > pos) frag.append(text.slice(pos, i));
    frag.append(el('mark', { text: text.slice(i, i + q.length) }));
    pos = i + q.length;
    i = lower.indexOf(q, pos);
  }
  if (pos < text.length) frag.append(text.slice(pos));
  return frag;
}

/* ---------- Preferences (UI only, never file contents) ---------- */

type Size = 'normal' | 'large' | 'xlarge';
type Theme = 'light' | 'dark';
interface Prefs {
  size: Size;
  theme: Theme;
  types: TypeFilter;
}
const PREFS_KEY = 'cacff-log-viewer-prefs';

function loadPrefs(): Prefs {
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const base: Prefs = { size: 'normal', theme: prefersDark ? 'dark' : 'light', types: { ...ALL_TYPES } };
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null') as Partial<Prefs> | null;
    if (saved) {
      if (saved.size === 'normal' || saved.size === 'large' || saved.size === 'xlarge') base.size = saved.size;
      if (saved.theme === 'light' || saved.theme === 'dark') base.theme = saved.theme;
      if (saved.types && typeof saved.types === 'object') {
        for (const k of Object.keys(ALL_TYPES) as (keyof TypeFilter)[]) {
          if (typeof saved.types[k] === 'boolean') base.types[k] = saved.types[k];
        }
      }
    }
  } catch {
    /* Storage may be blocked. The defaults are fine. */
  }
  return base;
}

function savePrefs() {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* Ignore. */
  }
}

/* ---------- State ---------- */

const prefs = loadPrefs();
// The conversations live in the background worker. The page keeps only the list and the one that is open.
const backend = createBackend();
let index: ConversationInfo[] = [];
let infoById = new Map<string, ConversationInfo>();
let hits: Hit[] = [];
let current: Conversation | null = null;
/** True when the open conversation was read again with its tool results whole. */
let currentIsFull = false;
const filters: Filters = { query: '', types: prefs.types };
let selectedId: string | null = null;
let listLimit = 100;
let messageLimit = 150;

function setIndex(list: ConversationInfo[]) {
  index = list;
  infoById = new Map(list.map((c) => [c.id, c]));
}

/** Shown when the background worker stops answering, which usually means the device ran out of memory. */
function showBackendError(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  announce('Something went wrong while reading. Please close all files and try again.');
  console.error(message);
}

const LIST_STEP = 100;
const MESSAGE_STEP = 150;
const PREVIEW_CHARS = 3000;

/* ---------- Display settings ---------- */

function applyDisplay() {
  document.documentElement.dataset.size = prefs.size;
  document.documentElement.dataset.theme = prefs.theme;
  document.querySelectorAll<HTMLButtonElement>('[data-size]').forEach((b) => {
    if (b.tagName === 'BUTTON') b.setAttribute('aria-pressed', String(b.dataset.size === prefs.size));
  });
  document.querySelectorAll<HTMLButtonElement>('button[data-theme]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.theme === prefs.theme));
  });
}

document.querySelectorAll<HTMLButtonElement>('button[data-size]').forEach((b) =>
  b.addEventListener('click', () => {
    prefs.size = b.dataset.size as Size;
    applyDisplay();
    savePrefs();
  }),
);
document.querySelectorAll<HTMLButtonElement>('button[data-theme]').forEach((b) =>
  b.addEventListener('click', () => {
    prefs.theme = b.dataset.theme as Theme;
    applyDisplay();
    savePrefs();
    if (currentView === 'summary') void renderSummary();
  }),
);

/* ---------- Views ---------- */

type View = 'open' | 'conversations' | 'summary' | 'help';
let currentView: View = 'open';

function setView(view: View, focus = true) {
  currentView = view;
  for (const v of ['open', 'conversations', 'summary', 'help'] as View[]) {
    $(`view-${v}`).hidden = v !== view;
  }
  document.querySelectorAll<HTMLButtonElement>('.nav-btn').forEach((b) => {
    if (b.dataset.view === view) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  const titles: Record<View, string> = { open: 'Open a file', conversations: 'Conversations', summary: 'Summary', help: 'Help' };
  document.title = `${titles[view]} · CACFF Claude Log Viewer`;
  if (view === 'conversations') void renderConversations();
  if (view === 'summary') void renderSummary();
  if (focus) {
    const h = document.querySelector<HTMLElement>(`#view-${view} h1`);
    h?.focus();
    window.scrollTo(0, 0);
  }
}

document.querySelectorAll<HTMLButtonElement>('.nav-btn').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view as View)));
document.addEventListener('click', (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>('[data-goto]');
  if (t) setView(t.dataset.goto as View);
});

/* ---------- Opening files ---------- */

const fileInput = $<HTMLInputElement>('file-input');
const dropZone = $('drop-zone');

$('choose-btn').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  if (fileInput.files?.length) loadFiles([...fileInput.files]);
  fileInput.value = '';
});

let dragDepth = 0;
// Stop the browser from opening a file dropped anywhere on the page.
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  dropZone.classList.remove('dragging');
  const files = [...(e.dataTransfer?.files ?? [])];
  if (files.length) {
    if (currentView !== 'open') setView('open', false);
    loadFiles(files);
  }
});
window.addEventListener('dragenter', () => {
  dragDepth++;
  dropZone.classList.add('dragging');
});
window.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dropZone.classList.remove('dragging');
});

$('sample-code-btn').addEventListener('click', () =>
  loadFiles([new File([sampleCodeLog], 'sample-claude-code-log.jsonl', { type: 'application/x-ndjson' })]),
);
$('sample-ai-btn').addEventListener('click', () =>
  loadFiles([new File([sampleAiExport], 'sample-conversations.json', { type: 'application/json' })]),
);

$('clear-btn').addEventListener('click', () => {
  void backend.clear();
  setIndex([]);
  hits = [];
  current = null;
  currentIsFull = false;
  selectedId = null;
  $('load-result').hidden = true;
  $('clear-btn').hidden = true;
  $('chat').replaceChildren(el('p', { class: 'empty', text: 'Choose a conversation from the list to read it.' }));
  announce('All files are closed. Nothing from them is kept.');
});

function showProgress(fraction: number, label: string) {
  $('progress-box').hidden = false;
  $('progress-label').textContent = label;
  $<HTMLProgressElement>('progress').value = Math.round(fraction * 100);
}

let busy = false;

async function loadFiles(files: File[]) {
  if (busy) {
    announce('Still reading the last file. Please wait, then try again.');
    return;
  }
  const big = files.find((f) => f.size > WARN_FILE_BYTES);
  if (big && !window.confirm(`${big.name} is very large. It may be slow on this device. Continue?`)) return;
  busy = true;
  $('load-result').hidden = true;
  showProgress(0, 'Getting ready to read your file...');
  announce('Reading your file. Please wait.');
  try {
    // Opening more files adds to what is already open.
    const summary = await backend.load(files, showProgress);
    setIndex(summary.index);
    showLoadResult(summary);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    showLoadError(message === 'worker-failed' ? 'The browser stopped reading the file. This device may not have enough memory for it.' : message);
  } finally {
    busy = false;
    $('progress-box').hidden = true;
  }
}

/** Plain names for the export parts this version recognises but cannot show yet. */
function otherPartLabels(parts: PartFound[]): string[] {
  const out: string[] = [];
  for (const p of parts) {
    switch (p.kind) {
      case 'cloud-sessions':
        out.push(p.count ? plural(p.count, 'cloud Claude Code session', 'cloud Claude Code sessions') : 'cloud Claude Code activity');
        break;
      case 'design-chats':
        out.push(plural(p.count, 'Claude Design chat', 'Claude Design chats'));
        break;
      case 'projects':
        out.push(plural(p.count, 'project', 'projects'));
        break;
      case 'memories':
        out.push('what Claude remembers about you');
        break;
      case 'shared-items':
        out.push(p.count ? plural(p.count, 'page or artifact you made', 'pages and artifacts you made') : 'pages and artifacts you made');
        break;
      case 'account':
        out.push('your account details and sign-in history');
        break;
      case 'feedback':
        out.push('feedback you sent');
        break;
      default:
        break;
    }
  }
  return out;
}

function joinList(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

function showLoadResult(r: LoadSummary) {
  const box = $('load-result');
  box.className = 'notice';
  const parts: HTMLElement[] = [];
  const count = r.found;
  const total = r.index.length;
  parts.push(
    el('p', {}, el('strong', { text: count ? `Done. ${plural(count, 'conversation was', 'conversations were')} found.` : 'No conversations were found in this file.' })),
  );
  if (total !== count) parts.push(el('p', { text: `You now have ${plural(total, 'conversation', 'conversations')} open in total.` }));
  if (r.skipped > 0) {
    box.classList.add('warn');
    const allLines = r.files.every((f) => f.toLowerCase().endsWith('.jsonl'));
    const what = allLines ? plural(r.skipped, 'line', 'lines') : plural(r.skipped, 'damaged part', 'damaged parts');
    const outOf = allLines ? ` out of ${fmt(r.total)}` : '';
    parts.push(
      el('p', {
        text: `${what}${outOf} could not be read and ${r.skipped === 1 ? 'was' : 'were'} skipped. This is usually fine. The rest opened normally.`,
      }),
    );
  }
  for (const w of r.warnings) {
    box.classList.add('warn');
    parts.push(el('p', { text: w }));
  }
  const others = otherPartLabels(r.parts ?? []);
  if (others.length) {
    parts.push(el('p', { text: `Also found: ${joinList(others)}. This version cannot show ${others.length === 1 ? 'this part' : 'these parts'} yet. Nothing from ${others.length === 1 ? 'it' : 'them'} is kept.` }));
    if (count === 0) parts.push(el('p', { text: 'To read your chats, open the zip file with "conversations" in its name.' }));
  }
  if (r.unknownFiles) {
    parts.push(el('p', { class: 'msg-note', text: `${plural(r.unknownFiles, 'other file in the zip was', 'other files in the zip were')} not recognised and left unread.` }));
  }
  if (count === 0 && r.warnings.length === 0 && others.length === 0) {
    box.classList.add('warn');
    parts.push(el('p', { text: 'Check that you chose a Claude Code .jsonl file or a Claude website export. The Help page explains where to find them.' }));
  }
  const btns = el('div', { class: 'btn-row' });
  if (total > 0) {
    const read = el('button', { class: 'btn btn-primary', text: 'Read my conversations', attrs: { type: 'button' } });
    read.addEventListener('click', () => setView('conversations'));
    const sum = el('button', { class: 'btn', text: 'See the summary', attrs: { type: 'button' } });
    sum.addEventListener('click', () => setView('summary'));
    btns.append(read, sum);
  }
  box.replaceChildren(...parts, btns);
  box.hidden = false;
  $('clear-btn').hidden = total === 0;
  listLimit = LIST_STEP;
  announce(parts.map((p) => p.textContent).join(' '));
  box.focus();
}

function showLoadError(message: string) {
  const box = $('load-result');
  box.className = 'notice error';
  box.replaceChildren(
    el('p', {}, el('strong', { text: 'Sorry, this file could not be opened.' })),
    el('p', { text: 'Please check that it is a Claude Code .jsonl file or a Claude website export, then try again.' }),
    el('p', { class: 'msg-note', text: `Details: ${message}` }),
  );
  box.hidden = false;
  announce('Sorry, this file could not be opened.');
  box.focus();
}

/* ---------- Search and filters ---------- */

const searchInput = $<HTMLInputElement>('search');
const fromInput = $<HTMLInputElement>('date-from');
const toInput = $<HTMLInputElement>('date-to');
const typeBoxes = [...document.querySelectorAll<HTMLInputElement>('input[name="type"]')];

for (const box of typeBoxes) box.checked = filters.types[box.value as keyof TypeFilter];

let searchTimer = 0;
searchInput.addEventListener('input', () => {
  window.clearTimeout(searchTimer);
  searchTimer = window.setTimeout(() => {
    filters.query = searchInput.value;
    listLimit = LIST_STEP;
    void renderConversations();
  }, 250);
});
for (const input of [fromInput, toInput]) {
  input.addEventListener('change', () => {
    filters.from = fromInput.value || undefined;
    filters.to = toInput.value || undefined;
    listLimit = LIST_STEP;
    void renderConversations();
  });
}
for (const box of typeBoxes) {
  box.addEventListener('change', () => {
    filters.types[box.value as keyof TypeFilter] = box.checked;
    prefs.types = filters.types;
    savePrefs();
    renderChat();
  });
}
$('filter-form').addEventListener('submit', (e) => e.preventDefault());
$('clear-filters').addEventListener('click', () => {
  searchInput.value = '';
  fromInput.value = '';
  toInput.value = '';
  filters.query = '';
  filters.from = filters.to = undefined;
  for (const box of typeBoxes) {
    box.checked = true;
    filters.types[box.value as keyof TypeFilter] = true;
  }
  prefs.types = filters.types;
  savePrefs();
  listLimit = LIST_STEP;
  void renderConversations();
  announce('Search and filters are cleared.');
});
$('list-more').addEventListener('click', () => {
  listLimit += LIST_STEP;
  renderList();
});

/* ---------- Conversation list ---------- */

let querySeq = 0;

/** Asks the worker which conversations match the search and dates, then draws the list and the chat. */
async function renderConversations() {
  const has = index.length > 0;
  $('no-data-conv').hidden = has;
  $('conv-layout').hidden = !has;
  if (!has) return;
  const seq = ++querySeq;
  try {
    const result = await backend.query({ query: filters.query, from: filters.from, to: filters.to });
    // A newer search may have started while this one was running. Only the newest is shown.
    if (seq !== querySeq) return;
    hits = result;
  } catch (err) {
    showBackendError(err);
    return;
  }
  renderList();
  renderChat();
}

function sourceLabel(c: { source: Conversation['source'] }) {
  return c.source === 'claude-code' ? 'Claude Code' : 'Claude website';
}

function renderList() {
  const list = $('conv-list');
  const q = normalizeQuery(filters.query);
  const total = index.length;
  $('list-count').textContent =
    hits.length === total
      ? `${plural(total, 'conversation', 'conversations')}`
      : `Showing ${fmt(hits.length)} of ${plural(total, 'conversation', 'conversations')}`;
  const shown = hits.slice(0, listLimit).flatMap((h) => {
    const c = infoById.get(h.id);
    return c ? [{ c, matches: h.matches }] : [];
  });
  const items = shown.map(({ c, matches }) => {
    const when = formatDateTime(c.updatedAt ?? c.startedAt) || 'Date not known';
    const meta = el('span', { class: 'conv-item-meta' }, el('span', { class: 'tag', text: sourceLabel(c) }), `${when} · ${plural(c.messageCount, 'message', 'messages')}`);
    if (q) {
      meta.append(' · ', el('span', { class: 'match-badge', text: plural(matches, 'match', 'matches') }));
    }
    const btn = el('button', { class: 'conv-item', attrs: { type: 'button' } }, el('span', { class: 'conv-item-title' }, highlighted(c.title, q)), meta);
    if (c.id === selectedId) btn.setAttribute('aria-current', 'true');
    btn.addEventListener('click', () => {
      list.querySelectorAll('.conv-item').forEach((x) => x.removeAttribute('aria-current'));
      btn.setAttribute('aria-current', 'true');
      void openConversation(c.id);
    });
    return el('li', {}, btn);
  });
  list.replaceChildren(...items);
  if (hits.length === 0) list.append(el('li', { class: 'empty', text: 'No conversations match. Try fewer words or clear the filters.' }));
  const more = $('list-more');
  more.hidden = hits.length <= listLimit;
  more.textContent = `Show more conversations (${fmt(hits.length - listLimit)} more)`;
}

/** Fetches one conversation from the worker and shows it. */
async function openConversation(id: string) {
  selectedId = id;
  messageLimit = MESSAGE_STEP;
  try {
    const conv = await backend.get(id);
    if (selectedId !== id) return; // Another conversation was chosen while this one was loading.
    current = conv ?? null;
    currentIsFull = false;
  } catch (err) {
    showBackendError(err);
    return;
  }
  renderChat(true);
}

const hasCutParts = (c: Conversation) => c.messages.some((m) => m.blocks.some((b) => b.cut));

/**
 * Reads the open conversation again from its file, so shortened tool results are whole.
 * Used by "Show the full result", and before saving or printing.
 */
async function loadFullConversation(): Promise<void> {
  if (!current || currentIsFull || !hasCutParts(current)) return;
  const id = current.id;
  announce('Reading the full text from your file. Please wait.');
  try {
    const full = await backend.get(id, true);
    if (full && selectedId === id) {
      current = full;
      currentIsFull = true;
    }
  } catch (err) {
    showBackendError(err);
  }
}

/* ---------- Chat view ---------- */

function textBlock(text: string, q: string, className = 'msg-text'): HTMLElement {
  const wrap = el('div');
  const body = el('div', { class: className });
  if (text.length > PREVIEW_CHARS) {
    body.append(highlighted(text.slice(0, PREVIEW_CHARS), q), '...');
    const btn = el('button', { class: 'btn btn-small no-print', text: `Show the rest (${fmt(text.length - PREVIEW_CHARS)} more characters)`, attrs: { type: 'button' } });
    btn.dataset.showRest = 'true';
    btn.addEventListener('click', (e) => {
      body.replaceChildren(highlighted(text, q));
      btn.remove();
      // Printing opens these by script. Only move focus when a person clicked.
      if (e.isTrusted) body.focus();
    });
    body.tabIndex = -1;
    wrap.append(body, btn);
  } else {
    body.append(highlighted(text, q));
    wrap.append(body);
  }
  return wrap;
}

function detailsBlock(summary: string, b: Block, q: string, kindClass: string): HTMLDetailsElement {
  const d = el('details', { class: `block-details ${kindClass}${b.isError ? ' error' : ''}` });
  d.dataset.kind = b.kind === 'thinking' ? 'thinking' : 'tools';
  d.append(el('summary', { text: summary }), el('div', { class: 'block-body' }, b.statusText ? el('p', { class: 'msg-note', text: b.statusText }) : null, textBlock(b.text, q, b.kind === 'thinking' ? 'msg-text thinking-text' : 'msg-text code-text')));
  if (b.cut) {
    // Long tool results are shortened to save memory. The rest is still in the file.
    const more = el('button', { class: 'btn btn-small no-print', text: `Show the full result (${fmt(b.cut)} more characters)`, attrs: { type: 'button' } });
    more.addEventListener('click', async () => {
      await loadFullConversation();
      renderChat();
      announce('The full text is now shown.');
    });
    d.querySelector('.block-body')?.append(more);
  }
  // Open automatically when it contains a search match.
  if (q && b.text.toLowerCase().includes(q)) d.open = true;
  return d;
}

function toolUseLabel(b: Block): string {
  const name = b.toolName ?? 'unknown';
  return b.appName ? `Claude used ${b.appName}: ${name}` : `Claude used a tool: ${name}`;
}

function toolResultLabel(b: Block): string {
  const name = b.toolName ? ` (${b.toolName})` : '';
  if (b.isError) return `${b.appName ?? 'The tool'} reported a problem${name}`;
  return `What ${b.appName ?? 'the tool'} sent back${name}`;
}

function renderBlock(b: Block, q: string): HTMLElement {
  switch (b.kind) {
    case 'thinking':
      return detailsBlock(b.isSummary ? "Summary of Claude's thinking" : "Claude's thinking", b, q, 'thinking');
    case 'tool_use':
      return detailsBlock(toolUseLabel(b), b, q, 'tool');
    case 'tool_result':
      return detailsBlock(toolResultLabel(b), b, q, 'tool');
    case 'notice':
      return detailsBlock('Instructions added by the Claude app', b, q, 'tool');
    case 'image':
    case 'attachment':
    case 'other':
      return el('p', { class: 'msg-note', text: b.text });
    default:
      return textBlock(b.text, q);
  }
}

function messageClass(m: Message, blocks: Block[]): string {
  if (m.role === 'system') return 'msg-system';
  if (blocks.every((b) => b.kind === 'notice')) return 'msg-system';
  if (blocks.every((b) => b.kind === 'tool_result' || b.kind === 'tool_use')) return 'msg-tool';
  return m.role === 'user' ? 'msg-user' : 'msg-assistant';
}

function messageHeading(m: Message, blocks: Block[]): string {
  if (blocks.every((b) => b.kind === 'notice')) return 'System note';
  if (m.role === 'user' && blocks.every((b) => b.kind === 'tool_result')) return 'Tool result';
  return speaker(m);
}

function renderChat(focus = false) {
  const chat = $('chat');
  const conv = current && current.id === selectedId ? current : null;
  if (!conv) {
    chat.replaceChildren(el('p', { class: 'empty', text: 'Choose a conversation from the list to read it.' }));
    return;
  }
  const q = normalizeQuery(filters.query);

  const h2 = el('h2', { attrs: { tabindex: '-1', id: 'chat-title' } }, highlighted(conv.title, q));
  const meta = el('ul', { class: 'chat-meta' }, el('li', { text: `From: ${sourceLabel(conv)} (${conv.fileName})` }));
  if (conv.project) meta.append(el('li', { text: `Folder: ${conv.project}` }));
  if (conv.startedAt) meta.append(el('li', { text: `Started: ${formatDateTime(conv.startedAt)}` }));
  if (conv.updatedAt) meta.append(el('li', { text: `Last message: ${formatDateTime(conv.updatedAt)}` }));

  const back = el('button', { class: 'btn btn-small', text: 'Back to the list', attrs: { type: 'button' } });
  back.addEventListener('click', () => {
    const cur = $('conv-list').querySelector<HTMLElement>('[aria-current="true"]');
    (cur ?? searchInput).focus();
  });
  const saveMd = el('button', { class: 'btn btn-small', text: 'Save as a text file (Markdown)', attrs: { type: 'button' } });
  const print = el('button', { class: 'btn btn-small', text: 'Print or save as PDF', attrs: { type: 'button' } });
  const expand = el('button', { class: 'btn btn-small', text: 'Open all hidden parts', attrs: { type: 'button' } });
  const collapse = el('button', { class: 'btn btn-small', text: 'Close all hidden parts', attrs: { type: 'button' } });

  const incThinking = el('input', { attrs: { type: 'checkbox', id: 'inc-thinking' } });
  incThinking.checked = filters.types.thinking;
  const incTools = el('input', { attrs: { type: 'checkbox', id: 'inc-tools' } });
  incTools.checked = filters.types.tools;
  const options = el(
    'div',
    { class: 'export-options' },
    el('label', { class: 'check', attrs: { for: 'inc-thinking' } }, incThinking, "Include Claude's thinking when saving"),
    el('label', { class: 'check', attrs: { for: 'inc-tools' } }, incTools, 'Include tools Claude used when saving'),
  );

  saveMd.addEventListener('click', async () => {
    const includeThinking = incThinking.checked;
    const includeTools = incTools.checked;
    // A saved file should be complete, so shortened tool results are read in full first.
    if (includeTools) await loadFullConversation();
    // The saved file matches what is on screen: the same date range and the chosen parts.
    const md = conversationToMarkdown(current ?? conv, { includeThinking, includeTools, from: filters.from, to: filters.to });
    const url = URL.createObjectURL(new Blob([md], { type: 'text/markdown;charset=utf-8' }));
    const a = el('a', { attrs: { href: url, download: fileNameFor(conv) } });
    document.body.append(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    announce('The text file was saved to your downloads.');
  });

  const body = el('div', { class: 'messages' });
  print.addEventListener('click', async () => {
    const thinking = incThinking.checked;
    const tools = incTools.checked;
    const wasFull = currentIsFull;
    if (tools) await loadFullConversation();
    // Print the whole conversation, not only the messages loaded so far.
    if (visible.length > messageLimit || currentIsFull !== wasFull) {
      messageLimit = Number.MAX_SAFE_INTEGER;
      renderChat();
      $<HTMLInputElement>('inc-thinking').checked = thinking;
      $<HTMLInputElement>('inc-tools').checked = tools;
    }
    printConversation($('chat').querySelector<HTMLElement>('.messages') ?? body, thinking, tools);
  });
  expand.addEventListener('click', () => body.querySelectorAll('details').forEach((d) => (d.open = true)));
  collapse.addEventListener('click', () => body.querySelectorAll('details').forEach((d) => (d.open = false)));

  const summary = conv.summary
    ? el('details', { class: 'block-details' }, el('summary', { text: 'Summary of this conversation, written by Claude' }), el('div', { class: 'block-body' }, textBlock(conv.summary, q)))
    : null;
  const header = el('div', { class: 'chat-header' }, h2, meta, summary, el('div', { class: 'btn-row chat-actions' }, back, saveMd, print, expand, collapse), options);

  let shown = 0;
  let hiddenByFilter = 0;
  const visible: { m: Message; blocks: Block[] }[] = [];
  for (const m of conv.messages) {
    const blocks = visibleBlocks(m, filters);
    if (blocks.length) visible.push({ m, blocks });
    else hiddenByFilter++;
  }
  for (const { m, blocks } of visible.slice(0, messageLimit)) {
    const time = formatDateTime(m.timestamp);
    const head = el('div', { class: 'msg-head' }, el('h3', { text: messageHeading(m, blocks) }), time ? el('span', { class: 'msg-time', text: time }) : null);
    const article = el('article', { class: `msg ${messageClass(m, blocks)}` }, head, ...blocks.map((b) => renderBlock(b, q)));
    body.append(article);
    shown++;
  }
  const footer = el('div', { class: 'no-print' });
  if (visible.length > messageLimit) {
    const more = el('button', { class: 'btn', text: `Show more messages (${fmt(visible.length - messageLimit)} more)`, attrs: { type: 'button' } });
    more.addEventListener('click', () => {
      messageLimit += MESSAGE_STEP;
      renderChat();
      const arts = $('chat').querySelectorAll<HTMLElement>('article');
      const target = arts[shown];
      if (target) {
        target.tabIndex = -1;
        target.focus();
      }
    });
    footer.append(more);
  }
  if (shown === 0) footer.append(el('p', { class: 'empty', text: 'Nothing to show with the current filters. Try turning on more parts under "More filters".' }));
  else if (hiddenByFilter > 0) footer.append(el('p', { class: 'msg-note', text: `${plural(hiddenByFilter, 'message is', 'messages are')} hidden by your filters.` }));
  if (conv.emptyMessages) footer.append(el('p', { class: 'msg-note', text: `${plural(conv.emptyMessages, 'reply was', 'replies were')} stopped or empty, so there is nothing to show for ${conv.emptyMessages === 1 ? 'it' : 'them'}.` }));

  chat.replaceChildren(header, body, footer);
  if (focus) {
    h2.focus();
    announce(`Showing ${conv.title}.`);
  }
}

function printConversation(body: HTMLElement, thinking: boolean, tools: boolean) {
  // Long text is cut short on screen. Open it all so the printout is complete.
  body.querySelectorAll<HTMLButtonElement>('button[data-show-rest]').forEach((b) => b.click());
  const details = [...body.querySelectorAll<HTMLDetailsElement>('details')];
  const before = details.map((d) => d.open);
  for (const d of details) {
    const include = d.dataset.kind === 'thinking' ? thinking : tools;
    d.open = include;
    d.classList.toggle('no-print', !include);
  }
  const restore = () => {
    details.forEach((d, i) => {
      d.open = before[i];
      d.classList.remove('no-print');
    });
    window.removeEventListener('afterprint', restore);
  };
  window.addEventListener('afterprint', restore);
  window.print();
}

/* ---------- Summary ---------- */

const SVG = 'http://www.w3.org/2000/svg';
function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, text?: string): SVGElementTagNameMap[K] {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (text !== undefined) n.textContent = text;
  return n;
}

function dayLabel(day: string, opts: Intl.DateTimeFormatOptions): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-CA', opts);
}

/** Groups days into weeks or months when there are too many bars to read. */
function bucket(perDay: { day: string; count: number }[]): { label: string; long: string; count: number }[] {
  const days = fillDays(perDay);
  if (days.length <= 90) return days.map((d) => ({ label: dayLabel(d.day, { month: 'short', day: 'numeric' }), long: dayLabel(d.day, { dateStyle: 'long' }), count: d.count }));
  const byMonth = days.length > 730;
  const map = new Map<string, { label: string; long: string; count: number }>();
  for (const d of days) {
    const [y, m, dd] = d.day.split('-').map(Number);
    const date = new Date(y, m - 1, dd);
    let key: string;
    let label: string;
    let long: string;
    if (byMonth) {
      key = `${y}-${m}`;
      label = date.toLocaleDateString('en-CA', { month: 'short', year: 'numeric' });
      long = date.toLocaleDateString('en-CA', { month: 'long', year: 'numeric' });
    } else {
      const start = new Date(date);
      start.setDate(date.getDate() - ((date.getDay() + 6) % 7));
      key = start.toDateString();
      label = start.toLocaleDateString('en-CA', { month: 'short', day: 'numeric' });
      long = `Week of ${start.toLocaleDateString('en-CA', { dateStyle: 'long' })}`;
    }
    const cur = map.get(key) ?? { label, long, count: 0 };
    cur.count += d.count;
    map.set(key, cur);
  }
  return [...map.values()];
}

function buildChart(bars: { label: string; long: string; count: number }[], unit: string): SVGSVGElement {
  const max = Math.max(1, ...bars.map((b) => b.count));
  const left = 48;
  const gap = 6;
  const barW = Math.max(22, Math.min(60, Math.floor(560 / Math.max(bars.length, 1)) - gap));
  const bottom = 56;
  const top = 16;
  const plotH = 220;
  const width = left + bars.length * (barW + gap) + 24;
  const height = top + plotH + bottom;
  const chart = svg('svg', { class: 'chart', viewBox: `0 0 ${width} ${height}`, width, role: 'img', 'aria-labelledby': 'chart-title chart-desc' });
  chart.append(svg('title', { id: 'chart-title' }, `Messages per ${unit}`));
  const busiest = bars.reduce((a, b) => (b.count > a.count ? b : a), bars[0]);
  chart.append(svg('desc', { id: 'chart-desc' }, `Bar chart with ${bars.length} bars. The busiest ${unit} was ${busiest?.long ?? ''} with ${fmt(busiest?.count ?? 0)} messages.`));
  for (const frac of [0, 0.5, 1]) {
    const y = top + plotH - frac * plotH;
    chart.append(svg('line', { class: frac === 0 ? 'axis' : 'grid', x1: left, x2: width - 8, y1: y, y2: y }));
    chart.append(svg('text', { x: left - 8, y: y + 4, 'text-anchor': 'end' }, fmt(Math.round(max * frac))));
  }
  const every = Math.max(1, Math.ceil(64 / (barW + gap)));
  bars.forEach((b, i) => {
    const h = (b.count / max) * plotH;
    const x = left + i * (barW + gap) + gap / 2;
    const rect = svg('rect', { class: 'bar', x, y: top + plotH - h, width: barW, height: Math.max(h, b.count ? 2 : 0), rx: 3 });
    rect.append(svg('title', {}, `${b.long}: ${plural(b.count, 'message', 'messages')}`));
    chart.append(rect);
    if (i % every === 0) {
      chart.append(svg('text', { x: x + barW / 2, y: top + plotH + 18, 'text-anchor': 'middle' }, b.label));
    }
  });
  return chart;
}

function table(headers: string[], rows: (string | number)[][], numericCols: number[] = []): HTMLTableElement {
  const t = el('table');
  const thead = el('thead', {}, el('tr', {}, ...headers.map((h, i) => el('th', { text: h, class: numericCols.includes(i) ? 'num' : '', attrs: { scope: 'col' } }))));
  const tbody = el(
    'tbody',
    {},
    ...rows.map((r) => el('tr', {}, ...r.map((c, i) => el('td', { text: typeof c === 'number' ? fmt(c) : c, class: numericCols.includes(i) ? 'num' : '' })))),
  );
  t.append(thead, tbody);
  return t;
}

let summarySeq = 0;

async function renderSummary() {
  const has = index.length > 0;
  $('no-data-summary').hidden = has;
  const out = $('summary-body');
  if (!has) {
    out.replaceChildren();
    return;
  }
  const seq = ++summarySeq;
  let s;
  try {
    s = await backend.stats(filters.from, filters.to);
  } catch (err) {
    showBackendError(err);
    return;
  }
  if (seq !== summarySeq) return;
  const nodes: Node[] = [];
  if (filters.from || filters.to) {
    nodes.push(el('p', { class: 'notice warn', text: `These numbers only count messages ${filters.from ? `from ${dayLabel(filters.from, { dateStyle: 'long' })} ` : ''}${filters.to ? `up to ${dayLabel(filters.to, { dateStyle: 'long' })}` : ''}, because a date filter is turned on in Conversations.` }));
  }
  const stat = (value: number | string, label: string) => el('li', { class: 'stat' }, el('span', { class: 'stat-value', text: typeof value === 'number' ? fmt(value) : value }), el('span', { class: 'stat-label', text: label }));
  nodes.push(
    el(
      'ul',
      { class: 'stat-grid', attrs: { 'aria-label': 'Totals' } },
      stat(s.conversations, s.conversations === 1 ? 'Conversation' : 'Conversations'),
      stat(s.userMessages, 'Messages you sent'),
      stat(s.assistantMessages, 'Replies from Claude'),
      stat(s.toolCalls, 'Times Claude used a tool'),
      stat(s.perDay.length, s.perDay.length === 1 ? 'Day with messages' : 'Days with messages'),
    ),
  );
  if (s.emptyReplies) {
    nodes.push(el('p', { class: 'msg-note', text: `${plural(s.emptyReplies, 'reply was', 'replies were')} stopped or empty. ${s.emptyReplies === 1 ? 'It is' : 'They are'} not counted above.` }));
  }
  if (s.firstDay && s.lastDay) {
    nodes.push(el('p', { text: `First message: ${dayLabel(s.firstDay, { dateStyle: 'long' })}. Last message: ${dayLabel(s.lastDay, { dateStyle: 'long' })}.` }));
  }

  nodes.push(el('h2', { text: 'Messages over time' }));
  if (s.perDay.length) {
    const days = fillDays(s.perDay).length;
    const unit = days <= 90 ? 'day' : days > 730 ? 'month' : 'week';
    const bars = bucket(s.perDay);
    nodes.push(el('p', { text: `Each bar shows how many messages were sent in one ${unit}. This counts your messages and Claude's replies.` }));
    nodes.push(el('div', { class: 'chart-wrap' }, buildChart(bars, unit)));
    nodes.push(
      el(
        'details',
        { class: 'table-details' },
        el('summary', { text: 'Show the chart as a table' }),
        table([unit === 'day' ? 'Date' : unit === 'week' ? 'Week' : 'Month', 'Messages'], bars.filter((b) => b.count > 0).map((b) => [b.long, b.count]), [1]),
      ),
    );
  } else {
    nodes.push(el('p', { class: 'empty', text: 'These conversations have no dates, so there is no chart.' }));
  }

  nodes.push(el('h2', { text: 'Tools Claude used' }));
  if (s.tools.length) {
    nodes.push(el('p', { text: 'Tools are actions Claude took for you, like searching the web or reading a file.' }));
    nodes.push(table(['Tool', 'Times used'], s.tools.slice(0, 15).map((t) => [t.name, t.count]), [1]));
    if (s.tools.length > 15) nodes.push(el('p', { class: 'msg-note', text: `Plus ${plural(s.tools.length - 15, 'other tool', 'other tools')}.` }));
  } else {
    nodes.push(el('p', { class: 'empty', text: 'Claude did not use any tools in these conversations.' }));
  }

  nodes.push(el('h2', { text: 'How much text Claude read and wrote' }));
  if (s.hasTokens) {
    nodes.push(el('p', { text: 'Claude counts text in small pieces called tokens. One token is about four letters of English. These numbers come from Claude Code logs. The Claude website export does not include them.' }));
    nodes.push(
      table(
        ['What', 'Tokens'],
        [
          ['Text Claude read (input)', s.tokens.input],
          ['Text Claude wrote (output)', s.tokens.output],
          ['Text re-used from memory (cache read)', s.tokens.cacheRead],
          ['Text saved to memory (cache write)', s.tokens.cacheWrite],
          ['Total', s.tokens.input + s.tokens.output + s.tokens.cacheRead + s.tokens.cacheWrite],
        ],
        [1],
      ),
    );
  } else {
    nodes.push(el('p', { class: 'empty', text: 'These files do not include token counts. Only Claude Code logs have them.' }));
  }

  if (s.models.length) {
    nodes.push(el('h2', { text: 'Claude versions used' }));
    nodes.push(table(['Version', 'Replies'], s.models.map((m) => [m.name, m.count]), [1]));
  }
  out.replaceChildren(...nodes);
}

/* ---------- Start ---------- */

applyDisplay();
setView('open', false);
