import { describe, expect, it } from 'vitest';
import { engineContextFor } from '../../data5e/engineAdapter';
import { mergeHomebrew, normalizeDataset } from '../../data5e/normalize';
import { deriveSheet } from '../../engine/derive';
import { multiclassRequirementText } from '../../engine/multiclass';
import { newCharacterDoc } from '../../engine/types';
import { parseXml } from '../xml';
import { convertClass } from './class';
import { isMulticlassNote, readEquipment, readMulticlass, readPrimaryAbility } from './classStart';
import { convertFc5Compendium, fc5Context } from './compendium';
import { readText } from './text';

/** A note's text as the converter reads it, `•` items a list as Fight Club writes them. */
const entries = (text: string) => readText([text]).entries;

describe('isMulticlassNote', () => {
  it('is a note on a later class, either edition', () => {
    expect(isMulticlassNote('Multiclass Ember Knight')).toBe(true);
    expect(isMulticlassNote('Becoming An Ember Knight As A Multiclass Character')).toBe(true);
    expect(isMulticlassNote('Starting Ember Knight')).toBe(false);
  });

  it('is a playtest note too', () => {
    expect(isMulticlassNote('Multiclassing And The Ember Knight')).toBe(true);
    expect(isMulticlassNote('Multiclassing Rules')).toBe(false);
  });
});

describe('readMulticlass', () => {
  const PHB = `If your group uses the optional rule on multiclassing, here's what you need to know.
Ability Score Minimum:
As a multiclass character, you must have at least the following ability score(s).
	• Strength 13, and
	• Charisma 13

Proficiencies Gained:
	• Armor: light armor, medium armor, shields
	• Weapons: simple weapons, martial weapons
	• Tools: none`;

  it('reads a minimum over two items and the proficiencies a later class gains', () => {
    expect(readMulticlass(entries(PHB))).toEqual({
      requirements: { str: 13, cha: 13 },
      armor: 'light armor, medium armor, shields',
      weapons: 'simple weapons, martial weapons',
      tools: 'none',
      unread: [],
    });
  });

  it('reads any one of several abilities', () => {
    const one = (line: string) =>
      readMulticlass(entries(`Ability Score Minimum:\n\t• ${line}`))?.requirements;
    expect(one('Strength 13 or Dexterity 13')).toEqual({ or: [{ str: 13 }, { dex: 13 }] });
    expect(one('Strength, Dexterity, or Constitution 13')).toEqual({
      or: [{ str: 13 }, { dex: 13 }, { con: 13 }],
    });
    expect(one('Dexterity 13 and Wisdom 13')).toEqual({ dex: 13, wis: 13 });
  });

  it('keeps a minimum of both kinds as unread', () => {
    expect(
      readMulticlass(
        entries('Ability Score Minimum:\n\t• Strength 13 and Charisma 13 or Wisdom 15'),
      ),
    ).toEqual({ unread: ['strength 13 and charisma 13 or wisdom 15'] });
  });

  it('reads a 2024 note, which names no minimum', () => {
    expect(
      readMulticlass(
        entries(`Core Ember Knight Traits:
	• Hit Point Die: D10 per Ember Knight level
	• Weapon Proficiencies: Martial weapons
	• Armor Training: Light and Medium armor and Shields`),
      ),
    ).toEqual({
      weapons: 'Martial weapons',
      armor: 'Light and Medium armor and Shields',
      unread: [],
    });
  });

  it('reads a minimum whose items mix and with or', () => {
    const note = readMulticlass(
      entries(
        'Ability Score Minimum:\n\t• Charisma 13, and\n\t• Strength 13, or\n\t• Dexterity 13',
      ),
    );
    expect(note).toEqual({ requirements: { cha: 13, or: [{ str: 13 }, { dex: 13 }] }, unread: [] });
    expect(multiclassRequirementText({ multiclassing: note })).toBe('CHA 13, and STR 13 or DEX 13');
  });

  it('reads each item as needed, an item with or as any one of its scores', () => {
    const two = (a: string, b: string) =>
      readMulticlass(entries(`Ability Score Minimum:\n\t• ${a}\n\t• ${b}`))?.requirements;
    expect(two('Strength or Dexterity 13', 'Constitution 13')).toEqual({
      con: 13,
      or: [{ str: 13 }, { dex: 13 }],
    });
    expect(two('Strength 13 or Dexterity 13', 'Intelligence 13 or Wisdom 13')).toEqual({
      or: [
        { str: 13, dex: 13 },
        { int: 13, wis: 13 },
      ],
    });
  });

  it('reads an and beside an or when each or shares one number', () => {
    const one = (line: string) =>
      readMulticlass(entries(`Ability Score Minimum:\n\t• ${line}`))?.requirements;
    expect(one('Strength or Dexterity 13 and Intelligence 13')).toEqual({
      int: 13,
      or: [{ str: 13 }, { dex: 13 }],
    });
    expect(one('Strength 13, and Dexterity 13 or Wisdom 13')).toEqual({
      str: 13,
      or: [{ dex: 13 }, { wis: 13 }],
    });
  });

  it('runs a line that opens with or on from the line before', () => {
    const lines = (...items: string[]) =>
      readMulticlass(entries(`Ability Score Minimum:\n${items.map((l) => `\t• ${l}`).join('\n')}`))
        ?.requirements;
    expect(lines('Strength 13', 'or Dexterity 13')).toEqual({ or: [{ str: 13 }, { dex: 13 }] });
    expect(lines('Strength 13,', 'or Dexterity 13')).toEqual({ or: [{ str: 13 }, { dex: 13 }] });
    expect(lines('Strength 13', 'or Dexterity 13', 'Wisdom 13', 'or Charisma 13')).toEqual({
      or: [
        { str: 13, dex: 13 },
        { wis: 13, cha: 13 },
      ],
    });
  });

  it('keeps an and whose number an or shares as unread', () => {
    expect(
      readMulticlass(
        entries('Ability Score Minimum:\n\t• Strength and Dexterity or Constitution 13'),
      ),
    ).toEqual({ unread: ['strength and dexterity or constitution 13'] });
  });

  it('keeps a line whose later sentence names another score as unread', () => {
    const line = 'Strength 13. You also need Dexterity 13 to take this class.';
    expect(readMulticlass(entries(`Ability Score Minimum:\n\t• ${line}`))).toEqual({
      unread: [line],
    });
  });

  it('keeps a minimum that names one ability twice as unread', () => {
    expect(
      readMulticlass(entries('Ability Score Minimum:\n\t• Strength 13 or Strength 15')),
    ).toEqual({ unread: ['strength 13 or strength 15'] });
    expect(
      readMulticlass(entries('Ability Score Minimum:\n\t• Strength 13\n\t• Strength 15')),
    ).toEqual({ unread: ['strength 13 strength 15'] });
  });

  it('reads the first sentence of a line that goes on', () => {
    expect(
      readMulticlass(
        entries(
          'Ability Score Minimum:\n\t• Dexterity 13 and Intelligence 13. You must also be 5th level and proficient in Arcana.',
        ),
      )?.requirements,
    ).toEqual({ dex: 13, int: 13 });
  });

  it('does not read a first sentence that names no score', () => {
    expect(
      readMulticlass(entries('Strength matters. You must be strong to take this class.')),
    ).toBe(undefined);
  });

  it('reads a minimum in a sentence', () => {
    expect(
      readMulticlass(
        entries(
          'To qualify for a new class, you must have at least a Strength score or Dexterity score of 13 and an Intelligence score of 13 to take a level in this class.',
        ),
      ),
    ).toEqual({ requirements: { int: 13, or: [{ str: 13 }, { dex: 13 }] }, unread: [] });
  });

  it('reads a minimum in the spellcasting ability as the class casts with it', () => {
    const text =
      'You must have a 13 in the spellcasting ability from your Ember Knight Spellcasting feature to take a level in this class.';
    expect(readMulticlass(entries(text), 'Intelligence')).toEqual({
      requirements: { int: 13 },
      unread: [],
    });
    expect(readMulticlass(entries(text))).toEqual({
      unread: ['a 13 in the spellcasting ability from your Ember Knight Spellcasting feature'],
    });
  });

  it('reads a sentence minimum of a score or higher', () => {
    expect(
      readMulticlass(
        entries('You must have a Wisdom score of 13 or higher to take a level in this class.'),
      )?.requirements,
    ).toEqual({ wis: 13 });
  });

  it('reports a sentence minimum it cannot read', () => {
    expect(
      readMulticlass(
        entries('You must have a strong will and keen senses to take a level in this class.'),
      ),
    ).toEqual({ unread: ['a strong will and keen senses'] });
  });

  it('leaves a sentence that leads in to a list to the list', () => {
    expect(
      readMulticlass(
        entries(
          'You must have 1 of the following ability score(s) to take a level in this class.\n\t• Strength 13, or\n\t• Dexterity 13',
        ),
      ),
    ).toEqual({ requirements: { or: [{ str: 13 }, { dex: 13 }] }, unread: [] });
  });

  it("reads a 2024 note's armor sentence", () => {
    expect(
      readMulticlass(
        entries(
          'When you gain your first Ember Knight level, you gain armor training with the following: Light Armor and Shields.',
        ),
      ),
    ).toEqual({ armor: 'Light Armor and Shields', unread: [] });
    expect(
      readMulticlass(
        entries(
          'When you gain your first Ember Knight level, you gain armor training with Light and Medium armor and Shields, but you do not gain Heavy armor training.',
        ),
      )?.armor,
    ).toBe('Light and Medium armor and Shields');
  });

  it('is undefined for a note of rules alone', () => {
    expect(
      readMulticlass(entries('When you gain a new level in a class, you get its features.')),
    ).toBe(undefined);
  });
});

describe('readPrimaryAbility', () => {
  const primary = (line: string) =>
    readPrimaryAbility(entries(`Core Ember Knight Traits:\n\t• Primary Ability: ${line}`));

  it('writes either of two abilities, or both, as XPHB does', () => {
    expect(primary('Strength or Dexterity')).toEqual([{ str: true }, { dex: true }]);
    expect(primary('Dexterity and Wisdom')).toEqual([{ dex: true, wis: true }]);
    expect(primary('Charisma')).toEqual([{ cha: true }]);
  });

  it("reads a playtest note's sentence", () => {
    const sentence = (text: string) => readPrimaryAbility(entries(text));
    expect(
      sentence(
        "To take a level in this class, you must have a score of at least 13 in the Ember Knight's primary abilities, Dexterity and Wisdom, to take a level in this class.",
      ),
    ).toEqual([{ dex: true, wis: true }]);
    expect(
      sentence(
        "You must have a score of at least 13 in the Ember Knight's primary ability, Strength, to take a level in this class.",
      ),
    ).toEqual([{ str: true }]);
  });

  it('is undefined for both kinds or anything else', () => {
    expect(primary('Strength and Dexterity or Wisdom')).toBeUndefined();
    expect(primary('Whichever suits you')).toBeUndefined();
  });
});

describe('readEquipment', () => {
  it('reads the list after its lead-in', () => {
    expect(
      readEquipment(
        entries(`You are proficient with the following items.
	• Armor: light armor

You begin play with the following equipment, in addition to any equipment provided by your background.
	• (a) a greataxe or (b) any martial melee weapon
	• An explorer's pack, and four javelins

If you forgo this starting equipment, roll for gold.`),
      ),
    ).toEqual([
      '(a) a greataxe or (b) any martial melee weapon',
      "An explorer's pack, and four javelins",
    ]);
  });
});

describe('a class with start notes', () => {
  const note = (name: string, text: string) =>
    `<feature optional="YES"><name>${name}</name><text>${text}</text></feature>`;
  const KNIGHT = `<class><name>Ember Knight</name><hd>10</hd>
    <proficiency>Strength, Constitution, Athletics, Intimidation, Perception</proficiency>
    <numSkills>2</numSkills><armor>Light Armor, Shields</armor><weapons>Simple Weapons</weapons>
    <wealth>5d4x10</wealth>
    <autolevel level="1">
      ${note('Starting Ember Knight', 'You begin play with the following equipment.\n\t• (a) a longsword or (b) two handaxes\n\t• A shield')}
      ${note('Multiclass Ember Knight', 'Ability Score Minimum:\n\t• Strength 13 or Constitution 13\nProficiencies Gained:\n\t• Armor: shields\n\t• Weapons: simple weapons\n\t• Skills: Choose one skill from the class skill list')}
      <feature><name>Ember Strike</name><text>x</text></feature>
    </autolevel></class>`;

  it('writes multiclassing and starting equipment, and reports nothing more', () => {
    const result = convertClass(parseXml(KNIGHT), fc5Context('ember_homebrew.xml'));
    if ('skip' in result) throw new Error(result.skip);
    expect(result.entity.multiclassing).toEqual({
      requirements: { or: [{ str: 13 }, { con: 13 }] },
      proficienciesGained: {
        armor: ['shield'],
        armorProficiencies: [{ shield: true }],
        weapons: ['simple'],
        skills: [{ choose: { from: ['athletics', 'intimidation', 'perception'], count: 1 } }],
      },
    });
    expect(result.entity.startingEquipment).toEqual({
      additionalFromBackground: true,
      default: ['(a) a longsword or (b) two handaxes', 'A shield'],
      goldAlternative: '{@dice 5d4 × 10|5d4 × 10|Starting Gold}',
    });
    expect(result.reasons).toEqual([]);
  });

  it('reports a skill line it cannot read', () => {
    const odd = KNIGHT.replace(
      'Choose one skill from the class skill list',
      'Whatever the GM says',
    );
    const result = convertClass(parseXml(odd), fc5Context('ember_homebrew.xml'));
    if ('skip' in result) throw new Error(result.skip);
    expect(result.reasons).toEqual(['its multiclass skills ("Whatever the GM says") are not read']);
  });

  it('reads a skill of your choice, a skill by name, and a choice from named skills', () => {
    const skillsOf = (line: string) => {
      const result = convertClass(
        parseXml(KNIGHT.replace('Choose one skill from the class skill list', line)),
        fc5Context('ember_homebrew.xml'),
      );
      if ('skip' in result) throw new Error(result.skip);
      const mc = result.entity.multiclassing as { proficienciesGained: { skills?: unknown } };
      return mc.proficienciesGained.skills;
    };
    expect(skillsOf('proficiency in one skill of your choice')).toEqual([{ any: 1 }]);
    expect(skillsOf('Survival')).toEqual([{ survival: true }]);
    expect(skillsOf('Choose 1 from Athletics or Stealth')).toEqual([
      { choose: { from: ['athletics', 'stealth'], count: 1 } },
    ]);
  });

  it('writes a 2024 class’s primary ability', () => {
    const result = convertClass(
      parseXml(
        KNIGHT.replace(
          'You begin play',
          'Core Ember Knight Traits:\n\t• Primary Ability: Strength or Constitution\nYou begin play',
        ),
      ),
      fc5Context('ember_homebrew.xml'),
    );
    if ('skip' in result) throw new Error(result.skip);
    expect(result.entity.primaryAbility).toEqual([{ str: true }, { con: true }]);
  });

  it("reads a minimum in the spellcasting ability as the class's, unless the class has you choose it", () => {
    const caster = (casting: string) =>
      KNIGHT.replace('<wealth>', '<spellAbility>Wisdom</spellAbility><wealth>')
        .replace(
          'Ability Score Minimum:\n\t• Strength 13 or Constitution 13',
          'You must have a 13 in the spellcasting ability from your Spellcasting feature to take a level in this class.',
        )
        .replace(
          '<feature><name>Ember Strike</name><text>x</text></feature>',
          `<feature><name>Spellcasting</name><text>${casting}</text></feature>`,
        )
        .replace('<autolevel level="1">', '<autolevel level="1"><slots>2,2</slots>');
    const read = (casting: string) => {
      const result = convertClass(parseXml(caster(casting)), fc5Context('ember_homebrew.xml'));
      if ('skip' in result) throw new Error(result.skip);
      return result;
    };
    const plain = read('Wisdom is your spellcasting ability for your ember knight spells.');
    expect(plain.entity.spellcastingAbility).toBe('wis');
    expect(plain.entity.multiclassing).toMatchObject({ requirements: { wis: 13 } });
    expect(plain.reasons.filter((r) => r.includes('multiclass'))).toEqual([]);
    const chosen = read(
      'When you gain this feature, choose which spellcasting ability you use: Intelligence, Wisdom, or Charisma.',
    );
    expect(chosen.entity.multiclassing).not.toHaveProperty('requirements');
    expect(chosen.reasons).toContain(
      'its multiclass minimum ("a 13 in the spellcasting ability from your Spellcasting feature") is not read',
    );
  });

  it('gives the sheet its minimum and a later class its proficiencies', () => {
    const ASH = `<class><name>Ash Sage</name><hd>6</hd><proficiency>Intelligence, Wisdom</proficiency>
      <autolevel level="1"><feature><name>Ash Lore</name><text>x</text></feature></autolevel></class>`;
    const { json } = convertFc5Compendium(parseXml(`<compendium>${ASH}${KNIGHT}</compendium>`), {
      fileName: 'ember_homebrew.xml',
    });
    const reg = normalizeDataset(new Map());
    mergeHomebrew(reg, new Map([['ember', json]]));
    const classes = (json.class ?? []) as Record<string, unknown>[];
    const knight = classes.find((c) => c.name === 'Ember Knight');
    expect(multiclassRequirementText(knight)).toBe('STR 13 or CON 13');
    const doc = newCharacterDoc('e', 'E', 'v2.41.0');
    doc.classes = classes.map((c) => ({
      ref: { name: String(c.name), source: String(c.source) },
      levels: 1,
      hp: ['avg' as const],
    }));
    const sheet = deriveSheet(doc, engineContextFor(reg));
    // The sage has no armor: the shield is the knight's, as a later class gains it.
    expect(sheet.armorProfs).toEqual(['shield']);
    expect(sheet.pending.map((p) => p.label)).toContain('Class skill proficiency');
  });
});
