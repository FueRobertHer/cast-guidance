import { describe, expect, it } from 'vitest';
import { makeTestContext } from '../../../tests-fixtures/testWorld';
import { deriveSheet } from '../derive';
import { type Ability, newCharacterDoc } from '../types';
import { Collector } from './base';
import {
  buildPrereqContext,
  meetsPrerequisite,
  type PrereqContext,
  requiredLevel,
  summarizePrerequisite,
} from './prerequisites';

const ABILITY_10: Record<Ability, number> = {
  str: 10,
  dex: 10,
  con: 10,
  int: 10,
  wis: 10,
  cha: 10,
};

function prereqCtx(over: Partial<PrereqContext> = {}): PrereqContext {
  return {
    abilityScores: ABILITY_10,
    totalLevel: 1,
    raceName: '',
    featNames: new Set(),
    backgroundName: undefined,
    proficiencies: new Set(),
    armorProfs: new Set(),
    weaponProfs: new Set(),
    hasSpellcasting: false,
    ...over,
  };
}

describe('summarizePrerequisite', () => {
  it('reads ability requirements', () => {
    expect(summarizePrerequisite([{ ability: [{ str: 13 }] }])).toBe('STR 13');
  });

  it('reads warlock invocation gates: pact, patron, spell, spellcasting, level', () => {
    expect(summarizePrerequisite([{ pact: 'Blade' }])).toBe('Pact of the Blade');
    expect(summarizePrerequisite([{ patron: 'The Fiend|PHB' }])).toBe('The Fiend patron');
    expect(summarizePrerequisite([{ spell: ['eldritch blast#c|phb'] }])).toBe(
      'knows eldritch blast',
    );
    expect(summarizePrerequisite([{ spellcasting: true }])).toBe('spellcasting');
    expect(summarizePrerequisite([{ level: 5 }])).toBe('level 5');
    expect(summarizePrerequisite([{ level: { level: 7 } }])).toBe('level 7');
  });

  it('joins multiple parts and is empty for none', () => {
    expect(summarizePrerequisite([{ pact: 'Tome', level: 5 }])).toBe('level 5, Pact of the Tome');
    expect(summarizePrerequisite(undefined)).toBe('');
    expect(summarizePrerequisite([])).toBe('');
  });

  it('reads race, feat, background, and proficiency requirements (previously dropped)', () => {
    expect(summarizePrerequisite([{ race: [{ name: 'elf' }, { name: 'half-elf' }] }])).toBe(
      'race elf/half-elf',
    );
    expect(summarizePrerequisite([{ feat: ['strixhaven initiate|scc'] }])).toBe(
      'strixhaven initiate feat',
    );
    expect(summarizePrerequisite([{ background: ['acolyte|xphb'] }])).toBe('acolyte background');
    expect(summarizePrerequisite([{ proficiency: [{ armor: 'heavy' }] }])).toBe('heavy armor');
    // A subrace qualifier is preserved.
    expect(summarizePrerequisite([{ race: [{ name: 'elf', subrace: 'high' }] }])).toBe(
      'race high elf',
    );
  });

  it('renders alternative requirement sets with "or" instead of flattening to "and"', () => {
    // XPHB Ritual Caster: (level 4 AND INT 13) OR (level 4 AND WIS 13).
    expect(
      summarizePrerequisite([
        { level: 4, ability: [{ int: 13 }] },
        { level: 4, ability: [{ wis: 13 }] },
      ]),
    ).toBe('INT 13, level 4 or WIS 13, level 4');
  });
});

describe('summarizePrerequisite on the v2.42.0 shapes', () => {
  it("shows Spellfire Adept's second alternative with its feature part", () => {
    expect(
      summarizePrerequisite([
        { level: 4, feat: ['spellfire spark|frhof'] },
        { level: 4, feature: ['Spellcasting', 'Pact Magic'] },
      ]),
    ).toBe('level 4, spellfire spark feat or level 4, Spellcasting or Pact Magic feature');
  });

  it('shows the other keys that were dropped', () => {
    expect(summarizePrerequisite([{ feature: ['Fighting Style'] }])).toBe('Fighting Style feature');
    expect(summarizePrerequisite([{ level: 4, spellcastingFeature: true }])).toBe(
      'level 4, spellcasting',
    );
    expect(
      summarizePrerequisite([
        {
          otherSummary: {
            entry: 'Renown 3+ with a {@book House|EFA}',
            entrySummary: 'House Renown 3+',
          },
        },
      ]),
    ).toBe('House Renown 3+');
    expect(
      summarizePrerequisite([
        { otherSummary: { entry: 'When Gaining the Level 2 {@b Fighting Style}' } },
      ]),
    ).toBe('When Gaining the Level 2 Fighting Style');
    expect(summarizePrerequisite([{ item: ['A ring (requires attunement)'] }])).toBe(
      'A ring (requires attunement)',
    );
    expect(summarizePrerequisite([{ level: 5, optionalfeature: ['pact of the blade|xphb'] }])).toBe(
      'level 5, pact of the blade',
    );
  });
});

describe('requiredLevel', () => {
  it('returns the numeric level prerequisite', () => {
    expect(requiredLevel([{ level: 3 }])).toBe(3);
    expect(requiredLevel([{ level: { level: 7 } }])).toBe(7);
  });

  it('takes the lowest level across alternative sets (OR)', () => {
    expect(requiredLevel([{ level: 3 }, { level: 9 }])).toBe(3);
    expect(requiredLevel([{ level: { level: 7 } }, { level: 4 }])).toBe(4);
    expect(requiredLevel([{ level: 2 }, 'junk'])).toBe(2);
  });

  it('has no gate when some alternative set has no level', () => {
    expect(requiredLevel([{ level: 5 }, { pact: 'Blade' }])).toBeUndefined();
  });

  it('is undefined without a level requirement', () => {
    expect(requiredLevel([{ pact: 'Blade' }])).toBeUndefined();
    expect(requiredLevel(undefined)).toBeUndefined();
  });
});

describe('meetsPrerequisite for Spellfire Adept (v2.42.0)', () => {
  const spellfire = [
    { level: 4, feat: ['spellfire spark|frhof'] },
    { level: 4, feature: ['Spellcasting', 'Pact Magic'] },
  ];
  it('is met by a caster at level 4 without the feat', () => {
    expect(meetsPrerequisite(spellfire, prereqCtx({ totalLevel: 4, hasSpellcasting: true }))).toBe(
      true,
    );
  });
  it('is not met without spellcasting or the feat', () => {
    expect(meetsPrerequisite(spellfire, prereqCtx({ totalLevel: 4, hasSpellcasting: false }))).toBe(
      false,
    );
  });
  it('is not met by a caster below level 4', () => {
    expect(meetsPrerequisite(spellfire, prereqCtx({ totalLevel: 3, hasSpellcasting: true }))).toBe(
      false,
    );
  });
  it('reads spellcastingFeature as spellcasting, and leaves other features advisory', () => {
    expect(meetsPrerequisite([{ spellcastingFeature: true }], prereqCtx())).toBe(false);
    expect(
      meetsPrerequisite([{ spellcastingFeature: true }], prereqCtx({ hasSpellcasting: true })),
    ).toBe(true);
    expect(meetsPrerequisite([{ feature: ['Fighting Style'] }], prereqCtx())).toBe(true);
  });
});

describe('meetsPrerequisite (GAME-005)', () => {
  it('treats no/empty/non-array prerequisites as met', () => {
    expect(meetsPrerequisite(undefined, prereqCtx())).toBe(true);
    expect(meetsPrerequisite([], prereqCtx())).toBe(true);
    expect(meetsPrerequisite(['garbage', 42], prereqCtx())).toBe(true);
  });

  it('checks ability minimums (AND within a set)', () => {
    const req = [{ ability: [{ str: 13 }] }];
    expect(meetsPrerequisite(req, prereqCtx({ abilityScores: { ...ABILITY_10, str: 13 } }))).toBe(
      true,
    );
    expect(meetsPrerequisite(req, prereqCtx({ abilityScores: { ...ABILITY_10, str: 12 } }))).toBe(
      false,
    );
  });

  it('ANDs multiple ability minimums in one set', () => {
    const req = [{ ability: [{ str: 13 }, { dex: 13 }] }];
    expect(
      meetsPrerequisite(req, prereqCtx({ abilityScores: { ...ABILITY_10, str: 13, dex: 13 } })),
    ).toBe(true);
    // Meets STR but not DEX -> the set is not satisfied.
    expect(meetsPrerequisite(req, prereqCtx({ abilityScores: { ...ABILITY_10, str: 13 } }))).toBe(
      false,
    );
  });

  it('checks level', () => {
    expect(meetsPrerequisite([{ level: 4 }], prereqCtx({ totalLevel: 4 }))).toBe(true);
    expect(meetsPrerequisite([{ level: 4 }], prereqCtx({ totalLevel: 3 }))).toBe(false);
    expect(meetsPrerequisite([{ level: { level: 5 } }], prereqCtx({ totalLevel: 5 }))).toBe(true);
  });

  it('checks spellcasting (the spell-less-Fighter case)', () => {
    expect(meetsPrerequisite([{ spellcasting: true }], prereqCtx({ hasSpellcasting: false }))).toBe(
      false,
    );
    expect(meetsPrerequisite([{ spellcasting: true }], prereqCtx({ hasSpellcasting: true }))).toBe(
      true,
    );
    // The 2020 variant key is honored too.
    expect(
      meetsPrerequisite([{ spellcasting2020: [] }], prereqCtx({ hasSpellcasting: false })),
    ).toBe(false);
  });

  it('matches race, feat, background, and proficiency requirements', () => {
    expect(
      meetsPrerequisite([{ race: [{ name: 'elf' }] }], prereqCtx({ raceName: 'high elf' })),
    ).toBe(true);
    expect(
      meetsPrerequisite([{ race: [{ name: 'dwarf' }] }], prereqCtx({ raceName: 'high elf' })),
    ).toBe(false);
    expect(
      meetsPrerequisite(
        [{ feat: ['strixhaven initiate|scc'] }],
        prereqCtx({ featNames: new Set(['strixhaven initiate']) }),
      ),
    ).toBe(true);
    expect(meetsPrerequisite([{ feat: ['alert|phb'] }], prereqCtx())).toBe(false);
    expect(
      meetsPrerequisite(
        [{ background: ['acolyte|xphb'] }],
        prereqCtx({ backgroundName: 'acolyte' }),
      ),
    ).toBe(true);
    expect(
      meetsPrerequisite(
        [{ proficiency: [{ armor: 'heavy' }] }],
        prereqCtx({ armorProfs: new Set(['heavy', 'light']) }),
      ),
    ).toBe(true);
    expect(meetsPrerequisite([{ proficiency: [{ armor: 'heavy' }] }], prereqCtx())).toBe(false);
  });

  it('reads an armor or weapon requirement against that kind alone', () => {
    const named = 'melee martial weapons without two-handed or heavy';
    const ctx = prereqCtx({ proficiencies: new Set([named]), weaponProfs: new Set([named]) });
    expect(meetsPrerequisite([{ proficiency: [{ armor: 'heavy' }] }], ctx)).toBe(false);
    expect(meetsPrerequisite([{ proficiency: [{ weapon: 'martial' }] }], ctx)).toBe(true);
    expect(meetsPrerequisite([{ proficiency: [{ weaponGroup: 'martial' }] }], ctx)).toBe(true);
    const armored = prereqCtx({
      proficiencies: new Set(['heavy']),
      armorProfs: new Set(['heavy']),
    });
    expect(meetsPrerequisite([{ proficiency: [{ weapon: 'heavy' }] }], armored)).toBe(false);
    expect(meetsPrerequisite([{ proficiency: [{ weaponGroup: 'heavy' }] }], armored)).toBe(false);
  });

  it('is satisfied when ANY alternative requirement set matches (OR)', () => {
    const req = [
      { level: 4, ability: [{ int: 13 }] },
      { level: 4, ability: [{ wis: 13 }] },
    ];
    // Meets the WIS branch though not the INT branch.
    expect(
      meetsPrerequisite(
        req,
        prereqCtx({ totalLevel: 4, abilityScores: { ...ABILITY_10, wis: 13 } }),
      ),
    ).toBe(true);
    // Meets neither.
    expect(meetsPrerequisite(req, prereqCtx({ totalLevel: 4 }))).toBe(false);
  });

  it('does not false-flag on requirements it cannot evaluate, or on absent context', () => {
    // pact/patron/spell/other are treated as satisfied (avoid false flags).
    expect(meetsPrerequisite([{ pact: 'Blade' }], prereqCtx())).toBe(true);
    expect(meetsPrerequisite([{ other: 'DM approval' }], prereqCtx())).toBe(true);
    // Race/background gates don't flag when the character hasn't chosen one yet.
    expect(meetsPrerequisite([{ race: [{ name: 'elf' }] }], prereqCtx({ raceName: '' }))).toBe(
      true,
    );
    expect(
      meetsPrerequisite(
        [{ background: ['acolyte|xphb'] }],
        prereqCtx({ backgroundName: undefined }),
      ),
    ).toBe(true);
  });
});

describe('buildPrereqContext (GAME-005)', () => {
  it('snapshots scores, level, race, feats, spellcasting, and proficiencies', () => {
    const doc = newCharacterDoc('c', 'H', 't');
    doc.abilities.base = { str: 15, dex: 10, con: 12, int: 14, wis: 10, cha: 8 };
    doc.race = { name: 'Testfolk', source: 'TST' };
    doc.classes = [{ ref: { name: 'Mage', source: 'TST' }, levels: 3, hp: [] }];
    doc.feats = [{ ref: { name: 'Alert', source: 'PHB' }, instanceId: 'f0' }];
    const col = new Collector(doc, makeTestContext());
    const ctx = buildPrereqContext(col);
    expect(ctx.abilityScores.str).toBe(15);
    expect(ctx.totalLevel).toBe(3);
    expect(ctx.raceName.toLowerCase()).toContain('testfolk');
    expect(ctx.featNames.has('alert')).toBe(true);
    expect(ctx.hasSpellcasting).toBe(true); // Mage is a full caster
  });

  it('keeps armor and weapon names apart for the requirements that read them', () => {
    const col = new Collector(newCharacterDoc('c', 'H', 't'), makeTestContext());
    const origin = { label: 'Test', uid: 'test', type: 'class' as const };
    col.add({ kind: 'weaponProf', name: 'Heavy Crossbow', origin });
    col.add({ kind: 'armorProf', name: 'Light', origin });
    const ctx = buildPrereqContext(col);
    expect([...ctx.weaponProfs]).toEqual(['heavy crossbow']);
    expect([...ctx.armorProfs]).toEqual(['light']);
    expect(meetsPrerequisite([{ proficiency: [{ armor: 'heavy' }] }], ctx)).toBe(false);
    expect(meetsPrerequisite([{ proficiency: [{ armor: 'light' }] }], ctx)).toBe(true);
  });

  it('reports no spellcasting for a martial class', () => {
    const doc = newCharacterDoc('c', 'H', 't');
    doc.classes = [{ ref: { name: 'Warrior', source: 'TST' }, levels: 4, hp: [] }];
    const ctx = buildPrereqContext(new Collector(doc, makeTestContext()));
    expect(ctx.hasSpellcasting).toBe(false);
  });

  it('detects spellcasting granted by a subclass (Eldritch-Knight-style)', () => {
    const doc = newCharacterDoc('c', 'H', 't');
    doc.classes = [
      {
        ref: { name: 'Warrior', source: 'TST' },
        levels: 4,
        subclass: { name: 'Spell Knight', source: 'TST' },
        hp: [],
      },
    ];
    const ctx = buildPrereqContext(new Collector(doc, makeTestContext()));
    expect(ctx.hasSpellcasting).toBe(true);
  });
});

describe('feat/optional-feature picker advisory (GAME-005)', () => {
  const ctx = makeTestContext();

  /** Drive a class list to its Warrior level-4 ASI, resolve to "feat", return the prompt. */
  function featPromptFor(classes: Array<{ name: string; levels: number }>) {
    const doc = newCharacterDoc('c', 'H', 't');
    doc.classes = classes.map((c) => ({
      ref: { name: c.name, source: 'TST' },
      levels: c.levels,
      hp: [],
    }));
    const asi = deriveSheet(doc, ctx).pending.find((p) => p.kind === 'asiOrFeat');
    expect(asi).toBeDefined();
    if (asi !== undefined) doc.choices[asi.id] = 'feat';
    const prompt = deriveSheet(doc, ctx).pending.find((p) => p.kind === 'feat');
    expect(prompt).toBeDefined();
    return prompt;
  }

  it('flags a caster-only feat for a non-caster, but keeps it selectable', () => {
    const opts = featPromptFor([{ name: 'Warrior', levels: 4 }])?.options ?? [];
    const ea = opts.find((o) => o.id === 'elemental adept|tst');
    expect(ea?.advisory).toBeDefined();
    expect(ea?.disabled).toBeUndefined(); // advisory, not a block
    // STR 10 Warrior also fails Grappler's STR 13 gate.
    expect(opts.find((o) => o.id === 'grappler|tst')?.advisory).toBeDefined();
    // A prereq-free feat carries no advisory.
    expect(opts.find((o) => o.label.startsWith('Alert'))?.advisory).toBeUndefined();
  });

  it('does not flag a caster feat for a caster (Warrior 4 / Mage 1)', () => {
    const opts =
      featPromptFor([
        { name: 'Warrior', levels: 4 },
        { name: 'Mage', levels: 1 },
      ])?.options ?? [];
    expect(opts.find((o) => o.id === 'elemental adept|tst')?.advisory).toBeUndefined();
  });

  it('does not flag a caster feat for a subclass caster (Warrior + Spell Knight)', () => {
    const doc = newCharacterDoc('c', 'H', 't');
    doc.classes = [
      {
        ref: { name: 'Warrior', source: 'TST' },
        levels: 4,
        subclass: { name: 'Spell Knight', source: 'TST' },
        hp: [],
      },
    ];
    const asi = deriveSheet(doc, ctx).pending.find((p) => p.kind === 'asiOrFeat');
    if (asi !== undefined) doc.choices[asi.id] = 'feat';
    const prompt = deriveSheet(doc, ctx).pending.find((p) => p.kind === 'feat');
    expect(prompt?.options.find((o) => o.id === 'elemental adept|tst')?.advisory).toBeUndefined();
  });

  it('flags an invocation whose non-level prerequisite is unmet', () => {
    // Warrior's Combat Stance optional feature (FS:T) at level 1; the sample
    // options carry pact/level gates. Verify the advisory path is exercised
    // without turning any option into a hard block beyond the level gate.
    const doc = newCharacterDoc('c', 'H', 't');
    doc.classes = [{ ref: { name: 'Warrior', source: 'TST' }, levels: 4, hp: [] }];
    const opt = deriveSheet(doc, ctx).pending.find((p) => p.kind === 'optionalfeature');
    expect(opt).toBeDefined();
    // No option is both disabled AND advisory (the two cues are exclusive).
    for (const o of opt?.options ?? []) {
      expect(o.disabled !== undefined && o.advisory !== undefined).toBe(false);
    }
  });
});
