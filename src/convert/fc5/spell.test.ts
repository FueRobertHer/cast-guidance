import { describe, expect, it } from 'vitest';
import { parseXml } from '../xml';
import { fc5Context } from './compendium';
import { extraClassKey, type Fc5Context, type Fc5Result } from './context';
import {
  convertSpell,
  parseComponents,
  parseDuration,
  parseRange,
  parseTime,
  readClasses,
} from './spell';

const ctx: Fc5Context = fc5Context('test.xml');

function done(result: Fc5Result) {
  if ('skip' in result) throw new Error(`skipped: ${result.skip}`);
  return result;
}

function spell(body: string, context: Fc5Context = ctx) {
  return done(convertSpell(parseXml(`<spell>${body}</spell>`), context));
}

/** The fields every clean spell needs, so a test names only what it is about. */
const BASE =
  '<level>1</level><school>EV</school><time>1 action</time><range>60 feet</range><duration>Instantaneous</duration>';

function rolls(description: string, levels: [number, string][]): string {
  return levels
    .map(([level, dice]) => `<roll description="${description}" level="${level}">${dice}</roll>`)
    .join('');
}

describe('parseTime', () => {
  it('reads a count and a unit', () => {
    expect(parseTime('1 action')).toEqual([{ number: 1, unit: 'action' }]);
    expect(parseTime('10 minutes')).toEqual([{ number: 10, unit: 'minute' }]);
    expect(parseTime('Bonus Action')).toEqual([{ number: 1, unit: 'bonus' }]);
  });

  it('keeps a reaction trigger as its condition', () => {
    expect(parseTime('1 reaction, which you take when you or an ally is struck')).toEqual([
      { number: 1, unit: 'reaction', condition: 'which you take when you or an ally is struck' },
    ]);
  });

  it('reads two alternative times', () => {
    expect(parseTime('1 action or 8 hours')).toEqual([
      { number: 1, unit: 'action' },
      { number: 8, unit: 'hour' },
    ]);
  });

  it('reads "1 bonus", a file’s short form of a bonus action', () => {
    expect(parseTime('1 bonus')).toEqual([{ number: 1, unit: 'bonus' }]);
    expect(parseTime('1 bonus action')).toEqual([{ number: 1, unit: 'bonus' }]);
    expect(parseTime('1 bonus or 1 reaction')).toEqual([
      { number: 1, unit: 'bonus' },
      { number: 1, unit: 'reaction' },
    ]);
  });

  it('gives up on anything else', () => {
    expect(parseTime('When the moon rises')).toBeUndefined();
    expect(parseTime('')).toBeUndefined();
    // Riders and long times the data has no unit for stay as text.
    for (const raw of ['On hit', '1 attack', 'part of the Attack action', '1 week', '10 days']) {
      expect(parseTime(raw)).toBeUndefined();
    }
  });
});

describe('parseRange', () => {
  it('reads a distance in feet or miles', () => {
    expect(parseRange('90 feet')).toEqual({
      type: 'point',
      distance: { type: 'feet', amount: 90 },
    });
    expect(parseRange('1 mile')).toEqual({ type: 'point', distance: { type: 'miles', amount: 1 } });
  });

  it('reads the named ranges', () => {
    expect(parseRange('Self')).toEqual({ type: 'point', distance: { type: 'self' } });
    expect(parseRange('Touch')).toEqual({ type: 'point', distance: { type: 'touch' } });
    expect(parseRange('Sight')).toEqual({ type: 'point', distance: { type: 'sight' } });
    expect(parseRange('Unlimited')).toEqual({ type: 'point', distance: { type: 'unlimited' } });
    expect(parseRange('Special')).toEqual({ type: 'special' });
  });

  it('reads an area centered on the caster', () => {
    expect(parseRange('Self (15-foot cone)')).toEqual({
      type: 'cone',
      distance: { type: 'feet', amount: 15 },
    });
    expect(parseRange('Self (10-foot-radius sphere)')).toEqual({
      type: 'sphere',
      distance: { type: 'feet', amount: 10 },
    });
    expect(parseRange('Self (1-mile radius)')).toEqual({
      type: 'radius',
      distance: { type: 'miles', amount: 1 },
    });
  });

  it('reads the reach of a spell with an area, and leaves the area to its text', () => {
    for (const [raw, amount] of [
      ['90 feet (20-foot-radius sphere)', 90],
      ['120 feet (60-foot cube)', 120],
      ['60 feet (10-foot radius)', 60],
      ['90 feet (20-foot-radius, 60-foot-tall cylinder)', 90],
      ['150 feet (ten 10-foot cubes)', 150],
      ['30 feet (90-foot line)', 30],
      ['60 feet (from the targeted creature)', 60],
    ] as const) {
      expect(parseRange(raw)).toEqual({ type: 'point', distance: { type: 'feet', amount } });
    }
  });

  it('reads an area around the caster that gives a height or a width too', () => {
    expect(parseRange('Self (15-foot radius, 15 feet high)')).toEqual({
      type: 'radius',
      distance: { type: 'feet', amount: 15 },
    });
    expect(parseRange('Self (5-foot-radius, 10-foot-high cylinder)')).toEqual({
      type: 'cylinder',
      distance: { type: 'feet', amount: 5 },
    });
    expect(parseRange('Self (10-foot-radius, 5-foot-wide ring)')).toEqual({
      type: 'radius',
      distance: { type: 'feet', amount: 10 },
    });
    expect(parseRange('Self (10 feet)')).toEqual({
      type: 'radius',
      distance: { type: 'feet', amount: 10 },
    });
  });

  it('reads a bare area, and an area whose bracket is never closed, as around the caster', () => {
    expect(parseRange('15-foot cone')).toEqual({
      type: 'cone',
      distance: { type: 'feet', amount: 15 },
    });
    expect(parseRange('30-foot line')).toEqual({
      type: 'line',
      distance: { type: 'feet', amount: 30 },
    });
    expect(parseRange('Self (15-foot cone')).toEqual({
      type: 'cone',
      distance: { type: 'feet', amount: 15 },
    });
  });

  it('reads a range the spell’s text decides as special', () => {
    for (const raw of [
      'Varies',
      'Varies (see text)',
      'Varies (see below)',
      'Special, see text',
      'Self (varies)',
      'same place of existence as caster',
      'same plane of existence as caster',
    ]) {
      expect(parseRange(raw)).toEqual({ type: 'special' });
    }
  });

  it('reads half a mile as its feet', () => {
    expect(parseRange('Half mile')).toEqual({
      type: 'point',
      distance: { type: 'feet', amount: 2640 },
    });
  });

  it('gives up on an unknown shape or wording', () => {
    expect(parseRange('Self (5-foot blob)')).toBeUndefined();
    expect(parseRange('Within reach')).toBeUndefined();
    expect(parseRange('Self; Special, see text')).toBeUndefined();
    expect(parseRange('10 miles per caster')).toBeUndefined();
    expect(parseRange('Self (or a 20-foot radius aura)')).toBeUndefined();
  });
});

describe('parseComponents', () => {
  it('reads the component letters', () => {
    expect(parseComponents('V, S')).toEqual({ v: true, s: true });
    expect(parseComponents('v, s, m')).toEqual({ v: true, s: true, m: true });
  });

  it('keeps a material description whole, commas included', () => {
    expect(parseComponents('V, S, M (a coal, a bent nail, and a feather)')).toEqual({
      v: true,
      s: true,
      m: 'a coal, a bent nail, and a feather',
    });
  });

  it('reads a material part whose comma is missing before it', () => {
    expect(parseComponents('V, S M (a pinch of powdered iron or iron filings)')).toEqual({
      v: true,
      s: true,
      m: 'a pinch of powdered iron or iron filings',
    });
    expect(parseComponents('V S')).toEqual({ v: true, s: true });
  });

  it('reads a material description that breaks across lines', () => {
    expect(
      parseComponents('V, S, M (a quiver containing at least\none piece of ammunition)'),
    ).toEqual({
      v: true,
      s: true,
      m: 'a quiver containing at least one piece of ammunition',
    });
  });

  it('gives up on an unknown component', () => {
    expect(parseComponents('V, S, X')).toBeUndefined();
    expect(parseComponents('')).toBeUndefined();
    expect(parseComponents('(2 sorcery points)')).toBeUndefined();
  });
});

describe('parseDuration', () => {
  it('reads instant, special and permanent', () => {
    expect(parseDuration('Instantaneous')).toEqual([{ type: 'instant' }]);
    expect(parseDuration('Instantaneous.')).toEqual([{ type: 'instant' }]);
    expect(parseDuration('Special')).toEqual([{ type: 'special' }]);
    expect(parseDuration('Permanent')).toEqual([{ type: 'permanent' }]);
  });

  it('reads a timed duration, with or without concentration', () => {
    expect(parseDuration('Concentration, up to 1 minute')).toEqual([
      { type: 'timed', duration: { type: 'minute', amount: 1 }, concentration: true },
    ]);
    expect(parseDuration('8 hours')).toEqual([
      { type: 'timed', duration: { type: 'hour', amount: 8 } },
    ]);
    expect(parseDuration('Up to 10 minutes')).toEqual([
      { type: 'timed', duration: { type: 'minute', amount: 10 } },
    ]);
  });

  it('reads how a lasting spell ends', () => {
    expect(parseDuration('Until dispelled')).toEqual([{ type: 'permanent', ends: ['dispel'] }]);
    expect(parseDuration('Until dispelled or triggered')).toEqual([
      { type: 'permanent', ends: ['dispel', 'trigger'] },
    ]);
  });

  it('reads the typos a Fight Club file carries', () => {
    expect(parseDuration('Instantenous')).toEqual([{ type: 'instant' }]);
    expect(parseDuration('Concentration, up to l minute')).toEqual([
      { type: 'timed', duration: { type: 'minute', amount: 1 }, concentration: true },
    ]);
    expect(parseDuration('Concentration, up to I hour')).toEqual([
      { type: 'timed', duration: { type: 'hour', amount: 1 }, concentration: true },
    ]);
    expect(parseDuration('Concentration, up 1 hour')).toEqual([
      { type: 'timed', duration: { type: 'hour', amount: 1 }, concentration: true },
    ]);
    expect(parseDuration('Concentration, up 1 minute')).toEqual([
      { type: 'timed', duration: { type: 'minute', amount: 1 }, concentration: true },
    ]);
  });

  it('reads "Instantaneous" with a second duration as two', () => {
    const hour = { type: 'timed', duration: { type: 'hour', amount: 1 } };
    expect(parseDuration('Instantaneous, 1 hour')).toEqual([{ type: 'instant' }, hour]);
    expect(parseDuration('Instantaneous or 1 hour (see below)')).toEqual([
      { type: 'instant' },
      hour,
    ]);
    expect(parseDuration('Instantaneous; Special, see text')).toEqual([
      { type: 'instant' },
      { type: 'special' },
    ]);
  });

  it('drops a note that sends the reader to the text', () => {
    expect(parseDuration('1 hour (see description)')).toEqual([
      { type: 'timed', duration: { type: 'hour', amount: 1 } },
    ]);
    expect(parseDuration('Varies (see below)')).toEqual([{ type: 'special' }]);
    expect(parseDuration('Varies')).toEqual([{ type: 'special' }]);
  });

  it('reads concentration with no limit, or until dispelled', () => {
    expect(parseDuration('Concentration')).toEqual([{ type: 'special', concentration: true }]);
    expect(parseDuration('Concentration, special')).toEqual([
      { type: 'special', concentration: true },
    ]);
    expect(parseDuration('Concentration, until dispelled')).toEqual([
      { type: 'permanent', ends: ['dispel'], concentration: true },
    ]);
  });

  it('reads a duration that ends in a way the data has no word for as permanent', () => {
    expect(parseDuration('Until cured')).toEqual([{ type: 'permanent' }]);
    expect(parseDuration('Until dispelled or destroyed')).toEqual([
      { type: 'permanent', ends: ['dispel'] },
    ]);
  });

  it('gives up on anything else', () => {
    expect(parseDuration('Until the next dawn')).toBeUndefined();
    // The data has no turn to count in, and no rule for a minimum.
    expect(parseDuration('1 turn')).toBeUndefined();
    expect(parseDuration('1+ hours')).toBeUndefined();
    expect(parseDuration('Concentration, up to')).toBeUndefined();
    expect(parseDuration('Indefinitely, Caster dies, or lifting condition is met')).toBeUndefined();
    expect(parseDuration('10 minutes, or until discharged')).toBeUndefined();
  });
});

describe('readClasses', () => {
  it('reads a plain class list', () => {
    expect(readClasses('Wizard, Sorcerer')).toEqual({
      classes: ['Wizard', 'Sorcerer'],
      subclasses: [],
      fileClasses: [],
    });
  });

  it('drops the pseudo-entries some files mix in', () => {
    expect(readClasses('School: Evocation, Ritual Caster, Touch Spells, Wizard').classes).toEqual([
      'Wizard',
    ]);
  });

  it('reads a parenthesized name as a subclass', () => {
    expect(readClasses('Fighter (Eldritch Knight), Rogue (Ash Trickster)')).toEqual({
      classes: [],
      subclasses: [
        { className: 'Fighter', subclassName: 'Eldritch Knight' },
        { className: 'Rogue', subclassName: 'Ash Trickster' },
      ],
      fileClasses: [],
    });
  });

  it('strips (UA) and dedupes in any case', () => {
    expect(readClasses('Artificer (UA), Wizard, wizard').classes).toEqual(['Artificer', 'Wizard']);
  });

  it('takes the edition from a marker', () => {
    expect(readClasses('Wizard [5.5e], Cleric')).toEqual({
      classes: ['Wizard', 'Cleric'],
      subclasses: [],
      fileClasses: [],
      edition: '2024',
    });
  });

  it('reads a class the file converts by its whole name, book marker and all', () => {
    const witch = { name: 'Witch (Valda)', source: 'FCValdaSSpireOfSecrets' };
    const fileClasses = new Map([['witch (valda)', witch]]);
    expect(readClasses('Witch (Valda), Wizard, witch (valda) [5.5e]', fileClasses)).toEqual({
      classes: ['Wizard'],
      subclasses: [],
      fileClasses: [witch],
      edition: '2024',
    });
  });

  it('names a subclass as its pick is named, markers, tags and wrapping off', () => {
    const subs = (raw: string, fileClasses?: Parameters<typeof readClasses>[1]) =>
      readClasses(raw, fileClasses).subclasses.map((s) => `${s.className} / ${s.subclassName}`);
    expect(
      subs(
        [
          'Fighter [5.5e] (Eldritch Knight)',
          'Wizard ((Origami Mage) (TP))',
          'Wizard (Ash Mage) (TP)',
          'Cleric (Hunt Domain (Tome of Heroes) (HB))',
          'Bard (College of Masks (Obojima) (TP))',
        ].join(', '),
      ),
    ).toEqual([
      'Fighter / Eldritch Knight',
      'Wizard / Origami Mage',
      'Wizard / Ash Mage',
      'Cleric / Hunt Domain (Tome of Heroes)',
      'Bard / College of Masks (Obojima)',
    ]);
    // The longest lead the file converts a class of; the edition is still the
    // trailing marker's alone.
    const tamer = { name: 'Tamer (Heliana)', source: 'FCHeliana' };
    const wizard = { name: 'Wizard (Ember)', source: 'FCEmber' };
    const fileClasses = new Map([
      ['tamer (heliana)', tamer],
      ['wizard (ember)', wizard],
    ]);
    expect(
      subs(
        'Tamer (Heliana) [Legacy] (Splicer), Wizard (Ember) (Ash), Tamer (Ember) (Ash)',
        fileClasses,
      ),
    ).toEqual([
      'Tamer (Heliana) / Splicer',
      'Wizard (Ember) / Ash',
      // No lead is a class: split at the first bracket, as before.
      'Tamer / Ember) (Ash',
    ]);
    expect(readClasses('Fighter [5.5e] (Eldritch Knight)').edition).toBeUndefined();
  });
});

describe('convertSpell', () => {
  it('converts a full leveled spell', () => {
    const result = spell(`
      <name>Ember Lance</name>
      <level>3</level>
      <school>EV</school>
      <ritual>NO</ritual>
      <time>1 action</time>
      <range>Self (30-foot line)</range>
      <components>V, S, M (a coal wrapped in wire, worth 5 gp)</components>
      <duration>Instantaneous</duration>
      <classes>School: Evocation, Wizard, Sorcerer, Fighter (Eldritch Knight), Touch Spells</classes>
      <text>A lance of embers bursts out. Each creature in the line must make a Dexterity saving throw, taking 4d6 fire damage on a failed save.</text>
      <text/>
      <text>At Higher Levels. The damage increases by 1d6 for each slot level above 3rd.</text>
      ${rolls('Fire Damage', [
        [3, '4d6'],
        [4, '5d6'],
        [5, '6d6'],
        [6, '7d6'],
        [7, '8d6'],
        [8, '9d6'],
        [9, '10d6'],
      ])}
    `);
    expect(result.kind).toBe('spell');
    expect(result.name).toBe('Ember Lance');
    expect(result.edition).toBe('2014');
    expect(result.reasons).toEqual([]);
    expect(result.entity).toEqual({
      name: 'Ember Lance',
      source: 'FCTest',
      level: 3,
      school: 'V',
      time: [{ number: 1, unit: 'action' }],
      range: { type: 'line', distance: { type: 'feet', amount: 30 } },
      components: { v: true, s: true, m: 'a coal wrapped in wire, worth 5 gp' },
      duration: [{ type: 'instant' }],
      classes: {
        fromClassList: [
          { name: 'Wizard', source: 'PHB' },
          { name: 'Sorcerer', source: 'PHB' },
        ],
        fromSubclass: [
          {
            class: { name: 'Fighter', source: 'PHB' },
            subclass: { name: 'Eldritch Knight', shortName: 'Eldritch Knight', source: 'PHB' },
          },
        ],
      },
      entries: [
        'A lance of embers bursts out. Each creature in the line must make a Dexterity saving throw, taking {@damage 4d6} fire damage on a failed save.',
      ],
      entriesHigherLevel: [
        {
          type: 'entries',
          name: 'At Higher Levels',
          entries: [
            'The damage increases by {@scaledamage 4d6|3-9|1d6} for each slot level above 3rd.',
          ],
        },
      ],
      savingThrow: ['dexterity'],
    });
  });

  it('skips an entry with no name', () => {
    expect(convertSpell(parseXml(`<spell>${BASE}</spell>`), ctx)).toEqual({
      skip: 'it has no name',
    });
  });

  describe('ritual', () => {
    it('reads a ritual flag', () => {
      const { entity } = spell(`<name>Ash Ward</name>${BASE}<ritual>YES</ritual>`);
      expect(entity.meta).toEqual({ ritual: true });
    });

    it('reads "or Ritual" in the casting time', () => {
      const result = spell(
        '<name>Ash Ward</name><level>1</level><school>A</school><time>1 action or Ritual</time><range>Touch</range><duration>8 hours</duration>',
      );
      expect(result.entity.time).toEqual([{ number: 1, unit: 'action' }]);
      expect(result.entity.meta).toEqual({ ritual: true });
      expect(result.reasons).toEqual([]);
    });

    it('leaves meta out of a spell that is not a ritual', () => {
      expect(spell(`<name>Ash Ward</name>${BASE}<ritual>NO</ritual>`).entity.meta).toBeUndefined();
    });
  });

  describe('fields it cannot read', () => {
    it('reads a missing level as a cantrip and says so', () => {
      const result = spell(
        '<name>Ash Ward</name><school>A</school><time>1 action</time><range>Touch</range><duration>8 hours</duration>',
      );
      expect(result.entity.level).toBe(0);
      expect(result.reasons).toEqual(['its level was missing, so it reads as a cantrip']);
    });

    it('reports an unknown school', () => {
      const result = spell(
        '<name>Ash Ward</name><level>1</level><school>Q</school><time>1 action</time><range>Touch</range><duration>8 hours</duration>',
      );
      expect(result.entity.school).toBeUndefined();
      expect(result.reasons).toEqual(['no school of magic']);
    });

    it('keeps unparsed fields as bold-labeled lines ahead of the text', () => {
      const result = spell(`
        <name>Ash Ward</name><level>1</level><school>A</school>
        <time>When the moon rises</time>
        <range>Within reach</range>
        <components>V, S, X</components>
        <duration>Until the next dawn</duration>
        <text>A ward of ash rises.</text>
      `);
      expect(result.entity.time).toEqual([{ number: 1, unit: 'action' }]);
      expect(result.entity.range).toEqual({ type: 'special' });
      expect(result.entity.components).toBeUndefined();
      expect(result.entity.duration).toEqual([{ type: 'special' }]);
      expect(result.entity.entries).toEqual([
        '{@b Casting Time:} When the moon rises',
        '{@b Range:} Within reach',
        '{@b Components:} V, S, X',
        '{@b Duration:} Until the next dawn',
        'A ward of ash rises.',
      ]);
      expect(result.reasons).toEqual([
        'casting time kept as text',
        'range kept as text',
        'components kept as text',
        'duration kept as text',
      ]);
    });

    it('keeps the words of a duration the data cannot say whole, beside what it can', () => {
      const result = spell(`
        <name>Wasting Mark</name><level>2</level><school>N</school>
        <time>1 bonus</time><range>90 feet (20-foot-radius sphere)</range>
        <components>V, S M (a pinch of ash)</components><duration>Until cured</duration>
        <text>A mark of rot.</text>
      `);
      expect(result.entity.time).toEqual([{ number: 1, unit: 'bonus' }]);
      expect(result.entity.range).toEqual({
        type: 'point',
        distance: { type: 'feet', amount: 90 },
      });
      expect(result.entity.components).toEqual({ v: true, s: true, m: 'a pinch of ash' });
      expect(result.entity.duration).toEqual([{ type: 'permanent' }]);
      expect(result.entity.entries).toEqual(['{@b Duration:} Until cured', 'A mark of rot.']);
      expect(result.reasons).toEqual([]);
    });

    it('reads components of "None" as a spell with none', () => {
      const result = spell(`<name>Idle Thought</name>${BASE}<components>None</components>`);
      expect(result.entity.components).toBeUndefined();
      expect(result.reasons).toEqual([]);
    });

    it('reports missing fields, but not missing components', () => {
      const result = spell('<name>Ash Ward</name><level>1</level><school>A</school>');
      expect(result.entity.time).toEqual([{ number: 1, unit: 'action' }]);
      expect(result.entity.range).toEqual({ type: 'special' });
      expect(result.entity.duration).toEqual([{ type: 'special' }]);
      expect(result.entity.components).toBeUndefined();
      expect(result.reasons).toEqual([
        'the file gives no casting time',
        'the file gives no range',
        'the file gives no duration',
      ]);
    });
  });

  describe('edition', () => {
    it('reads a name marker, and points class lists at the 2024 book', () => {
      const result = spell(`<name>Ember Lance [2024]</name>${BASE}<classes>Wizard</classes>`);
      expect(result.name).toBe('Ember Lance');
      expect(result.edition).toBe('2024');
      expect(result.entity.edition).toBe('one');
      expect(result.entity.classes).toEqual({
        fromClassList: [{ name: 'Wizard', source: 'XPHB' }],
      });
    });

    it('reads a marker in the class list', () => {
      const result = spell(`<name>Ember Lance</name>${BASE}<classes>Wizard [5.5e]</classes>`);
      expect(result.edition).toBe('2024');
    });

    it('reads a source line, from its element or from the text, into its book and page', () => {
      const fromElement = spell(
        `<name>Ember Lance</name>${BASE}<source>Homebrew Codex (2024) p. 7</source><text>Embers fly.</text>`,
      );
      expect(fromElement.edition).toBe('2024');
      expect(fromElement.entity).toMatchObject({ source: 'FCHomebrewCodex2024', page: 7 });
      expect(fromElement.entity.entries).toEqual(['Embers fly.']);

      const fromText = spell(
        `<name>Ember Lance</name>${BASE}<text>Embers fly.</text><text>Source: Homebrew Codex p. 7</text>`,
      );
      expect(fromText.edition).toBe('2014');
      expect(fromText.entity).toMatchObject({ source: 'FCHomebrewCodex', page: 7 });
      expect(fromText.entity.entries).toEqual(['Embers fly.']);
    });

    it('prefers the source element over a Source line in the text', () => {
      const result = spell(
        `<name>Ember Lance</name>${BASE}<source>Element Codex</source><text>Source: Text Codex</text>`,
      );
      expect(result.entity.source).toBe('FCElementCodex');
      expect(result.entity.entries).toEqual([]);
    });

    it('falls back to the file edition', () => {
      const result = spell(`<name>Ember Lance</name>${BASE}`, fc5Context('test_5.5e.xml'));
      expect(result.edition).toBe('2024');
      expect(result.entity.edition).toBe('one');
    });

    it('defaults to 2014 and leaves the edition field out', () => {
      const result = spell(`<name>Ember Lance</name>${BASE}`);
      expect(result.edition).toBe('2014');
      expect(result.entity.edition).toBeUndefined();
    });
  });

  it('adds class lists from the context', () => {
    const result = spell(`<name>Ember Lance</name>${BASE}<classes>Wizard</classes>`, {
      ...ctx,
      extraClasses: new Map([
        [extraClassKey('Ember Lance', undefined), ['Druid, Ranger (Ash Warden)']],
      ]),
    });
    expect(result.entity.classes).toEqual({
      fromClassList: [
        { name: 'Wizard', source: 'PHB' },
        { name: 'Druid', source: 'PHB' },
      ],
      fromSubclass: [
        {
          class: { name: 'Ranger', source: 'PHB' },
          subclass: { name: 'Ash Warden', shortName: 'Ash Warden', source: 'PHB' },
        },
      ],
    });
  });

  describe('scaling dice', () => {
    it('gives a cantrip its damage by character level', () => {
      const result = spell(`
        <name>Spark Flick</name><level>0</level><school>EV</school><time>1 action</time>
        <range>60 feet</range><components>V, S</components><duration>Instantaneous</duration>
        <text>Make a ranged spell attack. On a hit, the target takes 1d8 lightning damage.</text>
        <text>Cantrip Upgrade. The damage grows by 1d8 at levels 5, 11, and 17.</text>
        ${rolls('Lightning Damage', [
          [0, '1d8'],
          [5, '2d8'],
          [11, '3d8'],
          [17, '4d8'],
        ])}
      `);
      expect(result.entity.scalingLevelDice).toEqual({
        label: 'lightning damage',
        scaling: { '1': '1d8', '5': '2d8', '11': '3d8', '17': '4d8' },
      });
      expect(result.entity.spellAttack).toEqual(['R']);
      expect(result.entity.entriesHigherLevel).toEqual([
        {
          type: 'entries',
          name: 'Cantrip Upgrade',
          entries: ['The damage grows by {@dice 1d8} at levels 5, 11, and 17.'],
        },
      ]);
      expect(result.entity.entries).toEqual([
        'Make a ranged spell attack. On a hit, the target takes {@damage 1d8} lightning damage.',
      ]);
    });

    it('gives a cantrip no scaling from a single roll', () => {
      const result = spell(
        `<name>Spark Flick</name>${BASE.replace('<level>1</level>', '<level>0</level>')}${rolls(
          'Lightning Damage',
          [[0, '1d8']],
        )}`,
      );
      expect(result.entity.scalingLevelDice).toBeUndefined();
    });

    it('uses the dice of the first description that has two or more rolls', () => {
      const result = spell(
        `<name>Spark Flick</name>${BASE.replace('<level>1</level>', '<level>0</level>')}${rolls(
          'Healing',
          [[0, '1d4']],
        )}${rolls('Cold Damage', [
          [0, '1d6'],
          [5, '2d6'],
        ])}`,
      );
      const scaling = result.entity.scalingLevelDice as { scaling: unknown } | undefined;
      expect(scaling?.scaling).toEqual({ '1': '1d6', '5': '2d6' });
    });

    it('keeps a flat bonus in the upcast tag', () => {
      const result = spell(`
        <name>Ember Lance</name>${BASE}
        <text>Using a Higher-Level Spell Slot. The damage increases by 1d8 for each slot level above 1.</text>
        ${rolls('Fire Damage', [
          [1, '2d8+5'],
          [2, '3d8+5'],
          [3, '4d8+5'],
        ])}
      `);
      expect(result.entity.entriesHigherLevel).toEqual([
        {
          type: 'entries',
          name: 'Using a Higher-Level Spell Slot',
          entries: [
            'The damage increases by {@scaledamage 2d8+5|1-9|1d8} for each slot level above 1.',
          ],
        },
      ]);
    });

    it("runs the upcast tag to 9th level past the file's last roll, unless the text names a cap", () => {
      const lance = (higher: string) =>
        JSON.stringify(
          spell(`
            <name>Ember Lance</name>${BASE}
            <text>At Higher Levels. ${higher}</text>
            ${rolls('Fire Damage', [
              [1, '1d10'],
              [2, '2d10'],
              [3, '3d10'],
            ])}
          `).entity.entriesHigherLevel,
        );
      expect(lance('The damage increases by 1d10 for each slot level above 1st.')).toContain(
        '{@scaledamage 1d10|1-9|1d10}',
      );
      expect(
        lance('The damage increases by 1d10 for each slot level above 1st (maximum 3d10).'),
      ).toContain('{@scaledamage 1d10|1-3|1d10}');
      expect(
        lance('The damage increases by 1d10 for each slot level above 1st, up to 3d10.'),
      ).toContain('{@scaledamage 1d10|1-3|1d10}');
    });

    it('tags no upcast from a level out of range, which reads as a cantrip', () => {
      const result = spell(`
        <name>Ember Lance</name><level>12</level><school>EV</school><time>1 action</time><range>60 feet</range><components>V</components><duration>Instantaneous</duration><classes>Wizard</classes>
        <text>A lance of fire.</text>
        <text>At Higher Levels. The damage increases by 1d10 for each slot level above 12th.</text>
        ${rolls('Fire Damage', [
          [12, '1d10'],
          [13, '2d10'],
        ])}
      `);
      expect(result.entity.level).toBe(0);
      expect(JSON.stringify(result.entity)).not.toContain('{@scaledamage');
    });

    it('drops a placeholder bonus from the upcast tag', () => {
      const result = spell(`
        <name>Ember Lance</name>${BASE}
        <text>At Higher Levels. The damage increases by 1d10 for each slot level above 1.</text>
        ${rolls('Fire Damage', [
          [1, '1d10+%0'],
          [2, '2d10+%0'],
        ])}
      `);
      expect(JSON.stringify(result.entity.entriesHigherLevel)).toContain(
        '{@scaledamage 1d10|1-9|1d10}',
      );
    });

    it('leaves the higher-level text alone when the step is not constant', () => {
      const result = spell(`
        <name>Ember Lance</name>${BASE.replace('<level>1</level>', '<level>2</level>')}
        <text>At Higher Levels. The damage increases by 1d4 for each slot level above 2nd.</text>
        ${rolls('Fire Damage', [
          [2, '3d4'],
          [3, '5d4'],
          [4, '6d4'],
        ])}
      `);
      expect(result.entity.entriesHigherLevel).toEqual([
        {
          type: 'entries',
          name: 'At Higher Levels',
          entries: ['The damage increases by {@dice 1d4} for each slot level above 2nd.'],
        },
      ]);
    });

    it('leaves the higher-level text alone when the rolls start at another level', () => {
      const result = spell(`
        <name>Ember Lance</name>${BASE}
        <text>At Higher Levels. The damage increases by 1d6 for each slot level above 1st.</text>
        ${rolls('Fire Damage', [
          [2, '2d6'],
          [3, '3d6'],
        ])}
      `);
      expect(JSON.stringify(result.entity.entriesHigherLevel)).not.toContain('@scaledamage');
    });

    it('leaves the higher-level text alone when it does not name the step dice', () => {
      const result = spell(`
        <name>Ember Lance</name>${BASE}
        <text>At Higher Levels. The flames burn hotter for each slot level above 1st.</text>
        ${rolls('Fire Damage', [
          [1, '2d6'],
          [2, '3d6'],
        ])}
      `);
      expect(result.entity.entriesHigherLevel).toEqual([
        {
          type: 'entries',
          name: 'At Higher Levels',
          entries: ['The flames burn hotter for each slot level above 1st.'],
        },
      ]);
    });

    it('reads the upcast step from the text when the file has no roll per level', () => {
      const result = spell(`
        <name>Ember Lance</name>${BASE}
        <text>Each creature takes 3d6 fire damage.</text>
        <text>At Higher Levels. When you cast this spell using a spell slot of 2nd level or higher, the damage increases by 1d6 for each slot level above 1st.</text>
        <roll>3d6</roll>
      `);
      expect(JSON.stringify(result.entity.entriesHigherLevel)).toContain(
        'increases by {@scaledamage 3d6|1-9|1d6} for each slot level above 1st',
      );
    });

    it('reads a healing step over the healing roll', () => {
      const result = spell(`
        <name>Ember Mend</name>${BASE}
        <text>A creature regains 1d8 hit points.</text>
        <text>At Higher Levels. The healing increases by 1d8 for each slot level above 1st.</text>
      `);
      expect(JSON.stringify(result.entity.entriesHigherLevel)).toContain(
        '{@scaledice 1d8|1-9|1d8}',
      );
    });

    it('reads no step from the text when it caps the increase or names two rolls of the die', () => {
      for (const text of [
        '<text>It takes 3d6 fire damage.</text><text>At Higher Levels. The damage increases by 1d6 for each slot level above 1st, to a maximum of 6d6.</text>',
        '<text>It takes 3d6 fire damage, then 2d6 fire damage.</text><text>At Higher Levels. The damage increases by 1d6 for each slot level above 1st.</text>',
        '<text>It takes 2d8 fire damage, and 1d6 cold damage at the start of its next turn.</text><text>At Higher Levels. The initial damage increases by 1d8 and the later damage increases by 1d6 for each slot level above 1st.</text>',
      ]) {
        const result = spell(`<name>Ember Lance</name>${BASE}${text}`);
        expect(JSON.stringify(result.entity.entriesHigherLevel)).not.toContain('@scale');
      }
    });

    it('gives a cantrip its ladder from the text when the file has no roll per level', () => {
      const result = spell(`
        <name>Ember Bolt</name><level>0</level><school>EV</school><time>1 action</time><range>120 feet</range><duration>Instantaneous</duration>
        <text>On a hit, the target takes 1d10 fire damage.</text>
        <text>This spell's damage increases by 1d10 when you reach 5th level (2d10), 11th level (3d10), and 17th level (4d10).</text>
      `);
      expect(result.entity.scalingLevelDice).toEqual({
        label: 'fire damage',
        scaling: { '1': '1d10', '5': '2d10', '11': '3d10', '17': '4d10' },
      });
    });

    it('labels a cantrip’s ladder with a damage type only', () => {
      const result = spell(`
        <name>Ember Blade</name><level>0</level><school>EV</school><time>1 action</time><range>Self</range><duration>Instantaneous</duration>
        <text>On a hit, the target takes 1d8 extra damage.</text>
        <text>This spell's damage increases by 1d8 when you reach 5th level (2d8), 11th level (3d8), and 17th level (4d8).</text>
      `);
      expect(result.entity.scalingLevelDice).toEqual({
        label: 'damage',
        scaling: { '1': '1d8', '5': '2d8', '11': '3d8', '17': '4d8' },
      });
    });

    it('gives a cantrip its ladder from "certain levels", missing ordinals, and two-outcome ladders', () => {
      const mindSliver = spell(`
        <name>Mind Sliver</name><level>0</level><school>EN</school><time>1 action</time><range>60 feet</range><duration>1 round</duration>
        <text>The target takes 1d6 psychic damage.</text>
        <text>This spell's damage increases by 1d6 when you reach certain levels: 5th level (2d6), 11th level (3d6), and 17th level (4d6).</text>
      `);
      expect(mindSliver.entity.scalingLevelDice).toEqual({
        label: 'psychic damage',
        scaling: { '1': '1d6', '5': '2d6', '11': '3d6', '17': '4d6' },
      });

      const poisonSpray = spell(`
        <name>Poison Spray</name><level>0</level><school>C</school><time>1 action</time><range>10 feet</range><duration>Instantaneous</duration>
        <text>The creature takes 1d12 poison damage.</text>
        <text>This spell's damage increases by 1d12 when you reach 5th level (2d12), 11th level (3d12), and 17 level (4d12).</text>
      `);
      expect(poisonSpray.entity.scalingLevelDice).toEqual({
        label: 'poison damage',
        scaling: { '1': '1d12', '5': '2d12', '11': '3d12', '17': '4d12' },
      });

      const tollTheDead = spell(`
        <name>Toll the Dead</name><level>0</level><school>N</school><time>1 action</time><range>60 feet</range><duration>Instantaneous</duration>
        <text>The target takes 1d8 necrotic damage. If it is missing any of its hit points, it instead takes 1d12 necrotic damage.</text>
        <text>The spell's damage increases by one die when you reach 5th level (2d8 or 2d12), 11th level (3d8 or 3d12), and 17th level (4d8 or 4d12).</text>
      `);
      expect(tollTheDead.entity.scalingLevelDice).toEqual([
        {
          label: 'necrotic damage',
          scaling: { '1': '1d8', '5': '2d8', '11': '3d8', '17': '4d8' },
        },
        {
          label: 'necrotic damage (alternate)',
          scaling: { '1': '1d12', '5': '2d12', '11': '3d12', '17': '4d12' },
        },
      ]);
    });

    it('gives a cantrip no ladder when its text describes something else', () => {
      const result = spell(`
        <name>Ember Beams</name><level>0</level><school>EV</school><time>1 action</time><range>120 feet</range><duration>Instantaneous</duration>
        <text>On a hit, the target takes 1d10 force damage.</text>
        <text>The spell creates two beams at 5th level, three beams at 11th level, and four beams at 17th level.</text>
      `);
      expect(result.entity.scalingLevelDice).toBeUndefined();
    });

    it('drops summed per-level rolls on multi-attack spells whose count scales', () => {
      const beams = spell(`
        <name>Eldritch Blast</name><level>0</level><school>EV</school><time>1 action</time><range>120 feet</range><duration>Instantaneous</duration>
        <text>Make a ranged spell attack against the target. On a hit, the target takes 1d10 force damage.</text>
        <text>The spell creates more than one beam when you reach higher levels: two beams at 5th level, three beams at 11th level, and four beams at 17th level. Make a separate attack roll for each beam.</text>
        ${rolls('Force Damage', [
          [1, '1d10'],
          [5, '2d10'],
          [11, '3d10'],
          [17, '4d10'],
        ])}
      `);
      expect(beams.entity.scalingLevelDice).toBeUndefined();

      const rays = spell(`
        <name>Scorching Ray</name><level>2</level><school>EV</school><time>1 action</time><range>120 feet</range><duration>Instantaneous</duration>
        <text>You create three rays of fire. Make a ranged spell attack for each ray. On a hit, the target takes 2d6 fire damage.</text>
        <text>At Higher Levels. When you cast this spell using a spell slot of 3rd level or higher, you create one additional ray (2d6 fire damage) for each slot level above 2nd.</text>
        ${rolls('Fire Damage', [
          [2, '2d6'],
          [3, '4d6'],
          [4, '6d6'],
        ])}
      `);
      expect(JSON.stringify(rays.entity.entriesHigherLevel)).not.toContain('@scaledamage');

      const fixedTargets = spell(`
        <name>Azure Strike</name><level>1</level><school>EV</school><time>1 action</time><range>60 feet</range><duration>Instantaneous</duration>
        <text>You fire rays at up to two targets within range. Make a ranged spell attack for each target. On a hit, the target takes 2d6 force damage.</text>
        <text>At Higher Levels. The damage increases by 1d6 for each spell slot level above 1st.</text>
        ${rolls('Force Damage', [
          [1, '2d6'],
          [2, '3d6'],
          [3, '4d6'],
        ])}
      `);
      expect(JSON.stringify(fixedTargets.entity.entriesHigherLevel)).toContain(
        '{@scaledamage 2d6|1-9|1d6}',
      );

      const twinCantrip = spell(`
        <name>Twin Bolt</name><level>0</level><school>EV</school><time>1 action</time><range>60 feet</range><duration>Instantaneous</duration>
        <text>Choose up to two targets within range. Make a ranged spell attack against each target. On a hit, the target takes 1d6 cold damage.</text>
        ${rolls('Cold Damage', [
          [1, '1d6'],
          [5, '2d6'],
          [11, '3d6'],
          [17, '4d6'],
        ])}
      `);
      expect(twinCantrip.entity.scalingLevelDice).toEqual({
        label: 'cold damage',
        scaling: { '1': '1d6', '5': '2d6', '11': '3d6', '17': '4d6' },
      });
    });
  });

  describe('2024 areas', () => {
    it('reads a cone the text gives at the range’s reach, and an emanation around the caster', () => {
      const cone = spell(`
        <name>Ember Fan</name><level>1</level><school>EV</school><time>Action</time><range>15 feet</range><duration>Instantaneous</duration>
        <text>Each creature in a 15-foot Cone makes a Dexterity saving throw.</text>
      `);
      expect(cone.entity.range).toEqual({ type: 'cone', distance: { type: 'feet', amount: 15 } });
      const aura = spell(`
        <name>Ember Ward</name><level>3</level><school>C</school><time>Action</time><range>Self</range><duration>Concentration, up to 10 minutes</duration>
        <text>Spirits flit around you in a 15-foot Emanation.</text>
      `);
      expect(aura.entity.range).toEqual({
        type: 'emanation',
        distance: { type: 'feet', amount: 15 },
      });
    });

    it('keeps a cone of a Self spell, or of another size, as the range the file gives', () => {
      const breath = spell(`
        <name>Ember Form</name>${BASE.replace('<range>60 feet</range>', '<range>Self</range>')}
        <text>While transformed, you can exhale fire in a 60-foot cone.</text>
      `);
      expect(breath.entity.range).toEqual({ type: 'point', distance: { type: 'self' } });
      const other = spell(`
        <name>Ember Fan</name>${BASE}
        <text>A 15-foot cone of fire erupts at a point you choose.</text>
      `);
      expect(other.entity.range).toEqual({
        type: 'point',
        distance: { type: 'feet', amount: 60 },
      });
    });

    it('reads no area from a named part, which is an effect of its own', () => {
      const surge = spell(`
        <name>Ember Bind</name>${BASE.replace('<range>60 feet</range>', '<range>30 feet</range>')}
        <text>You choose a creature within range and bind it in embers.</text>
        <text>Elemental Flux: Your next elemental surge affects a 30-foot cone.</text>
      `);
      expect(surge.entity.range).toEqual({
        type: 'point',
        distance: { type: 'feet', amount: 30 },
      });
    });
  });

  describe('text scans', () => {
    it('lists each save the spell forces, once', () => {
      const result = spell(`
        <name>Ash Storm</name>${BASE}
        <text>Each creature must make a Strength saving throw. A creature that fails is pushed.</text>
        <text>A pushed creature makes a Strength saving throw again, then must succeed on a DC 15 Constitution saving throw.</text>
      `);
      expect(result.entity.savingThrow).toEqual(['strength', 'constitution']);
    });

    it('does not count a save the spell improves', () => {
      const result = spell(
        `<name>Ash Ward</name>${BASE}<text>The target has advantage on Wisdom saving throws.</text>`,
      );
      expect(result.entity.savingThrow).toBeUndefined();
    });

    it('reads melee and ranged spell attacks', () => {
      const result = spell(
        `<name>Frost Jab</name>${BASE}<text>Make a melee spell attack. If it misses, make a ranged spell attack.</text>`,
      );
      expect(result.entity.spellAttack).toEqual(['M', 'R']);
    });
  });
});
