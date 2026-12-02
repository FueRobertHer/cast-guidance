// UX-001: the standard array was six free steppers with a sentence above them,
// so nothing kept the scores a permutation, and point buy said what was wrong
// only by turning a number red.
import { describe, expect, it } from 'vitest';
import { STANDARD_ARRAY } from '@/engine/calc/abilities';
import { ABILITIES } from '@/engine/types';
import {
  abilityIssue,
  assignRolledForClass,
  isStandardArray,
  keepsOnPointBuySwitch,
  matchesPool,
  pointBuyStatus,
  roll4d6DropLowest,
  rollAbilitySet,
  type Scores,
  standardInOrder,
  stepCost,
  swapRolled,
  swapStandard,
  swapTarget,
} from './abilityMethods';

const s = (
  str: number,
  dex: number,
  con: number,
  int: number,
  wis: number,
  cha: number,
): Scores => ({
  str,
  dex,
  con,
  int,
  wis,
  cha,
});
const sorted = (b: Scores) =>
  ABILITIES.map((a) => b[a])
    .sort((x, y) => y - x)
    .join('/');

describe('swapStandard', () => {
  it('keeps a permutation for every ability and value', () => {
    const start = s(13, 15, 8, 12, 14, 10);
    for (const a of ABILITIES) {
      for (const v of STANDARD_ARRAY) {
        const next = swapStandard(start, a, v);
        expect(next[a]).toBe(v);
        expect(sorted(next)).toBe('15/14/13/12/10/8');
        // Only the two abilities in the swap move.
        expect(ABILITIES.filter((b) => next[b] !== start[b]).length).toBeLessThanOrEqual(2);
      }
    }
  });

  it('gives the old holder the value it took from', () => {
    expect(swapStandard(standardInOrder(), 'cha', 15)).toEqual(s(8, 14, 13, 12, 10, 15));
  });

  it('changes nothing on scores that are not the array, or for a value not in it', () => {
    const off = s(12, 16, 14, 10, 15, 8);
    expect(swapStandard(off, 'str', 15)).toEqual(off);
    expect(swapStandard(standardInOrder(), 'str', 9)).toEqual(standardInOrder());
  });
});

describe('isStandardArray', () => {
  it('needs each value exactly once', () => {
    expect(isStandardArray(s(8, 10, 12, 13, 14, 15))).toBe(true);
    expect(isStandardArray(s(10, 10, 10, 10, 10, 10))).toBe(false);
    expect(isStandardArray(s(15, 15, 13, 12, 10, 8))).toBe(false);
  });
});

describe('pointBuyStatus', () => {
  it('says the standard array spends exactly 27', () => {
    expect(pointBuyStatus(standardInOrder())).toEqual({ kind: 'exact', spent: 27 });
  });

  it('counts what is left, and what is over', () => {
    expect(pointBuyStatus(s(15, 14, 13, 12, 8, 9))).toEqual({ kind: 'under', spent: 26, left: 1 });
    expect(pointBuyStatus(s(15, 14, 13, 10, 10, 8))).toEqual({ kind: 'under', spent: 25, left: 2 });
    expect(pointBuyStatus(s(15, 15, 13, 12, 10, 8))).toEqual({ kind: 'over', spent: 29, over: 2 });
    expect(pointBuyStatus(s(15, 15, 14, 12, 10, 8))).toEqual({ kind: 'over', spent: 31, over: 4 });
  });

  it('names each score out of range and which side it is on', () => {
    expect(pointBuyStatus(s(16, 8, 8, 8, 8, 7))).toEqual({
      kind: 'range',
      out: [
        { ability: 'str', value: 16, side: 'high' },
        { ability: 'cha', value: 7, side: 'low' },
      ],
    });
  });
});

describe('stepCost', () => {
  it('is what one more point costs, and nothing past 15', () => {
    expect(stepCost(8)).toBe(1);
    expect(stepCost(13)).toBe(2);
    expect(stepCost(15)).toBeUndefined();
    expect(stepCost(3)).toBeUndefined();
  });
});

describe('keepsOnPointBuySwitch', () => {
  it('keeps a legal spread and resets the rest', () => {
    expect(keepsOnPointBuySwitch(standardInOrder())).toBe(true);
    expect(keepsOnPointBuySwitch(s(10, 10, 10, 10, 10, 10))).toBe(false);
    expect(keepsOnPointBuySwitch(s(16, 16, 8, 8, 8, 8))).toBe(false);
    expect(keepsOnPointBuySwitch(s(15, 15, 15, 12, 8, 8))).toBe(false);
  });
});

describe('abilityIssue', () => {
  it('reads each method on its own terms', () => {
    const all = (n: number) => s(n, n, n, n, n, n);
    expect(abilityIssue({ method: 'standard', base: all(10) })).toBe(
      'Ability scores not assigned (all still 10)',
    );
    expect(abilityIssue({ method: 'standard', base: s(12, 16, 14, 10, 15, 8) })).toBe(
      "Scores aren't the standard array",
    );
    expect(abilityIssue({ method: 'standard', base: standardInOrder() })).toBeUndefined();
    expect(abilityIssue({ method: 'pointbuy', base: s(16, 8, 8, 8, 8, 8) })).toBe(
      'Point-buy scores outside 8 to 15 (STR 16)',
    );
    expect(abilityIssue({ method: 'pointbuy', base: s(15, 15, 14, 12, 10, 8) })).toBe(
      'Point buy over budget (31 of 27)',
    );
    expect(abilityIssue({ method: 'pointbuy', base: all(8) })).toBe(
      'Ability scores not assigned (all still 8)',
    );
    // Points left over are legal: the step says so, Review does not nag.
    expect(abilityIssue({ method: 'pointbuy', base: s(15, 14, 13, 10, 10, 8) })).toBeUndefined();
    expect(abilityIssue({ method: 'manual', base: s(18, 3, 16, 10, 15, 8) })).toBeUndefined();
    expect(abilityIssue({ method: 'manual', base: all(10) })).toBe(
      'Ability scores not assigned (all still 10)',
    );
    expect(abilityIssue({ method: 'roll', base: s(12, 16, 14, 10, 15, 8) })).toBeUndefined();
    expect(abilityIssue({ method: 'roll', base: all(10) })).toBe(
      'Ability scores not assigned (all still 10)',
    );
  });
});

/** Deterministic rng returning each die face (1..6) in sequence. */
function diceRng(faces: readonly number[]): () => number {
  let i = 0;
  return () => {
    const face = faces[i % faces.length] ?? 1;
    i += 1;
    return (face - 1) / 6 + 0.01;
  };
}

describe('roll4d6DropLowest', () => {
  it('rolls four d6, drops the lowest, and sums the kept three', () => {
    expect(roll4d6DropLowest(diceRng([6, 5, 4, 2]))).toEqual({
      dice: [6, 5, 4, 2],
      droppedIndex: 3,
      total: 15,
    });
    expect(roll4d6DropLowest(diceRng([1, 6, 5, 4]))).toEqual({
      dice: [1, 6, 5, 4],
      droppedIndex: 0,
      total: 15,
    });
    expect(roll4d6DropLowest(diceRng([5, 2, 6, 3]))).toEqual({
      dice: [5, 2, 6, 3],
      droppedIndex: 1,
      total: 14,
    });
  });

  it('drops the first lowest die when multiple dice tie for lowest', () => {
    expect(roll4d6DropLowest(diceRng([4, 3, 6, 3]))).toEqual({
      dice: [4, 3, 6, 3],
      droppedIndex: 1,
      total: 13,
    });
  });

  it('clamps boundary rng outputs to valid d6 faces (1..6)', () => {
    expect(roll4d6DropLowest(() => 0)).toEqual({
      dice: [1, 1, 1, 1],
      droppedIndex: 0,
      total: 3,
    });
    expect(roll4d6DropLowest(() => 1)).toEqual({
      dice: [6, 6, 6, 6],
      droppedIndex: 0,
      total: 18,
    });
  });
});

describe('rollAbilitySet', () => {
  it('rolls six 4d6-drop-lowest sets sorted descending by total', () => {
    // 6 rolls with totals: 9, 16, 14, 14, 11, 12
    const faces = [
      3,
      3,
      3,
      1, // 9
      6,
      5,
      5,
      2, // 16
      5,
      5,
      4,
      2, // 14
      6,
      4,
      4,
      3, // 14
      4,
      4,
      3,
      2, // 11
      5,
      4,
      3,
      1, // 12
    ];
    const set = rollAbilitySet(diceRng(faces));
    expect(set).toHaveLength(6);
    expect(set.map((r) => r.total)).toEqual([16, 14, 14, 12, 11, 9]);
    expect(set[0]).toEqual({ dice: [6, 5, 5, 2], droppedIndex: 3, total: 16 });
    expect(set[5]).toEqual({ dice: [3, 3, 3, 1], droppedIndex: 3, total: 9 });
  });
});

describe('assignRolledForClass', () => {
  it('places highest totals on class priority abilities regardless of input order', () => {
    const monkOrder = ['dex', 'wis', 'con', 'str', 'cha', 'int'] as const;
    expect(assignRolledForClass([9, 16, 14, 14, 11, 12], monkOrder)).toEqual(
      s(12, 16, 14, 9, 14, 11),
    );
  });

  it('fills remaining abilities in STR–CHA order if order is partial', () => {
    expect(assignRolledForClass([18, 16, 14, 12, 10, 8], ['cha', 'con'])).toEqual(
      s(14, 12, 16, 10, 8, 18),
    );
  });
});

describe('swapRolled', () => {
  const dupPool = [15, 14, 14, 12, 10, 9];

  it('preserves the rolled multiset across every ability and value, including duplicates', () => {
    const start = s(15, 14, 14, 12, 10, 9);
    expect(matchesPool(start, dupPool)).toBe(true);
    for (const a of ABILITIES) {
      for (const v of new Set(dupPool)) {
        const next = swapRolled(start, dupPool, a, v);
        expect(next[a]).toBe(v);
        expect(matchesPool(next, dupPool)).toBe(true);
        expect(ABILITIES.filter((b) => next[b] !== start[b]).length).toBeLessThanOrEqual(2);
      }
    }
  });

  it('swaps cleanly when taking a duplicated value and is a no-op when already holding it', () => {
    const start = s(15, 14, 14, 12, 10, 9);
    // STR (15) takes 14 -> swaps with DEX (first other holder of 14); CON stays 14.
    expect(swapTarget(start, 'str', 14)).toBe('dex');
    expect(swapRolled(start, dupPool, 'str', 14)).toEqual(s(14, 15, 14, 12, 10, 9));
    // CON already holds 14 -> no swap target, no change even though DEX also holds 14.
    expect(swapTarget(start, 'con', 14)).toBeUndefined();
    expect(swapRolled(start, dupPool, 'con', 14)).toEqual(start);
  });

  it('leaves scores unchanged if base does not match the pool or value is outside it', () => {
    const off = s(18, 14, 14, 12, 10, 9);
    expect(matchesPool(off, dupPool)).toBe(false);
    expect(swapRolled(off, dupPool, 'str', 14)).toEqual(off);
    expect(swapRolled(s(15, 14, 14, 12, 10, 9), dupPool, 'str', 17)).toEqual(
      s(15, 14, 14, 12, 10, 9),
    );
  });
});
