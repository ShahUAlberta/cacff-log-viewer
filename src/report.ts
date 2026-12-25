/**
 * "Help me report this".
 *
 * Gathers the facts in one conversation that a bank, the police or the Canadian Anti-Fraud Centre
 * usually ask for: dates, amounts, phone numbers, email addresses, websites and wallet addresses.
 * The result is a text the person can print or save and take with them.
 *
 * The tool never sends a report. There is no send button, on purpose.
 */
import { finalMessages } from './filters';
import { formatDateTime, labelled, t } from './i18n';
import { sourceName } from './markdown';
import { findInText } from './redact';
import { findSigns, type Sign, type SignId } from './signs';
import type { Conversation } from './types';

export interface ReportFacts {
  amounts: string[];
  phones: string[];
  emails: string[];
  websites: string[];
  wallets: string[];
  signs: Sign[];
}

const unique = (list: string[], max = 40) => [...new Set(list)].slice(0, max);

const AMOUNT = /(?:(?:CAD|USD|US|C)?\s?\$\s?\d[\d,]*(?:\.\d{2})?(?:\s?(?:k|thousand|million))?|\b\d[\d,]*(?:\.\d{2})?\s?(?:dollars?|CAD|USD|\$)(?![\w$]))/gi;
const WEBSITE = /\bhttps?:\/\/[^\s<>"')\]]+|\b(?:[a-z0-9-]+\.)+(?:com|ca|org|net|info|biz|io|co|xyz|top|site|online|app|shop|click|link|live|vip)\b(?:\/[^\s<>"')\]]*)?/gi;
// Bitcoin (old and new styles) and Ethereum addresses.
const WALLET = /\b(?:bc1[a-z0-9]{20,62}|[13][a-km-zA-HJ-NP-Z1-9]{25,34}|0x[a-fA-F0-9]{40})\b/g;

/** Pulls the reportable facts out of a conversation. Tool output is left out: it is rarely part of what happened. */
export function gatherFacts(conv: Conversation): ReportFacts {
  const amounts: string[] = [];
  const phones: string[] = [];
  const emails: string[] = [];
  const websites: string[] = [];
  const wallets: string[] = [];
  for (const m of finalMessages(conv)) {
    for (const b of m.blocks) {
      if (b.kind !== 'text' && b.kind !== 'attachment') continue;
      for (const text of [b.kind === 'text' ? b.text : '', b.detail ?? '']) {
        if (!text) continue;
        amounts.push(...(text.match(AMOUNT) ?? []).map((a) => a.trim()));
        wallets.push(...(text.match(WALLET) ?? []));
        for (const f of findInText(text)) {
          if (f.kind === 'phone') phones.push(f.value);
          else if (f.kind === 'email') emails.push(f.value);
        }
        // An email address is not a website, so its domain is skipped here.
        for (const site of text.match(WEBSITE) ?? []) if (!emails.some((e) => e.toLowerCase().endsWith(`@${site.toLowerCase()}`))) websites.push(site.replace(/[.,;:!?]+$/, ''));
      }
    }
  }
  return { amounts: unique(amounts), phones: unique(phones), emails: unique(emails), websites: unique(websites), wallets: unique(wallets), signs: findSigns(conv) };
}

/** The short name of each warning sign. The interface adds the longer explanation. */
export function signTitle(id: SignId): string {
  switch (id) {
    case 'secrecy':
      return t('Someone asked for secrecy');
    case 'coaching':
      return t('Someone gave words to say to the bank');
    case 'gift-cards':
      return t('Payment by gift card');
    case 'crypto':
      return t('Payment by cryptocurrency');
    case 'wire':
      return t('Payment by wire transfer');
    case 'urgency':
      return t('Pressure to act fast');
    case 'remote-access':
      return t('Remote access to a computer or phone');
    case 'impersonation':
      return t('Someone claiming to be an official, a bank or a relative');
    case 'guaranteed-returns':
      return t('A promise of guaranteed profit');
    case 'codes':
      return t('A request for a security code');
    case 'link':
      return t('A request to click a link and sign in or pay');
    case 'recovery':
      return t('An offer to get lost money back');
    case 'shared-id':
      return t('A personal number was typed into the chat');
    case 'shared-secret':
      return t('A password or key was typed into the chat');
    default:
      return t('A password or key appeared in what a tool sent back');
  }
}

export interface ReportInput {
  conv: Conversation;
  facts: ReportFacts;
  /** What the person wants to add in their own words. It is not kept after the page is closed. */
  notes: string;
  /** Fingerprint of the original file, when it could be worked out. */
  fingerprint?: { fileName: string; sha256: string; bytes: number };
}

function section(title: string, items: string[], none: string): string[] {
  return ['', title, '-'.repeat(Math.min(title.length, 60)), ...(items.length ? items.map((i) => `- ${i}`) : [none])];
}

/** The report as plain text. Plain text prints well and opens anywhere. */
export function reportText({ conv, facts, notes, fingerprint }: ReportInput): string {
  const lines: string[] = [t('Fraud report notes'), '='.repeat(40), ''];
  lines.push(t('These notes were prepared with the CACFF Claude Log Viewer from one saved conversation.'));
  lines.push(t('They list what appears in the conversation. They do not say whether a crime took place.'), '');
  lines.push(labelled(t('Conversation'), conv.title));
  lines.push(labelled(t('Source'), sourceName(conv.source)));
  if (conv.startedAt) lines.push(t('Started: {when}', { when: formatDateTime(conv.startedAt) }));
  if (conv.updatedAt) lines.push(t('Last message: {when}', { when: formatDateTime(conv.updatedAt) }));

  lines.push(...section(t('In my own words'), notes.trim() ? notes.trim().split('\n') : [], t('(Nothing added.)')));
  const signLines = facts.signs.flatMap((s) => [signTitle(s.id), ...s.quotes.map((q) => `    ${formatDateTime(q.timestamp) || t('Message {n}', { n: q.message })}: "${q.text}"`)]);
  lines.push(...section(t('Warning signs found in the conversation'), signLines, t('(None found by this tool.)')));
  lines.push(...section(t('Amounts of money mentioned'), facts.amounts, t('(None found.)')));
  lines.push(...section(t('Phone numbers mentioned'), facts.phones, t('(None found.)')));
  lines.push(...section(t('Email addresses mentioned'), facts.emails, t('(None found.)')));
  lines.push(...section(t('Websites mentioned'), facts.websites, t('(None found.)')));
  lines.push(...section(t('Cryptocurrency wallet addresses mentioned'), facts.wallets, t('(None found.)')));

  lines.push(
    ...section(
      t('About the original file'),
      fingerprint
        ? [t('File name: {name}', { name: fingerprint.fileName }), t('Size: {n} bytes', { n: fingerprint.bytes }), t('SHA-256 fingerprint: {hash}', { hash: fingerprint.sha256 }), t('Keep the original file. Do not change it. An investigator may ask for it.')]
        : [t('Keep the original file. Do not change it. An investigator may ask for it.')],
      '',
    ),
  );

  lines.push(
    ...section(
      t('Where to report'),
      [
        t('Your bank or card company. Call the number on the back of your card.'),
        t('Your local police. Use the non-emergency number, or 911 if you are in danger.'),
        t('Canadian Anti-Fraud Centre. Phone: 1-888-495-8501. Online: reportcyberandfraud.canada.ca'),
        t('If you shared a Social Insurance Number, also contact Equifax and TransUnion to ask for a fraud alert.'),
      ],
      '',
    ),
  );
  lines.push('', t('This tool did not send this report anywhere. You decide who gets it.'), '');
  return lines.join('\n');
}
