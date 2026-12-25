import { readFileSync } from 'node:fs';
import { allKeys } from '../../scripts/i18n-keys.mjs';
import { start, check, done, text } from './lib.mjs';
const keys = [...allKeys()];
const SAME = new Set(['[Audio]', '[Document]', 'action', 'actions', 'CACFF Claude Log Viewer', 'ChatGPT', 'Claude', 'Claude Code', 'Claude Design', 'conversation', 'Conversation', 'conversations', 'Conversations', 'Date', 'Design', 'document', 'Document', 'documents', 'message', 'messages', 'Messages', 'minute', 'minutes', 'Normal', 'Page', 'Source', 'Total', 'Version', 'You', 'or', 'time', 'times']);
const english = keys.filter((k) => !SAME.has(k) && !k.includes('{'));
const { browser, page, errors, requests } = await start();

/** Visible wording still in English while French is on. Text from the user's own files is not counted. */
async function leftovers() {
  return page.evaluate((english) => {
    const set = new Set(english);
    const out = [];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const p = n.parentElement;
      // The French Help names some buttons of the Claude website in English, with the French beside them.
      if (!p || p.closest('script,style,code,kbd,#help-en,#help-fr strong,[hidden]') || !p.checkVisibility()) continue;
      const s = n.nodeValue.replace(/\s+/g, ' ').trim();
      if (s && set.has(s)) out.push(s);
    }
    for (const e of document.querySelectorAll('[aria-label],[placeholder],[title]')) {
      if (e.closest('#help-en,[hidden]')) continue;
      for (const a of ['aria-label', 'placeholder', 'title']) { const v = e.getAttribute(a); if (v && set.has(v.trim())) out.push(`@${a}=${v}`); }
    }
    return [...new Set(out)];
  }, english);
}

check('starts in English', (await page.getAttribute('html', 'lang')) === 'en-CA' && (await text(page, 'h1')).length > 0);
await page.click('button[data-lang="fr"]');
check('html lang is fr-CA', (await page.getAttribute('html', 'lang')) === 'fr-CA');
check('French button is pressed', (await page.getAttribute('button[data-lang="fr"]', 'aria-pressed')) === 'true' && (await page.getAttribute('button[data-lang="en"]', 'aria-pressed')) === 'false');
const nav = await text(page, 'nav');
check('menu is in French', nav.includes('Ouvrir un fichier') && nav.includes('Votre exportation') && nav.includes('Résumé') && nav.includes('Aide'), nav);
const open = await text(page, '#view-open');
check('open screen is in French', open.includes('Votre fichier reste sur votre appareil') || open.includes('ne quitte jamais'), open.slice(0, 300));
check('no English left on the open screen', (await leftovers()).length === 0, (await leftovers()).join(' | '));

// Help
await page.click('nav button:has-text("Aide")');
check('French help shown, English help hidden', (await page.isVisible('#help-fr')) && !(await page.isVisible('#help-en')));
const help = await text(page, '#help-fr');
check('French help covers privacy and reporting', /Centre antifraude du Canada/.test(help) && /1-888-495-8501/.test(help) && /appareil/.test(help), help.slice(0, 200));
check('no English left on the help screen', (await leftovers()).length === 0, (await leftovers()).join(' | '));

// Open the full sample in French
await page.click('nav button:has-text("Ouvrir un fichier")');
await page.click('#sample-full-btn');
await page.waitForSelector('#load-result:not([hidden])');
const res = await text(page, '#load-result');
check('load result is in French', /conversations? (ont été trouvées|a été trouvée)/.test(res) || res.includes('Terminé'), res.slice(0, 300));
check('no English in the load result', (await leftovers()).length === 0, (await leftovers()).join(' | '));
await page.click('#load-result button:has-text("Voir votre exportation")');
await page.waitForSelector('.card');
const cards = await text(page, '#view-export');
check('export overview in French', cards.includes('Points à examiner') && cards.includes('Tâches planifiées') && cards.includes('Ce que Claude retient'), cards.slice(0, 300));
check('no English on the export overview', (await leftovers()).length === 0, (await leftovers()).join(' | '));

for (const [btn, title] of [['Voir les projets', 'Projets'], ['Voir les tâches planifiées', 'Tâches planifiées'], ['Voir ce que Claude retient', 'Ce que Claude retient']]) {
  await page.click(`button:has-text("${btn}")`);
  await page.waitForFunction((t) => document.querySelector('#export-sub-title')?.textContent === t, title);
  const left = await leftovers();
  check(`no English on: ${title}`, left.length === 0, left.join(' | '));
  if (title === 'Tâches planifiées') check('schedule in French words', /Chaque|Tous les|Une seule fois|Le \d+ de chaque mois/.test(await text(page, '#export-body')), (await text(page, '#export-body')).slice(0, 300));
  await page.click('button:has-text("Retour à votre exportation")');
  await page.waitForSelector('.card');
}

// Signs, in French
await page.click('button:has-text("Voir les points à examiner")');
await page.waitForFunction(() => document.querySelector('#export-sub-title')?.textContent === 'Points à examiner');
const list = await text(page, '#export-body');
check('signs list in French', list.includes('Quelqu’un a demandé le secret') && list.includes('Paiement par cryptomonnaie'), list.slice(0, 300));
await page.click('button:has-text("Ouvrir cette conversation")');
await page.waitForSelector('.signs-panel');
const panel = await text(page, '.signs-panel');
check('signs panel in French, calm', panel.includes('Cet outil a trouvé 6 types de signes d’alerte') && !/arnaque détectée|fraude détectée/i.test(panel), panel.slice(0, 250));
await page.click('.sign summary:has-text("Quelqu’un a demandé le secret")');
const sign = await text(page, '.sign[open]');
check('sign has French advice and colon spacing', sign.includes('Ce que vous pouvez faire : Parlez à une personne de confiance') && sign.includes('Vous avez écrit (message 1) :'), sign);
let left = await leftovers();
check('no English in the conversation screen', left.length === 0, left.join(' | '));

// Report helper in French
await page.click('button:has-text("Aidez-moi à signaler ceci")');
await page.waitForSelector('.report-text');
const report = await text(page, '.report-text');
check('report text in French', report.includes('Centre antifraude du Canada') && report.includes('1-888-495-8501') && report.includes('Cet outil n’a envoyé ce signalement nulle part'), report.slice(0, 300));
check('report dates in French', /\d{1,2} (janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre) 20\d\d/.test(report), report.slice(0, 400));
left = await leftovers();
check('no English on the report screen', left.length === 0, left.join(' | '));
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Enregistrer ces notes comme fichier texte")')]);
const saved = readFileSync(await dl.path(), 'utf8');
check('saved report is French', saved.includes('Signes d’alerte trouvés dans la conversation') && saved.includes('Où signaler'), saved.slice(0, 200));

// Share panel in French
await page.click('button:has-text("Retour à la conversation")');
await page.waitForSelector('#chat h2');
await page.click('button:has-text("Enregistrer comme fichier texte")');
await page.waitForSelector('#share-panel');
const share = await text(page, '#share-panel');
check('share panel in French', share.includes('Cette vérification') && share.includes('Masquer :') || share.includes('Masquer'), share.slice(0, 300));
left = await leftovers();
check('no English in the share panel', left.length === 0, left.join(' | '));

// Summary
await page.click('nav button:has-text("Résumé")');
await page.waitForSelector('#view-summary .stat, #view-summary table');
const sum = await text(page, '#view-summary');
check('summary in French', sum.includes('Réponses de Claude') && sum.includes('Vos messages') || sum.includes('Messages que vous avez envoyés'), sum.slice(0, 300));
left = await leftovers();
check('no English on the summary', left.length === 0, left.join(' | '));

// Conversations list
await page.click('nav button:has-text("Conversations")');
await page.waitForSelector('.conv-item');
left = await leftovers();
check('no English in the list and filters', left.length === 0, left.join(' | '));
await page.fill('#search', 'placement');
await page.waitForTimeout(500);
check('search works in French mode', /Affichage de \d+ sur/.test(await text(page, '#view-conversations')), (await text(page, '#result-count').catch(() => '')));

// The choice is remembered after a reload; files are not
await page.reload();
check('French is remembered after a reload', (await page.getAttribute('html', 'lang')) === 'fr-CA' && (await text(page, 'nav')).includes('Ouvrir un fichier'));

// Back to English
await page.click('button[data-lang="en"]');
check('back to English', (await page.getAttribute('html', 'lang')) === 'en-CA' && (await text(page, 'nav')).includes('Open a file') && (await page.isVisible('#help-en')) === false);
await page.click('nav button:has-text("Help")');
check('English help is back', (await page.isVisible('#help-en')) && !(await page.isVisible('#help-fr')));
await page.click('button[data-lang="fr"]');
await page.click('button[data-lang="en"]');
check('switching twice leaves clean English', (await text(page, 'nav')).includes('Your export') && !(await page.innerText('body')).includes('Votre exportation'));

check('no errors', errors.length === 0, errors.join(' | '));
check('no network requests', requests.length === 0, requests.join(' | '));
await browser.close();
process.exit(done('Browser check, French') ? 1 : 0);
