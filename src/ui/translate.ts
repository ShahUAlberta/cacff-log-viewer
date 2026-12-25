import { getLang, t } from '../i18n';

/**
 * Translates the wording that is written straight into index.html.
 *
 * It walks the page's text and replaces each piece with its translation.
 * The English text is the key, so the HTML needs no extra markers.
 * Parts drawn by code, or that must stay as they are, carry data-no-translate and are skipped.
 * Those parts are redrawn in the new language by the code that owns them.
 */
const originalText = new WeakMap<Text, string>();
const ATTRIBUTES = ['aria-label', 'placeholder', 'title'];
const normalize = (s: string) => s.replace(/\s+/g, ' ').trim();

function translateText(node: Text): void {
  const original = originalText.get(node) ?? node.nodeValue ?? '';
  const key = normalize(original);
  if (!key || !/\p{L}/u.test(key)) return;
  originalText.set(node, original);
  // Keep the spaces around the text, so words on each side of a link or button do not run together.
  const lead = /^\s/.test(original) ? ' ' : '';
  const trail = /\s$/.test(original) ? ' ' : '';
  node.nodeValue = `${lead}${t(key)}${trail}`;
}

function translateAttributes(el: Element): void {
  for (const name of ATTRIBUTES) {
    const saved = `data-en-${name}`;
    const original = el.getAttribute(saved) ?? el.getAttribute(name);
    if (!original) continue;
    el.setAttribute(saved, original);
    el.setAttribute(name, t(normalize(original)));
  }
}

export function translatePage(): void {
  const lang = getLang();
  document.documentElement.lang = lang === 'fr' ? 'fr-CA' : 'en-CA';
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as Element;
        const tag = el.tagName;
        if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'svg' || el.hasAttribute('data-no-translate')) return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === Node.TEXT_NODE) translateText(node as Text);
    else translateAttributes(node as Element);
  }
  const description = document.querySelector('meta[name="description"]');
  if (description) {
    const original = description.getAttribute('data-en') ?? description.getAttribute('content') ?? '';
    description.setAttribute('data-en', original);
    description.setAttribute('content', t(normalize(original)));
  }
  // The Help text is long, so each language has its own block.
  const helpEn = document.getElementById('help-en');
  const helpFr = document.getElementById('help-fr');
  if (helpEn && helpFr) {
    helpEn.hidden = lang === 'fr';
    helpFr.hidden = lang !== 'fr';
  }
}
