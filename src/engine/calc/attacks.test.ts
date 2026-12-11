import { describe, expect, it } from 'vitest';
import { Collector } from '../effects/base';
import {
  type Ability,
  type CharacterDoc,
  type DataEntity,
  type DerivedAbility,
  type EffectInput,
  type EffectOrigin,
  type EngineContext,
  newCharacterDoc,
} from '../types';
import { calcAttacks } from './attacks';

const origin: EffectOrigin = { label: 'Rage', uid: 'x', type: 'class' };

const WEAPONS: Record<string, DataEntity> = {
  Longsword: {
    name: 'Longsword',
    type: 'M',
    weaponCategory: 'martial',
    dmg1: '1d8',
    dmgType: 'S',
    property: ['V'],
    dmg2: '1d10',
  },
  Rapier: {
    name: 'Rapier',
    type: 'M',
    weaponCategory: 'martial',
    dmg1: '1d8',
    dmgType: 'P',
    property: ['F'],
  },
  Shortbow: {
    name: 'Shortbow',
    type: 'R',
    weaponCategory: 'simple',
    dmg1: '1d6',
    dmgType: 'P',
    range: '80/320',
  },
  Warbow: {
    name: 'Warbow',
    type: 'R',
    weaponCategory: 'martial',
    dmg1: '1d8',
    dmgType: 'P',
    property: ['2H'],
    range: '100/400',
  },
  Maul: {
    name: 'Maul',
    type: 'M',
    weaponCategory: 'martial',
    dmg1: '2d6',
    dmgType: 'B',
    property: ['H|XPHB', '2H|XPHB'],
  },
  // One of the two marked-absent properties each, so each exclusion is tested alone.
  'Double Blade': {
    name: 'Double Blade',
    type: 'M',
    weaponCategory: 'martial',
    dmg1: '1d6',
    dmgType: 'S',
    property: ['2H'],
  },
  'Heavy Pick': {
    name: 'Heavy Pick',
    type: 'M',
    weaponCategory: 'martial',
    dmg1: '1d10',
    dmgType: 'P',
    property: ['H'],
  },
  'Flame Sword': {
    name: 'Flame Sword',
    type: 'M',
    weaponCategory: 'martial',
    dmg1: '1d6',
    dmgType: 'S',
    bonusWeapon: '+1',
    extraDamage: [{ dmg: '1d4', dmgType: 'F' }],
  },
  // Hand-written homebrew, the two shapes an author reaches for without
  // reading a schema: no brackets, and the damage type spelled out.
  'Frost Axe': {
    name: 'Frost Axe',
    type: 'M',
    weaponCategory: 'martial',
    dmg1: '1d8',
    dmgType: 'S',
    extraDamage: { dmg: '1d6', dmgType: 'cold' },
  },
  // A magic item: its rarity is set, where a mundane weapon's is none.
  'Moon Blade': {
    name: 'Moon Blade',
    type: 'M',
    weaponCategory: 'martial',
    dmg1: '1d8',
    dmgType: 'S',
    rarity: 'legendary',
  },
  // A homebrew rider weapon that asks for attunement.
  'Bound Flame Sword': {
    name: 'Bound Flame Sword',
    type: 'M',
    weaponCategory: 'martial',
    dmg1: '1d6',
    dmgType: 'S',
    reqAttune: true,
    extraDamage: [{ dmg: '2d6', dmgType: 'F' }],
  },
  // Shaped like the DMG and XDMG firearms: "AF" is a property the common ones lack.
  Revolver: {
    name: 'Revolver',
    type: 'R',
    weaponCategory: 'martial',
    dmg1: '2d8',
    dmgType: 'P',
    property: ['AF|DMG', 'RLD'],
    mastery: ['Sap|XPHB'],
  },
  // Shaped like Psychic Blade: a mastery with a note is an object.
  'Mind Blade': {
    name: 'Mind Blade',
    type: 'M',
    weaponCategory: 'simple',
    dmg1: '1d6',
    dmgType: 'Y',
    property: ['F|XPHB', 'T|XPHB'],
    mastery: [{ uid: 'Vex|XPHB', note: 'Placeholder note.' }],
  },
  // An object with no note is the plain reference written longhand.
  'Plain Blade': {
    name: 'Plain Blade',
    type: 'M',
    weaponCategory: 'simple',
    dmg1: '1d6',
    dmgType: 'S',
    mastery: [{ uid: 'Nick|XPHB' }],
  },
  // Shaped like Bloodvenom Blade: a named magic weapon of a mastered kind.
  'Sapping Revolver': {
    name: 'Sapping Revolver',
    baseItem: 'revolver|dmg',
    rarity: 'rare',
    type: 'R',
    weaponCategory: 'martial',
    dmg1: '2d8',
    dmgType: 'P',
    mastery: ['Sap|XPHB'],
  },
  // Worn gear that turns off an effect with `unless` (Martial Arts).
  'Leather Armor': { name: 'Leather Armor', type: 'LA', ac: 11 },
  Shield: { name: 'Shield', type: 'S', ac: 2 },
  Relic: {
    name: 'Relic',
    type: 'M',
    weaponCategory: 'simple',
    dmg1: '1d4',
    dmgType: 'B',
    property: ['Dup|TST', 'Zz'],
  },
};

// The data's own property list: a name in `name` or in the first entry.
const ITEM_PROPERTIES: DataEntity[] = [
  { abbreviation: 'AF', source: 'DMG', entries: [{ type: 'entries', name: 'Ammunition' }] },
  { abbreviation: 'Dup', source: 'XTST', name: 'Other Book' },
  { abbreviation: 'Dup', source: 'TST', name: 'This Book' },
];

const ctx: EngineContext = {
  byType: (type) => (type === 'itemProperty' ? ITEM_PROPERTIES : []),
  get: (_t, name) => WEAPONS[name],
};

function abilities(str: number, dex: number): Record<Ability, DerivedAbility> {
  const out = {} as Record<Ability, DerivedAbility>;
  for (const a of ['str', 'dex', 'con', 'int', 'wis', 'cha'] as Ability[]) {
    const mod = a === 'str' ? str : a === 'dex' ? dex : 0;
    out[a] = { value: 10, base: 10, overridden: false, parts: [], mod };
  }
  return out;
}

function docWith(name: string): CharacterDoc {
  const d = newCharacterDoc('c', 'H', 't');
  d.equipment = [{ id: 'e1', ref: { name, source: 'T' }, qty: 1, equipped: true, attuned: false }];
  return d;
}

function attacks(
  d: CharacterDoc,
  abils: Record<Ability, DerivedAbility>,
  profBonus = 2,
  weaponProfs: string[] = ['martial weapons', 'simple weapons'],
  effects: EffectInput[] = [],
) {
  return calcAttacks(d, new Collector(d, ctx), effects, abils, profBonus, weaponProfs);
}

const row = (rows: ReturnType<typeof attacks>, label: string) =>
  rows.find((r) => r.label === label);

describe('calcAttacks', () => {
  it('a proficient melee weapon uses STR + proficiency and shows versatile damage', () => {
    const r = row(attacks(docWith('Longsword'), abilities(3, 1)), 'Longsword');
    expect(r?.toHit.value).toBe(5); // str 3 + prof 2
    expect(r?.damage).toBe('1d8+3');
    expect(r?.versatileDamage).toBe('1d10+3');
    expect(r?.damageType).toBe('slashing');
    expect(r?.properties).toContain('versatile');
  });

  it('rolls a damage rider apart from the weapon die, with neither the ability modifier nor the magic bonus', () => {
    const r = row(attacks(docWith('Flame Sword'), abilities(3, 1)), 'Flame Sword');
    expect(r?.damage).toBe('1d6+4'); // str 3 + magic 1
    expect(r?.extraDamage).toEqual([{ dice: '1d4', damageType: 'fire' }]);
  });

  it('accepts a lone rider object and a damage type already spelled out', () => {
    expect(row(attacks(docWith('Frost Axe'), abilities(3, 1)), 'Frost Axe')?.extraDamage).toEqual([
      { dice: '1d6', damageType: 'cold' },
    ]);
  });

  it('holds back the riders of a weapon that asks for attunement until it is attuned', () => {
    const d = docWith('Bound Flame Sword');
    expect(row(attacks(d, abilities(3, 1)), 'Bound Flame Sword')?.extraDamage).toEqual([]);
    const sword = d.equipment[0];
    if (sword === undefined) throw new Error('the doc has no sword');
    sword.attuned = true;
    expect(row(attacks(d, abilities(3, 1)), 'Bound Flame Sword')?.extraDamage).toEqual([
      { dice: '2d6', damageType: 'fire' },
    ]);
  });

  it('leaves an ordinary weapon with no riders', () => {
    expect(row(attacks(docWith('Longsword'), abilities(3, 1)), 'Longsword')?.extraDamage).toEqual(
      [],
    );
  });

  it("names a property the common ones lack from the data's own list", () => {
    const r = row(attacks(docWith('Revolver'), abilities(0, 2)), 'Revolver');
    expect(r?.properties).toEqual(['ammunition', 'reload']);
  });

  it('names a mastery only for a kind of weapon the character has mastered', () => {
    const mastered: EffectInput[] = [
      {
        kind: 'weaponMastery',
        name: 'Revolver',
        origin: { label: 'Weapon Mastery', uid: 'f', type: 'class' },
      },
    ];
    const props = (effects: EffectInput[]) =>
      row(attacks(docWith('Revolver'), abilities(0, 2), 2, undefined, effects), 'Revolver')
        ?.properties;
    expect(props(mastered)).toEqual(['ammunition', 'reload', 'mastery: sap']);
    expect(props([])).not.toContain('mastery: sap');
  });

  it('counts a named magic weapon as the kind its base item is', () => {
    const mastered: EffectInput[] = [
      {
        kind: 'weaponMastery',
        name: 'Revolver',
        origin: { label: 'Weapon Mastery', uid: 'f', type: 'class' },
      },
    ];
    const r = row(
      attacks(docWith('Sapping Revolver'), abilities(0, 2), 2, undefined, mastered),
      'Sapping Revolver',
    );
    expect(r?.properties).toContain('mastery: sap');
  });

  it('waits for the pick on a mastery written as an object with no note', () => {
    const mastered: EffectInput[] = [
      {
        kind: 'weaponMastery',
        name: 'Plain Blade',
        origin: { label: 'Weapon Mastery', uid: 'f', type: 'class' },
      },
    ];
    const props = (effects: EffectInput[]) =>
      row(attacks(docWith('Plain Blade'), abilities(0, 2), 2, undefined, effects), 'Plain Blade')
        ?.properties;
    expect(props([])).toEqual([]);
    expect(props(mastered)).toEqual(['mastery: nick']);
  });

  it("takes a property's name from the weapon's book, and shows a code nothing names", () => {
    const r = row(attacks(docWith('Relic'), abilities(0, 0)), 'Relic');
    expect(r?.properties).toEqual(['this book', 'Zz']);
  });

  it('names a mastery written as an object with a note, mastered or not', () => {
    const r = row(attacks(docWith('Mind Blade'), abilities(0, 3)), 'Mind Blade');
    expect(r?.properties).toEqual(['finesse', 'thrown', 'mastery: vex']);
    const mastered: EffectInput[] = [
      {
        kind: 'weaponMastery',
        name: 'Mind Blade',
        origin: { label: 'Weapon Mastery', uid: 'f', type: 'class' },
      },
    ];
    const m = row(
      attacks(docWith('Mind Blade'), abilities(0, 3), 2, undefined, mastered),
      'Mind Blade',
    );
    expect(m?.properties).toEqual(['finesse', 'thrown', 'mastery: vex']);
  });

  it('names a mastered kind only on a weapon the character is proficient with', () => {
    const mastered: EffectInput[] = [
      {
        kind: 'weaponMastery',
        name: 'Revolver',
        origin: { label: 'Weapon Master', uid: 'f', type: 'feat' },
      },
    ];
    const r = row(attacks(docWith('Revolver'), abilities(0, 2), 2, [], mastered), 'Revolver');
    expect(r?.properties).not.toContain('mastery: sap');
  });

  it('a finesse weapon uses the higher of STR/DEX', () => {
    expect(row(attacks(docWith('Rapier'), abilities(0, 4)), 'Rapier')?.toHit.value).toBe(6); // dex 4 + prof 2
    expect(row(attacks(docWith('Rapier'), abilities(3, 1)), 'Rapier')?.toHit.value).toBe(5); // str 3 + prof 2
  });

  it('a ranged weapon uses DEX', () => {
    const r = row(attacks(docWith('Shortbow'), abilities(3, 2)), 'Shortbow');
    expect(r?.toHit.value).toBe(4); // dex 2 + prof 2
    expect(r?.range).toBe('80/320 ft.');
  });

  it('drops proficiency when the category is not on the list', () => {
    expect(
      row(attacks(docWith('Longsword'), abilities(3, 1), 2, ['simple weapons']), 'Longsword')?.toHit
        .value,
    ).toBe(3);
  });

  it('reads a category however the list spells it', () => {
    for (const spelled of ['martial', 'Martial', 'martial weapon', 'Martial Weapons']) {
      const rows = attacks(docWith('Longsword'), abilities(3, 1), 2, [spelled]);
      expect(row(rows, 'Longsword')?.toHit.value).toBe(5);
    }
  });

  it('does not take a sentence for the category it starts with', () => {
    const rows = attacks(docWith('Longsword'), abilities(3, 1), 2, [
      'Martial weapons that have the Light property',
    ]);
    expect(row(rows, 'Longsword')?.toHit.value).toBe(3);
  });

  describe('a proficiency filter', () => {
    const toHit = (weapon: string, filter: string) =>
      row(
        attacks(
          docWith(weapon),
          abilities(0, 0),
          2,
          [],
          [{ kind: 'weaponProfFilter', filter, origin }],
        ),
        weapon,
      )?.toHit.value;

    it('covers a weapon with any property it lists', () => {
      expect(toHit('Rapier', 'type=martial weapon|property=light;finesse')).toBe(2);
    });

    it('leaves out a weapon with none of them', () => {
      expect(toHit('Longsword', 'type=martial weapon|property=light;finesse')).toBe(0);
    });

    it('leaves out a weapon of another type, whatever its properties', () => {
      expect(toHit('Shortbow', 'type=martial weapon')).toBe(0);
    });

    it('with no property in it covers the whole type', () => {
      expect(toHit('Longsword', 'type=martial weapon')).toBe(2);
    });

    it('needs every type clause to hold, not only the first', () => {
      const martialRanged = 'type=martial weapon|type=ranged weapon';
      expect(toHit('Warbow', martialRanged)).toBe(2);
      expect(toHit('Longsword', martialRanged)).toBe(0);
      expect(toHit('Shortbow', martialRanged)).toBe(0);
    });

    it('leaves out a weapon with a property marked absent', () => {
      const light = 'type=martial weapon|type=melee weapon|property=!two-handed;!heavy';
      expect(toHit('Longsword', light)).toBe(2);
      expect(toHit('Rapier', light)).toBe(2);
      expect(toHit('Maul', light)).toBe(0);
      expect(toHit('Double Blade', light)).toBe(0);
      expect(toHit('Heavy Pick', light)).toBe(0);
      expect(toHit('Warbow', light)).toBe(0);
    });

    it('still wants one listed property beside one marked absent', () => {
      expect(toHit('Rapier', 'property=finesse;!heavy')).toBe(2);
      expect(toHit('Longsword', 'property=finesse;!heavy')).toBe(0);
    });
  });

  it('applies scoped attack bonuses', () => {
    const effects: EffectInput[] = [{ origin, kind: 'attackBonus', scope: 'all', amount: 1 }];
    expect(
      row(
        attacks(docWith('Longsword'), abilities(3, 1), 2, ['martial weapons'], effects),
        'Longsword',
      )?.toHit.value,
    ).toBe(6);
  });

  it('gives a bonus on one weapon to that weapon alone', () => {
    const d = newCharacterDoc('c', 'H', 't');
    d.equipment = [
      { id: 'e1', ref: { name: 'Longsword', source: 'T' }, qty: 1, equipped: true, attuned: false },
      { id: 'e2', ref: { name: 'Rapier', source: 'T' }, qty: 1, equipped: true, attuned: false },
      {
        id: 'e3',
        ref: { name: 'Moon Blade', source: 'T' },
        qty: 1,
        equipped: true,
        attuned: false,
      },
    ];
    const spell: EffectOrigin = { label: 'Elemental Weapon', uid: 'a', type: 'active' };
    const rows = attacks(d, abilities(3, 1), 2, undefined, [
      { kind: 'attackBonus', scope: 'all', amount: 2, weapon: 'e1', origin: spell },
      {
        kind: 'damageDie',
        scope: 'all',
        dice: '2d4',
        damageType: 'cold',
        weapon: 'e1',
        origin: spell,
      },
    ]);
    expect(row(rows, 'Longsword')?.toHit.value).toBe(7);
    expect(row(rows, 'Longsword')?.extraDamage).toEqual([
      { dice: '2d4', damageType: 'cold', label: 'Elemental Weapon' },
    ]);
    expect(row(rows, 'Longsword')).toMatchObject({ weaponId: 'e1' });
    for (const other of ['Rapier', 'Unarmed Strike']) {
      expect(row(rows, other)?.toHit.value, other).toBe(5);
      expect(row(rows, other)?.extraDamage, other).toEqual([]);
    }
    // A magic item says so, for a spell that needs a nonmagical weapon.
    expect(row(rows, 'Moon Blade')?.magical).toBe(true);
    expect(row(rows, 'Longsword')?.magical).toBeUndefined();
    expect(row(rows, 'Unarmed Strike')?.weaponId).toBeUndefined();
  });

  it('gives a weapons-only die to carried weapons, not an unarmed strike or a natural weapon', () => {
    const smite: EffectOrigin = { label: 'Improved Divine Smite', uid: 'p', type: 'class' };
    const die = { kind: 'damageDie', scope: 'melee', dice: '1d8', damageType: 'radiant' } as const;
    const horns = {
      kind: 'naturalWeapon',
      label: 'Horns',
      dice: '1d6',
      damageType: 'piercing',
      ability: 'str',
      origin: smite,
    } as const;
    const riders = (weaponsOnly: boolean) =>
      attacks(docWith('Longsword'), abilities(3, 1), 2, undefined, [
        horns,
        { ...die, ...(weaponsOnly ? { weaponsOnly } : {}), origin: smite },
      ]).map((r) => [r.label, r.extraDamage.length]);
    expect(riders(true)).toEqual([
      ['Longsword', 1],
      ['Horns', 0],
      ['Unarmed Strike', 0],
    ]);
    expect(riders(false)).toEqual([
      ['Longsword', 1],
      ['Horns', 1],
      ['Unarmed Strike', 1],
    ]);
  });

  it('always includes an unarmed strike', () => {
    const r = row(attacks(newCharacterDoc('c', 'H', 't'), abilities(2, 0)), 'Unarmed Strike');
    expect(r?.toHit.value).toBe(4); // str 2 + prof 2
    expect(r?.damage).toBe('3'); // max(1, 1 + str 2)
  });

  it('renders a natural weapon as a proficient STR attack with its own die', () => {
    const effects: EffectInput[] = [
      {
        origin: { label: 'Satyr', uid: 'satyr|mot', type: 'race' },
        kind: 'naturalWeapon',
        label: 'Ram',
        dice: '1d4',
        damageType: 'bludgeoning',
        ability: 'str',
      },
    ];
    const r = row(attacks(newCharacterDoc('c', 'H', 't'), abilities(3, 0), 2, [], effects), 'Ram');
    expect(r?.toHit.value).toBe(5); // str 3 + prof 2 (unarmed strikes are always proficient)
    expect(r?.damage).toBe('1d4+3');
    expect(r?.damageType).toBe('bludgeoning');
    expect(r?.properties).toContain('natural weapon');
  });

  it('uses the stated ability for a natural weapon that is not STR-based', () => {
    // A Dhampir's bite adds CON, not STR.
    const doc = newCharacterDoc('c', 'H', 't');
    const abils = abilities(3, 0);
    abils.con = { ...abils.con, mod: 4 };
    const effects: EffectInput[] = [
      {
        origin: { label: 'Dhampir', uid: 'dhampir|rhw', type: 'race' },
        kind: 'naturalWeapon',
        label: 'Vampiric Bite',
        dice: '1d4',
        damageType: 'piercing',
        ability: 'con',
      },
    ];
    const r = row(attacks(doc, abils, 2, [], effects), 'Vampiric Bite');
    expect(r?.toHit.value).toBe(6); // con 4 + prof 2, NOT str 3
    expect(r?.damage).toBe('1d4+4');
  });

  it('folds an unarmed upgrade into the unarmed strike instead of adding a row', () => {
    const effects: EffectInput[] = [
      {
        origin: { label: 'Unarmed Fighting', uid: 'unarmed fighting|xphb', type: 'feat' },
        kind: 'unarmedDamage',
        label: 'Unarmed Fighting',
        dice: '1d6',
      },
    ];
    const rows = attacks(newCharacterDoc('c', 'H', 't'), abilities(3, 0), 2, [], effects);
    expect(rows.filter((r) => r.label === 'Unarmed Fighting')).toHaveLength(0);
    const unarmed = row(rows, 'Unarmed Strike');
    expect(unarmed?.damage).toBe('1d6+3'); // not the flat 4 it would be alone
    expect(unarmed?.properties).toContain('unarmed fighting');
  });

  it('keeps the biggest die when several features enlarge the punch', () => {
    const mk = (label: string, dice: string): EffectInput => ({
      origin: { label, uid: label.toLowerCase(), type: 'feat' },
      kind: 'unarmedDamage',
      label,
      dice,
    });
    const rows = attacks(
      newCharacterDoc('c', 'H', 't'),
      abilities(3, 0),
      2,
      [],
      [mk('Tavern Brawler', '1d4'), mk('Unarmed Fighting', '1d6')],
    );
    expect(row(rows, 'Unarmed Strike')?.damage).toBe('1d6+3');
  });

  describe('a punch that may use Dexterity (Martial Arts)', () => {
    type Punch = Extract<EffectInput, { kind: 'unarmedDamage' }>;
    const martialArts = (over: Partial<Punch> = {}): Punch => ({
      origin: { label: 'Martial Arts', uid: 'martial arts|monk', type: 'class' },
      kind: 'unarmedDamage',
      label: 'Martial Arts',
      dice: '1d6',
      finesse: true,
      unless: 'armorOrShield',
      ...over,
    });
    const punch = (d: CharacterDoc, str: number, dex: number, effects: EffectInput[]) =>
      row(attacks(d, abilities(str, dex), 2, [], effects), 'Unarmed Strike');

    it('rolls its die with DEX when DEX is higher', () => {
      const r = punch(newCharacterDoc('c', 'H', 't'), 0, 4, [martialArts()]);
      expect(r?.ability).toBe('dex');
      expect(r?.toHit.value).toBe(6); // dex 4 + prof 2
      expect(r?.damage).toBe('1d6+4');
      expect(r?.properties).toEqual(['martial arts']);
    });

    it('stays on STR when STR is higher or the two tie', () => {
      const higher = punch(newCharacterDoc('c', 'H', 't'), 3, 1, [martialArts()]);
      expect(higher?.ability).toBe('str');
      expect(higher?.damage).toBe('1d6+3');
      const tie = punch(newCharacterDoc('c', 'H', 't'), 2, 2, [martialArts()]);
      expect(tie?.ability).toBe('str');
      expect(tie?.damage).toBe('1d6+2');
    });

    it('keeps DEX when a bigger die from another feature wins', () => {
      const fighting: EffectInput = {
        origin: { label: 'Unarmed Fighting', uid: 'unarmed fighting|xphb', type: 'feat' },
        kind: 'unarmedDamage',
        label: 'Unarmed Fighting',
        dice: '1d8',
      };
      const r = punch(newCharacterDoc('c', 'H', 't'), 0, 4, [
        martialArts({ dice: '1d4' }),
        fighting,
      ]);
      expect(r?.ability).toBe('dex');
      expect(r?.damage).toBe('1d8+4');
      expect(r?.properties).toEqual(['unarmed fighting']);
    });

    it('gives neither its die nor DEX in armor or with a shield', () => {
      for (const gear of ['Leather Armor', 'Shield']) {
        const r = punch(docWith(gear), 0, 4, [martialArts()]);
        expect(r?.ability, gear).toBe('str');
        expect(r?.damage, gear).toBe('1');
        expect(r?.properties, gear).toEqual([]);
      }
      // A die with no `unless` still counts in armor.
      const brawler: EffectInput = {
        origin: { label: 'Tavern Brawler', uid: 'tavern brawler|xphb', type: 'feat' },
        kind: 'unarmedDamage',
        label: 'Tavern Brawler',
        dice: '1d4',
      };
      expect(punch(docWith('Leather Armor'), 0, 4, [martialArts(), brawler])?.damage).toBe('1d4');
    });

    it('leaves weapons and natural weapons on their own ability', () => {
      const ram: EffectInput = {
        origin: { label: 'Satyr', uid: 'satyr|mot', type: 'race' },
        kind: 'naturalWeapon',
        label: 'Ram',
        dice: '1d4',
        damageType: 'bludgeoning',
        ability: 'str',
      };
      const rows = attacks(docWith('Longsword'), abilities(0, 4), 2, [], [martialArts(), ram]);
      expect(row(rows, 'Longsword')?.ability).toBe('str');
      expect(row(rows, 'Ram')?.ability).toBe('str');
      expect(row(rows, 'Unarmed Strike')?.ability).toBe('dex');
    });
  });

  it('surfaces a custom-item attack verbatim', () => {
    const d = newCharacterDoc('c', 'H', 't');
    d.equipment = [
      {
        id: 'c1',
        custom: { name: 'Laser', attack: { toHitBonus: 7, damage: '2d6', damageType: 'fire' } },
        qty: 1,
        equipped: true,
        attuned: false,
      },
    ];
    const r = row(attacks(d, abilities(0, 0)), 'Laser');
    expect(r?.toHit.value).toBe(7);
    expect(r?.damage).toBe('2d6');
  });
});
