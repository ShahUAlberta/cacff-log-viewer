# Browser checks

These checks open the built file in a real browser, straight from disk, the way a person would.
They use made-up data only.

They are kept apart from `npm test` on purpose.
Playwright is large, and it is not a dependency of this project.
Fewer dependencies means less to trust.

## What they check

| File | What it checks |
| --- | --- |
| `features.mjs` | Opening every kind of file, the "Your export" screens, search, filters, saving and printing |
| `privacy.mjs` | The page's safety rules, hidden characters, "Check before you share", and the fingerprint checker |
| `safety.mjs` | "Things to look at", "What Claude did", the report helper, read aloud, on-device AI, the ChatGPT reader |
| `french.mjs` | Every screen in French, with no English left behind, and switching back |
| `accessibility.mjs` | An axe-core scan of every screen, no sideways scrolling on a phone, and button sizes |

Every file also fails if the page makes any network request or logs any error.

## How to run them

```sh
npm run build
mkdir -p /tmp/cacff-tools && cd /tmp/cacff-tools && npm init -y && npm install playwright axe-core
cd -
TOOLS_FROM=/tmp/cacff-tools node checks/browser/run.mjs
```

Set `CHROME_PATH` to use a browser you already have, for example `CHROME_PATH=/usr/bin/google-chrome`.
Without it, Playwright uses its own browser (`npx playwright install chromium`).

## What they do not check

- Real screen readers (NVDA, JAWS, VoiceOver, TalkBack). axe-core finds only some problems.
- Firefox and Safari.
- Real read-aloud sound, and real on-device AI. Both are replaced by stand-ins here.
- Use by real people. A scan is not a usability test.
