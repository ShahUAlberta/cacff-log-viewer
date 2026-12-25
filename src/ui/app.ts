import { createBackend } from '../backend';
import { ALL_TYPES, type Filters, type TypeFilter } from '../filters';
import { t, type Lang } from '../i18n';
import type { Query } from '../store';
import type { ConversationInfo, Source } from '../types';
import { announce } from './dom';

/** State shared by every screen. The conversations themselves live in the background worker. */

export type View = 'open' | 'conversations' | 'export' | 'summary' | 'help';
export type Size = 'normal' | 'large' | 'xlarge';
export type Theme = 'light' | 'dark';

/** Display choices. These are the only things saved between visits. Never file contents, search words or dates. */
export interface Prefs {
  size: Size;
  theme: Theme;
  types: TypeFilter;
  /** Extra tools for technical users. Off by default. */
  advanced: boolean;
  lang: Lang;
}

const PREFS_KEY = 'cacff-log-viewer-prefs';

function loadPrefs(): Prefs {
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const prefersFrench = (navigator.language ?? '').toLowerCase().startsWith('fr');
  const base: Prefs = { size: 'normal', theme: prefersDark ? 'dark' : 'light', types: { ...ALL_TYPES }, advanced: false, lang: prefersFrench ? 'fr' : 'en' };
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null') as Partial<Prefs> | null;
    if (saved) {
      // Each saved value is checked, so a damaged value falls back to the default.
      if (saved.size === 'normal' || saved.size === 'large' || saved.size === 'xlarge') base.size = saved.size;
      if (saved.theme === 'light' || saved.theme === 'dark') base.theme = saved.theme;
      if (saved.lang === 'en' || saved.lang === 'fr') base.lang = saved.lang;
      if (typeof saved.advanced === 'boolean') base.advanced = saved.advanced;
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

export const prefs = loadPrefs();

export function savePrefs(): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* Ignore. */
  }
}

export const backend = createBackend();

/** Search words, dates and other choices. Kept in memory only. */
export interface PageFilters extends Filters {
  source?: Source;
  app?: string;
  tool?: string;
}

export const filters: PageFilters = { query: '', types: prefs.types };

export function currentQuery(): Query {
  return { query: filters.query, from: filters.from, to: filters.to, wholeWord: filters.wholeWord, matchCase: filters.matchCase, source: filters.source, app: filters.app, tool: filters.tool };
}

export const state = {
  view: 'open' as View,
  index: [] as ConversationInfo[],
  infoById: new Map<string, ConversationInfo>(),
};

export function setIndex(list: ConversationInfo[]): void {
  state.index = list;
  state.infoById = new Map(list.map((c) => [c.id, c]));
}

/** Ways for one screen to ask another to do something. main.ts fills these in. */
export const nav = {
  go: (_view: View, _focus = true): void => {},
  /** Shows the Conversations screen with only one source listed. */
  showSource: (_source: Source | undefined): void => {},
};

export function sourceLabel(source: Source): string {
  switch (source) {
    case 'claude-code':
      return t('Claude Code');
    case 'claude-cloud':
      return t('Claude Code in the cloud');
    case 'claude-design':
      return t('Claude Design');
    case 'chatgpt':
      return t('ChatGPT');
    default:
      return t('Claude website');
  }
}

/** Shown when the background worker stops answering, which usually means the device ran out of memory. */
export function showBackendError(err: unknown): void {
  console.error(err instanceof Error ? err.message : String(err));
  announce(t('Something went wrong while reading. Please close all files and try again.'));
}
