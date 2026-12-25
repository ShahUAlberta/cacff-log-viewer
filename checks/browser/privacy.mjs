import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { start, check, done, text, BUILT_FILE, DIST, TMP } from './lib.mjs';
const { browser, context, page, errors, requests } = await start();

// Trusted Types
check('worker is running under Trusted Types', await page.evaluate(() => new Promise((r) => setTimeout(r, 300))).then(() => page.workers().length === 1));
check('raw HTML is refused by the browser', await page.evaluate(() => { const d = document.createElement('div'); try { d.innerHTML = '<b>x</b>'; return false; } catch { return true; } }));
check('other script addresses are refused', await page.evaluate(() => { try { new Worker('https://example.com/x.js'); return false; } catch { return true; } }));

// Hidden characters and unsafe HTML in a log
const tricky = [{ uuid: 'h', name: 'Invoice\u202Efdp.exe', chat_messages: [
  { sender: 'human', text: 'Open pay\u200Dpal.example now. <img src=x onerror=alert(1)> <script>alert(2)</script> My SIN is 046 454 286.', created_at: '2026-12-01T10:00:00Z' },
  { sender: 'assistant', content: [{ type: 'tool_use', id: 't', name: 'search_threads', input: { q: 'x' }, integration_name: 'Gmail' }, { type: 'tool_result', tool_use_id: 't', integration_name: 'Gmail', content: [{ type: 'text', text: 'From other.person@example.org, phone 587-555-0142' }] }, { type: 'text', text: 'Do not open it. Daniel is not a real adviser.' }], created_at: '2026-12-01T10:01:00Z' }] }];
const trickyFile = join(TMP, 'tricky.json');
writeFileSync(trickyFile, JSON.stringify(tricky));
await page.setInputFiles('#file-input', [trickyFile]);
await page.waitForFunction(() => document.querySelector('#load-result:not([hidden])')?.textContent.includes('1 conversation was found'));
await page.click('#load-result button:has-text("Read my conversations")');
await page.click('.conv-item');
await page.waitForSelector('#chat h2');
const hc = await page.$$eval('.messages .hidden-char', (e) => e.map((x) => x.textContent)); const hcAll = await page.$$eval('.hidden-char', (e) => e.length);
check('hidden characters shown as marked boxes', hc.join(',') === '[U+200D]' && hcAll === 4, hc.join(',') + ' all=' + hcAll);
check('hidden character notice', (await text(page, '#chat .chat-header')).includes('This conversation has 2 hidden characters.'));
check('HTML in a log is shown as text', await page.$$eval('#chat img, #chat script', (e) => e.length) === 0 && (await text(page, '#chat')).includes('<script>alert(2)</script>'));
check('connected app result is marked', (await text(page, '#chat')).includes("This came from a connected app. It may hold other people's information."));

// Check before you share
await page.click('button:has-text("Save as a text file")');
await page.waitForSelector('#share-panel');
check('share panel gets focus', await page.evaluate(() => document.activeElement?.id === 'share-panel'));
let panel = await text(page, '#share-panel');
check('finds the SIN', panel.includes('Hide: Social Insurance Number 046 454 286'), panel);
check('app results are off by default', !(await page.isChecked('#inc-apps')) && !panel.includes('587-555-0142'));
check('says the check can miss things', panel.includes('This check can miss things'));
let [dl] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Save as a text file now")')]);
let md = readFileSync(await dl.path(), 'utf8');
check('SIN hidden in the saved file', !md.includes('046 454 286') && md.includes('[Social Insurance Number hidden]'));
check('app result left out of the saved file', !md.includes('other.person@example.org') && md.includes('A result from Gmail was left out'));
check('HTML made safe in the saved file', !md.includes('<img') && !md.includes('<script>') && md.includes('&lt;img src=x'));
check('hidden characters visible in the saved file', md.includes('Invoice[U+202E]fdp.exe') && md.includes('pay[U+200D]pal'));
// Include app results, hide a chosen word, keep the SIN visible
await page.check('#inc-apps');
await page.waitForFunction(() => document.querySelector('#share-panel')?.textContent.includes('587-555-0142'));
await page.fill('#share-words', 'Daniel');
await page.click('button:has-text("Look for these words")');
await page.waitForFunction(() => document.querySelector('#share-panel')?.textContent.includes('Word you chose'));
check('focus stays on the words field', await page.evaluate(() => document.activeElement?.id === 'share-words'));
await page.uncheck('#find-0');
[dl] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Save as a text file now")')]);
md = readFileSync(await dl.path(), 'utf8');
check('unticked item is kept', md.includes('046 454 286'));
check('app result included when asked, with its details hidden', md.includes('From [Email address hidden], phone [Phone number hidden]'), md.match(/From .*/)?.[0]);
check('chosen word hidden', md.includes('[Word you chose hidden] is not a real adviser') && !md.includes('Daniel'));

// Printing
await page.check('#find-0');
await page.evaluate(() => { window.print = () => { window.__printed = document.querySelector('#chat').textContent; }; });
await page.click('button:has-text("Print or save as PDF now")');
const printed = await page.evaluate(() => window.__printed);
check('printed copy hides the details', !printed.includes('046 454 286') && printed.includes('[Social Insurance Number hidden]'));
check('the copy stays on screen after printing', (await text(page, '#copy-banner')).includes('You are looking at the copy that is printed.') && !(await text(page, '#chat .messages')).includes('046 454 286'));
await page.click('button:has-text("Go back to the full conversation")');
check('the full conversation comes back', (await text(page, '#chat .messages')).includes('046 454 286') && await page.$('#copy-banner') === null);

const real = errors.filter((e) => !/Trusted(HTML|ScriptURL)/.test(e) && !/example\.com\/x\.js/.test(e));
check('viewer: no console errors (apart from the two probes above)', real.length === 0, real.join(' | '));
check('viewer: no network requests', requests.length === 0, requests.join(' | '));

// The checker page
const v = await context.newPage();
const vErrors = [];
v.on('console', (m) => m.type() === 'error' && vErrors.push(m.text()));
v.on('pageerror', (e) => vErrors.push(String(e)));
await v.goto(DIST.replace('cacff-log-viewer.html', 'verify.html'));
await v.setInputFiles('#file', BUILT_FILE);
await v.waitForSelector('#result:not([hidden])');
check('checker says yes for the real file', (await text(v, '#verdict')).startsWith('Yes. This is the real file') && await v.evaluate(() => document.querySelector('#result').className === 'ok'), await text(v, '#result'));
check('checker shows 8 characters', (await text(v, '#short')).length === 8 && (await text(v, '#expected')).startsWith(await text(v, '#short')));
const changedFile = join(TMP, 'changed.html');
writeFileSync(changedFile, readFileSync(BUILT_FILE, 'utf8') + ' ');
await v.setInputFiles('#file', changedFile);
await v.waitForFunction(() => document.querySelector('#result').className === 'bad');
check('checker says no when one character changes', (await text(v, '#verdict')).startsWith('No. This file is not the same'));
check('checker: no errors', vErrors.length === 0, vErrors.join(' | '));
await v.screenshot({ path: 'verify.png', fullPage: true });
await browser.close();
process.exit(done('Browser check, privacy') ? 1 : 0);
