import { start, check, done, text } from './lib.mjs';
const { browser, page, errors, requests } = await start();
await page.click('#sample-full-btn');
await page.waitForSelector('#load-result:not([hidden])');
const result = await text(page, '#load-result');
check('result counts conversations', result.includes('4 conversations were found'), result);
check('result names other parts', result.includes('Also found') && result.includes('what Claude remembers about you') && result.includes('your sign-in history'), result);
await page.click('#load-result button:has-text("See your export")');
await page.waitForSelector('.card');
const cards = await page.$$eval('.card h2', (e) => e.map((x) => x.textContent));
check('overview cards', ['Chats on the Claude website and apps', 'Claude Code in the cloud', 'Claude Design chats', 'Scheduled tasks', 'Projects', 'What Claude remembers', 'What you have shared', 'Check your sign-ins'].every((c) => cards.includes(c)), cards.join(' | '));
const flags = await page.$$eval('.card-note', (e) => e.map((x) => x.textContent));
check('overview flags', flags.includes('1 run failed.') && flags.includes('1 item can be seen by other people.') && flags.includes('1 sign-in is worth a look.'), flags.join(' | '));

// Projects
await page.click('button:has-text("See projects")');
await page.waitForSelector('#export-sub-title');
check('projects title focus', await page.evaluate(() => document.activeElement?.id === 'export-sub-title'));
await page.click('summary:has-text("Documents (1)")');
await page.click('#export-body button:has-text("Read garden-notes.md")');
await page.waitForFunction(() => document.querySelector('#export-body').textContent.includes('Raised bed on the south side'));
check('project doc read on request', true);
await page.click('button:has-text("Back to your export")');
await page.waitForSelector('.card');

// Scheduled tasks
await page.click('button:has-text("See scheduled tasks")');
await page.waitForFunction((t) => document.querySelector('#export-sub-title')?.textContent === t, 'Scheduled tasks');
const tasks = await text(page, '#export-body');
check('task schedule in words', /When: Every Monday at 6:00 a\.m\./.test(tasks), tasks);
check('task runs', tasks.includes('It ran 2 times') && tasks.includes('1 run failed.'), tasks);
await page.click('button:has-text("Back to your export")');
await page.waitForSelector('.card');

// Memory (private)
await page.click('button:has-text("See what Claude remembers")');
await page.waitForFunction((t) => document.querySelector('#export-sub-title')?.textContent === t, 'What Claude remembers');
const mem = await text(page, '#export-body');
check('memory private note', mem.includes('This part is private'), mem.slice(0, 200));
check('memory notes listed', mem.includes('/profile.md') && mem.includes('/topics/money.md') && mem.includes('Memory notes (2)'));
check('memory screen marked private', await page.evaluate(() => document.querySelector('#export-body').classList.contains('private-screen')));
await page.emulateMedia({ media: 'print' });
check('memory not printed', await page.evaluate(() => getComputedStyle(document.querySelector('#export-body')).display === 'none' && getComputedStyle(document.querySelector('#export-print-note')).display !== 'none'));
await page.emulateMedia({ media: 'screen' });
const [dl] = await Promise.all([page.waitForEvent('download'), (async () => { await page.click('summary:has-text("/profile.md")'); await page.click('details[open] button:has-text("Save this one note")'); })()]);
check('one memory note can be saved on request', dl.suggestedFilename() === 'profilemd.txt', dl.suggestedFilename());
await page.click('button:has-text("Back to your export")');
await page.waitForSelector('.card');

// Shared
await page.click('button:has-text("Check what is shared")');
await page.waitForFunction((t) => document.querySelector('#export-sub-title')?.textContent === t, 'What you have shared');
const shared = await text(page, '#export-body');
check('shared warning', shared.includes('1 item can be seen by other people.') && shared.includes('Did you mean to share these?'));
check('shared links left out', !shared.includes('example.com/removed'));
await page.click('button:has-text("Back to your export")');
await page.waitForSelector('.card');

// Sign-ins
await page.click('button:has-text("Check sign-ins")');
await page.waitForFunction((t) => document.querySelector('#export-sub-title')?.textContent === t, 'Check your sign-ins');
let signins = await text(page, '#export-body');
check('sign-in flagged', signins.includes('1 sign-in is worth a look.') && signins.includes('Different country than usual'), signins.slice(0, 400));
check('IP hidden at first', !signins.includes('198.51.100.77'));
await page.click('button:has-text("Show technical details")');
signins = await text(page, '#export-body');
check('IP shown on request', signins.includes('198.51.100.77'));
check('flagged row styled', await page.$$eval('tr.row-flag', (r) => r.length) === 1);
await page.click('button:has-text("Back to your export")');
await page.waitForSelector('.card');

// Cloud sessions via card
await page.click('.card:has(h2:has-text("Claude Code in the cloud")) button');
await page.waitForFunction(() => document.querySelector('#list-count')?.textContent.startsWith('Showing 1 of'));
const item = await text(page, '.conv-item');
check('cloud session titled from its task', item.includes('Weekly backup check, December 9, 2026'), item);
await page.click('.conv-item');
await page.waitForSelector('#chat h2');
const chatMeta = await text(page, '.chat-meta');
check('run status shown', chatMeta.includes('Ran on schedule. Finished successfully.'), chatMeta);
await page.click('#clear-filters');

// Earlier versions
await page.waitForFunction(() => document.querySelector('#list-count')?.textContent === '4 conversations');
await page.click('.conv-item:has-text("Birthday message for my sister")');
await page.waitForFunction(() => document.querySelector('#chat h2')?.textContent.includes('Birthday'));
check('list counts the final version only', (await text(page, '.conv-item:has-text("Birthday message")')).includes('2 messages'));
check('final version shown', await page.$$eval('#chat article', (a) => a.length) === 2);
await page.click('button:has-text("Show earlier versions (2)")');
check('earlier versions shown on request', await page.$$eval('#chat article', (a) => a.length) === 4 && await page.$$eval('.msg-earlier', (a) => a.length) === 2);

// Sources, attachment text, timing
await page.click('.conv-item:has-text("Help with an investment message")');
await page.waitForFunction(() => document.querySelector('#chat h2')?.textContent.includes('investment'));
const chat = await text(page, '#chat');
check('web sources listed as plain text', chat.includes('Web pages Claude cited (1)') && await page.$$eval('#chat a[href^="http"]', (a) => a.length) === 0);
check('attachment text available', chat.includes('Show the text of this file') && chat.includes('message-from-daniel.txt'));
check('tool timing', chat.includes('took 3 seconds'), chat.match(/sent back[^.]{0,60}/)?.[0]);
check('message position in accessible name', (await page.getAttribute('#chat article', 'aria-label')) === 'Message 1 of 4');

// Private parts are not searchable
await page.fill('#search', 'Retired');
await page.waitForFunction(() => document.querySelector('#list-count')?.textContent.startsWith('Showing 0 of'));
check('memory text is not searchable', true);
await page.fill('#search', '198.51.100.77');
await page.waitForFunction(() => document.querySelector('#list-count')?.textContent.startsWith('Showing 0 of'));
await page.fill('#search', '');
await page.waitForFunction(() => document.querySelector('#list-count')?.textContent === '4 conversations');

// Advanced tools
check('no JSON button by default', await page.$$eval('button:has-text("Save as JSON")', (b) => b.length) === 0);
await page.evaluate(() => { document.querySelector('#more-filters').open = true; });
await page.check('#advanced-toggle');
await page.waitForSelector('button:has-text("Save as JSON")');
const toolOptions = await page.$$eval('#filter-tool option', (o) => o.map((x) => x.textContent));
check('tool filter filled', toolOptions.some((o) => o.startsWith('Bash')) && toolOptions.some((o) => o.startsWith('web_search')), toolOptions.join(','));
await page.selectOption('#filter-tool', 'Bash');
await page.waitForFunction(() => document.querySelector('#list-count')?.textContent.startsWith('Showing 1 of'));
await page.selectOption('#filter-tool', '');
await page.fill('#search', 'card');
await page.waitForFunction(() => document.querySelector('#list-count')?.textContent.startsWith('Showing'));
const before = await text(page, '#list-count');
await page.check('#whole-word');
await page.waitForFunction((b) => document.querySelector('#list-count')?.textContent !== b, before).catch(() => {});
await page.fill('#search', '');
await page.uncheck('#whole-word');
await page.waitForFunction(() => document.querySelector('#list-count')?.textContent === '4 conversations');
await page.click('#chat h2');
await page.keyboard.press('/');
check('slash focuses search', await page.evaluate(() => document.activeElement?.id === 'search'));
await page.keyboard.press('Escape');
await page.click('#chat h2');
const titleBefore = await text(page, '#chat h2');
await page.keyboard.press('j');
await page.waitForFunction((b) => document.querySelector('#chat h2')?.textContent !== b, titleBefore);
check('J moves to the next conversation', true);
const [json] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Save as JSON")')]);
check('JSON download', json.suggestedFilename().endsWith('.json'));
check('message details available', await page.$$eval('summary:has-text("Details of this message")', (s) => s.length) > 0);

// Summary and closing
await page.click('[data-view="summary"]');
await page.waitForSelector('#summary-body .stat');
const stats = await text(page, '#summary-body .stat-grid');
check('summary totals', stats.includes('4Conversations'), stats);
check('summary has no private text', !(await text(page, '#summary-body')).includes('Retired'));
await page.click('[data-view="open"]');
await page.click('#clear-btn');
await page.click('[data-view="export"]');
await page.waitForSelector('#no-data-export', { state: 'visible' }).catch(() => {});
check('export empty after closing files', await page.isVisible('#no-data-export') && (await text(page, '#export-body')) === '');
check('no console errors', errors.length === 0, errors.join(' | '));
check('no network requests', requests.length === 0, requests.join(' | '));
await page.screenshot({ path: 'a-final.png' });
await browser.close();
process.exit(done('Browser check, features') ? 1 : 0);
