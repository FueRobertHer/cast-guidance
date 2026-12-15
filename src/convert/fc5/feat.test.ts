import { describe, expect, it } from 'vitest';
import { engineContextFor } from '../../data5e/engineAdapter';
import { mergeHomebrew, normalizeDataset } from '../../data5e/normalize';
import { deriveSheet } from '../../engine/derive';
import { readMechanics } from '../../engine/effects/mechanics';
import { newCharacterDoc } from '../../engine/types';
import { parseXml } from '../xml';
import { convertFc5Compendium, fc5Context } from './compendium';
import type { Fc5Result } from './context';
import { convertFeat } from './feat';

const FILE = 'Ember Homebrew.xml';
const ctx = fc5Context(FILE);

const mod = (category: string, text: string) =>
  `<modifier category="${category}">${text}</modifier>`;

/** A feat converted alone: its entity and reasons. */
function feat(xml: string) {
  const result: Fc5Result = convertFeat(parseXml(xml), ctx);
  if ('skip' in result) throw new Error(result.skip);
  return result;
}

/** A character with only the file's feats, by name, at level 1 of no class. */
function sheetWith(xml: string, names: readonly string[], choices: Record<string, string[]> = {}) {
  const { json } = convertFc5Compendium(parseXml(`<compendium>${xml}</compendium>`), {
    fileName: FILE,
  });
  const reg = normalizeDataset(new Map());
  mergeHomebrew(reg, new Map([['ember', json]]));
  const feats = (json.feat ?? []) as Record<string, unknown>[];
  const doc = newCharacterDoc('e', 'E', 'v2.41.0');
  doc.abilities = {
    method: 'standard',
    base: { str: 10, dex: 14, con: 12, int: 10, wis: 12, cha: 10 },
  };
  doc.feats = names.map((name, i) => {
    const found = feats.find((f) => f.name === name);
    return { ref: { name, source: String(found?.source) }, instanceId: `f${i}` };
  });
  doc.choices = { ...choices };
  return { sheet: deriveSheet(doc, engineContextFor(reg)), feats };
}

/** A stored `castGuidance` the engine reads with no problem. */
function expectReadable(guidance: unknown): void {
  const read = readMechanics(guidance);
  expect(read.readable).toBe(true);
  expect(read.problems).toEqual([]);
}

describe("a feat's modifiers", () => {
  it('reads a bonus to initiative, and leaves out the one its words give', () => {
    const xml = `<feat><name>Ember Alert</name>
      <text>You gain a +5 bonus to initiative.</text>
      ${mod('bonus', 'initiative +5')}</feat>`;
    const { entity, reasons } = feat(xml);
    expect(entity.castGuidance).toEqual({
      v: 1,
      effects: [{ kind: 'initiativeBonus', amount: 5 }],
      drop: [{ kind: 'initiativeBonus' }],
    });
    expect(reasons).toEqual([]);
    expectReadable(entity.castGuidance);
    // Dexterity's 2 and the feat's 5, once: the words and the tag are one bonus.
    const { sheet } = sheetWith(xml, ['Ember Alert']);
    expect(sheet.initiative.value).toBe(7);
    expect(sheet.warnings).toEqual([]);
  });

  it('reads the proficiency bonus to initiative', () => {
    const { entity } = feat(`<feat><name>Origin: Ember Alert</name>
      <text>When you roll Initiative, you can add your Proficiency Bonus to the roll.</text>
      ${mod('bonus', 'initiative +%0')}</feat>`);
    expect(entity.category).toBe('O');
    expect(entity.castGuidance).toEqual({
      v: 1,
      effects: [{ kind: 'initiativeBonus', profBonus: true }],
      drop: [{ kind: 'initiativeBonus' }],
    });
    expectReadable(entity.castGuidance);
  });

  it('reads a passive Perception bonus once beside its words', () => {
    const xml = `<feat><name>Ember Watch</name>
      <text>You have a +5 bonus to your passive Wisdom (Perception) score.</text>
      ${mod('bonus', 'passive wisdom +5')}</feat>`;
    const { entity } = feat(xml);
    expect(entity.castGuidance).toEqual({
      v: 1,
      effects: [{ kind: 'passivePerceptionBonus', amount: 5 }],
      drop: [{ kind: 'passivePerceptionBonus' }],
    });
    expectReadable(entity.castGuidance);
    // 10, Wisdom's 1, and the feat's 5.
    expect(sheetWith(xml, ['Ember Watch']).sheet.passivePerception.value).toBe(16);
  });

  it('reads a speed bonus and a ranged attack bonus', () => {
    const xml = `<feat><name>Ember Stride</name>
      <text>Your speed increases by 10 feet. You gain a +1 bonus to ranged attacks.</text>
      ${mod('bonus', 'speed +10')}${mod('bonus', 'ranged attacks +1')}</feat>`;
    const { entity, reasons } = feat(xml);
    expect(entity.castGuidance).toEqual({
      v: 1,
      effects: [
        { kind: 'speedBonus', amount: 10 },
        { kind: 'attackBonus', attack: 'weapon', scope: 'ranged', amount: 1 },
      ],
      drop: [{ kind: 'speedBonus' }, { kind: 'attackBonus' }],
    });
    expect(reasons).toEqual([]);
    expectReadable(entity.castGuidance);
    expect(sheetWith(xml, ['Ember Stride']).sheet.speedWalk.value).toBe(40);
  });

  it('reads a hit point bonus its words give once, and keeps one they add to as text', () => {
    const { entity, reasons } = feat(`<feat><name>Ember Vigor</name>
      <text>Your hit point maximum increases by 5.</text>${mod('bonus', 'hp +5')}</feat>`);
    expect(entity.castGuidance).toEqual({
      v: 1,
      effects: [{ kind: 'maxHpBonus', amount: 5 }],
      drop: [{ kind: 'maxHpBonus' }, { kind: 'hpPerLevel' }],
    });
    expect(reasons).toEqual([]);
    expectReadable(entity.castGuidance);
    const boon = feat(`<feat><name>Ember Boon</name>
      <text>Your Hit Point maximum increases by 40. In addition, whenever you regain Hit Points, you can regain additional Hit Points equal to your Constitution modifier.</text>
      ${mod('bonus', 'hp +40')}</feat>`);
    expect(boon.entity.castGuidance).toBeUndefined();
    expect(boon.reasons).toEqual(['the modifier "hp +40" is kept as text']);
  });

  it('keeps a modifier no effect reads as text', () => {
    const { entity, reasons } = feat(`<feat><name>Ember Luck</name>
      <text>Fortune smiles.</text>${mod('bonus', 'luck +2')}</feat>`);
    expect(entity.castGuidance).toBeUndefined();
    expect(reasons).toEqual(['the modifier "luck +2" is kept as text']);
  });

  it('puts a score modifier in its ability block, never in its castGuidance', () => {
    const { entity, reasons } = feat(`<feat><name>Ember Mind (Charisma)</name>
      <text>Increase your Intelligence, Wisdom, or Charisma score by 1, to a maximum of 20.</text>
      ${mod('ability score', 'charisma +1')}</feat>`);
    expect(entity.ability).toEqual([{ choose: { from: ['int', 'wis', 'cha'] } }]);
    expect(entity.castGuidance).toBeUndefined();
    expect(reasons).toEqual([]);
  });

  it('reads a score Fight Club files as a bonus as the score', () => {
    const { entity, reasons } = feat(`<feat><name>Ember Adept (Charisma)</name>
      <text>Increase your Intelligence, Wisdom, or Charisma score by 1, to a maximum of 20.</text>
      ${mod('bonus', 'charisma +1')}</feat>`);
    expect(entity.ability).toEqual([{ choose: { from: ['int', 'wis', 'cha'] } }]);
    expect(entity.castGuidance).toBeUndefined();
    expect(reasons).toEqual([]);
  });

  it('keeps an ability score modifier it cannot read as text', () => {
    const { entity, reasons } = feat(`<feat><name>Ember Mind</name>
      <text>Think.</text>${mod('ability score', 'luck +1')}</feat>`);
    expect(entity.ability).toBeUndefined();
    expect(reasons).toEqual(['the modifier "luck +1" is kept as text']);
  });
});

describe("a feat's skill modifiers", () => {
  const text =
    'You gain proficiency in the Intimidation skill. If you are already proficient in the skill, you add double your proficiency bonus to checks you make with it.';

  it('gives expertise on the copy for one already proficient', () => {
    const xml = `<feat><name>Ember Menace (Proficient)</name><text>${text}</text>
      ${mod('skill', 'intimidation +%0')}</feat>`;
    const { entity, reasons } = feat(xml);
    expect(entity.skillProficiencies).toEqual([{ intimidation: true }]);
    expect(entity.expertise).toEqual([{ intimidation: true }]);
    expect(entity.castGuidance).toBeUndefined();
    expect(reasons).toEqual([]);
    expect(sheetWith(xml, ['Ember Menace (Proficient)']).sheet.skills.Intimidation?.prof).toBe(2);
  });

  it('reads "(Proficient in Nature)" and "(Expertise)" as the same mark', () => {
    const both = `<feat><name>Ember Beasts (Proficient in Nature)</name>
      <proficiency>Animal Handling</proficiency>
      <text>You become proficient in Animal Handling and Nature, and if you already are, you double your proficiency bonus in these skills.</text>
      ${mod('skills', 'nature+%0')}</feat>`;
    expect(feat(both).entity.expertise).toEqual([{ nature: true }]);
    expect(feat(both).entity.skillProficiencies).toEqual([{ 'animal handling': true }]);
    const expertise = `<feat><name>Ember Hands (Expertise)</name>
      <text>You gain proficiency in the Sleight of Hand skill. If you already have proficiency, you gain expertise instead.</text>
      ${mod('skill', 'sleight of hand +%0')}</feat>`;
    expect(feat(expertise).entity.expertise).toEqual([{ 'sleight of hand': true }]);
  });

  it('gives a proficiency once where its tag and its words give it too', () => {
    const { entity, reasons } = feat(`<feat><name>Ember Menace</name>
      <proficiency>Intimidation</proficiency><text>${text}</text>
      ${mod('skill', 'intimidation +%0')}</feat>`);
    expect(entity.skillProficiencies).toEqual([{ intimidation: true }]);
    expect(entity.expertise).toBeUndefined();
    expect(reasons).toEqual([]);
  });

  it('adds a proficiency only its tag gives', () => {
    const { entity } = feat(`<feat><name>Ember Voice</name>
      <text>You are proficient in a skill the bards teach, Persuasion.</text>
      ${mod('skill', 'persuasion +%0')}</feat>`);
    expect(entity.skillProficiencies).toEqual([{ persuasion: true }]);
    expect(entity.expertise).toBeUndefined();
  });

  it('leaves a choice its words give to the player', () => {
    const { entity } = feat(`<feat><name>Ember Nimble</name>
      <text>You gain proficiency in the Acrobatics or Athletics skill (your choice).</text>
      ${mod('skill', 'acrobatics +%0')}</feat>`);
    expect(entity.skillProficiencies).toEqual([{ choose: { from: ['acrobatics', 'athletics'] } }]);
  });

  it('keeps a skill tag its words do not explain as text', () => {
    const { entity, reasons } = feat(`<feat><name>Ember Trick</name>
      <text>You learn a trick.</text>${mod('skill', 'deception +%0')}${mod('skill', 'juggling +%0')}</feat>`);
    expect(entity.skillProficiencies).toBeUndefined();
    expect(reasons).toEqual([
      'the modifier "deception +%0" is kept as text',
      'the modifier "juggling +%0" is kept as text',
    ]);
  });
});

describe("a feat's saving throw proficiency", () => {
  it('reads "Charisma Saving Throws" whatever the words say', () => {
    const xml = `<feat><name>Ember Resolve (Charisma)</name>
      <proficiency>Charisma Saving Throws</proficiency>
      <text>Choose one ability score. You gain proficiency in saving throws using the chosen ability.</text>
      ${mod('ability score', 'charisma +1')}</feat>`;
    const { entity, reasons } = feat(xml);
    expect(entity.ability).toEqual([{ cha: 1 }]);
    expect(entity.castGuidance).toEqual({ v: 1, effects: [{ kind: 'saveProf', ability: 'cha' }] });
    expect(reasons).toEqual([]);
    expectReadable(entity.castGuidance);
    expect(sheetWith(xml, ['Ember Resolve (Charisma)']).sheet.saves.cha.prof).toBe(true);
  });

  it('reads a bare ability where the words give a saving throw proficiency', () => {
    const { entity, reasons } = feat(`<feat><name>Ember Resolve (Strength)</name>
      <proficiency>Strength</proficiency>
      <text>Saving Throw Proficiency. You gain saving throw proficiency with Strength.</text></feat>`);
    expect(entity.castGuidance).toEqual({ v: 1, effects: [{ kind: 'saveProf', ability: 'str' }] });
    expect(reasons).toEqual([]);
  });

  it('keeps a bare ability as text where the words give no saving throw', () => {
    const { entity, reasons } = feat(`<feat><name>Ember Brawn</name>
      <proficiency>Strength</proficiency><text>You grow strong.</text></feat>`);
    expect(entity.castGuidance).toBeUndefined();
    expect(reasons).toEqual(['proficiency in Strength is kept as text']);
  });

  it('gives a save and its other tags in one castGuidance', () => {
    const { entity } = feat(`<feat><name>Ember Guard</name>
      <proficiency>Wisdom Saving Throws</proficiency>
      <text>You gain proficiency in Wisdom saving throws, and your speed increases by 5 feet.</text>
      ${mod('bonus', 'speed +5')}</feat>`);
    expect(entity.castGuidance).toEqual({
      v: 1,
      effects: [
        { kind: 'saveProf', ability: 'wis' },
        { kind: 'speedBonus', amount: 5 },
      ],
      drop: [{ kind: 'speedBonus' }],
    });
    expectReadable(entity.castGuidance);
  });
});

describe("what a feat's words hold back from its tags", () => {
  it('keeps a bonus its words give only under a condition as text', () => {
    const twin = feat(`<feat><name>Ember Twin Blades</name>
      <text>You gain a +1 bonus to AC while you are wielding a separate melee weapon in each hand.</text>
      ${mod('bonus', 'ac +1')}</feat>`);
    expect(twin.entity.castGuidance).toBeUndefined();
    expect(twin.reasons).toEqual(['the modifier "ac +1" is kept as text']);
    const rage = feat(`<feat><name>Ember Fury</name>
      <text>While you are raging, your speed increases by 10 feet.</text>
      ${mod('bonus', 'speed +10')}</feat>`);
    expect(rage.entity.castGuidance).toBeUndefined();
    expect(rage.reasons).toEqual(['the modifier "speed +10" is kept as text']);
  });

  it('reads a bonus that a trigger, not a condition, introduces', () => {
    const { entity, reasons } = feat(`<feat><name>Ember Alert</name>
      <text>When you roll Initiative, you can add your Proficiency Bonus to the roll. If you are surprised, you still act.</text>
      ${mod('bonus', 'initiative +%0')}</feat>`);
    expect(entity.castGuidance).toEqual({
      v: 1,
      effects: [{ kind: 'initiativeBonus', profBonus: true }],
      drop: [{ kind: 'initiativeBonus' }],
    });
    expect(reasons).toEqual([]);
  });

  it('keeps hit points for levels gained after the feat as text', () => {
    const { entity, reasons } =
      feat(`<feat><name>Ember Hardy</name><prerequisite>Level 4+</prerequisite>
      <text>Your hit point maximum increases by 1 when you gain this feat. Whenever you gain a level thereafter, your hit point maximum increases by 1.</text>
      ${mod('bonus', 'hp +1')}</feat>`);
    expect(entity.castGuidance).toBeUndefined();
    expect(reasons).toEqual(['the modifier "hp +1" is kept as text']);
  });

  it('reads a skill tag beside "one skill of your choice" as the pick of it', () => {
    const { entity } = feat(`<feat><name>Ember Shade</name>
      <text>You gain proficiency in one skill of your choice. You have advantage on Stealth checks made in dim light.</text>
      ${mod('skill', 'stealth +%0')}</feat>`);
    expect(entity.skillProficiencies).toEqual([{ any: 1 }]);
  });

  it('reads "(Not Proficient)" as no mark', () => {
    const { entity } = feat(`<feat><name>Ember Menace (Not Proficient)</name>
      <text>You gain proficiency in the Intimidation skill. If you are already proficient in the skill, you add double your proficiency bonus to checks you make with it.</text>
      ${mod('skill', 'intimidation +%0')}</feat>`);
    expect(entity.expertise).toBeUndefined();
    expect(entity.skillProficiencies).toEqual([{ intimidation: true }]);
  });

  it('gives a save its tag and its modifier both name once', () => {
    const { entity } = feat(`<feat><name>Ember Will</name>
      <proficiency>Wisdom Saving Throws</proficiency>
      <text>You gain proficiency in Wisdom saving throws.</text>
      ${mod('saving throw', 'wisdom +%0')}</feat>`);
    expect(entity.castGuidance).toEqual({ v: 1, effects: [{ kind: 'saveProf', ability: 'wis' }] });
  });
});
