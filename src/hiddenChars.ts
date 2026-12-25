/**
 * Hidden characters.
 *
 * Some characters do not show on screen but change how text reads. They can be used to make a line
 * look different from what is really stored, for example to hide an instruction or to flip the order of letters.
 * The viewer shows them as small marked boxes instead of leaving them invisible.
 */
import { k } from './i18n';

const NAMES: Record<number, string> = {
  0x200b: k('zero-width space'),
  0x200c: k('zero-width non-joiner'),
  0x200d: k('zero-width joiner'),
  0x200e: k('left-to-right mark'),
  0x200f: k('right-to-left mark'),
  0x202a: k('left-to-right embedding'),
  0x202b: k('right-to-left embedding'),
  0x202c: k('pop direction'),
  0x202d: k('left-to-right override'),
  0x202e: k('right-to-left override'),
  0x2060: k('word joiner'),
  0x2066: k('left-to-right isolate'),
  0x2067: k('right-to-left isolate'),
  0x2068: k('first-strong isolate'),
  0x2069: k('pop isolate'),
  0xfeff: k('zero-width no-break space'),
  0x001b: k('escape (terminal control code)'),
  0x00ad: k('soft hyphen'),
};

// Control codes (except tab, new line and return), direction controls, zero-width characters and invisible tag characters.
const CANDIDATE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]|\udb40[\udc00-\udc7f]/g;
const ASCII_WORD = /[A-Za-z0-9]/;

export interface Hidden {
  index: number;
  length: number;
  code: string;
  name: string;
}

/**
 * Lists the hidden characters in a piece of text.
 * Zero-width joiners are a normal part of emoji and of languages such as Urdu, Persian and Hindi,
 * so they are only reported when they sit between plain English letters or digits.
 */
export function findHidden(text: string): Hidden[] {
  if (!text) return [];
  CANDIDATE.lastIndex = 0;
  if (!CANDIDATE.test(text)) return [];
  const out: Hidden[] = [];
  CANDIDATE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = CANDIDATE.exec(text))) {
    const cp = m[0].codePointAt(0)!;
    if (cp === 0x200c || cp === 0x200d) {
      const before = text[m.index - 1] ?? '';
      const after = text[m.index + 1] ?? '';
      if (!(ASCII_WORD.test(before) && ASCII_WORD.test(after))) continue;
    }
    // A byte-order mark at the very start of text is harmless.
    if (cp === 0xfeff && m.index === 0) continue;
    const code = `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
    const name = NAMES[cp] ?? (cp >= 0xe0000 ? k('invisible tag character') : k('control character'));
    out.push({ index: m.index, length: m[0].length, code, name });
  }
  return out;
}

/** Replaces each hidden character with a visible marker such as [U+202E]. Used when saving a file. */
export function showHidden(text: string): string {
  const found = findHidden(text);
  if (found.length === 0) return text;
  let out = '';
  let pos = 0;
  for (const h of found) {
    out += text.slice(pos, h.index) + `[${h.code}]`;
    pos = h.index + h.length;
  }
  return out + text.slice(pos);
}
