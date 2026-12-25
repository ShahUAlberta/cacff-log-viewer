/** Safety limits. They stop a damaged or hostile file from freezing the browser. */

const MB = 1024 * 1024;

/** Above this size the page asks before opening a single file. */
export const WARN_FILE_BYTES = 1024 * MB;
/** A zip that unpacks to more than this is not opened. */
export const MAX_UNZIPPED_BYTES = 2048 * MB;
/** A file inside a zip that grows more than this many times is treated as unsafe. */
export const MAX_ZIP_RATIO = 100;
/** The ratio check only applies to files that unpack to more than this. Small files can shrink a lot honestly. */
export const ZIP_RATIO_MIN_BYTES = 20 * MB;
/** A zip with more files than this is not opened. */
export const MAX_ZIP_FILES = 10_000;
/** One conversation, or one whole JSON object file, larger than this is skipped. */
export const MAX_ITEM_BYTES = 256 * MB;
/** JSON nested deeper than this is skipped. */
export const MAX_JSON_DEPTH = 64;

/**
 * True when JSON text is nested deeper than the limit.
 * It only counts brackets outside strings, and stops at the first place the limit is passed.
 */
export function jsonTooDeep(text: string, limit = MAX_JSON_DEPTH): boolean {
  let depth = 0;
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (inString) {
      if (c === 92) i++; // backslash: skip the next character
      else if (c === 34) inString = false;
      continue;
    }
    if (c === 34) inString = true;
    else if (c === 123 || c === 91) {
      if (++depth > limit) return true;
    } else if (c === 125 || c === 93) depth--;
  }
  return false;
}
