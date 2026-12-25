# Changelog

## v0.5.0: Privacy checks

**New**

- **Check before you share.** Saving and printing now start with a privacy check. It finds Social Insurance Numbers and card numbers (with the Luhn check), phone numbers, email addresses, Canadian postal codes, health card numbers, and passwords or keys. Each ticked item is replaced with a note such as `[Phone number hidden]`. You can add your own words to hide, such as a name.
- Results from connected apps (email, calendar, files) are left out of saved and printed copies unless you ask for them. On screen they are marked "may hold other people's information".
- After printing, the copy with details hidden stays on screen until you go back. A printout can never show a detail you chose to hide.
- **Hidden characters are shown.** Direction controls, zero-width characters, terminal codes and invisible tag characters appear as marked boxes such as `[U+202E]`, on screen and in saved files. Emoji and languages that need joiners are left alone.
- **"Is this the real file?" checker** (`verify.html`). Drag a copy of the viewer onto it. It says in large words, in English and French, whether the copy is exactly the released file. It works offline.
- `GOVERNANCE.md` and `CODEOWNERS`.

**Safer**

- **Trusted Types are enforced.** The browser refuses raw HTML and any script address other than the page's own background worker.
- Saved Markdown writes anything that looks like an HTML tag as text, so another program cannot run it.
- Web addresses in saved files are written as code, so they do not become links.
- Zip entries with very long names are ignored.

**Measured**

- On our own made-up test set of 37 English and French cases, the personal-detail check found every item and raised no false alarm. This is a small set. It is not a claim about real conversations. Names and street addresses are not detected.


## v0.4.0: All your Claude activity

**New**

- A **Your export** screen with a card for each part of the export that was found.
- Cloud Claude Code sessions. Each is titled from the scheduled task that started it, and shows how the run ended.
- **Scheduled tasks**: the name, the schedule in plain words, on or off, and failed runs.
- Posts in shared spaces, with replies under the post they answer.
- Claude Design chats.
- **Projects**: name, description, instructions and documents. A document is read only when you ask for it.
- **What Claude remembers**, **What you have shared** and **Check your sign-ins**. These three came one release early. They are private: shown only on their own screens, never searched, never counted in the Summary, never printed. IP addresses stay hidden until you ask for technical details.
- Edits and retries: you read the final version. "Show earlier versions" shows the rest.
- Web pages Claude cited are listed under a reply as plain text, not links.
- "Show the text of this file" for attached files.
- How long a tool step took.
- A sample of a full export, so every screen can be tried with made-up data.
- Advanced tools, off by default: whole-word and exact-case search, filters by connected app and tool, "Save as JSON", message details, and the keys `/`, `J` and `K`.
- The Summary lists the connected apps Claude used.

**Changed**

- Links, email addresses, phone numbers and account numbers in the export are never kept.
- The interface code is split into one file per screen, and every piece of wording goes through one place (`src/i18n.ts`), ready for French.
- Any screen can be printed. Private screens print a short note instead of their content.


## v0.3.0: Light on memory

**New**

- Files are read piece by piece. The whole file is never held in memory, even inside a zip.
- The conversations stay in the background worker. The page holds only the list and the one conversation you are reading.
- Search and the Summary numbers run in the background worker, so the page stays quick while you type.
- Long tool results are shortened to 20,000 characters in memory. "Show the full result" reads the rest again from your file. Saving and printing with tools included do this for you, so saved files are complete.
- A conversations file that was cut off now opens as far as it goes. Before, nothing was shown.
- One conversation that is too large or nested too deeply is skipped on its own. The rest of the file still opens.
- A memory budget test runs in CI. It reads a 250 MB fake export and fails if memory use goes over the budget.

**Fixed**

- The background worker now starts when the page is opened straight from disk. Before, the offline copy quietly did all its reading on the page, which could freeze it on large files.
- Search no longer keeps a second lower-case copy of every conversation in memory.
- The zip safety checks now count the bytes that really come out, so a zip cannot lie about its size.
- A zip packed with thousands of tiny files can no longer crash the reader.

**Measured**

- 250 MB fake export: about 170 MB of memory at the peak. Before, a real 270 MB export used about 1.5 GB.

**Not tested yet**

- A laptop with 4 GB of memory, a tablet, Firefox and Safari. These need real devices.

## v0.2.0: Reads the current export

**New**

- Understands the newer Claude website export that comes in several parts.
  - The small `manifest` file is explained in plain words. Its download links are never shown or kept.
  - Several zip files can be opened at once. The result box lists what was found.
  - Other parts (projects, memory, sign-in history, design chats, cloud Claude Code, shared items, feedback) are recognised and named. Nothing from them is kept. Screens for them come in later versions.
- Shows "Summary of Claude's thinking" when the export hides the full thinking.
- Shows text the Claude app added to a chat as a closed note: "Instructions added by the Claude app".
- Names every tool result, and shows the connected app, for example "Claude used Gmail".
- Titles an unnamed chat from the first sentence of its summary. Shows the summary at the top of the chat.
- Counts replies that were stopped or empty.
- Reads Claude Code logs that are inside a zip file.
- New file readers can be added in `src/parsers/registry.ts` without changing existing ones.

**Safer**

- Refuses a zip that unpacks to far more than its size on disk (zip bomb), or to more than 2 GB.
- Refuses a zip with more than 10,000 files.
- Skips data nested more than 64 levels deep.
- Asks before opening a single file larger than 1 GB.
- GitHub Actions are pinned to exact commits. Installs run with `--ignore-scripts`. Dependabot is turned on.
- Releases now include a SHA-256 hash and a build attestation.

**Fixed**

- Print and "Save as PDF" now include the whole conversation. Before, messages after the first 150 were left out, and long text was cut at 3,000 characters.
- "Save as a text file" now follows the date range that is on screen.
- Search highlighting no longer lands on the wrong letters in a few languages.
- Opening a second file while the first is still loading now says so, instead of doing nothing.

**Not in this version**

- Very large exports still use a lot of memory. Version 0.3.0 will read them in pieces.

## v0.1.0

First release. Reads Claude Code `.jsonl` logs and the Claude website `conversations.json` export.
