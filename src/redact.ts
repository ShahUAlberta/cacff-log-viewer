/**
 * "Check before you share".
 *
 * Finds personal details in a conversation, so the person can hide them before saving or printing.
 * Everything here runs on the device. Nothing is sent anywhere.
 *
 * This is a set of plain rules, not a promise. It can miss things, above all names and street addresses.
 * The interface always says so, and always shows what was found before anything is hidden.
 */
import type { Block, Conversation } from './types';

export type FindKind = 'sin' | 'card' | 'phone' | 'email' | 'postal' | 'health' | 'secret' | 'word';

export interface Match {
  kind: FindKind;
  start: number;
  end: number;
  /** The found text, as written. */
  value: string;
  /** The same value in one fixed form, so "403-555-0199" and "(403) 555 0199" count as one. */
  key: string;
}

/** One personal detail, with how often it appears and a little of the text around it. */
export interface Find {
  kind: FindKind;
  key: string;
  value: string;
  count: number;
  context: string;
}

const digits = (s: string) => s.replace(/\D/g, '');

/** The Luhn check. Card numbers and Social Insurance Numbers both use it, which cuts false alarms. */
export function luhn(number: string): boolean {
  const d = digits(number);
  if (d.length < 2) return false;
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = d.charCodeAt(d.length - 1 - i) - 48;
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}

interface Rule {
  kind: FindKind;
  re: RegExp;
  /** Which capture group holds the value. 0 means the whole match. */
  group?: number;
  ok?: (value: string, text: string, index: number) => boolean;
  key?: (value: string) => string;
}

const HEALTH_WORDS = /(health\s*(card|number|no\.?)|ohip|phn|care\s*card|carte\s*(d['’]assurance|santé|soleil)|assurance[- ]maladie|ramq|numéro\s*de\s*santé)/i;
const nearHealthWord = (text: string, index: number) => HEALTH_WORDS.test(text.slice(Math.max(0, index - 60), index));
const notAllSame = (v: string) => !/^(\d)\1+$/.test(digits(v));

/** The rules, in order. An earlier rule wins when two overlap. */
const RULES: Rule[] = [
  // Keys and tokens with a well-known shape.
  { kind: 'secret', re: /\b(?:sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,})/g, key: (v) => v },
  // "password: hunter2", "API_KEY=abc123". Only the value is hidden.
  { kind: 'secret', re: /\b(?:pass(?:word|code)?|pwd|mot\s*de\s*passe|api[_ -]?key|secret|token)\b["']?\s*(?:[:=]|is|est)\s*["']?([^\s"',;]{6,})/gi, group: 1, key: (v) => v },
  { kind: 'email', re: /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.[A-Za-z]{2,}/gu, key: (v) => v.toLowerCase() },
  { kind: 'card', re: /(?<!\d)(?<!\d\.)\d(?:[ -]?\d){12,18}(?!\d|\.\d)/g, ok: (v) => luhn(v) && notAllSame(v), key: digits },
  // Quebec health card: four letters, then eight digits.
  { kind: 'health', re: /\b[A-Z]{4}[ -]?\d{4}[ -]?\d{4}\b/g, key: (v) => v.replace(/[ -]/g, '') },
  // Other provinces use plain digits, so a health word must be close by.
  { kind: 'health', re: /(?<!\d)(?<!\d\.)\d{4}[ -]?\d{3}[ -]?\d{3}(?:[ -]?[A-Z]{2})?(?!\d|\.\d)|(?<!\d)(?<!\d\.)\d{5}[ -]?\d{4}(?!\d|\.\d)/g, ok: (_v, text, i) => nearHealthWord(text, i), key: (v) => v.replace(/[ -]/g, '') },
  { kind: 'phone', re: /(?<!\d)(?<!\d\.)(?:\+?1[ .-]?)?(?:\([2-9]\d{2}\)[ .-]?|[2-9]\d{2}[ .-]?)[2-9]\d{2}[ .-]?\d{4}(?!\d|\.\d)/g, key: (v) => digits(v).slice(-10) },
  { kind: 'sin', re: /(?<!\d)(?<!\d\.)\d{3}[ -]?\d{3}[ -]?\d{3}(?!\d|\.\d)/g, ok: (v) => luhn(v) && notAllSame(v), key: digits },
  // Canadian postal code. Some letters are never used, which removes many false alarms.
  { kind: 'postal', re: /\b[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z][ -]?\d[ABCEGHJ-NPRSTV-Z]\d\b/g, key: (v) => v.replace(/[ -]/g, '').toUpperCase() },
];

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Finds personal details in one piece of text. `words` are extra words the person asked to hide, such as a name. */
export function findInText(text: string, words: string[] = []): Match[] {
  if (!text) return [];
  const out: Match[] = [];
  const taken = (start: number, end: number) => out.some((m) => start < m.end && end > m.start);
  const rules: Rule[] = [...words.filter((w) => w.trim().length >= 2).map((w): Rule => ({ kind: 'word', re: new RegExp(escapeRegExp(w.trim()), 'gi'), key: (v) => v.toLowerCase() })), ...RULES];
  for (const rule of rules) {
    rule.re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = rule.re.exec(text))) {
      if (m[0].length === 0) {
        rule.re.lastIndex++;
        continue;
      }
      const value = rule.group ? m[rule.group] : m[0];
      if (!value) continue;
      const start = rule.group ? m.index + m[0].lastIndexOf(value) : m.index;
      const end = start + value.length;
      if (taken(start, end)) continue;
      if (rule.ok && !rule.ok(value, text, start)) continue;
      out.push({ kind: rule.kind, start, end, value, key: `${rule.kind}:${rule.key ? rule.key(value) : value}` });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

export interface ShareOptions {
  includeThinking: boolean;
  includeTools: boolean;
  /** Results from connected apps (email, calendar, files) often hold other people's information. Off by default. */
  includeAppResults: boolean;
  includeEarlier?: boolean;
}

function included(b: Block, o: ShareOptions): boolean {
  if (b.kind === 'thinking') return o.includeThinking;
  if (b.kind === 'tool_use' || b.kind === 'tool_result' || b.kind === 'notice') return o.includeTools;
  return true;
}

/** True for a result that came from a connected app such as Gmail. */
export function isAppResult(b: Block): boolean {
  return b.kind === 'tool_result' && !!b.appName;
}

/** Every piece of text in a conversation that would be saved or printed with these options. */
function* sharedTexts(c: Conversation, o: ShareOptions): Generator<string> {
  yield c.title;
  if (c.summary) yield c.summary;
  for (const m of c.messages) {
    if (m.earlier && !o.includeEarlier) continue;
    for (const b of m.blocks) {
      if (!included(b, o)) continue;
      if (isAppResult(b) && !o.includeAppResults) continue;
      yield b.text;
      if (b.detail && o.includeTools) yield b.detail;
      if (b.statusText) yield b.statusText;
    }
  }
}

/** Lists the personal details in the parts of a conversation that would be shared. */
export function scanConversation(c: Conversation, o: ShareOptions, words: string[] = []): Find[] {
  const finds = new Map<string, Find>();
  for (const text of sharedTexts(c, o)) {
    for (const m of findInText(text, words)) {
      const f = finds.get(m.key);
      if (f) {
        f.count++;
        continue;
      }
      const before = text.slice(Math.max(0, m.start - 30), m.start).replace(/\s+/g, ' ');
      const after = text.slice(m.end, m.end + 30).replace(/\s+/g, ' ');
      finds.set(m.key, { kind: m.kind, key: m.key, value: m.value, count: 1, context: `${m.start > 30 ? '…' : ''}${before}${m.value}${after}${m.end + 30 < text.length ? '…' : ''}` });
    }
  }
  const order: FindKind[] = ['sin', 'card', 'health', 'secret', 'phone', 'email', 'postal', 'word'];
  return [...finds.values()].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || b.count - a.count);
}

/** Replaces the chosen details in one piece of text. `label` gives the words to put in their place. */
export function redactText(text: string, hide: Set<string>, label: (kind: FindKind) => string, words: string[] = []): string {
  if (!text || hide.size === 0) return text;
  let out = '';
  let pos = 0;
  for (const m of findInText(text, words)) {
    if (!hide.has(m.key)) continue;
    out += text.slice(pos, m.start) + label(m.kind);
    pos = m.end;
  }
  return out + text.slice(pos);
}

/**
 * Makes a copy of a conversation that is ready to share:
 * chosen details are replaced, and results from connected apps are left out unless asked for.
 * The conversation in memory is not changed.
 */
export function redactConversation(c: Conversation, hide: Set<string>, o: ShareOptions, label: (kind: FindKind) => string, appNote: (app: string) => string, words: string[] = []): Conversation {
  const fix = (s: string) => redactText(s, hide, label, words);
  return {
    ...c,
    title: fix(c.title),
    summary: c.summary ? fix(c.summary) : undefined,
    messages: c.messages.map((m) => ({
      ...m,
      blocks: m.blocks.map((b): Block => {
        if (isAppResult(b) && !o.includeAppResults) return { kind: 'tool_result', toolName: b.toolName, appName: b.appName, toolUseId: b.toolUseId, text: appNote(b.appName!) };
        const copy: Block = { ...b, text: fix(b.text) };
        if (b.detail) copy.detail = fix(b.detail);
        if (b.statusText) copy.statusText = fix(b.statusText);
        return copy;
      }),
    })),
  };
}
