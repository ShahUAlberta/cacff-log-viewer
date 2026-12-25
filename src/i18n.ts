/**
 * Wording and languages.
 *
 * English text is the key. t('Save') returns the text in the current language.
 * Words in {curly brackets} are filled in: t('Reading {name}', { name: 'a.zip' }).
 * A language file maps each English text to its translation. A missing entry falls back to English.
 */
export type Lang = 'en' | 'fr';

const catalogues: Partial<Record<Lang, Record<string, string>>> = {};
let lang: Lang = 'en';

export function addCatalogue(l: Lang, entries: Record<string, string>): void {
  catalogues[l] = { ...(catalogues[l] ?? {}), ...entries };
}

export function setLang(l: Lang): void {
  lang = l;
}

export function getLang(): Lang {
  return lang;
}

/** The locale used for dates and numbers. */
export function locale(): string {
  return lang === 'fr' ? 'fr-CA' : 'en-CA';
}

export function t(text: string, params?: Record<string, string | number>): string {
  let out = catalogues[lang]?.[text] ?? text;
  if (params) for (const [name, value] of Object.entries(params)) out = out.split(`{${name}}`).join(String(value));
  return out;
}

/** Marks an English text that is translated later with t(). It returns the text unchanged. */
export function k(text: string): string {
  return text;
}

export function fmt(n: number): string {
  return new Intl.NumberFormat(locale()).format(n);
}

/** "1 message" or "2 messages", in the current language. French treats 0 and 1 as one. */
export function plural(n: number, one: string, many: string): string {
  const isOne = lang === 'fr' ? n < 2 : n === 1;
  return `${fmt(n)} ${t(isOne ? one : many)}`;
}

/** A label followed by its value: "Source: Claude website". French puts a space before the colon. */
export function labelled(label: string, value: string | number = ''): string {
  const colon = lang === 'fr' ? ' :' : ':';
  return value === '' ? `${label}${colon}` : `${label}${colon} ${value}`;
}

/** "a, b and c" in the current language. */
export function joinList(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} ${t('and')} ${items[items.length - 1]}`;
}

export function formatDateTime(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(locale(), { dateStyle: 'long', timeStyle: 'short' });
}

export function formatDate(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(locale(), { dateStyle: 'long' });
}
