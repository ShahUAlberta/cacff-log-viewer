/**
 * Shared helpers for the browser checks.
 *
 * These checks open the built file in a real browser, the way a person would, straight from disk.
 * Playwright is not a dependency of this project. Install it yourself to run them (see README.md here).
 */
import { mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
export const ROOT = resolve(here, '../..');
export const BUILT_FILE = join(ROOT, 'dist', 'cacff-log-viewer.html');
export const DIST = pathToFileURL(BUILT_FILE).href;
export const VERIFY = pathToFileURL(join(ROOT, 'dist', 'verify.html')).href;
/** A fresh folder for files a check makes up. Nothing is written into the project. */
export const TMP = mkdtempSync(join(tmpdir(), 'cacff-check-'));

// TOOLS_FROM can point at a folder that holds node_modules with playwright (and axe-core).
export const requireTool = createRequire(process.env.TOOLS_FROM ? join(resolve(process.env.TOOLS_FROM), 'x.js') : import.meta.url);
function loadPlaywright() {
  try {
    return requireTool('playwright');
  } catch {
    // playwright-core is the same tool without its own browser. It is enough when CHROME_PATH is set.
    return requireTool('playwright-core');
  }
}
export const { chromium } = loadPlaywright();

export function launch() {
  return chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: process.env.CI || process.env.NO_SANDBOX ? ['--no-sandbox'] : [] });
}

export async function start(opts = {}) {
  const browser = await launch();
  const context = await browser.newContext({ viewport: { width: 1200, height: 900 }, locale: opts.locale ?? 'en-CA', acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  const requests = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  // Any request that is not the file itself breaks the promise that nothing leaves the device.
  page.on('request', (r) => {
    const u = r.url();
    if (!u.startsWith('file:') && !u.startsWith('blob:') && !u.startsWith('data:')) requests.push(u);
  });
  await page.goto(opts.url ?? DIST);
  return { browser, context, page, errors, requests };
}

let failed = 0;
let passed = 0;
export function check(name, cond, detail = '') {
  if (cond) passed++;
  else {
    failed++;
    console.log('  FAIL:', name, detail ? `-> ${String(detail).slice(0, 300)}` : '');
  }
}
export function done(label) {
  console.log(`${label}: ${passed} passed, ${failed} failed`);
  return failed;
}
export const text = async (page, sel) => ((await page.textContent(sel)) ?? '').replace(/\s+/g, ' ').trim();
