# CACFF Claude Log Viewer

A free, private tool to read your Claude conversation logs.
It is made by [Canadians Against Cyber Fraud Foundation (CACFF)](#about-cacff).

**Open the tool:** https://shahualberta.github.io/cacff-log-viewer/

## Our privacy promise

- **Your file stays on your device.** It is read only by the web page, inside your own browser.
- **Nothing is uploaded.** There is no server. There is no account.
- **The page cannot connect to the internet.** A strict security rule (a Content Security Policy with `connect-src 'none'`) blocks every network request.
- **No tracking.** No analytics, no cookies, no ads, no outside fonts or scripts.
- **Nothing from your files is saved.** Close the page and your conversations are gone from it.
- **Only your display choices are saved.** Text size, colours and filter choices are kept in your browser so the page looks the way you like.

You do not have to trust us on this. The code is open. The build check in `scripts/check-build.mjs` fails if the page ever links to another website.

## What it does

- Opens **Claude Code logs** (`.jsonl` files from `~/.claude/projects/`).
- Opens a **Claude website export** (the `.zip` file, or the `conversations.json` inside it).
- Shows each conversation as an easy-to-read chat with dates and times.
- Hides Claude's thinking and tool details until you click to open them.
- Lets you search for words and filter by date and by type of message.
- Shows a summary: number of conversations, messages per day, tools used and token counts.
- Saves a conversation as a Markdown text file, or prints it and saves it as a PDF.
- Has a plain-language Help page that explains where to find your files.
- Opens big files (50 MB and more) without freezing. The reading happens in the background.
- Skips damaged lines and tells you how many were skipped.

## Made for everyone

Many people who use this tool are seniors. So the tool has:

- Large text by default, with "Large" and "Largest" options.
- High-contrast light and dark colours.
- Full keyboard use, with a clear focus outline.
- Buttons at least 44 pixels tall.
- Plain English labels and no jargon.
- Screen reader support, including a table version of the chart.

We aim to meet WCAG 2.1 level AA.

## Use it offline

The whole tool is one HTML file. Download `cacff-log-viewer.html` from the [latest Pages site](https://shahualberta.github.io/cacff-log-viewer/cacff-log-viewer.html) or from the build artifact in GitHub Actions. Open it in any modern browser. It works with no internet connection.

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
npm ci          # install the pinned dependencies
npm run dev     # run a local copy with live reload
npm test        # run the parser tests (fake data only)
npm run build   # build dist/index.html and add the security policy
```

Notes:

- The security policy is added at build time by `scripts/check-build.mjs`. It uses hashes of the inline script and style. The dev server does not add it.
- The build is a single HTML file, made with `vite-plugin-singlefile`. The background worker is inlined too.
- All log text is shown with `textContent`. The app never uses `innerHTML` for file content.
- Dependencies are kept small and pinned: `fflate` (to open ZIP files) at run time, plus Vite, TypeScript and Vitest for building and testing.

### Project layout

```
src/parsers/   Readers for Claude Code logs and claude.ai exports
src/worker.ts  Background worker that reads files
src/filters.ts Search and filter logic
src/stats.ts   Summary numbers
src/markdown.ts Markdown export
src/main.ts    The user interface
tests/         Unit tests (fake data only)
samples/       Fake sample logs
```

### Deploying

The GitHub Actions workflow runs the tests and the build on every push and pull request.
On the `main` branch it also deploys the site to GitHub Pages.

## Reporting a security problem

Please see [SECURITY.md](SECURITY.md).

## About CACFF

Canadians Against Cyber Fraud Foundation is a Canadian non-profit. We help people protect themselves from online fraud.

This tool is not made by, or connected to, Anthropic. "Claude" is a trademark of Anthropic.

## Licence

MIT. See [LICENSE](LICENSE).
