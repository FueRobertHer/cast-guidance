/**
 * Which format a file is in, from its start, without loading any converter:
 * the converters are their own chunk, fetched only for a file that needs one.
 * Each test reads the file's first character that is not space, so a byte
 * order mark, blank lines or indenting before it change nothing.
 * `src/features/homebrew/importFormats.ts` lists which test goes with which
 * format.
 */

/** The first character that is not space, if the text has one. */
function firstMark(text: string): string | undefined {
  // `\s` covers a byte order mark, and the search stops at the first
  // character that is not space, however much leads it.
  const first = text.search(/\S/);
  return first === -1 ? undefined : text[first];
}

/**
 * XML: its first mark opens a tag. A declaration (`<?xml`), a comment or a
 * web page does too: which XML it is, the converter's own reading says.
 */
export function looksLikeXml(text: string): boolean {
  return firstMark(text) === '<';
}

/** Homebrew JSON: one object, so its first mark opens one. */
export function looksLikeJsonObject(text: string): boolean {
  return firstMark(text) === '{';
}
