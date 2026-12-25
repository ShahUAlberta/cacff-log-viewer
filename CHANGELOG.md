# Changelog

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
