// Adds a strict Content Security Policy to the built page, then checks the build.
// The policy only allows the exact inline script and style in the file (by hash),
// and blocks every network connection (connect-src 'none').
import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';

const dist = new URL('../dist/', import.meta.url);
const file = new URL('index.html', dist);
let html = readFileSync(file, 'utf8');

const hash = (s) => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`;
const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const styles = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]);

const csp = [
  "default-src 'none'",
  `script-src ${scripts.map(hash).join(' ')}`,
  `style-src ${styles.map(hash).join(' ')}`,
  'img-src data: blob:',
  'worker-src blob:',
  "connect-src 'none'",
  "font-src 'none'",
  "media-src 'none'",
  "object-src 'none'",
  "frame-src 'none'",
  "manifest-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

if (!html.includes('<!--CSP-->')) fail('The <!--CSP--> marker is missing from index.html.');
html = html.replace('<!--CSP-->', `<meta http-equiv="Content-Security-Policy" content="${csp}" />`);
writeFileSync(file, html);
copyFileSync(file, new URL('cacff-log-viewer.html', dist));

// Checks
const problems = [];
const files = readdirSync(dist);
const extra = files.filter((f) => !['index.html', 'cacff-log-viewer.html'].includes(f));
if (extra.length) problems.push(`Build should be a single HTML file, but also found: ${extra.join(', ')}`);
if (scripts.length === 0) problems.push('No inline script found.');
if (/<script[^>]+\bsrc=/i.test(html)) problems.push('Found an external <script src>.');
if (/<link[^>]+rel=["']?stylesheet/i.test(html)) problems.push('Found an external stylesheet.');
const urls = [...html.matchAll(/(?:src|href)\s*=\s*["']?(https?:)?\/\/[^"'\s>]+/gi)].map((m) => m[0]);
if (urls.length) problems.push(`Found links to other websites: ${urls.slice(0, 5).join(', ')}`);
if (!html.includes("connect-src 'none'")) problems.push("CSP is missing connect-src 'none'.");
if (/\b(fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource)\s*\(/.test(scripts.join('\n').replace(/new XMLHttpRequest/g, 'XMLHttpRequest('))) {
  console.warn('Note: network functions are referenced in the bundle. The CSP still blocks them.');
}
if (problems.length) fail(problems.join('\n'));

const kb = (Buffer.byteLength(html) / 1024).toFixed(0);
console.log(`Build OK: single file dist/index.html (${kb} KB) with a strict CSP. Offline copy: dist/cacff-log-viewer.html`);

function fail(msg) {
  console.error(`Build check failed:\n${msg}`);
  process.exit(1);
}
