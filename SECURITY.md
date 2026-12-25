# Security policy

## Our design

The CACFF Claude Log Viewer handles private conversations. So it is built to keep them on your device:

- It runs 100% in your browser. There is no backend.
- A Content Security Policy blocks all network requests (`connect-src 'none'`), all outside scripts, styles, fonts and frames.
- Only the exact inline script and style in the page are allowed, by SHA-256 hash.
- File contents are never stored. Only display preferences are kept in `localStorage`.
- Log text is shown with `textContent`, never as HTML, so a log cannot run code in the page.
- Trusted Types are enforced. The browser itself refuses raw HTML and any script address except the page's own background worker.
- Hidden characters (direction controls, zero-width characters, terminal codes) are shown as marked boxes, so text cannot read differently from what is stored.
- Saved Markdown files write anything that looks like an HTML tag as text.
- Zip files are checked for size, growth ratio and number of files as they are unpacked. Deeply nested data is skipped.
- There are no analytics, trackers or outside CDNs.

## Supported versions

We support the latest release on the `main` branch and the live GitHub Pages site.

## Reporting a problem

Please do not open a public issue for a security problem.

Use GitHub's private reporting instead:
go to the **Security** tab of this repository and click **Report a vulnerability**.

Please include:

- What the problem is and how someone could misuse it.
- Steps to show the problem. Use fake data only. Never send us real conversation logs.
- The browser and operating system you used.

We will reply within 7 days. We will tell you when the problem is fixed, and we will credit you if you want.

## Things that count as security problems

- Any way for the page to send data over the network.
- Any way for content in a log file to run script in the page.
- Any way for file contents to be saved in the browser.
- A build that loads code or styles from another website.
- Any way for memory notes, sign-in history or shared-item details to appear in search results, the Summary, a saved file or a printout.
- Any way for a detail the person chose to hide to appear in a saved or printed copy.

## Features that could look like they need the internet

Two features use abilities built into the browser. Both are kept inside the promise.

- **Read aloud** uses only voices the browser marks as local to the device. Some browsers offer voices that send text to a server. The tool never uses those. If there is no local voice, read aloud is turned off.
- **On-device AI summary** (advanced tools, off by default) uses the browser's own built-in model, and only if the browser says it is already available. The tool never starts a model download. The page still cannot make any network request of its own.

A summary made by AI can be wrong, and text inside a conversation can try to mislead it. So the summary is always marked, and it never changes or replaces the list of things to look at, which comes from fixed rules.

If you find a way for either feature to send text off the device, please report it as a security problem.
