/**
 * Accessibility scan (axe-core) of every screen, in English with light colours and in French with dark colours.
 * It also checks that a narrow phone screen never scrolls sideways, and that buttons are big enough to tap.
 *
 * The page's own safety rules block any added script, and that is what we want for real use.
 * So this scan runs in a browser session that sets those rules aside. The app file itself is not changed.
 */
import { readFileSync } from 'node:fs';
import { DIST, launch, requireTool } from './lib.mjs';
const axe = readFileSync(requireTool.resolve('axe-core/axe.min.js'), 'utf8');
const browser = await launch();
let total = 0;
async function scan(page, label) {
  const r = await page.evaluate(async () => await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } }));
  for (const v of r.violations) { total += v.nodes.length; console.log(`  [${label}] ${v.impact} ${v.id}: ${v.help} (${v.nodes.length})`); for (const n of v.nodes.slice(0, 3)) console.log('      ', n.target.join(' '), '|', (n.failureSummary || '').split('\n')[1]?.trim().slice(0, 140)); }
}
for (const [lang, theme] of [['en', 'light'], ['fr', 'dark']]) {
  const context = await browser.newContext({ viewport: { width: 1200, height: 900 }, bypassCSP: true });
  const page = await context.newPage();
  await page.goto(DIST);
  await page.addScriptTag({ content: axe });
  const L = (en, fr) => (lang === 'fr' ? fr : en);
  const tag = `${lang}/${theme}`;
  if (lang === 'fr') await page.click('button[data-lang="fr"]');
  if (theme === 'dark') await page.click(`button:has-text("${L('Dark', 'Sombre')}")`);
  await scan(page, `${tag} open`);
  await page.click(`nav button:has-text("${L('Help', 'Aide')}")`);
  await scan(page, `${tag} help`);
  await page.click(`nav button:has-text("${L('Open a file', 'Ouvrir un fichier')}")`);
  await page.click('#sample-full-btn');
  await page.waitForSelector('#load-result:not([hidden])');
  await scan(page, `${tag} loaded`);
  await page.click(`#load-result button:has-text("${L('See your export', 'Voir votre exportation')}")`);
  await page.waitForSelector('.card');
  await scan(page, `${tag} export`);
  for (const b of [L('See projects', 'Voir les projets'), L('See scheduled tasks', 'Voir les tâches planifiées'), L('See what Claude remembers', 'Voir ce que Claude retient')]) {
    await page.click(`button:has-text("${b}")`);
    await page.waitForSelector('#export-sub-title');
    await scan(page, `${tag} ${b}`);
    await page.click(`button:has-text("${L('Back to your export', 'Retour à votre exportation')}")`);
    await page.waitForSelector('.card');
  }
  await page.click(`button:has-text("${L('See things to look at', 'Voir les points à examiner')}")`);
  await page.waitForSelector('#export-sub-title');
  await scan(page, `${tag} signs list`);
  await page.click(`button:has-text("${L('Open this conversation', 'Ouvrir cette conversation')}")`);
  await page.waitForSelector('.signs-panel');
  for (const s of await page.$$('.sign summary')) await s.click();
  for (const s of await page.$$('.messages details > summary')) await s.click().catch(() => {});
  await scan(page, `${tag} conversation`);
  await page.click(`button:has-text("${L('Save as a text file', 'Enregistrer comme fichier texte')}")`);
  await page.waitForSelector('#share-panel');
  await scan(page, `${tag} share`);
  await page.click(`button:has-text("${L('Help me report this', 'Aidez-moi à signaler ceci')}")`);
  await page.waitForSelector('.report-text');
  await scan(page, `${tag} report`);
  await page.click(`nav button:has-text("${L('Summary', 'Résumé')}")`);
  await page.waitForTimeout(500);
  await scan(page, `${tag} summary`);
  await page.click('nav button:has-text("Conversations")');
  await page.waitForSelector('.conv-item');
  await page.click('summary:has-text("' + L('More filters', 'Plus de filtres') + '")');
  await scan(page, `${tag} list+filters`);
  await page.setViewportSize({ width: 360, height: 740 });
  await scan(page, `${tag} phone`);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  if (overflow) { total++; console.log(`  [${tag}] the page scrolls sideways at 360px`); }
  await page.setViewportSize({ width: 320, height: 640 });
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)) { total++; console.log(`  [${tag}] the page scrolls sideways at 320px`); }
  // WCAG 2.2: targets at least 24 by 24 CSS pixels
  const small = await page.evaluate(() => [...document.querySelectorAll('button, a[href], input, select, summary')].filter((e) => e.checkVisibility() && !e.closest('p, li') ).map((e) => { const r = e.getBoundingClientRect(); return { t: (e.textContent || e.id).trim().slice(0, 30), w: Math.round(r.width), h: Math.round(r.height) }; }).filter((x) => x.w && (x.w < 24 || x.h < 24)));
  if (small.length) { total += small.length; console.log(`  [${tag}] targets under 24px:`, JSON.stringify(small).slice(0, 400)); }
  await context.close();
}
await browser.close();
console.log(`Accessibility scan: ${total} problems found`);
process.exit(total ? 1 : 0);
