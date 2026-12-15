// How a spell row casts (`castPlan`): which rows cast through the prompt, the
// items whose charges each row offers, and the dice a spell rolls at a level.
import { describe, expect, it } from 'vitest';
import type { Entity } from '@/data5e/copyMod';
import { ADDED_SLOTS_USAGE } from '@/engine/effects/addedSpells';
import {
  type CharacterDoc,
  type DataEntity,
  type DerivedSheet,
  newCharacterDoc,
  type SpellcastingBlock,
} from '@/engine/types';
import { ruleSetLookup } from '../../../tests-fixtures/testWorld';
import {
  castDamageBonuses,
  castDiceAt,
  castNow,
  castOnceDamageBonuses,
  castOnceExtras,
  castRowId,
  castsByPrompt,
  castWaysOf,
  grantBadgeTitle,
  grantBlock,
  grantCast,
  grantLimitWords,
  grantNumbersKey,
  grantRowKey,
  grantSlotBlock,
  grantUsedUp,
  grantUseWays,
  itemChargeWays,
  ritualWay,
  type SpellCast,
  usedUpTitle,
} from './castPlan';

const STAFF = { name: 'Staff of Healing', source: 'XDMG' };

/** A character carrying two Staffs of Healing, both working. */
function twoStaves() {
  const doc = newCharacterDoc('c1', 'Vela', 't');
  doc.equipment = [
    { id: 'a', ref: STAFF, qty: 1, equipped: true, attuned: true },
    { id: 'b', ref: STAFF, qty: 1, equipped: true, attuned: true },
  ];
  const pool = (id: string) => ({
    key: `item-charges:${id}`,
    label: 'Staff of Healing charges',
    max: 10,
    resetOn: 'long' as const,
    origin: 'Staff of Healing',
    regainRoll: '1d6+4',
  });
  const sheet = { totalLevel: 5, resources: [pool('a'), pool('b')] } as unknown as DerivedSheet;
  return { doc, sheet };
}

describe('the items whose charges cast a spell', () => {
  it('numbers two of one item, so each tile says which it spends', () => {
    const { doc, sheet } = twoStaves();
    const ways = itemChargeWays(doc, sheet, 'Cure Wounds', 1, ruleSetLookup());
    expect(ways.map((w) => [w.key, w.label])).toEqual([
      ['item-charges:a', 'Staff of Healing 1'],
      ['item-charges:b', 'Staff of Healing 2'],
    ]);
  });

  it('casts an at-will grant at once, leaving the charges to the class row', () => {
    const { doc, sheet } = twoStaves();
    const atWill = {
      doc,
      sheet,
      info: { name: 'Cure Wounds', source: 'XPHB' },
      entity: undefined,
      level: 1,
      attack: false,
    } as unknown as SpellCast;
    expect(itemChargeWays(doc, sheet, 'Cure Wounds', 1, ruleSetLookup())).toHaveLength(2);
    expect(castsByPrompt(atWill)).toBe(false);
  });

  it("prices each level from the staff's row, and offers nothing without the rule sets", () => {
    const { doc, sheet } = twoStaves();
    const [first] = itemChargeWays(doc, sheet, 'Cure Wounds', 1, ruleSetLookup());
    expect(first?.costs).toEqual([
      { level: 1, cost: 1 },
      { level: 2, cost: 2 },
      { level: 3, cost: 3 },
      { level: 4, cost: 4 },
    ]);
    expect(itemChargeWays(doc, sheet, 'Cure Wounds', 1, ruleSetLookup([]))).toEqual([]);
  });

  it("finds the row under the entry's ref, as the pool's derive does", () => {
    const { doc, sheet } = twoStaves();
    doc.equipment = doc.equipment.map((e) => ({ ...e, ref: { name: STAFF.name, source: '' } }));
    expect(itemChargeWays(doc, sheet, 'Cure Wounds', 1, ruleSetLookup())).toEqual([]);
  });
});

describe("a grant paid in an item's own charges", () => {
  const rod: DataEntity = {
    name: 'Rod of Sparks',
    source: 'HB',
    castGuidance: {
      v: 1,
      effects: [
        {
          kind: 'charges',
          charges: 7,
          regain: 'all',
          spells: [
            { spell: 'Spark Flick|TST', cost: 2 },
            { spell: 'Cure Wounds|TST', cost: 1, upTo: 3 },
          ],
        },
      ],
    },
  };
  const entities = {
    get: (type: string, name: string) =>
      type === 'item' && name.toLowerCase() === 'rod of sparks' ? rod : undefined,
    byType: () => [],
  };
  function holding(used: number) {
    const doc = newCharacterDoc('c1', 'Vela', 't');
    doc.equipment = [
      {
        id: 'r1',
        ref: { name: 'Rod of Sparks', source: 'HB' },
        qty: 1,
        equipped: true,
        attuned: true,
      },
    ];
    doc.play.resources = used > 0 ? [{ key: 'item-charges:r1', used }] : [];
    const pool = {
      key: 'item-charges:r1',
      label: 'Rod of Sparks charges',
      max: 7,
      resetOn: 'long' as const,
      origin: 'Rod of Sparks',
    };
    const sheet = {
      totalLevel: 5,
      resources: [pool],
      grantedSpells: [],
      spellDamageBonuses: [],
    } as unknown as DerivedSheet;
    const cast = (name: string, level: number) =>
      ({
        doc,
        sheet,
        update: (recipe: (d: typeof doc) => void) => recipe(doc),
        hp: { maxHp: 100, edition: '2024' },
        info: { name, source: 'TST' },
        entity: undefined,
        level,
        grantPool: { key: pool.key, label: 'Rod of Sparks', max: 7 },
        attack: false,
        entities,
      }) as unknown as SpellCast;
    return { doc, cast };
  }

  it('prices a leveled spell from that copy by level, and offers no use of it', () => {
    const { cast } = holding(5);
    const cure = cast('Cure Wounds', 1);
    expect(
      castWaysOf(cure).flatMap((w) =>
        w.tiles.map((t) => [t.resource.kind, t.resource.level, t.ok]),
      ),
    ).toEqual([
      ['charges', 1, true],
      ['charges', 2, true],
      ['charges', 3, false],
    ]);
    expect(grantUsedUp(cure, 2)).toBe(false);
  });

  it('casts a cantrip at once for what it costs, and not with too few left', () => {
    const { doc, cast } = holding(0);
    const flick = cast('Spark Flick', 0);
    expect(castsByPrompt(flick)).toBe(false);
    expect(grantUsedUp(flick, 7)).toBe(false);
    castNow(flick);
    expect(doc.play.resources).toEqual([{ key: 'item-charges:r1', used: 2 }]);
    expect(grantUsedUp(flick, 2)).toBe(false);
    expect(grantUsedUp(flick, 1)).toBe(true);
    // Its cast button says why it is off: charges, not a rest.
    expect(usedUpTitle(flick)).toBe('Not enough charges left');
    const daily = { ...flick, grantPool: { key: 'fey-step', label: 'Fey Step', max: 1 } };
    expect(usedUpTitle(daily as SpellCast)).toBe('No uses left until you rest');
  });

  it('is used up when the item no longer casts the spell', () => {
    const { cast } = holding(0);
    expect(grantUsedUp(cast('Light', 0), 7)).toBe(true);
  });

  it("offers its charges on another grant's row only while the item casts with the character's numbers", () => {
    const { cast } = holding(0);
    // A daily Cure Wounds of a feat's, beside the rod's.
    const daily = {
      ...cast('Cure Wounds', 1),
      grantPool: { key: 'spark', label: 'Spark', max: 1 },
    };
    const kinds = (c: SpellCast) => castWaysOf(c).map((w) => w.tiles[0]?.resource.kind);
    expect(kinds(daily)).toEqual(['uses', 'charges']);
    // A rod whose text fixes its DC casts with it on its own row, and on no other.
    const effects = rod.castGuidance as { effects: Array<Record<string, unknown>> };
    const fixed = { ...rod, castGuidance: { v: 1, effects: [{ ...effects.effects[0], dc: 15 }] } };
    const lookup = { ...entities, get: (type: string) => (type === 'item' ? fixed : undefined) };
    expect(kinds({ ...daily, entities: lookup } as SpellCast)).toEqual(['uses']);
    expect(kinds({ ...cast('Cure Wounds', 1), entities: lookup } as SpellCast)).toEqual([
      'charges',
    ]);
  });

  it('says its count in charges, and a daily use per day', () => {
    expect(grantLimitWords('charges')).toBe('charges');
    expect(grantLimitWords('1/day')).toBe('per day');
    expect(grantLimitWords('2/rest')).toBe('per rest');
    expect(grantBadgeTitle('charges', 'Rod of Sparks', false)).toBe('charges from Rod of Sparks');
    expect(grantBadgeTitle('charges', 'Rod of Sparks', true)).toBe('No charges left');
    expect(grantBadgeTitle('1/day', 'Fey Step', true)).toBe('No uses left until you rest');
  });
});

describe('grantCast: what a granted spell casts with', () => {
  const sheet = {
    abilities: { wis: { mod: 3 }, cha: { mod: -1 } },
    profBonus: { value: 2 },
  } as unknown as DerivedSheet;
  const grant = (more: Partial<DerivedSheet['grantedSpells'][number]>) =>
    ({
      name: 'Light',
      source: 'XPHB',
      origin: 'Orb',
      ...more,
    }) as DerivedSheet['grantedSpells'][number];

  it('works its numbers out from the ability it names', () => {
    expect(grantCast(grant({ ability: 'wis' }), sheet)).toEqual({ dc: 13, attack: 5, mod: 3 });
    expect(grantCast(grant({ ability: 'cha' }), sheet)).toEqual({ dc: 9, attack: 1, mod: -1 });
  });

  it("takes an item's, what its text fixes beside its ability", () => {
    expect(grantCast(grant({ ability: 'wis', dc: 17 }), sheet)).toEqual({
      dc: 17,
      attack: 5,
      mod: 3,
    });
    expect(grantCast(grant({ dc: 13, attack: 5, mod: 3 }), sheet)).toEqual({
      dc: 13,
      attack: 5,
      mod: 3,
    });
  });

  it('has none with no ability and no numbers of its own', () => {
    expect(grantCast(grant({}), sheet)).toEqual({});
  });
});

describe("a granted spell's row beside another grant of the spell", () => {
  const grant = (more: Partial<DerivedSheet['grantedSpells'][number]>) =>
    ({
      name: 'Suggestion',
      source: 'XPHB',
      origin: 'Feat',
      ...more,
    }) as DerivedSheet['grantedSpells'][number];

  it("offers a daily use on the class's row, but not an item's whose text fixes its DC", () => {
    const sheet = {
      grantedSpells: [
        grant({ usage: '1/day', resourceKey: 'feat' }),
        grant({
          usage: '1/day',
          resourceKey: 'helm',
          origin: 'Helm',
          dc: 13,
          fixed: { dc: 13 },
        }),
        grant({ usage: '1/day', resourceKey: 'orb', origin: 'Orb', dc: 15, attack: 7, mod: 4 }),
      ],
      resources: [
        { key: 'feat', max: 1 },
        { key: 'helm', max: 1 },
        { key: 'orb', max: 1 },
      ],
    } as unknown as DerivedSheet;
    // The orb casts with the character's own numbers, so the class row may too.
    expect(grantUseWays(sheet, 'suggestion').map((w) => w.key)).toEqual(['feat', 'orb']);
  });

  it("keeps an item's row, cast with other numbers, apart from another's", () => {
    const race = grant({ name: 'Light', origin: 'Race', ability: 'cha' });
    // The orb casts with the character's numbers; the wand's text fixes a DC.
    const orb = grant({ name: 'Light', origin: 'Orb', dc: 13, attack: 5, mod: 3 });
    const wand = grant({
      name: 'Light',
      origin: 'Wand',
      dc: 15,
      attack: 5,
      mod: 3,
      fixed: { dc: 15 },
    });
    expect(grantNumbersKey(race)).toBeUndefined();
    expect(new Set([race, orb, wand].map(grantRowKey)).size).toBe(3);
    // At-will rows, cast from no class and no pool of their own.
    const light = {
      doc: newCharacterDoc('c1', 'Vela', 't'),
      info: { name: 'Light', source: 'XPHB' },
    } as unknown as SpellCast;
    const ids = [undefined, grantNumbersKey(orb), grantNumbersKey(wand)].map((numbers) =>
      castRowId({ ...light, numbers }),
    );
    expect(new Set(ids).size).toBe(3);
    // A grant without numbers keeps the id it had.
    expect(ids[0]).toBe('c1|innate|light|xphb');
  });

  it("keeps a row's key and cast id while an effect moves the character's numbers", () => {
    // A cloak casting with the character's DC 13, then 14 under a buff.
    const before = grant({ usage: '1/day', resourceKey: 'cloak', dc: 13, attack: 5, mod: 3 });
    const after = { ...before, dc: 14, attack: 6 };
    expect(grantRowKey(after)).toBe(grantRowKey(before));
    // A fixed item's row follows the numbers its text fixes, not the rest.
    const fixed = { ...before, fixed: { dc: 15 } };
    expect(grantRowKey({ ...fixed, attack: 6 })).toBe(grantRowKey(fixed));
    // A row with a pool or a class is one of its kind: its id says no numbers,
    // so the Spells tab's class row for a prepared grant shares it.
    const base = {
      doc: newCharacterDoc('c1', 'Vela', 't'),
      info: { name: 'Suggestion', source: 'XPHB' },
    } as unknown as SpellCast;
    const pooled = { ...base, grantPool: { key: 'cloak', label: 'Cloak', max: 1 } };
    expect(castRowId({ ...pooled, numbers: 'own' })).toBe(castRowId(pooled));
    const prepared = { ...base, block: { classUid: 'wizard|xphb' } } as unknown as SpellCast;
    expect(castRowId({ ...prepared, numbers: 'own' })).toBe(castRowId(prepared));
  });
});

describe('the dice a spell rolls at a level', () => {
  // Shaped like Ice Knife: a hit's damage, then a burst's that grows with the slot.
  const shard: Entity = {
    name: 'Ice Shard',
    level: 1,
    entries: [
      'On a hit, the target takes {@damage 1d10} piercing damage. Hit or miss, each creature nearby takes {@damage 2d6} cold damage.',
    ],
    entriesHigherLevel: ['The cold damage increases by {@scaledamage 2d6|1-9|1d6} per slot level.'],
  };
  const cast = {
    doc: newCharacterDoc('c1', 'Vela', 't'),
    sheet: { totalLevel: 5, resources: [], spellDamageBonuses: [] } as unknown as DerivedSheet,
    info: { name: 'Ice Shard', source: 'TST' },
    entity: shard,
    level: 1,
    attack: true,
  } as unknown as SpellCast;

  it("offers an attack's first damage, and any other by its label, at the level", () => {
    expect(castDiceAt(cast, 3)).toEqual({
      expr: '1d10',
      label: 'Ice Shard piercing damage',
      kind: 'damage',
    });
    expect(castDiceAt(cast, 3, 'Ice Shard cold damage')).toEqual({
      expr: '4d6',
      label: 'Ice Shard cold damage',
      kind: 'damage',
    });
    expect(castDiceAt(cast, 3, 'Ice Shard thunder damage')).toBeUndefined();
  });
});

describe('what the character adds to a cast’s damage', () => {
  const bonuses: DerivedSheet['spellDamageBonuses'] = [
    { amount: 3, origin: 'Agonizing Blast', spells: ['eldritch blast'] },
    { amount: 4, origin: 'Potent Spellcasting', className: 'Cleric', cantrips: true },
    {
      amount: 2,
      origin: 'Empowered Evocation',
      className: 'Wizard',
      school: 'V',
      oneRoll: true,
    },
  ];
  const cast = (
    name: string,
    level: number,
    where: { block?: string; className?: string },
    school = 'V',
  ) =>
    ({
      sheet: { spellDamageBonuses: bonuses },
      info: { name, source: 'TST' },
      entity: { name, level, school },
      level,
      ...(where.block === undefined ? {} : { block: { className: where.block } }),
      ...(where.className === undefined ? {} : { className: where.className }),
    }) as unknown as SpellCast;
  const from = (c: SpellCast) => castDamageBonuses(c).map((b) => b.amount);

  it('matches a named spell whatever casts it', () => {
    expect(from(cast('Eldritch Blast', 0, { block: 'Warlock' }))).toEqual([3]);
    expect(from(cast('Eldritch Blast', 0, {}))).toEqual([3]);
    expect(from(cast('Fire Bolt', 0, { block: 'Warlock' }))).toEqual([]);
  });

  it('matches a class by the row’s block, or by the class a granted spell belongs to', () => {
    expect(from(cast('Sacred Flame', 0, { block: 'Cleric' }))).toEqual([4]);
    expect(from(cast('Sacred Flame', 0, { className: 'cleric' }))).toEqual([4]);
    // A species' or a feat's cantrip is no class's.
    expect(from(cast('Sacred Flame', 0, {}))).toEqual([]);
    expect(from(cast('Sacred Flame', 0, { block: 'Druid' }))).toEqual([]);
    // Cantrips only.
    expect(from(cast('Guiding Bolt', 1, { block: 'Cleric' }))).toEqual([]);
  });

  it('matches a school, and keeps a one-roll bonus marked', () => {
    expect(castDamageBonuses(cast('Fireball', 3, { block: 'Wizard' }))).toEqual([
      { amount: 2, oneRoll: true },
    ]);
    expect(from(cast('Chill Touch', 0, { block: 'Wizard' }, 'N'))).toEqual([]);
  });

  it('names the one-roll bonuses a cast offers once, and no each-roll ones', () => {
    expect(castOnceDamageBonuses(cast('Fireball', 3, { block: 'Wizard' }))).toEqual([
      { source: 'Empowered Evocation', amount: 2 },
    ]);
    expect(castOnceDamageBonuses(cast('Eldritch Blast', 0, { block: 'Warlock' }))).toEqual([]);
    expect(castOnceDamageBonuses(cast('Fireball', 3, { block: 'Sorcerer' }))).toEqual([]);
  });

  it('offers a one-roll bonus once on a spell of several attack rolls, on until used', () => {
    const ray = {
      ...cast('Scorching Ray', 2, { block: 'Wizard' }),
      attack: true,
      sheet: { spellDamageBonuses: bonuses, totalLevel: 5 },
      entity: {
        name: 'Scorching Ray',
        level: 2,
        school: 'V',
        spellAttack: ['R'],
        entries: [
          'You create three rays of fire.',
          'Make a ranged spell attack for each ray. On a hit, the target takes {@damage 2d6} fire damage.',
        ],
      },
    } as unknown as SpellCast;
    let paid = 0;
    const [fresh] = castOnceExtras(ray, 2, false, () => (paid += 1));
    expect(fresh).toMatchObject({
      dice: '2',
      source: 'Empowered Evocation',
      folds: true,
      noCrit: true,
      on: true,
      tag: 'once per cast',
    });
    expect(fresh?.pay?.()).toBe(true);
    expect(paid).toBe(1);
    const [used] = castOnceExtras(ray, 2, true, () => undefined);
    expect(used).toMatchObject({ on: false, tag: 'once per cast, used' });
    // A spell of one roll has it in its damage chip already.
    const fireball = { ...cast('Fireball', 3, { block: 'Wizard' }), attack: false };
    expect(castOnceExtras(fireball as SpellCast, 3, false, () => undefined)).toEqual([]);
  });

  it("gives a spell added with the class's slots nothing the class adds to its own", () => {
    const added = { ...cast('Fireball', 3, { block: 'Wizard' }), outsideClass: true as const };
    expect(from(added)).toEqual([]);
    // A named spell's bonus is the spell's, whoever casts it.
    const blast = {
      ...cast('Eldritch Blast', 0, { block: 'Warlock' }),
      outsideClass: true as const,
    };
    expect(from(blast)).toEqual([3]);
  });
});

describe('ritualWay: whether a class spell casts as a ritual', () => {
  const caster = (mode: 'known' | 'prepared' | 'spellbook') =>
    ({ classUid: 'mage|tst', className: 'Mage', mode }) as SpellcastingBlock;
  const sheetWith = (features: DerivedSheet['features']) => ({ features }) as DerivedSheet;
  const own = { label: 'Mage', uid: 'mage|tst', type: 'class' } as const;
  // 2014's Ritual Casting, written inside Spellcasting as the data has it.
  const spellcasting = {
    name: 'Spellcasting',
    origin: own,
    entries: [{ type: 'entries', name: 'Ritual Casting', entries: ['You can cast...'] }],
  };
  const detectMagic = { name: 'Detect Magic', level: 1, meta: { ritual: true } } as Entity;
  const shield = { name: 'Shield', level: 1 } as Entity;

  it('lets any caster cast a prepared ritual spell as a ritual under 2024', () => {
    const none = sheetWith([]);
    expect(ritualWay(none, caster('known'), detectMagic, '2024', true)).toBe('also');
    expect(ritualWay(none, caster('known'), shield, '2024', true)).toBeUndefined();
  });

  it('needs the class’s Ritual Casting under 2014, read from its features', () => {
    expect(ritualWay(sheetWith([]), caster('known'), detectMagic, '2014', true)).toBeUndefined();
    const withIt = sheetWith([spellcasting]);
    expect(ritualWay(withIt, caster('prepared'), detectMagic, '2014', true)).toBe('also');
    // Another class's Ritual Casting is not this one's.
    const other = sheetWith([{ ...spellcasting, origin: { ...own, uid: 'cleric|tst' } }]);
    expect(ritualWay(other, caster('known'), detectMagic, '2014', true)).toBeUndefined();
  });

  it('casts an unprepared ritual only from a spellbook its class says needs no preparing', () => {
    const adept = sheetWith([{ name: 'Ritual Adept', origin: own, entries: [] }]);
    expect(ritualWay(adept, caster('spellbook'), detectMagic, '2024', false)).toBe('only');
    expect(ritualWay(adept, caster('prepared'), detectMagic, '2024', false)).toBeUndefined();
    expect(
      ritualWay(sheetWith([]), caster('spellbook'), detectMagic, '2024', false),
    ).toBeUndefined();
    expect(ritualWay(adept, caster('spellbook'), shield, '2024', false)).toBeUndefined();
  });

  it('offers only the ritual for a spell it is the only way to cast', () => {
    const { doc, sheet: staves } = twoStaves();
    const sheet = { ...staves, grantedSpells: [] } as unknown as DerivedSheet;
    const c = {
      doc,
      sheet,
      info: { name: 'Detect Magic', source: 'XPHB' },
      entity: detectMagic,
      level: 1,
      block: { ...caster('spellbook'), slots: [2] },
      attack: false,
      entities: ruleSetLookup(),
      ritual: 'only',
    } as unknown as SpellCast;
    expect(castWaysOf(c).map((w) => w.title)).toEqual(['Ritual']);
    expect(castWaysOf({ ...c, ritual: 'also' }).map((w) => w.title)).toEqual([
      'Spell slots',
      'Ritual',
    ]);
  });
});

describe('grantBlock: the class block a granted spell casts with', () => {
  const block = (classUid: string, ability: SpellcastingBlock['ability']) =>
    ({ classUid, ability }) as SpellcastingBlock;
  const paladin = block('paladin|tst', 'cha');
  const warlock = block('warlock|tst', 'cha');
  const sheet = { spellcasting: [paladin, warlock] };
  const entry = (name: string, levels: number): CharacterDoc['classes'][number] => ({
    ref: { name, source: 'TST' },
    levels,
    hp: [],
  });
  const classes = [entry('Paladin', 9), entry('Warlock', 11), entry('Fighter', 1)];

  it("takes its own class's block, not the first that shares its ability", () => {
    expect(grantBlock({ ability: 'cha', className: 'Warlock' }, sheet, classes)).toBe(warlock);
  });

  it('takes the first block of its ability when no class grants it (a species or feat)', () => {
    expect(grantBlock({ ability: 'cha', className: undefined }, sheet, classes)).toBe(paladin);
  });

  it('takes the first block of its ability when its own class casts nothing', () => {
    expect(grantBlock({ ability: 'cha', className: 'Fighter' }, sheet, classes)).toBe(paladin);
  });

  it('finds none when nothing casts with its ability', () => {
    expect(grantBlock({ ability: 'int', className: undefined }, sheet, classes)).toBeUndefined();
  });
});

describe('grantSlotBlock: the slots a granted spell row spends', () => {
  const sorcerer = {
    classUid: 'sorcerer|tst',
    ability: 'cha',
    slots: [4, 3, 2],
  } as unknown as SpellcastingBlock;
  const warlock = {
    classUid: 'warlock|tst',
    ability: 'cha',
    slots: [],
    pactSlots: { count: 3, level: 5 },
    mysticArcanum: [6],
  } as unknown as SpellcastingBlock;
  const entry = (name: string): CharacterDoc['classes'][number] => ({
    ref: { name, source: 'TST' },
    levels: 11,
    hp: [],
  });
  const added = (ability: SpellcastingBlock['ability']) => ({
    ability,
    className: undefined,
    usage: ADDED_SLOTS_USAGE,
  });

  it('spends the block of its ability, else the first, for a spell added with your slots', () => {
    const both = { spellcasting: [sorcerer, warlock] };
    const classes = [entry('Sorcerer'), entry('Warlock')];
    expect(grantSlotBlock(added('cha'), both, classes)?.classUid).toBe('sorcerer|tst');
    // WIS casts with no class here: the first block's slots still pay.
    expect(grantSlotBlock(added('wis'), both, classes)?.slots).toEqual([4, 3, 2]);
  });

  it("keeps a Warlock's pact slots and drops its Mystic Arcanum, which pays only for its own spell", () => {
    const block = grantSlotBlock(added('cha'), { spellcasting: [warlock] }, [entry('Warlock')]);
    expect(block?.pactSlots).toEqual({ count: 3, level: 5 });
    expect(block?.mysticArcanum).toBeUndefined();
    // The class's own row keeps it.
    expect(warlock.mysticArcanum).toEqual([6]);
  });

  it('keeps an always-prepared grant on its class block, arcanum and all', () => {
    const prepared = { ability: 'cha' as const, className: 'Warlock', usage: 'prepared' };
    const block = grantSlotBlock(prepared, { spellcasting: [warlock] }, [entry('Warlock')]);
    expect(block).toBe(warlock);
  });

  it('gives an innate grant, or a character with no casting class, no block', () => {
    const innate = { ability: 'cha' as const, className: undefined, usage: '1/day' };
    expect(grantSlotBlock(innate, { spellcasting: [sorcerer] }, [])).toBeUndefined();
    expect(grantSlotBlock(added('cha'), { spellcasting: [] }, [])).toBeUndefined();
  });
});

describe('castRowId: the row a spell added with your slots casts from', () => {
  it("is its own, not the class's row of the same spell", () => {
    const base = {
      doc: { id: 'c1' },
      info: { name: 'Aid', source: 'TST' },
      block: { classUid: 'sorcerer|tst' },
    } as unknown as SpellCast;
    expect(castRowId(base)).toBe('c1|sorcerer|tst|aid|tst');
    expect(castRowId({ ...base, outsideClass: true })).toBe('c1|added|aid|tst');
  });
});
