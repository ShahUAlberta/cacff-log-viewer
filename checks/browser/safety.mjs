import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { start, check, done, text, TMP } from './lib.mjs';
const { browser, page, errors, requests } = await start();
await page.click('#sample-full-btn');
await page.waitForSelector('#load-result:not([hidden])');
await page.click('#load-result button:has-text("See your export")');
await page.waitForSelector('.card');

// Things to look at: overview card and list
const first = await text(page, '.card');
check('things to look at card comes first', first.startsWith('Things to look at') && first.includes('2 conversations'), first);
await page.click('button:has-text("See things to look at")');
await page.waitForFunction(() => document.querySelector('#export-sub-title')?.textContent === 'Things to look at');
const list = await text(page, '#export-body');
check('signs list names the signs', list.includes('Help with an investment message') && list.includes('Someone asked for secrecy') && list.includes('Payment by cryptocurrency'), list.slice(0, 300));
await page.click('button:has-text("Open this conversation")');
await page.waitForFunction(() => document.querySelector('#chat h2')?.textContent.includes('investment'));

// Signs panel in the conversation
const panel = await text(page, '.signs-panel');
check('panel is calm and specific', panel.includes('This tool found 6 kinds of warning sign') && panel.includes('It cannot tell if anything is wrong'), panel.slice(0, 200));
check('several signs note', panel.includes('Several different signs appear together'));
check('never says it is a scam', !/this is a scam|scam detected|fraud detected/i.test(panel));
await page.click('.sign summary:has-text("Someone asked for secrecy")');
const sign = await text(page, '.sign[open]');
check('sign quotes the exact line and gives one step', sign.includes('You wrote (message 1)') && sign.includes('not to tell my bank or my family') && sign.includes('What you can do: Talk to someone you trust'), sign);
await page.click('.sign summary:has-text("A personal number was typed")');
check('shared number is masked in the quote', !(await text(page, '.sign[open]:has-text("personal number")')).includes('046 454 286'));

// Report helper
await page.click('.signs-panel button:has-text("Help me report this")');
await page.waitForSelector('#report-title');
check('report title gets focus', await page.evaluate(() => document.activeElement?.id === 'report-title'));
await page.fill('#report-notes', 'I sent $5,000 on December 10.');
await page.waitForFunction(() => document.querySelector('#report-text').textContent.includes('SHA-256 fingerprint:'));
const report = await page.textContent('#report-text');
check('report has my words', report.includes('I sent $5,000 on December 10.'));
check('report has facts', report.includes('$5,000') && report.includes('587-555-0142') && report.includes('bc1qsamplewalletaddressxyz0123456789abcdefgh') && report.includes('pat.sample@example.com'), report);
check('report has where to report', report.includes('1-888-495-8501') && report.includes('reportcyberandfraud.canada.ca'));
check('report says nothing was sent', report.includes('This tool did not send this report anywhere.') && (await text(page, '.report')).includes('This tool never sends a report.'));
check('report has no send button and no links', await page.$$eval('.report a, .report button:has-text("Send")', (e) => e.length) === 0);
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Save these notes as a text file")')]);
check('report saved as text', dl.suggestedFilename().endsWith('.txt') && readFileSync(await dl.path(), 'utf8').includes('Fraud report notes'));
await page.emulateMedia({ media: 'print' });
check('only the notes print', await page.evaluate(() => getComputedStyle(document.querySelector('#report-text')).display !== 'none' && getComputedStyle(document.querySelector('.report .no-print')).display === 'none'));
await page.emulateMedia({ media: 'screen' });
await page.click('button:has-text("Back to the conversation")');
await page.waitForSelector('.signs-panel');

// What Claude did
await page.click('#clear-filters');
await page.click('.conv-item:has-text("Weekly backup check")');
await page.waitForFunction(() => document.querySelector('#chat h2')?.textContent.includes('Weekly backup'));
const summary = await text(page, '#activity-panel summary');
check('activity summary', summary === 'What Claude did (4 actions, 3 marked for a closer look)', summary);
await page.click('#activity-panel summary');
const act = await text(page, '#activity-panel');
check('activity in plain words', act.includes('In this conversation Claude ran 2 commands, created or replaced 1 file and read 1 file.'), act.slice(0, 300));
check('risk marks use words', act.includes('Touches passwords or keys') && act.includes('Runs something from the internet') && act.includes('Deletes things') && act.includes('A mark means the action could change or expose something important'));
await page.check('#only-risky');
await page.waitForFunction(() => document.querySelectorAll('#activity-panel .action').length === 3);
check('filter shows only marked actions and keeps focus', await page.evaluate(() => document.activeElement?.id === 'only-risky' && document.querySelector('#activity-panel').open));
check('key in tool output is a sign', (await text(page, '.signs-panel')).includes('A password or key appeared in what a tool sent back'));

// Read aloud: present, and refuses politely when there is no local voice
const hasSpeech = await page.evaluate(() => 'speechSynthesis' in window);
if (hasSpeech) {
  check('read aloud button', await page.$('#read-aloud') !== null);
  await page.evaluate(() => { Object.defineProperty(window.speechSynthesis, 'getVoices', { configurable: true, writable: true, value: () => [{ localService: false, lang: 'en-CA', name: 'Online voice' }] }); });
  await page.click('#read-aloud');
  check('read aloud refuses online voices', (await text(page, '.chat-actions')).includes('This device has no voice that works without the internet'));
  await page.click('.conv-item:has-text("Birthday message")');
  await page.waitForFunction(() => document.querySelector('#chat h2')?.textContent.includes('Birthday'));
  const spoken = await page.evaluate(() => { const said = []; window.speechSynthesis.getVoices = () => [{ localService: true, lang: 'en-CA', name: 'Local voice' }]; window.SpeechSynthesisUtterance = function (text) { this.text = text; }; window.speechSynthesis.speak = (u) => said.push(u.text); document.querySelector('#read-aloud').click(); window.speechSynthesis.cancel(); return said; });
  check('read aloud speaks who and what, in short pieces', spoken[0] === 'You.' && spoken.some((s) => s.includes('funny birthday message')) && spoken.includes('Claude.'), spoken.join(' | '));
}

// On-device AI: hidden unless the browser has it and advanced tools are on
check('no AI button without advanced tools', await page.$('button:has-text("on-device AI")') === null);
await page.evaluate(() => { window.Summarizer = { availability: async () => 'downloadable', create: async () => { throw new Error('must not be called'); } }; document.querySelector('#more-filters').open = true; });
await page.check('#advanced-toggle');
await page.waitForSelector('button:has-text("Explain with on-device AI")');
await page.click('button:has-text("Explain with on-device AI")');
await page.waitForFunction(() => document.querySelector('#ai-box')?.textContent.length > 0);
check('AI does not start a download', (await text(page, '#ai-box')).includes('This viewer will not start it for you'));
await page.evaluate(() => { window.Summarizer = { availability: async () => 'available', create: async () => ({ summarize: async (t) => 'SUMMARY <b>bold</b> of ' + t.length + ' characters', destroy() {} }) }; });
await page.click('button:has-text("Explain with on-device AI")');
await page.waitForFunction(() => document.querySelector('#ai-box')?.textContent.includes('SUMMARY'));
const ai = await text(page, '#ai-box');
check('AI summary is labelled and shown as text', ai.includes('It can be wrong') && ai.includes('<b>bold</b>') && await page.$$eval('#ai-box b', (e) => e.length) === 0, ai);

// ChatGPT export (beta)
const t0 = 1765000000;
const gpt = [{ title: 'Trip ideas', create_time: t0, update_time: t0 + 600, conversation_id: 'gpt-1', current_node: 'n3', mapping: { root: { id: 'root', parent: null, children: ['n1', 'n2'], message: null }, n1: { id: 'n1', parent: 'root', children: [], message: { id: 'm1', author: { role: 'user' }, create_time: t0, content: { content_type: 'text', parts: ['Ideas for a trip?'] }, metadata: {} } }, n2: { id: 'n2', parent: 'root', children: ['n3'], message: { id: 'm2', author: { role: 'user' }, create_time: t0 + 60, content: { content_type: 'text', parts: ['Ideas for a quiet trip near Calgary?'] }, metadata: {} } }, n3: { id: 'n3', parent: 'n2', children: [], message: { id: 'm3', author: { role: 'assistant' }, create_time: t0 + 120, content: { content_type: 'text', parts: ['Try Canmore.'] }, metadata: { model_slug: 'gpt-sample' } } } } }];
const gptFile = join(TMP, 'conversations.json');
writeFileSync(gptFile, JSON.stringify(gpt));
await page.click('[data-view="open"]');
await page.setInputFiles('#file-input', [gptFile]);
await page.waitForFunction(() => document.querySelector('#load-result:not([hidden])')?.textContent.includes('1 conversation was found'));
await page.click('#load-result button:has-text("Read my conversations")');
await page.click('.conv-item:has-text("Trip ideas")');
await page.waitForFunction(() => document.querySelector('#chat h2')?.textContent === 'Trip ideas');
check('ChatGPT chat is read and marked beta', (await text(page, '.conv-item:has-text("Trip ideas")')).includes('ChatGPT') && (await text(page, '.conv-item:has-text("Trip ideas")')).includes('Beta') && (await text(page, '.chat-meta')).includes('new to the viewer'));
check('ChatGPT final version first', await page.$$eval('#chat article', (a) => a.length) === 2 && (await text(page, '#chat')).includes('Show earlier versions (1)'));

const real = errors.filter((e) => !/must not be called/.test(e));
check('no console errors', real.length === 0, real.join(' | '));
check('no network requests', requests.length === 0, requests.join(' | '));
await browser.close();
process.exit(done('Browser check, safety') ? 1 : 0);
