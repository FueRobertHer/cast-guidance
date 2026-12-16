import { describe, expect, it } from 'vitest';
import {
  AS_WRITTEN,
  guidanceVersion,
  readSpellAttackRules,
  readTableRules,
  TABLE_RULES,
} from './castGuidance';

describe('table rules', () => {
  it('takes the first value of each rule as written, in both editions', () => {
    for (const edition of ['2014', '2024'] as const) {
      for (const [id, values] of Object.entries(TABLE_RULES)) {
        expect(AS_WRITTEN[edition][id as keyof typeof TABLE_RULES]).toBe(values[0]);
      }
    }
  });

  it('reads known rules with known values, and says what else it found', () => {
    const read = readTableRules(
      JSON.parse(
        '{"restLength":"gritty","critDamage":"maxPlusRoll","flanking":"sometimes","encumbrance":"variant","__proto__":"x","oneUseDice":2}',
      ),
    );
    expect(read.rules).toEqual({ restLength: 'gritty', critDamage: 'maxPlusRoll' });
    expect(read.problems).toEqual([
      'table rules: flanking is one of off, advantage, plusTwo',
      'table rules: unknown rule "encumbrance"',
      'table rules: unknown rule "__proto__"',
      'table rules: oneUseDice is one of after, before',
    ]);
  });

  it('reads nothing from no rules, and says so for something that is not a set of rules', () => {
    expect(readTableRules(undefined)).toEqual({ rules: {}, problems: [] });
    expect(readTableRules(['gritty']).problems).toEqual(['table rules: not a list of rules']);
  });
});

describe('guidanceVersion', () => {
  it('takes a whole version up to the one this build reads', () => {
    expect(guidanceVersion({ v: 1 })).toEqual({ v: 1 });
    for (const v of [undefined, 0, 1.5, '1', -1]) {
      expect(guidanceVersion({ v })).toEqual({
        problem: 'its mechanics have no version, so they do not count',
      });
    }
    expect(guidanceVersion({ v: 2 })).toEqual({
      problem: 'made with a newer Cast Guidance: update to use its mechanics',
    });
    expect(guidanceVersion(JSON.parse('{"__proto__":{"v":1}}'))).toHaveProperty('problem');
  });
});

describe('readSpellAttackRules', () => {
  const read = (spellAttack: unknown, v: unknown = 1) => readSpellAttackRules({ v, spellAttack });

  it('reads every field in its bounds', () => {
    expect(
      read({
        count: 3,
        morePerSlot: 1,
        unit: ' dart ',
        upTo: true,
        distinctTargets: true,
        critFrom: 18,
        critDice: ' 5d4 ',
        allMissOnOne: { selfDamagePerAttack: 1, damageType: 'Force' },
      }),
    ).toEqual({
      count: 3,
      morePerSlot: 1,
      unit: 'dart',
      upTo: true,
      distinctTargets: true,
      critFrom: 18,
      critDice: '5d4',
      allMissOnOne: { selfDamagePerAttack: 1, damageType: 'force' },
    });
    expect(read({ count: { byLevel: { '1': 1, '05': 2, '11': 3, '17': 4 } } })).toEqual({
      count: { byLevel: { '1': 1, '5': 2, '11': 3, '17': 4 } },
    });
    // All miss on a 1, with no damage to the caster.
    expect(read({ allMissOnOne: {} })).toEqual({ allMissOnOne: {} });
    expect(read({ critDice: '2d6+1d4+3' })).toEqual({ critDice: '2d6+1d4+3' });
  });

  it('reads nothing from guidance of no version or a newer one', () => {
    expect(readSpellAttackRules({ spellAttack: { count: 3 } })).toBeUndefined();
    expect(read({ count: 3 }, 2)).toBeUndefined();
    expect(read({ count: 3 }, 1.5)).toBeUndefined();
    expect(readSpellAttackRules(undefined)).toBeUndefined();
    expect(readSpellAttackRules([{ v: 1 }])).toBeUndefined();
    expect(readSpellAttackRules({ v: 1 })).toBeUndefined();
  });

  it('leaves out each field past its bounds, and is undefined when none is left', () => {
    expect(
      read({
        count: 21,
        morePerSlot: 11,
        unit: 'a'.repeat(21),
        upTo: 'yes',
        distinctTargets: 'no',
        critFrom: 1,
        critDice: '',
      }),
    ).toBeUndefined();
    expect(read({ count: 0 })).toBeUndefined();
    expect(read({ count: 2.5 })).toBeUndefined();
    expect(read({ morePerSlot: -1 })).toBeUndefined();
    expect(read({ critFrom: 21 })).toBeUndefined();
    expect(read({ unit: 'ray<script>' })).toBeUndefined();
    expect(read({ unit: '   ' })).toBeUndefined();
    expect(
      read({ count: { byLevel: { '0': 2, '21': 2, x: 2, '5': 0, '11': 21 } } }),
    ).toBeUndefined();
    expect(read({ count: { byLevel: [2, 3] } })).toBeUndefined();
    expect(read({ morePerSlot: 0 })).toEqual({ morePerSlot: 0 });
  });

  it('keeps only dice that roll a die', () => {
    for (const critDice of ['5', '-1d4', '1d4×10', 'banana', '5d4+', 'x'.repeat(41), 7]) {
      expect(read({ critDice })).toBeUndefined();
    }
  });

  it('reads a misfire’s damage only in its bounds and of a known type', () => {
    expect(read({ allMissOnOne: { selfDamagePerAttack: 101, damageType: 'sonic' } })).toEqual({
      allMissOnOne: {},
    });
    expect(read({ allMissOnOne: { selfDamagePerAttack: 0 } })).toEqual({
      allMissOnOne: { selfDamagePerAttack: 0 },
    });
    expect(read({ allMissOnOne: true })).toBeUndefined();
    expect(read({ upTo: false, distinctTargets: false, allMissOnOne: false })).toEqual({
      upTo: false,
      distinctTargets: false,
      allMissOnOne: false,
    });
  });

  it('never reads what an object inherits, and never throws', () => {
    const hostile = JSON.parse('{"__proto__": {"count": 3}, "constructor": 1}');
    expect(read(hostile)).toBeUndefined();
    const table = JSON.parse('{"byLevel": {"__proto__": {"5": 2}}}');
    expect(read({ count: table })).toBeUndefined();
    const rows = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [String(i + 1), 2]));
    const many = read({ count: { byLevel: rows } });
    expect(many?.count).toEqual({ byLevel: expect.any(Object) });
    expect(
      Object.keys((many?.count as { byLevel: object } | undefined)?.byLevel ?? {}),
    ).toHaveLength(20);
    expect(() => read(null)).not.toThrow();
    expect(read('three')).toBeUndefined();
  });
});
