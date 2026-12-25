import { describe, expect, it } from 'vitest';
import { scheduleInWords } from '../src/cron';
import { addCatalogue, formatDateTime, plural, setLang, t } from '../src/i18n';
import '../src/locales/fr';
import { parseClaudeAiData } from '../src/parsers';
// @ts-expect-error: a plain script with no types
import { allKeys } from '../scripts/i18n-keys.mjs';

/** Reads the French file through the same door the app uses. */
function frenchEntries(): Record<string, string> {
  const captured: Record<string, string> = {};
  const keys: string[] = [...(allKeys() as Set<string>)];
  setLang('fr');
  for (const key of keys) captured[key] = t(key);
  setLang('en');
  return captured;
}

describe('French', () => {
  it('has a translation for every piece of English wording in the interface', () => {
    const fr = frenchEntries();
    // A few words are the same in both languages. Everything else must differ from the English.
    const same = new Set(['[Audio]', '[Document]', 'action', 'actions', 'CACFF Claude Log Viewer', 'ChatGPT', 'Claude', 'Claude Code', 'Claude Design', 'conversation', 'Conversation', 'conversations', 'Conversations', 'Date', 'Design', 'document', 'Document', 'documents', 'Documents ({n})', 'message', 'message {n}', 'Message {n}', 'messages', 'Messages', 'minute', 'minutes', 'Normal', 'Page', 'Source', 'Total', 'Version']);
    const untranslated = Object.entries(fr).filter(([en, text]) => en === text && !same.has(en)).map(([en]) => en);
    expect(untranslated).toEqual([]);
  });

  it('keeps every {placeholder} that the English has', () => {
    const fr = frenchEntries();
    const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    const wrong = Object.entries(fr).filter(([en, text]) => names(en).join() !== names(text).join()).map(([en]) => en);
    expect(wrong).toEqual([]);
  });

  it('uses French plural rules, dates and numbers', () => {
    setLang('fr');
    try {
      expect(plural(0, 'conversation', 'conversations')).toBe('0 conversation');
      expect(plural(1, 'message', 'messages')).toBe('1 message');
      expect(plural(2, 'task', 'tasks')).toBe('2 tâches');
      expect(plural(1250, 'line', 'lines').replace(/\s/g, ' ')).toBe('1 250 lignes');
      expect(formatDateTime('2026-12-25T15:00:00Z')).toMatch(/25 décembre 2026/);
      expect(scheduleInWords('0 6 * * 1')).toBe('Chaque lundi à 6 h 00');
      expect(t('Showing {shown} of {total}', { shown: 3, total: '12 conversations' })).toBe('Affichage de 3 sur 12 conversations');
    } finally {
      setLang('en');
    }
  });

  it('writes reader notes in French when French is chosen', () => {
    setLang('fr');
    try {
      const c = parseClaudeAiData([{ uuid: 'f', name: '', chat_messages: [{ sender: 'assistant', content: [{ type: 'image' }, { type: 'brand_new' }], attachments: [{ file_name: 'lettre.txt' }] }] }]).conversations[0];
      expect(c.title).toBe('Conversation sans titre');
      expect(c.messages[0].blocks.map((b) => b.text)).toEqual(['[Image]', '[Une partie de ce message est d’un type que cette visionneuse ne peut pas encore afficher.]', '[Fichier joint : lettre.txt]']);
    } finally {
      setLang('en');
    }
  });

  it('falls back to English for a text with no translation', () => {
    addCatalogue('fr', {});
    setLang('fr');
    try {
      expect(t('A sentence nobody has translated yet')).toBe('A sentence nobody has translated yet');
    } finally {
      setLang('en');
    }
  });
});
