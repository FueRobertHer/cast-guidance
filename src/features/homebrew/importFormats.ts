/**
 * The formats a homebrew import reads, one entry each: how to tell a file is
 * in it from its start, the largest file of it the import reads, how to read
 * it into the homebrew JSON the app stores, and what the player calls it.
 * Adding a format is adding an entry to {@link IMPORT_FORMATS}; `importText.ts`
 * picks the entry for every way in (a file, a link, pasted text).
 *
 * A format whose reading needs a converter loads it with `import()`, so the
 * converter stays its own chunk and an import in another format never
 * downloads it. A format that can read a picked file as it streams does, so
 * its limit may be far larger than one that holds the text whole.
 */

import { looksLikeJsonObject, looksLikeXml } from '@/convert/sniff';
import type { ConversionReport } from '@/convert/types';
import { convertedTotal } from '@/convert/types';
import { readFileTextBounded } from '@/lib/boundedRead';
import { IMPORT_LIMITS } from '@/lib/guards';
import type { ImportProgress } from './convertImport';

/** Progress and cancelling, for a conversion. */
export interface ImportOptions {
  /** How far the conversion has read. Not called for JSON, which is read at once. */
  onProgress?: ImportProgress;
  /** Aborting it stops the conversion and rejects with `ImportCancelledError`. */
  signal?: AbortSignal;
}

export interface ParsedImport {
  /** The homebrew JSON. `homebrewRepo.prepare` validates it. */
  raw: unknown;
  /** Set when the file was converted from another app's format. */
  conversion?: ConversionReport;
}

/** A format the import reads. */
export interface ImportFormat {
  /** What the player calls files in it, plural, as the list of what can be imported names them. */
  readonly label: string;
  /**
   * Whether a file is in this format, from its start: the first characters of
   * it, including its first character that is not space when the file has one
   * within the first 64 KiB.
   */
  detect(head: string): boolean;
  /** The largest picked file in this format the import reads, in bytes; a larger one is refused unread. */
  readonly maxFileBytes: number;
  /**
   * Read a picked file (`Blob`), as it streams where the format can, or text
   * already in the page, into homebrew JSON. Throws with words for the player.
   */
  read(source: Blob | string, fileName: string, options: ImportOptions): Promise<ParsedImport>;
  /**
   * The file name pasted text in this format is read and stored under. Unset,
   * the name comes from the homebrew JSON it reads into (`pastedFileName`).
   */
  readonly pastedName?: string;
}

/** What a read rejects with once its `signal` is aborted. */
export class ImportCancelledError extends Error {
  override name = 'ImportCancelledError';
  constructor() {
    super('The import was cancelled.');
  }
}

export function stopIfCancelled(signal: AbortSignal | undefined): void {
  if (signal?.aborted === true) throw new ImportCancelledError();
}

/**
 * A converted file with no entries to add. Its message says why in full
 * sentences: everything is already in the game data (`allInstalled`, which
 * is not a failure), or the file holds only what cannot be converted.
 */
export class NothingToImportError extends Error {
  override name = 'NothingToImportError';
  readonly report: ConversionReport;
  readonly allInstalled: boolean;
  constructor(report: ConversionReport) {
    const installed = report.notes.filter((n) => n.status === 'installed').length;
    const allInstalled =
      installed > 0 && installed === report.notes.length && report.warnings.length === 0;
    super(nothingText(report, installed, allInstalled));
    this.report = report;
    this.allInstalled = allInstalled;
  }
}

function nothingText(report: ConversionReport, installed: number, allInstalled: boolean): string {
  const file = `this ${report.formatName} file`;
  if (allInstalled) {
    return `Every entry in ${file} is already in your game data, so there is nothing to add.`;
  }
  const why = [
    ...(installed > 0
      ? [`${installed} ${installed === 1 ? 'is' : 'are'} already in your game data.`]
      : []),
    ...report.warnings,
  ];
  const skipped = report.notes.find((n) => n.status === 'skipped');
  if (why.length === 0 && skipped !== undefined) {
    why.push(`${skipped.name} was left out: ${skipped.reasons.join('; ')}.`);
  }
  return [`Nothing in ${file} could be converted.`, ...why].join(' ');
}

/** Another app's XML, through the converter on a worker, which streams a picked file. */
const fightClubXml: ImportFormat = {
  label: 'Fight Club 5e compendiums (XML)',
  detect: looksLikeXml,
  maxFileBytes: IMPORT_LIMITS.maxXmlImportBytes,
  pastedName: 'Pasted compendium.xml',
  async read(source, fileName, options) {
    const { convertImportXml } = await import('./convertImport');
    const { result, coverage } = await convertImportXml(source, fileName, options);
    const { json, report } = result;
    if (convertedTotal(report) === 0) throw new NothingToImportError(report);
    if (coverage !== undefined) report.warnings.push(coverage);
    return { raw: json, conversion: report };
  },
};

/** The app's own homebrew format, parsed as it is. Throws `SyntaxError` for JSON that does not parse. */
const homebrewJson: ImportFormat = {
  label: 'homebrew JSON files',
  detect: looksLikeJsonObject,
  maxFileBytes: IMPORT_LIMITS.maxImportBytes,
  async read(source, _fileName, { signal }) {
    let text = source;
    if (typeof text !== 'string') {
      text = await readFileTextBounded(text, IMPORT_LIMITS.maxImportBytes);
      stopIfCancelled(signal);
    }
    return { raw: JSON.parse(text) as unknown };
  },
};

/** Every format the import reads, in the order the player hears them named. */
export const IMPORT_FORMATS: readonly ImportFormat[] = [fightClubXml, homebrewJson];

/** The format a file's start says it is in, if any. */
export function formatOf(head: string): ImportFormat | undefined {
  return IMPORT_FORMATS.find((format) => format.detect(head));
}

/** The formats named as a sentence: "A and B can be imported." */
export function canImportText(formats: readonly ImportFormat[] = IMPORT_FORMATS): string {
  const labels = formats.map((f) => f.label);
  const last = labels.pop() ?? '';
  const list = labels.length === 0 ? last : `${labels.join(', ')} and ${last}`;
  return `${list.charAt(0).toUpperCase()}${list.slice(1)} can be imported.`;
}

/**
 * Text in no format the import reads. A `SyntaxError`, as text that is not
 * JSON was before formats were told apart, so the import sheet still says what
 * it always has for its way in (a file, a link or pasted text); the message
 * names what can be imported, for any reader that shows it.
 */
export class UnknownImportFormatError extends SyntaxError {
  override name = 'UnknownImportFormatError';
  constructor() {
    super(`This is not in a format the app can import. ${canImportText()}`);
  }
}
