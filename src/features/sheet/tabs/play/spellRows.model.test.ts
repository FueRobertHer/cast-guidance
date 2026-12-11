// One spell row's model (`spellRowModel`), which Play's spell card, Play's
// granted spells and the Spells tab all draw from: the rail and the filter
// read one casting time, the verbal warning reads the conditions, and the
// spell attack takes the class's modifier or the grant's.
import { describe, expect, it } from 'vitest';
import type { Entity } from '@/data5e/copyMod';
import {
  type CharacterDoc,
  type DerivedSheet,
  type DerivedValue,
  newCharacterDoc,
  type SpellcastingBlock,
} from '@/engine/types';
import type { SpellCast } from '@/features/sheet/castPlan';
import type { RitualWay } from '@/features/sheet/castResources';
import { spellAttackTest, spellRowModel } from './spellRows';

const num = (value: number): DerivedValue => ({ value, base: value, overridden: false, parts: [] });

const block = {
  classUid: 'mage|tst',
  className: 'Mage',
  ability: 'int',
  attackMod: num(7),
  saveDc: num(15),
} as unknown as SpellcastingBlock;

const sheet = {
  profBonus: num(3),
  abilities: { cha: { mod: 2 }, int: { mod: 4 } },
} as unknown as DerivedSheet;

type Grant = DerivedSheet['grantedSpells'][number];
const grant = (over: Partial<Grant>): Grant =>
  ({ name: 'Bolt', source: 'TST', origin: 'Gift', ...over }) as Grant;

const bolt: Entity = {
  name: 'Bolt',
  level: 1,
  time: [{ number: 1, unit: 'action' }],
  components: { v: true, s: true },
  spellAttack: ['R'],
  duration: [{ type: 'timed', duration: { type: 'minute', amount: 1 }, concentration: true }],
};

function castOf(
  doc: CharacterDoc,
  ritual?: RitualWay,
  concentration = true,
): Pick<SpellCast, 'doc' | 'sheet' | 'info' | 'ritual'> {
  return { doc, sheet, info: { name: 'Bolt', source: 'TST', concentration }, ritual };
}

const doc = () => newCharacterDoc('c1', 'Quill', 't');
const speaking = { noVerbal: [] };

describe('a spell row’s rail and time', () => {
  it('marks the slice of the turn its casting time takes', () => {
    const m = spellRowModel(bolt, castOf(doc()), { block }, speaking);
    expect(m.rail).toBe('action');
    expect(m.time).toBe('action');
    expect(m.longTime).toBeUndefined();
    expect(m.level).toBe(1);
  });

  it('leaves the rail empty for a cast longer than a turn, and says how long', () => {
    const rite: Entity = { name: 'Rite', level: 1, time: [{ number: 10, unit: 'minute' }] };
    const m = spellRowModel(rite, castOf(doc()), { block }, speaking);
    expect(m.rail).toBeUndefined();
    expect(m.time).toBe('longer');
    expect(m.longTime).toBe('10 min');
  });

  it('leaves the rail empty for a spell cast only as a ritual, on any surface', () => {
    for (const where of [{ block }, { grant: grant({}) }]) {
      const m = spellRowModel(bolt, castOf(doc(), 'only'), where, speaking);
      expect(m.rail).toBeUndefined();
      expect(m.time).toBe('longer');
      expect(m.ritual).toBe('only');
    }
    expect(spellRowModel(bolt, castOf(doc(), 'also'), { block }, speaking).rail).toBe('action');
  });

  it('knows nothing of a spell no file holds', () => {
    const m = spellRowModel(undefined, castOf(doc(), undefined, false), { block }, speaking);
    expect(m).toMatchObject({
      level: undefined,
      time: undefined,
      rail: undefined,
      concentration: false,
      verbalBlock: undefined,
      attack: undefined,
    });
  });
});

describe('a spell row’s marks', () => {
  it('warns of a verbal component only while a condition stops speech', () => {
    const stunned = { noVerbal: ['Stunned', 'Paralyzed'] };
    expect(spellRowModel(bolt, castOf(doc()), { block }, stunned).verbalBlock).toBe(
      "Stunned, Paralyzed: you can't speak, and this spell has a verbal component",
    );
    expect(spellRowModel(bolt, castOf(doc()), { block }, speaking).verbalBlock).toBeUndefined();
    const silent: Entity = { ...bolt, components: { s: true } };
    expect(spellRowModel(silent, castOf(doc()), { block }, stunned).verbalBlock).toBeUndefined();
  });

  it('runs while the character concentrates on it, by name', () => {
    const d = doc();
    expect(spellRowModel(bolt, castOf(d), { block }, speaking).running).toBe(false);
    d.play.concentratingOn = { label: 'bolt' };
    const m = spellRowModel(bolt, castOf(d), { block }, speaking);
    expect(m.running).toBe(true);
    expect(m.concentration).toBe(true);
  });
});

describe('a spell row’s attack', () => {
  it('rolls with the class’s modifier on a class’s row', () => {
    expect(spellRowModel(bolt, castOf(doc()), { block }, speaking).attack).toEqual({
      modifier: 7,
      expr: '1d20+7',
      range: 'ranged',
    });
  });

  it('rolls with the grant’s own numbers, or makes none where it has none', () => {
    const byAbility = spellRowModel(
      bolt,
      castOf(doc()),
      { grant: grant({ ability: 'cha' }) },
      speaking,
    );
    expect(byAbility.attack).toEqual({ modifier: 5, expr: '1d20+5', range: 'ranged' });
    const fixed = spellRowModel(bolt, castOf(doc()), { grant: grant({ attack: -1 }) }, speaking);
    expect(fixed.attack?.expr).toBe('1d20-1');
    expect(
      spellRowModel(bolt, castOf(doc()), { grant: grant({}) }, speaking).attack,
    ).toBeUndefined();
  });

  it('makes none for a spell that makes no spell attack', () => {
    const plain: Entity = { ...bolt, spellAttack: undefined };
    expect(spellRowModel(plain, castOf(doc()), { block }, speaking).attack).toBeUndefined();
  });

  it('is a spell attack of its class and ability to an effect’s filter, ranged where it is', () => {
    const attack = { modifier: 7, expr: '1d20+7', range: 'melee' as const };
    expect(spellAttackTest(attack, 'Mage', 'int')).toEqual({
      kind: 'attack',
      attack: 'spell',
      className: 'Mage',
      ability: 'int',
      range: 'melee',
    });
    expect(
      spellAttackTest({ ...attack, range: undefined }, undefined, undefined),
    ).not.toHaveProperty('range');
  });
});
