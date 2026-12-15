import { describe, expect, it } from 'vitest';
import { engineContextFor } from '../../data5e/engineAdapter';
import { mergeHomebrew, normalizeDataset } from '../../data5e/normalize';
import { deriveSheet } from '../../engine/derive';
import { readMechanics } from '../../engine/effects/mechanics';
import { newCharacterDoc } from '../../engine/types';
import { parseXml } from '../xml';
import { convertFc5Compendium, fc5Context } from './compendium';
import type { Fc5Result } from './context';
import { convertRace } from './race';

const ctx = fc5Context('test.xml');

function done(result: Fc5Result) {
  if ('skip' in result) throw new Error(`skipped: ${result.skip}`);
  return result;
}

const trait = (name: string, text: string, tags = '', attrs = '') =>
  `<trait${attrs}><name>${name}</name><text>${text}</text>${tags}</trait>`;
const mod = (text: string, category = 'bonus') =>
  `<modifier category="${category}">${text}</modifier>`;
const phb = "<text>Source: Player's Handbook p. 20</text>";

/** A race of the player's own, converted. */
function race(body: string) {
  return done(
    convertRace(
      parseXml(`<race><name>Emberkin</name><size>M</size><speed>30</speed>${body}</race>`),
      ctx,
    ),
  );
}

/** The entry a race gave a trait, by its name. */
function entryOf(entity: Record<string, unknown>, name: string): Record<string, unknown> {
  const found = (entity.entries as Record<string, unknown>[]).find(
    (e) => typeof e === 'object' && e.name === name,
  );
  if (found === undefined) throw new Error(`no entry ${name}`);
  return found;
}

/** The engine's reading of an entry's `castGuidance`: its effects, and any problem. */
function read(entry: Record<string, unknown>) {
  const raw = entry.castGuidance as { effects?: unknown[] };
  const mechanics = readMechanics({ v: 1, effects: raw.effects });
  return {
    problems: mechanics.problems,
    count: mechanics.readable ? mechanics.effects.length : -1,
  };
}

/** A character of the race, on a sheet built from its converted file. */
function sheetOf(
  body: string,
  abilities = { str: 10, dex: 14, con: 12, int: 10, wis: 10, cha: 8 },
) {
  const { json } = convertFc5Compendium(
    parseXml(
      `<compendium><race><name>Emberkin</name><size>M</size><speed>30</speed>${body}</race></compendium>`,
    ),
    { fileName: 'Ember Homebrew.xml' },
  );
  const reg = normalizeDataset(new Map());
  mergeHomebrew(reg, new Map([['ember', json]]));
  const [entity] = (json.race ?? []) as Record<string, unknown>[];
  const doc = newCharacterDoc('e', 'E', 'v2.41.0');
  doc.abilities = { method: 'standard', base: abilities };
  doc.race = { name: String(entity?.name), source: String(entity?.source) };
  return deriveSheet(doc, engineContextFor(reg));
}

describe("a race trait's modifier tags", () => {
  it("become the trait's own effects, with what its words give left out", () => {
    const result = race(
      trait(
        'Dwarven Toughness',
        'Your hit point maximum increases by 1, and it increases by 1 every time you gain a level.',
        mod('hp +1'),
      ) +
        trait(
          'Hare-Trigger',
          'You can add your proficiency bonus to your initiative rolls.',
          mod('initiative +%0'),
        ) +
        trait('Stony Skin', 'You have a +1 bonus to Armor Class.', mod('ac +1')),
    );
    expect(result.reasons).toEqual([]);
    const toughness = entryOf(result.entity, 'Dwarven Toughness');
    expect(toughness.castGuidance).toEqual({
      v: 1,
      effects: [{ kind: 'hpPerLevel', amount: 1 }],
      drop: [{ kind: 'hpPerLevel' }, { kind: 'maxHpBonus' }],
    });
    expect(read(toughness)).toEqual({ problems: [], count: 1 });
    expect(entryOf(result.entity, 'Hare-Trigger').castGuidance).toEqual({
      v: 1,
      effects: [{ kind: 'initiativeBonus', profBonus: true }],
      drop: [{ kind: 'initiativeBonus' }],
    });
    expect(entryOf(result.entity, 'Stony Skin').castGuidance).toEqual({
      v: 1,
      effects: [{ kind: 'acBonus', amount: 1 }],
      drop: [{ kind: 'acBonus' }],
    });
    // Its words and its tag are one bonus: the sheet counts it once.
    expect(
      sheetOf(trait('Stony Skin', 'You have a +1 bonus to Armor Class.', mod('ac +1'))).ac.value,
    ).toBe(13);
  });

  it('keeps as text a tag whose words leave its meaning open', () => {
    const result = race(
      trait('Fleet', 'You are quick on your feet.', mod('melee damage +1')) +
        trait('Tough', 'You are tough.', mod('hp +1')),
    );
    expect(result.reasons).toEqual([
      'the modifier "melee damage +1" is kept as text',
      'the modifier "hp +1" is kept as text',
    ]);
    expect(entryOf(result.entity, 'Fleet')).not.toHaveProperty('castGuidance');
  });

  it('reads an Armor Class tag beside a base the words set as that base, not a bonus', () => {
    const casing = trait(
      'Armored Casing',
      "While you aren't wearing armor, your base Armor Class is 13 + your Dexterity modifier.",
      mod('ac +3'),
    );
    const result = race(casing);
    expect(result.reasons).toEqual([]);
    const entry = entryOf(result.entity, 'Armored Casing');
    expect(entry.castGuidance).toEqual({
      v: 1,
      effects: [{ kind: 'acFormula', label: 'Armored Casing', base: 13, addAbilities: ['dex'] }],
    });
    expect(read(entry)).toEqual({ problems: [], count: 1 });
    // 13 and Dexterity's 2, not 10, Dexterity's 2 and 3.
    expect(sheetOf(casing).ac.value).toBe(15);
  });

  it('leaves a trait named Natural Armor to the prose scan, which reads its base', () => {
    const natural = trait(
      'Natural Armor',
      'Your hide is thick and tough, granting you a natural AC of 13 + your Dexterity modifier.',
      mod('ac +3'),
    );
    const result = race(natural);
    expect(result.reasons).toEqual([]);
    expect(entryOf(result.entity, 'Natural Armor')).not.toHaveProperty('castGuidance');
    expect(sheetOf(natural).ac.value).toBe(15);
  });

  it('keeps an Armor Class tag as text when its base is a score no ability names', () => {
    const result = race(
      trait(
        'Protective Scales',
        'When you are unarmored, your AC is equal to 12 + your Agility modifier.',
        mod('ac +2'),
      ),
    );
    expect(result.reasons).toEqual(['the modifier "ac +2" is kept as text']);
    expect(entryOf(result.entity, 'Protective Scales')).not.toHaveProperty('castGuidance');
  });

  it("leaves an official printing's tags to its curated rows", () => {
    const result = race(
      phb +
        trait(
          'Dwarven Toughness',
          'Your hit point maximum increases by 1, and it increases by 1 every time you gain a level.',
          mod('hp +1'),
        ),
    );
    expect(result.reasons).toEqual([]);
    expect(entryOf(result.entity, 'Dwarven Toughness')).not.toHaveProperty('castGuidance');
  });

  it('grants nothing from a variant taken in place of a trait', () => {
    const result = race(
      trait('Stony Skin', 'You have a +1 bonus to Armor Class.', '') +
        trait(
          'Variant: Hard Skin',
          'You have a +1 bonus to Armor Class. This trait replaces the Stony Skin trait.',
          mod('ac +1'),
        ),
    );
    expect(result.reasons).toEqual([]);
    expect(entryOf(result.entity, 'Variant: Hard Skin')).not.toHaveProperty('castGuidance');
  });
});

describe("a race trait's proficiency tags", () => {
  it('adds a skill the trait names outright to the race', () => {
    const result = race(
      trait(
        'Astute Learners',
        'You have proficiency in the Perception skill.',
        '<proficiency>Perception</proficiency>',
      ) +
        trait(
          'Eyes of Fear',
          'You gain proficiency in the Intimidation skill.',
          '<proficiency>Intimidation</proficiency>',
        ),
    );
    expect(result.reasons).toEqual([]);
    expect(result.entity.skillProficiencies).toEqual([{ perception: true, intimidation: true }]);
  });

  it("leaves a pick of skills to the trait's words", () => {
    const result = race(
      trait(
        'Bestial Instincts',
        'You gain proficiency in one of the following skills of your choice: Acrobatics, Athletics, Intimidation, or Survival.',
        '<proficiency>Athletics</proficiency>',
      ),
    );
    expect(result.reasons).toEqual([]);
    expect(result.entity.skillProficiencies).toEqual([
      { choose: { from: ['acrobatics', 'athletics', 'intimidation', 'survival'] } },
    ]);
  });

  it('keeps a skill its trait does not name as text', () => {
    const result = race(
      trait(
        'Ambassador',
        'You gain proficiency in the Deception and Persuasion skills.',
        '<proficiency>Deception, Perception</proficiency>',
      ),
    );
    expect(result.reasons).toEqual(['proficiency in Perception is kept as text']);
    expect(result.entity.skillProficiencies).toEqual([{ deception: true, persuasion: true }]);
  });

  it('reads a skill beside a spell pick the same trait gives', () => {
    const result = race(
      trait(
        'Breton Ancestry',
        'You gain proficiency in Wisdom saving throws and the Arcana skill. You also know one cantrip of your choice from the wizard spell list.',
        '<proficiency>Wisdom, Arcana</proficiency>',
      ),
    );
    expect(result.reasons).not.toContain('proficiency in Arcana is kept as text');
    expect(result.entity.skillProficiencies).toEqual([{ arcana: true }]);
    const entry = entryOf(result.entity, 'Breton Ancestry');
    expect(entry.castGuidance).toEqual({ v: 1, effects: [{ kind: 'saveProf', ability: 'wis' }] });
    expect(read(entry)).toEqual({ problems: [], count: 1 });
  });

  it('gives a saving throw the trait says, to the sheet', () => {
    const body =
      trait('Keldon Resilience', 'You have proficiency in Strength saving throws.', '') +
      '<proficiency>Strength</proficiency>';
    const result = race(body);
    expect(result.reasons).toEqual([]);
    expect(entryOf(result.entity, 'Keldon Resilience').castGuidance).toEqual({
      v: 1,
      effects: [{ kind: 'saveProf', ability: 'str' }],
    });
    expect(sheetOf(body).saves.str.prof).toBe(true);
    expect(sheetOf(body).saves.dex.prof).toBe(false);
  });

  it('keeps an ability no trait gives the saving throw of as text', () => {
    const result = race(
      trait(
        'Willpower',
        'You gain proficiency in Willpower saving throws.',
        '<proficiency>Wisdom</proficiency>',
      ),
    );
    expect(result.reasons).toEqual(['proficiency in Wisdom is kept as text']);
    expect(entryOf(result.entity, 'Willpower')).not.toHaveProperty('castGuidance');
  });

  it('is not fooled by a bonus or an advantage on saving throws beside a proficiency', () => {
    const result = race(
      trait(
        'Quick Study',
        'You have proficiency in Stealth and advantage on Wisdom saving throws.',
        '<proficiency>Wisdom</proficiency>',
      ),
    );
    expect(result.reasons).toEqual(['proficiency in Wisdom is kept as text']);
  });

  it("leaves an official printing's saving throws to its data", () => {
    const result = race(
      phb +
        trait('Keldon Resilience', 'You have proficiency in Strength saving throws.', '') +
        '<proficiency>Strength</proficiency>',
    );
    expect(result.reasons).toEqual([]);
    expect(entryOf(result.entity, 'Keldon Resilience')).not.toHaveProperty('castGuidance');
  });
});

describe('a race list of resistances and immunities', () => {
  it('reads the damage types and keeps only the other words as text', () => {
    const result = race('<resist>poison, disease</resist>');
    expect(result.entity.resist).toEqual(['poison']);
    expect(result.reasons).toEqual(['its resist "disease" is kept as text']);
  });

  it('keeps a list of no damage type whole, as before', () => {
    const result = race('<resist>nonmagical bludgeoning</resist>');
    expect(result.entity.resist).toBeUndefined();
    expect(result.reasons).toEqual(['its resist "nonmagical bludgeoning" is kept as text']);
  });

  it('reads an immunity the same way', () => {
    const result = race('<immune>fire, fear</immune>');
    expect(result.entity.immune).toEqual(['fire']);
    expect(result.reasons).toEqual(['its immune "fear" is kept as text']);
  });
});

describe('a race tag for being put to sleep', () => {
  const asleep = '<conditionImmune>charmed, asleep</conditionImmune>';

  it('leaves out of the note an "asleep" a trait says in its own words', () => {
    for (const text of [
      "You have advantage on saving throws against being charmed, and magic can't put you to sleep.",
      'You cannot be put to sleep.',
      "Your body doesn't tire: you can't be put to sleep.",
      'You are immune to being put to sleep.',
    ]) {
      const result = race(trait('Fey Ancestry', text) + asleep);
      expect(result.entity.conditionImmune).toEqual(['charmed']);
      expect(result.reasons).toEqual([]);
    }
  });

  it('keeps it as text where no trait says so', () => {
    const result = race(trait('Fey Ancestry', 'You are charming.') + asleep);
    expect(result.reasons).toEqual(['its condition immunity to asleep is kept as text']);
  });

  it('keeps the other words it holds', () => {
    const result = race(
      trait('Trance', "Magic can't put you to sleep.") +
        '<conditionImmune>asleep, enraptured</conditionImmune>',
    );
    expect(result.reasons).toEqual(['its condition immunity to enraptured is kept as text']);
  });
});

describe('a race tag for resisting a condition', () => {
  it('becomes advantage on saves against it, on the trait that says it', () => {
    const body =
      trait('Age', 'Elves live long.', '', ' category="description"') +
      trait(
        'Fey Ancestry',
        "You have advantage on saving throws against being charmed, and magic can't put you to sleep.",
        '',
        ' category="species"',
      ) +
      '<conditionResist>charmed</conditionResist>';
    const result = race(body);
    expect(result.reasons).toEqual([]);
    const entry = entryOf(result.entity, 'Fey Ancestry');
    expect(entry.castGuidance).toEqual({
      v: 1,
      effects: [
        {
          kind: 'rollAdvantage',
          mode: 'adv',
          on: { rolls: ['save'] },
          when: 'Only against being Charmed',
        },
      ],
    });
    expect(read(entry)).toEqual({ problems: [], count: 1 });
    expect(entryOf(result.entity, 'Age')).not.toHaveProperty('castGuidance');
    const offered = sheetOf(body).rollRiders.filter((r) => r.kind === 'advantage');
    expect(offered).toEqual([
      expect.objectContaining({
        on: { rolls: ['save'] },
        when: 'Only against being Charmed',
        mode: 'adv',
      }),
    ]);
  });

  it('reads each condition of a list, and a disease', () => {
    const result = race(
      trait(
        'Resilience',
        'You have advantage on saving throws against being poisoned and against disease.',
      ) +
        trait('Brave', 'You have advantage on saving throws against being frightened.') +
        '<conditionResist>poisoned, frightened, diseases</conditionResist>',
    );
    expect(result.reasons).toEqual([]);
    expect(entryOf(result.entity, 'Resilience').castGuidance).toEqual({
      v: 1,
      effects: [
        {
          kind: 'rollAdvantage',
          mode: 'adv',
          on: { rolls: ['save'] },
          when: 'Only against being Poisoned',
        },
        {
          kind: 'rollAdvantage',
          mode: 'adv',
          on: { rolls: ['save'] },
          when: 'Only against disease',
        },
      ],
    });
    expect(entryOf(result.entity, 'Brave').castGuidance).toEqual({
      v: 1,
      effects: [
        {
          kind: 'rollAdvantage',
          mode: 'adv',
          on: { rolls: ['save'] },
          when: 'Only against being Frightened',
        },
      ],
    });
  });

  it("falls back to the species' first trait, and keeps it as text where there is none", () => {
    const fallback = race(
      trait('Age', 'Short lives.') +
        trait('Stalwart Mind', 'Your mind is a fortress.', '', ' category="species"') +
        '<conditionResist>charmed</conditionResist>',
    );
    expect(entryOf(fallback.entity, 'Stalwart Mind').castGuidance).toEqual({
      v: 1,
      effects: [
        {
          kind: 'rollAdvantage',
          mode: 'adv',
          on: { rolls: ['save'] },
          when: 'Only against being Charmed',
        },
      ],
    });
    const none = race(
      `${trait('Age', 'Short lives.')}<conditionResist>charmed, illusions</conditionResist>`,
    );
    expect(none.reasons).toEqual(['its resistance to illusions, charmed is kept as text']);
    expect(entryOf(none.entity, 'Age')).not.toHaveProperty('castGuidance');
  });

  it("leaves an official printing's advantage to its curated rows", () => {
    const result = race(
      phb +
        trait('Brave', 'You have advantage on saving throws against being frightened.') +
        '<conditionResist>frightened</conditionResist>',
    );
    expect(result.reasons).toEqual([]);
    expect(entryOf(result.entity, 'Brave')).not.toHaveProperty('castGuidance');
  });
});

describe('a race tag for weapons', () => {
  it('reads a pick between weapons as a pick', () => {
    const result = race('<weapons>longswords or greatswords</weapons>');
    expect(result.reasons).toEqual([]);
    expect(result.entity.weaponProficiencies).toEqual([
      { choose: { from: ['Longsword', 'Greatsword'], count: 1 } },
    ]);
  });

  it('reads the weapons it names and keeps the others as text', () => {
    const result = race('<weapons>cleavers, tridents, firearms</weapons>');
    expect(result.reasons).toEqual(['its weapons "cleavers" are kept as text']);
    expect(result.entity.weaponProficiencies).toEqual([{ 'trident|phb': true, firearms: true }]);
  });

  it('reads a pick of a kind beside weapons it names', () => {
    const result = race('<weapons>rapier, one simple or martial weapon of your choice</weapons>');
    expect(result.reasons).toEqual([]);
    expect(result.entity.weaponProficiencies).toEqual([
      { 'rapier|phb': true },
      {
        choose: { fromFilter: 'type=simple weapon;martial weapon|miscellaneous=mundane', count: 1 },
      },
    ]);
  });

  it('keeps a list of no weapon whole, as before', () => {
    const result = race('<weapons>cleavers, nets of doom</weapons>');
    expect(result.entity.weaponProficiencies).toBeUndefined();
    expect(result.reasons).toEqual(['its weapons "cleavers, nets of doom" are kept as text']);
  });

  it('gives the sheet the pick', () => {
    const sheet = sheetOf('<weapons>longswords or greatswords</weapons>');
    const pick = sheet.pending.find((p) => p.kind === 'generic');
    expect(pick?.options.map((o) => o.id)).toEqual(['Longsword', 'Greatsword']);
  });
});

describe('a race tag for spells that only a variant explains', () => {
  const variant = trait(
    'Variant: Cantrip',
    'You know one cantrip of your choice from the wizard spell list. Intelligence is your spellcasting ability for it. A half-elf can select this feature in place of Skill Versatility.',
  );

  it('does not say its spells are kept as text', () => {
    const result = race(`${variant}<spellAbility>Intelligence</spellAbility>`);
    expect(result.reasons).toEqual([]);
  });

  it('says so where a trait that is no variant speaks of them', () => {
    const result = race(
      `${variant}${trait('Magic', 'You have a way with spells that sparks wonder.')}<spellAbility>Intelligence</spellAbility>`,
    );
    expect(result.reasons).toEqual(['its spells are kept as text']);
  });

  it('says so for a tag with no variant', () => {
    const result = race('<spellAbility>Intelligence</spellAbility>');
    expect(result.reasons).toEqual(['its spells are kept as text']);
  });
});
