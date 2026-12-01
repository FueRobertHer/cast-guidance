// The list of formats a homebrew import reads: one entry each, picked by the
// file's start, named for the player when nothing matches.
import { describe, expect, it } from 'vitest';
import { IMPORT_LIMITS } from '@/lib/guards';
import {
  canImportText,
  formatOf,
  IMPORT_FORMATS,
  type ImportFormat,
  UnknownImportFormatError,
} from './importFormats';

describe('IMPORT_FORMATS', () => {
  const [xml, json] = IMPORT_FORMATS;

  it('holds the two formats read today, each with its label and limit', () => {
    expect(IMPORT_FORMATS.map((f) => f.label)).toEqual([
      'Fight Club 5e compendiums (XML)',
      'homebrew JSON files',
    ]);
    expect(xml?.maxFileBytes).toBe(IMPORT_LIMITS.maxXmlImportBytes);
    expect(json?.maxFileBytes).toBe(IMPORT_LIMITS.maxImportBytes);
    // Pasted XML keeps the name its collection is keyed by; JSON is named from its content.
    expect(xml?.pastedName).toBe('Pasted compendium.xml');
    expect(json?.pastedName).toBeUndefined();
  });

  it('picks each by its start, and none for text in neither', () => {
    expect(formatOf('﻿ <?xml version="1.0"?><compendium/>')).toBe(xml);
    expect(formatOf('\n {"_meta":{}}')).toBe(json);
    for (const text of ['', '   ', '[1, 2]', 'Moved: see the new address']) {
      expect(formatOf(text)).toBeUndefined();
    }
  });

  it('never has two formats claim one start', () => {
    for (const head of ['<a/>', '{}', '[]', 'words']) {
      expect(IMPORT_FORMATS.filter((f) => f.detect(head)).length).toBeLessThanOrEqual(1);
    }
  });
});

describe('a file in no format', () => {
  it('is a SyntaxError, as text that was not JSON always was, naming what can be imported', () => {
    const err = new UnknownImportFormatError();
    expect(err).toBeInstanceOf(SyntaxError);
    expect(err.name).toBe('UnknownImportFormatError');
    expect(err.message).toBe(
      'This is not in a format the app can import. Fight Club 5e compendiums (XML) and homebrew JSON files can be imported.',
    );
  });

  it('names every format in the list, however many', () => {
    const named = (label: string) => ({ label }) as ImportFormat;
    expect(canImportText([named('homebrew JSON files')])).toBe(
      'Homebrew JSON files can be imported.',
    );
    expect(canImportText([named('A files'), named('B files'), named('C files')])).toBe(
      'A files, B files and C files can be imported.',
    );
  });
});
