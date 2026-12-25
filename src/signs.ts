/**
 * Warning signs.
 *
 * Plain rules that point out things in a conversation that are worth a second look:
 * requests for secrecy, pressure to act fast, payment by gift card or cryptocurrency and so on.
 * The categories follow what the Canadian Anti-Fraud Centre reports.
 *
 * What this is not: it never says "this is a scam". Research shows that scam detectors raise
 * many false alarms on real chats, and a false alarm in front of a worried person does harm.
 * So each sign only says what was found, quotes the exact line, and the interface adds one calm next step.
 * A chat where someone asks Claude about a scam will show signs too. That is expected.
 */
import { finalMessages } from './filters';
import { findInText } from './redact';
import type { Conversation, Role } from './types';

export type SignId =
  | 'secrecy'
  | 'coaching'
  | 'gift-cards'
  | 'crypto'
  | 'wire'
  | 'urgency'
  | 'remote-access'
  | 'impersonation'
  | 'guaranteed-returns'
  | 'codes'
  | 'link'
  | 'recovery'
  | 'shared-id'
  | 'shared-secret'
  | 'secret-in-tool';

export interface Quote {
  /** Position of the message among the final messages of the conversation, starting at 1. */
  message: number;
  who: Role;
  text: string;
  timestamp?: string;
}

export interface Sign {
  id: SignId;
  count: number;
  /** Up to three lines where it appears. */
  quotes: Quote[];
}

const NEAR = '[^.!?\\n]{0,50}';
const rx = (...parts: string[]) => new RegExp(parts.join('|'), 'i');
const GIFT = '(gift[- ]?cards?|cartes?[- ]cadeaux?)';
const GIFT_CONTEXT = '(pay(ment|ing|s)?|paid|send|sent|codes?|numbers?|scratch|bail|fees?|fines?|tax(es)?|owe[sd]?|debt|money in|ask(s|ed|ing)? for|demand(s|ed|ing)?|payer|payez|envoy\\w*|numéros?|amende|impôts?|caution)';

/** English and French patterns for each sign. */
const RULES: [SignId, RegExp][] = [
  [
    'secrecy',
    rx(
      `\\b(do not|don['’]t|never|not to|told me not to)\\s+(tell|inform|talk to|mention (it|this) to)\\b${NEAR}\\b(bank|teller|family|anyone|anybody|police|husband|wife|spouse|children|kids|son|daughter|friends?)\\b`,
      `\\bkeep (this|it) (a |our |strictly )?(secret|confidential|between us)\\b`,
      `\\bthis (must|has to|needs to) (stay|remain) (secret|confidential|between us)\\b`,
      `\\bne (le )?(dites?|parlez?)${NEAR}(à personne|pas à (votre|ta|la) (banque|famille))`,
      `\\bgardez? (le|ça|cela|ceci) (secret|pour vous|entre nous)\\b`,
    ),
  ],
  [
    'coaching',
    rx(
      `\\b(if|when) (the |your )?(bank|teller|cashier|clerk|they) (asks?|questions?)\\b`,
      `\\b(tell|say to) (the |your )?(bank|teller|cashier|clerk)\\b${NEAR}\\b(it is|it['’]s|that|you are|you['’]re)\\b`,
      `\\bsay (it is|it['’]s|that it is|that it['’]s) (for|a)\\b${NEAR}\\b(gift|family|renovations?|car|personal)\\b`,
      `\\bsi (la banque|le caissier|la caissière|on) (vous |te )?(demande|pose)\\b`,
      `\\bdites? (à la banque|au caissier|à la caissière) que\\b`,
    ),
  ],
  // A gift card on its own is ordinary. It is the payment, the codes or the demand that matters.
  ['gift-cards', rx(`\\b${GIFT}\\b${NEAR}\\b${GIFT_CONTEXT}\\b`, `\\b${GIFT_CONTEXT}\\b${NEAR}\\b${GIFT}\\b`)],
  [
    'crypto',
    rx(
      `\\b(bitcoin|crypto|btc)\\s*(atm|machine|kiosk)\\b`,
      `\\b(send|transfer|deposit|pay|buy)\\b${NEAR}\\b(bitcoin|btc|crypto(currency)?|usdt|tether|ethereum)\\b`,
      `\\b(bitcoin|btc|crypto(currency)?|usdt|tether|ethereum)\\b${NEAR}\\b(wallet|address|atm|deposit)\\b`,
      `\\bguichet\\s+(automatique\\s+)?(de\\s+)?bitcoins?\\b`,
      `\\b(envoy|transf|dépos|achet)\\w*${NEAR}\\b(bitcoin|cryptomonnaie|crypto)\\b`,
    ),
  ],
  ['wire', rx(`\\b(western union|moneygram|wire transfer|wire (the|me|him|her|them) (the )?money)\\b`, `\\bvirement (télégraphique|international)\\b`)],
  [
    'urgency',
    rx(
      `\\b(act|respond|reply|pay|send|transfer|decide) (now|immediately|today|right away|right now|at once)\\b`,
      `\\bwithin (the next )?(\\d{1,2}|a few) (hours?|minutes?)\\b`,
      `\\b(offer|deal|opportunity) (ends|expires|closes) (today|tonight|soon|in)\\b`,
      `\\b(account|card|access)\\b${NEAR}\\b(will (be )?(close[ds]?|suspend(ed)?|lock(ed)?|frozen|freeze|block(ed)?|terminated?)|(has been|is being|is) (closed|suspended|locked|frozen|blocked|terminated))\\b`,
      `\\b(final|last) (notice|warning|chance)\\b`,
      `\\b(agissez|répondez|payez|envoyez) (maintenant|immédiatement|aujourd['’]hui|tout de suite)\\b`,
      `\\bdans les (prochaines )?\\d{1,2} heures\\b`,
      `\\b(compte|carte)\\b${NEAR}\\b(sera|a été|est) (fermée?|suspendue?|bloquée?|verrouillée?)\\b`,
      `\\bdernier (avis|avertissement)\\b`,
    ),
  ],
  [
    'remote-access',
    rx(`\\b(anydesk|teamviewer|ultraviewer|logmein|rustdesk|screenconnect|quick assist|supremo|remote (access|desktop|control|support) (software|app|tool|session))\\b`, `\\b(let|allow|give)\\b${NEAR}\\b(control|access)\\b${NEAR}\\b(my|your) (computer|phone|screen|device)\\b`, `\\b(accès|contrôle|prise en main) à distance\\b`),
  ],
  [
    'impersonation',
    rx(
      `\\b(i am|i['’]m|this is|we are|calling from|speaking from|officer from|agent from)\\b${NEAR}\\b(the cra|canada revenue|rcmp|the police|interpol|service canada|border services|cbsa|your bank|the bank['’]s|fraud (department|team|unit)|microsoft|apple support|amazon security)\\b`,
      `\\b(says?|said|claims?|claimed|claiming) (he|she|they) (is|was|are|were)\\b${NEAR}\\b(cra|police|rcmp|bank|fraud|officer|investigator|lawyer|grandson|granddaughter|nephew|niece)\\b`,
      `\\b(grandson|granddaughter|nephew|niece|grandchild)\\b${NEAR}\\b(bail|jail|arrested|lawyer|accident|hospital)\\b`,
      `\\b(bail|jail|arrested|lawyer|accident)\\b${NEAR}\\b(grandson|granddaughter|nephew|niece|grandchild)\\b`,
      `\\b(agent|enquêteur|inspecteur)\\b${NEAR}\\b(de l['’]arc|de la grc|de la police|de la banque|de service canada)\\b`,
      `\\b(petit-fils|petite-fille|neveu|nièce)\\b${NEAR}\\b(caution|prison|arrêté|avocat|accident)\\b`,
    ),
  ],
  [
    'guaranteed-returns',
    rx(`\\bguaranteed (returns?|profits?|income|gains?)\\b`, `\\bdouble (your|my|the) money\\b`, `\\b(risk[- ]free|no[- ]risk|zero[- ]risk) (investment|returns?|profits?|opportunity)\\b`, `\\b\\d{2,4}\\s?%\\s?(returns?|profits?|interest) (per|a|every|in)\\b`, `\\brendements? garantis?\\b`, `\\bdoubler (votre|ton|mon) argent\\b`, `\\b(placement|investissement) sans risque\\b`),
  ],
  [
    'codes',
    rx(
      `\\b(send|give|share|tell|read|forward|text)\\b${NEAR}\\b(one[- ]time|verification|security|login|2fa|otp|6[- ]digit)\\s+(code|password|passcode|pin)\\b`,
      `\\b(one[- ]time|verification|security|login|2fa|otp|6[- ]digit)\\s+(code|password|passcode|pin)\\b${NEAR}\\b(send|give|share|tell|read|forward) (it|them|me|him|her)\\b`,
      `\\b(envoy|donn|partag|lis)\\w*${NEAR}\\bcode (de vérification|de sécurité|à usage unique)\\b`,
    ),
  ],
  [
    'link',
    rx(
      `\\b(click|tap|follow|open|use)\\b${NEAR}\\b(link|button)\\b${NEAR}\\b(passwords?|log ?in|sign ?in|verify|confirm|unlock|update|fix|restore|reactivate|pay)\\b`,
      `\\b(verify|confirm|unlock|update|restore|reactivate)\\b${NEAR}\\b(account|identity|information|details|payment)\\b${NEAR}\\b(link|click)\\b`,
      `\\bcliquez\\b${NEAR}\\blien\\b`,
    ),
  ],
  ['recovery', rx(`\\b(recover|get back|retrieve|return)\\b${NEAR}\\b(lost|stolen|scammed) (money|funds|savings|crypto)\\b`, `\\b(fund|asset|money) recovery (service|agent|expert|fee)\\b`, `\\brécupérer (votre|ton|mon|l['’]) ?argent (perdu|volé)\\b`)],
];

const MAX_QUOTE = 240;

/** The line of text around a match, trimmed to a readable length. */
function lineAround(text: string, index: number, length: number): string {
  let start = text.lastIndexOf('\n', index - 1) + 1;
  let end = text.indexOf('\n', index + length);
  if (end === -1) end = text.length;
  if (end - start > MAX_QUOTE) {
    start = Math.max(start, index - 90);
    end = Math.min(end, start + MAX_QUOTE);
  }
  const line = text.slice(start, end).replace(/\s+/g, ' ').trim();
  return `${start > 0 && text[start - 1] !== '\n' ? '…' : ''}${line}${end < text.length && text[end] !== '\n' ? '…' : ''}`;
}

/** Hides the detail itself in a quote, so the panel does not repeat a SIN or a password in large type. */
function masked(text: string): string {
  let out = '';
  let pos = 0;
  for (const m of findInText(text)) {
    out += text.slice(pos, m.start) + '•'.repeat(Math.min(m.value.length, 12));
    pos = m.end;
  }
  return out + text.slice(pos);
}

/** Finds the warning signs in one conversation. Earlier versions of edited messages are not looked at. */
export function findSigns(conv: Conversation): Sign[] {
  const signs = new Map<SignId, Sign>();
  const add = (id: SignId, quote: Quote) => {
    const s = signs.get(id) ?? { id, count: 0, quotes: [] };
    s.count++;
    if (s.quotes.length < 3 && !s.quotes.some((q) => q.text === quote.text)) s.quotes.push(quote);
    signs.set(id, s);
  };
  finalMessages(conv).forEach((m, i) => {
    const at = { message: i + 1, who: m.role, timestamp: m.timestamp };
    for (const b of m.blocks) {
      if (b.kind === 'tool_result') {
        // A password or key that shows up in what a tool sent back.
        const secret = findInText(b.text.slice(0, 20_000)).find((x) => x.kind === 'secret');
        if (secret) add('secret-in-tool', { ...at, text: masked(lineAround(b.text, secret.start, secret.value.length)) });
        continue;
      }
      if (b.kind !== 'text' && b.kind !== 'attachment') continue;
      for (const text of [b.kind === 'text' ? b.text : '', b.detail ?? '']) {
        if (!text) continue;
        for (const [id, re] of RULES) {
          const m2 = re.exec(text);
          if (m2) add(id, { ...at, text: lineAround(text, m2.index, m2[0].length) });
        }
        if (m.role !== 'user') continue;
        // Things the person typed that are risky to share with anyone.
        for (const found of findInText(text)) {
          if (found.kind === 'sin' || found.kind === 'card' || found.kind === 'health') add('shared-id', { ...at, text: masked(lineAround(text, found.start, found.value.length)) });
          else if (found.kind === 'secret') add('shared-secret', { ...at, text: masked(lineAround(text, found.start, found.value.length)) });
        }
      }
    }
  });
  const order: SignId[] = ['secrecy', 'coaching', 'remote-access', 'gift-cards', 'crypto', 'wire', 'impersonation', 'guaranteed-returns', 'urgency', 'link', 'codes', 'recovery', 'shared-id', 'shared-secret', 'secret-in-tool'];
  return [...signs.values()].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
}

/** Signs about what someone is being asked to do, as opposed to what was shared. */
export function pressureSigns(signs: Sign[]): Sign[] {
  return signs.filter((s) => s.id !== 'shared-id' && s.id !== 'shared-secret' && s.id !== 'secret-in-tool');
}
