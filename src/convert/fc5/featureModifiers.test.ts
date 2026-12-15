import { describe, expect, it } from 'vitest';
import { engineContextFor } from '../../data5e/engineAdapter';
import { mergeHomebrew, normalizeDataset } from '../../data5e/normalize';
import { CAST_GUIDANCE_LIMITS } from '../../engine/castGuidance';
import { deriveSheet } from '../../engine/derive';
import { readMechanics } from '../../engine/effects/mechanics';
import { newCharacterDoc } from '../../engine/types';
import { childElements, parseXml } from '../xml';
import { dropOwnUses } from './classCounters';
import { convertFc5Compendium } from './compendium';
import {
  addGuidance,
  applyFeatureModifiers,
  applyFeatureTags,
  readFeatureModifiers,
  readFeatureTags,
} from './featureModifiers';

const mod = (category: string, text: string) =>
  `<modifier category="${category}">${text}</modifier>`;
const featureEl = (mods: string) => {
  const root = parseXml(`<compendium><feature><name>F</name>${mods}</feature></compendium>`);
  const el = childElements(root, 'feature')[0];
  if (el === undefined) throw new Error('no feature');
  return el;
};
const read = (mods: string, prose = '') => readFeatureModifiers(featureEl(mods), prose);

describe('readFeatureModifiers', () => {
  it('reads each plain tag as the effect the engine counts, which it reads with no problem', () => {
    const got = read(
      [
        mod('bonus', 'speed +10'),
        mod('bonus', 'speed + 5'),
        mod('ability score', 'strength +2'),
        mod('ability score', 'constitution Score +2'),
        mod('bonus', 'ac +2'),
        mod('bonus', 'spell attack +1'),
        mod('bonus', 'spell dc +1'),
        mod('bonus', 'weapon attacks +1'),
        mod('bonus', 'ranged attacks +1'),
        mod('bonus', 'melee attack -1'),
        mod('Bonus', 'Initiative + Proficiency Bonus'),
        mod('bonus', 'initiative +%0'),
        mod('bonus', 'initiative +2'),
      ].join(''),
      'Your Strength and Constitution scores increase by 2, to a maximum of 22.',
    );
    expect(got.kept).toEqual([]);
    expect(got.effects).toEqual([
      { kind: 'speedBonus', amount: 10 },
      { kind: 'speedBonus', amount: 5 },
      { kind: 'abilityBonus', ability: 'str', amount: 2, max: 22 },
      { kind: 'abilityBonus', ability: 'con', amount: 2, max: 22 },
      { kind: 'acBonus', amount: 2 },
      { kind: 'attackBonus', attack: 'spell', amount: 1 },
      { kind: 'spellDcBonus', amount: 1 },
      { kind: 'attackBonus', attack: 'weapon', amount: 1 },
      { kind: 'attackBonus', attack: 'weapon', scope: 'ranged', amount: 1 },
      { kind: 'attackBonus', attack: 'weapon', scope: 'melee', amount: -1 },
      { kind: 'initiativeBonus', profBonus: true },
      { kind: 'initiativeBonus', profBonus: true },
      { kind: 'initiativeBonus', amount: 2 },
    ]);
    const mechanics = readMechanics({ v: 1, effects: got.effects });
    expect(mechanics.problems).toEqual([]);
    expect(mechanics.readable && mechanics.effects.length).toBe(got.effects.length);
  });

  it('keeps as text what Fight Club means two ways, or what no field holds', () => {
    const kept = [
      'persuasion +%0',
      'wisdom save +%0',
      'hp +1',
      'Passive Wisdom +5',
      'unarmored armor class +3',
      'strength +%0',
      'speed',
      'speed +1000',
      'melee damage +1',
      'speed +%0',
      'initiative -%0',
    ];
    const got = read(
      [
        mod('skill', kept[0] ?? ''),
        mod('saving throw', kept[1] ?? ''),
        mod('bonus', kept[2] ?? ''),
        mod('bonus', kept[3] ?? ''),
        mod('bonus', kept[4] ?? ''),
        mod('ability score', kept[5] ?? ''),
        mod('bonus', kept[6] ?? ''),
        mod('bonus', kept[7] ?? ''),
        mod('bonus', kept[8] ?? ''),
        mod('bonus', kept[9] ?? ''),
        mod('bonus', kept[10] ?? ''),
      ].join(''),
    );
    expect(got.effects).toEqual([]);
    expect(got.kept).toEqual(kept);
  });

  it('holds a speed back as its words say, and keeps one whose armor no field names', () => {
    const speed = mod('bonus', 'speed +10');
    expect(
      read(speed, "Your speed increases while you aren't wearing heavy armor.").effects,
    ).toEqual([{ kind: 'speedBonus', amount: 10, unless: 'heavyArmor' }]);
    for (const prose of [
      'Unless You Are Wearing Heavy Armor.',
      "Unless you're wearing heavy armor.",
      'Unless you’re wearing heavy armor.',
      'While you aren’t wearing heavy armor.',
    ]) {
      expect(read(speed, prose).effects).toEqual([
        { kind: 'speedBonus', amount: 10, unless: 'heavyArmor' },
      ]);
    }
    expect(
      read(speed, 'While you are not wearing armor or wielding a shield, your speed increases.')
        .effects,
    ).toEqual([{ kind: 'speedBonus', amount: 10, unless: 'armorOrShield' }]);
    expect(
      read(speed, 'While you are wearing light armor or no armor, it increases.').kept,
    ).toEqual(['speed +10']);
    expect(read(mod('bonus', 'ac +1'), 'While you are wearing armor, +1 to AC.').kept).toEqual([
      'ac +1',
    ]);
    // Words that name heavy armor without holding the bonus back by it, or
    // that hold it back by heavy armor or a shield, which no field holds.
    for (const prose of [
      "While you aren't wearing heavy armor, or while you aren't wearing armor or wielding a shield, it increases.",
      'Your speed increases, and you ignore the speed reduction for wearing heavy armor.',
      'Your speed is not reduced by wearing heavy armor.',
      'While you are wearing heavy armor, your speed increases by 10 feet.',
      "While you aren't wearing heavy armor or wielding a shield, your speed increases.",
    ]) {
      expect(read(speed, prose).kept).toEqual(['speed +10']);
    }
  });

  it('keeps a score a choice in its words names, as Fight Club writes its pick', () => {
    const dex = mod('ability score', 'dexterity +1');
    expect(read(dex, 'Increase your Strength or Dexterity score by 1.').kept).toEqual([
      'dexterity +1',
    ]);
    expect(read(dex, 'Increase your Strength, Constitution, or Dexterity by 1.').kept).toEqual([
      'dexterity +1',
    ]);
    expect(read(dex, 'Your Dexterity increases by 1, a gift for dexterity.').effects).toEqual([
      { kind: 'abilityBonus', ability: 'dex', amount: 1 },
    ]);
  });

  it('raises a score past 20 only as far as the words say', () => {
    const str = mod('ability score', 'strength +4');
    const max = (prose: string) => read(str, prose).effects[0]?.max;
    expect(max('Your maximum for those scores is now 24.')).toBe(24);
    expect(max('The maximum value of these abilities becomes 24.')).toBe(24);
    expect(max('Your Strength score increases by 4.')).toBeUndefined();
    expect(max('It increases, to a maximum of 18.')).toBeUndefined();
    expect(max('No maximum. Later, 24 of them.')).toBeUndefined();
    expect(max('No maximum stops it. Later, to a maximum of 24.')).toBe(24);
    expect(
      max(
        'Your hit point maximum increases by 2. Your Strength increases by 4, to a maximum of 22.',
      ),
    ).toBe(22);
    expect(max('Your Strength increases by 4. Your hit point maximum increases by 24.')).toBe(
      undefined,
    );
  });

  it('gives no more effects than the engine counts, keeping the rest', () => {
    const many = Array.from({ length: CAST_GUIDANCE_LIMITS.effectsPerEntry + 3 }, () =>
      mod('bonus', 'speed +5'),
    ).join('');
    const got = read(many);
    expect(got.effects).toHaveLength(CAST_GUIDANCE_LIMITS.effectsPerEntry);
    expect(got.kept).toHaveLength(3);
  });
});

describe('readFeatureModifiers, tags whose words decide them', () => {
  const skill = (tag: string, prose: string, category = 'skill') => read(mod(category, tag), prose);

  it("reads a skill's +%0 as proficiency or expertise, as its words say", () => {
    expect(skill('stealth +%0', 'You gain proficiency in Stealth.').effects).toEqual([
      { kind: 'skillProf', skill: 'Stealth', level: 1 },
    ]);
    expect(skill('stealth +%0', 'You gain expertise in Stealth.').effects).toEqual([
      { kind: 'skillProf', skill: 'Stealth', level: 2 },
    ]);
    expect(
      skill('animal handling +%0', 'You are proficient in Animal Handling.', 'skills').effects,
    ).toEqual([{ kind: 'skillProf', skill: 'Animal Handling', level: 1 }]);
    expect(
      read(
        mod('skill', 'insight +%0') + mod('skill', 'perception +%0'),
        'You gain proficiency in Insight and Perception, and your proficiency bonus is doubled for any ability check you make that uses either of those skills.',
      ).effects,
    ).toEqual([
      { kind: 'skillProf', skill: 'Insight', level: 2 },
      { kind: 'skillProf', skill: 'Perception', level: 2 },
    ]);
  });

  it('reads a doubled bonus for one already proficient as proficiency alone', () => {
    expect(
      skill(
        'history +%0',
        'You gain proficiency in History. If you are already proficient in it, your proficiency bonus is doubled for any check you make with it.',
      ).effects,
    ).toEqual([{ kind: 'skillProf', skill: 'History', level: 1 }]);
  });

  it('keeps a skill tag its words do not name, or a number', () => {
    expect(skill('stealth +%0', 'You gain proficiency in one skill of your choice.')).toEqual({
      effects: [],
      kept: ['stealth +%0'],
    });
    expect(skill('stealth +2', 'You gain proficiency in Stealth.')).toEqual({
      effects: [],
      kept: ['stealth +2'],
    });
    expect(skill('ember lore +%0', 'You gain proficiency in Ember Lore.')).toEqual({
      effects: [],
      kept: ['ember lore +%0'],
    });
  });

  it('gives no expertise to a skill when the doubled bonus is for a skill of your choice', () => {
    expect(
      skill(
        'insight +%0',
        'You gain proficiency in Insight. In addition, choose one of your skill proficiencies. Your proficiency bonus is doubled for any ability check you make that uses that skill.',
      ).effects,
    ).toEqual([{ kind: 'skillProf', skill: 'Insight', level: 1 }]);
  });

  it('gives expertise by back reference where the words choose only the subclass or a language', () => {
    expect(
      read(
        mod('skill', 'arcana +%0') + mod('skill', 'history +%0'),
        "When you choose this archetype at 3rd level, you gain proficiency in the Arcana and History skills if you don't already have it. Your proficiency bonus is doubled for any ability check you make that uses either of those proficiencies. You also learn one additional language of your choice.",
      ).effects,
    ).toEqual([
      { kind: 'skillProf', skill: 'Arcana', level: 2 },
      { kind: 'skillProf', skill: 'History', level: 2 },
    ]);
    expect(
      skill(
        'stealth +%0',
        'You gain proficiency in Stealth and one other skill of your choice. Your proficiency bonus is doubled for any ability check you make that uses either of those skills.',
      ).effects,
    ).toEqual([{ kind: 'skillProf', skill: 'Stealth', level: 1 }]);
  });

  it("reads a saving throw's +%0 as proficiency where its words give it", () => {
    const save = (tag: string, prose: string) => read(mod('saving throw', tag), prose);
    expect(
      save('wisdom save +%0', 'You gain proficiency in Wisdom saving throws.').effects,
    ).toEqual([{ kind: 'saveProf', ability: 'wis' }]);
    expect(
      save('charisma +%0', 'You gain proficiency in Intelligence and Charisma saving throws.')
        .effects,
    ).toEqual([{ kind: 'saveProf', ability: 'cha' }]);
    expect(save('wisdom save +%0', 'You add your bonus to Wisdom saving throws.').kept).toEqual([
      'wisdom save +%0',
    ]);
  });

  it('reads a bare saving throw +%0 as all six only where the words say all', () => {
    expect(
      read(mod('saving throws', 'saving throw +%0'), 'You gain proficiency in all saving throws.')
        .effects,
    ).toEqual(
      ['str', 'dex', 'con', 'int', 'wis', 'cha'].map((ability) => ({ kind: 'saveProf', ability })),
    );
    expect(
      read(mod('saving throw', 'saving throw +%0'), 'You gain proficiency in Wisdom saving throws.')
        .kept,
    ).toEqual(['saving throw +%0']);
  });

  it('reads a passive Wisdom bonus its words name', () => {
    expect(
      read(
        mod('bonus', 'Passive Wisdom +5'),
        'You gain a +5 bonus to your passive Wisdom (Perception) score.',
      ).effects,
    ).toEqual([{ kind: 'passivePerceptionBonus', amount: 5 }]);
    expect(
      read(mod('bonus', 'Passive Wisdom +5'), 'You gain a +2 bonus to your passive score.').kept,
    ).toEqual(['Passive Wisdom +5']);
    expect(
      read(mod('bonus', 'Passive Wisdom +5'), 'Your passive score rises by 2 at level 15.').kept,
    ).toEqual(['Passive Wisdom +5']);
  });

  it('reads hit points as a class level, a character level, or once, as the words say', () => {
    const hp = (tag: string, prose: string) => read(mod('bonus', tag), prose);
    expect(
      hp(
        'hp +1',
        'Your hit point maximum increases by 1, and it increases by 1 again whenever you gain a level in this class.',
      ).effects,
    ).toEqual([{ kind: 'maxHpBonus', amount: { f: 'classLevel' } }]);
    expect(
      hp('hp +2', 'Your hit point maximum increases by 2 for every ember knight level you have.')
        .effects,
    ).toEqual([{ kind: 'maxHpBonus', amount: { f: '2 * classLevel' } }]);
    expect(
      hp('hp +1', 'Your hit point maximum increases by 1 for every level you have in this class.')
        .effects,
    ).toEqual([{ kind: 'maxHpBonus', amount: { f: 'classLevel' } }]);
    expect(
      hp(
        'hp +1',
        'Your hit point maximum increases by 1, and it increases by 1 every time you gain a level.',
      ).effects,
    ).toEqual([{ kind: 'hpPerLevel', amount: 1 }]);
    expect(hp('hit points +5', 'Your hit point maximum increases by 5.').effects).toEqual([
      { kind: 'maxHpBonus', amount: 5 },
    ]);
    const mechanics = readMechanics({
      v: 1,
      effects: [
        ...hp('hp +2', 'Your hit point maximum increases by 2 for every ember knight level.')
          .effects,
        ...hp('hp +1', 'Your hit point maximum increases by 1 whenever you gain a level.').effects,
      ],
    });
    expect(mechanics.problems).toEqual([]);
  });

  it('keeps hit points whose words speak of levels in a way it does not read', () => {
    const kept = (prose: string) => read(mod('bonus', 'hp +1'), prose).kept;
    for (const prose of [
      'Your hit point maximum increases by 1 for every two levels you have in this class.',
      'Your hit point maximum increases by 1 per sorcerer level.',
      'Your hit point maximum increases by 1 for each of your levels.',
      'Your hit point maximum increases by 1 at 1st level, and by 1 at each level you gain after.',
      'Your hit point maximum increases by 1 for each level you have in the fighter class.',
    ]) {
      expect(kept(prose)).toEqual(['hp +1']);
    }
    expect(
      read(
        mod('bonus', 'hp +1'),
        'Your hit point maximum increases by 1 for each level of this class you have.',
      ).effects,
    ).toEqual([{ kind: 'maxHpBonus', amount: { f: 'classLevel' } }]);
    expect(
      read(mod('bonus', 'hp +3'), 'Starting at 3rd level, your hit point maximum increases by 3.')
        .effects,
    ).toEqual([{ kind: 'maxHpBonus', amount: 3 }]);
  });

  it('reads "whenever you gain a level" only for a feature that comes at level 1', () => {
    const prose =
      'Your hit point maximum increases by 1, and it increases by 1 again whenever you gain a level in this class.';
    const el = featureEl(mod('bonus', 'hp +1'));
    expect(readFeatureModifiers(el, prose, 1).effects).toEqual([
      { kind: 'maxHpBonus', amount: { f: 'classLevel' } },
    ]);
    expect(readFeatureModifiers(el, prose, 3)).toEqual({ effects: [], kept: ['hp +1'] });
    // A count of every level the class has is whole from any level.
    expect(
      readFeatureModifiers(
        el,
        'Your hit point maximum increases by 1 for every ember knight level you have.',
        6,
      ).effects,
    ).toEqual([{ kind: 'maxHpBonus', amount: { f: 'classLevel' } }]);
  });

  it('keeps hit points whose words give another number, more beside it, or none', () => {
    const kept = (prose: string) => read(mod('bonus', 'hp +1'), prose).kept;
    expect(
      kept(
        'Your hit point maximum increases by 3, and it increases by 1 whenever you gain a level.',
      ),
    ).toEqual(['hp +1']);
    expect(kept('Your hit point maximum increases by 1 + your Constitution modifier.')).toEqual([
      'hp +1',
    ]);
    expect(kept('Your hit point maximum increases by an amount equal to your level.')).toEqual([
      'hp +1',
    ]);
    expect(kept('You gain 1 temporary hit point.')).toEqual(['hp +1']);
  });
});

describe('applyFeatureModifiers', () => {
  it('drops what its words give of a kind that adds up, never a proficiency', () => {
    const feature: Record<string, unknown> = {};
    applyFeatureModifiers(
      feature,
      featureEl(mod('skill', 'stealth +%0') + mod('bonus', 'hp +1')),
      'You gain proficiency in Stealth. Your hit point maximum increases by 1 whenever you gain a level.',
    );
    expect(feature.castGuidance).toEqual({
      v: 1,
      effects: [
        { kind: 'skillProf', skill: 'Stealth', level: 1 },
        { kind: 'hpPerLevel', amount: 1 },
      ],
      drop: [{ kind: 'hpPerLevel' }, { kind: 'maxHpBonus' }],
    });
  });
});

describe('readFeatureTags', () => {
  const tags = (xml: string, prose: string) => readFeatureTags(featureEl(xml), prose);

  it('reads a saving throw and a skill its words give', () => {
    expect(
      tags(
        '<proficiency>Wisdom Saving Throws, Insight</proficiency>',
        'You gain proficiency in Wisdom saving throws and in the Insight skill.',
      ),
    ).toEqual({
      effects: [
        { kind: 'saveProf', ability: 'wis' },
        { kind: 'skillProf', skill: 'Insight', level: 1 },
      ],
      kept: [],
    });
    expect(
      tags(
        '<proficiency>Strength, Dexterity, Constitution, Intelligence, Wisdom, Charisma</proficiency>',
        'You gain proficiency in all saving throws.',
      ).effects,
    ).toHaveLength(6);
  });

  it('passes over a tag its words do not give, as one copied from another feature', () => {
    expect(
      tags('<proficiency>Dexterity, Stealth</proficiency>', 'You move without a sound.'),
    ).toEqual({ effects: [], kept: [] });
    expect(tags('<armor>Heavy Armor</armor>', 'You gain proficiency with medium armor.')).toEqual({
      effects: [],
      kept: [],
    });
  });

  it('does not take another word for an armor or weapon its words name', () => {
    expect(
      tags(
        '<weapons>Martial Weapons</weapons><armor>All Armor</armor>',
        'You gain proficiency in martial arts, which all creatures fear.',
      ),
    ).toEqual({ effects: [], kept: [] });
  });

  it('reads armor, weapons and tools by name, once each', () => {
    expect(
      tags(
        '<armor>Medium Armor, Shields</armor><weapons>Martial Weapons, Hand Crossbows</weapons><tools>Thieves’ Tools</tools><armor>Shields</armor>',
        "You gain proficiency with medium armor, shields, martial weapons, hand crossbows and thieves' tools.",
      ),
    ).toEqual({
      effects: [
        { kind: 'armorProf', name: 'medium armor' },
        { kind: 'armorProf', name: 'shields' },
        { kind: 'weaponProf', name: 'martial weapons' },
        { kind: 'weaponProf', name: 'hand crossbow' },
        { kind: 'toolProf', name: "thieves' tools" },
      ],
      kept: [],
    });
  });

  it('leaves a tool to pick to its words, and keeps what no effect names', () => {
    expect(
      tags(
        "<tools>Artisan's Tools</tools><weapons>Thrown Weapons</weapons>",
        "You gain proficiency with one type of artisan's tools and with thrown weapons.",
      ),
    ).toEqual({ effects: [], kept: ['weapons: Thrown Weapons'] });
  });
});

describe('applyFeatureTags', () => {
  it('adds each grant once beside what the modifiers gave, and drops nothing', () => {
    const feature: Record<string, unknown> = {};
    const prose = 'You gain proficiency in Stealth and with light armor.';
    const el = featureEl(
      `${mod('skill', 'stealth +%0')}<proficiency>Stealth</proficiency><armor>Light Armor</armor>`,
    );
    expect(applyFeatureModifiers(feature, el, prose)).toEqual([]);
    expect(applyFeatureTags(feature, el, prose)).toEqual([]);
    expect(feature.castGuidance).toEqual({
      v: 1,
      effects: [
        { kind: 'skillProf', skill: 'Stealth', level: 1 },
        { kind: 'armorProf', name: 'light armor' },
      ],
    });
  });
});

describe('addGuidance', () => {
  it('keeps what an entry holds, each kind dropped once', () => {
    const feature: Record<string, unknown> = {};
    addGuidance(feature, { effects: [{ kind: 'acBonus', amount: 1 }], drop: ['acBonus'] });
    dropOwnUses(feature);
    addGuidance(feature, { effects: [{ kind: 'acBonus', amount: 2 }], drop: ['acBonus'] });
    expect(feature.castGuidance).toEqual({
      v: 1,
      effects: [
        { kind: 'acBonus', amount: 1 },
        { kind: 'acBonus', amount: 2 },
      ],
      drop: [{ kind: 'acBonus' }, { kind: 'resource' }],
    });
  });
});

describe('modifiers on the sheet', () => {
  const opt = ' optional="YES"';
  const feature = (name: string, text: string, mods = '', attrs = '') =>
    `<feature${attrs}><name>${name}</name><text>${text}</text>${mods}</feature>`;
  const convert = (classXml: string) =>
    convertFc5Compendium(parseXml(`<compendium>${classXml}</compendium>`), {
      fileName: 'Ember Homebrew.xml',
    });

  it("counts a homebrew class's tags once each, beside what its words give", () => {
    const { json, report } = convert(`<class><name>Ember Knight</name><hd>10</hd>
      <autolevel level="1">
        ${feature('Swift Feet', 'Your speed increases by 10 feet.', mod('bonus', 'speed +10'))}
        ${feature('Holy Shield', 'You gain a +2 bonus to your AC.', mod('bonus', 'ac +2'))}
        ${feature('Quick Hands', 'You add your proficiency bonus to your initiative.', mod('bonus', 'initiative +%0'))}
        ${feature('Alert Mind', 'You gain a +1 bonus to initiative.', mod('bonus', 'initiative +1'))}
        ${feature('Mighty', 'Your Strength score increases by 2, to a maximum of 22.', mod('ability score', 'strength +2'))}
        ${feature('Bold', 'You are proficient in Persuasion.', mod('skill', 'persuasion +%0'))}
      </autolevel></class>`);
    const reg = normalizeDataset(new Map());
    mergeHomebrew(reg, new Map([['ember', json]]));
    const [cls] = (json.class ?? []) as Record<string, unknown>[];
    const doc = newCharacterDoc('e', 'E', 'v2.41.0');
    doc.abilities = {
      method: 'standard',
      base: { str: 20, dex: 14, con: 12, int: 10, wis: 10, cha: 8 },
    };
    doc.classes = [
      { ref: { name: String(cls?.name), source: String(cls?.source) }, levels: 1, hp: ['avg'] },
    ];
    const sheet = deriveSheet(doc, engineContextFor(reg));
    expect(sheet.speedWalk.value).toBe(40);
    // 10, Dexterity's 2, Holy Shield's 2.
    expect(sheet.ac.value).toBe(14);
    // Dexterity's 2, the proficiency bonus, and Alert Mind's 1, whose words the
    // prose scan reads too: its words and its tag are one bonus.
    expect(sheet.initiative.value).toBe(5);
    expect(sheet.abilities.str.value).toBe(22);
    // Its words say "proficient", so the skill's `+%0` is proficiency.
    expect(sheet.skills.Persuasion?.prof).toBe(1);
    expect(sheet.warnings).toEqual([]);
    const bold = (json.classFeature as Record<string, unknown>[]).find((f) => f.name === 'Bold');
    expect(bold?.castGuidance).toEqual({
      v: 1,
      effects: [{ kind: 'skillProf', skill: 'Persuasion', level: 1 }],
    });
    expect(JSON.stringify(report.notes)).not.toContain('persuasion +%0');
  });

  it("gives the sheet a homebrew feature's proficiency tags, and a level's hit points", () => {
    const { json, report } = convert(`<class><name>Ember Knight</name><hd>10</hd>
      <autolevel level="1">
        ${feature('Iron Will', 'You gain proficiency in Wisdom saving throws.', '<proficiency>Wisdom Saving Throws</proficiency>')}
        ${feature('Sharp Eyes', 'You gain expertise in Perception.', mod('skill', 'perception +%0'))}
        ${feature('Ember Plate', 'You gain proficiency with heavy armor and the smith’s tools.', "<armor>Heavy Armor</armor><tools>Smith's Tools</tools>")}
        ${feature('Ember Vigor', 'Your hit point maximum increases by 1, and it increases by 1 again whenever you gain a level in this class.', mod('bonus', 'hp +1'))}
      </autolevel></class>`);
    const reg = normalizeDataset(new Map());
    mergeHomebrew(reg, new Map([['ember', json]]));
    const [cls] = (json.class ?? []) as Record<string, unknown>[];
    const doc = newCharacterDoc('e', 'E', 'v2.41.0');
    doc.classes = [
      {
        ref: { name: String(cls?.name), source: String(cls?.source) },
        levels: 3,
        hp: ['avg', 'avg', 'avg'],
      },
    ];
    const ctx = engineContextFor(reg);
    const sheet = deriveSheet(doc, ctx);
    expect(sheet.saves.wis.prof).toBe(true);
    expect(sheet.skills.Perception?.prof).toBe(2);
    expect(sheet.armorProfs).toContain('heavy armor');
    expect(sheet.toolProfs).toContain("smith's tools");
    const vigor = (json.classFeature as Record<string, unknown>[]).find(
      (f) => f.name === 'Ember Vigor',
    );
    // Its words and its tag are one bonus: the tag's drops what the words give.
    expect(vigor?.castGuidance).toEqual({
      v: 1,
      effects: [{ kind: 'maxHpBonus', amount: { f: 'classLevel' } }],
      drop: [{ kind: 'maxHpBonus' }, { kind: 'hpPerLevel' }],
    });
    const without = (json.classFeature as Record<string, unknown>[]).filter(
      (f) => f.name !== 'Ember Vigor',
    );
    const bare = normalizeDataset(new Map());
    mergeHomebrew(bare, new Map([['ember', { ...json, classFeature: without }]]));
    // One a class level, three levels in, counted once.
    expect(sheet.maxHp.value - deriveSheet(doc, engineContextFor(bare)).maxHp.value).toBe(3);
    expect(sheet.warnings).toEqual([]);
    expect(report.notes.flatMap((n) => n.reasons)).toEqual([]);
  });

  it('keeps a later feature\'s "whenever you gain a level" hit points as text', () => {
    const { json, report } = convert(`<class><name>Ember Knight</name><hd>10</hd>
      <autolevel level="3">
        ${feature('Ember Vigor', 'Your hit point maximum increases by 1, and it increases by 1 again whenever you gain a level in this class.', mod('bonus', 'hp +1'))}
      </autolevel></class>`);
    const vigor = (json.classFeature as Record<string, unknown>[]).find(
      (f) => f.name === 'Ember Vigor',
    );
    expect(vigor?.level).toBe(3);
    expect(JSON.stringify(vigor?.castGuidance ?? {})).not.toContain('maxHpBonus');
    expect(JSON.stringify(report.notes)).toContain('Ember Vigor: hp +1');
  });

  it("leaves an official printing's tags to what its data gives", () => {
    const phb = (text: string) => `${text}\nSource: Player's Handbook p. 49`;
    const { json, report } = convert(`<class><name>Barbarian</name><hd>12</hd>
      <autolevel level="1">${feature('Rage', phb('You rage.'))}${feature('Unarmored Defense', phb('You defend.'))}</autolevel>
      <autolevel level="2">${feature('Reckless Attack', phb('You attack.'))}</autolevel>
      <autolevel level="5">${feature('Fast Movement', phb("Your speed increases by 10 feet while you aren't wearing heavy armor."), mod('bonus', 'speed +10'))}</autolevel>
    </class>`);
    const fast = (json.classFeature as Record<string, unknown>[]).find(
      (f) => f.name === 'Fast Movement',
    );
    expect(fast).toBeDefined();
    expect(fast).not.toHaveProperty('castGuidance');
    expect(JSON.stringify(report.notes)).not.toContain('speed +10');
    // A free rules text's Monk is the official one, which spreads its speed
    // across later features (Empowered Strikes' +5) its curated rows count.
    const srd = (text: string) => `${text}\nSource: System Reference Document 5.2.1 p. 49`;
    const monk = convert(`<class><name>Monk [5.5e]</name><hd>8</hd>
      <autolevel level="1">${feature('Martial Arts', srd('You strike.'))}</autolevel>
      <autolevel level="2">${feature('Unarmored Movement', srd("Your speed increases by 10 feet while you aren't wearing armor or wielding a Shield."), mod('bonus', 'speed +10'))}</autolevel>
      <autolevel level="6">${feature('Empowered Strikes', srd('Your strikes deal Force damage.'), mod('bonus', 'speed +5'))}</autolevel>
    </class>`);
    const monkFeatures = monk.json.classFeature as Record<string, unknown>[];
    expect(monkFeatures.map((f) => f.name)).toContain('Empowered Strikes');
    expect(monkFeatures.some((f) => 'castGuidance' in f)).toBe(false);
  });

  it("leaves an official printing's proficiency tags to what its data gives", () => {
    const phb = (text: string) => `${text}\nSource: Player's Handbook p. 49`;
    const { json, report } = convert(`<class><name>Barbarian</name><hd>12</hd>
      <autolevel level="1">${feature('Rage', phb('You rage.'))}${feature('Unarmored Defense', phb('You defend.'))}</autolevel>
      <autolevel level="2">${feature('Reckless Attack', phb('You gain proficiency in Wisdom saving throws and with heavy armor.'), '<proficiency>Wisdom</proficiency><armor>Heavy Armor</armor>')}</autolevel>
    </class>`);
    const reckless = (json.classFeature as Record<string, unknown>[]).find(
      (f) => f.name === 'Reckless Attack',
    );
    expect(reckless).toBeDefined();
    expect(reckless).not.toHaveProperty('castGuidance');
    expect(JSON.stringify(report.notes)).not.toContain('Heavy Armor');
  });

  it("reads a homebrew subclass's on an official class, never an official subclass's", () => {
    const phb = (text: string) => `${text}\nSource: Player's Handbook p. 54`;
    const dance = (text: string) => `${text}\nSource: The Griffon's Saddlebag: Book One p. 157`;
    const { json, report } = convert(`<class><name>Bard</name><hd>8</hd>
      <autolevel level="1">${feature('Bardic Inspiration', phb('You inspire.'))}${feature('Spellcasting', phb('You cast.'))}</autolevel>
      <autolevel level="2">${feature('Jack of All Trades', phb('You know a bit.'))}</autolevel>
      <autolevel level="3">
        ${feature('Bard College', phb('You choose a college.'))}
        ${feature('Bard College: College of Lore', phb('Lore.'), mod('bonus', 'initiative +1'), opt)}
        ${feature('Cutting Words (College of Lore)', phb('Your speed increases by 10 feet.'), mod('bonus', 'speed +10'), opt)}
        ${feature('Bard College: College of Dance', dance('Dance.'), mod('bonus', 'initiative +1'), opt)}
        ${feature('Fast Movement (College of Dance)', dance('Your walking speed increases by 10 feet, and you gain proficiency in Acrobatics.'), mod('bonus', 'speed +10') + mod('skill', 'acrobatics +%0'), opt)}
      </autolevel></class>`);
    const features = json.subclassFeature as Record<string, unknown>[];
    const of = (name: string) => features.find((f) => f.name === name);
    // Its words give the skill's proficiency, which counts once, so nothing of it is left out.
    expect(of('Fast Movement')?.castGuidance).toEqual({
      v: 1,
      effects: [
        { kind: 'speedBonus', amount: 10 },
        { kind: 'skillProf', skill: 'Acrobatics', level: 1 },
      ],
      drop: [{ kind: 'speedBonus' }],
    });
    expect(of('Cutting Words')).toBeDefined();
    expect(of('Cutting Words')).not.toHaveProperty('castGuidance');
    // The pick's own tags are its first feature's.
    expect(of('College of Dance')?.castGuidance).toEqual({
      v: 1,
      effects: [{ kind: 'initiativeBonus', amount: 1 }],
      drop: [{ kind: 'initiativeBonus' }],
    });
    expect(of('College of Lore')).toBeDefined();
    expect(of('College of Lore')).not.toHaveProperty('castGuidance');
    const reasons = (name: string) =>
      report.notes
        .filter((n) => n.kind === 'subclass' && n.name.includes(name))
        .flatMap((n) => n.reasons)
        .join(' ');
    expect(reasons('College of Dance')).not.toContain('acrobatics +%0');
    expect(reasons('College of Lore')).not.toContain('speed +10');
  });
});
