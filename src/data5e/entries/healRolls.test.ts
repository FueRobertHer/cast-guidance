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

/** The heal flags of the text's `dice` and `scaledice` tags, the ones a clause can make a heal. */
const diceHeals = (text: string) => {
  const tokens = tokenizeEntryText(text);
  return healingRolls(tokens).filter((_, i) => {
    const t = tokens[i];
    return t?.kind === 'tag' && (t.tag === 'dice' || t.tag === 'scaledice');
  });
};

const HIT_POINTS = '{@variantrule Hit Points|XPHB}';

/**
 * Every heal reading, as one table: why, the text, and whether each `dice`
 * and `scaledice` tag in it, in order, is a heal. The Rules sheet colours its
 * chips by `healingRolls` and the spell editor's Healing card reads it too
 * (`healRolls` in `SpellEditor.tsx`), so these are their cases, with the Play
 * tab's heal fixtures (`spellRolls.test.ts`): a wording change lands here once.
 */
const CASES: ReadonlyArray<readonly [why: string, text: string, heals: readonly boolean[]]> = [
  // Regain, with hit points either side or tagged as a rules term (the Rules sheet's cases, the
  // Play tab's Cure Wounds and Rift Mend, the Workshop's Healing card).
  ['a potion', 'You regain {@dice 2d4 + 2} hit points when you drink this potion.', [true]],
  ['hit points ahead of the dice', 'A creature regains hit points equal to {@dice 1d8}.', [true]],
  [
    'Cure Wounds (PHB)',
    'A creature you touch regains a number of hit points equal to {@dice 1d8} + your spellcasting ability modifier.',
    [true],
  ],
  [
    "Cure Wounds, as the Play tab's fixture words it",
    'A creature regains hit points equal to {@dice 1d8} + your spellcasting ability modifier.',
    [true],
  ],
  [
    "the Workshop's Healing card",
    'The target regains a number of hit points equal to {@dice 2d8} + your spellcasting ability modifier.',
    [true],
  ],
  [
    'Cure Wounds (XPHB)',
    'A creature you touch regains a number of {@variantrule Hit Points|XPHB} equal to {@dice 2d8} plus your spellcasting ability modifier.',
    [true],
  ],
  [
    'Healing Word (XPHB)',
    'A creature of your choice that you can see within range regains {@variantrule Hit Points|XPHB} equal to {@dice 2d4} plus your spellcasting ability modifier.',
    [true],
  ],
  [
    'hit points tagged after the dice',
    'The target regains {@dice 2d6 + 2} {@variantrule Hit Points|XPHB}.',
    [true],
  ],
  ['Rift Mend', 'Each creature regains {@dice 2d4} hit points.', [true]],
  [
    'damage first, then a regain',
    'The target takes {@damage 3d8} necrotic damage, and you regain {@dice 2d8} hit points.',
    [true],
  ],
  [
    "Lightbringer's Aura (WoW), read through the tagged hit points",
    'Whenever you cast a spell or use {@classFeature Lay On Hands|Paladin|XPHB|1|XPHB} to restore {@variantrule Hit Points|XPHB} to a {@status Bloodied|XPHB} creature within your {@classFeature Aura of Protection|Paladin|XPHB|6|XPHB}, the creature regains an extra {@dice 1d6} {@variantrule Hit Points|XPHB}.',
    [true],
  ],
  // Healing ahead of the dice.
  ['a scaling tag', 'The healing increases by {@scaledice 1d8|1-9|1d8} per slot.', [true]],
  [
    "Cure Wounds' upcast",
    'The healing increases by {@scaledice 1d8|1-9|1d8} for each slot level above 1st.',
    [true],
  ],
  [
    'an untagged step',
    'The healing increases by {@dice 1d8} for each spell slot level above 1st.',
    [true],
  ],
  [
    'dice set for a slot',
    'When you cast this spell using a spell slot of 5th or 6th level, the healing increases to {@dice 4d8}.',
    [true],
  ],
  [
    'damage and healing set apart',
    'When you cast this spell using a spell slot of 7th level or higher, the damage increases to {@damage 5d8} and the healing increases to {@dice 4d8}.',
    [true],
  ],
  // Restore, with hit points just after it (the owner's call, 2026-12-09).
  [
    'Aura of Vitality (XPHB)',
    'When you create the aura and at the start of each of your turns while it persists, you can restore {@dice 2d6} {@variantrule Hit Points|XPHB} to one creature in it.',
    [true],
  ],
  [
    "Aura of Vitality, as the Play tab's fixture words it",
    'At the start of each of your turns, you can restore {@dice 2d6} {@variantrule Hit Points|XPHB} to one creature in it.',
    [true],
  ],
  [
    'the modifier between the dice and the hit points',
    'You restore {@dice 1d8} plus your spellcasting ability modifier {@variantrule Hit Points|XPHB} to it.',
    [true],
  ],
  [
    'Rift Mend, restored',
    'You restore {@dice 2d4} {@variantrule Hit Points|XPHB} to each creature.',
    [true],
  ],
  [
    'the Healer feat (PHB)',
    "As an action, you can spend one use of a {@item healer's kit|phb} to tend to a creature and restore {@dice 1d6 + 4} hit points to it.",
    [true],
  ],
  [
    'the Moon Sickle (TCE)',
    'When you cast a spell that restores hit points, you can roll a {@dice d4} and add the number rolled to the amount of hit points restored.',
    [true],
  ],
  // No heal: a regain of something else, or heal words in another clause.
  ['a regain in the sentence before', 'You regain your breath. Roll {@dice 1d6}.', [false]],
  ["a wand's charges", 'The wand regains {@dice 1d6 + 1} expended charges daily at dawn.', [false]],
  [
    'charges, then hit points in the next sentence',
    'It regains {@dice 1d4} charges. You regain hit points.',
    [false],
  ],
  [
    "a regain that names no hit points (the Workshop's own fixture before)",
    'It regains {@dice 1d8} + your spellcasting ability modifier.',
    [false],
  ],
  [
    "a staff's charges, with another tag before the hit points",
    'The staff regains {@dice 1d6 + 4} expended charges daily at dawn, and if you hold it with {@item holy water (flask)|phb}, you also lose 5 hit points.',
    [false],
  ],
  [
    'healing ahead of a condition tag',
    'If you drink a healing potion while {@condition poisoned}, roll {@dice 1d6}; on a 1 the potion has no effect.',
    [false],
  ],
  [
    'a heal word in a name a tag shows: Greater Mark of Healing (EFA)',
    'When you use the Medical Intuition benefit of your {@feat Mark of Healing|EFA} feat, you can roll {@dice 1d6} instead of {@dice 1d4}.',
    [false, false],
  ],
  [
    'a regain in a clause another roll ends',
    'You regain hit points as the target takes {@damage 2d6} necrotic damage and rolls {@dice 1d4} for its next move.',
    [false],
  ],
  [
    'a full stop between',
    'You regain {@dice 1d4} {@variantrule Hit Points|XPHB}. You regain {@dice 1d4} charges.',
    [true, false],
  ],
  [
    'another roll between',
    'You regain {@dice 1d6} hit points and the target takes {@dice 1d6} necrotic damage.',
    [true, false],
  ],
  [
    'charges, then dice after a semicolon',
    'The wand regains {@dice 1d6 + 1} expended charges daily at dawn; if you expend the last charge, roll a {@dice d20}, and on a 1 you lose {@dice 2d6} hit points.',
    [false, false, false],
  ],
  [
    'a later tag that names the dice rolled',
    'The target regains {@dice 2d8} hit points. If both {@dice 1d8}s show the same number, it also ends one condition.',
    [true, false],
  ],
  [
    "2014 Wish's cost",
    "After enduring that stress, each time you cast a spell until you finish a long rest, you take {@damage 1d10} necrotic damage per level of that spell. In addition, your Strength drops to 3, if it isn't 3 or lower already, for {@dice 2d4} days.",
    [false],
  ],
  // No heal: restore after the dice, far from the hit points, or as another word.
  ['restore after the dice', 'Roll {@dice 1d6} to restore that many hit points.', [false]],
  [
    'hit points past the reach',
    `You restore ${'the shine on a weapon '.repeat(6)}for {@dice 1d6} days, but not its hit points.`,
    [false],
  ],
  [
    'restoring (Supreme Healing, PHB)',
    'For example, instead of restoring {@dice 2d6} hit points to a creature, you restore 12.',
    [false],
  ],
  [
    'hit points in the next sentence',
    'Roll {@dice 1d6}; on a 6 you restore the ward. Its creatures keep their hit points.',
    [false],
  ],
  [
    'hit points 141 characters on',
    'Roll {@dice 1d6}; on a 6 you restore the ward, its shimmer, its hum and its glow, which last until the next dawn, when each creature it shelters, friend or foe alike, loses its hit points.',
    [false],
  ],
  // No heal: a spell that deals damage or restores hit points, whose die adds to either: Spiritual
  // Focus (VRGR), Enhanced Bond (TCE), Empowered Channeling (RHW), and the same said other ways.
  [
    'Spiritual Focus',
    'Starting at 6th level, when you cast a bard spell that deals damage or restores hit points through the Spiritual Focus, roll a {@dice d6}, and you gain a bonus to one damage or healing roll of the spell equal to the number rolled.',
    [false],
  ],
  [
    'Enhanced Bond',
    'Whenever you cast a spell that deals fire damage or restores hit points while your wildfire spirit is summoned, roll a {@dice d8}, and you gain a bonus equal to the number rolled to one damage or healing roll of the spell.',
    [false],
  ],
  [
    'Empowered Channeling',
    'Once per turn, when you cast a Bard spell with a spell slot that deals damage or restores {@variantrule Hit Points|XPHB}, roll {@dice 1d6}.',
    [false],
  ],
  [
    'a comma',
    'When you cast a spell that deals damage, or restores a number of hit points, roll {@dice d4}.',
    [false],
  ],
  [
    'damages',
    'When you cast a spell that damages or restore hit points, roll {@dice d4}.',
    [false],
  ],
  [
    'to a creature',
    'When you cast a spell that deals damage to or restores hit points to a creature, roll {@dice d4}.',
    [false],
  ],
  [
    'and',
    'When you cast a spell that deals damage and restores hit points, roll {@dice d4}.',
    [false],
  ],
  [
    'twice',
    'When you cast a spell that deals damage or restores hit points, or a potion that deals damage or restores hit points, roll {@dice d4}.',
    [false],
  ],
  // A heal word after such a spell is still read.
  [
    'a regain after it',
    'Whenever a spell you cast deals damage or restores hit points, you regain {@dice 1d6} hit points.',
    [true],
  ],
  [
    'the die is what is restored',
    'It deals {@damage 1d8} radiant damage and restores {@dice 1d8} hit points to you.',
    [true],
  ],
  [
    'restore with its dice',
    'If the target is below half its hit points, the spell deals fire damage or restores {@dice 2d6} hit points (your choice).',
    [true],
  ],
  // No heal: dice that grow the damage and the healing both: Earthen (WoW), Land's Aid (XPHB),
  // Improved Defender (EFA), Entropic Embrace and Holy Nova upcasts (WoW), Cauterizing Flames
  // (TCE), the owner's call, 2026-12-09.
  [
    'Earthen',
    'Both the damage and the healing increase by {@dice 1d10} when you reach character levels 5 ({@dice 2d10}), 11 ({@dice 3d10}), and 17 ({@dice 4d10}).',
    [false, false, false, false],
  ],
  [
    "Land's Aid",
    'The damage and healing increase by {@dice 1d6} when you reach Druid levels 10 ({@dice 3d6}) and 14 ({@dice 4d6}).',
    [false, false, false],
  ],
  [
    'Improved Defender',
    'The extra damage and healing of your Arcane Jolt both increase to {@dice 4d6}.',
    [false],
  ],
  [
    'Entropic Embrace',
    'The extra damage or healing from the Touch of the Void effect increases by {@dice 1d4} for each spell slot level above 1.',
    [false],
  ],
  [
    'Holy Nova',
    'The damage and healing each increase by {@dice 1d6} for each spell slot level above 4.',
    [false],
  ],
  [
    'Cauterizing Flames',
    'The healing or damage equals {@dice 2d10} + your Wisdom modifier.',
    [false],
  ],
  [
    'made up: the other order, with a "the"',
    'The healing and the damage each increase by {@dice 1d6}.',
    [false],
  ],
  [
    'made up: the phrase twice',
    'The damage and healing of the spell, and the damage and healing of its aura, increase by {@dice 1d6}.',
    [false],
  ],
  // Healing apart from damage, or a regain or restore after both, is still read.
  [
    'damage in its own clause',
    'The damage increases by 1, and the healing increases by {@dice 1d6}.',
    [true],
  ],
  [
    'no damage',
    'This spell deals no damage and the healing it grants increases by {@dice 1d8} for each slot level above 1st.',
    [true],
  ],
  [
    'no damage, healing from this spell',
    'Undead take no damage and healing from this spell is {@dice 2d8}.',
    [true],
  ],
  [
    'a regain after both',
    'The damage and healing increase, and you regain {@dice 1d6} hit points.',
    [true],
  ],
  // "healing" is not read, but its length still keeps "damage" too far from
  // "and restores" for that guard.
  [
    'a restore after both',
    'The damage and healing increase, and restores {@variantrule Hit Points|XPHB} equal to {@dice 1d6}.',
    [true],
  ],
];

describe('healingRolls, case by case', () => {
  it.each(CASES)('%s', (_why, text, expected) => {
    expect(diceHeals(text)).toEqual(expected);
  });
});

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
