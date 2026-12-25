import { fmt, joinList, plural, t } from '../i18n';
import { WARN_FILE_BYTES } from '../limits';
import type { LoadSummary, PartFound } from '../types';
import sampleCodeLog from '../../samples/claude-code-sample.jsonl?raw';
import sampleAiExport from '../../samples/claude-ai-conversations.json?raw';
import fullConversations from '../../samples/full-export/conversations.json?raw';
import fullMemories from '../../samples/full-export/memories.json?raw';
import fullLogins from '../../samples/full-export/login_history.json?raw';
import fullProject from '../../samples/full-export/project.json?raw';
import fullDesign from '../../samples/full-export/design-chat.json?raw';
import fullCloud from '../../samples/full-export/cloud-transcripts.json?raw';
import fullRoutines from '../../samples/full-export/routines.json?raw';
import fullRuns from '../../samples/full-export/routine-runs.json?raw';
import fullFrames from '../../samples/full-export/frames.json?raw';
import { backend, nav, setIndex, state } from './app';
import { $, announce, button, el } from './dom';

/** The "Open a file" screen: choosing files, progress, and the result box. */

let busy = false;
/** Called after files are read or closed, so other screens can refresh. */
let onChange: () => void = () => {};

function showProgress(fraction: number, label: string) {
  $('progress-box').hidden = false;
  $('progress-label').textContent = label;
  $<HTMLProgressElement>('progress').value = Math.round(fraction * 100);
}

export async function loadFiles(files: File[]): Promise<void> {
  if (busy) {
    announce(t('Still reading the last file. Please wait, then try again.'));
    return;
  }
  const big = files.find((f) => f.size > WARN_FILE_BYTES);
  if (big && !window.confirm(t('{name} is very large. It may be slow on this device. Continue?', { name: big.name }))) return;
  busy = true;
  $('load-result').hidden = true;
  showProgress(0, t('Getting ready to read your file...'));
  announce(t('Reading your file. Please wait.'));
  try {
    // Opening more files adds to what is already open.
    const summary = await backend.load(files, showProgress);
    setIndex(summary.index);
    onChange();
    showLoadResult(summary);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    showLoadError(message === 'worker-failed' ? t('The browser stopped reading the file. This device may not have enough memory for it.') : message);
  } finally {
    busy = false;
    $('progress-box').hidden = true;
  }
}

/** Plain names for the other parts of an export, which have their own screens. */
function otherPartLabels(parts: PartFound[]): string[] {
  const out: string[] = [];
  for (const p of parts) {
    switch (p.kind) {
      case 'projects':
        out.push(plural(p.count, 'project', 'projects'));
        break;
      case 'memories':
        out.push(t('what Claude remembers about you'));
        break;
      case 'shared-items':
        out.push(p.count ? plural(p.count, 'page or artifact you made', 'pages and artifacts you made') : t('pages and artifacts you made'));
        break;
      case 'account':
        out.push(t('your sign-in history'));
        break;
      case 'feedback':
        out.push(t('feedback you sent'));
        break;
      default:
        break;
    }
  }
  return [...new Set(out)];
}

function showLoadResult(r: LoadSummary) {
  const box = $('load-result');
  box.className = 'notice';
  const parts: HTMLElement[] = [];
  const count = r.found;
  const total = r.index.length;
  const headline = count
    ? t('Done.') + ' ' + (count === 1 ? t('1 conversation was found.') : t('{n} conversations were found.', { n: fmt(count) }))
    : t('No conversations were found in this file.');
  parts.push(el('p', {}, el('strong', { text: headline })));
  if (total !== count) parts.push(el('p', { text: t('You now have {n} open in total.', { n: plural(total, 'conversation', 'conversations') }) }));
  if (r.skipped > 0) {
    box.classList.add('warn');
    const allLines = r.files.every((f) => f.toLowerCase().endsWith('.jsonl'));
    const what = allLines ? plural(r.skipped, 'line', 'lines') : plural(r.skipped, 'damaged part', 'damaged parts');
    const text = allLines
      ? t('{what} out of {total} could not be read and were skipped. This is usually fine. The rest opened normally.', { what, total: fmt(r.total) })
      : t('{what} could not be read and were skipped. This is usually fine. The rest opened normally.', { what });
    parts.push(el('p', { text }));
  }
  for (const w of r.warnings) {
    box.classList.add('warn');
    parts.push(el('p', { text: w }));
  }
  const others = otherPartLabels(r.parts);
  if (others.length) {
    parts.push(el('p', { text: t('Also found: {list}. You can see these on the "Your export" screen. Private parts are only shown there.', { list: joinList(others) }) }));
    if (count === 0) parts.push(el('p', { text: t('To read your chats, open the zip file with "conversations" in its name.') }));
  }
  if (r.unknownFiles) {
    const text = r.unknownFiles === 1 ? t('1 other file in the zip was not recognised and was left unread.') : t('{n} other files in the zip were not recognised and were left unread.', { n: fmt(r.unknownFiles) });
    parts.push(el('p', { class: 'msg-note', text }));
  }
  if (count === 0 && r.warnings.length === 0 && others.length === 0) {
    box.classList.add('warn');
    parts.push(el('p', { text: t('Check that you chose a Claude Code .jsonl file or a Claude website export. The Help page explains where to find them.') }));
  }
  const btns = el('div', { class: 'btn-row' });
  if (total > 0) {
    btns.append(
      button(t('Read my conversations'), () => nav.go('conversations'), 'btn btn-primary'),
      button(t('See the summary'), () => nav.go('summary'), 'btn'),
    );
  }
  if (others.length || r.parts.some((p) => p.kind === 'cloud-sessions' || p.kind === 'design-chats')) btns.append(button(t('See your export'), () => nav.go('export'), 'btn'));
  box.replaceChildren(...parts, btns);
  box.hidden = false;
  $('clear-btn').hidden = false;
  announce(parts.map((p) => p.textContent).join(' '));
  box.focus();
}

function showLoadError(message: string) {
  const box = $('load-result');
  box.className = 'notice error';
  box.replaceChildren(
    el('p', {}, el('strong', { text: t('Sorry, this file could not be opened.') })),
    el('p', { text: t('Please check that it is a Claude Code .jsonl file or a Claude website export, then try again.') }),
    el('p', { class: 'msg-note', text: t('Details: {message}', { message }) }),
  );
  box.hidden = false;
  announce(t('Sorry, this file could not be opened.'));
  box.focus();
}

export function initOpen(changed: () => void): void {
  onChange = changed;
  const fileInput = $<HTMLInputElement>('file-input');
  const dropZone = $('drop-zone');

  $('choose-btn').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    if (fileInput.files?.length) void loadFiles([...fileInput.files]);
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
      if (state.view !== 'open') nav.go('open', false);
      void loadFiles(files);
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

  $('sample-code-btn').addEventListener('click', () => void loadFiles([new File([sampleCodeLog], 'sample-claude-code-log.jsonl', { type: 'application/x-ndjson' })]));
  $('sample-ai-btn').addEventListener('click', () => void loadFiles([new File([sampleAiExport], 'sample-conversations.json', { type: 'application/json' })]));

  // A made-up export with every part: chats, cloud sessions, a design chat, a project, memory, shared items and sign-ins.
  $('sample-full-btn').addEventListener('click', () => {
    const part = (name: string, text: string) => new File([text], name, { type: 'application/json' });
    void loadFiles([
      part('sample-conversations.json', fullConversations),
      part('sample-memories.json', fullMemories),
      part('sample-login_history.json', fullLogins),
      part('sample-project.json', fullProject),
      part('sample-design-chat.json', fullDesign),
      part('sample-cloud-transcripts.json', fullCloud),
      part('sample-routines.json', fullRoutines),
      part('sample-routine-runs.json', fullRuns),
      part('sample-frames.json', fullFrames),
    ]);
  });

  $('clear-btn').addEventListener('click', async () => {
    // The page forgets the files at once, before the background worker answers.
    // So another screen opened in that short moment can never show something from a closed file.
    setIndex([]);
    $('load-result').hidden = true;
    $('clear-btn').hidden = true;
    onChange();
    try {
      await backend.clear();
    } catch {
      /* Nothing to clear. */
    }
    onChange();
    announce(t('All files are closed. Nothing from them is kept.'));
  });
}
