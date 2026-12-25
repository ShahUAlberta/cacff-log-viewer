# CACFF Claude Log Viewer

A free, private tool to read your Claude conversation logs.
It is made by [Canadians Against Cyber Fraud Foundation (CACFF)](#about-cacff).

**Open the tool:** https://shahualberta.github.io/cacff-log-viewer/

## Our privacy promise

- **Your file stays on your device.** It is read only by the web page, inside your own browser.
- **Nothing is uploaded.** There is no server. There is no account.
- **The page cannot connect to the internet.** A strict security rule (a Content Security Policy with `connect-src 'none'`) blocks every network request.
- **Text from your files can never run as code.** It is always shown as plain text, and the browser enforces this too (Trusted Types).
- **No tracking.** No analytics, no cookies, no ads, no outside fonts or scripts.
- **Nothing from your files is saved.** Close the page and your conversations are gone from it.
- **Only your display choices are saved.** Text size, colours and which parts of a message to show are kept in your browser. Search words and dates are not saved.

You do not have to trust us on this. The code is open. The build check in `scripts/check-build.mjs` fails if the page ever links to another website.

## What it does

- Opens **Claude Code logs** (`.jsonl` files from `~/.claude/projects/`).
- Opens a **Claude website export** (one or more `.zip` files, or the `conversations.json` inside).
- Understands the newer export that comes in several parts, and shows all of them on a **Your export** screen:
  - Chats, cloud Claude Code sessions, posts in shared spaces and Claude Design chats.
  - Scheduled tasks, in plain words ("Every Monday at 6:00 a.m."), with failed runs marked.
  - Projects, with their instructions and documents.
  - **What Claude remembers** about you.
  - **What you have shared**, with items other people can see marked.
  - **Check your sign-ins**, with a sign-in from another country gently marked.
- Keeps private parts private. Memory, shared items and sign-ins are shown only on their own screens. They are never searched, never counted in the Summary and never printed. Links, email addresses, phone numbers and account numbers in the export are not kept at all.
- Shows the final version of a chat when messages were edited or tried again. A button shows the earlier versions.
- Lists the web pages Claude cited, as plain text. They are not links, on purpose.
- Has a **Check before you share** step before saving or printing. It finds Social Insurance Numbers, card numbers, phone numbers, email addresses, postal codes, health card numbers and passwords, and replaces the ones you choose with a note. Results from connected apps are left out unless you ask. The check can miss things, and the tool says so.
- Shows hidden characters (the kind used to disguise file names or hide instructions) as marked boxes.
- Has advanced tools for technical users, off by default: exact search, filters by app and tool, saving as JSON, and keyboard shortcuts.
- Shows each conversation as an easy-to-read chat with dates and times.
- Hides Claude's thinking and tool details until you click to open them. When an export only has a summary of the thinking, it shows the summary.
- Names the app behind each tool step, for example "Claude used Gmail".
- Lets you search for words and filter by date and by type of message.
- Shows a summary: number of conversations, messages per day, tools used and token counts.
- Saves a conversation as a Markdown text file, or prints it and saves it as a PDF.
- Has a plain-language Help page that explains where to find your files.
- Opens very large exports without freezing. Files are read piece by piece in the background, so the whole file is never held in memory. The page itself only holds the list and the one conversation you are reading.
- Skips damaged lines and tells you how many were skipped.
- Refuses unsafe files with a plain message: zip files that unpack to far more than their size, zip files with too many files, and data nested too deeply.

## Made for everyone

This tool is for the general public. Many people who use it are seniors or are helping someone else. So the tool has:

- Large text by default, with "Large" and "Largest" options.
- High-contrast light and dark colours.
- Full keyboard use, with a clear focus outline.
- Buttons at least 44 pixels tall.
- Plain English labels and no jargon.
- Screen reader support, including a table version of the chart.

We aim to meet WCAG 2.2 level AA. A full review and testing with users are planned before version 1.0.

## Use it offline

The whole tool is one HTML file. Download `cacff-log-viewer.html` from the [latest release](https://github.com/ShahUAlberta/cacff-log-viewer/releases/latest) or from the [Pages site](https://shahualberta.github.io/cacff-log-viewer/cacff-log-viewer.html). Open it in any modern browser. It works with no internet connection.

### Check that your copy is genuine

Each release lists a SHA-256 hash in `SHA256SUMS.txt`. A hash is a fingerprint of the file. If your copy has the same hash, it is the same file we built.

```bash
# Mac or Linux
shasum -a 256 cacff-log-viewer.html

# Windows (PowerShell)
Get-FileHash cacff-log-viewer.html -Algorithm SHA256
```

### Check it without the command line

Each release also has a small second page, `verify.html`. Open it and drag your copy of the viewer onto it. It says in large words whether your copy is exactly the file we built, and shows the first 8 characters of the fingerprint. It works offline. Get it from a different place than the viewer itself, for example from a library or a CACFF workshop handout.

Each release file also has a build attestation. It proves the file was built by this repository's GitHub Actions workflow:

```bash
gh attestation verify cacff-log-viewer.html --repo ShahUAlberta/cacff-log-viewer
```

## Try it with fake data

The `samples/` folder has made-up logs. They contain no real person's information.

| File | What it is |
| --- | --- |
| `claude-code-sample.jsonl` | A fake Claude Code session. One line is broken on purpose, to show skipped-line counting. |
| `claude-ai-conversations.json` | A fake `conversations.json` from a Claude website export. |
| `claude-ai-export-sample.zip` | The same fake export, zipped like the real download. |

The app also has "Try a sample" buttons on its first page.

## For developers

You need Node.js 22 or newer.

```bash
npm ci --ignore-scripts   # install the pinned dependencies
npm run dev     # run a local copy with live reload
npm test        # run the tests (fake data only)
npm run test:memory   # read a 250 MB fake export and check memory stays within budget
npm run build   # build dist/index.html and add the security policy
```

Notes:

- The security policy is added at build time by `scripts/check-build.mjs`. It uses hashes of the inline script and style. The dev server does not add it.
- The build is a single HTML file, made with `vite-plugin-singlefile`. The background worker is inlined too.
- All log text is shown with `textContent`. The app never uses `innerHTML` for file content.
- Dependencies are kept small and pinned: `fflate` (to open ZIP files) at run time, plus Vite, TypeScript and Vitest for building and testing.

### Memory

Version 0.3.0 reads files as a stream and keeps one copy of the data in the background worker.

| Test (December 2026) | Result |
| --- | --- |
| 250 MB fake export, memory budget test in CI | About 170 MB at the peak. The test fails above 300 MB. |
| 242 MB fake export in Chrome on a desktop | Opens in about 1.5 seconds. The page itself uses about 3 MB. |
| The same export as a 9 MB zip | Opens in about 3 seconds. |

Before this version, a real 270 MB export used about 1.5 GB.

Not tested yet: a laptop with 4 GB of memory, a tablet, Firefox and Safari. If you try one, please open an issue with what you saw. Use fake data only.

### Project layout

```
src/parsers/   Readers for Claude Code logs and claude.ai exports
src/parsers/registry.ts  One reader per kind of export file. Add new formats here.
src/limits.ts  Safety limits for large or hostile files
src/parsers/stream.ts  Reads files piece by piece (zip, JSON list, JSON Lines)
src/worker.ts  Background worker that reads files and keeps the conversations
src/store.ts   The one copy of the data, held in the worker
src/backend.ts How the page asks the worker for the list, one conversation or numbers
src/filters.ts Search and filter logic
src/stats.ts   Summary numbers
src/markdown.ts Markdown export
src/main.ts    Starts the page and switches screens
src/ui/        One file per screen: open, conversations, your export, summary
src/i18n.ts    Wording, plurals, dates and languages
src/records.ts The other parts of an export (projects, memory, sign-ins)
tests/         Unit tests (fake data only)
samples/       Fake sample logs
```

### Deploying

The GitHub Actions workflow runs the tests and the build on every push and pull request.
On the `main` branch it also deploys the site to GitHub Pages.

To publish a release, update the version in `package.json` and `CHANGELOG.md`. Then open the **Actions** tab, choose **Release** and click **Run workflow**. Pushing a tag such as `v0.2.0` does the same thing. The release workflow builds the file, records its SHA-256 hash, signs a build attestation and creates the GitHub Release.

## How the project is run

See [GOVERNANCE.md](GOVERNANCE.md).

## Reporting a security problem

Please see [SECURITY.md](SECURITY.md).

## About CACFF

Canadians Against Cyber Fraud Foundation is a Canadian non-profit. We help people protect themselves from online fraud.

This tool is not made by, or connected to, Anthropic. "Claude" is a trademark of Anthropic.

## Licence

MIT. See [LICENSE](LICENSE).
