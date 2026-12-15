import { describe, expect, it } from 'vitest';
import { engineContextFor } from '../../data5e/engineAdapter';
import { mergeHomebrew, normalizeDataset } from '../../data5e/normalize';
import { deriveSheet } from '../../engine/derive';
import { readMechanics } from '../../engine/effects/mechanics';
import { newCharacterDoc } from '../../engine/types';
import { officialChecks, officialKeys } from '../official';
import {
  type ConvertedKind,
  type ConvertOptions,
  convertedTotal,
  type InstalledCheck,
  notesWith,
  subclassKey,
} from '../types';
import { parseXml } from '../xml';
import { bookSource } from './books';
import { convertFc5Compendium, FC5_CONVERTER_VERSION, isSpellStub, sourceFor } from './compendium';

const FILE = 'ember_homebrew.xml';
const SOURCE = 'FCEmberHomebrew';

/** The fields a spell needs to convert cleanly. */
const SPELL_FIELDS =
  '<level>1</level><school>EV</school><time>1 action</time><range>60 feet</range><duration>Instantaneous</duration>';

function spell(name: string, extra = ''): string {
  return `<spell><name>${name}</name>${SPELL_FIELDS}${extra}</spell>`;
}

function convert(body: string, opts: ConvertOptions = { fileName: FILE }) {
  return convertFc5Compendium(parseXml(`<compendium>${body}</compendium>`), opts);
}

/** An installed check that records every question it is asked. */
function recorder(answer: (...args: Parameters<InstalledCheck>) => boolean) {
  const calls: Parameters<InstalledCheck>[] = [];
  const check: InstalledCheck = (...args) => {
    calls.push(args);
    return answer(...args);
  };
  return { calls, check };
}

function list(json: Record<string, unknown>, kind: ConvertedKind): Record<string, unknown>[] {
  return (json[kind] ?? []) as Record<string, unknown>[];
}

const MIXED = `
  <race><name>Emberkin</name><size>M</size><speed>30</speed></race>
  ${spell('Ember Lance', '<classes>Wizard</classes><text>A lance of embers.</text>')}
  <item><name>Rope Coil</name><type>G</type></item>
  <feat><name>Origin: Ember Adept</name><text>You learn a spark.</text></feat>
  <background><name>Lamplighter</name><trait><name>Feat: Ember Adept</name><text>x</text></trait></background>
`;

describe('sourceFor', () => {
  it('names the source after the file', () => {
    expect(sourceFor(FILE)).toEqual({
      json: SOURCE,
      abbreviation: 'FCEH',
      full: 'ember_homebrew (Fight Club 5e)',
    });
    expect(sourceFor('Complete_Compendium_5.5e.xml').abbreviation).toBe('FCCC55');
  });

  it("gives a file named for its book initials of its own, not the book's", () => {
    const file = sourceFor('Valdas Spire of Secrets Expanded Edition.xml');
    const book = bookSource('Valdas Spire of Secrets Expanded Edition', false);
    expect(file.json).not.toBe(book.json);
    expect(file.abbreviation).not.toBe(book.abbreviation);
  });

  it('drops the folder and the extension', () => {
    expect(sourceFor('C:\\games\\Ember Codex.XML').json).toBe('FCEmberCodex');
    expect(sourceFor('games/sub/ember codex.xml').json).toBe('FCEmberCodex');
    expect(sourceFor('spells_5.5e.xml').json).toBe('FCSpells55e');
  });

  it('falls back to Compendium for a name with no letters or digits', () => {
    expect(sourceFor('')).toEqual({
      json: 'FCCompendium',
      abbreviation: 'FCC',
      full: 'Compendium (Fight Club 5e)',
    });
    expect(sourceFor('---.xml')).toEqual({
      json: 'FCCompendium',
      abbreviation: 'FC',
      full: '--- (Fight Club 5e)',
    });
  });

  it('caps the id length', () => {
    const { json } = sourceFor('abcdefghij abcdefghij abcdefghij abcdefghij.xml');
    expect(json).toBe('FCAbcdefghijAbcdefghijAbcdefgh');
  });
});

describe('isSpellStub', () => {
  it('is true for a spell with only a name and classes', () => {
    expect(
      isSpellStub(parseXml('<spell><name>Ember Lance</name><classes>Druid</classes></spell>')),
    ).toBe(true);
    expect(isSpellStub(parseXml('<spell><name>Ember Lance</name></spell>'))).toBe(true);
  });

  it('is false for a full spell or another element', () => {
    expect(isSpellStub(parseXml(spell('Ember Lance')))).toBe(false);
    expect(isSpellStub(parseXml('<item><name>Rope Coil</name></item>'))).toBe(false);
  });
});

describe('convertFc5Compendium', () => {
  it('converts every kind into one homebrew file, in a fixed kind order', () => {
    const { json, report } = convert(MIXED);
    expect(Object.keys(json)).toEqual(['_meta', 'spell', 'item', 'feat', 'background', 'race']);
    expect(json._meta).toEqual({
      sources: [{ json: SOURCE, abbreviation: 'FCEH', full: 'ember_homebrew (Fight Club 5e)' }],
      convertedFrom: {
        format: 'fc5-compendium',
        converterVersion: FC5_CONVERTER_VERSION,
        fileName: FILE,
      },
    });
    for (const kind of ['spell', 'item', 'feat', 'background', 'race'] as const) {
      expect(list(json, kind).map((e) => e.source)).toEqual([SOURCE]);
    }
    expect(report).toEqual({
      format: 'fc5-compendium',
      formatName: 'Fight Club 5e',
      converterVersion: FC5_CONVERTER_VERSION,
      converted: { spell: 1, item: 1, feat: 1, background: 1, race: 1 },
      notes: [],
      warnings: [],
    });
    expect(convertedTotal(report)).toBe(5);
  });

  it('points a background at a feat the same file defines', () => {
    const { json } = convert(MIXED);
    expect(list(json, 'feat')[0]?.name).toBe('Ember Adept');
    expect(list(json, 'background')[0]?.feats).toEqual([{ 'ember adept|fcemberhomebrew': true }]);
  });

  it('converts the same text to the same JSON', () => {
    const first = convert(MIXED);
    const second = convert(MIXED);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });

  it('converts an empty compendium to metadata alone', () => {
    const { json, report } = convert('');
    expect(Object.keys(json)).toEqual(['_meta']);
    expect(report.converted).toEqual({});
    expect(convertedTotal(report)).toBe(0);
    expect(report.notes).toEqual([]);
    expect(report.warnings).toEqual([]);
  });

  it('applies the edition the file name gives', () => {
    const { calls, check } = recorder(() => false);
    const { json } = convert(spell('Ember Lance'), {
      fileName: 'ember_5.5e.xml',
      isInstalled: check,
    });
    expect(list(json, 'spell')[0]?.edition).toBe('one');
    expect(calls).toEqual([['spell', 'Ember Lance', '2024']]);
  });

  describe('duplicates', () => {
    it('keeps the first of two entries with the same name, in any case', () => {
      const { json, report } = convert(
        `${spell('Ember Lance', '<text>First.</text>')}${spell('ember lance', '<text>Second.</text>')}`,
      );
      expect(list(json, 'spell').map((s) => s.entries)).toEqual([['First.']]);
      expect(report.converted).toEqual({ spell: 1 });
      expect(report.notes).toEqual([
        {
          kind: 'spell',
          name: 'ember lance',
          status: 'duplicate',
          reasons: ['the file has it more than once, and the first one is kept'],
        },
      ]);
    });

    it('keeps the same name in two editions', () => {
      const { json, report } = convert(`${spell('Ember Lance')}${spell('Ember Lance [2024]')}`);
      expect(list(json, 'spell')).toHaveLength(2);
      expect(report.notes).toEqual([]);
    });

    it('keeps the same name in two kinds', () => {
      const { report } = convert(
        `${spell('Ember Lance')}<item><name>Ember Lance</name><type>G</type></item>`,
      );
      expect(report.converted).toEqual({ spell: 1, item: 1 });
    });
  });

  describe('installed entries', () => {
    it('leaves out what the game data already has, and asks with kind, name and edition', () => {
      const { calls, check } = recorder((kind, name) => kind === 'item' && name === 'Rope Coil');
      const { json, report } = convert(MIXED, { fileName: FILE, isInstalled: check });
      expect(json.item).toBeUndefined();
      expect(report.converted).toEqual({ spell: 1, feat: 1, background: 1, race: 1 });
      expect(notesWith(report, 'installed')).toEqual([
        {
          kind: 'item',
          name: 'Rope Coil',
          status: 'installed',
          reasons: ['your game data already has it'],
        },
      ]);
      expect(calls).toEqual([
        // Feats are asked first, and once, so a background's feat grant
        // knows which feats the converted file keeps.
        ['feat', 'Ember Adept', '2014'],
        ['race', 'Emberkin', '2014'],
        ['spell', 'Ember Lance', '2014'],
        ['item', 'Rope Coil', '2014'],
        ['background', 'Lamplighter', '2014'],
      ]);
    });

    it('reports a second copy of an installed entry as a duplicate', () => {
      const { report } = convert(`${spell('Ember Lance')}${spell('Ember Lance')}`, {
        fileName: FILE,
        isInstalled: () => true,
      });
      expect(report.notes.map((n) => n.status)).toEqual(['installed', 'duplicate']);
      expect(report.converted).toEqual({});
    });
  });

  describe('notes', () => {
    it('records a partial conversion once per reason, and still counts it', () => {
      const { report } = convert(`
        <item>
          <name>Ember Ring</name><type>RG</type>
          <modifier category="bonus">luck +2</modifier>
          <modifier category="bonus">luck +2</modifier>
        </item>
      `);
      expect(report.converted).toEqual({ item: 1 });
      expect(report.notes).toEqual([
        {
          kind: 'item',
          name: 'Ember Ring',
          status: 'partial',
          reasons: ['the bonus "luck +2" is kept as text'],
        },
      ]);
      expect(notesWith(report, 'partial')).toHaveLength(1);
      expect(notesWith(report, 'skipped')).toEqual([]);
    });

    it('records an entry with no name as skipped', () => {
      const { json, report } = convert('<item><type>G</type></item><feat><text>x</text></feat>');
      expect(Object.keys(json)).toEqual(['_meta']);
      expect(report.notes).toEqual([
        { kind: 'item', name: '(no name)', status: 'skipped', reasons: ['it has no name'] },
        { kind: 'feat', name: '(no name)', status: 'skipped', reasons: ['it has no name'] },
      ]);
    });

    it('keeps notes in file order', () => {
      const { report } = convert(`
        ${spell('Ember Lance')}
        <spell><name>Ash Ward</name><level>1</level></spell>
        ${spell('Ember Lance')}
        <item><name>Odd Thing</name><type>XQ</type></item>
      `);
      expect(report.notes.map((n) => [n.name, n.status])).toEqual([
        ['Ash Ward', 'partial'],
        ['Ember Lance', 'duplicate'],
        ['Odd Thing', 'partial'],
      ]);
    });
  });

  describe('warnings', () => {
    it('counts the creatures and unknown elements it leaves out', () => {
      const { report } = convert(`
        <monster><name>Cinder Hound</name></monster>
        <npc><name>Old Tom</name></npc>
        <widget/>
        <widget/>
      `);
      expect(report.converted).toEqual({});
      expect(report.notes).toEqual([]);
      expect(report.warnings).toEqual([
        '1 monster left out: this app does not use creatures.',
        '1 <npc> element left out: not part of this format.',
        '2 <widget> elements left out: not part of this format.',
      ]);
    });

    it('uses the plural for creatures', () => {
      const { report } = convert('<monster/><monster/>');
      expect(report.warnings).toEqual(['2 creatures left out: this app does not use creatures.']);
    });

    it('notes a class entry that only adds to a class of its name', () => {
      const { report } = convert('<class><name>Ash Knight</name><autolevel level="3"/></class>');
      expect(report.converted).toEqual({});
      expect(report.notes).toEqual([
        {
          kind: 'class',
          name: 'Ash Knight',
          status: 'skipped',
          reasons: [
            'it adds to a class of that name, and only its subclasses convert: it has none',
          ],
        },
      ]);
    });
  });

  describe('spell stubs', () => {
    it('merges a stub class list into the full spell, wherever the stub is', () => {
      const { json, report } = convert(`
        <spell><name>Ember Lance</name><classes>Druid, Ranger (Ash Warden)</classes></spell>
        ${spell('Ember Lance', '<classes>Wizard</classes>')}
        <spell><name>Ember Lance</name><classes>Bard</classes></spell>
      `);
      expect(report.converted).toEqual({ spell: 1 });
      expect(report.notes).toEqual([]);
      expect(report.warnings).toEqual([]);
      expect(list(json, 'spell')[0]?.classes).toEqual({
        fromClassList: [
          { name: 'Wizard', source: 'PHB' },
          { name: 'Druid', source: 'PHB' },
          { name: 'Bard', source: 'PHB' },
        ],
        fromSubclass: [
          {
            class: { name: 'Ranger', source: 'PHB' },
            subclass: { name: 'Ash Warden', shortName: 'Ash Warden', source: 'PHB' },
          },
        ],
      });
    });

    it('warns about one stub for a spell the file does not define', () => {
      const { json, report } = convert(
        '<spell><name>Frost Jab</name><classes>Wizard</classes></spell>',
      );
      expect(json.spell).toBeUndefined();
      expect(report.notes).toEqual([]);
      expect(report.warnings).toEqual([
        '1 spell entry left out: it only adds class lists to spells this file does not include.',
      ]);
    });

    it('warns about several stubs, ahead of other warnings', () => {
      const { report } = convert(`
        <monster><name>Cinder Hound</name></monster>
        <spell><name>Frost Jab</name><classes>Wizard</classes></spell>
        <spell><name>Ash Ward</name><classes>Cleric</classes></spell>
      `);
      expect(report.warnings).toEqual([
        '2 spell entries left out: they only add class lists to spells this file does not include.',
        '1 monster left out: this app does not use creatures.',
      ]);
    });
  });
});

describe('feat grants against left-out feats', () => {
  const FILE_2024 = 'origins_5.5e.xml';
  const body = `
    <feat><name>Origin: Ember Adept</name><text>Sparks.</text></feat>
    <background>
      <name>Lamplighter</name>
      <trait><name>Feat: Ember Adept (Fire)</name><text>You gain the feat.</text></trait>
    </background>`;
  const installed = (kind: string, name: string) => kind === 'feat' && name === 'Ember Adept';
  const grant = (opts: Omit<ConvertOptions, 'fileName'> = {}) => {
    const { json, report } = convertFc5Compendium(parseXml(`<compendium>${body}</compendium>`), {
      fileName: FILE_2024,
      ...opts,
    });
    const background = (json.background as { feats?: Record<string, true>[] }[])[0];
    const note = report.notes.find((n) => n.kind === 'background');
    return { keys: Object.keys(background?.feats?.[0] ?? {}), reasons: note?.reasons ?? [] };
  };

  it("names this file's feat whole for a feat the file keeps, since its choice is inside it", () => {
    expect(grant().keys).toEqual(['ember adept|fcorigins55e']);
  });

  it('names the installed copy for a feat left out as installed', () => {
    const officialFeat = (name: string) =>
      name === 'Ember Adept' ? 'ember adept|xphb' : undefined;
    expect(grant({ isInstalled: installed, officialFeat }).keys).toEqual([
      'ember adept; fire|xphb',
    ]);
  });

  it('guesses no book when the game data cannot say which feat it is', () => {
    expect(grant({ isInstalled: installed })).toEqual({
      keys: [],
      reasons: [
        'its feat (Ember Adept (Fire)) is in neither this file nor the game data, so it is kept as text',
      ],
    });
  });
});

describe('books', () => {
  const cited = (name: string, line: string) =>
    spell(name, `<classes>Wizard</classes><text>Text.\nSource: ${line}</text>`);
  const XGE = "Xanathar's Guide to Everything";

  it('puts each entry in the book it cites, one source per book', () => {
    const { json } = convert(`
      ${cited('Ember Lance', 'Ember Codex p. 3')}
      ${cited('Ash Ward', 'Ember Codex p. 9')}
      ${cited('Cinder Step', 'Ash Almanac p. 1')}
      ${spell('Smoke Veil', '<classes>Wizard</classes>')}
    `);
    expect(list(json, 'spell').map((s) => [s.name, s.source, s.page])).toEqual([
      ['Ember Lance', 'FCEmberCodex', 3],
      ['Ash Ward', 'FCEmberCodex', 9],
      ['Cinder Step', 'FCAshAlmanac', 1],
      ['Smoke Veil', SOURCE, undefined],
    ]);
    expect((json._meta as { sources: unknown[] }).sources).toEqual([
      { json: 'FCEmberCodex', abbreviation: 'EC', full: 'Ember Codex' },
      { json: 'FCAshAlmanac', abbreviation: 'AA', full: 'Ash Almanac' },
      { json: SOURCE, abbreviation: 'FCEH', full: 'ember_homebrew (Fight Club 5e)' },
    ]);
  });

  it('keeps the citation as text when it names more than one book', () => {
    const { json } = convert(cited('Ember Lance', 'Ember Codex p. 3, Ash Almanac p. 4'));
    expect(list(json, 'spell')[0]?.entries).toEqual([
      'Text.',
      '{@i Source: Ember Codex p. 3, Ash Almanac p. 4}',
    ]);
  });

  it('asks about an entry from a book the data holds in its edition, then in its book', () => {
    const { calls, check } = recorder(() => false);
    convert(cited('Ember Lance', `${XGE} p. 3`), {
      fileName: FILE,
      isInstalled: check,
      hasBook: () => true,
    });
    expect(calls).toEqual([
      ['spell', 'Ember Lance', '2014'],
      ['spell', 'Ember Lance', '2014', 'XGE'],
    ]);
  });

  it('keeps an entry from a book the data does not hold without asking', () => {
    const { calls, check } = recorder(() => true);
    const { json } = convert(cited('Ember Lance', `${XGE} p. 3`), {
      fileName: FILE,
      isInstalled: check,
      hasBook: () => false,
    });
    expect(calls).toEqual([]);
    expect(list(json, 'spell')[0]?.source).toBe('FCXanatharSGuideToEverything');
  });

  it('finds a copy in any book it cites, under a name Fight Club words its own way', () => {
    const { check } = recorder(
      (_kind, name, _edition, book) => name === 'Ashen Emberkin' && book === 'XGE',
    );
    const { json, report } = convert(
      `<race><name>Emberkin, Ashen</name><size>M</size><speed>30</speed>
        <trait><name>Ash</name><text>Ash.\nSource: Player's Handbook p. 1, ${XGE} p. 2</text></trait></race>`,
      { fileName: FILE, isInstalled: check, hasBook: () => true },
    );
    expect(json.race).toBeUndefined();
    expect(notesWith(report, 'installed').map((n) => n.name)).toEqual(['Emberkin, Ashen']);
  });

  it('gives 2024 entries of a book of unknown edition a source of their own', () => {
    const { json } = convert(
      `${cited('Ember Lance', 'Ember Codex p. 3')}${cited('Ember Lance [5.5e]', 'Ember Codex p. 3')}`,
    );
    expect(list(json, 'spell').map((s) => [s.source, s.edition])).toEqual([
      ['FCEmberCodex', undefined],
      ['FCEmberCodex2024', 'one'],
    ]);
  });

  it('checks an entry from a free rules text by name and edition', () => {
    const { calls, check } = recorder(() => true);
    const { json } = convert(
      `${cited('Ember Lance', 'System Reference Document 5.1 p. 3')}${cited('Ash Ward', 'System Reference Document v5.2.1')}`,
      { fileName: FILE, isInstalled: check, hasBook: () => true },
    );
    expect(json.spell).toBeUndefined();
    expect(calls).toEqual([
      ['spell', 'Ember Lance', '2014'],
      ['spell', 'Ash Ward', '2024'],
    ]);
  });

  it('keeps the same name from two books as two printings', () => {
    const { json, report } = convert(
      `${cited('Ember Lance', 'Ember Codex p. 3')}${cited('Ember Lance', 'Ash Almanac p. 4')}`,
    );
    expect(list(json, 'spell')).toHaveLength(2);
    expect(report.notes).toEqual([]);
  });
});

describe('editions', () => {
  const cited = (name: string, line: string, classes = 'Wizard') =>
    spell(name, `<classes>${classes}</classes><text>Text.\nSource: ${line}</text>`);
  const XGE = "Xanathar's Guide to Everything";
  const MIXED = 'Paladin [5.5e], Wizard [Legacy]';

  it('writes a 2014 edition only where the entry, its line or its book states it', () => {
    const body = `
      ${spell('Smoke Veil', '<classes>Wizard</classes>')}
      ${cited('Ember Lance', 'Ember Codex p. 3')}
      ${cited('Ash Ward', "Player's Handbook p. 1")}
      ${cited('Cinder Step', `${XGE} p. 2`)}
      ${cited('Glow Mote', 'System Reference Document 5.1')}
      ${spell('Soot Cloud (Legacy)', '<classes>Wizard</classes>')}
      ${spell('Soot Cloud [5.5e]', '<classes>Wizard</classes>')}
      ${spell('Ash Mote', '<classes>Wizard [Legacy]</classes>')}
      ${cited('Glow Shard', 'System Reference Document v.5.1')}
    `;
    const editions = (json: Record<string, unknown>) =>
      list(json, 'spell').map((s) => [s.name, s.edition]);
    // Xanathar's is 2014 only by guess until the data says which books are 2024.
    expect(editions(convert(body).json)).toEqual([
      ['Smoke Veil', undefined],
      ['Ember Lance', undefined],
      ['Ash Ward', 'classic'],
      ['Cinder Step', undefined],
      ['Glow Mote', 'classic'],
      ['Soot Cloud', 'classic'],
      ['Soot Cloud', 'one'],
      ['Ash Mote', 'classic'],
      ['Glow Shard', 'classic'],
    ]);
    const rulesBooks = new Set(['XPHB']);
    const known = convert(body, { fileName: FILE, rulesBooks });
    expect(editions(known.json)[3]).toEqual(['Cinder Step', 'classic']);
    // Data that lacks the book (a release before it, or none downloaded) only guesses.
    const lacking = convert(body, {
      fileName: FILE,
      rulesBooks,
      hasBook: (code) => code.toUpperCase() !== 'XGE',
    });
    expect(editions(lacking.json)[3]).toEqual(['Cinder Step', undefined]);
  });

  it("states none from a document's own version or a class list marking both", () => {
    const { json } = convert(`
      ${cited('Rust Bloom', 'Ember Codex v2.5.1 p. 4')}
      ${cited('Rust Ward', 'Ember Codex v1.5.5 p. 5')}
      ${spell('Ash Bloom', `<classes>${MIXED}</classes>`)}
      ${cited('Ash Glow', 'Ember Codex 2024 p. 6', MIXED)}
    `);
    expect(list(json, 'spell').map((s) => [s.name, s.edition])).toEqual([
      ['Rust Bloom', undefined],
      ['Rust Ward', undefined],
      ['Ash Bloom', undefined],
      ['Ash Glow', undefined],
    ]);
  });

  it('states none from a class option list marking both editions', () => {
    const option = (name: string, classes: string) =>
      `<spell><name>${name}</name><level>0</level><classes>${classes}</classes><text>You see.</text></spell>`;
    const { json } = convert(`
      ${option('Ember Sight', 'Eldritch Invocations [Legacy], Eldritch Invocations [5.5e]')}
      ${option('Ember Gaze', 'Eldritch Invocations [5.5e], Eldritch Invocations [Legacy]')}
      ${option('Ember Glare', 'Eldritch Invocations [Legacy]')}
    `);
    expect(list(json, 'optionalfeature').map((o) => [o.name, o.edition])).toEqual([
      ['Ember Sight', undefined],
      ['Ember Gaze', 'one'],
      ['Ember Glare', 'classic'],
    ]);
  });
});

describe('printingOf', () => {
  const at = (line: string) => `<text>Text.
Source: ${line}</text>`;
  const printing = (json: Record<string, unknown>, kind: ConvertedKind) =>
    list(json, kind).map((e) => [e.name, e.printingOf]);

  it('names the official entry an entry from a book the app knows prints', () => {
    const { json } = convert(`
      <feat><name>Lucky</name>${at("Player's Handbook (2014) p. 167")}</feat>
      <feat><name>Alert</name>${at("Player's Handbook (2024) p. 200")}</feat>
      ${spell('Ember Lance', `<classes>Wizard</classes>${at("Xanathar's Guide to Everything p. 3")}`)}
    `);
    expect(printing(json, 'feat')).toEqual([
      ['Lucky', ['Lucky|PHB']],
      ['Alert', ['Alert|XPHB']],
    ]);
    expect(printing(json, 'spell')).toEqual([['Ember Lance', ['Ember Lance|XGE']]]);
  });

  it('names the book a free rules text takes an entry from, by edition and kind', () => {
    const { json } = convert(`
      <feat><name>Grappler</name>${at('System Reference Document 5.1')}</feat>
      <feat><name>Alert</name>${at('System Reference Document v5.2.1')}</feat>
      <item><name>Rope</name><type>G</type>${at('System Reference Document 5.1')}</item>
      <item><name>Bag of Holding</name><type>W</type><magic>1</magic><detail>uncommon</detail>${at('System Reference Document v5.2.1')}</item>
    `);
    expect(printing(json, 'feat')).toEqual([
      ['Grappler', ['Grappler|PHB']],
      ['Alert', ['Alert|XPHB']],
    ]);
    expect(printing(json, 'item')).toEqual([
      ['Rope', ['Rope|PHB']],
      ['Bag of Holding', ['Bag of Holding|XDMG']],
    ]);
  });

  it("takes a free rules text's book from the edition the name marks", () => {
    const { json } = convert(`
      <feat><name>Alert [2024]</name>${at('System Reference Document 5.1')}</feat>
      <feat><name>Grappler [2014]</name>${at('System Reference Document v5.2.1')}</feat>
    `);
    expect(printing(json, 'feat')).toEqual([
      ['Alert', ['Alert|XPHB']],
      ['Grappler', ['Grappler|PHB']],
    ]);
  });

  it("names a later book whatever the mark until the data says the book's edition", () => {
    const body = `
      <feat><name>Spellfire Spark [5.5e]</name>${at('Forgotten Realms: Heroes of Faerûn p. 50')}</feat>
      <feat><name>Purple Dragon Rook</name>${at('Forgotten Realms: Heroes of Faerûn p. 51')}</feat>
    `;
    const expected = [
      ['Spellfire Spark', ['Spellfire Spark|FRHoF']],
      ['Purple Dragon Rook', ['Purple Dragon Rook|FRHoF']],
    ];
    expect(printing(convert(body).json, 'feat')).toEqual(expected);
    const known = convert(body, { fileName: FILE, rulesBooks: new Set(['FRHoF']) });
    expect(printing(known.json, 'feat')).toEqual(expected);
    // Data that reads the book as 2014 rules settles it the other way.
    const older = convert(body, { fileName: FILE, rulesBooks: new Set(['EFA']) });
    expect(printing(older.json, 'feat')).toEqual([
      ['Spellfire Spark', undefined],
      ['Purple Dragon Rook', ['Purple Dragon Rook|FRHoF']],
    ]);
  });

  it('names none for a name holding the ref separator', () => {
    const { json } = convert(
      `<feat><name>Lucky|XPHB</name>${at("Player's Handbook (2014) p. 167")}</feat>`,
    );
    expect(printing(json, 'feat')).toEqual([['Lucky|XPHB', undefined]]);
  });

  it('names none for a book the app does not know, no book, or another edition', () => {
    const { json } = convert(`
      <feat><name>Ember Adept</name>${at('Ember Codex p. 3')}</feat>
      <feat><name>Ash Adept</name><text>No source.</text></feat>
      <feat><name>Lucky [5.5e]</name>${at("Player's Handbook (2014) p. 167")}</feat>
    `);
    expect(printing(json, 'feat')).toEqual([
      ['Ember Adept', undefined],
      ['Ash Adept', undefined],
      ['Lucky', undefined],
    ]);
  });

  it('names an option as the official list names it', () => {
    const option = (name: string, classes: string, line: string) =>
      `<spell><name>${name}</name><level>0</level><classes>${classes}</classes>${at(line)}</spell>`;
    const { json } = convert(`
      ${option('Fist of Unbroken Air', 'Monk (Way of the Four Elements)', "Player's Handbook (2014) p. 81")}
      ${option('Helm of Awareness (Level 10)', 'Artificer Infusions', "Tasha's Cauldron of Everything p. 22")}
    `);
    expect(printing(json, 'optionalfeature')).toEqual([
      ['Fist of Unbroken Air', ['Unbroken Air|PHB']],
      ['Helm of Awareness (Level 10)', ['Helm of Awareness|TCE']],
    ]);
  });
});

describe('copies of other entries', () => {
  it('folds a starred copy`s subclass lists into the spell and leaves it out', () => {
    const { json, report } = convert(`
      ${spell('Ember Lance', '<classes>Wizard</classes>')}
      ${spell('Ember Lance*', '<classes>Cleric (Forge)</classes>')}
    `);
    expect(list(json, 'spell')).toHaveLength(1);
    expect(list(json, 'spell')[0]?.classes).toMatchObject({
      fromSubclass: [{ class: { name: 'Cleric' }, subclass: { name: 'Forge' } }],
    });
    expect(report.notes).toEqual([
      {
        kind: 'spell',
        name: 'Ember Lance',
        status: 'duplicate',
        reasons: ['a copy that adds subclass lists to a spell in the file, which gets them'],
      },
    ]);
  });

  it('leaves out a starred copy of an installed spell', () => {
    const { report } = convert(spell('Ember Lance*', '<classes>Cleric (Forge)</classes>'), {
      fileName: FILE,
      isInstalled: (_kind, name) => name === 'Ember Lance',
    });
    expect(report.notes.map((n) => n.reasons)).toEqual([
      ['a copy that adds subclass lists to a spell your game data already has'],
    ]);
  });

  it('leaves out a ritual-only copy', () => {
    const inFile = convert(
      `${spell('Ember Lance', '<classes>Wizard</classes>')}${spell('Ember Lance (Ritual Only)', '<classes>Ritual Caster</classes>')}`,
    );
    expect(list(inFile.json, 'spell').map((s) => s.name)).toEqual(['Ember Lance']);
    expect(inFile.report.notes.map((n) => n.reasons)).toEqual([
      ['a ritual-only copy of a spell in the file'],
    ]);
    const installed = convert(
      spell('Ember Lance (Ritual Only)', '<classes>Ritual Caster</classes>'),
      { fileName: FILE, isInstalled: (_kind, name) => name === 'Ember Lance' },
    );
    expect(installed.report.notes.map((n) => n.reasons)).toEqual([
      ['a ritual-only copy of a spell your game data already has'],
    ]);
  });

  it('makes a homebrew feat split per choice one feat with the choice', () => {
    const feat = (ability: string) =>
      `<feat><name>Ember Fear (${ability})</name><text>Roar.</text><modifier category="ability score">${ability} +1</modifier></feat>`;
    const { json, report } = convert(`${feat('Strength')}${feat('Charisma')}`);
    expect(list(json, 'feat').map((f) => [f.name, f.ability])).toEqual([
      ['Ember Fear', [{ choose: { from: ['str', 'cha'] } }]],
    ]);
    expect(report.notes).toEqual([
      {
        kind: 'feat',
        name: 'Ember Fear (Charisma)',
        status: 'duplicate',
        reasons: ['a copy per choice of a feat, and the copies are one feat with the choice here'],
      },
    ]);
  });

  it("grants no spell from a feat's optional rule at its end", () => {
    const { json } = convert(
      '<feat><name>Grave Keeper</name><text>You know the light cantrip.</text><text>Empowered Feats Variant:</text><text>You also know the mage hand cantrip.</text></feat>',
    );
    expect(JSON.stringify(list(json, 'feat')[0]?.additionalSpells)).toContain('light');
    expect(JSON.stringify(list(json, 'feat')[0]?.additionalSpells)).not.toContain('mage hand');
  });

  it("gives a feat split per choice a block of spells per copy, and says what any copy's text kept", () => {
    const feat = (cls: string, text: string) =>
      `<feat><name>Ember Dabbler (${cls})</name><text>${text}</text></feat>`;
    const { json, report } = convert(
      `${feat('Bard', 'You learn two bard cantrips of your choice.')}${feat('Wizard', 'You learn two wizard cantrips of your choice and one 1st-level spell based on the school you choose.')}`,
    );
    expect(list(json, 'feat').map((f) => [f.name, f.additionalSpells])).toEqual([
      [
        'Ember Dabbler',
        [
          { name: 'Bard Spells', known: { _: [{ choose: 'level=0|class=Bard', count: 2 }] } },
          { name: 'Wizard Spells', known: { _: [{ choose: 'level=0|class=Wizard', count: 2 }] } },
        ],
      ],
    ]);
    expect(report.notes.find((n) => n.name === 'Ember Dabbler')?.reasons).toContain(
      'some of its spells are kept as text',
    );
  });

  it('leaves out every choice of a feat the game data has', () => {
    const { json, report } = convert(
      '<feat><name>Ember Fear (Strength)</name><text>Roar.</text></feat><feat><name>Ember Fear (Charisma)</name><text>Roar.</text></feat>',
      { fileName: FILE, isInstalled: (_kind, name) => name === 'Ember Fear' },
    );
    expect(json.feat).toBeUndefined();
    expect(report.notes.map((n) => n.reasons[0])).toEqual([
      'a copy per choice of a feat your game data already has, choices included',
      'a copy per choice of a feat your game data already has, choices included',
    ]);
  });

  it('leaves out copies per choice of a feat the file has whole', () => {
    const { json, report } = convert(
      '<feat><name>Ember Fear</name><text>Roar.</text></feat>' +
        '<feat><name>Ember Fear (Strength)</name><text>Roar.</text></feat>' +
        '<feat><name>Ember Fear (Charisma)</name><text>Roar.</text></feat>',
    );
    expect(list(json, 'feat').map((f) => f.name)).toEqual(['Ember Fear']);
    expect(report.notes.map((n) => [n.name, n.reasons[0]])).toEqual([
      ['Ember Fear (Strength)', 'a copy per choice of a feat the file has whole'],
      ['Ember Fear (Charisma)', 'a copy per choice of a feat the file has whole'],
    ]);
  });

  it('reads a lone bracket as a choice only when it names an ability', () => {
    const isInstalled = (_kind: string, name: string) => name === 'Ember Fear';
    const revised = convert('<feat><name>Ember Fear (Revised)</name><text>Roar.</text></feat>', {
      fileName: FILE,
      isInstalled,
    });
    expect(list(revised.json, 'feat').map((f) => f.name)).toEqual(['Ember Fear (Revised)']);
    const strength = convert('<feat><name>Ember Fear (Strength)</name><text>Roar.</text></feat>', {
      fileName: FILE,
      isInstalled,
    });
    expect(strength.json.feat).toBeUndefined();
  });

  it('reads one bracket the file repeats as no choice', () => {
    const { json } = convert(
      '<feat><name>Ember Fear</name><text>Roar.</text></feat>' +
        '<feat><name>Ember Fear (Revised)</name><text>Roar louder.</text></feat>' +
        '<feat><name>Ember Fear (Revised)</name><text>Roar louder.</text></feat>',
    );
    expect(list(json, 'feat').map((f) => f.name)).toEqual(['Ember Fear', 'Ember Fear (Revised)']);
  });

  it('gives a stub`s lists to the spell whose name marks no edition, or to all when unsure', () => {
    const fromSubclass = (json: Record<string, unknown>) =>
      list(json, 'spell').map((s) => [
        s.edition,
        (s.classes as { fromSubclass?: unknown[] }).fromSubclass?.length,
      ]);
    const unmarked = convert(`
      ${spell('Ember Hold', '<classes>Wizard</classes>')}
      ${spell('Ember Hold [5.5e]', '<classes>Wizard [5.5e]</classes>')}
      <spell><name>Ember Hold</name><classes>Cleric [Legacy] (Forge)</classes></spell>
    `);
    expect(fromSubclass(unmarked.json)).toEqual([
      [undefined, 1],
      ['one', undefined],
    ]);
    const unsure = convert(`
      ${spell('Ember Hold (Legacy)', '<classes>Wizard</classes>')}
      ${spell('Ember Hold [5.5e]', '<classes>Wizard [5.5e]</classes>')}
      <spell><name>Ember Hold</name><classes>Cleric (Forge)</classes></spell>
    `);
    expect(fromSubclass(unsure.json)).toEqual([
      ['classic', 1],
      ['one', 1],
    ]);
  });

  it('gives a starred copy`s lists to the spell of its own edition', () => {
    const { json } = convert(`
      ${spell('Ember Hold', '<classes>Wizard</classes>')}
      ${spell('Ember Hold [5.5e]', '<classes>Wizard [5.5e]</classes>')}
      ${spell('Ember Hold* [5.5e]', '<classes>Cleric [5.5e] (Forge)</classes>')}
    `);
    expect(
      list(json, 'spell').map((s) => [
        s.edition,
        (s.classes as { fromSubclass?: unknown[] }).fromSubclass?.length,
      ]),
    ).toEqual([
      [undefined, undefined],
      ['one', 1],
    ]);
  });

  it('reads a book tag in a name as no part of it', () => {
    const { json } = convert(spell('Ember Lance (HB)', '<classes>Wizard</classes>'));
    expect(list(json, 'spell')[0]?.name).toBe('Ember Lance');
  });
});

describe('class options', () => {
  it('converts options to optional features, and warns when no class offers a list', () => {
    const { json, report } = convert(`
      <spell><name>Invocation: Ember Sight</name><level>0</level><classes>Eldritch Invocations</classes><text>Smoke.</text></spell>
      <spell><name>Ash Rite</name><level>0</level><classes>Ember Knight: Rites</classes><text>Ash.</text></spell>
    `);
    expect(list(json, 'optionalfeature').map((o) => [o.name, o.featureType])).toEqual([
      ['Ember Sight', ['EI']],
      ['Ash Rite', ['Ember Knight: Rites']],
    ]);
    expect(report.warnings).toEqual([
      '1 class option is for a class this app cannot convert yet (Ember Knight: Rites). It is in the Library under Optional features, but no character can pick it yet.',
    ]);
  });

  it('counts options, not lists, in the warning', () => {
    const { report } = convert(
      '<spell><name>Ash Rite</name><level>0</level><classes>Ember Knight: Rites, Ash Knight: Rites</classes></spell>',
    );
    expect(report.warnings[0]).toMatch(/^1 class option is for classes /);
  });

  it('asks about an option as an optional feature', () => {
    const { calls, check } = recorder(() => false);
    convert(
      '<spell><name>Invocation: Ember Sight</name><level>0</level><classes>Eldritch Invocations</classes></spell>',
      { fileName: FILE, isInstalled: check },
    );
    expect(calls).toEqual([['optionalfeature', 'Ember Sight', '2014']]);
  });
});

describe('classes', () => {
  const at = (line: string) => `\nSource: ${line}`;
  const knight = (name: string, line = '') => `
    <class><name>${name}</name><hd>10</hd><proficiency>Strength, Constitution</proficiency>
      <trait><name>${name}</name><text>Knights.${line}</text></trait>
      <autolevel level="1"><feature><name>Second Wind</name><text>Breathe.</text></feature></autolevel>
      <autolevel level="2"><feature><name>Action Surge</name><text>Surge.</text></feature></autolevel>
    </class>`;

  it('converts a class with its features, which the report counts', () => {
    const { json, report } = convert(knight('Ember Knight'));
    expect(list(json, 'class').map((c) => [c.name, c.source, c.classFeatures])).toEqual([
      [
        'Ember Knight',
        SOURCE,
        [`Second Wind|Ember Knight|${SOURCE}|1`, `Action Surge|Ember Knight|${SOURCE}|2`],
      ],
    ]);
    expect(list(json, 'classFeature').map((f) => [f.name, f.className, f.level])).toEqual([
      ['Second Wind', 'Ember Knight', 1],
      ['Action Surge', 'Ember Knight', 2],
    ]);
    expect(report.converted).toEqual({ class: 1, classFeature: 2 });
    expect(report.notes).toEqual([]);
  });

  it('leaves out an installed class and its features', () => {
    const { calls, check } = recorder((kind, name) => kind === 'class' && name === 'Fighter');
    const { json, report } = convert(knight('Fighter', at("Player's Handbook (2014) p. 70")), {
      fileName: FILE,
      isInstalled: check,
      hasBook: () => true,
    });
    expect(json.class).toBeUndefined();
    expect(json.classFeature).toBeUndefined();
    expect(calls).toEqual([['class', 'Fighter', '2014']]);
    expect(notesWith(report, 'installed').map((n) => [n.kind, n.name])).toEqual([
      ['class', 'Fighter'],
    ]);
  });

  it('names the official class and its features a class from a known book prints', () => {
    const { json } = convert(knight('Fighter', at("Player's Handbook (2014) p. 70")));
    expect(list(json, 'class')[0]?.printingOf).toEqual(['Fighter|PHB']);
    expect(list(json, 'classFeature').map((f) => [f.name, f.printingOf])).toEqual([
      ['Second Wind', ['Second Wind|PHB']],
      ['Action Surge', ['Action Surge|PHB']],
    ]);
  });

  it('names none on the features of a class from a book the app does not know', () => {
    const { json } = convert(knight('Ember Knight', at('Ember Codex p. 3')));
    expect(list(json, 'class')[0]?.printingOf).toBeUndefined();
    expect(list(json, 'classFeature').map((f) => f.printingOf)).toEqual([undefined, undefined]);
  });

  it('leaves out a second class of the same name and its features', () => {
    const { json, report } = convert(`${knight('Ember Knight')}${knight('Ember Knight')}`);
    expect(list(json, 'class')).toHaveLength(1);
    expect(list(json, 'classFeature')).toHaveLength(2);
    expect(notesWith(report, 'duplicate').map((n) => n.name)).toEqual(['Ember Knight']);
  });

  it('puts a spell on the list of a class the file converts, wherever the class is', () => {
    const { json } = convert(`
      ${spell('Ember Lance', '<classes>Witch (Valda), Wizard</classes>')}
      ${knight('Witch (Valda)', at('Ember Codex p. 3'))}
    `);
    expect(list(json, 'spell')[0]?.classes).toEqual({
      fromClassList: [
        { name: 'Wizard', source: 'PHB' },
        { name: 'Witch (Valda)', source: 'FCEmberCodex' },
      ],
    });
  });

  it('puts no spell on the list of a class the file names but cannot convert', () => {
    const { json } = convert(`
      ${spell('Ember Lance', '<classes>Witch (Valda), Wizard</classes>')}
      <class><name>Witch (Valda)</name><hd>banana</hd></class>
    `);
    expect(list(json, 'spell')[0]?.classes).toMatchObject({
      fromClassList: [{ name: 'Wizard', source: 'PHB' }],
    });
    expect(json.class).toBeUndefined();
  });

  it('keeps the rules class for a list naming one, whatever the file defines', () => {
    const { json } = convert(`
      ${spell('Ember Lance', '<classes>Wizard</classes>')}
      ${knight('Wizard', at('Ember Codex p. 3'))}
    `);
    expect(list(json, 'spell')[0]?.classes).toEqual({
      fromClassList: [{ name: 'Wizard', source: 'PHB' }],
    });
  });
});

describe('subclasses', () => {
  const at = (line: string) => `\nSource: ${line}`;
  const opt = ' optional="YES"';
  const f = (name: string, text = 'x', attrs = opt) =>
    `<feature${attrs}><name>${name}</name><text>${text}</text></feature>`;
  /** A class with a subclass of each name, each with one feature at 3rd level. */
  const withSubclasses = (
    name: string,
    line: string,
    subs: readonly string[],
    hd = '<hd>10</hd>',
  ) => `
    <class><name>${name}</name>${hd}
      <trait><name>${name}</name><text>Knights.${line}</text></trait>
      <autolevel level="3">${hd === '' ? '' : f('Martial Archetype', 'Choose.', '')}${subs
        .map((s) => `${f(`Martial Archetype: ${s}`)}${f(`${s} Strike (${s})`)}`)
        .join('')}</autolevel>
    </class>`;

  it('marks a subclass 2014 when its name marks it so, under a class of either edition', () => {
    const editions = (cls: string) =>
      list(
        convert(withSubclasses(cls, '', ['Ash Guard [Legacy]', 'Ash Ward'])).json,
        'subclass',
      ).map((s) => [s.name, s.edition]);
    expect(editions('Ember Knight [5.5e]')).toEqual([
      ['Ash Guard', 'classic'],
      ['Ash Ward', 'one'],
    ]);
    expect(editions('Ember Knight')).toEqual([
      ['Ash Guard', 'classic'],
      ['Ash Ward', undefined],
    ]);
  });

  it('keeps the subclasses of a kept class on it, after the class in the file', () => {
    const { json, report } = convert(withSubclasses('Ember Knight', '', ['Ash Guard']));
    expect(Object.keys(json).filter((k) => k !== '_meta')).toEqual([
      'class',
      'classFeature',
      'subclass',
      'subclassFeature',
    ]);
    expect(list(json, 'subclass').map((s) => [s.name, s.className, s.classSource])).toEqual([
      ['Ash Guard', 'Ember Knight', SOURCE],
    ]);
    expect(list(json, 'subclassFeature').map((s) => s.name)).toEqual([
      'Ash Guard',
      'Ash Guard Strike',
    ]);
    expect(report.converted).toEqual({
      class: 1,
      classFeature: 1,
      subclass: 1,
      subclassFeature: 2,
    });
    expect(report.notes).toEqual([]);
  });

  it("puts an installed class's subclasses on the installed class, leaving out the installed ones", () => {
    const { calls, check } = recorder(
      (kind, name, _edition, book) =>
        (kind === 'class' && name === 'Fighter' && (book === undefined || book === 'PHB')) ||
        (kind === 'subclass' && name === subclassKey('Champion', 'Fighter')),
    );
    const { json, report } = convert(
      withSubclasses('Fighter', at("Player's Handbook (2014) p. 70"), ['Champion', 'Ash Guard']),
      { fileName: FILE, isInstalled: check, hasBook: () => true },
    );
    expect(json.class).toBeUndefined();
    expect(list(json, 'subclass').map((s) => [s.name, s.className, s.classSource])).toEqual([
      ['Ash Guard', 'Fighter', 'PHB'],
    ]);
    expect(list(json, 'subclassFeature').map((s) => [s.name, s.className, s.classSource])).toEqual([
      ['Ash Guard', 'Fighter', 'PHB'],
      ['Ash Guard Strike', 'Fighter', 'PHB'],
    ]);
    expect(notesWith(report, 'installed').map((n) => [n.kind, n.name])).toEqual([
      ['class', 'Fighter'],
      ['subclass', 'Champion'],
    ]);
    expect(calls.filter(([kind]) => kind === 'class')).toEqual([
      ['class', 'Fighter', '2014'],
      ['class', 'Fighter', '2014', 'PHB'],
    ]);
  });

  it("keeps a subclass that has the name of another class's installed one", () => {
    const { calls, check } = recorder(
      (kind, name) => kind === 'subclass' && name === subclassKey('Champion', 'Fighter'),
    );
    const { json } = convert(withSubclasses('Ember Knight', '', ['Champion']), {
      fileName: FILE,
      isInstalled: check,
    });
    expect(list(json, 'subclass').map((s) => [s.name, s.className])).toEqual([
      ['Champion', 'Ember Knight'],
    ]);
    expect(calls.filter(([kind]) => kind === 'subclass')).toEqual([
      ['subclass', subclassKey('Champion', 'Ember Knight'), '2014'],
    ]);
  });

  it('keeps two subclasses of one name from two books apart, each with its own features', () => {
    const pick = (book: string) =>
      `${f('Martial Archetype: Ash Guard', `Guards.\nSource: ${book} p. 1`)}${f('Ash Strike (Ash Guard)', `Strikes.\nSource: ${book} p. 2`)}`;
    const { json, report } = convert(`
      <class><name>Ember Knight</name><hd>10</hd>
        <autolevel level="3">${f('Martial Archetype', 'Choose.', '')}${pick('Ember Codex')}${pick('Ash Codex')}</autolevel>
      </class>`);
    expect(list(json, 'subclass').map((s) => [s.name, s.source, s.subclassFeatures])).toEqual([
      [
        'Ash Guard',
        'FCEmberCodex',
        [
          'Ash Guard|Ember Knight|FCEmberHomebrew|Ash Guard|FCEmberCodex|3',
          'Ash Strike|Ember Knight|FCEmberHomebrew|Ash Guard|FCEmberCodex|3',
        ],
      ],
      [
        'Ash Guard',
        'FCAshCodex',
        [
          'Ash Guard|Ember Knight|FCEmberHomebrew|Ash Guard|FCAshCodex|3',
          'Ash Strike|Ember Knight|FCEmberHomebrew|Ash Guard|FCAshCodex|3',
        ],
      ],
    ]);
    expect(notesWith(report, 'duplicate')).toEqual([]);
  });

  it('says what a class entry with no hit die holds besides its subclasses', () => {
    const { json, report } = convert(`
      <class><name>Fighter</name>
        <autolevel level="3">${f('Martial Archetype: Ash Guard')}${f('Ash Strike (Ash Guard)')}${f('Extra Ember', 'x', '')}</autolevel>
      </class>`);
    expect(list(json, 'subclass').map((s) => [s.name, s.className, s.classSource])).toEqual([
      ['Ash Guard', 'Fighter', 'PHB'],
    ]);
    expect(report.notes.filter((n) => n.kind === 'class')).toEqual([
      {
        kind: 'class',
        name: 'Fighter',
        status: 'partial',
        reasons: [
          'its features in no subclass (Extra Ember) are not converted: it adds to a class of that name, and only its subclasses convert',
        ],
      },
    ]);
  });

  it('says what a class entry with no hit die holds when it has no class to add to', () => {
    const { report } = convert(`
      <class><name>Ember Knight</name>
        <autolevel level="3">${f('Ember Path: Ash Guard')}${f('Ash Strike (Ash Guard)')}${f('Extra Ember', 'x', '')}</autolevel>
      </class>`);
    expect(report.notes.map((n) => [n.kind, n.name, n.status])).toEqual([
      ['class', 'Ember Knight', 'skipped'],
      ['subclass', 'Ash Guard', 'skipped'],
    ]);
  });

  it('says a class entry with no hit die and no name has no name', () => {
    const { report } = convert(`
      <class><autolevel level="3">${f('Martial Archetype: Ash Guard')}${f('Ash Strike (Ash Guard)')}</autolevel></class>`);
    expect(report.notes).toEqual([
      { kind: 'class', name: '(no name)', status: 'skipped', reasons: ['it has no name'] },
    ]);
  });

  it('leaves out the subclasses of an installed class it cannot find a book for, and says so', () => {
    const { check } = recorder(
      (kind, name, _e, book) => kind === 'class' && name === 'Ember Knight' && book === undefined,
    );
    const { json, report } = convert(withSubclasses('Ember Knight', '', ['Ash Guard']), {
      fileName: FILE,
      isInstalled: check,
    });
    expect(json.subclass).toBeUndefined();
    expect(notesWith(report, 'skipped')).toEqual([
      {
        kind: 'subclass',
        name: 'Ash Guard',
        status: 'skipped',
        reasons: [
          'its class is in your game data, but the converter cannot tell which class it is',
        ],
      },
    ]);
  });

  it('puts them on the installed class by its own book, not one it was also printed in', () => {
    const { json } = convert(
      withSubclasses('Artificer', at('Eberron: Rising from the Last War p. 54'), ['Ash Smith']),
      {
        fileName: FILE,
        isInstalled: (kind, name) => kind === 'class' && name === 'Artificer',
        officialClass: (name, edition) =>
          name === 'Artificer' && edition === '2014'
            ? { name: 'Artificer', source: 'TCE' }
            : undefined,
        hasBook: () => true,
      },
    );
    expect(list(json, 'subclass').map((s) => [s.name, s.className, s.classSource])).toEqual([
      ['Ash Smith', 'Artificer', 'TCE'],
    ]);
  });

  it('keeps a subclass a book offers to two classes on each', () => {
    const { json, report } = convert(
      `${withSubclasses('Ember Knight', '', ['Mage of Ash'])}${withSubclasses('Ash Bard', '', ['Mage of Ash'])}`,
    );
    expect(list(json, 'subclass').map((s) => [s.name, s.className])).toEqual([
      ['Mage of Ash', 'Ember Knight'],
      ['Mage of Ash', 'Ash Bard'],
    ]);
    expect(notesWith(report, 'duplicate')).toEqual([]);
  });

  it("keeps a repeated class entry's subclasses, as Fight Club merges entries of one name", () => {
    const { json, report } = convert(
      `${withSubclasses('Ember Knight', '', ['Ash Guard'])}${withSubclasses('Ember Knight', '', ['Ash Guard', 'Cinder Blade'])}`,
    );
    expect(list(json, 'subclass').map((s) => s.name)).toEqual(['Ash Guard', 'Cinder Blade']);
    expect(notesWith(report, 'duplicate').map((n) => [n.kind, n.name])).toEqual([
      ['class', 'Ember Knight'],
      ['subclass', 'Ash Guard'],
    ]);
  });

  describe('a class entry with no hit die', () => {
    it('adds its subclasses to the class of its name in the file, before or after it', () => {
      const { json } = convert(
        `${withSubclasses('Ember Knight', '', ['Cinder Blade'], '')}${withSubclasses('Ember Knight', '', ['Ash Guard'])}`,
      );
      expect(list(json, 'subclass').map((s) => [s.name, s.className, s.classSource])).toEqual([
        ['Ash Guard', 'Ember Knight', SOURCE],
        ['Cinder Blade', 'Ember Knight', SOURCE],
      ]);
    });

    it('adds them to the rules class of its name when the file has none', () => {
      const { json } = convert(withSubclasses('Fighter', '', ['Ash Guard'], ''));
      expect(list(json, 'subclass').map((s) => [s.name, s.className, s.classSource])).toEqual([
        ['Ash Guard', 'Fighter', 'PHB'],
      ]);
    });

    it('adds them to the installed class of its name', () => {
      const { check } = recorder(
        (kind, name, _e, book) => kind === 'class' && name === 'Fighter' && book === 'XPHB',
      );
      const { json } = convert(withSubclasses('Fighter [5.5e]', '', ['Ash Guard'], ''), {
        fileName: FILE,
        isInstalled: check,
      });
      expect(list(json, 'subclass').map((s) => [s.name, s.className, s.classSource])).toEqual([
        ['Ash Guard', 'Fighter', 'XPHB'],
      ]);
    });

    it('leaves out the subclasses of a class neither the file nor the rules have', () => {
      const { json, report } = convert(withSubclasses('Ember Knight', '', ['Ash Guard'], ''));
      expect(json.subclass).toBeUndefined();
      expect(notesWith(report, 'skipped').map((n) => [n.kind, n.name, n.reasons])).toEqual([
        [
          'subclass',
          'Ash Guard',
          [
            'it adds to a class this file does not have and your game data has no class of that name',
          ],
        ],
      ]);
    });
  });
});

describe('installed spells on a homebrew class list', () => {
  const INSTALLED: Record<string, string> = {
    'fire bolt': 'fire bolt|phb',
    shield: 'shield|phb',
    alarm: 'alarm|phb',
  };
  const opts: ConvertOptions = {
    fileName: FILE,
    isInstalled: (kind, name) => kind === 'spell' && INSTALLED[name.toLowerCase()] !== undefined,
    installedSpellId: (name) => INSTALLED[name.toLowerCase()],
  };
  const f = (name: string, text = 'x', attrs = ' optional="YES"') =>
    `<feature${attrs}><name>${name}</name><text>${text}</text></feature>`;
  const knight = `
    <class><name>Ember Knight</name><hd>10</hd>
      <trait><name>Ember Knight</name><text>Knights.</text></trait>
      <autolevel level="3">${f('Martial Archetype', 'Choose.', '')}${f('Martial Archetype: Ash Guard')}${f('Ash Strike (Ash Guard)')}</autolevel>
    </class>`;
  const spells = [
    spell('Fire Bolt', '<classes>Wizard, Ember Knight</classes>'),
    // A stub's lists join the full spell's, which is left out as installed.
    '<spell><name>Fire Bolt</name><classes>Ember Knight (Ash Guard)</classes></spell>',
    spell('Shield*', '<classes>Ember Knight (Ash Guard)</classes>'),
    spell('Alarm (Ritual Only)', '<classes>Ember Knight</classes>'),
    spell('Ember Lance', '<classes>Ember Knight</classes>'),
  ];
  const lists = (json: Record<string, unknown>) => ({
    classSpells: list(json, 'class')[0]?.classSpells,
    subclassSpells: list(json, 'subclass')[0]?.subclassSpells,
  });

  it('lists the installed spells the file puts on it, whatever comes first in the file', () => {
    const orders = [
      [knight, ...spells],
      [...spells.slice(0, 2), knight, ...spells.slice(2)],
      [...spells, knight],
    ];
    for (const order of orders) {
      const { json } = convert(order.join(''), opts);
      expect(lists(json)).toEqual({
        classSpells: ['fire bolt|phb', 'alarm|phb'],
        subclassSpells: ['fire bolt|phb', 'shield|phb'],
      });
      // A homebrew spell carries its own list, as before.
      expect(list(json, 'spell').map((s) => [s.name, s.classes])).toEqual([
        ['Ember Lance', { fromClassList: [{ name: 'Ember Knight', source: SOURCE }] }],
      ]);
    }
  });

  it('lists the installed spell a stub adds the class to, where the file lacks the spell', () => {
    const stubs = [
      '<spell><name>Fire Bolt</name><classes>Ember Knight, Ember Knight (Ash Guard)</classes></spell>',
      '<spell><name>Ember Spark</name><classes>Ember Knight</classes></spell>',
    ];
    for (const order of [
      [knight, ...stubs],
      [...stubs, knight],
    ]) {
      const { json, report } = convert(order.join(''), opts);
      expect(lists(json)).toEqual({
        classSpells: ['fire bolt|phb'],
        subclassSpells: ['fire bolt|phb'],
      });
      // The stub of a spell the data lacks still adds to nothing.
      expect(report.warnings).toContain(
        '1 spell entry left out: it only adds class lists to spells this file does not include.',
      );
    }
    const { isInstalled } = opts;
    const { report } = convert([knight, ...stubs].join(''), {
      fileName: FILE,
      ...(isInstalled === undefined ? {} : { isInstalled }),
    });
    expect(report.warnings).toContain(
      '2 spell entries left out: they only add class lists to spells this file does not include.',
    );
  });

  it('lists nothing without the ids of the installed spells', () => {
    const { isInstalled } = opts;
    const { json } = convert([knight, ...spells].join(''), {
      fileName: FILE,
      ...(isInstalled === undefined ? {} : { isInstalled }),
    });
    expect(lists(json)).toEqual({ classSpells: undefined, subclassSpells: undefined });
  });

  it('puts an installed class’s subclass list on its homebrew subclass, and nothing on the class', () => {
    const fighter = `
      <class><name>Fighter</name><hd>10</hd>
        <trait><name>Fighter</name><text>Fighters.</text></trait>
        <autolevel level="3">${f('Martial Archetype', 'Choose.', '')}${f('Martial Archetype: Ash Guard')}${f('Ash Strike (Ash Guard)')}</autolevel>
      </class>`;
    const { json } = convert(
      `${spell('Shield', '<classes>Wizard, Fighter (Ash Guard)</classes>')}${fighter}`,
      {
        fileName: FILE,
        isInstalled: (kind, name) =>
          (kind === 'class' && name === 'Fighter') || (kind === 'spell' && name === 'Shield'),
        installedSpellId: (name) => (name === 'Shield' ? 'shield|phb' : undefined),
      },
    );
    expect(json.class).toBeUndefined();
    expect(list(json, 'subclass').map((s) => [s.name, s.className, s.subclassSpells])).toEqual([
      ['Ash Guard', 'Fighter', ['shield|phb']],
    ]);
  });

  it('lists nothing on a printing of an official subclass', () => {
    const fighter = `
      <class><name>Fighter</name><hd>10</hd>
        <trait><name>Fighter</name><text>Fighters.\nSource: Player's Handbook (2014) p. 70</text></trait>
        <autolevel level="3">${f('Martial Archetype', 'Choose.', '')}${f('Martial Archetype: Ash Guard')}${f('Ash Strike (Ash Guard)')}</autolevel>
      </class>`;
    const { json } = convert(
      `${spell('Shield', '<classes>Fighter (Ash Guard)</classes>')}${fighter}`,
      {
        fileName: FILE,
        hasBook: () => true,
        isInstalled: (kind, name) =>
          (kind === 'class' && name === 'Fighter') || (kind === 'spell' && name === 'Shield'),
        installedSpellId: () => 'shield|phb',
      },
    );
    expect(list(json, 'subclass').map((s) => [s.name, s.printingOf, s.subclassSpells])).toEqual([
      ['Ash Guard', ['Ash Guard|PHB'], undefined],
    ]);
  });

  it('lists nothing on a class the file names that is left out as installed', () => {
    const { json } = convert(`${spell('Shield', '<classes>Ember Knight</classes>')}${knight}`, {
      fileName: FILE,
      isInstalled: (kind, name) =>
        (kind === 'class' && name === 'Ember Knight') || (kind === 'spell' && name === 'Shield'),
      installedSpellId: () => 'shield|phb',
    });
    expect(json.class).toBeUndefined();
    expect(JSON.stringify(json)).not.toContain('classSpells');
  });
});

describe('spell names checked against the file and the installed data', () => {
  const RACE = `<race><name>Emberkin</name><size>M</size><speed>30</speed>
    <trait><name>Ember Magic</name><text>You know the produce flames cantrip. When you reach 3rd level, you can cast the zorblax spell once with this trait and regain the ability to do so when you finish a long rest. Charisma is your spellcasting ability for these spells.</text></trait></race>`;
  const spellsOf = (opts: ConvertOptions) => {
    const { json, report } = convert(RACE, opts);
    const [race] = list(json, 'race');
    return { spells: race?.additionalSpells, notes: report.notes.map((n) => n.reasons) };
  };

  it('grants a name as the installed data has it, and none the file and the data lack', () => {
    const { check } = recorder((kind, name) => kind === 'spell' && name === 'produce flame');
    expect(spellsOf({ fileName: FILE, isInstalled: check })).toEqual({
      spells: [{ ability: 'cha', known: { 1: ['produce flame#c'] } }],
      notes: [['some of its spells are kept as text']],
    });
  });

  it('keeps every name when the installed data is not asked', () => {
    expect(spellsOf({ fileName: FILE }).spells).toEqual([
      {
        ability: 'cha',
        known: { 1: ['produce flames#c'] },
        innate: { 3: { daily: { 1: ['zorblax'] } } },
      },
    ]);
  });

  it('keeps a name the data lacks when the data lacks a book that prints spells', () => {
    const { check } = recorder((kind, name) => kind === 'spell' && name === 'produce flame');
    expect(
      spellsOf({ fileName: FILE, isInstalled: check, hasBook: (code) => code !== 'xge' }),
    ).toEqual({
      spells: [
        {
          ability: 'cha',
          known: { 1: ['produce flame#c'] },
          innate: { 3: { daily: { 1: ['zorblax'] } } },
        },
      ],
      notes: [],
    });
  });

  it("grants the file's own spell however its quotes are written", () => {
    const race = (quote: string) =>
      convert(
        `${spell(`Zed${quote}s Ward`, '<classes>Wizard</classes><text>A ward.</text>')}
        <race><name>Emberkin</name><size>M</size><speed>30</speed>
        <trait><name>Ward</name><text>You can cast the Zed${quote}s Ward spell once with this trait and regain the ability to do so when you finish a long rest. Charisma is your spellcasting ability for this spell.</text></trait></race>`,
        { fileName: FILE, isInstalled: () => false },
      );
    for (const quote of ["'", '’']) {
      const { json, report } = race(quote);
      expect(list(json, 'race')[0]?.additionalSpells).toEqual([
        { ability: 'cha', innate: { 1: { daily: { 1: ["zed's ward"] } } } },
      ]);
      expect(report.notes).toEqual([]);
    }
  });
});

describe('a race read from its words, on a sheet', () => {
  it("offers a race's pick of two scores and its pick of three languages", () => {
    const { json } = convert(
      `<race><name>Erina, Spiritfarer</name><size>S</size><speed>25</speed><ability>Wis 2</ability>
        <trait><name>Ability Score Increase</name><text>Your Wisdom score increases by 2, and you can choose to increase either your Dexterity or Charisma score by 1.</text></trait>
        <trait><name>Languages</name><text>You can speak Erina and Umbral and either Common, Elvish, or Sylvan.</text></trait></race>`,
    );
    const reg = normalizeDataset(new Map());
    mergeHomebrew(reg, new Map([['ember', json]]));
    const [race] = list(json, 'race');
    const doc = newCharacterDoc('e', 'E', 'v2.41.0');
    doc.race = { name: String(race?.name), source: String(race?.source) };
    const open = deriveSheet(doc, engineContextFor(reg));
    const ability = open.pending.find((p) => p.kind === 'ability');
    const language = open.pending.find((p) => p.kind === 'language');
    expect(ability?.options.map((o) => o.id)).toEqual(['dex', 'cha']);
    expect(language?.options.map((o) => o.id).sort()).toEqual(['common', 'elvish', 'sylvan']);
    doc.choices = { [String(ability?.id)]: ['cha'], [String(language?.id)]: ['elvish'] };
    const sheet = deriveSheet(doc, engineContextFor(reg));
    // Every score starts the same: the tag's Wisdom +2 and the Charisma picked.
    const over = (k: 'wis' | 'cha' | 'dex') => sheet.abilities[k].value - sheet.abilities.str.value;
    expect([over('wis'), over('cha'), over('dex')]).toEqual([2, 1, 0]);
    expect(sheet.languages.map((l) => l.toLowerCase()).sort()).toEqual([
      'elvish',
      'erina',
      'umbral',
    ]);
  });
  it("raises the score a race's pick names by the pick's amount", () => {
    const { json } = convert(
      `<race><name>Gnoll</name><size>M</size><speed>30</speed><ability>Con 1</ability>
        <trait><name>Ability Score Increase</name><text>Your Constitution score increases by 1. In addition, either your Strength or Dexterity score increases by 2.</text></trait></race>`,
    );
    const reg = normalizeDataset(new Map());
    mergeHomebrew(reg, new Map([['ember', json]]));
    const [race] = list(json, 'race');
    const doc = newCharacterDoc('e', 'E', 'v2.41.0');
    doc.race = { name: String(race?.name), source: String(race?.source) };
    const pick = deriveSheet(doc, engineContextFor(reg)).pending.find((p) => p.kind === 'ability');
    expect(pick?.options.map((o) => o.id)).toEqual(['str', 'dex']);
    doc.choices = { [String(pick?.id)]: ['str'] };
    const sheet = deriveSheet(doc, engineContextFor(reg));
    const over = (k: 'str' | 'dex' | 'con') => sheet.abilities[k].value - sheet.abilities.wis.value;
    expect([over('str'), over('dex'), over('con')]).toEqual([2, 0, 1]);
  });
});

describe('official subrace deduplication and book cleanup', () => {
  const reg = normalizeDataset(
    new Map([
      [
        'races.json',
        {
          race: [
            { name: 'Elf', source: 'PHB' },
            { name: 'Dwarf', source: 'PHB' },
            { name: 'Half-Elf', source: 'PHB' },
            { name: 'Tiefling', source: 'PHB' },
            { name: 'Changeling', source: 'EFA', edition: 'one' },
            { name: 'Elf', source: 'XPHB', edition: 'one' },
            {
              name: 'Elf; High Elf Lineage',
              source: 'XPHB',
              edition: 'one',
              _versionOf: 'elf|xphb',
            },
          ],
          subrace: [
            { name: 'Drow', source: 'PHB', raceName: 'Elf', raceSource: 'PHB' },
            { name: 'Hill', source: 'PHB', raceName: 'Dwarf', raceSource: 'PHB' },
            { name: 'Asmodeus', source: 'MTF', raceName: 'Tiefling', raceSource: 'PHB' },
            {
              name: 'Variant; Moon Elf or Sun Elf Descent',
              source: 'SCAG',
              raceName: 'Half-Elf',
              raceSource: 'PHB',
            },
            {
              name: 'Variant; Drow Descent',
              source: 'SCAG',
              raceName: 'Half-Elf',
              raceSource: 'PHB',
            },
          ],
        },
      ],
      [
        'spells/spells-ftd.json',
        { spell: [{ name: 'Ashardalon Stride', source: 'FTD', level: 3 }] },
      ],
    ]),
  );
  const checks = officialChecks(officialKeys(reg));

  const raceXml = (name: string, source: string) =>
    `<race><name>${name}</name><size>M</size><speed>30</speed><trait><name>Trait</name><text>Text.\nSource: ${source}</text></trait></race>`;

  it('deduplicates official comma/slash/ancestry subraces while keeping homebrew and UA subraces', () => {
    const body = [
      raceXml('Elf, Dark', "Player's Handbook p. 24"),
      raceXml('Elf, Drow / Dark', "Player's Handbook (2014) p. 24"),
      raceXml('Dwarf, Hill', "Player's Handbook p. 20"),
      raceXml('Half-Elf, High Elf Ancestry', "Sword Coast Adventurer's Guide p. 116"),
      raceXml('Half-Elf, Dark Elf Ancestry', "Sword Coast Adventurer's Guide p. 116"),
      raceXml('Tiefling of Asmodeus', "Player's Handbook p. 43"),
      raceXml('Elf, High [5.5e]', "Player's Handbook (2024) p. 190"),
      raceXml('Changeling, Eberron [5.5e]', 'Eberron: Forge of the Artificer p. 34'),
      // Genuine homebrew and UA subraces must remain kept.
      raceXml('Elf, Obojima', 'Obojima: Tales from the Tall Grass p. 12'),
      raceXml('Elf, Revenant', "Player's Handbook (2014) p. 23"),
      raceXml('Tiefling, Abyssal', "Player's Handbook (2014) p. 43"),
    ].join('');

    const { json, report } = convert(body, { fileName: FILE, ...checks });
    expect(list(json, 'race').map((r) => r.name)).toEqual([
      'Elf, Obojima',
      'Elf, Revenant',
      'Tiefling, Abyssal',
    ]);
    expect(notesWith(report, 'installed').map((n) => n.name)).toEqual([
      'Elf, Dark',
      'Elf, Drow / Dark',
      'Dwarf, Hill',
      'Half-Elf, High Elf Ancestry',
      'Half-Elf, Dark Elf Ancestry',
      'Tiefling of Asmodeus',
      'Elf, High',
      'Changeling, Eberron',
    ]);
  });

  it('unifies punctuation-split long homebrew titles and resolves dangling page citations', () => {
    const body = [
      spell(
        'Ashardalon Stride',
        "<classes>Wizard</classes><text>Run.\nSource: Fizban's Treasury of Dragons p.</text>",
      ),
      spell(
        'Ember Bolt',
        "<classes>Sorcerer</classes><text>Zap.\nSource: LaserLlama's Sorcerous Origins - Metamagics &amp; Origin Spells v2.0.0 p. 3 (Homebrew)</text>",
      ),
      spell(
        'Ember Wave',
        "<classes>Sorcerer</classes><text>Wave.\nSource: LaserLlama's Sorcerous Origins, Metamagics &amp; Origin Spells v2.0.0 p. 4 (Homebrew)</text>",
      ),
    ].join('');

    const { json, report } = convert(body, { fileName: FILE, ...checks });
    expect(notesWith(report, 'installed').map((n) => n.name)).toEqual(['Ashardalon Stride']);
    const spells = list(json, 'spell');
    expect(spells.map((s) => s.name)).toEqual(['Ember Bolt', 'Ember Wave']);
    expect(spells[0]?.source).toBe(spells[1]?.source);
    expect((json._meta as { sources: unknown[] }).sources).toHaveLength(1);
  });
});

describe('copies per choice of a feat, merged', () => {
  const mod = (category: string, text: string) =>
    `<modifier category="${category}">${text}</modifier>`;
  const ABILITIES = ['Strength', 'Dexterity', 'Constitution', 'Intelligence', 'Wisdom', 'Charisma'];

  it("makes a saving throw in each copy's ability a pick, read on a sheet", () => {
    const copy = (ability: string) => `<feat><name>Ember Resolve (${ability})</name>
      <proficiency>${ability}</proficiency>
      <text>Ability Score Increase. Increase your ${ability} score by 1, to a maximum of 20.</text>
      <text>Saving Throw Proficiency. You gain saving throw proficiency with ${ability}.</text>
      ${mod('ability score', `${ability.toLowerCase()} +1`)}</feat>`;
    const { json, report } = convert(ABILITIES.map(copy).join(''));
    const [merged] = list(json, 'feat');
    expect(list(json, 'feat')).toHaveLength(1);
    expect(merged?.name).toBe('Ember Resolve');
    const from = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
    expect(merged?.ability).toEqual([{ choose: { from } }]);
    expect(merged?.castGuidance).toEqual({
      v: 1,
      effects: [
        {
          kind: 'pick',
          id: 'save',
          ask: 'save',
          from,
          gives: [{ kind: 'saveProf', ability: '{pick}' }],
        },
      ],
    });
    const read = readMechanics(merged?.castGuidance);
    expect(read.problems).toEqual([]);
    // The text names the choice: a list where it raises a score, "the chosen
    // ability" where it gives the save.
    expect(merged?.entries).toEqual([
      {
        type: 'entries',
        name: 'Ability Score Increase',
        entries: [
          'Increase your Strength, Dexterity, Constitution, Intelligence, Wisdom, or Charisma score by 1, to a maximum of 20.',
        ],
      },
      {
        type: 'entries',
        name: 'Saving Throw Proficiency',
        entries: ['You gain saving throw proficiency with the chosen ability.'],
      },
    ]);
    expect(notesWith(report, 'partial')).toEqual([]);
    expect(notesWith(report, 'duplicate')).toHaveLength(5);

    const reg = normalizeDataset(new Map());
    mergeHomebrew(reg, new Map([['ember', json]]));
    const doc = newCharacterDoc('e', 'E', 'v2.41.0');
    doc.feats = [{ ref: { name: 'Ember Resolve', source: SOURCE }, instanceId: 'r1' }];
    const open = deriveSheet(doc, engineContextFor(reg));
    const pick = open.pending.find((p) => p.label.includes('saving throw'));
    expect(pick?.options.map((o) => o.id)).toEqual(from);
    if (pick === undefined) throw new Error('no save pick');
    doc.choices = { [pick.id]: ['con'] };
    const sheet = deriveSheet(doc, engineContextFor(reg));
    expect(sheet.saves.con.prof).toBe(true);
    expect(sheet.saves.str.prof).toBe(false);
  });

  it("names the choice in text that differs only by each copy's ability", () => {
    const copy = (ability: string) =>
      `<feat><name>Ember Grip (${ability})</name><text>Increase your ${ability} score by 1. Your ${ability.toLowerCase()} grip is firm, using your ${ability} modifier.</text>${mod('ability score', `${ability.toLowerCase()} +1`)}</feat>`;
    const { json, report } = convert(['Strength', 'Dexterity', 'Constitution'].map(copy).join(''));
    expect(list(json, 'feat')[0]?.entries).toEqual([
      'Increase your Strength, Dexterity, or Constitution score by 1. Your strength, dexterity, or constitution grip is firm, using your Strength, Dexterity, or Constitution modifier.',
    ]);
    expect(report.notes.flatMap((n) => n.reasons)).not.toContain(
      'the copies per choice differ in text; the first is kept',
    );
    // Two abilities read "A or B", in the order a sentence lists them.
    const two = convert(['Dexterity', 'Strength'].map(copy).join(''));
    expect(String(list(two.json, 'feat')[0]?.entries)).toContain(
      'Increase your Strength or Dexterity score by 1.',
    );
  });

  it('names the choice where every copy offers it and is named for one of its abilities', () => {
    const copy = (ability: string) =>
      `<feat><name>Ember Gem (${ability})</name><text>Increase your Intelligence, Wisdom, or Charisma score by 1.</text><text>The DC equals 8 + your proficiency bonus + ${ability}.</text>${mod('ability score', `${ability.toLowerCase()} +1`)}</feat>`;
    const { json, report } = convert(['Intelligence', 'Wisdom', 'Charisma'].map(copy).join(''));
    const [merged] = list(json, 'feat');
    expect(merged?.ability).toEqual([{ choose: { from: ['int', 'wis', 'cha'] } }]);
    expect(merged?.entries).toEqual([
      'Increase your Intelligence, Wisdom, or Charisma score by 1.',
      'The DC equals 8 + your proficiency bonus + Intelligence, Wisdom, or Charisma.',
    ]);
    expect(notesWith(report, 'partial')).toEqual([]);
  });

  it('still says when the copies differ in more than their ability', () => {
    const { json, report } = convert(
      `<feat><name>Ember Grip (Strength)</name><text>Increase your Strength score by 1. Hold fast.</text>${mod('ability score', 'strength +1')}</feat>` +
        `<feat><name>Ember Grip (Dexterity)</name><text>Increase your Dexterity score by 1. Let go.</text>${mod('ability score', 'dexterity +1')}</feat>`,
    );
    expect(list(json, 'feat')[0]?.entries).toEqual([
      'Increase your Strength score by 1. Hold fast.',
    ]);
    expect(report.notes.find((n) => n.name === 'Ember Grip')?.reasons).toEqual([
      'the copies per choice differ in text; the first is kept',
    ]);
    // A copy whose text names another copy's ability is not its own choice.
    const swapped = convert(
      `<feat><name>Ember Grip (Strength)</name><text>Increase your Dexterity score by 1.</text>${mod('ability score', 'strength +1')}</feat>` +
        `<feat><name>Ember Grip (Dexterity)</name><text>Increase your Strength score by 1.</text>${mod('ability score', 'dexterity +1')}</feat>`,
    );
    expect(swapped.report.notes.find((n) => n.name === 'Ember Grip')?.reasons).toEqual([
      'the copies per choice differ in text; the first is kept',
    ]);
  });

  it('makes a skill per copy a choice of skill', () => {
    const copy = (skill: string) =>
      `<feat><name>Ember Boon (${skill})</name><proficiency>${skill}</proficiency><text>You gain proficiency in one skill of your choice: Deception or Persuasion.</text></feat>`;
    const { json, report } = convert(`${copy('Deception')}${copy('Persuasion')}`);
    expect(list(json, 'feat').map((f) => [f.name, f.skillProficiencies])).toEqual([
      ['Ember Boon', [{ choose: { from: ['deception', 'persuasion'] } }]],
    ]);
    expect(notesWith(report, 'partial')).toEqual([]);
  });

  it("keeps the effects every copy has, and says what only some copies' tags give", () => {
    const copy = (ability: string, extra: string) =>
      `<feat><name>Ember Dash (${ability})</name><text>Your speed increases by 10 feet. You gain a +1 bonus to initiative.</text>${mod('ability score', `${ability.toLowerCase()} +1`)}${mod('bonus', 'speed +10')}${extra}</feat>`;
    const { json, report } = convert(
      `${copy('Dexterity', mod('bonus', 'initiative +1'))}${copy('Constitution', '')}`,
    );
    const [merged] = list(json, 'feat');
    expect(merged?.castGuidance).toEqual({
      v: 1,
      effects: [{ kind: 'speedBonus', amount: 10 }],
      drop: [{ kind: 'speedBonus' }],
    });
    expect(readMechanics(merged?.castGuidance).problems).toEqual([]);
    expect(report.notes.find((n) => n.name === 'Ember Dash')?.reasons).toEqual([
      'what differs per choice (Dexterity, Constitution) is kept as text',
    ]);
  });

  it('leaves out the copies for one already proficient beside their plain copies', () => {
    const text =
      'Increase your Strength or Dexterity score by 1. Increase your walking speed by 5 feet. You gain proficiency in the Acrobatics or Athletics skill (your choice). If you are already proficient in the skill, your proficiency bonus is doubled for any check you make with it.';
    const copy = (ability: string, skill: string, proficient: boolean) =>
      `<feat><name>Ember Squat (${ability} + ${skill}${proficient ? ' (Proficient)' : ''})</name>${
        proficient ? '' : `<proficiency>${skill}</proficiency>`
      }<text>${text}</text>${mod('ability score', `${ability.toLowerCase()} +1`)}${mod('bonus', 'speed +5')}${
        proficient ? mod('skill', `${skill.toLowerCase()} +%0`) : ''
      }</feat>`;
    const copies = ['Strength', 'Dexterity'].flatMap((a) =>
      ['Acrobatics', 'Athletics'].flatMap((s) => [copy(a, s, true), copy(a, s, false)]),
    );
    const { json, report } = convert(copies.join(''));
    expect(list(json, 'feat')).toHaveLength(1);
    const [merged] = list(json, 'feat');
    expect(merged?.name).toBe('Ember Squat');
    expect(merged?.ability).toEqual([{ choose: { from: ['str', 'dex'] } }]);
    expect(merged?.skillProficiencies).toEqual([{ choose: { from: ['acrobatics', 'athletics'] } }]);
    expect(merged?.expertise).toBeUndefined();
    expect(merged?.castGuidance).toEqual({
      v: 1,
      effects: [{ kind: 'speedBonus', amount: 5 }],
      drop: [{ kind: 'speedBonus' }],
    });
    expect(notesWith(report, 'partial')).toEqual([]);
    const why = (n: { reasons: string[] }) => n.reasons[0];
    expect(notesWith(report, 'duplicate').map(why).sort()).toEqual([
      'a copy per choice of a feat for a character already proficient, which the feat with the choice covers in its text',
      'a copy per choice of a feat for a character already proficient, which the feat with the choice covers in its text',
      'a copy per choice of a feat for a character already proficient, which the feat with the choice covers in its text',
      'a copy per choice of a feat for a character already proficient, which the feat with the choice covers in its text',
      'a copy per choice of a feat, and the copies are one feat with the choice here',
      'a copy per choice of a feat, and the copies are one feat with the choice here',
      'a copy per choice of a feat, and the copies are one feat with the choice here',
    ]);
  });

  it('lists the choice after "in" or "with" where a noun follows', () => {
    const copy = (ability: string) =>
      `<feat><name>Ember Ward (${ability})</name><text>Increase your ${ability} score by 1. You gain proficiency in ${ability} saving throws.</text>${mod('ability score', `${ability.toLowerCase()} +1`)}</feat>`;
    const { json } = convert(['Strength', 'Dexterity'].map(copy).join(''));
    expect(list(json, 'feat')[0]?.entries).toEqual([
      'Increase your Strength or Dexterity score by 1. You gain proficiency in Strength or Dexterity saving throws.',
    ]);
  });

  it('leaves out of what it inherits only the kinds whose effects it keeps', () => {
    const copy = (ability: string, speed: number) =>
      `<feat><name>Ember Rush (${ability})</name><text>Your speed increases by ${speed} feet.</text>${mod('ability score', `${ability.toLowerCase()} +1`)}${mod('bonus', `speed +${speed}`)}</feat>`;
    const { json, report } = convert(`${copy('Strength', 5)}${copy('Dexterity', 10)}`);
    expect(list(json, 'feat')[0]?.castGuidance).toBeUndefined();
    expect(report.notes.find((n) => n.name === 'Ember Rush')?.reasons).toContain(
      'what differs per choice (Strength, Dexterity) is kept as text',
    );
  });

  it('keeps an ability choice its tags and its words disagree on as text', () => {
    const copy = (ability: string) =>
      `<feat><name>Ember Bulwark (${ability})</name><text>Increase your Constitution or Charisma score by 1.</text>${mod('ability score', `${ability.toLowerCase()} +1`)}</feat>`;
    const { json, report } = convert(['Intelligence', 'Charisma'].map(copy).join(''));
    expect(list(json, 'feat')[0]?.ability).toBeUndefined();
    expect(report.notes.find((n) => n.name === 'Ember Bulwark')?.reasons).toEqual([
      'its ability choice is kept as text',
    ]);
  });
});
