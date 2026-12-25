// Finishes the build and checks it.
//
// 1. Adds a strict Content Security Policy to the built page. The policy only allows the exact
//    inline script and style in the file (by hash), blocks every network connection
//    (connect-src 'none'), and turns on Trusted Types.
// 2. Makes the offline copy, cacff-log-viewer.html.
// 3. Builds verify.html, the "Is this the real file?" checker, with the fingerprint of that copy inside it.
// 4. Fails the build if anything could load from, or link to, another website.
import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const dist = new URL('dist/', root);
const file = new URL('index.html', dist);
const version = JSON.parse(readFileSync(new URL('package.json', root), 'utf8')).version;

const hash = (s) => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`;
const inline = (html, tag) => [...html.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'g'))].map((m) => m[1]);

function policy(html, { worker }) {
  return [
    "default-src 'none'",
    `script-src ${inline(html, 'script').map(hash).join(' ')}`,
    `style-src ${inline(html, 'style').map(hash).join(' ')}`,
    'img-src data: blob:',
    worker ? 'worker-src blob:' : "worker-src 'none'",
    "connect-src 'none'",
    "font-src 'none'",
    "media-src 'none'",
    "object-src 'none'",
    "frame-src 'none'",
    "manifest-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    // Trusted Types: the browser refuses raw text at dangerous places. src/trusted.ts allows only the page's own worker.
    "require-trusted-types-for 'script'",
    worker ? 'trusted-types default' : "trusted-types 'none'",
  ].join('; ');
}

function addPolicy(html, options, name) {
  if (!html.includes('<!--CSP-->')) fail(`The <!--CSP--> marker is missing from ${name}.`);
  return html.replace('<!--CSP-->', `<meta http-equiv="Content-Security-Policy" content="${policy(html, options)}" />`);
}

/* ---------- The viewer ---------- */

const html = addPolicy(readFileSync(file, 'utf8'), { worker: true }, 'index.html');
writeFileSync(file, html);
copyFileSync(file, new URL('cacff-log-viewer.html', dist));
const fingerprint = createHash('sha256').update(readFileSync(file)).digest('hex');

/* ---------- The checker ---------- */

const sha256Source = readFileSync(new URL('src/sha256.js', root), 'utf8').replace(/^export /gm, '');
const template = readFileSync(new URL('verify/verify.html', root), 'utf8');
if (!template.includes('/*SHA256_JS*/')) fail('The /*SHA256_JS*/ marker is missing from verify/verify.html.');
const verify = addPolicy(
  template
    .replace('/*SHA256_JS*/', () => sha256Source)
    .replaceAll('__VERSION__', version)
    .replaceAll('__SHA256__', fingerprint),
  { worker: false },
  'verify/verify.html',
);
writeFileSync(new URL('verify.html', dist), verify);

/* ---------- Checks ---------- */

const problems = [];
const allowed = ['index.html', 'cacff-log-viewer.html', 'verify.html'];
const extra = readdirSync(dist).filter((f) => !allowed.includes(f));
if (extra.length) problems.push(`The build should hold only ${allowed.join(', ')}, but also found: ${extra.join(', ')}`);
for (const [name, page] of [['index.html', html], ['verify.html', verify]]) {
  if (inline(page, 'script').length === 0) problems.push(`${name}: no inline script found.`);
  if (/<script[^>]+\bsrc=/i.test(page)) problems.push(`${name}: found an external <script src>.`);
  if (/<link[^>]+rel=["']?stylesheet/i.test(page)) problems.push(`${name}: found an external stylesheet.`);
  const urls = [...page.matchAll(/(?:src|href)\s*=\s*["']?(https?:)?\/\/[^"'\s>]+/gi)].map((m) => m[0]);
  if (urls.length) problems.push(`${name}: found links to other websites: ${urls.slice(0, 5).join(', ')}`);
  for (const rule of ["default-src 'none'", "connect-src 'none'", "form-action 'none'", "require-trusted-types-for 'script'"]) {
    if (!page.includes(rule)) problems.push(`${name}: the security policy is missing ${rule}.`);
  }
  if (/__VERSION__|__SHA256__|<!--CSP-->/.test(page)) problems.push(`${name}: a placeholder was not filled in.`);
}
if (/\b(fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource)\s*\(/.test(inline(html, 'script').join('\n').replace(/new XMLHttpRequest/g, 'XMLHttpRequest('))) {
  console.warn('Note: network functions are referenced in the bundle. The security policy still blocks them.');
}
if (problems.length) fail(problems.join('\n'));

const kb = (Buffer.byteLength(html) / 1024).toFixed(0);
console.log(`Build OK: version ${version}, single file dist/index.html (${kb} KB) with a strict CSP and Trusted Types.`);
console.log(`Offline copy: dist/cacff-log-viewer.html  SHA-256 ${fingerprint}`);
console.log(`Checker: dist/verify.html (first 8 characters: ${fingerprint.slice(0, 8)})`);

function fail(msg) {
  console.error(`Build check failed:\n${msg}`);
  process.exit(1);
}
