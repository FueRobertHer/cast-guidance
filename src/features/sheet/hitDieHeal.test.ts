import { describe, expect, it } from 'vitest';
import { rollDetail } from '@/dice/format';
import type { RollResult } from '@/dice/types';
import {
  allyRestExtras,
  extraWorth,
  ownRestExtras,
  type PickedExtra,
  restExtras,
  restHealWords,
  rollHitDie,
  rollRestExtras,
} from './hitDieHeal';

/** A die that lands on each number given, in turn. */
const lands = (...faces: number[]) => {
  let i = 0;
  return () => faces[Math.min(i++, faces.length - 1)] as number;
};
const working = (r: RollResult) =>
  rollDetail(r)
    .map((p) => (p.dropped === true ? `~${p.text}~` : p.text))
    .join('');
const rest = { plusCon: true, conMod: 2, shortRest: true, label: 'Hit die (d8)' };

describe('rollHitDie', () => {
  it('rolls the die and the Constitution modifier with no rules, as before', () => {
    const r = rollHitDie('d8', [], { ...rest, rng: lands(5) });
    expect(r.total).toBe(7);
    expect(r.expr).toBe('1d8+2');
    expect(r.kind).toBe('heal');
    expect(r.label).toBe('Hit die (d8)');
    expect(working(r)).toBe('d8 [5] + 2');
  });

  it('counts the die at its maximum, named for what does it', () => {
    const r = rollHitDie('d10', [{ max: true, origin: 'Boon of Bountiful Health' }], {
      ...rest,
      rng: lands(1),
    });
    expect(r.total).toBe(12);
    expect(working(r)).toBe('d10 [max 10] Boon of Bountiful Health + 2');
  });

  it('rolls a low die again and keeps the new roll', () => {
    const rules = [{ reroll: 2, shortRest: true as const, origin: 'Verdan' }];
    const r = rollHitDie('d8', rules, { ...rest, rng: lands(2, 1) });
    expect(r.total).toBe(3);
    expect(working(r)).toBe('d8 [~2~, 1] Verdan reroll + 2');
    // A die above it stands.
    expect(rollHitDie('d8', rules, { ...rest, rng: lands(3) }).total).toBe(5);
  });

  it('sets a low die to the least it counts as', () => {
    const r = rollHitDie('d12', [{ dieAtLeast: 3, origin: 'Bloodlust' }], {
      ...rest,
      rng: lands(1),
    });
    expect(r.total).toBe(5);
    expect(working(r)).toBe('d12 [~1~, 3] set by Bloodlust + 2');
  });

  it('holds the die and the modifier at a least, adding what makes it up', () => {
    const durable = [{ atLeast: 6, origin: 'Durable' }];
    const r = rollHitDie('d8', durable, { ...rest, rng: lands(1) });
    expect(r.total).toBe(6);
    expect(working(r)).toBe('d8 [1] + 2 + 3 Durable');
    // Above it, the roll stands.
    expect(rollHitDie('d8', durable, { ...rest, rng: lands(7) }).total).toBe(9);
    // The heal's own least, when it is higher.
    const own = rollHitDie('d8', durable, {
      ...rest,
      conMod: -3,
      atLeast: { at: 8, source: 'Something' },
      rng: lands(1),
    });
    expect(own.total).toBe(8);
  });

  it('adds two bonuses of one source, and one rule reached twice once', () => {
    const rules = [
      { bonus: 1, origin: 'Homebrew' },
      { bonus: 2, origin: 'Homebrew' },
      { bonus: 2, origin: 'Homebrew' },
    ];
    const r = rollHitDie('d6', rules, { ...rest, conMod: 0, rng: lands(3) });
    expect(r.total).toBe(6);
  });

  it('adds a bonus once a rule, after the least, then doubles it all', () => {
    const rules = [
      { atLeast: 4, origin: 'Durable' },
      { bonus: 1, shortRest: true as const, origin: 'Earthen' },
      { bonus: 1, shortRest: true as const, origin: 'Earthen' },
      { times: 2 as const, origin: 'Periapt of Wound Closure' },
    ];
    const r = rollHitDie('d6', rules, { ...rest, conMod: 0, rng: lands(1) });
    // (1 + 0, held at 4, + 1) × 2.
    expect(r.total).toBe(10);
    expect(working(r)).toBe('(d6 [1] + 3 Durable + 1 Earthen) × 2 Periapt of Wound Closure');
  });

  it('leaves out what holds only for a short rest from an action’s die', () => {
    const rules = [
      { bonus: 1, shortRest: true as const, origin: 'Earthen' },
      { times: 2 as const, origin: 'Periapt of Wound Closure' },
    ];
    const r = rollHitDie('d8', rules, {
      plusCon: false,
      conMod: 2,
      shortRest: false,
      label: 'Speedy Recovery',
      rng: lands(4),
    });
    expect(r.total).toBe(8);
    expect(r.expr).toBe('1d8');
    expect(working(r)).toBe('d8 [4] × 2 Periapt of Wound Closure');
  });
});

describe('the extras a short rest heals', () => {
  it('keeps the best of each of the character’s own groups', () => {
    const extras = ownRestExtras({
      restHeals: [
        { dice: '1d6', group: 'song of rest', origin: 'Song of Rest (d6)' },
        { dice: '1d10', group: 'song of rest', origin: 'Song of Rest (d10)' },
        { dice: '1d8', group: 'song of rest', origin: 'Song of Rest (d8)' },
        { dice: '1d8', group: 'chef', when: 'You cooked the food and ate it', origin: 'Chef' },
        { amount: 2, group: 'sanctuary vessel', when: 'Inside', ticked: false, origin: 'Vessel' },
      ],
    });
    // One that holds only when the player says waits for their tick.
    expect(extras.map((x) => [x.source, x.dice ?? x.amount, x.ticked])).toEqual([
      ['Song of Rest (d10)', '1d10', true],
      ['Chef', '1d8', false],
      ['Vessel', 2, false],
    ]);
    const asked = ownRestExtras({
      restHeals: [{ amount: 1, group: 'x', when: 'Always so', ticked: true, origin: 'X' }],
    });
    expect(asked[0]?.ticked).toBe(true);
  });

  it('offers a bard’s song from an ally in 2014 alone, and a chef’s food in both', () => {
    expect(allyRestExtras('2014').map((x) => x.source)).toEqual([
      "A bard's Song of Rest",
      "A chef's food",
    ]);
    expect(allyRestExtras('2024').map((x) => x.source)).toEqual(["A chef's food"]);
    const song = allyRestExtras('2014')[0];
    expect(song?.ticked).toBe(false);
    expect(song?.ally?.dice).toEqual(['1d6', '1d8', '1d10', '1d12']);
  });

  it('offers another bard’s song beside a bard’s own, naming theirs for the rule', () => {
    const bard = restExtras(
      { restHeals: [{ dice: '1d8', group: 'song of rest', origin: 'Song of Rest (d8)' }] },
      '2014',
    );
    expect(bard.map((x) => [x.source, x.beside])).toEqual([
      ['Song of Rest (d8)', undefined],
      ["Another bard's Song of Rest", 'Song of Rest (d8)'],
      ["A chef's food", undefined],
    ]);
    // Unticked, as any ally's is: a party with two bards ticks it.
    expect(bard[1]?.ticked).toBe(false);
    expect(restExtras({ restHeals: [] }, '2014').map((x) => x.source)).toEqual([
      "A bard's Song of Rest",
      "A chef's food",
    ]);
  });

  it('worths dice at their average, a number as it is', () => {
    expect(extraWorth({ dice: '1d8' })).toBe(4.5);
    expect(extraWorth({ dice: '2d6 + 1' })).toBe(8);
    expect(extraWorth({ amount: 5 })).toBe(5);
  });

  it('rolls each one picked, named for its source: two bards’ songs both heal', () => {
    const picked: PickedExtra[] = [
      { source: 'Song of Rest (d6)', dice: '1d6' },
      { source: "Another bard's Song of Rest", dice: '1d10' },
      { source: 'Vigor of the Hill Giant', amount: 5 },
      { source: 'Nothing', amount: 0 },
    ];
    const rolled = rollRestExtras(picked, () => 4);
    expect(rolled.map((r) => [r.label, r.total, r.kind])).toEqual([
      ['Song of Rest (d6)', 4, 'heal'],
      ["Another bard's Song of Rest", 4, 'heal'],
      ['Vigor of the Hill Giant', 5, 'heal'],
    ]);
  });
});

describe('restHealWords', () => {
  it('says the total, and what the hit points were and are now', () => {
    expect(
      restHealWords(
        [
          { gained: 9, rolled: 9 },
          { gained: 4, rolled: 4 },
        ],
        { was: 14, now: 27, max: 31 },
      ),
    ).toEqual({ total: 13, line: 'From 14 to 27 of 31' });
  });

  it('says what the maximum held back, so the rolls still add up', () => {
    expect(
      restHealWords(
        [
          { gained: 5, rolled: 7 },
          { gained: 0, rolled: 12 },
        ],
        { was: 22, now: 27, max: 27 },
      ),
    ).toEqual({ total: 5, line: 'From 22 to 27 of 27, 14 rolled past full' });
  });

  it('says the hit points stayed when nothing healed, never a total below 0', () => {
    expect(restHealWords([{ gained: -7, rolled: 4 }], { was: 20, now: 20, max: 13 })).toEqual({
      total: 0,
      line: 'Still 20 of 13, 4 rolled past full',
    });
    expect(restHealWords([], { was: 10, now: 10, max: 27 })).toBeUndefined();
  });
});
