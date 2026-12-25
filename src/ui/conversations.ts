import { makeFinder, normalizeQuery, visibleBlocks, type TypeFilter } from '../filters';
import { fmt, formatDateTime, labelled, plural, t } from '../i18n';
import { findHidden } from '../hiddenChars';
import { conversationToMarkdown, speaker } from '../markdown';
import { isAppResult, redactConversation, scanConversation, type Find, type FindKind, type ShareOptions } from '../redact';
import type { Block, Conversation, Hit, Message, Source } from '../types';
import { backend, currentQuery, filters, prefs, savePrefs, showBackendError, sourceLabel, state } from './app';
import { activityPanel, aiButton, readAloudButton, reportScreen, signsPanel, stopReading } from './safety';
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

/** The "Check before you share" panel. Its choices last while one conversation is open. */
const share = {
  open: false,
  includeThinking: true,
  includeTools: true,
  /** Results from connected apps often hold other people's information, so they are left out unless asked for. */
  includeAppResults: false,
  /** Extra words the person wants hidden, such as a name. */
  words: '',
  /** Finds the person chose to keep visible. Everything else that is found is hidden. */
  keep: new Set<string>(),
};
/** True while the "Help me report this" screen is shown in place of the messages. */
let reportOpen = false;
/** While printing, a copy with personal details hidden is shown instead of the real conversation. */
let printCopy: Conversation | null = null;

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
  reportOpen = false;
  printCopy = null;
  stopReading();
  share.open = false;
  share.words = '';
  share.keep.clear();
  share.includeThinking = filters.types.thinking;
  share.includeTools = filters.types.tools;
  share.includeAppResults = false;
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
  if (isAppResult(b)) body.prepend(el('p', { class: 'msg-note app-note', text: t("This came from a connected app. It may hold other people's information.") }));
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

/* ---------- Hidden characters ---------- */

let hiddenCache: { conv: Conversation; count: number } | null = null;

function countHidden(conv: Conversation): number {
  if (hiddenCache?.conv === conv) return hiddenCache.count;
  let count = findHidden(conv.title).length;
  for (const m of conv.messages) for (const b of m.blocks) count += findHidden(b.text).length + (b.detail ? findHidden(b.detail).length : 0);
  hiddenCache = { conv, count };
  return count;
}

/* ---------- Check before you share ---------- */

function kindLabel(kind: FindKind): string {
  switch (kind) {
    case 'sin':
      return t('Social Insurance Number');
    case 'card':
      return t('Card number');
    case 'phone':
      return t('Phone number');
    case 'email':
      return t('Email address');
    case 'postal':
      return t('Postal code');
    case 'health':
      return t('Health card number');
    case 'secret':
      return t('Password or key');
    default:
      return t('Word you chose');
  }
}

const hiddenLabel = (kind: FindKind) => t('[{what} hidden]', { what: kindLabel(kind) });
const appNote = (app: string) => t("[A result from {app} was left out. It may hold other people's information.]", { app });
const shareWords = () => share.words.split(',').map((w) => w.trim()).filter(Boolean);
const shareOptions = (): ShareOptions => ({ includeThinking: share.includeThinking, includeTools: share.includeTools, includeAppResults: share.includeAppResults, includeEarlier: showEarlier });

/** A copy of the conversation with the chosen details hidden. The conversation in memory is not changed. */
function safeCopy(conv: Conversation, finds: Find[]): Conversation {
  const hide = new Set(finds.filter((f) => !share.keep.has(f.key)).map((f) => f.key));
  return redactConversation(conv, hide, shareOptions(), hiddenLabel, appNote, shareWords());
}

function sharePanel(conv: Conversation): HTMLElement {
  const finds = scanConversation(conv, shareOptions(), shareWords());
  const redraw = (focusId?: string) => {
    renderChat();
    if (focusId) $(focusId)?.focus();
  };
  const option = (id: string, label: string, key: 'includeThinking' | 'includeTools' | 'includeAppResults') => {
    const box = el('input', { attrs: { type: 'checkbox', id } });
    box.checked = share[key];
    box.addEventListener('change', () => {
      share[key] = box.checked;
      redraw(id);
    });
    return el('label', { class: 'check', attrs: { for: id } }, box, label);
  };
  const hasAppResults = conv.messages.some((m) => m.blocks.some(isAppResult));
  const include = el(
    'fieldset',
    { class: 'types' },
    el('legend', { text: t('What to include') }),
    option('inc-thinking', t("Claude's thinking"), 'includeThinking'),
    option('inc-tools', t('Tools Claude used'), 'includeTools'),
    hasAppResults ? option('inc-apps', t("Results from connected apps. They may hold other people's information."), 'includeAppResults') : null,
  );

  const list = el('ul', { class: 'find-list' });
  finds.forEach((f, i) => {
    const id = `find-${i}`;
    const box = el('input', { attrs: { type: 'checkbox', id } });
    box.checked = !share.keep.has(f.key);
    box.addEventListener('change', () => {
      if (box.checked) share.keep.delete(f.key);
      else share.keep.add(f.key);
    });
    const times = f.count > 1 ? ` · ${t('appears {n} times', { n: fmt(f.count) })}` : '';
    list.append(el('li', {}, el('label', { class: 'check', attrs: { for: id } }, box, el('span', {}, el('strong', { text: labelled(t('Hide'), kindLabel(f.kind)) }), ` ${f.value}${times}`)), el('p', { class: 'msg-note find-context', text: f.context })));
  });
  const found = finds.length
    ? el('div', {}, el('p', {}, el('strong', { text: finds.length === 1 ? t('This check found 1 personal detail.') : t('This check found {n} personal details.', { n: fmt(finds.length) }) }), ' ', t('Each ticked item will be replaced with a note such as [Phone number hidden].')), list)
    : el('p', { text: t('This check did not find any personal details.') });

  const words = el('input', { attrs: { type: 'text', id: 'share-words', autocomplete: 'off', spellcheck: 'false' } });
  words.value = share.words;
  const applyWords = () => {
    share.words = words.value;
    redraw('share-words');
  };
  words.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      applyWords();
    }
  });
  const wordsField = el('div', { class: 'field' }, el('label', { text: t('Other words to hide, such as your name or your street. Put a comma between them.'), attrs: { for: 'share-words' } }), words, button(t('Look for these words'), applyWords));

  const save = button(
    t('Save as a text file now'),
    () => {
      const md = conversationToMarkdown(safeCopy(conv, finds), { includeThinking: share.includeThinking, includeTools: share.includeTools, includeEarlier: showEarlier, from: filters.from, to: filters.to });
      downloadText(safeFileName(conv.title, 'md'), md, 'text/markdown');
      announce(t('The text file was saved to your downloads.'));
    },
    'btn btn-primary',
  );
  const print = button(t('Print or save as PDF now'), () => printConversation(safeCopy(conv, finds)), 'btn');
  const close = button(t('Close this check'), () => {
    share.open = false;
    renderChat();
    $('chat-title')?.focus();
  });

  return el(
    'section',
    { class: 'share-panel no-print', attrs: { id: 'share-panel', tabindex: '-1', 'aria-labelledby': 'share-title' } },
    el('h3', { text: t('Check before you share'), attrs: { id: 'share-title' } }),
    el('p', { text: t('A saved or printed copy can be read by anyone you give it to. Look at what is in it first.') }),
    include,
    found,
    wordsField,
    el('p', { class: 'notice warn', text: t('This check can miss things, above all names and addresses. Read the copy before you share it.') }),
    el('div', { class: 'btn-row' }, save, print, close),
  );
}

export function renderChat(focus = false): void {
  const chat = $('chat');
  const real = current && current.id === selectedId ? current : null;
  if (!real) {
    chat.replaceChildren(el('p', { class: 'empty', text: t('Choose a conversation from the list to read it.') }));
    return;
  }
  if (reportOpen) {
    chat.replaceChildren(
      reportScreen(real, () => {
        reportOpen = false;
        renderChat(true);
      }),
    );
    if (focus) $('report-title')?.focus();
    return;
  }
  const conv = printCopy ?? real;
  const find = finder();

  const h2 = el('h2', { attrs: { tabindex: '-1', id: 'chat-title' } }, renderText(conv.title, find));
  const meta = el('ul', { class: 'chat-meta' }, el('li', { text: t('From: {source} ({file})', { source: sourceLabel(conv.source), file: conv.fileName }) }));
  if (conv.beta) meta.append(el('li', { text: t('This kind of file is new to the viewer. Some parts may be missing.') }));
  if (conv.project) meta.append(el('li', { text: t('Folder: {folder}', { folder: conv.project }) }));
  if (conv.startedAt) meta.append(el('li', { text: t('Started: {when}', { when: formatDateTime(conv.startedAt) }) }));
  if (conv.updatedAt) meta.append(el('li', { text: t('Last message: {when}', { when: formatDateTime(conv.updatedAt) }) }));
  if (conv.runStatus) meta.append(el('li', { class: conv.runStatus === 'failed' ? 'run-failed' : '', text: runStatusText(conv.runStatus) }));

  const back = button(t('Back to the list'), () => {
    const cur = $('conv-list').querySelector<HTMLElement>('[aria-current="true"]');
    (cur ?? searchInput()).focus();
  });
  // Saving and printing both go through the privacy check first.
  const openShare = async () => {
    await loadFullConversation();
    share.open = true;
    renderChat();
    const panel = $('share-panel');
    panel.focus();
    panel.scrollIntoView({ block: 'nearest' });
  };
  const saveMd = button(t('Save as a text file'), () => void openShare());
  const print = button(t('Print or save as PDF'), () => void openShare());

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

  const openReport = () => {
    reportOpen = true;
    renderChat(true);
    window.scrollTo(0, 0);
  };
  const expand = button(t('Open all hidden parts'), () => body.querySelectorAll('details').forEach((d) => (d.open = true)));
  const collapse = button(t('Close all hidden parts'), () => body.querySelectorAll('details').forEach((d) => (d.open = false)));
  const actions = el('div', { class: 'btn-row chat-actions' }, back, saveMd, print, expand, collapse, button(t('Help me report this'), openReport));
  // Read aloud says the messages that are on screen: who spoke, then what they wrote. Tools and thinking are left out.
  const aloud = readAloudButton(() =>
    visible.slice(0, messageLimit).flatMap(({ m, blocks }) => {
      const said = blocks.filter((b) => b.kind === 'text').map((b) => b.text);
      return said.length ? [`${messageHeading(m, blocks)}.`, ...said] : [];
    }),
  );
  if (aloud) actions.append(aloud);
  if (prefs.advanced) {
    actions.append(
      button(t('Save as JSON'), async () => {
        await loadFullConversation();
        downloadText(safeFileName(real.title, 'json'), JSON.stringify(current ?? real, null, 2), 'application/json');
        announce(t('The JSON file was saved to your downloads.'));
      }),
    );
  }

  const summary = conv.summary
    ? el('details', { class: 'block-details' }, el('summary', { text: t('Summary of this conversation, written by Claude') }), el('div', { class: 'block-body' }, textBlock(conv.summary, find)))
    : null;
  const hiddenCount = countHidden(real);
  const hiddenNote = hiddenCount
    ? el('p', { class: 'notice warn', text: (hiddenCount === 1 ? t('This conversation has 1 hidden character.') : t('This conversation has {n} hidden characters.', { n: fmt(hiddenCount) })) + ' ' + t('Hidden characters can make text read differently from what is really stored. They are shown as small marked boxes like [U+202E].') })
    : null;
  // After printing, the copy with details hidden stays on screen until the person goes back.
  const copyBanner = printCopy
    ? el(
        'div',
        { class: 'notice no-print', attrs: { id: 'copy-banner', tabindex: '-1' } },
        el('p', {}, el('strong', { text: t('You are looking at the copy that is printed.') }), ' ', t('The details you chose are hidden in it. Nothing in your file has changed.')),
        button(t('Go back to the full conversation'), () => restoreAfterPrint(), 'btn'),
      )
    : null;
  const ai = prefs.advanced && !printCopy ? aiButton(real, () => visible.flatMap(({ m, blocks }) => blocks.filter((b) => b.kind === 'text').map((b) => labelled(t(speaker(m)), b.text))).join('\n\n')) : null;
  const header = el(
    'div',
    { class: 'chat-header' },
    h2,
    meta,
    copyBanner,
    hiddenNote,
    printCopy ? null : signsPanel(real, openReport),
    summary,
    printCopy ? null : activityPanel(real, () => renderChat()),
    printCopy ? null : actions,
    ai,
    share.open && !printCopy ? sharePanel(real) : null,
  );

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

/**
 * Prints a copy of the conversation with personal details hidden.
 * The copy is drawn on screen in place of the real conversation, then printed.
 */
let limitBeforePrint = MESSAGE_STEP;

function printConversation(copy: Conversation) {
  printCopy = copy;
  limitBeforePrint = messageLimit;
  // Print the whole conversation, not only the messages loaded so far.
  messageLimit = Number.MAX_SAFE_INTEGER;
  renderChat();
  const body = $('chat').querySelector<HTMLElement>('.messages');
  if (body) {
    // Long text is cut short on screen. Open it all so the printout is complete.
    body.querySelectorAll<HTMLButtonElement>('button[data-show-rest]').forEach((b) => b.click());
    for (const d of body.querySelectorAll<HTMLDetailsElement>('details')) {
      const include = d.dataset.kind === 'thinking' ? share.includeThinking : share.includeTools;
      d.open = include;
      d.classList.toggle('no-print', !include);
    }
  }
  window.print();
  // The copy stays on screen. Some browsers print a moment after this line, so the real
  // conversation is only put back when the person asks for it. That way the printout can never show hidden details.
  $('copy-banner')?.focus();
}

function restoreAfterPrint() {
  printCopy = null;
  messageLimit = limitBeforePrint;
  renderChat();
  $('share-panel')?.focus();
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
  stopReading();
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
