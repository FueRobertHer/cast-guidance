import { describe, expect, it } from 'vitest';
import type { Entity } from '@/data5e/copyMod';
import type { CharacterDoc } from '@/engine/types';
import {
  flurryStrikeCount,
  formatAttackCount,
  spellAttackModifiers,
  spellAttackPlan,
  spellScalesAttackCount,
} from './spellAttacks';

// The pinned release's own text for each spell (v2.42.0).
const scorchingRay2014: Entity = {
  name: 'Scorching Ray',
  source: 'PHB',
  level: 2,
  spellAttack: ['R'],
  entries: [
    'You create three rays of fire and hurl them at targets within range. You can hurl them at one target or several.',
    'Make a ranged spell attack for each ray. On a hit, the target takes {@damage 2d6} fire damage.',
  ],
  entriesHigherLevel: [
    {
      type: 'entries',
      name: 'At Higher Levels',
      entries: [
        'When you cast this spell using a spell slot of 3rd level or higher, you create one additional ray for each slot level above 2nd.',
      ],
    },
  ],
};

const scorchingRay2024: Entity = {
  name: 'Scorching Ray',
  source: 'XPHB',
  level: 2,
  spellAttack: ['R'],
  entries: [
    'You hurl three fiery rays. You can hurl them at one target within range or at several. Make a ranged spell attack for each ray. On a hit, the target takes {@damage 2d6} Fire damage.',
  ],
  entriesHigherLevel: [
    {
      type: 'entries',
      name: 'Using a Higher-Level Spell Slot',
      entries: ['You create one additional ray for each spell slot level above 2.'],
    },
  ],
};

const eldritchBlast2014: Entity = {
  name: 'Eldritch Blast',
  source: 'PHB',
  level: 0,
  spellAttack: ['R'],
  entries: [
    'A beam of crackling energy streaks toward a creature within range. Make a ranged spell attack against the target. On a hit, the target takes {@damage 1d10} force damage.',
    'The spell creates more than one beam when you reach higher levels: two beams at 5th level, three beams at 11th level, and four beams at 17th level. You can direct the beams at the same target or at different ones. Make a separate attack roll for each beam.',
  ],
};

const eldritchBlast2024: Entity = {
  name: 'Eldritch Blast',
  source: 'XPHB',
  level: 0,
  spellAttack: ['R'],
  entries: [
    'You hurl a beam of crackling energy. Make a ranged spell attack against one creature or object in range. On a hit, the target takes {@damage 1d10} Force damage.',
  ],
  entriesHigherLevel: [
    {
      type: 'entries',
      name: 'Cantrip Upgrade',
      entries: [
        'The spell creates two beams at level 5, three beams at level 11, and four beams at level 17. You can direct the beams at the same target or at different ones. Make a separate attack roll for each beam.',
      ],
    },
  ],
};

const steelWindStrike: Entity = {
  name: 'Steel Wind Strike',
  source: 'XGE',
  level: 5,
  spellAttack: ['M'],
  entries: [
    'You flourish the weapon used in the casting and then vanish to strike like the wind. Choose up to five creatures you can see within range. Make a melee spell attack against each target. On a hit, a target takes {@damage 6d10} force damage.',
  ],
};

const jimsMagicMissile: Entity = {
  name: "Jim's Magic Missile",
  source: 'AI',
  level: 1,
  spellAttack: ['R'],
  entries: [
    {
      type: 'quote',
      entries: [
        "Jim's magic missile is an ancient and powerful spell, as well as being the name of my band in Wizard Academy.",
      ],
      by: 'Jim Darkmagic',
    },
    "Any apprentice wizard can cast a boring old magic missile. Sure, it always strikes its target. Yawn. Do away with the drudgery of your grandfather's magic with this improved version of the spell, as used by Jim Darkmagic!",
    'You create three twisting, whistling, hypoallergenic, gluten-free darts of magical force. Each dart targets a creature of your choice that you can see within range. Make a ranged spell attack for each missile. On a hit, a missile deals {@damage 2d4} force damage to its target.',
    'If the attack roll scores a critical hit, the target of that missile takes {@damage 5d4} force damage instead of you rolling damage twice for a critical hit. If the attack roll for any missile is a 1, all missiles miss their targets and blow up in your face, dealing 1 force damage per missile to you.',
  ],
  entriesHigherLevel: [
    {
      type: 'entries',
      name: 'At Higher Levels',
      entries: [
        'When you cast this spell using a spell slot of 2nd level or higher, the spell creates one more dart, and the royalty component increases by 1 gp, for each slot level above 1st.',
      ],
    },
  ],
};

const bladeOfDisaster2020: Entity = {
  name: 'Blade of Disaster',
  source: 'TCE',
  level: 9,
  spellAttack: ['M'],
  entries: [
    'You create a blade-shaped planar rift about 3 feet long in an unoccupied space you can see within range. The blade lasts for the duration. When you cast this spell, you can make up to two melee spell attacks with the blade, each one against a creature, loose object, or structure within 5 feet of the blade. On a hit, the target takes {@damage 4d12} force damage. This attack scores a critical hit if the number on the {@dice d20} is 18 or higher. On a critical hit, the blade deals an extra {@damage 8d12} force damage (for a total of {@damage 12d12} force damage).',
    'As a bonus action on your turn, you can move the blade up to 30 feet to an unoccupied space you can see and then make up to two melee spell attacks with it again.',
    'The blade can harmlessly pass through any barrier, including a {@spell wall of force}.',
  ],
};

const bladeOfDisaster2025: Entity = {
  name: 'Blade of Disaster',
  source: 'FRHoF',
  level: 9,
  spellAttack: ['M'],
  entries: [
    'You create a 3-foot-long blade-shaped planar rift that lasts for the duration. The rift appears within range in a space of your choice, and you can immediately make up to two melee spell attacks, each one against a creature or object within 5 feet of the rift. On a hit, the target takes {@damage 10d6} Force damage. This attack scores a {@variantrule Critical Hit|XPHB} if the number on the {@dice d20} is 18 or higher.',
    'As a {@variantrule Bonus Action|XPHB} on your later turns, you can move the rift up to 60 feet and repeat the two attacks against a creature or an object within 5 feet of it. You can direct the attacks at the same target or at different ones.',
    'The blade can harmlessly pass through any barrier, including ones created by spells like {@spell Wall of Force|XPHB}.',
  ],
};

const magicMissile: Entity = {
  name: 'Magic Missile',
  source: 'PHB',
  level: 1,
  entries: [
    'You create three glowing darts of magical force. Each dart hits a creature of your choice that you can see within range. A dart deals {@damage 1d4 + 1} force damage to its target.',
  ],
  entriesHigherLevel: [
    { entries: ['The spell creates one more dart for each slot level above 1st.'] },
  ],
};

const fireBolt: Entity = {
  name: 'Fire Bolt',
  level: 0,
  spellAttack: ['R'],
  entries: [
    'Make a ranged spell attack against the target. On a hit, it takes {@damage 1d10} fire damage.',
  ],
};

describe('spellAttackPlan', () => {
  it.each([scorchingRay2014, scorchingRay2024])(
    'counts $source Scorching Ray rays by slot',
    (spell) => {
      expect(spellAttackPlan(spell, { characterLevel: 3, slotLevel: 2 })).toEqual({
        count: 3,
        unit: 'ray',
      });
      expect(spellAttackPlan(spell, { characterLevel: 5 })).toEqual({ count: 3, unit: 'ray' });
      expect(spellAttackPlan(spell, { characterLevel: 5, slotLevel: 3 })?.count).toBe(4);
      expect(spellAttackPlan(spell, { characterLevel: 7, slotLevel: 4 })?.count).toBe(5);
    },
  );

  it.each([eldritchBlast2014, eldritchBlast2024])(
    'counts $source Eldritch Blast beams by character level',
    (spell) => {
      for (const level of [0, 1, 4]) {
        expect(spellAttackPlan(spell, { characterLevel: level })).toBeUndefined();
      }
      expect(spellAttackPlan(spell, { characterLevel: 5 })).toEqual({ count: 2, unit: 'beam' });
      expect(spellAttackPlan(spell, { characterLevel: 10 })).toEqual({ count: 2, unit: 'beam' });
      expect(spellAttackPlan(spell, { characterLevel: 11 })).toEqual({ count: 3, unit: 'beam' });
      expect(spellAttackPlan(spell, { characterLevel: 16 })).toEqual({ count: 3, unit: 'beam' });
      expect(spellAttackPlan(spell, { characterLevel: 17 })).toEqual({ count: 4, unit: 'beam' });
      expect(spellAttackPlan(spell, { characterLevel: 20 })).toEqual({ count: 4, unit: 'beam' });
    },
  );

  it('reads "up to five creatures" as up to five distinct targets', () => {
    expect(spellAttackPlan(steelWindStrike, { characterLevel: 9, slotLevel: 5 })).toEqual({
      count: 5,
      unit: 'target',
      upTo: true,
      distinctTargets: true,
    });
  });

  it('reads Jim’s Magic Missile: every dart rolls first, a 1 hurts, a critical hit rolls 5d4', () => {
    expect(spellAttackPlan(jimsMagicMissile, { characterLevel: 1, slotLevel: 1 })).toEqual({
      count: 3,
      unit: 'dart',
      critExpr: '5d4',
      allMissOnOne: {
        selfDamagePerAttack: 1,
        damageType: 'force',
        reason: 'All darts roll first: a 1 on any dart makes every dart miss.',
      },
    });
    // "one more dart, and the royalty component increases by 1 gp, for each slot level above 1st"
    expect(spellAttackPlan(jimsMagicMissile, { characterLevel: 5, slotLevel: 3 })?.count).toBe(5);
    expect(spellScalesAttackCount(jimsMagicMissile)).toBe(true);
  });

  it.each([bladeOfDisaster2020, bladeOfDisaster2025])(
    'reads $source Blade of Disaster: up to two attacks, a critical hit from 18',
    (spell) => {
      const plan = spellAttackPlan(spell, { characterLevel: 17, slotLevel: 9 });
      expect(plan).toMatchObject({ count: 2, unit: 'attack', upTo: true, critFrom: 18 });
      // Both attacks may strike one creature.
      expect(plan).not.toHaveProperty('distinctTargets');
      expect(plan).not.toHaveProperty('batchBlocked');
      expect(spellScalesAttackCount(spell)).toBe(false);
    },
  );

  it('reads the total a critical hit deals, never the extra', () => {
    expect(spellAttackModifiers(bladeOfDisaster2020)).toEqual({ critFrom: 18, critExpr: '12d12' });
    expect(spellAttackModifiers(bladeOfDisaster2025)).toEqual({ critFrom: 18 });
    expect(spellAttackModifiers(jimsMagicMissile)).toEqual({ critExpr: '5d4' });
    expect(spellAttackModifiers(scorchingRay2014)).toBeUndefined();
    expect(spellAttackModifiers(undefined)).toBeUndefined();
  });

  it('reads a critical hit’s own dice in shorter words', () => {
    const own: Entity = {
      name: 'Homebrew Bolts',
      level: 1,
      spellAttack: ['R'],
      entries: [
        'You loose two bolts. Make a ranged spell attack for each bolt. On a critical hit, the target takes {@damage 4d6} instead.',
      ],
    };
    expect(spellAttackPlan(own, { characterLevel: 1 })).toEqual({
      count: 2,
      unit: 'bolt',
      critExpr: '4d6',
    });
  });

  it('rolls one by one when it cannot read what a 1 or a critical hit does', () => {
    const bolts = (rule: string): Entity => ({
      name: 'Homebrew Bolts',
      level: 1,
      spellAttack: ['R'],
      entries: [`You loose two bolts. Make a ranged spell attack for each bolt. ${rule}`],
    });
    expect(
      spellAttackPlan(bolts('If you roll a 1 on any of them, every bolt turns on you.'), {
        characterLevel: 1,
      }),
    ).toEqual({
      count: 2,
      unit: 'bolt',
      batchBlocked: 'A 1 on one attack roll changes every bolt, so roll them one by one.',
    });
    expect(
      spellAttackPlan(bolts('A critical hit stuns the target instead of dealing damage.'), {
        characterLevel: 1,
      }),
    ).toEqual({
      count: 2,
      unit: 'bolt',
      batchBlocked: 'A critical hit has its own damage here, so roll each bolt one by one.',
    });
  });

  it('reads all missing on a 1 with no damage to the caster', () => {
    const fizzle: Entity = {
      name: 'Fizzle Darts',
      level: 1,
      spellAttack: ['R'],
      entries: [
        'You create two darts. Make a ranged spell attack for each dart. If the attack roll for any dart is a 1, all darts miss.',
      ],
    };
    expect(spellAttackPlan(fizzle, { characterLevel: 1 })?.allMissOnOne).toEqual({
      reason: 'All darts roll first: a 1 on any dart makes every dart miss.',
    });
  });

  it('reads homebrew written the same way, with digits', () => {
    const orbs: Entity = {
      name: 'Orb Volley',
      level: 3,
      spellAttack: ['R'],
      entries: ['You conjure 4 orbs. Make a ranged spell attack for each orb.'],
      entriesHigherLevel: ['You create two additional orbs for each slot level above 3rd.'],
    };
    expect(spellAttackPlan(orbs, { characterLevel: 5, slotLevel: 5 })).toEqual({
      count: 8,
      unit: 'orb',
    });
  });

  it('has no plan for a spell with one attack roll or none', () => {
    expect(spellAttackPlan(undefined, { characterLevel: 5 })).toBeUndefined();
    expect(spellAttackPlan(fireBolt, { characterLevel: 17 })).toBeUndefined();
    // Magic Missile makes no attack roll at all: its darts always hit.
    expect(spellAttackPlan(magicMissile, { characterLevel: 5, slotLevel: 3 })).toBeUndefined();
    // The same words without a spell attack are not a plan.
    const { spellAttack: _, ...noAttack } = scorchingRay2014;
    expect(spellAttackPlan(noAttack, { characterLevel: 5 })).toBeUndefined();
  });

  // The pinned release's other spells of several attack rolls, each another noun or shape.
  it('reads a spell that makes one at its own level and one more per slot', () => {
    const spellfireFlare: Entity = {
      name: 'Spellfire Flare',
      source: 'FRHoF',
      level: 1,
      spellAttack: ['R'],
      entries: [
        'You unleash a blast of brilliant fire. Make a ranged spell attack against a target within range. On a hit, the target takes {@damage 2d10} Radiant damage.',
      ],
      entriesHigherLevel: [
        {
          type: 'entries',
          name: 'Using a Higher-Level Spell Slot',
          entries: [
            'You create an additional blast for each spell slot level above 1. You can direct the blasts at the same target or at different ones. Make a separate attack roll for each blast.',
          ],
        },
      ],
    };
    expect(spellAttackPlan(spellfireFlare, { characterLevel: 3, slotLevel: 1 })).toBeUndefined();
    expect(spellAttackPlan(spellfireFlare, { characterLevel: 3, slotLevel: 3 })).toEqual({
      count: 3,
      unit: 'blast',
    });
  });

  it('reads the noun a spell names in its own "for each"', () => {
    const shards: Entity = {
      name: 'Flurry',
      source: 'WoW',
      level: 3,
      spellAttack: ['R'],
      entries: [
        'You hurl three shards of ice at one target within range or at several. Make a ranged spell attack for each shard. On a hit, the target takes {@damage 3d6} Cold damage.',
      ],
      entriesHigherLevel: [
        'You create one additional shard of ice for each spell slot level above 3.',
      ],
    };
    expect(spellAttackPlan(shards, { characterLevel: 5, slotLevel: 4 })).toEqual({
      count: 4,
      unit: 'shard',
    });
  });

  it('reads "at up to two targets ... a spell attack for each target"', () => {
    const azureStrike: Entity = {
      name: 'Azure Strike',
      source: 'WoW',
      level: 1,
      spellAttack: ['R'],
      entries: [
        'You fire rays of arcane and frigid energy at up to two targets within range that are within 30 feet of each other. Make a ranged spell attack for each target.',
      ],
    };
    expect(spellAttackPlan(azureStrike, { characterLevel: 1 })).toEqual({
      count: 2,
      unit: 'target',
      upTo: true,
      distinctTargets: true,
    });
  });

  it('stays linear on a long run of unclosed tags', () => {
    const hostile: Entity = {
      name: 'Hostile',
      level: 1,
      spellAttack: ['R'],
      entries: [`${'{@damage '.repeat(45_000)} make a ranged spell attack for each ray`],
    };
    expect(spellAttackPlan(hostile, { characterLevel: 5 })).toBeUndefined();
  }, 2000);

  it('stays linear on a long run of words with no count', () => {
    const hostile: Entity = {
      name: 'Hostile',
      level: 1,
      spellAttack: ['R'],
      entries: [
        `${'three word, '.repeat(40_000)}. Make a ranged spell attack for each ray. ${'one more ray and '.repeat(20_000)}`,
      ],
      entriesHigherLevel: ['two beams at '.repeat(20_000)],
    };
    expect(spellAttackPlan(hostile, { characterLevel: 5 })).toBeUndefined();
  }, 2000);

  it('stays linear on long runs of the critical hit and misfire words', () => {
    const hostile: Entity = {
      name: 'Hostile',
      level: 1,
      spellAttack: ['R'],
      entries: [
        `${'critical hit takes 1d4 (for a total of '.repeat(20_000)} ${'if the attack roll for any dart is a 1, all darts miss dealing 1 force damage per '.repeat(10_000)} ${'make up to scores a critical hit if the number on the d20 is '.repeat(10_000)}`,
      ],
    };
    expect(spellAttackPlan(hostile, { characterLevel: 5 })).toBeUndefined();
    expect(spellAttackModifiers(hostile)).toBeUndefined();
  }, 2000);
});

describe('an entry’s own attack roll rules', () => {
  const guided = (spell: Entity, spellAttack: unknown, v = 1): Entity => ({
    ...spell,
    castGuidance: { v, spellAttack },
  });

  it('wins field by field over what the text says', () => {
    const own = guided(jimsMagicMissile, {
      unit: 'Bolt',
      critDice: '6d4',
      allMissOnOne: { selfDamagePerAttack: 2, damageType: 'fire' },
    });
    expect(spellAttackPlan(own, { characterLevel: 1, slotLevel: 2 })).toEqual({
      count: 4,
      unit: 'bolt',
      critExpr: '6d4',
      allMissOnOne: {
        selfDamagePerAttack: 2,
        damageType: 'fire',
        reason: 'All bolts roll first: a 1 on any bolt makes every bolt miss.',
      },
    });
    expect(spellAttackModifiers(guided(bladeOfDisaster2020, { critFrom: 19 }))).toEqual({
      critFrom: 19,
      critExpr: '12d12',
    });
  });

  it('holds a stored count alone, and adds a stored count per slot to either', () => {
    const fixed = guided(scorchingRay2014, { count: 2 });
    expect(spellAttackPlan(fixed, { characterLevel: 5, slotLevel: 4 })).toEqual({
      count: 2,
      unit: 'ray',
    });
    expect(spellScalesAttackCount(fixed)).toBe(false);
    const steeper = guided(scorchingRay2014, { morePerSlot: 2 });
    expect(spellAttackPlan(steeper, { characterLevel: 5, slotLevel: 4 })?.count).toBe(7);
    const both = guided(fireBolt, { count: 2, morePerSlot: 1, unit: 'spark' });
    expect(spellAttackPlan({ ...both, level: 1 }, { characterLevel: 1, slotLevel: 3 })).toEqual({
      count: 4,
      unit: 'spark',
    });
  });

  it('gives a homebrew cantrip its count by character level', () => {
    const tiers = guided(fireBolt, {
      count: { byLevel: { '1': 1, '5': 2, '11': 3, '17': 4 } },
      unit: 'mote',
      distinctTargets: true,
    });
    expect(spellAttackPlan(tiers, { characterLevel: 4 })).toBeUndefined();
    expect(spellAttackPlan(tiers, { characterLevel: 11 })).toEqual({
      count: 3,
      unit: 'mote',
      distinctTargets: true,
    });
    expect(spellScalesAttackCount(tiers)).toBe(true);
    // A table starting past level 1 gives one below its first row.
    const late = guided(fireBolt, { count: { byLevel: { '5': 2 } } });
    expect(spellAttackPlan(late, { characterLevel: 1 })).toBeUndefined();
    expect(spellAttackPlan(late, { characterLevel: 5 })).toEqual({ count: 2, unit: 'attack' });
  });

  it('gives a spell of one attack its critical hit rules, and no plan', () => {
    const keen = guided(fireBolt, { critFrom: 19, critDice: '3d10' });
    expect(spellAttackPlan(keen, { characterLevel: 5 })).toBeUndefined();
    expect(spellAttackModifiers(keen)).toEqual({ critFrom: 19, critExpr: '3d10' });
    expect(spellAttackPlan(guided(fireBolt, { count: 1 }), { characterLevel: 5 })).toBeUndefined();
  });

  it('is not read from guidance of a newer version, or on a spell with no attack', () => {
    expect(
      spellAttackPlan(guided(fireBolt, { count: 3 }, 2), { characterLevel: 5 }),
    ).toBeUndefined();
    expect(spellAttackModifiers(guided(fireBolt, { critFrom: 18 }, 2))).toBeUndefined();
    expect(
      spellAttackPlan(guided(magicMissile, { count: 3 }), { characterLevel: 5 }),
    ).toBeUndefined();
  });

  it('keeps allMissOnOne active even when prose mentions an unreadable crit rule', () => {
    const weird: Entity = {
      name: 'Volatile Bolts',
      level: 1,
      spellAttack: ['R'],
      entries: [
        'You fire three bolts. Make a ranged spell attack for each bolt. On a critical hit, the target is stunned instead.',
      ],
      castGuidance: {
        v: 1,
        spellAttack: { allMissOnOne: { selfDamagePerAttack: 2, damageType: 'force' } },
      },
    };
    const plan = spellAttackPlan(weird, { characterLevel: 1, slotLevel: 1 });
    expect(plan?.batchBlocked).toBeUndefined();
    expect(plan?.allMissOnOne).toEqual({
      selfDamagePerAttack: 2,
      damageType: 'force',
      reason: 'All bolts roll first: a 1 on any bolt makes every bolt miss.',
    });
  });

  it('lets explicit false in stored guidance turn off prose upTo, distinctTargets, and allMissOnOne', () => {
    const plainBlade = guided(bladeOfDisaster2020, { upTo: false });
    expect(spellAttackPlan(plainBlade, { characterLevel: 17, slotLevel: 9 })?.upTo).toBeUndefined();

    const plainJmm = guided(jimsMagicMissile, { allMissOnOne: false });
    const plan = spellAttackPlan(plainJmm, { characterLevel: 1, slotLevel: 1 });
    expect(plan?.allMissOnOne).toBeUndefined();
    expect(plan?.batchBlocked).toBeUndefined();
  });
});

describe('flurryStrikeCount', () => {
  const doc = (
    rulesVersion: '2014' | '2024',
    classes: Array<[string, number]>,
  ): Pick<CharacterDoc, 'rulesVersion' | 'classes'> => ({
    rulesVersion,
    classes: classes.map(([name, levels]) => ({ ref: { name, source: 'X' }, levels, hp: [] })),
  });

  it('gives a 2024 Monk of 10th level or more three strikes', () => {
    expect(flurryStrikeCount(doc('2024', [['Monk', 10]]))).toBe(3);
    expect(
      flurryStrikeCount(
        doc('2024', [
          ['monk', 12],
          ['Fighter', 2],
        ]),
      ),
    ).toBe(3);
  });

  it('gives two otherwise', () => {
    expect(
      flurryStrikeCount(
        doc('2024', [
          ['Monk', 9],
          ['Fighter', 5],
        ]),
      ),
    ).toBe(2);
    expect(flurryStrikeCount(doc('2014', [['Monk', 20]]))).toBe(2);
  });
});

describe('formatAttackCount', () => {
  it('says the count with its unit', () => {
    expect(formatAttackCount(3, 'ray')).toBe('3 rays');
    expect(formatAttackCount(1, 'target')).toBe('1 target');
    expect(formatAttackCount(5, 'target', true)).toBe('up to 5 targets');
  });
});
