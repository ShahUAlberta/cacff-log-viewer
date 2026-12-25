import { makeFinder, normalizeQuery, visibleBlocks, type TypeFilter } from '../filters';
import { fmt, formatDateTime, plural, t } from '../i18n';
import { conversationToMarkdown, speaker } from '../markdown';
import type { Block, Conversation, Hit, Message, Source } from '../types';
import { backend, currentQuery, filters, prefs, savePrefs, showBackendError, sourceLabel, state } from './app';
import { $, announce, button, downloadText, el, renderText, safeFileName, type Finder } from './dom';

/** The Conversations screen: search and filters, the list, and one open conversation. */

const LIST_STEP = 100;
const MESSAGE_STEP = 150;
const PREVIEW_CHARS = 3000;

let hits: Hit[] = [];
let current: Conversation | null = null;
/** True when the open conversation was read again with its tool results whole. */
let currentIsFull = false;
let selectedId: string | null = null;
let listLimit = LIST_STEP;
let messageLimit = MESSAGE_STEP;
let showEarlier = false;
let querySeq = 0;

const searchInput = () => $<HTMLInputElement>('search');
const finder = (): Finder | undefined => (normalizeQuery(filters.query) ? makeFinder(filters.query, filters) : undefined);

/* ---------- List ---------- */

/** Asks the worker which conversations match the search and other choices, then draws the list and the chat. */
export async function renderConversations(): Promise<void> {
  const has = state.index.length > 0;
  $('no-data-conv').hidden = has;
  $('conv-layout').hidden = !has;
  if (!has) {
    hits = [];
    current = null;
    selectedId = null;
    return;
  }
  const seq = ++querySeq;
  try {
    const result = await backend.query(currentQuery());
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

function renderList() {
  const list = $('conv-list');
  const find = finder();
  const total = state.index.length;
  $('list-count').textContent =
    hits.length === total ? plural(total, 'conversation', 'conversations') : t('Showing {shown} of {total}', { shown: fmt(hits.length), total: plural(total, 'conversation', 'conversations') });
  const items = hits.slice(0, listLimit).flatMap((h) => {
    const c = state.infoById.get(h.id);
    if (!c) return [];
    const when = formatDateTime(c.updatedAt ?? c.startedAt) || t('Date not known');
    const meta = el('span', { class: 'conv-item-meta' }, el('span', { class: 'tag', text: sourceLabel(c.source) }), c.beta ? el('span', { class: 'tag tag-beta', text: t('Beta') }) : null, `${when} · ${plural(c.messageCount, 'message', 'messages')}`);
    if (find) meta.append(' · ', el('span', { class: 'match-badge', text: plural(h.matches, 'match', 'matches') }));
    const btn = el('button', { class: 'conv-item', attrs: { type: 'button' } }, el('span', { class: 'conv-item-title' }, renderText(c.title, find)), meta);
    if (c.id === selectedId) btn.setAttribute('aria-current', 'true');
    btn.dataset.id = c.id;
    btn.addEventListener('click', () => void openConversation(c.id));
    return [el('li', {}, btn)];
  });
  list.replaceChildren(...items);
  if (hits.length === 0) list.append(el('li', { class: 'empty', text: t('No conversations match. Try fewer words or clear the filters.') }));
  const more = $('list-more');
  more.hidden = hits.length <= listLimit;
  more.textContent = t('Show more conversations ({n} more)', { n: fmt(hits.length - listLimit) });
}

/** Fetches one conversation from the worker and shows it. */
export async function openConversation(id: string): Promise<void> {
  selectedId = id;
  messageLimit = MESSAGE_STEP;
  showEarlier = false;
  $('conv-list')
    .querySelectorAll<HTMLElement>('.conv-item')
    .forEach((x) => (x.dataset.id === id ? x.setAttribute('aria-current', 'true') : x.removeAttribute('aria-current')));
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
  announce(t('Reading the full text from your file. Please wait.'));
  try {
    const full = await backend.getFull(id);
    if (full && selectedId === id) {
      current = full;
      currentIsFull = true;
    }
  } catch (err) {
    showBackendError(err);
  }
}

/* ---------- One conversation ---------- */

function textBlock(text: string, find: Finder | undefined, className = 'msg-text'): HTMLElement {
  const wrap = el('div');
  const body = el('div', { class: className });
  if (text.length > PREVIEW_CHARS) {
    body.append(renderText(text.slice(0, PREVIEW_CHARS), find), '...');
    const btn = button(t('Show the rest ({n} more characters)', { n: fmt(text.length - PREVIEW_CHARS) }), (e) => {
      body.replaceChildren(renderText(text, find));
      btn.remove();
      // Printing opens these by script. Only move focus when a person clicked.
      if (e.isTrusted) body.focus();
    });
    btn.classList.add('no-print');
    btn.dataset.showRest = 'true';
    body.tabIndex = -1;
    wrap.append(body, btn);
  } else {
    body.append(renderText(text, find));
    wrap.append(body);
  }
  return wrap;
}

function seconds(ms: number): string {
  const s = Math.round(ms / 1000);
  return s < 60 ? plural(s, 'second', 'seconds') : plural(Math.round(s / 60), 'minute', 'minutes');
}

function detailsBlock(summary: string, b: Block, find: Finder | undefined, kindClass: string): HTMLDetailsElement {
  const d = el('details', { class: `block-details ${kindClass}${b.isError ? ' error' : ''}` });
  d.dataset.kind = b.kind === 'thinking' ? 'thinking' : 'tools';
  const body = el('div', { class: 'block-body' }, b.statusText ? el('p', { class: 'msg-note', text: b.statusText }) : null, textBlock(b.text, find, b.kind === 'thinking' ? 'msg-text thinking-text' : 'msg-text code-text'));
  d.append(el('summary', { text: summary }), body);
  if (b.cut) {
    // Long tool results are shortened to save memory. The rest is still in the file.
    const more = button(t('Show the full result ({n} more characters)', { n: fmt(b.cut) }), async () => {
      await loadFullConversation();
      renderChat();
      announce(t('The full text is now shown.'));
    });
    more.classList.add('no-print');
    body.append(more);
  }
  // Open automatically when it contains a search match.
  if (find && find(b.text).length) d.open = true;
  return d;
}

function toolUseLabel(b: Block): string {
  const name = b.toolName ?? t('unknown');
  return b.appName ? t('Claude used {app}: {tool}', { app: b.appName, tool: name }) : t('Claude used a tool: {tool}', { tool: name });
}

function toolResultLabel(b: Block): string {
  const name = b.toolName ? ` (${b.toolName})` : '';
  const who = b.appName ?? t('The tool');
  let label = b.isError ? t('{who} reported a problem', { who }) + name : (b.appName ? t('What {app} sent back', { app: b.appName }) : t('What the tool sent back')) + name;
  if (b.durationMs && b.durationMs >= 1000) label += ` · ${t('took {time}', { time: seconds(b.durationMs) })}`;
  return label;
}

function renderBlock(b: Block, find: Finder | undefined): HTMLElement {
  switch (b.kind) {
    case 'thinking':
      return detailsBlock(b.isSummary ? t("Summary of Claude's thinking") : t("Claude's thinking"), b, find, 'thinking');
    case 'tool_use':
      return detailsBlock(toolUseLabel(b), b, find, 'tool');
    case 'tool_result':
      return detailsBlock(toolResultLabel(b), b, find, 'tool');
    case 'notice':
      return detailsBlock(t('Instructions added by the Claude app'), b, find, 'tool');
    case 'attachment': {
      const note = el('p', { class: 'msg-note', text: b.text });
      if (!b.detail) return note;
      const d = el('details', { class: 'block-details' }, el('summary', { text: t('Show the text of this file') }), el('div', { class: 'block-body' }, textBlock(b.detail, find)));
      d.dataset.kind = 'tools';
      if (find && find(b.detail).length) d.open = true;
      return el('div', {}, note, d);
    }
    case 'image':
    case 'other':
      return el('p', { class: 'msg-note', text: b.text });
    default: {
      const body = textBlock(b.text, find);
      if (b.sources?.length) {
        // Web addresses are shown as plain text on purpose. A link in a chat about a scam should not be one click away.
        const list = el('ul', { class: 'sources' }, ...b.sources.map((s) => el('li', {}, s.title ? el('span', { class: 'source-title', text: `${s.title} ` }) : null, el('span', { class: 'source-url', text: s.url }))));
        body.append(el('details', { class: 'block-details' }, el('summary', { text: t('Web pages Claude cited ({n})', { n: fmt(b.sources.length) }) }), el('div', { class: 'block-body' }, list)));
      }
      return body;
    }
  }
}

function messageClass(m: Message, blocks: Block[]): string {
  if (m.role === 'system' || blocks.every((b) => b.kind === 'notice')) return 'msg-system';
  if (blocks.every((b) => b.kind === 'tool_result' || b.kind === 'tool_use')) return 'msg-tool';
  return m.role === 'user' ? 'msg-user' : 'msg-assistant';
}

function messageHeading(m: Message, blocks: Block[]): string {
  if (m.author) return m.author;
  if (blocks.every((b) => b.kind === 'notice')) return t('System note');
  if (m.role === 'user' && blocks.every((b) => b.kind === 'tool_result')) return t('Tool result');
  return t(speaker(m));
}

function runStatusText(status: string): string {
  if (status === 'succeeded') return t('Ran on schedule. Finished successfully.');
  if (status === 'failed') return t('This run failed.');
  return t('Run status: {status}', { status });
}

export function renderChat(focus = false): void {
  const chat = $('chat');
  const conv = current && current.id === selectedId ? current : null;
  if (!conv) {
    chat.replaceChildren(el('p', { class: 'empty', text: t('Choose a conversation from the list to read it.') }));
    return;
  }
  const find = finder();

  const h2 = el('h2', { attrs: { tabindex: '-1', id: 'chat-title' } }, renderText(conv.title, find));
  const meta = el('ul', { class: 'chat-meta' }, el('li', { text: t('From: {source} ({file})', { source: sourceLabel(conv.source), file: conv.fileName }) }));
  if (conv.beta) meta.append(el('li', { text: t('This kind of file is new to the viewer. Some parts may be missing.') }));
  if (conv.project) meta.append(el('li', { text: t('Folder: {folder}', { folder: conv.project }) }));
  if (conv.startedAt) meta.append(el('li', { text: t('Started: {when}', { when: formatDateTime(conv.startedAt) }) }));
  if (conv.updatedAt) meta.append(el('li', { text: t('Last message: {when}', { when: formatDateTime(conv.updatedAt) }) }));
  if (conv.runStatus) meta.append(el('li', { class: conv.runStatus === 'failed' ? 'run-failed' : '', text: runStatusText(conv.runStatus) }));

  const incThinking = el('input', { attrs: { type: 'checkbox', id: 'inc-thinking' } });
  incThinking.checked = filters.types.thinking;
  const incTools = el('input', { attrs: { type: 'checkbox', id: 'inc-tools' } });
  incTools.checked = filters.types.tools;
  const options = el(
    'div',
    { class: 'export-options' },
    el('label', { class: 'check', attrs: { for: 'inc-thinking' } }, incThinking, t("Include Claude's thinking when saving")),
    el('label', { class: 'check', attrs: { for: 'inc-tools' } }, incTools, t('Include tools Claude used when saving')),
  );

  const back = button(t('Back to the list'), () => {
    const cur = $('conv-list').querySelector<HTMLElement>('[aria-current="true"]');
    (cur ?? searchInput()).focus();
  });
  const saveMd = button(t('Save as a text file (Markdown)'), async () => {
    const includeThinking = incThinking.checked;
    const includeTools = incTools.checked;
    // A saved file should be complete, so shortened tool results are read in full first.
    if (includeTools) await loadFullConversation();
    // The saved file matches what is on screen: the same date range and the chosen parts.
    const md = conversationToMarkdown(current ?? conv, { includeThinking, includeTools, includeEarlier: showEarlier, from: filters.from, to: filters.to });
    downloadText(safeFileName(conv.title, 'md'), md, 'text/markdown');
    announce(t('The text file was saved to your downloads.'));
  });

  const body = el('div', { class: 'messages' });
  const visible: { m: Message; blocks: Block[] }[] = [];
  let hiddenByFilter = 0;
  let earlier = 0;
  for (const m of conv.messages) {
    if (m.earlier) {
      earlier++;
      if (!showEarlier) continue;
    }
    const blocks = visibleBlocks(m, filters);
    if (blocks.length) visible.push({ m, blocks });
    else hiddenByFilter++;
  }

  const print = button(t('Print or save as PDF'), async () => {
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
  const expand = button(t('Open all hidden parts'), () => body.querySelectorAll('details').forEach((d) => (d.open = true)));
  const collapse = button(t('Close all hidden parts'), () => body.querySelectorAll('details').forEach((d) => (d.open = false)));
  const actions = el('div', { class: 'btn-row chat-actions' }, back, saveMd, print, expand, collapse);
  if (prefs.advanced) {
    actions.append(
      button(t('Save as JSON'), async () => {
        await loadFullConversation();
        downloadText(safeFileName(conv.title, 'json'), JSON.stringify(current ?? conv, null, 2), 'application/json');
        announce(t('The JSON file was saved to your downloads.'));
      }),
    );
  }

  const summary = conv.summary
    ? el('details', { class: 'block-details' }, el('summary', { text: t('Summary of this conversation, written by Claude') }), el('div', { class: 'block-body' }, textBlock(conv.summary, find)))
    : null;
  const header = el('div', { class: 'chat-header' }, h2, meta, summary, actions, options);

  if (earlier > 0) {
    const toggle = button(showEarlier ? t('Hide earlier versions') : t('Show earlier versions ({n})', { n: fmt(earlier) }), () => {
      showEarlier = !showEarlier;
      renderChat();
      announce(showEarlier ? t('Earlier versions are shown.') : t('Earlier versions are hidden.'));
    });
    toggle.classList.add('no-print');
    header.append(el('p', { class: 'msg-note no-print', text: t('Some messages in this chat were edited or tried again. You are reading the final version.') }), toggle);
  }

  let shown = 0;
  const total = visible.length;
  for (const { m, blocks } of visible.slice(0, messageLimit)) {
    const time = formatDateTime(m.timestamp);
    const head = el('div', { class: 'msg-head' }, el('h3', { text: messageHeading(m, blocks) }), m.earlier ? el('span', { class: 'tag', text: t('Earlier version') }) : null, time ? el('span', { class: 'msg-time', text: time }) : null);
    const article = el('article', { class: `msg ${messageClass(m, blocks)}${m.earlier ? ' msg-earlier' : ''}`, attrs: { 'aria-label': t('Message {n} of {total}', { n: fmt(shown + 1), total: fmt(total) }) } }, head, ...blocks.map((b) => renderBlock(b, find)));
    if (prefs.advanced) {
      const raw = el('details', { class: 'block-details no-print' }, el('summary', { text: t('Details of this message (JSON, as this viewer read it)') }));
      raw.addEventListener('toggle', () => {
        if (raw.open && raw.childElementCount === 1) raw.append(el('div', { class: 'block-body' }, textBlock(JSON.stringify(m, null, 2), undefined, 'msg-text code-text')));
      });
      article.append(raw);
    }
    body.append(article);
    shown++;
  }
  const footer = el('div', { class: 'no-print' });
  if (visible.length > messageLimit) {
    footer.append(
      button(
        t('Show more messages ({n} more)', { n: fmt(visible.length - messageLimit) }),
        () => {
          const first = shown;
          messageLimit += MESSAGE_STEP;
          renderChat();
          const target = $('chat').querySelectorAll<HTMLElement>('article')[first];
          if (target) {
            target.tabIndex = -1;
            target.focus();
          }
        },
        'btn',
      ),
    );
  }
  if (shown === 0) footer.append(el('p', { class: 'empty', text: t('Nothing to show with the current filters. Try turning on more parts under "More filters".') }));
  else if (hiddenByFilter > 0) footer.append(el('p', { class: 'msg-note', text: hiddenByFilter === 1 ? t('1 message is hidden by your filters.') : t('{n} messages are hidden by your filters.', { n: fmt(hiddenByFilter) }) }));
  if (conv.emptyMessages) {
    footer.append(el('p', { class: 'msg-note', text: conv.emptyMessages === 1 ? t('1 reply was stopped or empty, so there is nothing to show for it.') : t('{n} replies were stopped or empty, so there is nothing to show for them.', { n: fmt(conv.emptyMessages) }) }));
  }

  chat.replaceChildren(header, body, footer);
  if (focus) {
    h2.focus();
    announce(t('Showing {title}.', { title: conv.title }));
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

/* ---------- Search, filters and keyboard ---------- */

function fillSelect(select: HTMLSelectElement, options: { value: string; label: string }[], chosen: string | undefined) {
  select.replaceChildren(el('option', { text: t('Any'), attrs: { value: '' } }), ...options.map((o) => el('option', { text: o.label, attrs: { value: o.value } })));
  select.value = chosen && options.some((o) => o.value === chosen) ? chosen : '';
}

/** Fills the source, app and tool lists from what is open. */
export async function refreshFacets(): Promise<void> {
  $('advanced-filters').hidden = !prefs.advanced;
  $<HTMLInputElement>('advanced-toggle').checked = prefs.advanced;
  if (state.index.length === 0) return;
  try {
    const f = await backend.facets();
    fillSelect($<HTMLSelectElement>('filter-source'), f.sources.map((s) => ({ value: s.name, label: `${sourceLabel(s.name)} (${fmt(s.count)})` })), filters.source);
    fillSelect($<HTMLSelectElement>('filter-app'), f.apps.map((a) => ({ value: a.name, label: `${a.name} (${fmt(a.count)})` })), filters.app);
    fillSelect($<HTMLSelectElement>('filter-tool'), f.tools.slice(0, 200).map((x) => ({ value: x.name, label: `${x.name} (${fmt(x.count)})` })), filters.tool);
  } catch (err) {
    showBackendError(err);
  }
}

/** Shows the list with one source chosen. Used by the cards on the "Your export" screen. */
export function chooseSource(source: Source | undefined): void {
  filters.source = source;
  listLimit = LIST_STEP;
  $<HTMLDetailsElement>('more-filters').open = !!source;
}

export function initConversations(): void {
  const search = searchInput();
  const fromInput = $<HTMLInputElement>('date-from');
  const toInput = $<HTMLInputElement>('date-to');
  const typeBoxes = [...document.querySelectorAll<HTMLInputElement>('input[name="type"]')];
  for (const box of typeBoxes) box.checked = filters.types[box.value as keyof TypeFilter];

  const rerun = () => {
    listLimit = LIST_STEP;
    void renderConversations();
  };
  let searchTimer = 0;
  search.addEventListener('input', () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      filters.query = search.value;
      rerun();
    }, 250);
  });
  for (const input of [fromInput, toInput]) {
    input.addEventListener('change', () => {
      filters.from = fromInput.value || undefined;
      filters.to = toInput.value || undefined;
      rerun();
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

  // The source filter is for everyone. The rest are for technical users.
  $<HTMLSelectElement>('filter-source').addEventListener('change', (e) => {
    filters.source = ((e.target as HTMLSelectElement).value || undefined) as Source | undefined;
    rerun();
  });
  $<HTMLSelectElement>('filter-app').addEventListener('change', (e) => {
    filters.app = (e.target as HTMLSelectElement).value || undefined;
    rerun();
  });
  $<HTMLSelectElement>('filter-tool').addEventListener('change', (e) => {
    filters.tool = (e.target as HTMLSelectElement).value || undefined;
    rerun();
  });
  $<HTMLInputElement>('whole-word').addEventListener('change', (e) => {
    filters.wholeWord = (e.target as HTMLInputElement).checked;
    rerun();
  });
  $<HTMLInputElement>('match-case').addEventListener('change', (e) => {
    filters.matchCase = (e.target as HTMLInputElement).checked;
    rerun();
  });
  $<HTMLInputElement>('advanced-toggle').addEventListener('change', (e) => {
    prefs.advanced = (e.target as HTMLInputElement).checked;
    savePrefs();
    if (!prefs.advanced) {
      // Turning the advanced tools off also clears their choices, so nothing hidden keeps filtering the list.
      filters.app = filters.tool = undefined;
      filters.wholeWord = filters.matchCase = false;
      $<HTMLInputElement>('whole-word').checked = false;
      $<HTMLInputElement>('match-case').checked = false;
    }
    void refreshFacets();
    rerun();
    announce(prefs.advanced ? t('Advanced tools are on.') : t('Advanced tools are off.'));
  });

  $('filter-form').addEventListener('submit', (e) => e.preventDefault());
  $('clear-filters').addEventListener('click', () => {
    search.value = '';
    fromInput.value = '';
    toInput.value = '';
    filters.query = '';
    filters.from = filters.to = undefined;
    filters.source = undefined;
    filters.app = filters.tool = undefined;
    filters.wholeWord = filters.matchCase = false;
    $<HTMLInputElement>('whole-word').checked = false;
    $<HTMLInputElement>('match-case').checked = false;
    for (const id of ['filter-source', 'filter-app', 'filter-tool']) $<HTMLSelectElement>(id).value = '';
    for (const box of typeBoxes) {
      box.checked = true;
      filters.types[box.value as keyof TypeFilter] = true;
    }
    prefs.types = filters.types;
    savePrefs();
    rerun();
    announce(t('Search and filters are cleared.'));
  });
  $('list-more').addEventListener('click', () => {
    listLimit += LIST_STEP;
    renderList();
  });

  // Keyboard shortcuts are part of the advanced tools, so single keys never surprise anyone by default.
  document.addEventListener('keydown', (e) => {
    if (!prefs.advanced || state.view !== 'conversations' || e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target as HTMLElement;
    const typing = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable;
    if (e.key === 'Escape' && target === search) {
      search.blur();
      return;
    }
    if (typing) return;
    if (e.key === '/') {
      e.preventDefault();
      search.focus();
    } else if (e.key === 'j' || e.key === 'k') {
      const ids = hits.slice(0, listLimit).map((h) => h.id);
      if (ids.length === 0) return;
      const at = selectedId ? ids.indexOf(selectedId) : -1;
      const next = e.key === 'j' ? Math.min(at + 1, ids.length - 1) : Math.max(at - 1, 0);
      void openConversation(ids[next]);
    }
  });
}

/** Called when files are opened or closed. */
export function resetConversations(): void {
  listLimit = LIST_STEP;
  if (state.index.length === 0) {
    current = null;
    selectedId = null;
    hits = [];
    $('chat').replaceChildren(el('p', { class: 'empty', text: t('Choose a conversation from the list to read it.') }));
  } else if (selectedId && !state.infoById.has(selectedId)) {
    current = null;
    selectedId = null;
  }
}
