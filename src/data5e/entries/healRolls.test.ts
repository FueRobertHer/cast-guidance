import { describe, expect, it } from 'vitest';
import { IMPORT_LIMITS } from '@/lib/guards';
import { tokenizeEntryText } from '../tags';
import { healingRolls } from './healRolls';

/** The heal flags of the text's tags, in order. */
const heals = (text: string) => {
  const tokens = tokenizeEntryText(text);
  return healingRolls(tokens).filter((_, i) => tokens[i]?.kind === 'tag');
};

describe('healingRolls', () => {
  it('reads only dice and scaledice chips', () => {
    expect(
      heals(
        'You regain {@dice 1d6} {@variantrule Hit Points|XPHB} and {@scaledice 1d6|1-9|1d6} more {@damage 1d4}.',
      ),
    ).toEqual([true, false, true, false]);
  });
});

describe('healingRolls on hostile text', () => {
  it('stays linear on a sentence of heal words and dice with no full stop', () => {
    // Every "restore" tries the 120 characters after it for hit points, so a
    // chip that read its whole sentence each side took about eighteen seconds
    // on this string. The budget here is the test timeout.
    const unit = 'restore{@dice 1}';
    const text = unit.repeat(Math.floor(IMPORT_LIMITS.maxStringLength / unit.length));
    expect(heals(text).some(Boolean)).toBe(false);
  }, 2000);

  it('still reads a heal at the end of a long sentence', () => {
    const text = `${'{@b word} '.repeat(5_000)}you regain {@dice 1d6} {@variantrule Hit Points|XPHB}.`;
    expect(heals(text).at(-2)).toBe(true);
  });
});
