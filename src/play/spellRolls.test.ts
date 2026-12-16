import { describe, expect, it } from 'vitest';
import type { Entity } from '@/data5e/copyMod';
import { spellRollActions } from './spellRolls';

const fireBolt: Entity = {
  name: 'Fire Bolt',
  level: 0,
  entries: [
    'On a hit, the target takes {@damage 1d10} fire damage.',
    'Damage increases at 5th ({@damage 2d10}), 11th ({@damage 3d10}), and 17th ({@damage 4d10}).',
  ],
  scalingLevelDice: {
    label: 'fire damage',
    scaling: { '1': '1d10', '5': '2d10', '11': '3d10', '17': '4d10' },
  },
};

describe('spellRollActions', () => {
  it.each([
    [1, '1d10'],
    [5, '2d10'],
    [10, '2d10'],
    [11, '3d10'],
    [17, '4d10'],
    [20, '4d10'],
  ])('scales Fire Bolt at character level %i', (characterLevel, expr) => {
    expect(spellRollActions(fireBolt, { characterLevel })).toEqual([
      { expr, label: 'Fire Bolt fire damage', variant: 'damage' },
    ]);
  });

  it('applies slot scaling and the spellcasting modifier to healing', () => {
    const cureWounds: Entity = {
      name: 'Cure Wounds',
      level: 1,
      entries: [
        'A creature regains hit points equal to {@dice 1d8} + your spellcasting ability modifier.',
      ],
      entriesHigherLevel: [
        'The healing increases by {@scaledice 1d8|1-9|1d8} for each slot level above 1st.',
      ],
    };
    expect(
      spellRollActions(cureWounds, { characterLevel: 5, slotLevel: 3, abilityModifier: 3 }),
    ).toEqual([{ expr: '3d8+3', label: 'Cure Wounds healing', variant: 'heal' }]);
  });

  it('reads "restore ... Hit Points" as healing, as the 2024 Aura of Vitality says it', () => {
    const aura: Entity = {
      name: 'Aura of Vitality',
      level: 3,
      entries: [
        'At the start of each of your turns, you can restore {@dice 2d6} {@variantrule Hit Points|XPHB} to one creature in it.',
      ],
    };
    expect(spellRollActions(aura, { characterLevel: 5 })).toEqual([
      { expr: '2d6', label: 'Aura of Vitality healing', variant: 'heal' },
    ]);
    // The tags between count toward the gap: 67 characters here.
    const mend: Entity = {
      name: 'Mend',
      level: 1,
      entries: [
        'You restore {@dice 1d8} plus your spellcasting ability modifier {@variantrule Hit Points|XPHB} to it.',
      ],
    };
    expect(spellRollActions(mend, { characterLevel: 5, abilityModifier: 3 })).toEqual([
      { expr: '1d8+3', label: 'Mend healing', variant: 'heal' },
    ]);
  });

  it('reads no healing in "restore" with hit points in another sentence or far past it', () => {
    const roll = (text: string) =>
      spellRollActions({ name: 'Mend Ward', level: 1, entries: [text] }, { characterLevel: 5 });
    const plain = [{ expr: '1d6', label: 'Mend Ward roll', variant: 'dice' }];
    expect(
      roll('Roll {@dice 1d6}; on a 6 you restore the ward. Its creatures keep their hit points.'),
    ).toEqual(plain);
    // 141 characters on, past the bound.
    expect(
      roll(
        'Roll {@dice 1d6}; on a 6 you restore the ward, its shimmer, its hum and its glow, which last until the next dawn, when each creature it shelters, friend or foe alike, loses its hit points.',
      ),
    ).toEqual(plain);
  });

  it('names and rolls damage that heals its caster as damage', () => {
    const vampiricTouch: Entity = {
      name: 'Vampiric Touch',
      level: 3,
      entries: [
        'On a hit, the target takes {@damage 3d6} necrotic damage, and you regain hit points equal to half the amount of necrotic damage dealt.',
      ],
    };
    expect(spellRollActions(vampiricTouch, { characterLevel: 5 })).toEqual([
      { expr: '3d6', label: 'Vampiric Touch necrotic damage', variant: 'damage' },
    ]);
  });

  it('keeps distinct rolls for spells with multiple effects', () => {
    const spell: Entity = {
      name: 'Ice Test',
      level: 1,
      entries: [
        'The target takes {@damage 1d10} piercing damage, then nearby creatures take {@damage 2d6} cold damage.',
      ],
    };
    expect(spellRollActions(spell, { characterLevel: 1 })).toEqual([
      { expr: '1d10', label: 'Ice Test piercing damage', variant: 'damage' },
      { expr: '2d6', label: 'Ice Test cold damage', variant: 'damage' },
    ]);
  });

  it('surfaces non-damage dice such as Guidance', () => {
    const guidance: Entity = {
      name: 'Guidance',
      level: 0,
      entries: ['The target can roll a {@dice d4} and add it to an ability check.'],
    };
    expect(spellRollActions(guidance, { characterLevel: 1 })).toEqual([
      // Written as a bare "d4" in the book; a chip reading "d4" looks like an
      // instruction rather than a roll, so the count is spelled out.
      { expr: '1d4', label: 'Guidance roll', variant: 'dice' },
    ]);
  });
});

describe('spellRollActions: one chip per thing you actually roll', () => {
  // Real 5etools wording, where the ladder sentence tags its increment.
  const realFireBolt: Entity = {
    name: 'Fire Bolt',
    level: 0,
    entries: [
      'On a hit, the target takes {@damage 1d10} fire damage.',
      "This spell's damage increases by {@dice 1d10} when you reach 5th level ({@damage 2d10}), 11th level ({@damage 3d10}), and 17th level ({@damage 4d10}).",
    ],
    scalingLevelDice: {
      label: 'fire damage',
      scaling: { '1': '1d10', '5': '2d10', '11': '3d10', '17': '4d10' },
    },
  };

  it('drops the increment the ladder sentence quotes', () => {
    // The "+1d10 per tier" figure is a description of the scaling, and the chip
    // beside it already shows what this character rolls.
    expect(spellRollActions(realFireBolt, { characterLevel: 5 })).toEqual([
      { expr: '2d10', label: 'Fire Bolt fire damage', variant: 'damage' },
    ]);
  });

  it('shows the first tier to a sheet below the first tier', () => {
    // A character with no class yet is level 0. Every tier at once read as four
    // different attacks; the cantrip has one die and this is it.
    expect(spellRollActions(realFireBolt, { characterLevel: 0 })).toEqual([
      { expr: '1d10', label: 'Fire Bolt fire damage', variant: 'damage' },
    ]);
  });

  it('keeps a roll that merely sits near the word level', () => {
    const spell: Entity = {
      name: 'Level Test',
      level: 1,
      entries: ['The target takes {@damage 2d6} cold damage on a failed save at any level.'],
    };
    expect(spellRollActions(spell, { characterLevel: 1 })).toEqual([
      { expr: '2d6', label: 'Level Test cold damage', variant: 'damage' },
    ]);
  });
});

describe('spellRollActions: spells with two outcomes', () => {
  // Toll the Dead rolls a d8, or a d12 against a wounded target, so 5etools
  // gives it two scaling blocks in an array rather than one.
  const tollTheDead: Entity = {
    name: 'Toll the Dead',
    level: 0,
    entries: [
      'The target must succeed on a Wisdom saving throw or take {@damage 1d8} necrotic damage. If the target is missing any of its hit points, it instead takes {@damage 1d12} necrotic damage.',
      "The spell's damage increases by one die when you reach 5th level ({@damage 2d8} or {@damage 2d12}), 11th level ({@damage 3d8} or {@damage 3d12}), and 17th level ({@damage 4d8} or {@damage 4d12}).",
    ],
    scalingLevelDice: [
      { label: 'necrotic damage', scaling: { '1': '1d8', '5': '2d8', '11': '3d8', '17': '4d8' } },
      {
        label: 'necrotic damage to wounded creature',
        scaling: { '1': '1d12', '5': '2d12', '11': '3d12', '17': '4d12' },
      },
    ],
  };

  it('keeps one chip per outcome, at the right tier', () => {
    // An array of blocks used to match nothing, so the whole ladder came from
    // the prose instead: eight chips, at every level, for a two-choice spell.
    expect(spellRollActions(tollTheDead, { characterLevel: 5 })).toEqual([
      { expr: '2d8', label: 'Toll the Dead necrotic damage', variant: 'damage' },
      {
        expr: '2d12',
        label: 'Toll the Dead necrotic damage to wounded creature',
        variant: 'damage',
      },
    ]);
  });
});

// Real v2.32.0 data: the secondary block carries a 5etools template variable,
// and the on-hit block starts at 5th level.
const greenFlameBlade: Entity = {
  name: 'Green-Flame Blade',
  source: 'TCE',
  level: 0,
  entries: [
    "On a hit, the target suffers the weapon attack's normal effects, and you can cause green fire to leap from the target to a different creature of your choice that you can see within 5 feet of it. The second creature takes fire damage equal to your spellcasting ability modifier.",
    "This spell's damage increases when you reach certain levels. At 5th level, the melee attack deals an extra {@damage 1d8} fire damage to the target on a hit, and the fire damage to the second creature increases to {@damage 1d8} + your spellcasting ability modifier. Both damage rolls increase by {@damage 1d8} at 11th level ({@damage 2d8} and {@damage 2d8}) and 17th level ({@damage 3d8} and {@damage 3d8}).",
  ],
  scalingLevelDice: [
    {
      label: 'fire damage to secondary creature',
      scaling: {
        '1': '{{spellcasting_mod}}',
        '5': '1d8 + {{spellcasting_mod}}',
        '11': '2d8 + {{spellcasting_mod}}',
        '17': '3d8 + {{spellcasting_mod}}',
      },
    },
    { label: 'fire damage on hit', scaling: { '5': '1d8', '11': '2d8', '17': '3d8' } },
  ],
};

const secondary = (expr: string) => ({
  expr,
  label: 'Green-Flame Blade fire damage to secondary creature',
  variant: 'damage',
});
const onHit = (expr: string) => ({
  expr,
  label: 'Green-Flame Blade fire damage on hit',
  variant: 'damage',
});

describe('spellRollActions: the spellcasting modifier template', () => {
  it.each([1, 2, 3, 4])('rolls only the modifier at level %i, with no on-hit die', (level) => {
    expect(
      spellRollActions(greenFlameBlade, { characterLevel: level, abilityModifier: 3 }),
    ).toEqual([secondary('3')]);
  });

  it.each([
    [5, '1d8'],
    [11, '2d8'],
    [17, '3d8'],
  ])('adds the modifier to the secondary die at level %i', (level, die) => {
    expect(
      spellRollActions(greenFlameBlade, { characterLevel: level, abilityModifier: 3 }),
    ).toEqual([secondary(`${die}+3`), onHit(die)]);
  });

  it('writes a negative modifier with its own sign', () => {
    expect(spellRollActions(greenFlameBlade, { characterLevel: 5, abilityModifier: -1 })).toEqual([
      secondary('1d8-1'),
      onHit('1d8'),
    ]);
  });

  it('offers no fixed roll of zero or less', () => {
    expect(spellRollActions(greenFlameBlade, { characterLevel: 1, abilityModifier: -1 })).toEqual(
      [],
    );
    expect(spellRollActions(greenFlameBlade, { characterLevel: 1, abilityModifier: 0 })).toEqual(
      [],
    );
    expect(spellRollActions(greenFlameBlade, { characterLevel: 5, abilityModifier: 0 })).toEqual([
      secondary('1d8'),
      onHit('1d8'),
    ]);
  });

  it('drops the term when no modifier is known', () => {
    // Level 1 leaves nothing to roll, and the prose's 5th-level dice stay
    // description rather than turning into chips.
    expect(spellRollActions(greenFlameBlade, { characterLevel: 1 })).toEqual([]);
    expect(spellRollActions(greenFlameBlade, { characterLevel: 5 })).toEqual([
      secondary('1d8'),
      onHit('1d8'),
    ]);
  });

  it('gives a sheet with no class yet the 1st-level rolls, not 5th-level dice', () => {
    // Level 0 rolls as level 1: the modifier alone, and no on-hit die.
    expect(spellRollActions(greenFlameBlade, { characterLevel: 0, abilityModifier: 2 })).toEqual([
      secondary('2'),
    ]);
    expect(spellRollActions(greenFlameBlade, { characterLevel: 0 })).toEqual([]);
  });

  it('drops a roll carrying any other template it cannot fill', () => {
    const spell: Entity = {
      name: 'Template Test',
      level: 0,
      entries: ['Deals {@damage 1d6} cold damage.'],
      scalingLevelDice: { label: 'cold damage', scaling: { '1': '1d6+{{summon_level}}' } },
    };
    expect(spellRollActions(spell, { characterLevel: 1, abilityModifier: 3 })).toEqual([]);
  });

  it('keeps the prose dice when the block has no scaling table', () => {
    const spell: Entity = {
      name: 'Broken Block',
      level: 0,
      entries: ['Deals {@damage 1d6} cold damage.'],
      scalingLevelDice: { label: 'cold damage' },
    };
    expect(spellRollActions(spell, { characterLevel: 1 })).toEqual([
      { expr: '1d6', label: 'Broken Block cold damage', variant: 'damage' },
    ]);
  });
});

describe('spellRollActions with a higher slot', () => {
  // Shaped like Acid Arrow: one tag grows both the initial and the later
  // damage, its base rolls separated by a semicolon.
  const acidArrow: Entity = {
    name: 'Acid Dart',
    level: 2,
    entries: [
      'On a hit, the target takes {@damage 4d4} acid damage now and {@damage 2d4} acid damage later.',
    ],
    entriesHigherLevel: ['Both increase by {@scaledamage 4d4;2d4|2-9|1d4} per slot level above 2.'],
  };

  it.each([
    [2, '4d4', '2d4'],
    [3, '5d4', '3d4'],
    [9, '11d4', '9d4'],
  ])('grows each base roll a tag lists, at slot %i', (slotLevel, initial, later) => {
    expect(
      spellRollActions(acidArrow, { characterLevel: 5, slotLevel }).map((r) => r.expr),
    ).toEqual([initial, later]);
  });

  // Shaped like the 2014 Spiritual Weapon: the tag lists every other level.
  const everyOther: Entity = {
    name: 'Floating Blade',
    level: 2,
    entries: ['The target takes {@damage 1d8} force damage.'],
    entriesHigherLevel: ['It increases by {@scaledamage 1d8|2,4,6,8|1d8} every two levels.'],
  };

  it.each([
    [2, '1d8'],
    [3, '1d8'],
    [4, '2d8'],
    [5, '2d8'],
    [8, '4d8'],
    [9, '4d8'],
  ])('grows only at the levels a tag lists, at slot %i', (slotLevel, expr) => {
    expect(spellRollActions(everyOther, { characterLevel: 5, slotLevel })[0]?.expr).toBe(expr);
  });

  it("keeps the printed roll at the spell's own level when a tag lists lower ones", () => {
    const early: Entity = {
      name: 'Early Tag',
      level: 3,
      entries: ['Each creature takes {@damage 8d6} fire damage.'],
      entriesHigherLevel: ['It increases by {@scaledamage 8d6|1-9|1d6} per slot level.'],
    };
    const at = (slotLevel: number) =>
      spellRollActions(early, { characterLevel: 5, slotLevel })[0]?.expr;
    expect([at(3), at(4), at(9)]).toEqual(['8d6', '9d6', '14d6']);
  });
});

describe('spellRollActions on hostile text', () => {
  it('still reads a slot-scaled roll through the bounded patterns', () => {
    const fireball: Entity = {
      name: 'Fireball',
      level: 3,
      entries: ['Each creature takes {@damage 8d6} fire damage.'],
      entriesHigherLevel: ['The damage increases by {@scaledamage 8d6|3-9|1d6} per slot level.'],
    };
    expect(spellRollActions(fireball, { characterLevel: 5, slotLevel: 5 })).toEqual([
      { expr: '10d6', label: 'Fireball fire damage', variant: 'damage' },
    ]);
  });

  it('stays linear on a long run of unclosed dice tags', () => {
    // Each unclosed tag made the old patterns walk the rest of the string, so
    // these took about thirteen and twelve seconds on a fast machine. The
    // budget here is the test timeout.
    const spell: Entity = {
      name: 'Hostile',
      level: 1,
      entries: ['Takes {@damage 1d6} fire damage.', '{@damage '.repeat(45_000)],
      entriesHigherLevel: ['{@scaledamage '.repeat(32_000)],
    };
    expect(spellRollActions(spell, { characterLevel: 1, slotLevel: 2 })).toEqual([
      { expr: '1d6', label: 'Hostile fire damage', variant: 'damage' },
    ]);
  }, 2000);

  it('stays linear on a long run of closed tags with no full stop', () => {
    // Each tag looks for its sentence's ends; unbounded, every tag walked the
    // whole string to find none.
    const spell: Entity = {
      name: 'Hostile',
      level: 1,
      entries: ['{@damage 1d6} '.repeat(40_000)],
    };
    expect(spellRollActions(spell, { characterLevel: 1 })).toEqual([
      { expr: '1d6', label: 'Hostile damage', variant: 'damage' },
    ]);
  }, 2000);

  it('stays linear on a long run of closed scale tags', () => {
    // Each tag asked whether the words before it set the dice, and read every
    // word from the string's start to answer: about 21 seconds under vitest.
    const spell: Entity = {
      name: 'Hostile',
      level: 1,
      entries: ['Takes {@damage 1d6} fire damage.'],
      entriesHigherLevel: ['{@scaledamage 1d6|1-9|1d6} '.repeat(80_000)],
    };
    expect(spellRollActions(spell, { characterLevel: 1, slotLevel: 2 })).toEqual([
      { expr: '2d6', label: 'Hostile fire damage', variant: 'damage' },
    ]);
  }, 2000);

  it('stays linear on a long sentence of tags that set the dice', () => {
    // Each tag looked for the slots its sentence names in every word after
    // it: about a minute under vitest, half that with only the closed-scale
    // fix above.
    const spell: Entity = {
      name: 'Hostile',
      level: 1,
      entries: ['Takes {@damage 1d6} fire damage.'],
      entriesHigherLevel: [
        'with a 3rd- or 4th-level spell slot the damage increases to {@damage 2d6} '.repeat(20_000),
      ],
    };
    expect(spellRollActions(spell, { characterLevel: 1, slotLevel: 3 })).toEqual([
      { expr: '2d6', label: 'Hostile fire damage', variant: 'damage' },
    ]);
  }, 2000);

  it('stays linear on many tags under a very long entry name', () => {
    // Every roll's sentence starts with the name around it, so unbounded
    // each of these held a copy of the whole name.
    const spell: Entity = {
      name: 'Hostile',
      level: 1,
      entries: [
        { type: 'entries', name: 'x'.repeat(200_000), entries: ['{@damage 1d6} '.repeat(40_000)] },
      ],
    };
    expect(spellRollActions(spell, { characterLevel: 1 })).toEqual([
      { expr: '1d6', label: 'Hostile damage', variant: 'damage' },
    ]);
  }, 2000);

  it('stays linear on one string holding many dice tags', () => {
    // Whether a roll heals is read from its whole string. Read again for each
    // of these rolls, this took two and a half seconds here and eleven in Bun.
    const spell: Entity = {
      name: 'Hostile',
      level: 1,
      entries: ['{@dice 1d6} '.repeat(40_000)],
    };
    expect(spellRollActions(spell, { characterLevel: 1 })).toEqual([
      { expr: '1d6', label: 'Hostile roll', variant: 'dice' },
    ]);
  }, 2000);

  it('stays linear on a long run of "restore" with no hit points after it', () => {
    // The healing words look a bounded way past each "restore" for "hit
    // points"; unbounded, each would walk the rest of the string.
    const spell: Entity = {
      name: 'Hostile',
      level: 1,
      entries: [`{@dice 1d6} ${'restore '.repeat(100_000)}`],
    };
    expect(spellRollActions(spell, { characterLevel: 1 })).toEqual([
      { expr: '1d6', label: 'Hostile roll', variant: 'dice' },
    ]);
  }, 2000);
});

describe('dice nobody rolls as the spell is cast', () => {
  const exprs = (entity: Entity) =>
    spellRollActions(entity, { characterLevel: 20 }).map((a) => a.expr);

  // Shaped as the release writes them: the DM's roll in a plain string, a
  // table of percentages with no dice, the outcomes' dice in named entries.
  const teleport2014: Entity = {
    name: 'Teleport',
    level: 7,
    entries: [
      'Your familiarity with the destination determines whether you arrive there successfully. The DM rolls {@dice d100} and consults the table.',
      {
        type: 'table',
        caption: 'Teleportation',
        colLabels: ['Familiarity', 'Mishap', 'Similar Area', 'Off Target', 'On Target'],
        rows: [['Very familiar', '01-05', '06-13', '14-24', '25-100']],
      },
      {
        type: 'entries',
        name: 'Off Target',
        entries: [
          'You and your group appear a random distance away from the destination. Distance off target is {@dice 1d10 × 1d10} percent of the distance that was to be traveled. The DM determines the direction off target randomly by rolling a {@dice d8} and designating 1 as north.',
        ],
      },
      {
        type: 'entries',
        name: 'Mishap',
        entries: [
          "The spell's unpredictable magic results in a difficult journey. Each teleporting creature takes {@damage 3d10} force damage, and the DM rerolls on the table to see where you wind up.",
        ],
      },
    ],
  };

  const teleport2024: Entity = {
    name: 'Teleport',
    level: 7,
    entries: [
      'The DM rolls {@dice 1d100} and consults the Teleportation Outcome table and the explanations after it.',
      {
        type: 'entries',
        name: 'Mishap',
        entries: [
          'Each teleporting creature takes {@damage 3d10} Force damage, and the DM rerolls on the table to see where you wind up.',
        ],
      },
      {
        type: 'entries',
        name: 'Off Target',
        entries: [
          'You and your group appear {@dice 2d12} miles away from the destination in a random direction. Roll {@dice 1d8} for the direction: 1, east; 2, southeast.',
        ],
      },
    ],
  };

  const dimensionDoor: Entity = {
    name: 'Dimension Door',
    level: 4,
    entries: [
      'You teleport yourself from your current location to any other spot within range.',
      'If you would arrive in a place already occupied by an object or a creature, you and any creature traveling with you each take {@damage 4d6} force damage, and the spell fails to teleport you.',
    ],
  };

  const wish2014: Entity = {
    name: 'Wish',
    level: 9,
    entries: [
      {
        type: 'list',
        items: [
          'You allow up to twenty creatures that you can see to regain all hit points.',
          'You undo a single recent event by forcing a reroll of any roll made within the last round.',
        ],
      },
      "After enduring that stress, each time you cast a spell until you finish a long rest, you take {@damage 1d10} necrotic damage per level of that spell. In addition, your Strength drops to 3, if it isn't 3 or lower already, for {@dice 2d4} days.",
    ],
  };

  const wish2024: Entity = {
    name: 'Wish',
    level: 9,
    entries: [
      {
        type: 'list',
        style: 'list-hang-notitle',
        items: [
          {
            type: 'item',
            name: 'Instant Health',
            entries: [
              'You allow yourself and up to twenty creatures that you can see to regain all Hit Points.',
            ],
          },
        ],
      },
      'After enduring that stress, each time you cast a spell until you finish a {@variantrule Long Rest|XPHB}, you take {@damage 1d10} Necrotic damage per level of that spell. In addition, your Strength score becomes 3 for {@dice 2d4} days.',
    ],
  };

  const kineticJaunt: Entity = {
    name: 'Kinetic Jaunt',
    level: 2,
    entries: [
      {
        type: 'list',
        items: [
          "If you end your turn in another creature's space, you are shunted to the last unoccupied space you occupied, and you take {@damage 1d8} force damage.",
        ],
      },
    ],
  };

  it.each([
    ['2014 Teleport', teleport2014],
    ['2024 Teleport', teleport2024],
    ['Dimension Door', dimensionDoor],
    ['2014 Wish', wish2014],
    ['2024 Wish', wish2024],
    ['Kinetic Jaunt', kineticJaunt],
  ])('gives %s no chips', (_name, entity) => {
    expect(spellRollActions(entity, { characterLevel: 20 })).toEqual([]);
  });

  it('drops a roll for arriving in a space already taken, worded without "by"', () => {
    const spell: Entity = {
      name: 'Blink Step',
      level: 2,
      entries: ['Arriving in a space occupied deals {@damage 2d6} force damage to you.'],
    };
    expect(exprs(spell)).toEqual([]);
  });

  it('drops a roll through the named entry around it alone', () => {
    // Nothing in the sentence itself says the dice are a mishap's.
    const spell: Entity = {
      name: 'Rift Step',
      level: 3,
      entries: [
        { type: 'entries', name: 'Mishap', entries: ['You take {@damage 2d6} force damage.'] },
        'You teleport and take {@damage 1d4} force damage.',
      ],
    };
    expect(exprs(spell)).toEqual(['1d4']);
  });

  it('keeps every roll of a spell that makes an attack or forces a save', () => {
    const mishapEntry = {
      type: 'entries',
      name: 'Mishap',
      entries: ['The target takes {@damage 2d6} force damage.'],
    };
    const base: Entity = { name: 'Rift Bolt', level: 3, entries: [mishapEntry] };
    expect(exprs({ ...base, savingThrow: ['constitution'] })).toEqual(['2d6']);
    expect(exprs({ ...base, spellAttack: ['R'] })).toEqual(['2d6']);
    // An empty list tests nobody.
    expect(exprs({ ...base, savingThrow: [], spellAttack: [] })).toEqual([]);
  });

  it('keeps healing in such a sentence, and drops damage there even beside healing', () => {
    const spell: Entity = {
      name: 'Rift Mend',
      level: 3,
      entries: [
        {
          type: 'entries',
          name: 'Mishap',
          entries: [
            'Each creature regains {@dice 2d4} hit points.',
            'You take {@damage 3d6} necrotic damage, and one creature regains hit points equal to the damage.',
          ],
        },
      ],
    };
    expect(spellRollActions(spell, { characterLevel: 20 })).toEqual([
      { expr: '2d4', label: 'Rift Mend healing', variant: 'heal' },
    ]);
  });

  it('keeps healing worded "restore ... Hit Points" in such a sentence', () => {
    // The owner's call, 2026-12-09: "restore" heals as "regain" does.
    const spell: Entity = {
      name: 'Rift Mend',
      level: 3,
      entries: [
        {
          type: 'entries',
          name: 'Mishap',
          entries: [
            'You restore {@dice 2d4} {@variantrule Hit Points|XPHB} to each creature.',
            'You take {@damage 3d6} necrotic damage.',
          ],
        },
      ],
    };
    expect(spellRollActions(spell, { characterLevel: 20 })).toEqual([
      { expr: '2d4', label: 'Rift Mend healing', variant: 'heal' },
    ]);
  });

  it('reads the sentence the tag is in, not one beside it', () => {
    const spell: Entity = {
      name: 'Thunder Step',
      level: 3,
      entries: [
        'Each creature within 10 feet of the space you left takes {@damage 3d10} thunder damage. If the space you arrive in is occupied by a creature, you are shunted to the nearest unoccupied space.',
      ],
    };
    expect(exprs(spell)).toEqual(['3d10']);
  });

  it('reads the nearest named entry, not an outer one', () => {
    const spell: Entity = {
      name: 'Rift Bolt',
      level: 3,
      entries: [
        {
          type: 'entries',
          name: 'Outcomes',
          entries: [
            'The bolt deals {@damage 1d8} force damage to each creature in the line.',
            { type: 'entries', name: 'Mishap', entries: ['You take {@damage 2d6} force damage.'] },
          ],
        },
      ],
    };
    expect(exprs(spell)).toEqual(['1d8']);
  });

  it('gives a one-roll bonus to the first roll it keeps, not to a dropped one', () => {
    const spell: Entity = {
      name: 'Rift Bolt',
      level: 3,
      entries: [
        { type: 'entries', name: 'Mishap', entries: ['You take {@damage 2d6} force damage.'] },
        'Each creature in the line takes {@damage 4d6} force damage.',
      ],
    };
    expect(
      spellRollActions(spell, {
        characterLevel: 20,
        damageBonuses: [{ amount: 3, oneRoll: true }],
      }).map((a) => a.expr),
    ).toEqual(['4d6+3']);
  });

  it('keeps a die the spell also states outside such a sentence', () => {
    const spell: Entity = {
      name: 'Wild Table',
      level: 2,
      entries: [
        'The DM rolls {@dice d20} on the table below.',
        { type: 'table', colLabels: ['{@dice d20}', 'Effect'], rows: [['1-20', 'Sparks fly.']] },
      ],
    };
    expect(exprs(spell)).toEqual(['1d20']);
  });

  it.each<[string, Entity, string[]]>([
    [
      'Life Transference',
      {
        name: 'Life Transference',
        level: 3,
        entries: [
          "You take {@damage 4d8} necrotic damage, which can't be reduced in any way, and one creature of your choice that you can see within range regains a number of hit points equal to twice the necrotic damage you take.",
        ],
      },
      ['4d8'],
    ],
    [
      "Animate Objects' stat table",
      {
        name: 'Animate Objects',
        level: 5,
        entries: [
          {
            type: 'table',
            caption: 'Animated Object Statistics',
            colLabels: ['Size', 'HP', 'AC', 'Attack', 'Str', 'Dex'],
            rows: [
              [
                'Tiny',
                '20',
                '18',
                '{@hit +8} to hit, {@damage 1d4 + 4} damage',
                '{@dice 1d20 - 3|4}',
                '{@dice 1d20 + 4|18}',
              ],
            ],
          },
          'The DM might rule that a specific object inflicts slashing or piercing damage based on its form.',
        ],
      },
      ['1d4+4'],
    ],
    [
      'Summon Lesser Demons',
      {
        name: 'Summon Lesser Demons',
        level: 3,
        entries: [
          'Roll on the following table to determine what appears.',
          {
            type: 'table',
            colLabels: ['{@dice d6}', 'Demons Summoned'],
            rows: [['1-2', 'Two demons']],
          },
          'The DM chooses the demons, and you choose the unoccupied spaces you can see within range where they appear.',
        ],
      },
      ['1d6'],
    ],
    [
      'Magic Missile',
      {
        name: 'Magic Missile',
        level: 1,
        entries: ['A dart deals {@damage 1d4 + 1} force damage to its target.'],
      },
      ['1d4+1'],
    ],
    [
      'Cure Wounds',
      {
        name: 'Cure Wounds',
        level: 1,
        entries: [
          'A creature you touch regains a number of hit points equal to {@dice 1d8} + your spellcasting ability modifier.',
        ],
      },
      ['1d8'],
    ],
    [
      'Fireball',
      {
        name: 'Fireball',
        level: 3,
        savingThrow: ['dexterity'],
        entries: [
          'A target takes {@damage 8d6} fire damage on a failed save, or half as much damage on a successful one.',
        ],
      },
      ['8d6'],
    ],
    [
      'Bless',
      {
        name: 'Bless',
        level: 1,
        entries: [
          'Whenever a target makes an attack roll or a saving throw before the spell ends, the target can roll a {@dice d4} and add the number rolled to the attack roll or saving throw.',
        ],
      },
      ['1d4'],
    ],
  ])('keeps the rolls of %s', (_name, entity, expected) => {
    expect(exprs(entity)).toEqual(expected);
  });
});

describe('spellRollActions with what the character adds to the damage', () => {
  const iceStorm: Entity = {
    name: 'Ice Storm',
    level: 4,
    entries: [
      'Each creature takes {@damage 2d8} bludgeoning damage and {@damage 4d6} cold damage.',
    ],
  };
  const missile: Entity = {
    name: 'Magic Missile',
    level: 1,
    entries: ['Each dart deals {@damage 1d4 + 1} force damage to its target.'],
  };

  it('adds a bonus to every damage roll, and a one-roll bonus to the first alone', () => {
    const exprs = (damageBonuses: Array<{ amount: number; oneRoll?: boolean }>) =>
      spellRollActions(iceStorm, { characterLevel: 7, damageBonuses }).map((r) => r.expr);
    expect(exprs([])).toEqual(['2d8', '4d6']);
    expect(exprs([{ amount: 3 }])).toEqual(['2d8+3', '4d6+3']);
    expect(exprs([{ amount: 3, oneRoll: true }])).toEqual(['2d8+3', '4d6']);
    expect(exprs([{ amount: 2 }, { amount: 3, oneRoll: true }])).toEqual(['2d8+5', '4d6+2']);
    expect(exprs([{ amount: -1 }])).toEqual(['2d8-1', '4d6-1']);
  });

  it('keeps a roll the spell states twice as one chip, with its one-roll bonus', () => {
    // Witch Bolt's opening hit and each later turn's damage are the same roll.
    const witchBolt: Entity = {
      name: 'Witch Bolt',
      level: 1,
      entries: [
        'On a hit, the target takes {@damage 1d12} lightning damage.',
        'On each of your turns, you can deal {@damage 1d12} lightning damage to the target.',
      ],
    };
    const chips = spellRollActions(witchBolt, {
      characterLevel: 3,
      damageBonuses: [{ amount: 4, oneRoll: true }],
    });
    expect(chips.map((c) => `${c.label}=${c.expr}`)).toEqual([
      'Witch Bolt lightning damage=1d12+4',
    ]);
  });

  it('leaves a one-roll bonus off a spell of several attack rolls, and keeps an each-roll one', () => {
    const scorchingRay: Entity = {
      name: 'Scorching Ray',
      level: 2,
      spellAttack: ['R'],
      entries: [
        'You hurl three fiery rays. Make a ranged spell attack for each ray. On a hit, the target takes {@damage 2d6} Fire damage.',
      ],
      entriesHigherLevel: ['You create one additional ray for each spell slot level above 2.'],
    };
    const exprs = (damageBonuses: Array<{ amount: number; oneRoll?: boolean }>, slotLevel = 2) =>
      spellRollActions(scorchingRay, { characterLevel: 5, slotLevel, damageBonuses }).map(
        (r) => r.expr,
      );
    // Empowered Evocation's +3 would land on every ray: it is offered once per cast instead.
    expect(exprs([{ amount: 3, oneRoll: true }])).toEqual(['2d6']);
    expect(exprs([{ amount: 3, oneRoll: true }], 3)).toEqual(['2d6']);
    expect(exprs([{ amount: 2 }, { amount: 3, oneRoll: true }])).toEqual(['2d6+2']);
  });

  it('keeps Agonizing Blast on each beam, and a one-roll bonus while it is one beam', () => {
    const eldritchBlast: Entity = {
      name: 'Eldritch Blast',
      level: 0,
      spellAttack: ['R'],
      entries: [
        'Make a ranged spell attack against the target. On a hit, the target takes {@damage 1d10} force damage.',
        'The spell creates more than one beam when you reach higher levels: two beams at 5th level, three beams at 11th level, and four beams at 17th level. Make a separate attack roll for each beam.',
      ],
    };
    const exprs = (characterLevel: number) =>
      spellRollActions(eldritchBlast, {
        characterLevel,
        damageBonuses: [{ amount: 3 }, { amount: 2, oneRoll: true }],
      }).map((r) => r.expr);
    expect(exprs(4)).toEqual(['1d10+5']);
    expect(exprs(5)).toEqual(['1d10+3']);
  });

  it('ignores summed scalingLevelDice on a cantrip that scales attack count', () => {
    const importedEldritchBlast: Entity = {
      name: 'Eldritch Blast',
      level: 0,
      spellAttack: ['R'],
      entries: [
        'Make a ranged spell attack against the target. On a hit, the target takes {@damage 1d10} force damage.',
        'The spell creates more than one beam when you reach higher levels: two beams at 5th level, three beams at 11th level, and four beams at 17th level. Make a separate attack roll for each beam.',
      ],
      scalingLevelDice: {
        label: 'force damage',
        scaling: { '1': '1d10', '5': '2d10', '11': '3d10', '17': '4d10' },
      },
    };
    expect(
      spellRollActions(importedEldritchBlast, { characterLevel: 11 }).map((r) => r.expr),
    ).toEqual(['1d10']);
    expect(
      spellRollActions(importedEldritchBlast, { characterLevel: 17 }).map((r) => r.expr),
    ).toEqual(['1d10']);

    const twinCantrip: Entity = {
      name: 'Twin Bolt',
      level: 0,
      spellAttack: ['R'],
      entries: [
        'Choose up to two targets within range. Make a ranged spell attack against each target. On a hit, the target takes {@damage 1d6} cold damage.',
      ],
      scalingLevelDice: {
        label: 'cold damage',
        scaling: { '1': '1d6', '5': '2d6', '11': '3d6', '17': '4d6' },
      },
    };
    expect(spellRollActions(twinCantrip, { characterLevel: 5 }).map((r) => r.expr)).toEqual([
      '2d6',
    ]);
  });

  it('ignores summed upcast dice tags when higher slots add attacks', () => {
    const importedScorchingRay: Entity = {
      name: 'Scorching Ray',
      level: 2,
      spellAttack: ['R'],
      entries: [
        'You create three rays of fire. Make a ranged spell attack for each ray. On a hit, the target takes {@damage 2d6} fire damage.',
      ],
      entriesHigherLevel: [
        'When you cast this spell using a spell slot of 3rd level or higher, you create one additional ray ({@scaledamage 2d6|2-9|2d6}) for each slot level above 2nd.',
      ],
    };
    expect(
      spellRollActions(importedScorchingRay, { characterLevel: 9, slotLevel: 4 }).map(
        (r) => r.expr,
      ),
    ).toEqual(['2d6']);

    const azureStrike: Entity = {
      name: 'Azure Strike',
      level: 1,
      spellAttack: ['R'],
      entries: [
        'You fire rays at up to two targets within range. Make a ranged spell attack for each target. On a hit, the target takes {@damage 2d6} force damage.',
      ],
      entriesHigherLevel: [
        'The damage increases by {@damage 1d6} for each spell slot level above 1.',
      ],
    };
    expect(
      spellRollActions(azureStrike, { characterLevel: 5, slotLevel: 3 }).map((r) => r.expr),
    ).toEqual(['4d6']);
  });

  it('adds it to each outcome of a cantrip, at its tier', () => {
    const tollTheDead: Entity = {
      name: 'Toll the Dead',
      level: 0,
      entries: ['It takes {@damage 1d8} necrotic damage, or {@damage 1d12} if wounded.'],
      scalingLevelDice: [
        { label: 'necrotic damage', scaling: { '1': '1d8', '5': '2d8' } },
        { label: 'necrotic damage to wounded creature', scaling: { '1': '1d12', '5': '2d12' } },
      ],
    };
    expect(
      spellRollActions(tollTheDead, { characterLevel: 5, damageBonuses: [{ amount: 4 }] }).map(
        (r) => r.expr,
      ),
    ).toEqual(['2d8+4', '2d12+4']);
  });

  it('folds the bonus into a flat number the dice already add, and leaves other rolls alone', () => {
    const roll = (amount: number) =>
      spellRollActions(missile, { characterLevel: 3, damageBonuses: [{ amount }] })[0]?.expr;
    expect(roll(3)).toBe('1d4+4');
    expect(roll(-1)).toBe('1d4');
    expect(roll(-3)).toBe('1d4-2');
    const healing: Entity = {
      name: 'Cure Wounds',
      level: 1,
      entries: ['The creature regains hit points equal to {@dice 1d8}.'],
    };
    expect(
      spellRollActions(healing, { characterLevel: 3, damageBonuses: [{ amount: 3 }] })[0]?.expr,
    ).toBe('1d8');
  });
});

describe('upcasting from the text', () => {
  const at = (spell: Entity, slotLevel: number) =>
    spellRollActions(spell, { characterLevel: 5, slotLevel }).map((r) => r.expr);

  // Frost Fingers (IDRotF): the step is in the text, with no tag.
  const frostFingers: Entity = {
    name: 'Frost Fingers',
    level: 1,
    entries: ['Each creature in the cone takes {@damage 2d8} cold damage on a failed save.'],
    entriesHigherLevel: [
      {
        type: 'entries',
        name: 'At Higher Levels',
        entries: [
          'When you cast this spell using a spell slot of 2nd level or higher, the damage increases by {@damage 1d8} for each slot level above 1st.',
        ],
      },
    ],
  };

  it.each([
    [1, '2d8'],
    [2, '3d8'],
    [5, '6d8'],
  ])('grows a step the text states with no tag, at slot %i', (slotLevel, expr) => {
    expect(at(frostFingers, slotLevel)).toEqual([expr]);
  });

  // Shadow Word: Pain (WoW): only the initial damage grows; the curse's is the same die.
  const shadowWordPain: Entity = {
    name: 'Shadow Word: Pain',
    level: 1,
    entries: [
      'On a failed save, the target takes Psychic damage equal to {@damage 1d10} plus your spellcasting ability modifier.',
      'Until the curse ends, the target takes {@damage 1d10} Psychic damage at the start of each of its turns.',
    ],
    entriesHigherLevel: [
      "The spell's initial damage increases by {@damage 1d10} for each spell slot level above 1.",
    ],
  };

  it('grows only the first roll when the text says the initial damage grows', () => {
    expect(at(shadowWordPain, 3)).toEqual(['3d10', '1d10']);
    expect(at(shadowWordPain, 1)).toEqual(['1d10', '1d10']);
  });

  // Invented homebrew: a later "s" names the dice the healing already rolled.
  const mendingChorus: Entity = {
    name: 'Mending Chorus',
    level: 1,
    entries: [
      'The target regains {@dice 2d8} hit points. If both {@dice 1d8}s show the same number, it also ends one condition.',
    ],
    entriesHigherLevel: [
      'The healing increases by {@dice 1d8} for each spell slot level above 1st.',
    ],
  };

  it('grows a text step when a later tag only names the dice', () => {
    expect(at(mendingChorus, 3)).toEqual(['4d8']);
  });

  it('grows every roll of the die when the text does not say initial', () => {
    const both: Entity = {
      ...shadowWordPain,
      entriesHigherLevel: [
        'The damage increases by {@damage 1d10} for each spell slot level above 1.',
      ],
    };
    expect(at(both, 3)).toEqual(['3d10', '3d10']);
  });

  it('leaves a capped step as printed', () => {
    const capped: Entity = {
      ...frostFingers,
      entriesHigherLevel: [
        'The damage increases by {@damage 1d8} for each slot level above 1st, to a maximum of 5d8.',
      ],
    };
    expect(at(capped, 5)).toEqual(['2d8']);
  });

  // Shadow Blade (XGE): the damage increases to new dice at the slots each sentence names.
  const shadowBlade: Entity = {
    name: 'Shadow Blade',
    level: 2,
    entries: ['It deals {@damage 2d8} psychic damage on a hit.'],
    entriesHigherLevel: [
      {
        type: 'entries',
        name: 'At Higher Levels',
        entries: [
          'When you cast this spell using a 3rd- or 4th-level spell slot, the damage increases to {@damage 3d8}. When you cast it using a 5th- or 6th-level spell slot, the damage increases to {@damage 4d8}. When you cast it using a spell slot of 7th level or higher, the damage increases to {@damage 5d8}.',
        ],
      },
    ],
  };

  it.each([
    [2, '2d8'],
    [3, '3d8'],
    [4, '3d8'],
    [5, '4d8'],
    [6, '4d8'],
    [7, '5d8'],
    [9, '5d8'],
  ])('sets the dice a sentence names for slot %i', (slotLevel, expr) => {
    expect(at(shadowBlade, slotLevel)).toEqual([expr]);
  });

  // Elemental Weapon (PHB): a scale tag after "increases to" is the dice outright, not a step.
  const elementalWeapon: Entity = {
    name: 'Elemental Weapon',
    level: 3,
    entries: ['The weapon deals an extra {@damage 1d4} damage of the chosen type when it hits.'],
    entriesHigherLevel: [
      'When you cast this spell using a spell slot of 5th or 6th level, the bonus to attack rolls increases to +2 and the extra damage increases to {@scaledamage 1d4|3-9|2d4}. When you use a spell slot of 7th level or higher, the bonus increases to +3 and the extra damage increases to {@scaledamage 1d4|3-9|3d4}.',
    ],
  };
  // Elemental Weapon (XPHB): the 2024 wording, with no tag.
  const elementalWeapon2024: Entity = {
    ...elementalWeapon,
    entriesHigherLevel: [
      'If you use a level 5-6 spell slot, the bonus to attack rolls increases to +2, and the extra damage increases to {@damage 2d4}. If you use a level 7+ spell slot, the bonus increases to +3, and the extra damage increases to {@damage 3d4}.',
    ],
  };

  it.each([
    [3, '1d4'],
    [4, '1d4'],
    [5, '2d4'],
    [6, '2d4'],
    [7, '3d4'],
    [9, '3d4'],
  ])("sets Elemental Weapon's dice, in either printing, for slot %i", (slotLevel, expr) => {
    expect(at(elementalWeapon, slotLevel)).toEqual([expr]);
    expect(at(elementalWeapon2024, slotLevel)).toEqual([expr]);
  });

  it('does not add a tag after "increases to" as a step when the slots it means cannot be read', () => {
    const unread: Entity = {
      ...elementalWeapon,
      entriesHigherLevel: [
        'At higher levels, the extra damage increases to {@scaledamage 1d4|3-9|2d4}.',
      ],
    };
    expect(at(unread, 5)).toEqual(['1d4']);
  });

  it('sets the dice of the roll the sentence replaces alone', () => {
    const twoRolls: Entity = {
      ...shadowBlade,
      entries: ['It deals {@damage 2d8} psychic damage on a hit, and {@damage 1d6} cold damage.'],
    };
    expect(at(twoRolls, 3)).toEqual(['3d8', '1d6']);
  });

  it('grows by the step at the slots no sentence sets dice for', () => {
    const both: Entity = {
      name: 'Both',
      level: 2,
      entries: ['It deals {@damage 2d8} force damage.'],
      entriesHigherLevel: [
        'The damage increases by {@scaledamage 2d8|2-9|1d8} for each slot level above 2nd. When you cast it using a spell slot of 7th level or higher, the damage increases to {@damage 10d8} instead.',
      ],
    };
    expect(at(both, 3)).toEqual(['3d8']);
    expect(at(both, 6)).toEqual(['6d8']);
    expect(at(both, 7)).toEqual(['10d8']);
  });

  const blade = (higher: string): Entity => ({
    name: 'Blade',
    level: 2,
    entries: ['It deals {@damage 2d8} psychic damage on a hit.'],
    entriesHigherLevel: [higher],
  });

  it('reads the slots nearest each tag when one sentence sets dice twice', () => {
    const twice = blade(
      'Using a 3rd- or 4th-level spell slot, the damage increases to {@damage 3d8}, and using a 5th- or 6th-level spell slot, it increases to {@damage 4d8}.',
    );
    expect([3, 5, 7].map((slot) => at(twice, slot))).toEqual([['3d8'], ['4d8'], ['2d8']]);
    const higherFirst = blade(
      'With a spell slot of 7th level or higher, the damage increases to {@damage 5d8}, and with a spell slot of 5th or 6th level, it increases to {@damage 4d8}.',
    );
    expect([4, 5, 7].map((slot) => at(higherFirst, slot))).toEqual([['2d8'], ['4d8'], ['5d8']]);
  });

  it('reads the slots a clause names right after the tag', () => {
    const after = blade(
      'The damage increases to {@damage 3d8} with a 3rd- or 4th-level spell slot, and increases to {@damage 4d8} with a 5th- or 6th-level spell slot.',
    );
    expect([3, 4, 5, 7].map((slot) => at(after, slot))).toEqual([
      ['3d8'],
      ['3d8'],
      ['4d8'],
      ['2d8'],
    ]);
  });

  it('sets the healing roll when the healing increases to new dice', () => {
    const drain: Entity = {
      name: 'Drain',
      level: 3,
      entries: [
        'The target takes {@damage 3d8} necrotic damage, and you regain {@dice 2d8} hit points.',
      ],
      entriesHigherLevel: [
        'When you cast this spell using a spell slot of 5th or 6th level, the healing increases to {@dice 4d8}.',
      ],
    };
    expect(at(drain, 5)).toEqual(['3d8', '4d8']);
  });

  it('grows by a tag after "increases to" that says for each slot level', () => {
    const step = blade(
      'When you cast this spell using a spell slot of 3rd level or higher, the damage increases to {@scaledamage 2d8|2-9|1d8} for each slot level above 2nd.',
    );
    expect(at(step, 4)).toEqual(['4d8']);
  });

  it('grows every roll when the initial and later damage increase together', () => {
    const both: Entity = {
      ...shadowWordPain,
      entriesHigherLevel: [
        'The initial damage and the later damage increase by {@damage 1d10} for each spell slot level above 1.',
      ],
    };
    expect(at(both, 3)).toEqual(['3d10', '3d10']);
  });

  it('sets every roll a sentence sets at the slots it names once', () => {
    const drain: Entity = {
      name: 'Drain',
      level: 3,
      entries: [
        'The target takes {@damage 3d8} necrotic damage, and you regain {@dice 2d8} hit points.',
      ],
      entriesHigherLevel: [
        'When you cast this spell using a spell slot of 7th level or higher, the damage increases to {@damage 5d8} and the healing increases to {@dice 4d8}.',
      ],
    };
    expect(at(drain, 5)).toEqual(['3d8', '2d8']);
    expect(at(drain, 7)).toEqual(['5d8', '4d8']);
  });

  it('reads no slots from an earlier sentence', () => {
    const earlier = blade(
      'With a spell slot of 5th or 6th level, the bonus increases to +2. At higher slots the damage increases to {@damage 3d8}.',
    );
    expect(at(earlier, 5)).toEqual(['2d8']);
  });

  it('scales every-two-slot-levels prose steps and modifiers before damage type', () => {
    const spiritualWeapon: Entity = {
      name: 'Spiritual Weapon',
      level: 2,
      entries: [
        'On a hit, the target takes {@damage 1d8} + your spellcasting ability modifier force damage.',
      ],
      entriesHigherLevel: [
        'When you cast this spell using a spell slot of 3rd level or higher, the damage increases by {@dice 1d8} for every two slot levels above 2nd.',
      ],
    };
    const atMod = (slotLevel: number) =>
      spellRollActions(spiritualWeapon, {
        characterLevel: 7,
        slotLevel,
        abilityModifier: 4,
      });
    expect(atMod(2)).toEqual([
      { expr: '1d8+4', label: 'Spiritual Weapon force damage', variant: 'damage' },
    ]);
    expect(atMod(3)[0]?.expr).toBe('1d8+4');
    expect(atMod(4)[0]?.expr).toBe('2d8+4');
    expect(atMod(6)[0]?.expr).toBe('3d8+4');
  });

  it('picks the highest matching "or higher" set-dice tier', () => {
    const cruorwhip: Entity = {
      name: 'Cruorwhip',
      level: 1,
      entries: ['The target takes {@damage 2d6} slashing damage.'],
      entriesHigherLevel: [
        'When cast using a spell slot of 3rd level or higher, the damage increases to {@damage 3d6}. When cast using a spell slot of 5th level or higher, the damage increases to {@damage 4d6}.',
      ],
    };
    expect([1, 3, 4, 5, 7].map((slot) => at(cruorwhip, slot))).toEqual([
      ['2d6'],
      ['3d6'],
      ['3d6'],
      ['4d6'],
      ['4d6'],
    ]);
  });

  it('adds short "your spellcasting modifier" and "your proficiency bonus" after rolls', () => {
    const celestial: Entity = {
      name: 'Conjure Celestial',
      level: 7,
      entries: [
        'A creature regains Hit Points equal to {@dice 4d12} plus your spellcasting modifier.',
      ],
    };
    expect(spellRollActions(celestial, { characterLevel: 13, abilityModifier: 5 })).toEqual([
      { expr: '4d12+5', label: 'Conjure Celestial healing', variant: 'heal' },
    ]);

    const ward: Entity = {
      name: 'Aegis Pulse',
      level: 1,
      entries: ['The target takes {@damage 1d6} + your proficiency bonus force damage.'],
    };
    expect(spellRollActions(ward, { characterLevel: 5 })).toEqual([
      { expr: '1d6+3', label: 'Aegis Pulse force damage', variant: 'damage' },
    ]);
    expect(spellRollActions(ward, { characterLevel: 17 })[0]?.expr).toBe('1d6+6');
  });

  it('scales Sleep, Wall of Ice, and capped tagged steps from prose', () => {
    const sleep: Entity = {
      name: 'Sleep',
      level: 1,
      entries: ['Roll {@dice 5d8}; the total is how many hit points of creatures it affects.'],
      entriesHigherLevel: ['Roll an additional {@dice 2d8} for each slot level above 1st.'],
    };
    expect([1, 2, 3].map((s) => at(sleep, s))).toEqual([['5d8'], ['7d8'], ['9d8']]);

    const wallOfIce: Entity = {
      name: 'Wall of Ice',
      level: 6,
      entries: [
        'Each creature takes {@damage 10d6} cold damage, or {@damage 5d6} cold damage passing through.',
      ],
      entriesHigherLevel: [
        'The damage increases by {@dice 2d6} and {@dice 1d6} respectively for each slot level above 6th.',
      ],
    };
    expect(at(wallOfIce, 6)).toEqual(['10d6', '5d6']);
    expect(at(wallOfIce, 8)).toEqual(['14d6', '7d6']);

    const cappedTagged: Entity = {
      ...frostFingers,
      entriesHigherLevel: [
        'The damage increases by {@damage 1d8} for each slot level above 1st, to a maximum of {@damage 5d8}.',
      ],
    };
    expect([1, 3, 4, 6].map((s) => at(cappedTagged, s))).toEqual([
      ['2d8'],
      ['4d8'],
      ['5d8'],
      ['5d8'],
    ]);
  });
});

describe('dice a spell writes about rather than rolls', () => {
  const roll = (entries: unknown[]) =>
    spellRollActions({ name: 'Brass Servant', level: 4, entries }, { characterLevel: 7 }).map(
      (a) => a.expr,
    );

  it("skips a stat block's scores, tags that show a number in place of their dice", () => {
    const servant: Entity = {
      name: 'Brass Servant',
      level: 4,
      entries: [
        {
          type: 'table',
          colLabels: ['STR', 'DEX', 'Slam'],
          rows: [
            [
              '{@dice 1d20+3|16}',
              '{@dice 1d20-1|8}',
              '{@hit +5} to hit, {@damage 2d8 + 3} bludgeoning damage',
            ],
          ],
        },
      ],
    };
    expect(spellRollActions(servant, { characterLevel: 7 })).toEqual([
      { expr: '2d8+3', label: 'Brass Servant bludgeoning damage', variant: 'damage' },
    ]);
  });

  it.each(['+2', ' 14 ', '-1', '0'])('takes a tag shown as %j for a printed value', (shown) => {
    expect(roll([`Its Athletics is {@dice 1d20+2|${shown}}.`])).toEqual([]);
  });

  it('keeps a damage tag shown as a number, its damage shown as the average', () => {
    expect(roll(['The bolt deals {@damage 3d6|10} fire damage.'])).toEqual(['3d6']);
  });

  it('keeps a tag shown as dice or words, and one naming its roll alone', () => {
    expect(
      roll([
        'The servant hits for {@damage 1d8|1d8 + 2} bludgeoning damage.',
        'It rolls {@dice 2d6|two six-sided dice} to pick a door.',
        'Then {@dice 1d4||Door} more doors open.',
      ]),
    ).toEqual(['1d8', '2d6', '1d4']);
  });

  it('skips a tag an "s" follows, a word naming dice already rolled', () => {
    expect(
      roll(['Roll {@dice 3d4} for its path. If two of the {@dice d4}s match, it stops.']),
    ).toEqual(['3d4']);
  });

  it('keeps a tag a longer word follows, as text missing a space', () => {
    expect(roll(['The target takes {@damage 1d6}slashing damage.'])).toEqual(['1d6']);
    expect(roll(['La cible subit {@damage 2d6}sévères blessures.'])).toEqual(['2d6']);
  });
});

describe('a spell attack’s own critical hit rules', () => {
  // The pinned release's own text (v2.42.0).
  const jimsMagicMissile: Entity = {
    name: "Jim's Magic Missile",
    source: 'AI',
    level: 1,
    spellAttack: ['R'],
    entries: [
      'You create three twisting, whistling, hypoallergenic, gluten-free darts of magical force. Each dart targets a creature of your choice that you can see within range. Make a ranged spell attack for each missile. On a hit, a missile deals {@damage 2d4} force damage to its target.',
      'If the attack roll scores a critical hit, the target of that missile takes {@damage 5d4} force damage instead of you rolling damage twice for a critical hit. If the attack roll for any missile is a 1, all missiles miss their targets and blow up in your face, dealing 1 force damage per missile to you.',
    ],
  };
  const bladeOfDisaster2020: Entity = {
    name: 'Blade of Disaster',
    source: 'TCE',
    level: 9,
    spellAttack: ['M'],
    entries: [
      'You create a blade-shaped planar rift about 3 feet long in an unoccupied space you can see within range. The blade lasts for the duration. When you cast this spell, you can make up to two melee spell attacks with the blade, each one against a creature, loose object, or structure within 5 feet of the blade. On a hit, the target takes {@damage 4d12} force damage. This attack scores a critical hit if the number on the {@dice d20} is 18 or higher. On a critical hit, the blade deals an extra {@damage 8d12} force damage (for a total of {@damage 12d12} force damage).',
    ],
  };
  const bladeOfDisaster2025: Entity = {
    name: 'Blade of Disaster',
    source: 'FRHoF',
    level: 9,
    spellAttack: ['M'],
    entries: [
      'You create a 3-foot-long blade-shaped planar rift that lasts for the duration. The rift appears within range in a space of your choice, and you can immediately make up to two melee spell attacks, each one against a creature or object within 5 feet of the rift. On a hit, the target takes {@damage 10d6} Force damage. This attack scores a {@variantrule Critical Hit|XPHB} if the number on the {@dice d20} is 18 or higher.',
    ],
  };

  it('rolls Jim’s Magic Missile’s 5d4 on a critical hit, never as a chip of its own', () => {
    expect(spellRollActions(jimsMagicMissile, { characterLevel: 3, slotLevel: 2 })).toEqual([
      {
        expr: '2d4',
        label: "Jim's Magic Missile force damage",
        variant: 'damage',
        critExpr: '5d4',
      },
    ]);
  });

  it('rolls Blade of Disaster’s total on a critical hit, and shows no d20 or extra dice', () => {
    expect(spellRollActions(bladeOfDisaster2020, { characterLevel: 17, slotLevel: 9 })).toEqual([
      {
        expr: '4d12',
        label: 'Blade of Disaster force damage',
        variant: 'damage',
        critExpr: '12d12',
      },
    ]);
    expect(spellRollActions(bladeOfDisaster2025, { characterLevel: 17, slotLevel: 9 })).toEqual([
      { expr: '10d6', label: 'Blade of Disaster Force damage', variant: 'damage' },
    ]);
  });

  it('adds to the critical hit’s dice what it adds to the damage roll', () => {
    const [darts] = spellRollActions(jimsMagicMissile, {
      characterLevel: 3,
      damageBonuses: [{ amount: 2 }, { amount: 5, oneRoll: true }],
    });
    // A one-roll bonus is left out of a spell of several attack rolls, on both.
    expect(darts).toMatchObject({ expr: '2d4+2', critExpr: '5d4+2' });
    const keen: Entity = {
      name: 'Keen Bolt',
      level: 1,
      spellAttack: ['R'],
      entries: [
        'Make a ranged spell attack. On a hit, the target takes {@damage 1d10} + your spellcasting ability modifier force damage.',
      ],
      castGuidance: { v: 1, spellAttack: { critDice: '3d10' } },
    };
    expect(
      spellRollActions(keen, {
        characterLevel: 1,
        abilityModifier: 3,
        damageBonuses: [{ amount: 2 }, { amount: 1, oneRoll: true }],
      }),
    ).toEqual([
      { expr: '1d10+6', label: 'Keen Bolt force damage', variant: 'damage', critExpr: '3d10+6' },
    ]);
  });

  it('keeps the d20 of a spell that rolls one, and extra dice not of a critical hit', () => {
    const blink: Entity = {
      name: 'Blink',
      source: 'PHB',
      level: 3,
      entries: [
        'Roll a {@dice d20} at the end of each of your turns for the duration of the spell. On a roll of 11 or higher, you vanish from your current plane of existence.',
      ],
    };
    const mirrorImage: Entity = {
      name: 'Mirror Image',
      source: 'PHB',
      level: 2,
      entries: [
        "Each time a creature targets you with an attack during the spell's duration, roll a {@dice d20} to determine whether the attack instead targets one of your duplicates.",
      ],
    };
    expect(spellRollActions(blink, { characterLevel: 5 })).toEqual([
      { expr: '1d20', label: 'Blink roll', variant: 'dice' },
    ]);
    expect(spellRollActions(mirrorImage, { characterLevel: 5 })).toEqual([
      { expr: '1d20', label: 'Mirror Image roll', variant: 'dice' },
    ]);
    const smite: Entity = {
      name: 'Searing Bolt',
      level: 1,
      spellAttack: ['R'],
      entries: [
        'On a hit, the target takes {@damage 2d6} fire damage. If the target is a plant, it takes an extra {@damage 1d6} fire damage instead.',
      ],
    };
    expect(spellRollActions(smite, { characterLevel: 1 }).map((a) => a.expr)).toEqual([
      '2d6',
      '1d6',
    ]);
  });
});
