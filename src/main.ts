import './trusted';
import './styles.css';
import './locales/fr';
import { setLang, t, type Lang } from './i18n';
import { backend, filters, nav, prefs, savePrefs, state, type Size, type Theme, type View } from './ui/app';
import { chooseSource, initConversations, openConversation, refreshFacets, renderConversations, resetConversations } from './ui/conversations';
import { $ } from './ui/dom';
import { stopReading } from './ui/safety';
import { renderExport, resetExport } from './ui/exportView';
import { initOpen } from './ui/open';
import { renderSummary } from './ui/summary';
import { translatePage } from './ui/translate';

/* ---------- Display settings ---------- */

function applyDisplay() {
  document.documentElement.dataset.size = prefs.size;
  document.documentElement.dataset.theme = prefs.theme;
  document.querySelectorAll<HTMLButtonElement>('button[data-size]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.size === prefs.size)));
  document.querySelectorAll<HTMLButtonElement>('button[data-theme]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.theme === prefs.theme)));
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
  }),
);

/* ---------- Language ---------- */

function applyLanguage(focus = false) {
  setLang(prefs.lang);
  // The worker writes some wording too, such as warnings about a file. It follows the same language.
  void backend.setLanguage(prefs.lang).catch(() => {});
  document.querySelectorAll<HTMLButtonElement>('button[data-lang]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === prefs.lang)));
  translatePage();
  // The result of the last file opened was written in the old language. It is cleared, and the files stay open.
  $('load-result').hidden = true;
  setView(state.view, focus);
}

document.querySelectorAll<HTMLButtonElement>('button[data-lang]').forEach((b) =>
  b.addEventListener('click', () => {
    prefs.lang = b.dataset.lang as Lang;
    savePrefs();
    applyLanguage();
    b.focus();
  }),
);

/* ---------- Screens ---------- */

const VIEWS: View[] = ['open', 'conversations', 'export', 'summary', 'help'];
const titles = (): Record<View, string> => ({ open: t('Open a file'), conversations: t('Conversations'), export: t('Your export'), summary: t('Summary'), help: t('Help') });

function renderView(view: View) {
  if (view === 'conversations') {
    void refreshFacets();
    void renderConversations();
  }
  if (view === 'export') void renderExport();
  if (view === 'summary') void renderSummary();
}

function setView(view: View, focus = true) {
  state.view = view;
  stopReading();
  for (const v of VIEWS) $(`view-${v}`).hidden = v !== view;
  document.querySelectorAll<HTMLButtonElement>('.nav-btn').forEach((b) => {
    if (b.dataset.view === view) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  document.title = `${titles()[view]} · ${t('CACFF Claude Log Viewer')}`;
  renderView(view);
  if (focus) {
    document.querySelector<HTMLElement>(`#view-${view} h1`)?.focus();
    window.scrollTo(0, 0);
  }
}

nav.go = setView;
nav.showSource = (source) => {
  chooseSource(source);
  setView('conversations');
};
nav.openConversation = (id) => {
  setView('conversations', false);
  void openConversation(id);
};

document.querySelectorAll<HTMLButtonElement>('.nav-btn').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view as View)));
document.addEventListener('click', (e) => {
  const target = (e.target as HTMLElement).closest<HTMLElement>('[data-goto]');
  if (target) setView(target.dataset.goto as View);
});

/* ---------- Start ---------- */

setLang(prefs.lang);
applyDisplay();
initConversations();
initOpen(() => {
  // Files were opened or closed. Screens redraw the next time they are shown.
  resetConversations();
  resetExport();
  if (state.index.length === 0) {
    filters.source = filters.app = filters.tool = undefined;
  }
  // If another screen is already showing, redraw it now, so it never shows something from a closed file.
  if (state.view !== 'open') setView(state.view, false);
});
applyLanguage();
