/**
 * Trusted Types.
 *
 * The page's security policy tells the browser to refuse raw text at dangerous places,
 * such as setting HTML or starting a script from an address. This viewer never sets HTML from text.
 * The one thing it needs is to start its own background worker, which lives at a "blob:" address
 * made by this page. This policy allows exactly that and nothing else.
 *
 * It must run before the worker is created, so main.ts imports this file first.
 */
interface TrustedTypesLike {
  createPolicy(name: string, rules: { createScriptURL?: (url: string) => string }): unknown;
}

const trustedTypes = (globalThis as { trustedTypes?: TrustedTypesLike }).trustedTypes;
if (trustedTypes) {
  try {
    trustedTypes.createPolicy('default', {
      createScriptURL: (url) => {
        if (url.startsWith('blob:')) return url;
        throw new TypeError('This page only starts its own background worker.');
      },
    });
  } catch {
    /* A policy with this name already exists. Nothing to do. */
  }
}

export {};
