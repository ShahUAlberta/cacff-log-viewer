import { describe, expect, it } from 'vitest';
import { findHidden, showHidden } from '../src/hiddenChars';
import { conversationToMarkdown, safeMarkdown } from '../src/markdown';
import { parseClaudeAiData } from '../src/parsers';
import { findInText, luhn, redactConversation, redactText, scanConversation, type FindKind } from '../src/redact';
import { cases } from './fixtures/pii';

const label = (kind: FindKind) => `[${kind} hidden]`;
const appNote = (app: string) => `[A result from ${app} was left out.]`;
const all = { includeThinking: true, includeTools: true, includeAppResults: true };

describe('the Luhn check', () => {
  it('accepts valid numbers and rejects others', () => {
    expect(luhn('046 454 286')).toBe(true);
    expect(luhn('4111 1111 1111 1111')).toBe(true);
    expect(luhn('123 456 789')).toBe(false);
    expect(luhn('4111 1111 1111 1112')).toBe(false);
  });
});

describe('finding personal details', () => {
  it('finds what a careful reader would hide, in English and French', () => {
    let truePositives = 0;
    let falsePositives = 0;
    let missed = 0;
    const problems: string[] = [];
    for (const c of cases) {
      const found = findInText(c.text).map((m) => `${m.kind}|${m.value}`);
      const wanted = c.expect.map(([k, v]) => `${k}|${v}`);
      for (const f of found) {
        if (wanted.includes(f)) truePositives++;
        else {
          falsePositives++;
          problems.push(`false alarm: ${f} in "${c.text}"`);
        }
      }
      for (const w of wanted) {
        if (!found.includes(w)) {
          missed++;
          problems.push(`missed: ${w} in "${c.text}"`);
        }
      }
    }
    const precision = truePositives / (truePositives + falsePositives);
    const recall = truePositives / (truePositives + missed);
    console.log(`Personal-detail check on our own made-up test set (${cases.length} cases): precision ${(precision * 100).toFixed(0)}%, recall ${(recall * 100).toFixed(0)}%`);
    expect(problems).toEqual([]);
  });

  it('treats the same number written two ways as one find', () => {
    const c = parseClaudeAiData([{ uuid: 'p', name: 'Phones', chat_messages: [{ sender: 'human', text: 'Call 403-555-0199. Yes, (403) 555 0199 is my number.' }] }]).conversations[0];
    const finds = scanConversation(c, all);
    expect(finds).toHaveLength(1);
    expect(finds[0]).toMatchObject({ kind: 'phone', count: 2, value: '403-555-0199' });
    expect(finds[0].context).toContain('Call 403-555-0199');
  });

  it('hides extra words the person asks for, such as a name', () => {
    expect(redactText('Dear Pat Sample, hello pat sample.', new Set(['word:pat sample']), label, ['Pat Sample'])).toBe('Dear [word hidden], hello [word hidden].');
  });
});

describe('sharing a conversation safely', () => {
  const conv = parseClaudeAiData([
    {
      uuid: 's',
      name: 'Letter for 403-555-0199',
      chat_messages: [
        { sender: 'human', text: 'My SIN is 046 454 286 and my email is pat.sample@example.com.' },
        {
          sender: 'assistant',
          content: [
            { type: 'thinking', thinking: 'The person shared SIN 046 454 286.' },
            { type: 'tool_use', id: 't', name: 'search_threads', input: { q: 'bank' }, integration_name: 'Gmail' },
            { type: 'tool_result', tool_use_id: 't', integration_name: 'Gmail', content: [{ type: 'text', text: 'From: other.person@example.org. Call 587-555-0142.' }] },
            { type: 'text', text: 'Please do not share your SIN again.' },
          ],
        },
      ],
    },
  ]).conversations[0];

  it('only reports details in the parts that will be shared', () => {
    const kinds = (o: typeof all) => scanConversation(conv, o).map((f) => `${f.kind}:${f.count}`);
    expect(kinds(all)).toEqual(['sin:2', 'phone:1', 'phone:1', 'email:1', 'email:1']);
    expect(kinds({ includeThinking: false, includeTools: false, includeAppResults: false })).toEqual(['sin:1', 'phone:1', 'email:1']);
  });

  it('replaces the chosen details and leaves the original alone', () => {
    const finds = scanConversation(conv, all);
    const hide = new Set(finds.filter((f) => f.kind === 'sin' || f.kind === 'phone').map((f) => f.key));
    const safe = redactConversation(conv, hide, all, label, appNote);
    const text = JSON.stringify(safe);
    expect(text).not.toContain('046 454 286');
    expect(text).not.toContain('403-555-0199');
    expect(text).not.toContain('587-555-0142');
    expect(text).toContain('pat.sample@example.com');
    expect(safe.title).toBe('Letter for [phone hidden]');
    expect(JSON.stringify(conv)).toContain('046 454 286');
  });

  it('leaves out results from connected apps unless asked', () => {
    const safe = redactConversation(conv, new Set(), { includeThinking: true, includeTools: true, includeAppResults: false }, label, appNote);
    expect(safe.messages[1].blocks[2].text).toBe('[A result from Gmail was left out.]');
    const md = conversationToMarkdown(safe, { includeThinking: true, includeTools: true });
    expect(md).not.toContain('other.person@example.org');
    expect(md).toContain('[A result from Gmail was left out.]');
  });
});

describe('hidden characters', () => {
  it('finds direction controls, zero-width spaces and terminal codes', () => {
    const found = findHidden('safe\u202Etxt.exe and a\u200Bb and \u001b[8mhidden');
    expect(found.map((h) => h.code)).toEqual(['U+202E', 'U+200B', 'U+001B']);
    expect(found[0].name).toBe('right-to-left override');
  });

  it('leaves emoji and other languages alone', () => {
    expect(findHidden('Family: 👨‍👩‍👧 and می‌خواهم and اُردُو')).toEqual([]);
    expect(findHidden('Plain text\twith a tab\nand a new line.')).toEqual([]);
  });

  it('flags a zero-width joiner hidden inside an English word', () => {
    expect(findHidden('pay\u200Dpal.example').map((h) => h.code)).toEqual(['U+200D']);
  });

  it('finds invisible tag characters', () => {
    expect(findHidden(`hello${String.fromCodePoint(0xe0041)}world`)).toMatchObject([{ code: 'U+E0041', name: 'invisible tag character', length: 2 }]);
  });

  it('shows them as visible markers when saving', () => {
    expect(showHidden('abc\u202Edef')).toBe('abc[U+202E]def');
    expect(showHidden('nothing hidden')).toBe('nothing hidden');
  });
});

describe('saving safely as Markdown', () => {
  it('writes anything that looks like an HTML tag as text', () => {
    expect(safeMarkdown('<img src=x onerror=alert(1)> and </script> and <!-- x --> and <?php ?>')).toBe('&lt;img src=x onerror=alert(1)> and &lt;/script> and &lt;!-- x --> and &lt;?php ?>');
    expect(safeMarkdown('2 < 3 and a <- b and x<5')).toBe('2 < 3 and a <- b and x<5');
  });

  it('makes titles, messages and web sources safe, and keeps tool output inside code fences', () => {
    const c = parseClaudeAiData([
      {
        uuid: 'm',
        name: 'A <b>bold</b> title\u202E',
        chat_messages: [
          { sender: 'human', text: 'Look: <iframe src="https://example.com"></iframe>' },
          { sender: 'assistant', content: [{ type: 'tool_use', id: 't', name: 'Read', input: { file_path: 'a.html' } }, { type: 'tool_result', tool_use_id: 't', content: '<script>alert(1)</script> ``` fence break' }, { type: 'text', text: 'Done.', citations: [{ details: { url: 'https://example.org/a`b', title: 'A <i>page</i>' } }] }] },
        ],
      },
    ]).conversations[0];
    const md = conversationToMarkdown(c, { includeThinking: true, includeTools: true });
    // Titles have short tags removed when they are made, and hidden characters are shown.
    expect(md).toContain('# A bold title[U+202E]');
    expect(md).toContain('Look: &lt;iframe src="https://example.com">&lt;/iframe>');
    // Inside a fence, text is not turned into a web page, so it is left as written.
    expect(md).toContain('````\n<script>alert(1)</script> ``` fence break\n````');
    expect(md).toContain('- A &lt;i>page&lt;/i>: `https://example.org/ab`');
  });
});
