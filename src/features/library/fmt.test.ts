import { describe, expect, it } from 'vitest';
import type { Entity } from '@/data5e/copyMod';
import {
  abilitySummary,
  castingTime,
  headerFacts,
  itemDamage,
  itemTypeName,
  itemValue,
  publishedDate,
  speedSummary,
  spellComponents,
  spellDuration,
  spellIsRitual,
  spellLevel,
  spellRange,
  weaponMastery,
  weaponProperties,
} from './fmt';

describe('weapon facts', () => {
  const longsword: Entity = {
    name: 'Longsword',
    source: 'XPHB',
    type: 'M|XPHB',
    weaponCategory: 'martial',
    property: ['V|XPHB'],
    mastery: ['Sap|XPHB'],
    dmg1: '1d8',
    dmgType: 'S',
    dmg2: '1d10',
  };

  it('names the category, properties with what they need, and the mastery (Gemini 43)', () => {
    const facts = Object.fromEntries(headerFacts('baseitem', longsword));
    expect(facts.Category).toBe('Martial weapon');
    expect(facts.Properties).toBe('Versatile (1d10)');
    expect(facts.Mastery).toBe('Sap');
  });

  it('gives Ammunition and Thrown their range', () => {
    expect(
      weaponProperties({ name: 'Longbow', property: ['A', 'H', '2H'], range: '150/600' }),
    ).toBe('Ammunition (range 150/600 ft.), Heavy, Two-handed');
    expect(weaponProperties({ name: 'Dagger', property: ['F', 'L', 'T'], range: '20/60' })).toBe(
      'Finesse, Light, Thrown (range 20/60 ft.)',
    );
  });

  it('asks the data for a property it does not know, else shows the code', () => {
    const e: Entity = { name: 'Pistol', property: ['Vst|EGW', 'ZZ'] };
    const named = weaponProperties(e, (code) =>
      code === 'Vst' ? 'Vestige of Divergence' : undefined,
    );
    expect(named).toBe('Vestige of Divergence, ZZ');
  });

  it('reads a property or mastery written as an object with a uid', () => {
    expect(weaponProperties({ name: 'X', property: [{ uid: 'F|XPHB' }] })).toBe('Finesse');
    expect(weaponMastery({ name: 'X', mastery: [{ uid: 'Nick|XPHB' }] })).toBe('Nick');
  });

  it('leaves the rows out where there is nothing to say', () => {
    const facts = Object.fromEntries(headerFacts('item', { name: 'Bag of Holding', type: 'G' }));
    expect(facts.Category).toBeUndefined();
    expect(facts.Properties).toBeUndefined();
    expect(facts.Mastery).toBeUndefined();
    expect(weaponProperties({ name: 'X', property: [] })).toBeUndefined();
  });
});

describe('spellLevel', () => {
  it('formats cantrips and ordinal levels', () => {
    expect(spellLevel(0)).toBe('Cantrip');
    expect(spellLevel(1)).toBe('1st level');
    expect(spellLevel(2)).toBe('2nd level');
    expect(spellLevel(3)).toBe('3rd level');
    expect(spellLevel(5)).toBe('5th level');
  });
  it('is tolerant of non-numbers', () => {
    expect(spellLevel('x')).toBe('?');
    expect(spellLevel(undefined)).toBe('?');
  });
});

describe('castingTime', () => {
  it('reads the first time entry', () => {
    expect(castingTime([{ number: 1, unit: 'action' }])).toBe('1 action');
    expect(castingTime([{ number: 10, unit: 'minute' }])).toBe('10 minute');
  });
  it('is tolerant of empty/malformed input', () => {
    expect(castingTime([])).toBe('?');
    expect(castingTime(undefined)).toBe('?');
  });
});

describe('spellRange', () => {
  it('formats point, self, and touch ranges', () => {
    expect(spellRange({ type: 'point', distance: { type: 'feet', amount: 60 } })).toBe('60 feet');
    expect(spellRange({ distance: { type: 'self' } })).toBe('Self');
    expect(spellRange({ distance: { type: 'touch' } })).toBe('Touch');
  });
  it('is tolerant of non-objects', () => {
    expect(spellRange(null)).toBe('?');
    expect(spellRange('60 feet')).toBe('?');
  });
});

describe('spellComponents', () => {
  it('joins V/S/M with material text', () => {
    expect(spellComponents({ v: true, s: true })).toBe('V, S');
    expect(spellComponents({ v: true, s: true, m: 'a pinch of sulfur' })).toBe(
      'V, S, M (a pinch of sulfur)',
    );
    expect(spellComponents({ m: { text: 'a diamond' } })).toBe('M (a diamond)');
    expect(spellComponents({ m: true })).toBe('M');
  });
  it('shows royalty last, priced at a gold piece a spell level as 5etools does', () => {
    expect(spellComponents({ v: true, m: 'a coin', r: true }, 3)).toBe('V, M (a coin), R (3 gp)');
    expect(spellComponents({ r: true }, 0)).toBe('R (0 gp)');
    // With no level to price it by, the letter alone.
    expect(spellComponents({ s: true, r: true })).toBe('S, R');
    expect(spellComponents({ s: true, r: false }, 2)).toBe('S');
  });
  it('reads royalty on the Library and rules sheet facts, at the spell level', () => {
    const facts = headerFacts('spell', { level: 2, components: { v: true, r: true } });
    expect(facts).toContainEqual(['Components', 'V, R (2 gp)']);
  });
  it('shows an em dash for no components and ? for non-objects', () => {
    expect(spellComponents({})).toBe('—');
    expect(spellComponents(undefined)).toBe('?');
  });
});

describe('spellDuration', () => {
  it('formats instant/permanent/special and timed durations', () => {
    expect(spellDuration([{ type: 'instant' }])).toBe('Instantaneous');
    expect(spellDuration([{ type: 'permanent' }])).toBe('Permanent');
    expect(spellDuration([{ type: 'timed', duration: { type: 'hour', amount: 1 } }])).toBe(
      '1 hour',
    );
    expect(spellDuration([{ type: 'timed', duration: { type: 'minute', amount: 10 } }])).toBe(
      '10 minutes',
    );
  });
  it('prefixes concentration', () => {
    expect(
      spellDuration([
        { type: 'timed', duration: { type: 'minute', amount: 10 }, concentration: true },
      ]),
    ).toBe('Concentration, up to 10 minutes');
    expect(spellDuration([{ type: 'special', concentration: true }])).toBe(
      'Concentration, special',
    );
    expect(spellDuration([{ type: 'permanent', concentration: true }])).toBe(
      'Concentration, permanent',
    );
  });
  it('is tolerant of empty input', () => {
    expect(spellDuration([])).toBe('?');
  });
});

describe('spellIsRitual and spell headerFacts', () => {
  it('detects the ritual tag from meta.ritual', () => {
    expect(spellIsRitual({ name: 'Alarm', meta: { ritual: true } })).toBe(true);
    expect(spellIsRitual({ name: 'Shield', meta: { ritual: false } })).toBe(false);
    expect(spellIsRitual({ name: 'Shield' })).toBe(false);
    expect(spellIsRitual(undefined)).toBe(false);
  });

  it('calls out Ritual on Casting time and Concentration on Duration', () => {
    const detectMagic: Entity = {
      name: 'Detect Magic',
      level: 1,
      school: 'D',
      time: [{ number: 1, unit: 'action' }],
      meta: { ritual: true },
      range: { distance: { type: 'self' } },
      components: { v: true, s: true },
      duration: [{ type: 'timed', duration: { type: 'minute', amount: 10 }, concentration: true }],
    };
    expect(headerFacts('spell', detectMagic)).toEqual([
      ['Level', '1st level'],
      ['School', 'Divination'],
      ['Casting time', '1 action (ritual)'],
      ['Range', 'Self'],
      ['Components', 'V, S'],
      ['Duration', 'Concentration, up to 10 minutes'],
    ]);

    const alarm: Entity = {
      name: 'Alarm',
      level: 1,
      school: 'A',
      time: [{ number: 1, unit: 'minute' }],
      meta: { ritual: true },
    };
    expect(headerFacts('spell', alarm)).toContainEqual(['Casting time', '1 minute (ritual)']);

    // Ritual with missing time still announces Ritual rather than "? (ritual)".
    expect(headerFacts('spell', { name: 'Rite', level: 1, meta: { ritual: true } })).toContainEqual(
      ['Casting time', 'Ritual'],
    );
  });
});

describe('abilitySummary', () => {
  it('formats fixed bonuses and choose blocks', () => {
    expect(abilitySummary([{ str: 2 }])).toBe('Str +2');
    expect(abilitySummary([{ con: 2, cha: 1 }])).toBe('Con +2, Cha +1');
    expect(abilitySummary([{ choose: { count: 1, amount: 1, from: ['str', 'dex'] } }])).toBe(
      'Choose 1 +1 (Str/Dex)',
    );
  });
  it('is empty for non-arrays', () => {
    expect(abilitySummary(undefined)).toBe('');
  });
});

describe('speedSummary', () => {
  it('handles a plain number and a speed object', () => {
    expect(speedSummary(30)).toBe('30 ft.');
    expect(speedSummary({ walk: 30, fly: 60 })).toBe('30 ft., fly 60 ft.');
  });
  it('is tolerant of non-objects', () => {
    expect(speedSummary('fast')).toBe('?');
  });
});

describe('itemValue', () => {
  it('scales cp into sp/gp', () => {
    expect(itemValue(150)).toBe('1.5 gp');
    expect(itemValue(50)).toBe('5 sp');
    expect(itemValue(5)).toBe('5 cp');
  });
  it('is undefined for non-numbers', () => {
    expect(itemValue(undefined)).toBeUndefined();
  });
});

describe('itemDamage', () => {
  it('joins damage dice with a spelled-out type', () => {
    expect(itemDamage({ dmg1: '1d8', dmgType: 'S' } as Entity)).toBe('1d8 slashing');
    expect(itemDamage({ dmg1: '1d6' } as Entity)).toBe('1d6');
  });
  it('is undefined without damage dice', () => {
    expect(itemDamage({} as Entity)).toBeUndefined();
  });
  it('appends damage riders as their own typed term', () => {
    expect(
      itemDamage({
        dmg1: '1d6',
        dmgType: 'S',
        extraDamage: [{ dmg: '1d4', dmgType: 'F' }],
      } as unknown as Entity),
    ).toBe('1d6 slashing + 1d4 fire');
  });
  it('ignores rider entries with no dice', () => {
    expect(
      itemDamage({
        dmg1: '1d6',
        dmgType: 'S',
        extraDamage: [{ dmgType: 'F' }],
      } as unknown as Entity),
    ).toBe('1d6 slashing');
  });
});

describe('itemTypeName', () => {
  it('spells out the code a player would otherwise have to memorize', () => {
    expect(itemTypeName('M')).toBe('Melee weapon');
    expect(itemTypeName('HA')).toBe('Heavy armor');
    expect(itemTypeName('SCF')).toBe('Spellcasting focus');
  });

  it('ignores the source suffix the data carries', () => {
    expect(itemTypeName('M|XPHB')).toBe('Melee weapon');
  });

  it('falls back to the code itself when it is not one we know', () => {
    // No worse than what was shown before the table existed.
    expect(itemTypeName('ZZZ')).toBe('ZZZ');
  });

  it('is not fooled by inherited object keys', () => {
    expect(itemTypeName('constructor')).toBe('constructor');
  });

  it('is undefined when there is no type', () => {
    expect(itemTypeName(undefined)).toBeUndefined();
    expect(itemTypeName('')).toBeUndefined();
    expect(itemTypeName(7)).toBeUndefined();
  });
});

describe('publishedDate', () => {
  it('spells a calendar date out without going through a timezone', () => {
    expect(publishedDate('2014-08-19')).toBe('19 August 2014');
    expect(publishedDate('2024-09-17')).toBe('17 September 2024');
  });
  it('passes anything it does not recognise straight through', () => {
    expect(publishedDate('Summer 2014')).toBe('Summer 2014');
    expect(publishedDate('2014-13-01')).toBe('2014-13-01');
    expect(publishedDate(20140819)).toBeUndefined();
    expect(publishedDate(undefined)).toBeUndefined();
  });
});

describe('headerFacts for a book', () => {
  it('shows what the bibliography actually carries', () => {
    const book = {
      name: "Player's Handbook",
      source: 'PHB',
      published: '2014-08-19',
      author: 'Wizards RPG Team',
    } as unknown as Entity;
    expect(headerFacts('book', book)).toEqual([
      ['Published', '19 August 2014'],
      ['Author', 'Wizards RPG Team'],
    ]);
  });
  it('omits fields the entry does not have', () => {
    expect(headerFacts('book', { name: 'Homebrew Compendium' } as unknown as Entity)).toEqual([]);
  });
});
