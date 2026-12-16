import { describe, expect, it } from 'vitest';
import {
  entriesText,
  onlyRoll,
  type SetDice,
  setDiceLevels,
  setDiceOf,
  setsDice,
  slotLevelsLabel,
  slotLevelsOf,
  tagLevels,
  textUpcastSteps,
  textUpcastTag,
} from './upcast';

describe('tagLevels', () => {
  it('reads ranges and lists, sorted', () => {
    expect(tagLevels('2-9')).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
    expect(tagLevels('2,4,6,8')).toEqual([2, 4, 6, 8]);
    expect(tagLevels('8, 2-3')).toEqual([2, 3, 8]);
  });

  it('reads nothing from any other shape', () => {
    expect(tagLevels('')).toBeUndefined();
    expect(tagLevels('2-9|1d6')).toBeUndefined();
    expect(tagLevels('third')).toBeUndefined();
  });
});

describe('slotLevelsOf', () => {
  it.each([
    ['When you cast it using a spell slot of 7th level or higher', [7, 8, 9]],
    ['When you cast this spell using a spell slot of 5th or 6th level', [5, 6]],
    ['When you cast this spell using a 3rd- or 4th-level spell slot', [3, 4]],
    ['If you use a level 5-6 spell slot', [5, 6]],
    ['If you use a level 7+ spell slot', [7, 8, 9]],
  ])('reads "%s"', (sentence, levels) => {
    expect(slotLevelsOf(sentence)).toEqual(levels);
  });

  it('reads the slot phrase nearest the end', () => {
    expect(
      slotLevelsOf(
        'Using a 3rd- or 4th-level spell slot, it is 3d8, and using a 5th- or 6th-level spell slot, it is ',
      ),
    ).toEqual([5, 6]);
    expect(
      slotLevelsOf(
        'With a spell slot of 7th level or higher, it is 5d8, and with a spell slot of 5th or 6th level, ',
      ),
    ).toEqual([5, 6]);
  });

  it('reads nothing from a sentence that names no slots', () => {
    expect(
      slotLevelsOf('The damage increases by 1d6 for each slot level above 1st'),
    ).toBeUndefined();
  });
});

describe('slotLevelsLabel', () => {
  it.each([
    [[4, 6, 8], '4, 6 and 8'],
    [[6, 5], '5 and 6'],
    [[7, 8, 9], '7 to 9'],
    [[3], '3'],
    [[], ''],
  ])('labels %j as "%s"', (levels, label) => {
    expect(slotLevelsLabel(levels)).toBe(label);
  });
});

describe('setsDice', () => {
  it('reads "increases to" at the end of the words before a tag', () => {
    expect(setsDice('the extra damage increases to ')).toBe(true);
    expect(setsDice('the damage each increase to')).toBe(true);
    expect(setsDice('the damage increases by ')).toBe(false);
    expect(setsDice('increases to +2, and the damage ')).toBe(false);
  });

  it('reads a tag followed by "for each" or "for every" as a step', () => {
    expect(setsDice('the damage increases to ', ' for each slot level above 2nd.')).toBe(false);
    expect(setsDice('the damage increases to ', ' for every two slot levels.')).toBe(false);
    expect(setsDice('the damage increases to ', '.')).toBe(true);
  });

  it('reads only the end of the words, as the whole of them would', () => {
    // The words alone, the whitespace after them of any kind and length, and
    // the one character before them that decides whether they start a word.
    expect(setsDice('increases to')).toBe(true);
    expect(setsDice('increase to')).toBe(true);
    expect(setsDice('Increases To \t\n\u00a0 ')).toBe(true);
    expect(setsDice(`increases to${' '.repeat(500)}`)).toBe(true);
    expect(setsDice(`${'x'.repeat(500)} increases to `)).toBe(true);
    expect(setsDice('xincreases to ')).toBe(false);
    expect(setsDice('_increase to ')).toBe(false);
    expect(setsDice('-increases to ')).toBe(true);
    expect(setsDice('increases to.')).toBe(false);
    expect(setsDice('')).toBe(false);
    expect(setsDice('   ')).toBe(false);
  });
});

describe('entriesText', () => {
  it('flattens strings, names, entries, items and rows', () => {
    expect(
      entriesText([
        'One.',
        { type: 'entries', name: 'Two', entries: ['Three.'] },
        { type: 'list', items: ['Four.'] },
        { type: 'table', rows: [['Five', 'Six']] },
      ]),
    ).toBe('One.\nTwo\nThree.\nFour.\nFive\nSix');
  });
});

describe('onlyRoll', () => {
  it('finds the one roll of a kind and die', () => {
    expect(onlyRoll('takes {@damage 2d8} cold and {@dice 1d8} more', 'damage', '8')).toBe('2d8');
    expect(onlyRoll('takes {@damage 2d8+3} cold', 'damage', '8')).toBe('2d8+3');
  });

  it('finds nothing when there are two different rolls of the die, or none', () => {
    expect(onlyRoll('{@damage 2d8} then {@damage 1d8}', 'damage', '8')).toBeUndefined();
    expect(onlyRoll('{@damage 2d6}', 'damage', '8')).toBeUndefined();
  });

  it('counts the same roll twice as one', () => {
    expect(onlyRoll('{@damage 1d10} now and {@damage 1d10} later', 'damage', '10')).toBe('1d10');
  });

  it('skips a tag an "s" follows, a word naming dice rather than a roll', () => {
    expect(
      onlyRoll('regains {@dice 2d8} hit points; if both {@dice 1d8}s match', 'dice', '8'),
    ).toBe('2d8');
    expect(onlyRoll('{@damage 2d8} and the {@damage 1d8}s', 'damage', '8')).toBe('2d8');
    expect(onlyRoll('{@damage 2d8} and the {@damage 1d8}S', 'damage', '8')).toBe('2d8');
  });

  it('counts a tag a longer word follows, as text missing a space', () => {
    expect(onlyRoll('{@damage 2d8} then {@damage 1d8}slashing', 'damage', '8')).toBeUndefined();
    expect(onlyRoll('{@damage 2d8} then {@damage 1d8}sé', 'damage', '8')).toBeUndefined();
    // A letter past the Basic Multilingual Plane, two UTF-16 units long.
    expect(onlyRoll('{@damage 2d8} then {@damage 1d8}s\u{1D400}', 'damage', '8')).toBeUndefined();
  });
});

describe('textUpcastTag', () => {
  const entries = ['The target takes {@damage 3d6} fire damage.'];

  it('builds a damage tag from a step the text states', () => {
    expect(
      textUpcastTag(
        entries,
        ['The damage increases by {@damage 1d6} for each slot level above 2nd.'],
        2,
      ),
    ).toBe('{@scaledamage 3d6|2-9|1d6}');
  });

  it('builds a healing tag over the healing roll', () => {
    expect(
      textUpcastTag(
        ['The target regains {@dice 2d8} hit points.'],
        ['The healing increases by {@dice 1d8} for each spell slot level above 1.'],
        1,
      ),
    ).toBe('{@scaledice 2d8|1-9|1d8}');
  });

  it('builds a tag over the one roll when a later tag only names its dice', () => {
    expect(
      textUpcastTag(
        [
          'The target regains {@dice 2d8} hit points. If both {@dice 1d8}s match, it ends a condition.',
        ],
        ['The healing increases by {@dice 1d8} for each spell slot level above 1st.'],
        1,
      ),
    ).toBe('{@scaledice 2d8|1-9|1d8}');
  });

  it('builds nothing for a capped step, two steps, or no step', () => {
    expect(
      textUpcastTag(
        entries,
        [
          'The damage increases by {@damage 1d6} for each slot level above 2nd, to a maximum of 6d6.',
        ],
        2,
      ),
    ).toBeUndefined();
    expect(
      textUpcastTag(
        entries,
        [
          'The initial damage increases by {@damage 1d6} and the later damage by {@damage 1d6} for each slot level above 2nd.',
        ],
        2,
      ),
    ).toBeUndefined();
    expect(
      textUpcastTag(
        entries,
        ['You can target one more creature for each slot level above 2nd.'],
        2,
      ),
    ).toBeUndefined();
  });
});

describe('setDiceOf', () => {
  it('reads the dice each sentence sets, with the roll they replace', () => {
    expect(
      setDiceOf(
        ['It deals {@damage 2d8} psychic damage.'],
        [
          'When you cast this spell using a 3rd- or 4th-level spell slot, the damage increases to {@damage 3d8}. When you cast it using a spell slot of 7th level or higher, the damage increases to {@damage 5d8}.',
        ],
      ),
    ).toEqual([
      { base: '2d8', levels: [3, 4], expr: '3d8' },
      { base: '2d8', levels: [7, 8, 9], expr: '5d8' },
    ]);
  });

  it('reads a scale tag in that place as the roll it names and its new dice', () => {
    expect(
      setDiceOf(
        ['An extra {@damage 1d4} damage.'],
        [
          'When you cast this spell using a spell slot of 5th or 6th level, the extra damage increases to {@scaledamage 1d4|3-9|2d4}.',
        ],
      ),
    ).toEqual([{ base: '1d4', levels: [5, 6], expr: '2d4' }]);
  });

  it('sets nothing where the slots cannot be read, or the roll is not the only one of its die', () => {
    expect(
      setDiceOf(['{@damage 2d8}'], ['At higher levels, the damage increases to {@damage 3d8}.']),
    ).toEqual([]);
    expect(
      setDiceOf(
        ['{@damage 2d8} now and {@damage 1d8} later'],
        ['If you use a level 7+ spell slot, the damage increases to {@damage 5d8}.'],
      ),
    ).toEqual([]);
  });

  it('reads each tag as the words either side of it in its sentence would', () => {
    // setDiceOf finds a sentence's slot phrases and clause breaks once and
    // picks from them by place. This is the reading that stands for, tag by
    // tag, over strings built at random from the pieces that decide it.
    const pieces = [
      'spell slot of 7th level or higher',
      'Spell Slot Of 2nd Level Or Higher',
      'spell slot of 5th or 6th level',
      '3rd- or 4th-level spell slot',
      'level 5-6 spell slot',
      'level 7+ spell slot',
      'spell slot of 7th level',
      'level 5 spell slot',
      '3rd-level spell slot',
      'the damage increases to ',
      'increase to',
      'increases by ',
      ' for each slot level',
      ' for every two',
      ', ',
      '; ',
      '. ',
      '.',
      ' and ',
      ' band ',
      'and',
      ' ',
      'with a ',
      '{@damage 3d8}',
      '{@Damage 2d8}',
      '{@dice 2d8}',
      '{@damage 1d6, 2d6}',
      '{@damage 3d8; 4d8}',
      '{@dice 2d8 and 3d8}',
      '{@scaledamage 2d8|3-9, 5|3d8}',
      '{@damage level 7+ spell slot}',
      '{@scaledamage 1d4|3-9|2d4}',
      '{@scaledice 1d8|1-9|2d8}',
      '{@scaledamage 2d8|level 5-6 spell slot|3d8}',
    ];
    const mains = [
      '{@damage 2d8}',
      '{@damage 2d8} and {@damage 3d8}',
      '{@dice 2d8}',
      '{@dice 2d8}s',
    ];
    const reference = (main: string, higher: string): SetDice[] => {
      const out: SetDice[] = [];
      for (const sentence of higher.split(/(?<=\.)\s+/)) {
        const tags =
          /\{@(damage|dice|scaledamage|scaledice) ([^}|]{1,40})(?:\|([^}|]{1,40})\|([^}|]{1,40}))?(?:\|[^}]{0,40})?\}/gi;
        for (const m of sentence.matchAll(tags)) {
          const before = sentence.slice(0, m.index);
          const after = sentence.slice((m.index ?? 0) + m[0].length);
          if (!setsDice(before, after)) continue;
          const levels = setDiceLevels(before, after);
          if (levels === undefined) continue;
          const first = (m[2] ?? '').replaceAll(' ', '');
          const expr = m[4] === undefined ? first : m[4].replaceAll(' ', '');
          const sides = /d(\d{1,3})$/i.exec(expr)?.[1];
          const kind = /dice$/i.test(m[1] ?? '') ? 'dice' : 'damage';
          const base =
            m[4] !== undefined
              ? first
              : sides === undefined
                ? undefined
                : onlyRoll(main, kind, sides);
          if (base !== undefined && base !== expr) out.push({ base, levels, expr });
        }
      }
      return out;
    };
    let seed = 7;
    const random = (below: number) => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return (seed >>> 8) % below;
    };
    let setsAny = 0;
    for (let n = 0; n < 3000; n++) {
      // Half the tags follow the words that set dice, so many of them do.
      const higher = Array.from({ length: 2 + random(24) }, () => {
        const piece = pieces[random(pieces.length)] ?? '';
        return piece.startsWith('{@') && random(2) === 0 ? `increases to ${piece}` : piece;
      }).join('');
      const main = mains[random(mains.length)] ?? '';
      const expected = reference(main, higher);
      if (expected.length > 0) setsAny++;
      expect(setDiceOf([main], [higher]), higher).toEqual(expected);
    }
    // Enough of them set dice for the comparison to mean something.
    expect(setsAny).toBeGreaterThan(500);
  });

  it('gives each tag its own levels, though two read one phrase', () => {
    const set = setDiceOf(
      ['Takes {@damage 1d6} fire and {@dice 1d6} cold.'],
      [
        'When you cast this spell using a 3rd- or 4th-level spell slot, the fire damage increases to {@damage 3d6}, and the cold increases to {@dice 3d6}.',
      ],
    );
    expect(set.map((s) => s.levels)).toEqual([
      [3, 4],
      [3, 4],
    ]);
    expect(set[0]?.levels).not.toBe(set[1]?.levels);
  });

  it('skips a step ("increases by"), which is not dice set outright', () => {
    expect(
      setDiceOf(
        ['{@damage 2d8}'],
        ['If you use a level 7+ spell slot, the damage increases by {@damage 1d8}.'],
      ),
    ).toEqual([]);
  });

  it('reads "becomes", hyphenated ranges, "at Nth level", and die-size upgrades', () => {
    expect(
      setDiceOf(
        ['The claws deal {@damage 1d4} slashing damage.'],
        [
          'When you cast this spell using a 6th-level or 7th-level spell slot, the damage becomes {@damage 1d6}.',
        ],
      ),
    ).toEqual([{ base: '1d4', levels: [6, 7], expr: '1d6' }]);

    expect(
      setDiceOf(
        ['Deals {@damage 2d6} necrotic damage.'],
        ['At 3rd level or higher, the damage becomes {@damage 3d6}.'],
      ),
    ).toEqual([{ base: '2d6', levels: [3, 4, 5, 6, 7, 8, 9], expr: '3d6' }]);
  });
});

describe('textUpcastTag and textUpcastSteps', () => {
  it('reads every-two-slot-levels steps in textUpcastTag', () => {
    expect(
      textUpcastTag(
        ['It deals {@damage 1d8} force damage.'],
        [
          'When you cast this spell using a spell slot of 3rd level or higher, the damage increases by {@dice 1d8} for every two slot levels above 2nd.',
        ],
        2,
      ),
    ).toBe('{@scaledamage 1d8|2,4,6,8|1d8}');
  });

  it('reads multi-step sentences, multi-roll spells, and additional-dice wording', () => {
    expect(
      textUpcastSteps(
        ['Takes {@damage 10d6} cold damage, or {@damage 5d6} cold damage passing through.'],
        [
          'Both the damage when the wall appears and the damage from passing through it increase by {@dice 2d6} and {@dice 1d6} respectively for each slot level above 6th.',
        ],
        6,
      ),
    ).toEqual([
      { bases: ['10d6'], levels: [6, 7, 8, 9], step: '2d6', firstOnly: true },
      { bases: ['5d6'], levels: [6, 7, 8, 9], step: '1d6', firstOnly: true },
    ]);

    expect(
      textUpcastSteps(
        ['Takes {@damage 4d4} acid damage now and {@damage 2d4} acid damage later.'],
        [
          'The damage (both initial and later) increases by {@dice 1d4} for each slot level above 2nd.',
        ],
        2,
      ),
    ).toEqual([
      { bases: ['4d4', '2d4'], levels: [2, 3, 4, 5, 6, 7, 8, 9], step: '1d4', firstOnly: false },
    ]);

    expect(
      textUpcastSteps(
        ['Roll {@dice 5d8}; the total is how many hit points of creatures this spell can affect.'],
        ['Roll an additional {@dice 2d8} for each slot level above 1st.'],
        1,
      ),
    ).toEqual([
      { bases: ['5d8'], levels: [1, 2, 3, 4, 5, 6, 7, 8, 9], step: '2d8', firstOnly: false },
    ]);
  });

  it('handles capped dice steps while ignoring unrelated "maximum" phrases', () => {
    expect(
      textUpcastSteps(
        ['Takes {@damage 2d8} cold damage.'],
        [
          'The damage increases by {@damage 1d8} for each slot level above 1st, to a maximum of {@damage 5d8}.',
        ],
        1,
      ),
    ).toEqual([{ bases: ['2d8'], levels: [1, 2, 3, 4], step: '1d8', firstOnly: false }]);

    // Catapult: "maximum weight" is not a dice cap.
    expect(
      textUpcastSteps(
        ['Takes {@damage 3d8} bludgeoning damage.'],
        [
          'The maximum weight of objects that you can target with this spell increases by 5 pounds, and the damage increases by {@dice 1d8}, for each slot level above 1st.',
        ],
        1,
      ),
    ).toEqual([
      { bases: ['3d8'], levels: [1, 2, 3, 4, 5, 6, 7, 8, 9], step: '1d8', firstOnly: false },
    ]);

    // Blade of Blood and Bone: "hit point maximum" is not a dice cap.
    expect(
      textUpcastSteps(
        ['The target takes {@damage 1d6} necrotic damage.'],
        [
          "The target's hit point maximum is reduced, and the damage increases by {@dice 1d6} for each slot level above 1st.",
        ],
        1,
      ),
    ).toEqual([
      { bases: ['1d6'], levels: [1, 2, 3, 4, 5, 6, 7, 8, 9], step: '1d6', firstOnly: false },
    ]);

    // Multi-sentence cap, unrelated "up to 1d4 additional creatures", and two PER_SLOT clauses.
    expect(
      textUpcastSteps(
        ['Takes {@damage 2d6} fire damage.'],
        [
          'The damage increases by {@dice 1d6} for each slot level above 1st. This increases to a maximum of {@damage 5d6}.',
        ],
        1,
      ),
    ).toEqual([{ bases: ['2d6'], levels: [1, 2, 3, 4], step: '1d6', firstOnly: false }]);

    expect(
      textUpcastSteps(
        ['Takes {@damage 2d6} fire damage.'],
        [
          'You can target up to {@dice 1d4} additional creatures, and the damage increases by {@dice 1d6} for each slot level above 1st.',
        ],
        1,
      ),
    ).toEqual([
      { bases: ['2d6'], levels: [1, 2, 3, 4, 5, 6, 7, 8, 9], step: '1d6', firstOnly: false },
    ]);

    expect(
      textUpcastSteps(
        ['Takes {@damage 1d8} force damage.'],
        [
          'The duration increases by 1 minute for each slot level above 2nd, and the damage increases by {@dice 1d8} for every two slot levels above 2nd.',
        ],
        2,
      ),
    ).toEqual([{ bases: ['1d8'], levels: [2, 4, 6, 8], step: '1d8', firstOnly: false }]);

    // Multi-step cap on one die size does not drop a step on a different die size.
    expect(
      textUpcastSteps(
        ['Takes {@damage 2d6} fire damage and {@damage 1d8} cold damage.'],
        [
          'The fire damage increases by {@dice 1d6} (to a maximum of {@damage 4d6}) and the cold damage increases by {@dice 1d8} for each slot level above 1st.',
        ],
        1,
      ),
    ).toEqual([
      { bases: ['2d6'], levels: [1, 2, 3], step: '1d6', firstOnly: true },
      { bases: ['1d8'], levels: [1, 2, 3, 4, 5, 6, 7, 8, 9], step: '1d8', firstOnly: true },
    ]);
  });
});
