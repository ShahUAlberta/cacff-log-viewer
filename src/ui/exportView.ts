import { scheduleInWords } from '../cron';
import { fmt, formatDate, formatDateTime, labelled, plural, t } from '../i18n';
import { isPublic } from '../store';
import { signTitle } from '../report';
import type { SignsInfo } from '../store';
import type { Overview, Source } from '../types';
import { backend, nav, showBackendError, state } from './app';
import { $, announce, button, downloadText, el, safeFileName, table } from './dom';

/**
 * The "Your export" screen. One card for each part of the export that was found.
 * Private parts (memory, shared items, sign-ins) are only ever shown here, on their own screens.
 * They are never searched, never counted in the Summary, and never printed.
 */

type Sub = 'overview' | 'signs' | 'projects' | 'tasks' | 'memory' | 'shared' | 'signins';
let sub: Sub = 'overview';

function longText(text: string): HTMLElement {
  return el('div', { class: 'msg-text', text });
}

function closed(summary: string, ...children: (Node | null)[]): HTMLDetailsElement {
  return el('details', { class: 'block-details' }, el('summary', { text: summary }), el('div', { class: 'block-body' }, ...children));
}

function card(title: string, lines: string[], action?: { label: string; run: () => void }, flag?: string): HTMLElement {
  const c = el('li', { class: `card${flag ? ' card-flag' : ''}` }, el('h2', { text: title }), ...lines.map((l) => el('p', { text: l })));
  if (flag) c.append(el('p', { class: 'card-note', text: flag }));
  if (action) {
    const b = button(action.label, action.run, 'btn');
    // Several cards have a similar button. The full name says which card it belongs to.
    b.setAttribute('aria-label', labelled(action.label, title));
    c.append(b);
  }
  return c;
}

function privateNote(): HTMLElement {
  return el('p', { class: 'notice private-note', text: t('This part is private. It is shown only on this screen. It is not searched, not counted in the Summary, and not printed.') });
}

function header(title: string): HTMLElement[] {
  const back = button(t('Back to your export'), () => show('overview'));
  back.classList.add('no-print');
  return [back, el('h2', { text: title, attrs: { tabindex: '-1', id: 'export-sub-title' } })];
}

function show(next: Sub): void {
  sub = next;
  void renderExport(true);
}

/* ---------- Overview ---------- */

function overviewCards(o: Overview, withSigns: SignsInfo[]): HTMLElement {
  const cards: HTMLElement[] = [];
  if (withSigns.length) {
    cards.push(
      card(
        t('Things to look at'),
        [t('Conversations with warning signs, such as requests for secrecy or payment by gift card.'), plural(withSigns.length, 'conversation', 'conversations')],
        { label: t('See things to look at'), run: () => show('signs') },
        t('The tool cannot tell if anything is wrong. It shows what it found.'),
      ),
    );
  }
  const count = (source: Source) => o.conversations.find((c) => c.source === source)?.count ?? 0;
  const conv = (source: Source, title: string, what: string) => {
    const n = count(source);
    if (n) cards.push(card(title, [what, plural(n, 'conversation', 'conversations')], { label: t('Read these'), run: () => nav.showSource(source) }));
  };
  conv('claude-ai', t('Chats on the Claude website and apps'), t('Your conversations with Claude.'));
  conv('claude-code', t('Claude Code on your computer'), t('Sessions where Claude worked with files and commands on your computer.'));
  conv('claude-cloud', t('Claude Code in the cloud'), t('Sessions that ran on their own, and posts in shared spaces.'));
  conv('claude-design', t('Claude Design chats'), t('Chats where Claude made designs for you.'));
  conv('chatgpt', t('ChatGPT chats'), t('Conversations from a ChatGPT export.'));
  if (o.routines) {
    cards.push(
      card(
        t('Scheduled tasks'),
        [t('Tasks that run Claude on a schedule, without you starting them.'), plural(o.routines, 'task', 'tasks')],
        { label: t('See scheduled tasks'), run: () => show('tasks') },
        o.failedRuns ? (o.failedRuns === 1 ? t('1 run failed.') : t('{n} runs failed.', { n: fmt(o.failedRuns) })) : undefined,
      ),
    );
  }
  if (o.projects) cards.push(card(t('Projects'), [t('Your projects, their instructions and their documents.'), `${plural(o.projects, 'project', 'projects')}, ${plural(o.projectDocs, 'document', 'documents')}`], { label: t('See projects'), run: () => show('projects') }));
  if (o.memoryFiles || o.hasMemorySummary) {
    cards.push(card(t('What Claude remembers'), [t('Notes Claude keeps about you between chats.'), o.memoryFiles ? plural(o.memoryFiles, 'memory note', 'memory notes') : t('A summary of your past chats')], { label: t('See what Claude remembers'), run: () => show('memory') }));
  }
  if (o.sharedItems) {
    cards.push(
      card(
        t('What you have shared'),
        [t('Pages and artifacts you made, and who can see them.'), plural(o.sharedItems, 'item', 'items')],
        { label: t('Check what is shared'), run: () => show('shared') },
        o.publicItems ? (o.publicItems === 1 ? t('1 item can be seen by other people.') : t('{n} items can be seen by other people.', { n: fmt(o.publicItems) })) : undefined,
      ),
    );
  }
  if (o.signIns) {
    cards.push(
      card(
        t('Check your sign-ins'),
        [t('Each time someone signed in to your Claude account.'), plural(o.signIns, 'sign-in', 'sign-ins')],
        { label: t('Check sign-ins'), run: () => show('signins') },
        o.flaggedSignIns ? (o.flaggedSignIns === 1 ? t('1 sign-in is worth a look.') : t('{n} sign-ins are worth a look.', { n: fmt(o.flaggedSignIns) })) : undefined,
      ),
    );
  }
  if (o.feedback) cards.push(card(t('Feedback you sent'), [t('Your export includes feedback you sent to Anthropic. This viewer does not show it yet.')]));
  return el('ul', { class: 'card-grid' }, ...cards);
}

/* ---------- Things to look at ---------- */

function signsScreen(list: SignsInfo[]): Node[] {
  const nodes: Node[] = [
    ...header(t('Things to look at')),
    el('p', { text: t('These conversations have warning signs. The ones with several different signs come first.') }),
    el('p', { text: t('A sign does not mean something is wrong. It also shows up when you simply ask Claude about a scam. Open a conversation to see the exact lines and what you can do.') }),
  ];
  const items = list.map((c) =>
    el(
      'li',
      { class: 'record' },
      el('h3', { text: c.title }),
      c.updatedAt ? el('p', { class: 'msg-note', text: formatDate(c.updatedAt) }) : null,
      el('ul', { class: 'plain-list' }, ...c.signs.map((id) => el('li', { text: signTitle(id) }))),
      (() => {
        const b = button(t('Open this conversation'), () => nav.openConversation(c.id), 'btn');
        b.setAttribute('aria-label', labelled(t('Open this conversation'), c.title));
        return b;
      })(),
    ),
  );
  nodes.push(el('ul', { class: 'record-list' }, ...items));
  return nodes;
}

/* ---------- Projects ---------- */

async function projectsScreen(): Promise<Node[]> {
  const projects = await backend.projects();
  const nodes: Node[] = [...header(t('Projects')), el('p', { text: t('A project keeps instructions and documents that Claude uses in every chat inside it.') })];
  for (const p of projects) {
    const docs = el('ul', { class: 'plain-list' });
    for (const d of p.docs) {
      const holder = el('div');
      const open = button(t('Read {name}', { name: d.filename }), async () => {
        try {
          const doc = await backend.projectDoc(p.id, d.id);
          holder.replaceChildren(doc ? longText(doc.content) : el('p', { class: 'empty', text: t('This document could not be found.') }));
          open.remove();
        } catch (err) {
          showBackendError(err);
        }
      });
      docs.append(el('li', {}, el('strong', { text: d.filename }), ` · ${plural(d.chars, 'character', 'characters')}${d.createdAt ? ` · ${formatDate(d.createdAt)}` : ''} `, open, holder));
    }
    nodes.push(
      el(
        'section',
        { class: 'record' },
        el('h3', { text: p.name }),
        p.description ? el('p', { text: p.description }) : null,
        p.updatedAt ? el('p', { class: 'msg-note', text: t('Last changed: {when}', { when: formatDate(p.updatedAt) }) }) : null,
        p.instructions ? closed(t('Instructions for Claude in this project'), longText(p.instructions)) : null,
        p.docs.length ? closed(t('Documents ({n})', { n: fmt(p.docs.length) }), docs) : el('p', { class: 'msg-note', text: t('This project has no documents.') }),
      ),
    );
  }
  nodes.push(el('p', { class: 'msg-note', text: t('The export does not say which chats belong to which project.') }));
  return nodes;
}

/* ---------- Scheduled tasks ---------- */

async function tasksScreen(): Promise<Node[]> {
  const tasks = await backend.routines();
  const nodes: Node[] = [
    ...header(t('Scheduled tasks')),
    el('p', { text: t('These tasks run Claude on a schedule in the cloud. They run on their own, even when you are not using Claude.') }),
    el('p', { text: t('If you do not recognise a task, turn it off in Claude and change your password.') }),
  ];
  for (const r of tasks) {
    const lines = el('ul', { class: 'plain-list' }, el('li', { text: t('When: {schedule}', { schedule: scheduleInWords(r.cron, r.runOnceAt) }) }), el('li', { text: r.enabled ? t('It is turned on.') : t('It is turned off.') }));
    if (r.cron) lines.append(el('li', { class: 'msg-note', text: t('The export does not say which time zone this schedule uses.') }));
    lines.append(el('li', { text: r.runs ? t('It ran {runs}. Last run: {when}.', { runs: plural(r.runs, 'time', 'times'), when: formatDateTime(r.lastRun) || t('not known') }) : t('The export shows no runs.') }));
    if (r.failed) lines.append(el('li', { class: 'run-failed', text: r.failed === 1 ? t('1 run failed.') : t('{n} runs failed.', { n: fmt(r.failed) }) }));
    nodes.push(el('section', { class: `record${r.failed ? ' card-flag' : ''}` }, el('h3', { text: r.name }), lines, r.prompt ? closed(t('What the task tells Claude to do'), longText(r.prompt)) : null));
  }
  if (state.index.some((c) => c.source === 'claude-cloud')) nodes.push(button(t('Read the sessions these tasks started'), () => nav.showSource('claude-cloud'), 'btn'));
  return nodes;
}

/* ---------- What Claude remembers ---------- */

async function memoryScreen(): Promise<Node[]> {
  const memory = await backend.memories();
  const nodes: Node[] = [
    ...header(t('What Claude remembers')),
    privateNote(),
    el('p', { text: t('Claude can keep notes about you between chats. This is what your export holds.') }),
    el('p', { text: t("To change or delete these notes, go to Claude's settings. This viewer cannot change them.") }),
  ];
  if (!memory) return [...nodes, el('p', { class: 'empty', text: t('No memory was found.') })];
  const saveOne = (name: string, text: string) => {
    const b = button(t('Save this one note as a text file'), () => {
      downloadText(safeFileName(name, 'txt'), text);
      announce(t('The note was saved to your downloads.'));
    });
    return b;
  };
  if (memory.summary) nodes.push(closed(t('Summary of your past chats'), longText(memory.summary), saveOne('claude-memory-summary', memory.summary)));
  for (const p of memory.projects) nodes.push(closed(t('Memory for one project'), longText(p.content), saveOne('claude-project-memory', p.content)));
  if (memory.files.length) nodes.push(el('h3', { text: t('Memory notes ({n})', { n: fmt(memory.files.length) }) }));
  for (const f of [...memory.files].sort((a, b) => a.path.localeCompare(b.path))) {
    nodes.push(closed(`${f.path}${f.updatedAt ? ` · ${t('last changed {when}', { when: formatDate(f.updatedAt) })}` : ''}`, longText(f.content), saveOne(f.path, f.content)));
  }
  return nodes;
}

/* ---------- What you have shared ---------- */

function kindLabel(type: string | undefined, kind: string | undefined): string {
  switch (type) {
    case 'claude_docs':
      return t('Document');
    case 'claude_slides':
      return t('Slides');
    case 'claude_design':
      return t('Design');
    case 'code':
      return t('Code or app');
    default:
      return kind === 'page' ? t('Page') : t('Artifact');
  }
}

async function sharedScreen(): Promise<Node[]> {
  const items = await backend.sharedItems();
  const open = items.filter(isPublic);
  const nodes: Node[] = [...header(t('What you have shared')), privateNote(), el('p', { text: t('These are pages and artifacts you made with Claude. Some can be seen by other people.') })];
  if (open.length) {
    nodes.push(
      el(
        'div',
        { class: 'notice warn' },
        el('p', {}, el('strong', { text: open.length === 1 ? t('1 item can be seen by other people.') : t('{n} items can be seen by other people.', { n: fmt(open.length) }) })),
        el('p', { text: t('Did you mean to share these? If not, open the item in Claude and turn sharing off.') }),
      ),
    );
  } else {
    nodes.push(el('p', { class: 'notice', text: t('None of these items has been seen by people outside your account.') }));
  }
  nodes.push(
    table(
      [t('Title'), t('Kind'), t('Sharing'), t('Views by the public'), t('All views'), t('Last changed')],
      items.map((i) => [i.title, kindLabel(i.type, i.kind), isPublic(i) ? t('Other people can see it') : (i.visibility ?? t('not known')), i.publicViews, i.views, formatDate(i.updatedAt ?? i.createdAt)]),
      [3, 4],
    ),
  );
  nodes.push(el('p', { class: 'msg-note', text: t('Links to these items are left out of this viewer on purpose.') }));
  return nodes;
}

/* ---------- Check your sign-ins ---------- */

async function signInsScreen(): Promise<Node[]> {
  const signIns = await backend.signIns();
  const flagged = signIns.filter((s) => s.differentCountry || s.seenOnce);
  const nodes: Node[] = [
    ...header(t('Check your sign-ins')),
    privateNote(),
    el('p', { text: t('Each row is one time someone signed in to your Claude account. Do you recognise all of them?') }),
    el('p', { text: t('If you do not recognise one, change your password and contact Claude support.') }),
  ];
  if (flagged.length) {
    nodes.push(
      el(
        'div',
        { class: 'notice warn' },
        el('p', {}, el('strong', { text: flagged.length === 1 ? t('1 sign-in is worth a look.') : t('{n} sign-ins are worth a look.', { n: fmt(flagged.length) }) })),
        el('p', { text: t('It is marked because it came from a different country than usual, or from a device seen only once. Travel or a new phone can explain this.') }),
      ),
    );
  }
  let technical = false;
  const holder = el('div', { class: 'table-wrap', attrs: { tabindex: '0', role: 'group', 'aria-label': t('Sign-ins') } });
  const draw = () => {
    const headers = [t('When'), t('Country'), t('Device'), t('Browser'), t('How'), t('Note')];
    if (technical) headers.push(t('Internet address (IP)'));
    const rows = signIns.map((s) => {
      const notes = [s.differentCountry ? t('Different country than usual') : '', s.seenOnce ? t('Device seen only once') : ''].filter(Boolean).join('. ');
      const row: (string | number)[] = [formatDateTime(s.timestamp) || t('not known'), [s.city, s.region, s.country].filter(Boolean).join(', ') || t('not known'), [s.device && s.device !== 'Other' ? s.device : '', s.os].filter(Boolean).join(', ') || t('not known'), s.browser ?? t('not known'), s.method ?? '', notes];
      if (technical) row.push(s.ip ?? '');
      return row;
    });
    const tbl = table(headers, rows);
    signIns.forEach((s, i) => {
      if (s.differentCountry || s.seenOnce) tbl.tBodies[0].rows[i].classList.add('row-flag');
    });
    holder.replaceChildren(tbl);
  };
  draw();
  const toggle = button(t('Show technical details'), () => {
    technical = !technical;
    toggle.textContent = technical ? t('Hide technical details') : t('Show technical details');
    draw();
  });
  nodes.push(holder, toggle, el('p', { class: 'msg-note', text: t('Your email address, phone number and account number are in the export too. This viewer does not keep or show them.') }));
  return nodes;
}

/* ---------- Drawing ---------- */

let seq = 0;

export async function renderExport(focus = false): Promise<void> {
  const out = $('export-body');
  const mine = ++seq;
  let nodes: Node[];
  try {
    const o = await backend.overview();
    const withSigns = state.index.length ? await backend.signsOverview() : [];
    const hasAnything = state.index.length > 0 || o.projects + o.routines + o.memoryFiles + o.sharedItems + o.signIns + o.feedback > 0 || o.hasMemorySummary;
    $('no-data-export').hidden = hasAnything;
    if (!hasAnything) {
      sub = 'overview';
      out.replaceChildren();
      return;
    }
    // If the part being shown is no longer open, go back to the overview.
    if (sub === 'signs' && withSigns.length === 0) sub = 'overview';
    if ((sub === 'projects' && !o.projects) || (sub === 'tasks' && !o.routines) || (sub === 'memory' && !o.memoryFiles && !o.hasMemorySummary) || (sub === 'shared' && !o.sharedItems) || (sub === 'signins' && !o.signIns)) sub = 'overview';
    switch (sub) {
      case 'signs':
        nodes = signsScreen(withSigns);
        break;
      case 'projects':
        nodes = await projectsScreen();
        break;
      case 'tasks':
        nodes = await tasksScreen();
        break;
      case 'memory':
        nodes = await memoryScreen();
        break;
      case 'shared':
        nodes = await sharedScreen();
        break;
      case 'signins':
        nodes = await signInsScreen();
        break;
      default:
        nodes = [el('p', { class: 'lead', text: t('This is everything the viewer found in the files you opened. Choose a part to look at it.') }), overviewCards(o, withSigns)];
    }
  } catch (err) {
    showBackendError(err);
    return;
  }
  if (mine !== seq) return;
  const isPrivate = sub === 'memory' || sub === 'shared' || sub === 'signins';
  out.className = isPrivate ? 'private-screen' : '';
  out.replaceChildren(...nodes);
  $('export-print-note').hidden = !isPrivate;
  if (focus) {
    const h = out.querySelector<HTMLElement>('#export-sub-title') ?? document.querySelector<HTMLElement>('#view-export h1');
    h?.focus();
    window.scrollTo(0, 0);
  }
}

export function resetExport(): void {
  sub = 'overview';
}
