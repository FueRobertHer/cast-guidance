import { describe, expect, it } from 'vitest';
import { IMPORT_LIMITS } from '@/lib/guards';
import { tokenizeEntryText } from '../tags';
import { healingRolls } from './healRolls';

const MAX = IMPORT_LIMITS.maxStringLength;

/** The heal flags of the text's tags, in order. */
const heals = (text: string) => {
  const tokens = tokenizeEntryText(text);
  return healingRolls(tokens).filter((_, i) => tokens[i]?.kind === 'tag');
};

const HIT_POINTS = '{@variantrule Hit Points|XPHB}';

describe('healingRolls', () => {
  it('reads only dice and scaledice chips', () => {
    expect(
      heals(
        'You regain {@dice 1d6} hit points. You regain {@scaledice 1d6|1-9|1d6} hit points. You regain {@damage 1d4} hit points. You regain {@hit 4} hit points.',
      ),
    ).toEqual([true, true, false, false]);
  });

  it('reads a whole clause however long, back and on', () => {
    expect(heals(`You regain ${'x '.repeat(300)}{@dice 1d6} hit points.`)).toEqual([true]);
    expect(heals(`You regain {@dice 1d6}${' x'.repeat(300)} hit points.`)).toEqual([true]);
    expect(heals(`You regain ${`${HIT_POINTS} `.repeat(5_000)}{@dice 1d6}.`).at(-1)).toBe(true);
    expect(heals(`You regain {@dice 1d6}${` ${HIT_POINTS}`.repeat(5_000)}.`)[0]).toBe(true);
  });
});

describe('healingRolls on hostile text', () => {
  it('stays linear on a sentence of heal words and dice with no full stop', () => {
    // Every "restore" tries the 120 characters after it for hit points, so a
    // chip that read past the tags beside it took fourteen seconds or more on
    // this string. The budget here is the test timeout.
    const unit = 'restore{@dice 1}';
    expect(heals(unit.repeat(Math.floor(MAX / unit.length))).some(Boolean)).toBe(false);
  }, 2000);

  it('stays linear on one chip in a long clause', () => {
    for (const unit of ['restore ', `and ${HIT_POINTS} `]) {
      const run = unit.repeat(Math.floor((MAX - 20) / unit.length));
      expect(heals(`${run}{@dice 1}`).at(-1)).toBe(false);
      expect(heals(`{@dice 1}${run}`)[0]).toBe(false);
    }
  }, 2000);
});
