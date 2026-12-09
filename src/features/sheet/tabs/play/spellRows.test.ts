// Play's one spell card (DS-001 SpellRow, "On Play"): every class's spells as
// one list, a spell two classes cast merged where one's cast covers the
// other's (the owner's rule, 2026-12-05), and the filters past six rows.
import { describe, expect, it } from 'vitest';
import type { Entity } from '@/data5e/copyMod';
import type { CharacterDoc, DerivedSheet, DerivedValue, SpellcastingBlock } from '@/engine/types';
import type { SpellCast } from '@/features/sheet/castPlan';
import {
  castCovers,
  filterSpellRows,
  NO_SPELL_FILTERS,
  type PlaySpellRow,
  playSpellRows,
  spellFilterOptions,
} from './spellRows';

const num = (value: number): DerivedValue => ({ value, base: value, overridden: false, parts: [] });

function block(over: Partial<SpellcastingBlock> & { classUid: string }): SpellcastingBlock {
  return {
    className: over.classUid,
    ability: 'cha',
    mode: 'known',
    saveDc: num(15),
    attackMod: num(7),
    slots: [4],
    ...over,
  } as SpellcastingBlock;
}

const paladin = block({ classUid: 'Paladin', mode: 'prepared' });
const warlock = block({
  classUid: 'Warlock',
  pactSlots: { level: 5, count: 3 },
  mysticArcanum: [6],
});
const cleric = block({ classUid: 'Cleric', ability: 'wis', mode: 'prepared', saveDc: num(14) });
const wizard = block({
  classUid: 'Wizard',
  ability: 'int',
  mode: 'spellbook',
  saveDc: num(16),
  attackMod: num(8),
});

const spells: Record<string, Entity> = {
  Bless: { name: 'Bless', source: 'TST', level: 1, time: [{ number: 1, unit: 'bonus' }] },
  'Cure Wounds': {
    name: 'Cure Wounds',
    source: 'TST',
    level: 1,
    time: [{ number: 1, unit: 'action' }],
  },
  Detect: {
    name: 'Detect',
    source: 'TST',
    level: 1,
    time: [{ number: 1, unit: 'action' }],
    duration: [{ type: 'timed', duration: { type: 'minute', amount: 10 }, concentration: true }],
    meta: { ritual: true },
  },
  Light: { name: 'Light', source: 'TST', level: 0, time: [{ number: 1, unit: 'action' }] },
  Shield: { name: 'Shield', source: 'TST', level: 1, time: [{ number: 1, unit: 'reaction' }] },
  Ward: { name: 'Ward', source: 'TST', level: 2, time: [{ number: 1, unit: 'minute' }] },
  Gate: { name: 'Gate', source: 'TST', level: 6, time: [{ number: 1, unit: 'action' }] },
  'Dispel Magic': {
    name: 'Dispel Magic',
    source: 'TST',
    level: 3,
    time: [{ number: 1, unit: 'action' }],
  },
  Smite: {
    name: 'Smite',
    source: 'TST',
    level: 1,
    time: [{ number: 1, unit: 'action' }],
    entries: ['A blow deals {@damage 2d8} radiant damage.'],
  },
} as unknown as Record<string, Entity>;

const ref = (name: string) => ({ name, source: 'TST' });
const mods: Record<string, number> = { cha: 4, wis: 3, int: 4 };

function sheetWith(bonuses: DerivedSheet['spellDamageBonuses'] = []): DerivedSheet {
  return { features: [], spellDamageBonuses: bonuses, totalLevel: 18 } as unknown as DerivedSheet;
}

function castAs(sheet: DerivedSheet) {
  return (sc: SpellcastingBlock, r: { name: string; source: string }): SpellCast =>
    ({
      sheet,
      info: { name: r.name },
      entity: spells[r.name],
      level: spells[r.name]?.level ?? 1,
      block: sc,
      abilityModifier: mods[sc.ability],
      attack: false,
    }) as unknown as SpellCast;
}

function rowsOf(
  blocks: SpellcastingBlock[],
  state: Record<string, { known: string[]; prepared?: string[] }>,
  sheet = sheetWith(),
  rulesVersion: '2014' | '2024' = '2024',
) {
  const doc = {
    rulesVersion,
    spellcasting: Object.fromEntries(
      Object.entries(state).map(([uid, s]) => [
        uid,
        { known: s.known.map(ref), prepared: (s.prepared ?? []).map(ref) },
      ]),
    ),
  } as unknown as CharacterDoc;
  return playSpellRows({
    blocks,
    doc,
    sheet,
    spellEntity: (name) => spells[name],
    spellLevelOf: (name) => (spells[name]?.level as number | undefined) ?? 1,
    concentrationOf: (name) => name === 'Detect',
    alwaysPrepared: new Set(),
    classSpellCast: castAs(sheet),
  });
}

const summary = (rows: PlaySpellRow[]) =>
  rows.map(
    (r) => `${r.ref.name} as ${r.block.className}${r.tag === undefined ? '' : ` [${r.tag}]`}`,
  );

describe('one row for a spell two classes cast', () => {
  it('is the Warlock’s for a Paladin 6 / Warlock 12 on Charisma, since it adds the pact slot', () => {
    const { rows } = rowsOf([paladin, warlock], {
      Paladin: { known: ['Bless'], prepared: ['Bless'] },
      Warlock: { known: ['Bless'] },
    });
    expect(summary(rows)).toEqual(['Bless as Warlock']);
  });

  it('stands for both classes where it is one row: Dispel Magic, on both lists', () => {
    const { rows } = rowsOf([paladin, warlock], {
      Paladin: { known: ['Dispel Magic'], prepared: ['Dispel Magic'] },
      Warlock: { known: ['Dispel Magic'] },
    });
    expect(summary(rows)).toEqual(['Dispel Magic as Warlock']);
    // The Warlock's own first, then the Paladin's it covers.
    expect(rows[0]?.classes).toEqual(['Warlock', 'Paladin']);
  });

  it('is one row per class, each tagged, for a Cleric 5 / Wizard 9 on Wisdom and Intelligence', () => {
    const { rows } = rowsOf([cleric, wizard], {
      Cleric: { known: ['Cure Wounds'], prepared: ['Cure Wounds'] },
      Wizard: { known: ['Cure Wounds'], prepared: ['Cure Wounds'] },
    });
    expect(summary(rows)).toEqual([
      'Cure Wounds as Cleric [Cleric]',
      'Cure Wounds as Wizard [Wizard]',
    ]);
    expect(new Set(rows.map((r) => r.key)).size).toBe(2);
    expect(rows.map((r) => r.classes)).toEqual([['Cleric'], ['Wizard']]);
  });

  it('is one per class where one class alone adds damage to it', () => {
    const sheet = sheetWith([
      { amount: 3, className: 'Paladin' },
    ] as DerivedSheet['spellDamageBonuses']);
    const { rows } = rowsOf(
      [paladin, warlock],
      {
        Paladin: { known: ['Smite'], prepared: ['Smite'] },
        Warlock: { known: ['Smite'] },
      },
      sheet,
    );
    expect(summary(rows)).toEqual(['Smite as Paladin [Paladin]', 'Smite as Warlock [Warlock]']);
  });

  it('is still one row where the damage one class adds has no dice to go on', () => {
    // A Cleric's Potent Spellcasting beside a Druid's Guidance: nothing to add to.
    const sheet = sheetWith([
      { amount: 3, className: 'Paladin' },
    ] as DerivedSheet['spellDamageBonuses']);
    const { rows } = rowsOf(
      [paladin, warlock],
      {
        Paladin: { known: ['Bless'], prepared: ['Bless'] },
        Warlock: { known: ['Bless'] },
      },
      sheet,
    );
    expect(summary(rows)).toEqual(['Bless as Warlock']);
  });

  it('drops each class another covers, and tags the rest, across three classes', () => {
    // The Warlock covers the Sorcerer (both CHA, plus a pact slot); the Wizard
    // casts on INT, so neither covers it.
    const sorcerer = block({ classUid: 'Sorcerer' });
    const { rows } = rowsOf([sorcerer, warlock, wizard], {
      Sorcerer: { known: ['Bless'] },
      Warlock: { known: ['Bless'] },
      Wizard: { known: ['Bless'], prepared: ['Bless'] },
    });
    expect(summary(rows)).toEqual(['Bless as Warlock [Warlock]', 'Bless as Wizard [Wizard]']);
    // The Sorcerer went into the Warlock's row, not the Wizard's.
    expect(rows.map((r) => r.classes)).toEqual([['Warlock', 'Sorcerer'], ['Wizard']]);
  });

  it('is one row per class for a spell one class lists twice', () => {
    const { rows } = rowsOf([wizard, cleric], {
      Wizard: { known: ['Cure Wounds', 'Cure Wounds'], prepared: ['Cure Wounds'] },
      Cleric: { known: ['Cure Wounds'], prepared: ['Cure Wounds'] },
    });
    expect(summary(rows)).toEqual([
      'Cure Wounds as Wizard [Wizard]',
      'Cure Wounds as Cleric [Cleric]',
    ]);
    expect(new Set(rows.map((r) => r.key)).size).toBe(2);
    // The class listed twice is named once.
    expect(rows.map((r) => r.classes)).toEqual([['Wizard'], ['Cleric']]);
  });

  it('takes the class that casts it with slots over a wizard’s ritual alone', () => {
    // 2024: the Artificer casts its prepared ritual both ways; the Wizard, not
    // having prepared it, only as a ritual from the book. Both on Intelligence.
    const artificer = block({
      ...wizard,
      classUid: 'Artificer',
      className: 'Artificer',
      mode: 'prepared',
    });
    const sheet = {
      ...sheetWith(),
      features: [{ name: 'Ritual Adept', entries: [], origin: { uid: 'Wizard' } }],
    } as unknown as DerivedSheet;
    const state = {
      Wizard: { known: ['Detect'] },
      Artificer: { known: ['Detect'], prepared: ['Detect'] },
    };
    const { rows } = rowsOf([wizard, artificer], state, sheet);
    expect(summary(rows)).toEqual(['Detect as Artificer']);
    expect(rows[0]?.ritual).toBe('also');
    // Unprepared by the Artificer too, the two are one ritual row, the Wizard's.
    const both = rowsOf([wizard, artificer], { ...state, Artificer: { known: ['Detect'] } }, sheet);
    expect(summary(both.rows)).toEqual(['Detect as Wizard']);
    expect(both.rows[0]?.ritual).toBe('only');
    expect(both.unprepared).toBe(1);
  });

  it('is one per class where the modifiers differ, a ritual alone included', () => {
    const sheet = {
      ...sheetWith(),
      features: [{ name: 'Ritual Adept', entries: [], origin: { uid: 'Wizard' } }],
    } as unknown as DerivedSheet;
    // The same DC and attack on another ability: the dice still differ.
    const cler = block({ ...cleric, saveDc: num(16), attackMod: num(8) });
    const { rows } = rowsOf(
      [wizard, cler],
      { Wizard: { known: ['Detect'] }, Cleric: { known: ['Detect'], prepared: ['Detect'] } },
      sheet,
    );
    expect(summary(rows)).toEqual(['Detect as Wizard [Wizard]', 'Detect as Cleric [Cleric]']);
    expect(rows.map((r) => r.ritual)).toEqual(['only', 'also']);
    // Cast only as a ritual, 10 minutes longer, the Wizard's row takes no
    // slice of the turn (owner, 2026-12-09): no mark, and the Longer chip's.
    // The Cleric's, with its slots, keeps the spell's own action.
    expect(rows.map((r) => r.time)).toEqual(['longer', 'action']);
    expect(filterSpellRows(rows, { ...NO_SPELL_FILTERS, times: ['action'] }).map(summary1)).toEqual(
      ['Detect as Cleric'],
    );
    expect(filterSpellRows(rows, { ...NO_SPELL_FILTERS, times: ['longer'] }).map(summary1)).toEqual(
      ['Detect as Wizard'],
    );
  });
});

const summary1 = (r: PlaySpellRow) => `${r.ref.name} as ${r.block.className}`;

describe('castCovers', () => {
  const sheet = sheetWith();
  const at = (b: SpellcastingBlock, name: string, ritual?: 'also' | 'only') => ({
    block: b,
    ritual,
    cast: castAs(sheet)(b, ref(name)),
  });

  it('needs the same DC, attack and modifier', () => {
    expect(castCovers(at(warlock, 'Bless'), at(paladin, 'Bless'))).toBe(true);
    expect(castCovers(at(paladin, 'Bless'), at(warlock, 'Bless'))).toBe(false);
    const higher = block({ ...paladin, saveDc: num(16) });
    expect(castCovers(at(warlock, 'Bless'), at(higher, 'Bless'))).toBe(false);
    const sharper = block({ ...paladin, attackMod: num(8) });
    expect(castCovers(at(warlock, 'Bless'), at(sharper, 'Bless'))).toBe(false);
  });

  it('needs every way the other pays: slots, a ritual, its arcanum', () => {
    expect(castCovers(at(paladin, 'Detect', 'only'), at(paladin, 'Detect'))).toBe(false);
    expect(castCovers(at(paladin, 'Detect', 'also'), at(paladin, 'Detect', 'only'))).toBe(true);
    expect(castCovers(at(paladin, 'Detect'), at(paladin, 'Detect', 'also'))).toBe(false);
    expect(castCovers(at(paladin, 'Gate'), at(warlock, 'Gate'))).toBe(false);
    expect(castCovers(at(warlock, 'Gate'), at(paladin, 'Gate'))).toBe(true);
  });

  it('ignores a pact slot too low for the spell', () => {
    const lowPact = block({ classUid: 'Warlock', pactSlots: { level: 1, count: 1 } });
    expect(castCovers(at(paladin, 'Ward'), at(lowPact, 'Ward'))).toBe(true);
  });
});

describe('the rows', () => {
  it('runs by level, then name, and counts the leveled spells left to Spells', () => {
    const { rows, unprepared } = rowsOf([cleric], {
      Cleric: {
        known: ['Ward', 'Shield', 'Light', 'Bless', 'Cure Wounds'],
        prepared: ['Ward', 'Shield', 'Bless'],
      },
    });
    expect(rows.map((r) => r.ref.name)).toEqual(['Light', 'Bless', 'Shield', 'Ward']);
    expect(rows.every((r) => r.classes.length === 1 && r.classes[0] === 'Cleric')).toBe(true);
    expect(unprepared).toBe(1);
    expect(rows.map((r) => r.time)).toEqual(['action', 'bonus', 'reaction', 'longer']);
    expect(rows.find((r) => r.ref.name === 'Ward')?.longTime).toBe('1 min');
  });
});

describe('the filters', () => {
  const { rows } = rowsOf([cleric], {
    Cleric: {
      known: ['Light', 'Bless', 'Cure Wounds', 'Detect', 'Shield', 'Ward'],
      prepared: ['Bless', 'Cure Wounds', 'Detect', 'Shield', 'Ward'],
    },
  });
  const names = (f: Partial<typeof NO_SPELL_FILTERS>) =>
    filterSpellRows(rows, { ...NO_SPELL_FILTERS, ...f }).map((r) => r.ref.name);

  it('offers a chip only where it narrows the list', () => {
    expect(spellFilterOptions(rows, [cleric])).toEqual({
      times: ['action', 'bonus', 'reaction', 'longer'],
      levels: [0, 1, 2],
      traits: ['concentration', 'ritual'],
      classes: [],
    });
    // One casting time and one level narrow nothing; Detect alone concentrates.
    const oneLevel = rows.filter((r) => r.level === 1 && r.time === 'action');
    expect(spellFilterOptions(oneLevel, [cleric])).toEqual({
      times: [],
      levels: [],
      traits: ['concentration', 'ritual'],
      classes: [],
    });
    // Every row concentrating, the chip narrows nothing either.
    const detect = rows.filter((r) => r.ref.name === 'Detect');
    expect(spellFilterOptions(detect, [cleric])).toEqual({
      times: [],
      levels: [],
      traits: [],
      classes: [],
    });
  });

  it('widens within a group and narrows across groups and with the search', () => {
    expect(names({})).toHaveLength(6);
    expect(names({ times: ['bonus', 'reaction'] })).toEqual(['Bless', 'Shield']);
    expect(names({ times: ['action'], levels: [1] })).toEqual(['Cure Wounds', 'Detect']);
    expect(names({ traits: ['concentration'] })).toEqual(['Detect']);
    expect(names({ levels: [1], query: ' cure ' })).toEqual(['Cure Wounds']);
    expect(names({ query: 'zzz' })).toEqual([]);
  });

  it('matches no level chip with a row whose file has not said its level', () => {
    const unknown = { ...(rows[0] as PlaySpellRow), level: undefined, time: undefined };
    expect(filterSpellRows([unknown], { ...NO_SPELL_FILTERS, levels: [0] })).toEqual([]);
    expect(filterSpellRows([unknown], { ...NO_SPELL_FILTERS, times: ['action'] })).toEqual([]);
    expect(filterSpellRows([unknown], NO_SPELL_FILTERS)).toEqual([unknown]);
  });
});

describe('the class filter', () => {
  // Paladin 12 / Warlock 6 on Charisma: Dispel Magic is on both lists, one row.
  const blocks = [paladin, warlock];
  const { rows } = rowsOf(blocks, {
    Paladin: {
      known: ['Bless', 'Cure Wounds', 'Dispel Magic'],
      prepared: ['Bless', 'Cure Wounds', 'Dispel Magic'],
    },
    Warlock: { known: ['Dispel Magic', 'Shield'] },
  });
  const names = (classes: string[]) =>
    filterSpellRows(rows, { ...NO_SPELL_FILTERS, classes }).map((r) => r.ref.name);

  it('offers a chip per class, in class order, where two classes each have a row', () => {
    expect(spellFilterOptions(rows, blocks).classes).toEqual([
      { uid: 'Paladin', name: 'Paladin' },
      { uid: 'Warlock', name: 'Warlock' },
    ]);
    // A class listed twice is one chip.
    expect(spellFilterOptions(rows, [paladin, warlock, paladin]).classes).toHaveLength(2);
  });

  it('counts a class whose only spell went into another class’s row', () => {
    const merged = rowsOf(blocks, {
      Paladin: { known: ['Dispel Magic'], prepared: ['Dispel Magic'] },
      Warlock: { known: ['Dispel Magic', 'Shield'] },
    }).rows;
    expect(spellFilterOptions(merged, blocks).classes.map((c) => c.uid)).toEqual([
      'Paladin',
      'Warlock',
    ]);
  });

  it('offers none for one class, or where a second class has no row', () => {
    const one = rowsOf([paladin], { Paladin: { known: ['Bless'], prepared: ['Bless'] } }).rows;
    expect(spellFilterOptions(one, [paladin]).classes).toEqual([]);
    const idle = rowsOf(blocks, {
      Paladin: { known: ['Bless'], prepared: ['Bless'] },
      Warlock: { known: [] },
    }).rows;
    expect(spellFilterOptions(idle, blocks).classes).toEqual([]);
  });

  it('keeps a row any of its classes matches, a shared row under either class', () => {
    expect(names([])).toEqual(['Bless', 'Cure Wounds', 'Shield', 'Dispel Magic']);
    expect(names(['Paladin'])).toEqual(['Bless', 'Cure Wounds', 'Dispel Magic']);
    expect(names(['Warlock'])).toEqual(['Shield', 'Dispel Magic']);
    expect(names(['Paladin', 'Warlock'])).toHaveLength(4);
    expect(
      filterSpellRows(rows, { ...NO_SPELL_FILTERS, classes: ['Warlock'], levels: [1] }).map(
        (r) => r.ref.name,
      ),
    ).toEqual(['Shield']);
  });
});
