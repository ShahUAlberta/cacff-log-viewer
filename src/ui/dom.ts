import { findHidden } from '../hiddenChars';
import { fmt, t } from '../i18n';

/** Small helpers for building the page. Text is always set as text, never as HTML. */

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export interface ElProps {
  class?: string;
  text?: string;
  attrs?: Record<string, string>;
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: ElProps = {}, ...children: (Node | string | null | undefined | false)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.class) node.className = props.class;
  if (props.text !== undefined) node.textContent = props.text;
  if (props.attrs) for (const [k, v] of Object.entries(props.attrs)) node.setAttribute(k, v);
  for (const c of children) if (c != null && c !== false) node.append(c);
  return node;
}

export function button(text: string, onClick: (e: MouseEvent) => void, className = 'btn btn-small'): HTMLButtonElement {
  const b = el('button', { class: className, text, attrs: { type: 'button' } });
  b.addEventListener('click', onClick);
  return b;
}

/** Reads a message out to screen readers. */
export function announce(text: string): void {
  const s = $('status');
  s.textContent = '';
  window.setTimeout(() => (s.textContent = text), 50);
}

export type Finder = (text: string | undefined) => [number, number][];

/**
 * Shows text from a file, with search words highlighted.
 * Never uses innerHTML, so content from a file cannot run as code.
 */
export function renderText(text: string, find?: Finder): DocumentFragment {
  const frag = document.createDocumentFragment();
  // Hidden characters are shown as small marked boxes, so text cannot read differently from what is stored.
  const hidden = findHidden(text);
  if (hidden.length === 0) {
    appendHighlighted(frag, text, find);
    return frag;
  }
  let pos = 0;
  for (const h of hidden) {
    if (h.index > pos) appendHighlighted(frag, text.slice(pos, h.index), find);
    frag.append(el('span', { class: 'hidden-char', text: `[${h.code}]`, attrs: { title: t('Hidden character: {name}', { name: t(h.name) }) } }));
    pos = h.index + h.length;
  }
  if (pos < text.length) appendHighlighted(frag, text.slice(pos), find);
  return frag;
}

function appendHighlighted(frag: DocumentFragment, text: string, find?: Finder): void {
  const matches = find ? find(text) : [];
  let pos = 0;
  for (const [start, length] of matches) {
    if (start > pos) frag.append(text.slice(pos, start));
    frag.append(el('mark', { text: text.slice(start, start + length) }));
    pos = start + length;
  }
  if (pos < text.length) frag.append(text.slice(pos));
}

export function table(headers: string[], rows: (string | number)[][], numericCols: number[] = []): HTMLTableElement {
  const tbl = el('table');
  const thead = el('thead', {}, el('tr', {}, ...headers.map((h, i) => el('th', { text: h, class: numericCols.includes(i) ? 'num' : '', attrs: { scope: 'col' } }))));
  const tbody = el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((c, i) => el('td', { text: typeof c === 'number' ? fmt(c) : c, class: numericCols.includes(i) ? 'num' : '' })))));
  tbl.append(thead, tbody);
  return tbl;
}

const SVG = 'http://www.w3.org/2000/svg';
export function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, text?: string): SVGElementTagNameMap[K] {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (text !== undefined) n.textContent = text;
  return n;
}

/** Saves text as a file on the person's device. Nothing is sent anywhere. */
export function downloadText(fileName: string, text: string, type = 'text/plain'): void {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const a = el('a', { attrs: { href: url, download: fileName } });
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** A safe file name made from a title. */
export function safeFileName(title: string, extension: string): string {
  const base = title
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N} _-]+/gu, '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 60)
    .trim();
  return `${base || 'conversation'}.${extension}`;
}
