# Changelog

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
