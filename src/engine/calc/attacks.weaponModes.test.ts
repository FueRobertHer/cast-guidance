// A weapon's ways to attack: one-handed, two-handed, thrown and in the off
// hand, each with the damage bonuses that reach it (Dueling, Thrown Weapon
// Fighting, Rage by edition), and the converted items whose dice sit in the
// other field or are missing.
import { describe, expect, it } from 'vitest';
import { Collector } from '../effects/base';
import {
  type Ability,
  type DataEntity,
  type DerivedAbility,
  type EffectInput,
  type EffectOrigin,
  type EngineContext,
  newCharacterDoc,
} from '../types';
import { calcAttacks } from './attacks';

const WEAPONS: Record<string, DataEntity> = {
  Dart: {
    name: 'Dart',
    type: 'R',
    weaponCategory: 'simple',
    dmg1: '1d4',
    dmgType: 'P',
    property: ['F', 'T'],
    range: '20/60',
  },
  Handaxe: {
    name: 'Handaxe',
    type: 'M',
    weaponCategory: 'simple',
    dmg1: '1d6',
    dmgType: 'S',
    property: ['L', 'T'],
    range: '20/60',
  },
  Spear: {
    name: 'Spear',
    type: 'M',
    weaponCategory: 'simple',
    dmg1: '1d6',
    dmg2: '1d8',
    dmgType: 'P',
    property: ['T', 'V'],
    range: '20/60',
  },
  Longsword: {
    name: 'Longsword',
    type: 'M',
    weaponCategory: 'martial',
    dmg1: '1d8',
    dmg2: '1d10',
    dmgType: 'S',
    property: ['V'],
  },
  Maul: {
    name: 'Maul',
    type: 'M',
    weaponCategory: 'martial',
    dmg1: '2d6',
    dmgType: 'B',
    property: ['H', '2H'],
  },
  // Converted items: a two-handed weapon whose die is in `dmg2` alone...
  'Hewn Greatsword': {
    name: 'Hewn Greatsword',
    type: 'M',
    weaponCategory: 'martial',
    dmg2: '2d6',
    dmgType: 'S',
    property: ['H', '2H'],
  },
  // ...one marked versatile with no second die...
  'Odd Staff': {
    name: 'Odd Staff',
    type: 'M',
    weaponCategory: 'simple',
    dmg1: '1d6',
    dmgType: 'B',
    property: ['V'],
  },
  // ...two dice and no versatile mark...
  'Twin Blade': {
    name: 'Twin Blade',
    type: 'M',
    weaponCategory: 'martial',
    dmg1: '1d6',
    dmg2: '1d8',
    dmgType: 'S',
  },
  // ...a ranged weapon with a second die...
  'Brace Crossbow': {
    name: 'Brace Crossbow',
    type: 'R',
    weaponCategory: 'martial',
    dmg1: '1d6',
    dmg2: '1d8',
    dmgType: 'P',
    property: ['A', 'V'],
    range: '30/120',
  },
  // ...a two-handed melee weapon that is also thrown (homebrew)...
  'Great Harpoon': {
    name: 'Great Harpoon',
    type: 'M',
    weaponCategory: 'martial',
    dmg1: '1d10',
    dmgType: 'P',
    property: ['2H', 'T'],
    range: '20/60',
  },
  // ...and a thrown one with no range written.
  Hurlstone: {
    name: 'Hurlstone',
    type: 'M',
    weaponCategory: 'simple',
    dmg1: '1d4',
    dmgType: 'B',
    property: ['T'],
  },
  // A net deals no damage: the 2014 Net has no die, its +1 a die of "0".
  Net: {
    name: 'Net',
    type: 'R',
    weaponCategory: 'martial',
    dmgType: 'B',
    property: ['S', 'T'],
    range: '5/15',
  },
  'Net +1': {
    name: 'Net +1',
    type: 'R',
    weaponCategory: 'martial',
    dmg1: '0',
    dmgType: 'B',
    bonusWeapon: '+1',
    rarity: 'uncommon',
    property: ['S', 'T'],
    range: '5/15',
  },
};

const ctx: EngineContext = { byType: () => [], get: (_t, name) => WEAPONS[name] };

function abilities(str: number, dex: number): Record<Ability, DerivedAbility> {
  const out = {} as Record<Ability, DerivedAbility>;
  for (const a of ['str', 'dex', 'con', 'int', 'wis', 'cha'] as Ability[]) {
    const mod = a === 'str' ? str : a === 'dex' ? dex : 0;
    out[a] = { value: 10, base: 10, overridden: false, parts: [], mod };
  }
  return out;
}

const fx = (label: string): EffectOrigin => ({ label, uid: label.toLowerCase(), type: 'feat' });
const dueling: EffectInput = {
  origin: fx('Dueling'),
  kind: 'damageBonus',
  scope: 'melee',
  amount: 2,
  oneHandedOnly: true,
};
const thrownFighting: EffectInput = {
  origin: fx('Thrown Weapon Fighting'),
  kind: 'damageBonus',
  scope: 'all',
  amount: 2,
  thrownOnly: true,
};
const rage2014: EffectInput = {
  origin: fx('Rage'),
  kind: 'damageBonus',
  scope: 'melee',
  attackScope: 'melee',
  amount: 2,
  ability: 'str',
};
const rage2024: EffectInput = {
  origin: fx('Rage'),
  kind: 'damageBonus',
  scope: 'all',
  amount: 2,
  ability: 'str',
};

/** The row of `name`, carried alone, under `effects`. */
function rowOf(name: string, effects: EffectInput[] = [], str = 3, dex = 1) {
  const d = newCharacterDoc('c', 'H', 't');
  d.equipment = [{ id: 'e1', ref: { name, source: 'T' }, qty: 1, equipped: true, attuned: false }];
  const rows = calcAttacks(d, new Collector(d, ctx), effects, abilities(str, dex), 2, [
    'simple weapons',
    'martial weapons',
  ]);
  const r = rows.find((x) => x.label === name);
  if (r === undefined) throw new Error(`no row for ${name}`);
  return r;
}

describe('a dart', () => {
  it('is finesse before ranged: the higher of STR and DEX, a tie on STR', () => {
    expect(rowOf('Dart', [], 3, 1).ability).toBe('str');
    expect(rowOf('Dart', [], 3, 1).damage).toBe('1d4+3');
    expect(rowOf('Dart', [], 1, 3).ability).toBe('dex');
    expect(rowOf('Dart', [], 2, 2).ability).toBe('str');
  });

  it('is thrown as it attacks, so Thrown Weapon Fighting adds with no mode to pick', () => {
    const dart = rowOf('Dart', [thrownFighting]);
    expect(dart.damage).toBe('1d4+5');
    expect(dart.damageFrom).toEqual(['Thrown Weapon Fighting']);
    // A ranged weapon has no thrown way apart from its shot.
    expect(dart.thrown).toBeUndefined();
    expect(dart.twoHanded).toBeUndefined();
  });
});

describe('Thrown Weapon Fighting', () => {
  it('adds on a melee weapon thrown, never in hand', () => {
    const axe = rowOf('Handaxe', [thrownFighting]);
    expect(axe.damage).toBe('1d6+3');
    expect(axe.damageFrom).toBeUndefined();
    expect(axe.thrown).toEqual({ damage: '1d6+5', damageFrom: ['Thrown Weapon Fighting'] });
  });

  it('adds nothing to a net, whose hit deals no damage of its own', () => {
    expect(rowOf('Net', [thrownFighting]).damageFrom).toBeUndefined();
    const plusOne = rowOf('Net +1', [thrownFighting]);
    expect(plusOne.damageFrom).toBeUndefined();
    // DEX +1 and its own +1, and no +2.
    expect(plusOne.damage).toBe('0+2');
  });
});

describe('Dueling', () => {
  it('adds one-handed and thrown, never two-handed or in the off hand', () => {
    const spear = rowOf('Spear', [dueling]);
    expect(spear.damage).toBe('1d6+5');
    expect(spear.twoHanded).toEqual({ damage: '1d8+3' });
    expect(spear.versatileDamage).toBe('1d8+3');
    expect(spear.thrown).toEqual({ damage: '1d6+5', damageFrom: ['Dueling'] });
    // The off hand drops a positive modifier and Dueling, unless a feature gives the modifier back.
    expect(spear.offHand?.oneHanded.damage).toBe('1d6');
    expect(spear.offHand?.oneHanded.withAbility.damage).toBe('1d6+3');
    expect(spear.offHand?.thrown?.damage).toBe('1d6');
    expect(spear.offHand?.thrown?.withAbility.damageFrom).toBeUndefined();
  });

  it('adds nothing to a weapon that needs two hands, even when thrown', () => {
    const maul = rowOf('Maul', [dueling]);
    expect(maul.damage).toBe('2d6+3');
    expect(maul.offHand).toBeUndefined();
    const harpoon = rowOf('Great Harpoon', [dueling]);
    expect(harpoon.damage).toBe('1d10+3');
    expect(harpoon.thrown).toEqual({ damage: '1d10+3' });
  });
});

describe('Rage on a thrown weapon', () => {
  it('drops in 2014, a melee weapon attack alone', () => {
    const axe = rowOf('Handaxe', [rage2014]);
    expect(axe.damage).toBe('1d6+5');
    expect(axe.thrown).toEqual({ damage: '1d6+3' });
    // Rage stays in the off hand: only the ability modifier goes.
    expect(axe.offHand?.oneHanded).toMatchObject({ damage: '1d6+2', damageFrom: ['Rage'] });
    expect(axe.offHand?.thrown?.damage).toBe('1d6');
  });

  it('stays in 2024, any attack made with Strength', () => {
    const axe = rowOf('Handaxe', [rage2024]);
    expect(axe.damage).toBe('1d6+5');
    expect(axe.thrown).toEqual({ damage: '1d6+5', damageFrom: ['Rage'] });
  });
});

describe('the off hand', () => {
  it('keeps a negative modifier, and the weapon’s magic', () => {
    const axe = rowOf('Handaxe', [], -1, 0);
    expect(axe.offHand?.oneHanded.damage).toBe('1d6-1');
    expect(axe.offHand?.oneHanded.withAbility.damage).toBe('1d6-1');
  });
});

describe('a converted weapon', () => {
  it('takes its die from dmg2 when dmg1 is missing, and is no versatile weapon', () => {
    const sword = rowOf('Hewn Greatsword');
    expect(sword.damage).toBe('2d6+3');
    expect(sword.versatileDamage).toBeUndefined();
    expect(sword.twoHanded).toBeUndefined();
  });

  it('marked versatile with no second die offers no two-handed way', () => {
    const staff = rowOf('Odd Staff');
    expect(staff.damage).toBe('1d6+3');
    expect(staff.twoHanded).toBeUndefined();
    expect(staff.versatileDice).toBeUndefined();
  });

  it('with two dice and no versatile mark is versatile by its dice', () => {
    const blade = rowOf('Twin Blade');
    expect(blade.versatileDice).toEqual({ oneHanded: '1d6', twoHanded: '1d8' });
    expect(blade.twoHanded?.damage).toBe('1d8+3');
  });

  it('ranged and versatile has a two-handed way and no thrown one', () => {
    const bow = rowOf('Brace Crossbow', [], 0, 2);
    expect(bow.damage).toBe('1d6+2');
    expect(bow.twoHanded?.damage).toBe('1d8+2');
    expect(bow.thrown).toBeUndefined();
  });

  it('thrown with no range still has a thrown way', () => {
    const stone = rowOf('Hurlstone', [thrownFighting]);
    expect(stone.range).toBeUndefined();
    expect(stone.thrown?.damage).toBe('1d4+5');
  });
});
