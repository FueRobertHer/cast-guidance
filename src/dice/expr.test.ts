import { describe, expect, it } from 'vitest';
import { signed } from '@/lib/signed';
import { averageOf, d20Expr, diceMod, singleDie } from './expr';

describe('singleDie', () => {
  it('reads one group of dice, its count one when it has none', () => {
    expect(singleDie('2d6')).toEqual({ count: 2, sides: 6 });
    expect(singleDie('d8')).toEqual({ count: 1, sides: 8 });
    expect(singleDie('1D10')).toEqual({ count: 1, sides: 10 });
    expect(singleDie('0d6')).toEqual({ count: 0, sides: 6 });
  });

  it('reads nothing else', () => {
    for (const expr of ['', '6', 'd', '2d', '2d6+1', '2d6 ', ' 2d6', '2d6kh1', '-2d6', '1d4;2d4']) {
      expect(singleDie(expr)).toBeUndefined();
    }
  });
});

describe('averageOf', () => {
  it('sums each die at its mean and each number', () => {
    expect(averageOf('1d8')).toBe(4.5);
    expect(averageOf('d8')).toBe(4.5);
    expect(averageOf('2d6 + 1')).toBe(8);
    expect(averageOf('1d6+1d4-1')).toBe(5);
    expect(averageOf('-1d4+2')).toBe(-0.5);
    expect(averageOf('3')).toBe(3);
  });

  it('counts neither a keep or drop suffix nor a multiplier', () => {
    expect(averageOf('4d6dl1')).toBe(14);
    expect(averageOf('1d4×10')).toBe(2.5);
  });

  it('is undefined for what the dice parser refuses', () => {
    for (const expr of ['', 'fire', '2d6 +', '1d1', '0d6', '101d6']) {
      expect(averageOf(expr)).toBeUndefined();
    }
  });
});

describe('diceMod', () => {
  it('writes a modifier the dice parser reads, unlike the one shown on screen', () => {
    expect(diceMod(3)).toBe('+3');
    expect(diceMod(0)).toBe('+0');
    expect(diceMod(-1)).toBe('-1');
    expect(signed(-1)).toBe('−1');
    expect(`1d20${diceMod(-2)}`).toBe('1d20-2');
  });
});

describe('d20Expr', () => {
  it('writes a d20 test with its modifier as the dice parser reads it', () => {
    expect(d20Expr(5)).toBe('1d20+5');
    expect(d20Expr(0)).toBe('1d20+0');
    expect(d20Expr(-2)).toBe('1d20-2');
  });
});
