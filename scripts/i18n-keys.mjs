// Lists every piece of English wording the interface can show.
// The French file must have a translation for each one. A test checks this,
// so a new English sentence cannot ship without its French.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('../', import.meta.url).pathname;

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'locales' ? [] : files(path);
    return /\.ts$/.test(name) && !/\.d\.ts$/.test(name) ? [path] : [];
  });
}

const unquote = (quote, body) => (quote === "'" ? body.replace(/\\'/g, "'") : body.replace(/\\"/g, '"')).replace(/\\n/g, '\n').replace(/\\\\/g, '\\');
const STR = `(['"])((?:\\\\.|(?!\\1).)*)\\1`;

/** Wording used in code: t('...'), k('...') and plural(n, 'one', 'many'). */
export function codeKeys() {
  const keys = new Set();
  for (const file of files(join(root, 'src'))) {
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(new RegExp(`\\b[tk]\\(\\s*${STR}`, 'g'))) keys.add(unquote(m[1], m[2]));
    for (const m of src.matchAll(/\bplural\([^'"]*?,\s*(['"])((?:\\.|(?!\1).)*)\1\s*,\s*(['"])((?:\\.|(?!\3).)*)\3/g)) {
      keys.add(unquote(m[1], m[2]));
      keys.add(unquote(m[3], m[4]));
    }
  }
  return keys;
}

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
export const normalize = (s) => decode(s).replace(/\s+/g, ' ').trim();

/** Wording written straight into index.html. The Help text has its own French version, so it is skipped. */
export function htmlKeys() {
  let html = readFileSync(join(root, 'index.html'), 'utf8');
  html = html.replace(/<!--HELP-EN-->[\s\S]*?<!--\/HELP-FR-->/, '').replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<svg[\s\S]*?<\/svg>/g, '');
  const body = html.slice(html.indexOf('<body'));
  const keys = new Set();
  // Parts the code draws, or that must stay as they are, carry data-no-translate.
  const skipped = body.replace(/<(\w+)[^>]*\bdata-no-translate\b[^>]*>[\s\S]*?<\/\1>/g, '');
  for (const piece of skipped.split(/<[^>]+>/)) {
    const text = normalize(piece);
    if (text && /\p{L}/u.test(text)) keys.add(text);
  }
  for (const m of skipped.matchAll(/\b(?:aria-label|placeholder|title)="([^"]+)"/g)) keys.add(normalize(m[1]));
  for (const m of html.matchAll(/<title>([^<]+)<\/title>|<meta name="description" content="([^"]+)"/g)) keys.add(normalize(m[1] ?? m[2]));
  return keys;
}

export function allKeys() {
  return new Set([...codeKeys(), ...htmlKeys()]);
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const keys = [...allKeys()].sort((a, b) => a.localeCompare(b));
  console.log(JSON.stringify(keys, null, 1));
  console.error(`${keys.length} pieces of wording`);
}
