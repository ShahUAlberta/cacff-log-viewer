# How this project is run

The CACFF Claude Log Viewer is a project of Canadians Against Cyber Fraud Foundation (CACFF), an Alberta non-profit.

## The promise comes first

Every decision is checked against one promise: **nothing leaves your device.**

A change is refused if it:

- makes the page able to connect to the network,
- adds analytics, tracking or error reporting,
- loads code, fonts, models or translations from another website,
- stores file contents in the browser without a clear choice by the user, or
- sends anything on the user's behalf.

`scripts/check-build.mjs` enforces part of this on every build. Reviewers enforce the rest.

## Who decides

- **Maintainer:** Shah Zaib (GitHub: ShahUAlberta), for CACFF. The maintainer reviews and merges changes and publishes releases.
- **Backup maintainer:** not named yet. This is the project's biggest risk. Until a second person can publish a release, CACFF's board holds the right to name one.
- **CACFF board:** owns the project name, the website and the release process. If the maintainer cannot continue, the board names a new one.

## How changes are made

1. Every change comes through a pull request. Nothing is pushed straight to `main`.
2. The tests, the memory check and the build check must pass.
3. Changes to these files need extra care, and a second reviewer as soon as the project has one:
   - `scripts/check-build.mjs` (the security policy)
   - `.github/workflows/` (how the tool is built and released)
   - `src/trusted.ts`, `src/worker.ts`, `src/backend.ts`
   - `package.json` and `package-lock.json` (dependencies)
4. New dependencies need a written reason. The tool has one runtime dependency today (`fflate`).
5. Readers for new file formats are merged at build time only. The tool never loads a reader, a plug-in or a model at run time.
6. Tests use made-up data only. Real conversation logs are never added to the repository, to issues or to pull requests.

## Releases

- A release is built by GitHub Actions from a tagged commit, never on a personal computer.
- Each release publishes the single HTML file, the checker page, their SHA-256 fingerprints and a build attestation.
- The fingerprint's first 8 characters are printed on CACFF workshop handouts, so people can check their copy with a helper.

## Wording and languages

- All wording follows plain language rules (CAN-ASC-3.1:2025). Short sentences. No jargon.
- A translation needs a writer and a second reviewer who both speak the language. French in this repository was drafted with AI help and is marked as needing that review.
- Warning signs in the tool never say "this is a scam". They say what was found, quote it, and give one calm next step.

## Reporting a security problem

See [SECURITY.md](SECURITY.md).
