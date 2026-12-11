import { describe, expect, it } from 'vitest';
import {
  ABILITIES,
  ABILITY_BY_NAME,
  DAMAGE_TYPE_PATTERN,
  DAMAGE_TYPES,
  DICE_RE,
} from './vocabulary';

describe('vocabulary', () => {
  it('names each damage type once, and the pattern matches them alone', () => {
    expect(new Set(DAMAGE_TYPES).size).toBe(13);
    const whole = new RegExp(`^(?:${DAMAGE_TYPE_PATTERN})$`);
    for (const type of DAMAGE_TYPES) expect(whole.test(type)).toBe(true);
    expect(whole.test('fire damage')).toBe(false);
    expect(whole.test('healing')).toBe(false);
  });

  it('names each ability by its word, in the sheet order', () => {
    expect(Object.values(ABILITY_BY_NAME)).toEqual(ABILITIES);
  });

  it('reads dice as a rule row writes them', () => {
    for (const dice of ['1d6', 'd8', '2d8 + 2', '1d6+1d4-1', '10d10']) {
      expect(DICE_RE.test(dice)).toBe(true);
    }
    for (const notDice of ['', '6', '1d', '2d8 +', '1d6 * 2', '1d6 + str', '1000d6']) {
      expect(DICE_RE.test(notDice)).toBe(false);
    }
  });
});
