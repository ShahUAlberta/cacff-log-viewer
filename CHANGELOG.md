# Changelog

## v1.0.0: Bilingual, with fraud help

**New**

- **English and French.** A language button switches every screen, the Help page, saved files and the report notes. Dates, numbers and plurals follow the language. Your choice is remembered. The French text was drafted with AI help and still needs review by a second French speaker.
- **Things to look at.** The tool lists warning signs found in a conversation: pressure to act fast, a request for secrecy, payment by gift card, cryptocurrency or wire transfer, remote access to a device, guaranteed profit, a fee to recover lost money, coached answers for the bank, someone claiming to be an official or a relative, a shared personal number, and a link to open. Each sign shows the exact words, why it matters and one next step. The rules work in English and French. The tool never says that something is, or is not, a scam.
- "Your export" now starts with a **Things to look at** card when any conversation has warning signs. Conversations with several different signs come first.
- **What Claude did.** A plain list of the commands, files, web pages, helper agents and connected apps in a session. Actions that delete, install, use administrator rights, reach the internet, run something from the internet or touch passwords are marked. You can show only the marked ones.
- **Help me report this.** Gathers the dates, amounts, phone numbers, email addresses, websites and warning signs from one conversation into notes for a bank, the police or the Canadian Anti-Fraud Centre (1-888-495-8501). You can print or save the notes. The tool never sends them.
- **Read aloud.** Uses only voices that are already on the device. If there is none that works without the internet, the button is turned off and says why.
- **ChatGPT exports** can be opened (beta). Edited branches show the final version.
- **Optional on-device AI summary**, under advanced tools. It uses the browser's own built-in AI if the browser already has it. The tool never starts a model download and never sends text anywhere. The summary is marked as possibly wrong and never replaces the list of things to look at.
- The report notes include the name, size and SHA-256 fingerprint of the original file, so the notes can be matched to that file later.

**Fixed**

- Closing all files now clears every screen at once. Before, a screen opened in the same instant could briefly show a leftover count. The browser check in CI found this.

**Accessibility**

- An automated scan (axe-core) now runs on every screen in both languages and both colour themes. It finds no problems.
- No sideways scrolling at 320 pixels wide (400% zoom). The filters, tables and chart were fixed for this.
- The privacy bar is now a labelled region, so screen reader users can jump to it.
- The page language is set to `en-CA` or `fr-CA`, so screen readers use the right voice.

**Checked on every change**

- The build runs twice and both builds must be identical, byte for byte. This is what makes the published fingerprint meaningful.
- Every screen is opened in Chrome, in English and French. The checks fail if the page makes any network request or logs any error.
- A test fails if any piece of wording has no French translation.

**Not done yet, and said plainly**

- No testing with seniors, with screen reader users, or on Firefox, Safari, a tablet or a laptop with 4 GB of memory.
- Read aloud and on-device AI were checked with stand-ins, not with real sound or a real model.
- The warning-sign rules are word patterns. They miss things, and they also light up when you simply ask Claude about a scam. The tool says so on screen.
- Not built: a step-by-step guided mode, saving your place between visits, installing as an app, and reading logs from other AI tools besides ChatGPT.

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
