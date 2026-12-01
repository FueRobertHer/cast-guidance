/**
 * The one step every homebrew import shares, file, URL or pasted text: the
 * text read, into the homebrew JSON the app stores. Which format it is in
 * comes from its start, not the file name or content type, so a file saved
 * without its extension, or a URL that names neither, still imports; the
 * formats, and how each is read, are listed in `importFormats.ts`.
 *
 * A picked file is read by its format: JSON whole, under `maxImportBytes`,
 * XML by the converter's worker as it streams, under `maxXmlImportBytes`, so
 * the page holds neither its text nor its tree.
 */

import { ResponseTooLargeError, readFileTextBounded } from '@/lib/boundedRead';
import { IMPORT_LIMITS } from '@/lib/guards';
import {
  formatOf,
  type ImportFormat,
  type ImportOptions,
  type ParsedImport,
  stopIfCancelled,
  UnknownImportFormatError,
} from './importFormats';

export {
  ImportCancelledError,
  type ImportOptions,
  NothingToImportError,
  type ParsedImport,
  UnknownImportFormatError,
} from './importFormats';

/** How much of a picked file is read to tell its format. */
const SNIFF_BYTES = 64 * 1024;

/**
 * The most text held whole in the page: pasted text, and a picked file whose
 * start is all space past {@link SNIFF_BYTES}, which is read whole to find out.
 */
const TEXT_LIMIT = IMPORT_LIMITS.maxImportBytes;

/** The format of text in the page, or {@link UnknownImportFormatError}. */
function formatOfText(text: string): ImportFormat {
  const format = formatOf(text);
  if (format === undefined) throw new UnknownImportFormatError();
  return format;
}

/**
 * Read an import's text into homebrew JSON. Throws `SyntaxError` for text in
 * no format ({@link UnknownImportFormatError}) and for JSON that does not
 * parse, and for XML: `XmlError`, `UnsupportedFormatError` or
 * `NothingToImportError`, each with a message for the player.
 */
export async function parseImportText(
  text: string,
  fileName: string,
  options: ImportOptions = {},
): Promise<ParsedImport> {
  return formatOfText(text).read(text, fileName, options);
}

/**
 * Read a picked file into homebrew JSON, as {@link parseImportText} does, and
 * throw `ResponseTooLargeError` for one over its format's limit, unread. Which
 * format it is comes from its first characters, so a streamed file is never
 * read whole.
 */
export async function parseImportFile(
  file: File,
  options: ImportOptions = {},
): Promise<ParsedImport> {
  // A character cut at the end of the slice decodes as a replacement, which
  // is not space, so it is never taken for the first character after space.
  const head = await file.slice(0, SNIFF_BYTES).text();
  stopIfCancelled(options.signal);
  let format = formatOf(head);
  let source: Blob | string = file;
  if (format === undefined) {
    // Too large to hold whole is said first, as it was when such a file was
    // taken for JSON.
    if (file.size > TEXT_LIMIT) throw new ResponseTooLargeError(TEXT_LIMIT, file.size, 'file');
    if (file.size <= SNIFF_BYTES || /\S/.test(head)) throw new UnknownImportFormatError();
    // Nothing but space as far as the head goes: read on to its first mark,
    // holding the text whole, as pasted text is.
    source = await readFileTextBounded(file, TEXT_LIMIT);
    stopIfCancelled(options.signal);
    format = formatOfText(source);
  }
  const limit = format.maxFileBytes;
  if (file.size > limit) throw new ResponseTooLargeError(limit, file.size, 'file');
  const parsed = await format.read(source, file.name, options);
  // A Cancel pressed as the read finished still cancels.
  stopIfCancelled(options.signal);
  return parsed;
}

/**
 * What pasted text is: a homebrew file (in a format the import reads: JSON,
 * which starts with `{`, or another app's XML), or words for one entry, which
 * the Workshop's editor takes instead (ADR-002 board 7: text is one spell,
 * item or feat).
 */
export function pastedKind(text: string): 'empty' | 'file' | 'words' {
  if (text.search(/\S/) === -1) return 'empty';
  return formatOf(text) === undefined ? 'words' : 'file';
}

/** A name for a file that came in as text, made from what it is, at most this long. */
const PASTED_NAME_LENGTH = 80;

/**
 * The file name pasted homebrew JSON is stored under. A collection is keyed
 * by its first source and its file name (`collectionKey`), so the name comes
 * from the content alone, never the time: the same file pasted again,
 * changed, is the same collection, and offers to update it. It goes by its
 * first source's title (a rule pack's name); a converted format names itself
 * (`ImportFormat.pastedName`).
 */
export function pastedFileName(raw: unknown): string {
  const meta = isRecord(raw) && isRecord(raw._meta) ? raw._meta : undefined;
  const sources = meta !== undefined && Array.isArray(meta.sources) ? meta.sources : [];
  const first: unknown = sources[0];
  const named = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined);
  const name =
    (isRecord(first) ? (named(first.full) ?? named(first.json)) : undefined) ?? 'Pasted homebrew';
  // Kept to what a file name may hold on any system, so a Download names it the same.
  const safe = name
    .replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, PASTED_NAME_LENGTH);
  return `${safe === '' ? 'Pasted homebrew' : safe}.json`;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Read pasted text into homebrew JSON, as a file's text is read, with the
 * name it is stored under ({@link pastedFileName}). Held to the JSON limit
 * whatever it is: text is pasted whole into the page, so a compendium too
 * large for it comes in as a file.
 */
export async function parseImportPaste(
  text: string,
  options: ImportOptions = {},
): Promise<ParsedImport & { fileName: string; bytes: number }> {
  const bytes = new TextEncoder().encode(text).length;
  if (bytes > TEXT_LIMIT) throw new ResponseTooLargeError(TEXT_LIMIT, bytes, 'text');
  const format = formatOfText(text);
  if (bytes > format.maxFileBytes) {
    throw new ResponseTooLargeError(format.maxFileBytes, bytes, 'text');
  }
  const named = format.pastedName;
  const parsed = await format.read(text, named ?? 'Pasted homebrew.json', options);
  stopIfCancelled(options.signal);
  return { ...parsed, fileName: named ?? pastedFileName(parsed.raw), bytes };
}
