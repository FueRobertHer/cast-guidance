// The step file and URL imports share: JSON as it is, another app's XML through
// a converter checked against the game data, and a converted file with nothing
// to add refused with the reason. The registry is a small stand-in holding the
// official entries below, sealed as the real build seals it before homebrew.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { registry } = vi.hoisted(() => ({ registry: { fail: false } }));

vi.mock('@/data5e/registry', async () => {
  const { EntityRegistry } = await import('@/data5e/normalize');
  return {
    getRegistry: async () => {
      if (registry.fail) throw new Error('no game data');
      const reg = new EntityRegistry();
      reg.addAll('spell', [
        { name: 'Fire Bolt', source: 'PHB', level: 0 },
        { name: 'Frost Ray', source: 'XPHB', level: 0 },
      ]);
      reg.addAll('baseitem', [{ name: 'Longsword', source: 'PHB' }]);
      reg.sealOfficial();
      // Homebrew merged after the seal is not game data.
      reg.addAll('spell', [{ name: 'Ember Lance', source: 'HB', level: 1 }]);
      return reg;
    },
  };
});

import { ResponseTooLargeError } from '@/lib/boundedRead';
import { IMPORT_LIMITS } from '@/lib/guards';
import { dataStatusStore } from '@/stores/dataStatus';
import { InlineImportWorker } from '../../../tests-fixtures/importWorker';
import {
  ImportCancelledError,
  NothingToImportError,
  parseImportFile,
  parseImportPaste,
  parseImportText,
  pastedFileName,
  pastedKind,
  UnknownImportFormatError,
} from './importText';

vi.stubGlobal('Worker', InlineImportWorker);

beforeEach(() => {
  registry.fail = false;
  dataStatusStore.getState().setPhase('done');
});

const spell = (name: string, extra = '') =>
  `<spell><name>${name}</name><level>0</level><school>EV</school><time>1 action</time>
    <range>60 feet</range><components>V</components><duration>Instantaneous</duration>
    <text>A spark.</text>${extra}</spell>`;

describe('parseImportText', () => {
  it('parses JSON as it is, with no conversion', async () => {
    const parsed = await parseImportText('{"_meta":{"sources":[]}}', 'brew.json');
    expect(parsed).toEqual({ raw: { _meta: { sources: [] } } });
  });

  it('throws the JSON parser error for text that is neither', async () => {
    await expect(parseImportText('{ not json', 'brew.json')).rejects.toBeInstanceOf(SyntaxError);
  });

  it('decides by the text, not the file name', async () => {
    const parsed = await parseImportText(
      `﻿  <compendium>${spell('Ember Lance')}</compendium>`,
      'download',
    );
    expect(parsed.conversion?.converted).toEqual({ spell: 1 });
    expect((parsed.raw as { spell: { name: string }[] }).spell[0]?.name).toBe('Ember Lance');
  });

  it('leaves out what the game data has, by name and edition, and only official entries', async () => {
    const parsed = await parseImportText(
      `<compendium>${spell('Fire Bolt')}${spell('Frost Ray')}${spell('Frost Ray [2024]')}${spell('Ember Lance')}</compendium>`,
      'mixed.xml',
    );
    const report = parsed.conversion;
    // Fire Bolt (2014) and the 2024 Frost Ray are installed; the 2014 Frost Ray
    // is not, and Ember Lance is only homebrew.
    expect(report?.notes.filter((n) => n.status === 'installed').map((n) => n.name)).toEqual([
      'Fire Bolt',
      'Frost Ray',
    ]);
    expect((parsed.raw as { spell: { name: string }[] }).spell.map((s) => s.name)).toEqual([
      'Frost Ray',
      'Ember Lance',
    ]);
    expect(report?.warnings).toEqual([]);
  });

  it('checks items against base items too', async () => {
    const parsed = await parseImportText(
      `<compendium>
        <item><name>Longsword</name><type>M</type><dmg1>1d8</dmg1><dmgType>S</dmgType></item>
        <item><name>Ember Blade</name><type>M</type><dmg1>1d8</dmg1><dmgType>S</dmgType></item>
      </compendium>`,
      'blades.xml',
    );
    expect((parsed.raw as { item: { name: string }[] }).item.map((i) => i.name)).toEqual([
      'Ember Blade',
    ]);
  });

  it('says when game data is still downloading', async () => {
    dataStatusStore.getState().setPhase('working');
    const parsed = await parseImportText(
      `<compendium>${spell('Ember Lance')}</compendium>`,
      'a.xml',
    );
    expect(parsed.conversion?.warnings).toEqual([
      'Not all game data is on this device yet, so entries it does not have yet were converted as well.',
    ]);
  });

  it('converts everything when game data cannot be read, and says so', async () => {
    registry.fail = true;
    const parsed = await parseImportText(`<compendium>${spell('Fire Bolt')}</compendium>`, 'a.xml');
    expect(parsed.conversion?.converted).toEqual({ spell: 1 });
    expect(parsed.conversion?.warnings).toEqual([
      'Game data could not be read, so entries it already has were converted as well.',
    ]);
  });
});

describe('NothingToImportError', () => {
  const nothing = async (xml: string) => {
    try {
      await parseImportText(xml, 'x.xml');
    } catch (err) {
      if (err instanceof NothingToImportError) return err;
      throw err;
    }
    throw new Error('expected nothing to import');
  };

  it('is not a failure when every entry is already installed', async () => {
    const err = await nothing(`<compendium>${spell('Fire Bolt')}</compendium>`);
    expect(err.allInstalled).toBe(true);
    expect(err.message).toBe(
      'Every entry in this Fight Club 5e file is already in your game data, so there is nothing to add.',
    );
  });

  it('gives the reasons when nothing could be converted', async () => {
    const err = await nothing(
      `<compendium>${spell('Fire Bolt')}<monster><name>Ash Wolf</name></monster><widget/></compendium>`,
    );
    expect(err.allInstalled).toBe(false);
    expect(err.message).toBe(
      'Nothing in this Fight Club 5e file could be converted. 1 is already in your game data. 1 monster left out: this app does not use creatures. 1 <widget> element left out: not part of this format.',
    );
  });

  it('names a broken entry when that is all there is', async () => {
    const err = await nothing('<compendium><spell><level>1</level></spell></compendium>');
    expect(err.allInstalled).toBe(false);
    expect(err.message).toMatch(
      /^Nothing in this Fight Club 5e file could be converted\. .+ was left out: /,
    );
  });

  it('is an empty file with no entries at all', async () => {
    const err = await nothing('<compendium/>');
    expect(err.allInstalled).toBe(false);
    expect(err.message).toBe('Nothing in this Fight Club 5e file could be converted.');
  });
});

describe('coverage while game data is incomplete', () => {
  it('is not a failure when every entry is installed, even mid-download', async () => {
    dataStatusStore.getState().setPhase('working');
    await expect(
      parseImportText(`<compendium>${spell('Fire Bolt')}</compendium>`, 'a.xml'),
    ).rejects.toMatchObject({ allInstalled: true });
  });
});

describe('parseImportFile', () => {
  /** A file of `size` bytes that begins with `head`, nothing past the head ever read. */
  const sized = (head: string, size: number) =>
    ({
      name: 'big',
      size,
      slice: () => new Blob([head]),
      text: () => Promise.reject(new Error('read whole')),
      stream: () => {
        throw new Error('streamed');
      },
    }) as unknown as File;

  it('reads a JSON file whole, and converts an XML one on the worker', async () => {
    const json = new File(['{"_meta":{"sources":[]}}'], 'brew.json');
    expect(await parseImportFile(json)).toEqual({ raw: { _meta: { sources: [] } } });

    const started = InlineImportWorker.started.length;
    const xml = new File([`﻿\n<compendium>${spell('Ember Lance')}</compendium>`], 'embers');
    const parsed = await parseImportFile(xml);
    expect(parsed.conversion?.converted).toEqual({ spell: 1 });
    expect(InlineImportWorker.started.length).toBe(started + 1);
  });

  it('takes an XML file past the JSON limit, and refuses one past its own unread', async () => {
    const padding = ' '.repeat(IMPORT_LIMITS.maxImportBytes);
    const big = new File([`<compendium>${padding}${spell('Ember Lance')}</compendium>`], 'big.xml');
    expect((await parseImportFile(big)).conversion?.converted).toEqual({ spell: 1 });

    const started = InlineImportWorker.started.length;
    const over = sized('<compendium>', IMPORT_LIMITS.maxXmlImportBytes + 1);
    await expect(parseImportFile(over)).rejects.toBeInstanceOf(ResponseTooLargeError);
    expect(InlineImportWorker.started.length).toBe(started);
  });

  it('keeps the JSON limit for JSON', async () => {
    const over = sized('{"_meta":', IMPORT_LIMITS.maxImportBytes + 1);
    await expect(parseImportFile(over)).rejects.toBeInstanceOf(ResponseTooLargeError);
  });

  it('stops when cancelled, before or during the conversion', async () => {
    const xml = new File([`<compendium>${spell('Ember Lance')}</compendium>`], 'a.xml');
    const before = new AbortController();
    before.abort();
    await expect(parseImportFile(xml, { signal: before.signal })).rejects.toBeInstanceOf(
      ImportCancelledError,
    );

    // A worker that never answers, cancelled while it works.
    const silent: { terminated: boolean }[] = [];
    vi.stubGlobal(
      'Worker',
      class {
        terminated = false;
        constructor() {
          silent.push(this);
        }
        postMessage() {}
        terminate() {
          this.terminated = true;
        }
      },
    );
    try {
      const during = new AbortController();
      const parsed = parseImportFile(xml, { signal: during.signal });
      await vi.waitFor(() => expect(silent).toHaveLength(1));
      during.abort();
      await expect(parsed).rejects.toBeInstanceOf(ImportCancelledError);
      expect(silent[0]?.terminated).toBe(true);
    } finally {
      vi.stubGlobal('Worker', InlineImportWorker);
    }
  });

  it('says a converter that stopped most likely ran out of memory', async () => {
    vi.stubGlobal(
      'Worker',
      class {
        onerror: ((ev: { preventDefault(): void }) => void) | null = null;
        postMessage() {
          setTimeout(() => this.onerror?.({ preventDefault: () => undefined }));
        }
        terminate() {}
      },
    );
    try {
      const xml = new File([`<compendium>${spell('Ember Lance')}</compendium>`], 'a.xml');
      await expect(parseImportFile(xml)).rejects.toThrow(/ran out of memory/);
    } finally {
      vi.stubGlobal('Worker', InlineImportWorker);
    }
  });

  it('says how far the conversion has read, across both of its reads', async () => {
    const padding = ' '.repeat(3 * 1024 * 1024);
    const text = `<compendium>${padding}${spell('Ember Lance')}</compendium>`;
    const seen: [number, number][] = [];
    await parseImportText(text, 'a.xml', { onProgress: (done, total) => seen.push([done, total]) });
    expect(seen.length).toBeGreaterThanOrEqual(6);
    expect(seen.every(([, total]) => total === text.length * 2)).toBe(true);
    const done = seen.map(([d]) => d);
    expect(done).toEqual([...done].sort((a, b) => a - b));
    expect(done.at(-1)).toBeLessThanOrEqual(text.length * 2);
  });

  it('reports the converter`s own refusal by name and message', async () => {
    await expect(
      parseImportFile(new File(['<elements><element/></elements>'], 'aurora.xml')),
    ).rejects.toMatchObject({ name: 'UnsupportedFormatError' });
  });
});

describe('pasted text', () => {
  it('is a file when it starts as JSON or XML, and words otherwise', () => {
    expect(pastedKind('  \n ')).toBe('empty');
    expect(pastedKind('\n  { "spell": [] }')).toBe('file');
    expect(pastedKind('<?xml version="1.0"?><compendium/>')).toBe('file');
    expect(pastedKind('Riptide\n1st-level conjuration')).toBe('words');
    expect(pastedKind('[1, 2]')).toBe('words');
  });

  it('is named from what it is, never the time, so the same file keeps its name', () => {
    const named = (sources: unknown) => pastedFileName({ _meta: { sources } });
    expect(named([{ json: 'TWG', full: 'Tidewater Grimoire' }])).toBe('Tidewater Grimoire.json');
    expect(named([{ json: 'TWG', full: '  ' }])).toBe('TWG.json');
    expect(named([{ json: 'A', full: 'Spells: "Big" / Small' }])).toBe('Spells Big Small.json');
    expect(named([{ full: 'x'.repeat(200) }])).toBe(`${'x'.repeat(80)}.json`);
    expect(named([])).toBe('Pasted homebrew.json');
    expect(pastedFileName('nope')).toBe('Pasted homebrew.json');
    expect(pastedFileName({ _meta: { sources: [{ json: '???' }] } })).toBe('Pasted homebrew.json');
  });

  it('reads as a file does, held to the JSON limit, with its name and size', async () => {
    const text = JSON.stringify({
      _meta: { sources: [{ json: 'TWG', full: 'Tidewater Grimoire' }] },
    });
    await expect(parseImportPaste(text)).resolves.toMatchObject({
      fileName: 'Tidewater Grimoire.json',
      bytes: text.length,
    });
    const over = `{"a":"${'x'.repeat(IMPORT_LIMITS.maxImportBytes)}"}`;
    await expect(parseImportPaste(over)).rejects.toBeInstanceOf(ResponseTooLargeError);
    await expect(parseImportPaste('{ nope')).rejects.toBeInstanceOf(SyntaxError);
  });
});

// What every import way does today, pinned before the format registry took
// over choosing: a file, a paste and a fetched body each go the same way for
// the same text, whatever leads it.
describe('how a format is chosen', () => {
  const BOM = '\uFEFF';
  const JSON_BREW = '{"_meta":{"sources":[]}}';
  const XML_BREW = `<compendium>${spell('Ember Lance')}</compendium>`;
  const ways = [
    ['text', (s: string) => parseImportText(s, 'brew')],
    ['file', (s: string) => parseImportFile(new File([s], 'brew'))],
    ['paste', (s: string) => parseImportPaste(s)],
  ] as const;

  it.each(ways)('reads JSON after JSON space (%s)', async (_, read) => {
    for (const lead of ['', ' \n\t\r\n']) {
      await expect(read(`${lead}${JSON_BREW}`)).resolves.toMatchObject({
        raw: { _meta: { sources: [] } },
      });
    }
    // Other space leads it to JSON.parse too, which refuses it.
    await expect(read(`\u00A0\u3000 ${JSON_BREW}`)).rejects.toBeInstanceOf(SyntaxError);
  });

  it.each(ways)('converts XML after a BOM, space, declaration or comment (%s)', async (_, read) => {
    for (const lead of [
      '',
      BOM,
      `${BOM} \n\t`,
      '<?xml version="1.0" encoding="UTF-8"?>\n',
      '<!-- made by hand -->\n',
      `${BOM}<?xml version="1.0"?><!-- a --><!-- b -->`,
    ]) {
      const parsed = await read(`${lead}${XML_BREW}`);
      expect(parsed.conversion?.converted).toEqual({ spell: 1 });
    }
  });

  it.each(ways)('passes the XML refusals through (%s)', async (_, read) => {
    for (const xml of [
      '<elements><element/></elements>',
      '<!DOCTYPE html><html><body>a folder</body></html>',
      '<character><name>Vex</name></character>',
      '<widgets/>',
    ]) {
      await expect(read(xml)).rejects.toMatchObject({ name: 'UnsupportedFormatError' });
    }
  });

  it.each(ways)('refuses text in no format as a SyntaxError (%s)', async (_, read) => {
    for (const text of ['', '   \n', 'Moved: see the new address', 'notes <compendium/>']) {
      await expect(read(text)).rejects.toBeInstanceOf(SyntaxError);
    }
  });

  it('reads JSON after a BOM in a file, not in text, as JSON.parse does', async () => {
    // A file's BOM is dropped as it is decoded; text in the page keeps it, and
    // JSON.parse takes no BOM.
    await expect(parseImportFile(new File([`${BOM}${JSON_BREW}`], 'brew'))).resolves.toEqual({
      raw: { _meta: { sources: [] } },
    });
    await expect(parseImportText(`${BOM}${JSON_BREW}`, 'brew')).rejects.toBeInstanceOf(SyntaxError);
  });

  it('reads a JSON file whose start is all space past the sniffed head', async () => {
    const file = new File([`${' '.repeat(70 * 1024)}${JSON_BREW}`], 'spaced.json');
    await expect(parseImportFile(file)).resolves.toEqual({ raw: { _meta: { sources: [] } } });
  });

  it.each(ways)('names what can be imported for text in no format (%s)', async (_, read) => {
    for (const text of ['', 'Moved: see the new address', '[1, 2]']) {
      await expect(read(text)).rejects.toMatchObject({
        name: 'UnknownImportFormatError',
        message:
          'This is not in a format the app can import. Fight Club 5e compendiums (XML) and homebrew JSON files can be imported.',
      });
    }
    // Text that starts as JSON but does not parse is JSON.parse's to refuse.
    await expect(read('{ not json')).rejects.toMatchObject({ name: 'SyntaxError' });
  });

  it('refuses JSON that is not one object before parsing it', async () => {
    // A homebrew file is one object; before formats were told apart, an array
    // parsed and was refused by the homebrew check instead.
    await expect(parseImportText('[{"_meta":{}}]', 'brew')).rejects.toBeInstanceOf(
      UnknownImportFormatError,
    );
  });

  it('reads an XML file whose start is all space past the sniffed head', async () => {
    const file = new File([`${' '.repeat(70 * 1024)}${XML_BREW}`], 'spaced.xml');
    expect((await parseImportFile(file)).conversion?.converted).toEqual({ spell: 1 });
  });

  it('reads a file of space alone as in no format', async () => {
    await expect(
      parseImportFile(new File([' '.repeat(70 * 1024)], 'blank')),
    ).rejects.toBeInstanceOf(UnknownImportFormatError);
  });

  it('says a file in no format is too large before saying it is in none, as when it was taken for JSON', async () => {
    for (const head of ['%PDF-1.7', ' '.repeat(64 * 1024)]) {
      const over = {
        name: 'big',
        size: IMPORT_LIMITS.maxImportBytes + 1,
        slice: () => new Blob([head]),
        text: () => Promise.reject(new Error('read whole')),
      } as unknown as File;
      await expect(parseImportFile(over)).rejects.toBeInstanceOf(ResponseTooLargeError);
    }
  });

  it('still cancels a file read whole to find its format, as its read finishes', async () => {
    const file = new File([`${' '.repeat(70 * 1024)}${JSON_BREW}`], 'spaced.json');
    // Cancel pressed once the head and the whole text are read: only the
    // check after the format's read is left to see it.
    let looks = 0;
    const signal = {
      get aborted() {
        looks += 1;
        return looks > 2;
      },
    } as AbortSignal;
    await expect(parseImportFile(file, { signal })).rejects.toBeInstanceOf(ImportCancelledError);
    expect(looks).toBe(3);
  });
});
