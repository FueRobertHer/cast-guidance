import { describe, expect, it } from 'vitest';
import { engineContextFor } from '../../data5e/engineAdapter';
import { mergeHomebrew, normalizeDataset } from '../../data5e/normalize';
import { deriveSheet } from '../../engine/derive';
import { readMechanics } from '../../engine/effects/mechanics';
import { type CharacterDoc, newCharacterDoc } from '../../engine/types';
import { parseXml } from '../xml';
import { convertFc5Compendium, fc5Context } from './compendium';
import type { Fc5Context, Fc5Result } from './context';
import {
  convertItem,
  itemAcBonus,
  itemDefenses,
  itemWeaponBonus,
  readDetail,
  readModifiers,
} from './item';

const ctx: Fc5Context = fc5Context('test.xml');

function done(result: Fc5Result) {
  if ('skip' in result) throw new Error(`skipped: ${result.skip}`);
  return result;
}

function item(body: string, context: Fc5Context = ctx) {
  return done(convertItem(parseXml(`<item>${body}</item>`), context));
}

function modifiers(...mods: string[]) {
  return readModifiers(parseXml(`<item>${mods.join('')}</item>`));
}

const bonus = (text: string) => `<modifier category="bonus">${text}</modifier>`;

const ALL_SKILLS = [
  'acrobatics',
  'animal handling',
  'arcana',
  'athletics',
  'deception',
  'history',
  'insight',
  'intimidation',
  'investigation',
  'medicine',
  'nature',
  'perception',
  'performance',
  'persuasion',
  'religion',
  'sleight of hand',
  'stealth',
  'survival',
];

describe('readDetail', () => {
  it('reads rarity and attunement by a class', () => {
    expect(readDetail('rare (requires attunement by a wizard)')).toEqual({
      rarity: 'rare',
      reqAttune: 'by a wizard',
    });
  });

  it('reads plain attunement and a two-word rarity in any case', () => {
    expect(readDetail('Very Rare (requires attunement)')).toEqual({
      rarity: 'very rare',
      reqAttune: true,
    });
  });

  it('reads a rarity alone, or nothing', () => {
    expect(readDetail('uncommon')).toEqual({ rarity: 'uncommon' });
    expect(readDetail('adventuring gear')).toEqual({});
  });
});

describe('readModifiers', () => {
  it('folds matching attack and damage bonuses into one weapon bonus', () => {
    expect(modifiers(bonus('melee attacks +1'), bonus('melee damage +1'))).toEqual({
      fields: { bonusWeapon: '+1' },
      reasons: [],
    });
    expect(modifiers(bonus('weapon attack +2'), bonus('weapon damage +2')).fields).toEqual({
      bonusWeapon: '+2',
    });
  });

  it('keeps a damage bonus alone off the attack roll', () => {
    expect(modifiers(bonus('ranged damage +2')).fields).toEqual({ bonusWeaponDamage: '+2' });
  });

  it('keeps attack and damage apart when they differ', () => {
    expect(modifiers(bonus('melee attacks +1'), bonus('melee damage +2')).fields).toEqual({
      bonusWeaponAttack: '+1',
      bonusWeaponDamage: '+2',
    });
  });

  it('reads the other named bonuses, signed', () => {
    expect(
      modifiers(
        bonus('ac +1'),
        bonus('saving throws +1'),
        bonus('spell attack +2'),
        bonus('spell dc +2'),
        bonus('proficiency bonus + 1'),
      ).fields,
    ).toEqual({
      bonusAc: '+1',
      bonusSavingThrow: '+1',
      bonusSpellAttack: '+2',
      bonusSpellSaveDc: '+2',
      bonusProficiencyBonus: '+1',
    });
    expect(modifiers(bonus('Armor Class -1')).fields).toEqual({ bonusAc: '-1' });
  });

  it('treats a modifier with no category as a bonus', () => {
    expect(modifiers('<modifier>ac +2</modifier>').fields).toEqual({ bonusAc: '+2' });
  });

  it('adds ability score modifiers up', () => {
    const result = modifiers(
      '<modifier category="ability score">Strength +2</modifier>',
      '<modifier category="ability score">con +1</modifier>',
      '<modifier category="ability score">Strength -1</modifier>',
    );
    // The 5etools `ability` field stays; the sheet reads the guidance.
    expect(result).toEqual({
      fields: {
        ability: { str: 1, con: 1 },
        castGuidance: {
          v: 1,
          effects: [
            { kind: 'abilityBonus', ability: 'str', amount: 1 },
            { kind: 'abilityBonus', ability: 'con', amount: 1 },
          ],
        },
      },
      reasons: [],
    });
  });

  it('reads the same bonus on every skill as a bonus to ability checks', () => {
    const result = modifiers(
      ...ALL_SKILLS.map((s) => `<modifier category="skill">${s} +1</modifier>`),
    );
    expect(result).toEqual({
      fields: {
        bonusAbilityCheck: '+1',
        castGuidance: { v: 1, effects: [{ kind: 'checkBonus', every: true, amount: 1 }] },
      },
      reasons: [],
    });
  });

  it('gives bonuses to some skills as checks to those skills, a group to each amount', () => {
    const result = modifiers(
      '<modifier category="skill">Stealth +2</modifier>',
      '<modifier category="skill">Arcana +1</modifier>',
      '<modifier category="skills">sleight of hand +2</modifier>',
    );
    expect(result).toEqual({
      fields: {
        castGuidance: {
          v: 1,
          effects: [
            { kind: 'checkBonus', skills: ['Stealth', 'Sleight of Hand'], amount: 2 },
            { kind: 'checkBonus', skills: ['Arcana'], amount: 1 },
          ],
        },
      },
      reasons: [],
    });
  });

  it('keeps what it cannot read as text', () => {
    expect(
      modifiers(
        bonus('advantage on stealth'),
        bonus('luck +2'),
        '<modifier category="ability score">Luck +1</modifier>',
      ).reasons,
    ).toEqual([
      'the modifier "advantage on stealth" is kept as text',
      'the bonus "luck +2" is kept as text',
      'the bonus "Luck +1" is kept as text',
    ]);
  });

  it('reads a speed bonus as a change to the walking speed', () => {
    // The 5etools `modifySpeed` stays; the sheet reads the guidance.
    expect(modifiers(bonus('speed + 10')).fields).toEqual({
      modifySpeed: { bonus: { walk: 10 } },
      castGuidance: { v: 1, effects: [{ kind: 'speedBonus', amount: 10 }] },
    });
    expect(modifiers(bonus('Speed -5')).fields).toEqual({
      modifySpeed: { bonus: { walk: -5 } },
      castGuidance: { v: 1, effects: [{ kind: 'speedBonus', amount: -5 }] },
    });
  });
});

describe('itemDefenses', () => {
  it('reads a sentence that says it holds while you wear or hold the item', () => {
    expect(itemDefenses('You have resistance to cold damage while you wear this armor.')).toEqual({
      resist: ['cold'],
    });
    expect(itemDefenses('While wearing the armor, you are immune to slashing damage.')).toEqual({
      immune: ['slashing'],
    });
    expect(
      itemDefenses('In addition, while you hold the sword, you have resistance to fire damage.'),
    ).toEqual({ resist: ['fire'] });
    expect(
      itemDefenses(
        'You are immune to necrotic and cold damage and vulnerable to fire and radiant damage while you wear this armor.',
      ),
    ).toEqual({ immune: ['necrotic', 'cold'], vulnerable: ['fire', 'radiant'] });
  });

  it('reads nothing a condition or choice before a colon sets terms for', () => {
    expect(
      itemDefenses(
        'When you attune to this armor, choose one of the following: while you wear this armor, you have resistance to fire damage.',
      ),
    ).toEqual({});
  });

  it('reads every clause of a sentence that holds while you wear it', () => {
    expect(
      itemDefenses(
        'While wearing this armor, you gain a +1 bonus to AC, you have advantage on saving throws against the breath weapons of dragons, and you have resistance to fire damage.',
      ),
    ).toEqual({ resist: ['fire'] });
    expect(
      itemDefenses(
        'While wearing this armor, you have a +1 bonus to Armor Class, and you have resistance to the following damage types: necrotic, poison, and psychic.',
      ),
    ).toEqual({ resist: ['necrotic', 'poison', 'psychic'] });
    expect(
      itemDefenses(
        'While you wear it, you have Immunity to the Poisoned condition and Poison damage.',
      ),
    ).toEqual({ immune: ['poison'], conditionImmune: ['poisoned'] });
    expect(
      itemDefenses(
        'While you hold the sword, you are immune to being charmed, and you have resistance to psychic damage.',
      ),
    ).toEqual({ resist: ['psychic'], conditionImmune: ['charmed'] });
  });

  it('reads the sentence right after a lead-in that holds while you wear it', () => {
    expect(
      itemDefenses(
        'While you wear this armor, you gain the following benefits: You have resistance to psychic damage.',
      ),
    ).toEqual({ resist: ['psychic'] });
  });

  it("reads the item's own name, a tattoo on your skin, and a clause beside one that is no defense", () => {
    expect(
      itemDefenses(
        "While attuned to Kyrzin's ooze, you have resistance to poison and acid damage, and you're immune to the poisoned condition.",
        "Kyrzin's Ooze",
      ),
    ).toEqual({ resist: ['poison', 'acid'], conditionImmune: ['poisoned'] });
    expect(
      itemDefenses('You are immune to cold damage while holding Matalotok.', 'Matalotok'),
    ).toEqual({
      immune: ['cold'],
    });
    expect(
      itemDefenses('While the tattoo is on your skin, you have resistance to acid damage.'),
    ).toEqual({ resist: ['acid'] });
    expect(
      itemDefenses(
        'While wearing this armor, you gain a +3 bonus to AC, you are immune to fire damage, and you can understand and speak Primordial.',
      ),
    ).toEqual({ immune: ['fire'] });
    expect(
      itemDefenses(
        'Additionally, while you are attuned to the egg, you gain resistance to poison damage.',
      ),
    ).toEqual({ resist: ['poison'] });
    // A word that makes any clause pass makes the whole sentence pass.
    expect(
      itemDefenses(
        'While wearing this armor, you have resistance to fire damage, and you lose it when you remove the armor.',
      ),
    ).toEqual({});
  });

  it('leaves a defense that lasts a while, hangs on a choice or another condition', () => {
    for (const text of [
      'You have resistance to fire damage.',
      'As an action, you gain one of the following benefits of your choice for 1 hour: You have resistance to fire damage.',
      'When you drink this potion, you gain resistance to fire damage for 1 hour.',
      'While wearing this armor, you have resistance to one of the following damage types: fire, cold, or acid.',
      'While wearing this armor, you have resistance to piercing damage from nonmagical weapons.',
      'While wearing the stormgirdle in its dormant state, you have resistance to lightning damage.',
      'While semi-incorporeal, you have resistance to bludgeoning, piercing, and slashing damage.',
      'You and your allies are immune to the frightened condition while within 20 feet of it.',
    ]) {
      expect(itemDefenses(text), text).toEqual({});
    }
  });
});

describe('convertItem', () => {
  it('fills its defenses and speed from its text and modifiers', () => {
    const result = item(`
      <name>Glacier Plate</name>
      <type>HA</type>
      <magic>YES</magic>
      <detail>rare (requires attunement)</detail>
      <ac>18</ac>
      ${bonus('speed +5')}
      <text>You have resistance to cold damage while you wear this armor.</text>
    `);
    expect(result.entity).toMatchObject({
      resist: ['cold'],
      modifySpeed: { bonus: { walk: 5 } },
    });
    expect(result.reasons).toEqual([]);
  });

  it('reads a bonus to AC the text gives while you wear the item', () => {
    expect(
      itemAcBonus(
        'While wearing these bracers, you gain a +2 bonus to AC if you are wearing no armor and using no shield.',
      ),
    ).toBe('+2');
    expect(
      itemAcBonus(
        'You have a +2 bonus to AC while wearing these bracers, if you do not wear armor or use a shield at the same time.',
      ),
    ).toBe('+2');
    expect(
      itemAcBonus(
        'While wearing this armor, you gain a +3 bonus to AC, you are immune to fire damage, and you can understand and speak Primordial.',
      ),
    ).toBe('+3');
    expect(
      itemAcBonus(
        'While wearing this armor, you gain a +1 bonus to AC and to saving throws against spells and other magical effects.',
      ),
    ).toBe('+1');
    // Terms of its own, a while, someone else, or no "while you wear it".
    for (const text of [
      'You gain a +2 bonus to AC against ranged attacks while you wield this shield.',
      'You gain a +1 bonus to AC for every two allies within 5 feet of you while you wield this shield.',
      'While wearing this armor, you gain a +1 bonus to AC until the start of your next turn.',
      'While holding this horn, you and all affected creatures gain a +1 bonus to AC.',
      'You gain a +1 bonus to AC.',
    ]) {
      expect(itemAcBonus(text)).toBeUndefined();
    }
  });

  it('reads a weapon bonus the text states for good, and none in a list or for a while', () => {
    expect(
      itemWeaponBonus('You gain a +1 bonus to attack and damage rolls made with this war pick.'),
    ).toBe('+1');
    expect(
      itemWeaponBonus(
        'In addition, you gain a +1 bonus to attack and damage rolls made using the weapon.',
      ),
    ).toBe('+1');
    expect(
      itemWeaponBonus(
        'This staff can be wielded as a magic quarterstaff that grants a +2 bonus to attack and damage rolls made with it.',
      ),
    ).toBe('+2');
    for (const text of [
      'Dormant State:\n• You gain a +1 bonus to attack and damage rolls made with this magic weapon.',
      'Until the end of your turn, you gain a +2 bonus to attack and damage rolls made with this weapon.',
      'You gain a +2 bonus to attack and damage rolls made with this weapon for 1 minute.',
      'Only the one chosen gains a +2 bonus to attack and damage rolls made with this magic weapon.',
      '8 | You gain a +3 bonus to attack and damage rolls made with this weapon',
    ]) {
      expect(itemWeaponBonus(text)).toBeUndefined();
    }
    const pick = (modifier: string) =>
      item(
        `<name>Pick</name><type>M</type><dmg1>1d8</dmg1><dmgType>P</dmgType><text>You gain a +1 bonus to attack and damage rolls made with this war pick.</text>${modifier}`,
      ).entity;
    expect(pick('').bonusWeapon).toBe('+1');
    // A modifier says what the file means, even when it says less than the text.
    expect(pick('<modifier category="bonus">melee attacks +2</modifier>')).toMatchObject({
      bonusWeaponAttack: '+2',
    });
    expect(
      pick('<modifier category="bonus">melee attacks +2</modifier>').bonusWeapon,
    ).toBeUndefined();
  });

  it('keeps the bonus to AC a modifier gives over the one its text states', () => {
    const ward = (modifier: string) =>
      item(
        `<name>Ward</name><type>W</type><text>While wearing these bracers, you gain a +2 bonus to AC.</text>${modifier}`,
      ).entity.bonusAc;
    expect(ward('')).toBe('+2');
    expect(ward('<modifier category="bonus">ac +1</modifier>')).toBe('+1');
    // A list is for one of the item's states, which the official data leaves to the reader.
    const jewel = item(
      `<name>Jewel</name><type>W</type><dmg1>1d4</dmg1><text>In its Dormant State, the jewel has the following properties:</text><text>• You gain a +1 bonus to AC while wearing the jewel.</text><text>• You gain a +1 bonus to attack and damage rolls made with this magic weapon.</text>`,
    ).entity;
    expect(jewel.bonusAc).toBeUndefined();
    expect(jewel.bonusWeapon).toBeUndefined();
  });

  it("reads what an attuned item's text states for good, and nothing a choice offers", () => {
    const attuned = (text: string, detail = 'rare (requires attunement)') =>
      item(`<name>Ember Cloak</name><type>W</type><detail>${detail}</detail>${text}`).entity;
    expect(
      attuned(
        '<text>While wearing this cloak, you gain the following benefits:</text><text>• You have resistance to poison damage.</text><text>• You have a climbing speed.</text>',
      ).resist,
    ).toEqual(['poison']);
    expect(attuned('<text>You have resistance against lightning damage.</text>').resist).toEqual([
      'lightning',
    ]);
    expect(
      attuned(
        '<text>When you attune to this cloak, choose one of the following:</text><text>• You have resistance to fire damage.</text><text>• You have resistance to cold damage.</text>',
      ).resist,
    ).toBeUndefined();
    // Without attunement nothing says when a bare sentence holds.
    expect(
      attuned('<text>You have resistance to fire damage.</text>', 'rare').resist,
    ).toBeUndefined();
  });

  it('converts a magic melee weapon', () => {
    const result = item(`
      <name>Cinder Axe</name>
      <type>M</type>
      <magic>YES</magic>
      <detail>uncommon</detail>
      <weight>4</weight>
      <value>15</value>
      <property>V,M,F</property>
      <dmg1>1d8</dmg1>
      <dmg2>1d10</dmg2>
      <dmgType>S</dmgType>
      ${bonus('melee attacks +1')}
      ${bonus('melee damage +1')}
      <text>A blackened axe that never cools.</text>
      <text>Sap (Mastery): A struck foe falters.</text>
    `);
    expect(result.kind).toBe('item');
    expect(result.edition).toBe('2014');
    expect(result.reasons).toEqual([]);
    expect(result.entity).toEqual({
      name: 'Cinder Axe',
      source: 'FCTest',
      type: 'M',
      rarity: 'uncommon',
      weight: 4,
      value: 1500,
      dmg1: '1d8',
      dmg2: '1d10',
      dmgType: 'S',
      property: ['V', 'F'],
      weaponCategory: 'martial',
      mastery: ['Sap|XPHB'],
      bonusWeapon: '+1',
      entries: [
        'A blackened axe that never cools.',
        { type: 'entries', name: 'Sap (Mastery)', entries: ['A struck foe falters.'] },
      ],
    });
  });

  it('converts a simple ranged weapon with its range', () => {
    const result = item(`
      <name>Reed Bow</name><type>R</type><property>A, 2H</property>
      <dmg1>1 d6</dmg1><dmgType>P</dmgType><range>80 / 320</range>
    `);
    expect(result.entity).toEqual({
      name: 'Reed Bow',
      source: 'FCTest',
      type: 'R',
      rarity: 'none',
      dmg1: '1d6',
      dmgType: 'P',
      property: ['A', '2H'],
      weaponCategory: 'simple',
      range: '80/320',
    });
  });

  it('ignores a range that is not two numbers', () => {
    expect(item('<name>Reed Bow</name><type>R</type><range>touch</range>').entity.range).toBe(
      undefined,
    );
  });

  it('maps the damage codes 5etools spells differently', () => {
    const dmg = (code: string) =>
      item(`<name>Odd Blade</name><type>M</type><dmg1>1d4</dmg1><dmgType>${code}</dmgType>`).entity
        .dmgType;
    expect(dmg('FC')).toBe('O');
    expect(dmg('ps')).toBe('I');
    expect(dmg('PY')).toBe('Y');
    expect(dmg('R')).toBe('R');
  });

  it('leaves out a damage type with no damage dice', () => {
    expect(item('<name>Odd Blade</name><type>M</type><dmgType>S</dmgType>').entity.dmgType).toBe(
      undefined,
    );
  });

  it('reports unknown weapon properties', () => {
    const result = item('<name>Odd Blade</name><type>M</type><property>F,ZZ,Q</property>');
    expect(result.entity.property).toEqual(['F']);
    expect(result.reasons).toEqual(['unknown weapon properties ZZ, Q']);
  });

  it('converts gold-piece values to copper, fractions kept', () => {
    expect(item('<name>Pebble</name><type>A</type><value>0.02</value>').entity.value).toBe(2);
    expect(item('<name>Grit</name><type>A</type><value>0.002</value>').entity.value).toBe(0.2);
    expect(item('<name>Grit</name><type>A</type><value>0</value>').entity.value).toBeUndefined();
  });

  it('converts armor', () => {
    const result = item(`
      <name>Slag Plate</name><type>HA</type><ac>18</ac><strength>15</strength>
      <stealth>YES</stealth><weight>60</weight>
    `);
    expect(result.entity).toEqual({
      name: 'Slag Plate',
      source: 'FCTest',
      type: 'HA',
      rarity: 'none',
      weight: 60,
      ac: 18,
      strength: '15',
      stealth: true,
    });
  });

  describe('types', () => {
    it('marks a W item wondrous, with no type', () => {
      const result = item(
        '<name>Lantern of Ash</name><type>W</type><detail>rare (requires attunement by a wizard)</detail>',
      );
      expect(result.entity.type).toBeUndefined();
      expect(result.entity.wondrous).toBe(true);
      expect(result.entity.rarity).toBe('rare');
      expect(result.entity.reqAttune).toBe('by a wizard');
    });

    it('gives a magic item with no rarity word an unknown rarity', () => {
      expect(item('<name>Lantern of Ash</name><type>W</type>').entity.rarity).toBe(
        'unknown (magic)',
      );
    });

    it('ignores a rarity word on mundane gear', () => {
      const result = item('<name>Rope Coil</name><type>G</type><detail>common</detail>');
      expect(result.entity.type).toBe('G');
      expect(result.entity.rarity).toBe('none');
    });

    it('counts attunement as magic', () => {
      const result = item(
        '<name>Rope Coil</name><type>G</type><detail>common (requires attunement)</detail>',
      );
      expect(result.entity.rarity).toBe('common');
      expect(result.entity.reqAttune).toBe(true);
    });

    it('reads the gear kind from the detail', () => {
      const kind = (detail: string, type = 'G') =>
        item(`<name>Kit</name><type>${type}</type><detail>${detail}</detail>`).entity.type;
      expect(kind("artisan's tools")).toBe('AT');
      expect(kind('musical instrument')).toBe('INS');
      expect(kind('gaming set')).toBe('GS');
      expect(kind('holy symbol')).toBe('SCF');
      expect(kind('mount')).toBe('MNT');
      expect(kind('vehicle (water)')).toBe('SHP');
      expect(kind('vehicle (air)')).toBe('AIR');
      expect(kind('vehicle (land)')).toBe('VEH');
      expect(kind('tools')).toBe('T');
      expect(kind('gaming set', '')).toBe('GS');
    });

    it('gives an untyped item with no gear kind no type', () => {
      expect(item('<name>Kit</name>').entity.type).toBeUndefined();
    });

    it('keeps a plain spellcasting focus out of the magic items', () => {
      const result = item('<name>Ash Wand</name><type>WD</type><detail>arcane focus</detail>');
      expect(result.entity.type).toBe('WD');
      expect(result.entity.rarity).toBe('none');
    });

    it('reads a ring as magic', () => {
      const result = item('<name>Ember Ring</name><type>RG</type><detail>uncommon</detail>');
      expect(result.entity.type).toBe('RG');
      expect(result.entity.rarity).toBe('uncommon');
    });

    it('reads a staff with no weapon traits as a focus you can wield as a quarterstaff', () => {
      // As the official data gives every staff, the Player's Handbook focus among them.
      const quarterstaff = {
        staff: true,
        dmg1: '1d6',
        dmg2: '1d8',
        dmgType: 'B',
        property: ['V'],
        weaponCategory: 'simple',
      };
      const result = item('<name>Ash Staff</name><type>ST</type>');
      expect(result.entity).toMatchObject({ type: 'SCF', ...quarterstaff });
      expect(result.entity.mastery).toBeUndefined();
      // A 2024 staff is a Quarterstaff, mastery and all.
      expect(item('<name>Ash Staff [2024]</name><type>ST</type>').entity).toMatchObject({
        type: 'M',
        ...quarterstaff,
        mastery: ['Topple|XPHB'],
      });
    });

    it('reads a versatile staff as a quarterstaff', () => {
      const result = item(
        '<name>Ash Staff</name><type>ST</type><property>V</property><magic>YES</magic><detail>rare</detail>',
      );
      expect(result.entity).toMatchObject({
        type: 'M',
        staff: true,
        dmg1: '1d6',
        dmg2: '1d8',
        dmgType: 'B',
        property: ['V'],
        weaponCategory: 'simple',
        rarity: 'rare',
      });
    });

    it('keeps a staff with its own dice', () => {
      const result = item(
        '<name>Ash Staff</name><type>ST</type><dmg1>1d4</dmg1><dmgType>FC</dmgType>',
      );
      expect(result.entity).toMatchObject({ type: 'M', dmg1: '1d4', dmgType: 'O' });
      expect(result.entity.dmg2).toBeUndefined();
    });

    it('reads currency', () => {
      expect(item('<name>Ash Coin</name><type>$</type>').entity.type).toBe('$C');
    });

    it('files a poison as gear', () => {
      const result = item('<name>Ash Venom</name><type>P</type><detail>poison (injury)</detail>');
      expect(result.entity).toMatchObject({
        type: 'G',
        poison: true,
        poisonTypes: ['injury'],
        rarity: 'none',
      });
    });

    it('keeps a potion a magic potion', () => {
      const result = item('<name>Ember Draught</name><type>P</type><detail>uncommon</detail>');
      expect(result.entity.type).toBe('P');
      expect(result.entity.poison).toBeUndefined();
      expect(result.entity.rarity).toBe('uncommon');
    });

    it('reports an unknown type code', () => {
      const result = item('<name>Odd Thing</name><type>XQ</type>');
      expect(result.entity.type).toBeUndefined();
      expect(result.reasons).toEqual(['its type "XQ" is not one this app knows']);
    });
  });

  it('reads mastery only on weapons', () => {
    const text = '<text>Sap (Mastery): A struck foe falters.</text>';
    expect(item(`<name>Cudgel</name><type>M</type>${text}`).entity.mastery).toEqual(['Sap|XPHB']);
    expect(item(`<name>Charm</name><type>W</type>${text}`).entity.mastery).toBeUndefined();
  });

  it('reads the edition from a name marker or a Source line', () => {
    const marked = item('<name>Cinder Axe [2024]</name><type>M</type>');
    expect(marked.name).toBe('Cinder Axe');
    expect(marked.edition).toBe('2024');
    expect(marked.entity.edition).toBe('one');

    const sourced = item(
      '<name>Cinder Axe</name><type>M</type><text>Hot.</text><text>Source: Homebrew Codex (2024)</text>',
    );
    expect(sourced.edition).toBe('2024');
    expect(sourced.entity.source).toBe('FCHomebrewCodex2024');
    expect(sourced.entity.entries).toEqual(['Hot.']);
  });

  it('falls back to the file edition', () => {
    expect(item('<name>Rope Coil</name>', fc5Context('test_5.5e.xml')).edition).toBe('2024');
  });

  it('leaves entries out when there is no text', () => {
    expect('entries' in item('<name>Rope Coil</name><type>G</type>').entity).toBe(false);
  });

  it('carries modifier reasons into the result', () => {
    const result = item(`<name>Ember Ring</name><type>RG</type>${bonus('luck +2')}`);
    expect(result.reasons).toEqual(['the bonus "luck +2" is kept as text']);
  });

  it('skips an entry with no name', () => {
    expect(convertItem(parseXml('<item><type>G</type></item>'), ctx)).toEqual({
      skip: 'it has no name',
    });
  });
});

describe('what an item gives only under terms', () => {
  it('reads no defense or AC bonus a condition opens or a terms clause precedes', () => {
    for (const text of [
      'While raging, you have resistance to fire damage while you wear this armor.',
      'If the wand has at least 1 charge remaining, you have resistance to necrotic damage while you hold it.',
      'While you wear this armor and you are raging, you have resistance to fire damage.',
      'While wearing this armor, you can use a bonus action to speak its command word, and you have resistance to fire damage.',
    ]) {
      expect(itemDefenses(text), text).toEqual({});
    }
    for (const text of [
      'While raging, you gain a +1 bonus to AC while you wear this armor.',
      'Once per day, you gain a +2 bonus to AC while wearing this armor.',
      'While enlarged, your size becomes Large, and you gain a +1 bonus to AC while you wield the shield.',
      'While you wear this armor and you are bloodied, you gain a +2 bonus to AC.',
      'While wearing this armor, you gain a +1 bonus to AC and to saving throws while you are raging.',
      'While wearing this ring, you gain a +1 bonus to AC and saving throws against undead.',
      'While wearing this item, you gain a +2 bonus to AC if you wear no armor and are using a shield.',
      'While wearing this cloak, you gain a +1 bonus to AC and saving throws in dim light or darkness.',
      'While wearing this cap underwater, you gain a +1 bonus to AC.',
      'While you hold this shield aloft, you gain a +2 bonus to AC.',
    ]) {
      expect(itemAcBonus(text), text).toBeUndefined();
    }
    // The Blackstaff's list of what else the bonus is to.
    expect(
      itemAcBonus(
        'While holding it, you gain a +2 bonus to Armor Class, saving throws, and spell attack rolls.',
      ),
    ).toBe('+2');
    // A clause after the bonus with no hold over it leaves the bonus as it is.
    expect(
      itemAcBonus(
        'While wearing this armor, you gain a +3 bonus to AC, you are immune to fire damage, and you can understand and speak Primordial.',
      ),
    ).toBe('+3');
    expect(
      itemAcBonus(
        "While wearing these bracers, you gain a +2 bonus to AC if you aren't wearing armor or using a shield.",
      ),
    ).toBe('+2');
  });

  it('reads no weapon bonus with terms after it, or after a sentence that sets them', () => {
    for (const text of [
      'You gain a +1 bonus to attack and damage rolls made with it against undead.',
      'You gain a +2 bonus to attack and damage rolls made with it while raging.',
      'You gain a +2 bonus to attack and damage rolls made with this weapon, but only against undead.',
      'You gain a +1 bonus to attack and damage rolls made with this weapon, once per day.',
      "When you speak this sword's command word, flames erupt from the blade. You gain a +2 bonus to attack and damage rolls made with this magic weapon.",
      "You can use a bonus action to speak this magic sword's command word, causing flames to erupt from the blade. You gain a +2 bonus to attack and damage rolls made with this weapon.",
    ]) {
      expect(itemWeaponBonus(text), text).toBeUndefined();
    }
    for (const text of [
      'You gain a +2 bonus to attack and damage rolls made with this sword, and it deals an extra 2d6 damage on a hit.',
      // The terms in a later clause are that clause's.
      'You gain a +2 bonus to attack and damage rolls made with this magic weapon, and you ignore the normal penalties on ranged weapon attacks while using this weapon underwater.',
      'You gain a +2 bonus to attack and damage rolls made with this bow, and you suffer no disadvantage when attacking at long range.',
    ]) {
      expect(itemWeaponBonus(text), text).toBe('+2');
    }
  });

  it("reads no bonus from a part for one of the item's states, or from a bullet line", () => {
    const weapon = (...text: string[]) =>
      item(
        `<name>Wrath Blade</name><type>M</type><magic>YES</magic><dmg1>1d8</dmg1><dmgType>S</dmgType>${text.map((t) => `<text>${t}</text>`).join('')}`,
      ).entity;
    expect(
      weapon(
        'This weapon awakens as its wielder grows.',
        'Stirring (Rare): You gain a +1 bonus to attack and damage rolls made with this magic weapon.',
      ).bonusWeapon,
    ).toBeUndefined();
    const jewel = weapon(
      'In its Dormant State, the jewel has the following properties:',
      '•You gain a +1 bonus to AC while wearing the jewel.',
      '•You gain a +1 bonus to attack and damage rolls made with this magic weapon.',
    );
    expect([jewel.bonusAc, jewel.bonusWeapon]).toEqual([undefined, undefined]);
    // A state's label on a line of its own, as the 5.5e file writes Dragon's Wrath weapons.
    expect(
      weapon(
        'This weapon is decorated with dragon heads.',
        'Slumbering (Uncommon):',
        'Whenever you roll a 20 on your attack roll with this weapon, each creature of your choice within 5 feet of the target takes 5 damage.',
        'Stirring (Rare):',
        'The Stirring weapon has the Slumbering property. In addition, you gain a +1 bonus to attack and damage rolls made using the weapon.',
      ).bonusWeapon,
    ).toBeUndefined();
  });

  it("reads no defense an attuned item's text gives under a heading or a lead-in with terms", () => {
    const cloak = (text: string) =>
      item(
        `<name>Storm Cloak</name><type>W</type><detail>rare (requires attunement)</detail><text>${text}</text>`,
      ).entity;
    const scion = cloak(
      'You gain resistance to lightning damage.\nTATTOOED\nThe distance you can teleport increases to 30 feet.\nSCARIFIED\nYou gain immunity to lightning damage.',
    );
    expect([scion.resist, scion.immune]).toEqual([['lightning'], undefined]);
    expect(
      cloak(
        'As an action, you can turn into mist for 1 minute. While in this form:\nYou have resistance to fire damage.',
      ).resist,
    ).toBeUndefined();
  });

  it("keeps a staff's own rolls that match the quarterstaff dice, and drops a bonus the text applies from the report", () => {
    const staff = item(
      '<name>Ember Staff</name><type>ST</type><magic>YES</magic><text>The staff has charges.</text><roll description="Regain Charges">1d6+4</roll><roll description="Fire Damage">1d8</roll>',
    );
    expect(JSON.stringify(staff.entity.entries)).toContain('Fire Damage {@damage 1d8}');
    const bracers = item(
      '<name>Guard Bracers</name><type>W</type><magic>YES</magic><attunement>Requires Attunement</attunement><modifier category="bonus">unarmored armor class +2</modifier><text>While wearing these bracers, you gain a +2 bonus to AC if you are wearing no armor and using no shield.</text>',
    );
    // The modifier's terms are the sheet's now: a bonus held while no armor is worn,
    // not the plain bonus its text states without them.
    expect(bracers.entity.bonusAc).toBeUndefined();
    expect(bracers.entity.castGuidance).toEqual({
      v: 1,
      effects: [{ kind: 'acBonus', amount: 2, while: 'noArmor' }],
    });
    expect(bracers.reasons).toEqual([]);
  });

  it('reads the defenses a named part gives after a held lead-in that ends a paragraph', () => {
    const rod = item(
      '<name>Rod of Embers</name><type>RD</type><detail>very rare (requires attunement)</detail><text>This rod can be used as an arcane focus. While holding this rod, you gain the following benefits:</text><text>Ember Resistance:</text><text>You have resistance to fire and necrotic damage.</text>',
    ).entity;
    expect(rod.resist).toEqual(['fire', 'necrotic']);
  });
});

describe('weapon category inference', () => {
  const category = (body: string) => item(body).entity.weaponCategory;

  it('infers martial for standard martial weapons when property M is omitted', () => {
    for (const [name, type, prop, detail] of [
      ['Acheron Blade Double-Bladed Scimitar', 'M', 'S,2H', 'rare (requires attunement)'],
      ['Silvered Morningstar', 'M', '', ''],
      ['Acheron Blade Longsword', 'M', 'V', 'rare (requires attunement)'],
      ['Acheron Blade Greatsword', 'M', 'H,2H', 'rare (requires attunement)'],
      ['Acheron Blade Rapier', 'M', 'F', 'rare (requires attunement)'],
      ['Acheron Blade Scimitar', 'M', 'F,L', 'rare (requires attunement)'],
      ['Silvered Flail', 'M', '', ''],
      ['Silvered War Pick', 'M', '', ''],
      ['Oversized Longbow', 'R', 'A,H,2H', ''],
      ['Ruinous Flail', 'M', '', 'rare (requires attunement)'],
      ['Stonemaker War Pick', 'M', '', 'very rare (requires attunement)'],
      ['Pistol', 'R', 'A,LD', ''],
      ['Musket', 'R', 'A,LD,2H', ''],
    ] as const) {
      expect(
        category(
          `<name>${name}</name><type>${type}</type><property>${prop}</property><detail>${detail}</detail><dmg1>1d8</dmg1><dmgType>P</dmgType>`,
        ),
        name,
      ).toBe('martial');
    }
  });

  it('infers martial from detail naming a martial weapon or category', () => {
    expect(
      category(
        '<name>Dawnbringer</name><type>M</type><detail>longsword, legendary (requires attunement)</detail><dmg1>1d8</dmg1><dmgType>S</dmgType>',
      ),
    ).toBe('martial');
    expect(
      category(
        '<name>Obsidian Edge</name><type>M</type><detail>martial weapon, rare</detail><dmg1>1d8</dmg1><dmgType>S</dmgType>',
      ),
    ).toBe('martial');
  });

  it('keeps simple weapons and compound names ending in a simple weapon as simple', () => {
    for (const [name, type, prop, detail] of [
      ['Dagger', 'M', 'F,L,T', ''],
      ['Quarterstaff', 'M', 'V', ''],
      ['Light Hammer', 'M', 'L,T', ''],
      ['Shortbow', 'R', 'A,2H', ''],
      ['Light Crossbow', 'R', 'A,LD,2H', ''],
      ['Mawling Maul Light Hammer (uncommon)', 'M', 'L,T', 'uncommon'],
      ['Mawling Maul Light Hammer (Rare)', 'M', 'L,T', 'rare'],
      ['Maul-Bane Club', 'M', 'L', 'simple weapon, uncommon'],
      ['Ash Staff of the Whip', 'ST', '', 'rare'],
    ] as const) {
      expect(
        category(
          `<name>${name}</name><type>${type}</type><property>${prop}</property><detail>${detail}</detail><dmg1>1d4</dmg1><dmgType>B</dmgType>`,
        ),
        name,
      ).toBe('simple');
    }
  });
});

describe('modifiers the sheet reads', () => {
  const mod = (category: string, text: string) =>
    `<modifier category="${category}">${text}</modifier>`;
  const guidance = (entity: Record<string, unknown>) =>
    (entity.castGuidance as { effects?: Record<string, unknown>[] } | undefined)?.effects ?? [];
  const readWith = (tags: string, prose: string, name = 'Charm') =>
    readModifiers(parseXml(`<item>${tags}</item>`), { prose, said: prose, name });
  const everySkill = (amount: number) =>
    ALL_SKILLS.map((s) => mod('skill', `${s} +${amount}`)).join('');
  const SAVES = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];

  /** An attuned item worn by a third level character, as the sheet derives it. */
  function worn(
    itemXml: string,
    setup: (doc: CharacterDoc, armor: { name: string; source: string }) => void = () => undefined,
  ) {
    const { json } = convertFc5Compendium(
      parseXml(`<compendium>
        <class><name>Ember Knight</name><hd>10</hd><autolevel level="1">
          <feature><name>Stand</name><text>You stand.</text></feature></autolevel></class>
        ${itemXml}
        <item><name>Ember Mail</name><type>LA</type><ac>11</ac><weight>10</weight></item></compendium>`),
      { fileName: 'Ember Homebrew.xml' },
    );
    const reg = normalizeDataset(new Map());
    mergeHomebrew(reg, new Map([['ember', json]]));
    const [cls] = (json.class ?? []) as Record<string, unknown>[];
    const [entry] = (json.item ?? []) as Record<string, unknown>[];
    const mail = ((json.item ?? []) as Record<string, unknown>[]).find(
      (i) => i.name === 'Ember Mail',
    );
    const doc = newCharacterDoc('e', 'E', 'v2.41.0');
    doc.abilities = {
      method: 'standard',
      base: { str: 14, dex: 14, con: 12, int: 10, wis: 10, cha: 8 },
    };
    doc.classes = [
      { ref: { name: String(cls?.name), source: String(cls?.source) }, levels: 3, hp: ['avg'] },
    ];
    doc.equipment = [
      {
        id: 'w',
        ref: { name: String(entry?.name), source: String(entry?.source) },
        qty: 1,
        equipped: true,
        attuned: true,
      },
    ];
    setup(doc, { name: 'Ember Mail', source: String(mail?.source) });
    const sheet = deriveSheet(doc, engineContextFor(reg));
    return { sheet, entry: entry ?? {}, guidance: guidance(entry ?? {}) };
  }
  const wondrous = (name: string, mods: string, text = '') =>
    `<item><name>${name}</name><type>W</type><magic>YES</magic><detail>rare (requires attunement)</detail>${mods}<text>${text || 'Held.'}</text></item>`;
  const plain = () => worn(wondrous('Plain Charm', '')).sheet;

  it('writes guidance the engine reads with no problem', () => {
    const { entry } = worn(
      wondrous(
        'Everything Charm',
        [
          mod('ability score', 'strength +2'),
          bonus('wisdom save +1'),
          bonus('hp +1'),
          bonus('initiative +1'),
          bonus('speed +10'),
          mod('skill', 'performance +2'),
          mod('skill', 'history +%0'),
        ].join(''),
        "Your Strength score increases by 2. Your hit point maximum increases by 1 for every level you've attained. You gain proficiency in the History skill.",
      ),
    );
    const read = readMechanics(entry.castGuidance);
    expect(read.problems).toEqual([]);
    expect(read.readable).toBe(true);
    expect(read.effects).toHaveLength(guidance(entry).length);
    expect(guidance(entry)).toHaveLength(7);
  });

  describe('per ability saving throws', () => {
    it('reads one ability as a bonus to that save, with either suffix', () => {
      for (const [tags, ability, amount] of [
        [bonus('wisdom save +1'), 'wis', 1],
        [bonus('Wisdom Saving Throw +1'), 'wis', 1],
        [mod('saving throw', 'constitution save -1'), 'con', -1],
        [mod('bonus', 'DEX saves +2'), 'dex', 2],
      ] as const) {
        expect(modifiers(tags).fields).toEqual({
          castGuidance: { v: 1, effects: [{ kind: 'saveBonus', abilities: [ability], amount }] },
        });
      }
    });

    it('counts a bonus the file says twice once', () => {
      const result = modifiers(
        bonus('intelligence save +1'),
        bonus('intelligence saving throw +1'),
      );
      expect(guidance(result.fields)).toEqual([
        { kind: 'saveBonus', abilities: ['int'], amount: 1 },
      ]);
      expect(result.reasons).toEqual([]);
    });

    it('groups abilities by amount, in the order the sheet lists them', () => {
      const result = modifiers(
        bonus('charisma save +2'),
        bonus('strength save +1'),
        bonus('wisdom save +2'),
      );
      expect(guidance(result.fields)).toEqual([
        { kind: 'saveBonus', abilities: ['str'], amount: 1 },
        { kind: 'saveBonus', abilities: ['wis', 'cha'], amount: 2 },
      ]);
      expect(result.fields).not.toHaveProperty('bonusSavingThrow');
    });

    it('writes one bonus to every save as the field the engine reads for them all', () => {
      expect(modifiers(...SAVES.map((a) => bonus(`${a} save +1`)))).toEqual({
        fields: { bonusSavingThrow: '+1' },
        reasons: [],
      });
      const twice = modifiers(
        ...SAVES.flatMap((a) => [bonus(`${a} save +2`), bonus(`${a} saving throw +2`)]),
      );
      expect(twice.fields).toEqual({ bonusSavingThrow: '+2' });
      // Five of six is not all of them.
      expect(
        modifiers(...SAVES.slice(1).map((a) => bonus(`${a} save +1`))).fields,
      ).not.toHaveProperty('bonusSavingThrow');
    });

    it('adds to a bonus to every save the file gave, and drops a total of nothing', () => {
      expect(
        modifiers(bonus('saving throws +1'), ...SAVES.map((a) => bonus(`${a} save +1`))).fields,
      ).toEqual({ bonusSavingThrow: '+2' });
      expect(
        modifiers(bonus('saving throws +1'), ...SAVES.map((a) => bonus(`${a} save -1`))).fields,
      ).toEqual({});
      // The field gives all six; the guidance gives its one on top, never in its place.
      const both = modifiers(bonus('saving throws +1'), bonus('wisdom save +1')).fields;
      expect(both.bonusSavingThrow).toBe('+1');
      expect(guidance(both)).toEqual([{ kind: 'saveBonus', abilities: ['wis'], amount: 1 }]);
    });

    it('adds the right bonus to the right saves on the sheet', () => {
      const none = plain();
      const one = worn(wondrous('Warding Charm', bonus('wisdom save +2'))).sheet;
      expect(one.saves.wis.total.value).toBe(none.saves.wis.total.value + 2);
      expect(one.saves.str.total.value).toBe(none.saves.str.total.value);
      expect(one.saves.cha.total.value).toBe(none.saves.cha.total.value);
      const all = worn(wondrous('Whole Charm', SAVES.map((a) => bonus(`${a} save +1`)).join('')));
      // Once as the item's field, not again as guidance.
      expect(all.guidance).toEqual([]);
      expect(all.entry.bonusSavingThrow).toBe('+1');
      expect(all.sheet.saves.wis.total.value).toBe(none.saves.wis.total.value + 1);
      expect(all.sheet.saves.str.total.value).toBe(none.saves.str.total.value + 1);
    });
  });

  describe('hit points a level', () => {
    const lionheart =
      "While attuned to this armor, your hit point maximum increases by 1 for every level you've attained.";

    it('reads hp +N as hit points a level when the words say so', () => {
      for (const prose of [
        lionheart,
        'Your hit point maximum increases by 1 for each level you have.',
        'Your hit point maximum increases by 1 per level.',
        'Your hit point maximum is increased by 1 for every character level.',
      ]) {
        const result = readWith(bonus('hp +1'), prose);
        expect(guidance(result.fields)).toEqual([{ kind: 'hpPerLevel', amount: 1 }]);
        expect(result.reasons).toEqual([]);
      }
      expect(
        guidance(
          readWith(
            bonus('hp +2'),
            'Your hit point maximum increases by 2 for every level you have attained.',
          ).fields,
        ),
      ).toEqual([{ kind: 'hpPerLevel', amount: 2 }]);
    });

    it('keeps hp +N as text when the words do not say a level, or say another amount', () => {
      for (const [text, prose] of [
        ['hp +1', 'Your hit point maximum increases by 10 while you are attuned to this ring.'],
        ['hp +3', lionheart],
        ['hp +1', ''],
        ['hp +1', 'You regain 1 hit point at the start of each level of the dungeon.'],
      ] as const) {
        const result = readWith(bonus(text), prose);
        expect(result.fields).toEqual({});
        expect(result.reasons).toEqual([`the bonus "${text}" is kept as text`]);
      }
      // With no words given at all, it is ambiguous too.
      expect(modifiers(bonus('hp +1')).reasons).toEqual(['the bonus "hp +1" is kept as text']);
    });

    it('adds the hit points to the maximum on the sheet, a level at a time', () => {
      const { sheet } = worn(wondrous('Lionheart Plate', bonus('hp +1'), lionheart));
      // Three levels, so three more hit points.
      expect(sheet.maxHp.value - plain().maxHp.value).toBe(3);
      expect(sheet.warnings).toEqual([]);
    });
  });

  describe('bonus to initiative', () => {
    it('reads initiative +N as the engine reads it', () => {
      expect(guidance(modifiers(bonus('initiative +2')).fields)).toEqual([
        { kind: 'initiativeBonus', amount: 2 },
      ]);
      expect(guidance(modifiers(bonus('Initiative -1')).fields)).toEqual([
        { kind: 'initiativeBonus', amount: -1 },
      ]);
    });

    it('adds it to the sheet', () => {
      const some = worn(wondrous('Quick Charm', bonus('initiative +2'))).sheet;
      expect(some.initiative.value - plain().initiative.value).toBe(2);
    });

    it('counts it once beside the same bonus to every check, which already reaches initiative', () => {
      const luck = readWith(bonus('initiative +1') + everySkill(1), '');
      expect(guidance(luck.fields)).toEqual([{ kind: 'checkBonus', every: true, amount: 1 }]);
      expect(luck.reasons).toEqual([]);
      const none = plain();
      const stone = worn(
        wondrous('Stone of Good Luck', bonus('initiative +1') + everySkill(1)),
      ).sheet;
      expect(stone.initiative.value - none.initiative.value).toBe(1);
      expect(stone.skills.Stealth?.total.value).toBe((none.skills.Stealth?.total.value ?? 0) + 1);
    });

    it('keeps it as text when it differs from the bonus to every check', () => {
      const odd = readWith(bonus('initiative +2') + everySkill(1), '');
      expect(guidance(odd.fields)).toEqual([{ kind: 'checkBonus', every: true, amount: 1 }]);
      expect(odd.reasons).toEqual(['the bonus "initiative +2" is kept as text']);
    });

    it('adds it beside a bonus to some skills', () => {
      const result = modifiers(bonus('initiative +1'), mod('skill', 'arcana +1'));
      expect(guidance(result.fields)).toEqual([
        { kind: 'initiativeBonus', amount: 1 },
        { kind: 'checkBonus', skills: ['Arcana'], amount: 1 },
      ]);
    });

    it('keeps it as text when the words put terms on it beyond wearing the item', () => {
      const withWords = (prose: string) => readWith(bonus('initiative +1'), prose);
      expect(
        withWords(
          'While riding a mount and wearing these spurs, you have a +1 bonus to initiative rolls.',
        ).reasons,
      ).toEqual(['the bonus "initiative +1" is kept as text']);
      expect(withWords('You gain a +1 bonus to initiative for 1 minute.').fields).toEqual({});
      // Being able to act is no term for a bonus to the roll that starts a fight.
      for (const prose of [
        "The shield grants a +1 bonus to initiative if the bearer isn't incapacitated.",
        "The armor grants you a +1 bonus to initiative as long as you aren't incapacitated.",
        'You have a +1 bonus to initiative while holding this shield.',
        'The ghost takes its turn on your initiative count.',
        '',
      ]) {
        const result = withWords(prose);
        expect(guidance(result.fields)).toEqual([{ kind: 'initiativeBonus', amount: 1 }]);
        expect(result.reasons).toEqual([]);
      }
    });
  });

  describe('ability scores', () => {
    it('keeps the 5etools field and gives the sheet the score bonus', () => {
      const result = modifiers('<modifier category="ability score">Constitution +2</modifier>');
      expect(result.fields).toEqual({
        ability: { con: 2 },
        castGuidance: { v: 1, effects: [{ kind: 'abilityBonus', ability: 'con', amount: 2 }] },
      });
    });

    it('reads a maximum the words state above 20, and no hit point maximum', () => {
      const tag = '<modifier category="ability score">strength +2</modifier>';
      // What the words say besides the change is what these cases are about.
      const says = 'Your Strength score increases by 2. ';
      const effects = (prose: string) => guidance(readWith(tag, says + prose).fields);
      expect(effects('It goes to a maximum of 22.')).toEqual([
        { kind: 'abilityBonus', ability: 'str', amount: 2, max: 22 },
      ]);
      expect(effects('Your maximum for it is 24.')).toEqual([
        { kind: 'abilityBonus', ability: 'str', amount: 2, max: 24 },
      ]);
      for (const prose of [
        'Your hit point maximum increases by 24.',
        'It goes to a maximum of 20.',
        'It goes to a maximum of 31.',
        '',
      ]) {
        expect(effects(prose)).toEqual([{ kind: 'abilityBonus', ability: 'str', amount: 2 }]);
      }
    });

    it('keeps a tag as text when the words give no change to the score', () => {
      const tag = '<modifier category="ability score">intelligence +1</modifier>';
      for (const prose of [
        // A bonus to the checks of a score is not the score (Ioun Stone of Supreme Intellect).
        'You gain a +1 bonus to Intelligence checks while this faceted sphere orbits your head.',
        // Words that never name the score at all (a chalk stick with a stray tag).
        'The user spends ten minutes chalking the desired area to be affected.',
        // A score that is set, not raised.
        'Your Intelligence score is 19 while you wear this headband.',
        // A choice, which is the player's pick and no tag's.
        'Your Intelligence or Wisdom score increases by 1, your choice.',
        'Your Intelligence or Wisdom score increases by 1.',
      ]) {
        const result = readWith(tag, prose);
        expect(result.reasons).toEqual(['the bonus "intelligence +1" is kept as text']);
        expect(guidance(result.fields)).toEqual([]);
        // The 5etools field stays for the files that compare with it.
        expect(result.fields.ability).toEqual({ int: 1 });
      }
    });

    it('reads a change to a score in any of the ways the words say it', () => {
      const tag = '<modifier category="ability score">wisdom +2</modifier>';
      for (const prose of [
        'Your Wisdom score increases by 2, to a maximum of 20.',
        'While wearing the cloak, your wisdom increases by 2.',
        'Your Wisdom score is increased by 2 while you are attuned.',
        'You have advantage on Strength or Dexterity saves. Your Wisdom score increases by 2.',
      ]) {
        expect(guidance(readWith(tag, prose).fields)).toHaveLength(1);
      }
      // A decrease is a negative bonus, and a tag beside no words is the file's own word.
      expect(
        guidance(
          readWith(
            '<modifier category="ability score">charisma -2</modifier>',
            'Your Charisma score decreases by 2 while you wear it.',
          ).fields,
        ),
      ).toEqual([{ kind: 'abilityBonus', ability: 'cha', amount: -2 }]);
      expect(
        guidance(modifiers('<modifier category="ability score">wisdom +2</modifier>').fields),
      ).toHaveLength(1);
    });

    it('raises the usual maximum with the score when the words say so', () => {
      const tag = '<modifier category="ability score">wisdom +2</modifier>';
      expect(
        guidance(
          readWith(tag, 'Your Wisdom score increases by 2, as does your maximum for that score.')
            .fields,
        ),
      ).toEqual([{ kind: 'abilityBonus', ability: 'wis', amount: 2, max: 22 }]);
    });

    it('sums an ability the file names twice and skips a total of nothing', () => {
      expect(
        guidance(
          modifiers(
            '<modifier category="ability score">Strength +2</modifier>',
            '<modifier category="ability score">Strength -1</modifier>',
            '<modifier category="ability score">dex +1</modifier>',
            '<modifier category="ability score">dex -1</modifier>',
          ).fields,
        ),
      ).toEqual([{ kind: 'abilityBonus', ability: 'str', amount: 1 }]);
    });

    it('keeps a study book spent by reading as text rather than a worn bonus', () => {
      const result = readWith(
        '<modifier category="ability score">constitution +2</modifier>',
        'If you spend 48 hours over a period of 6 days or fewer studying the book, your Constitution score increases by 2, as does your maximum for that score. The manual then loses its magic for a century.',
      );
      expect(result.fields.ability).toEqual({ con: 2 });
      expect(result.fields.castGuidance).toBeUndefined();
      expect(result.reasons).toEqual(['the bonus "constitution +2" is kept as text']);
    });

    it('keeps only the last tag when hp or unarmored AC is repeated', () => {
      const hp = readWith(
        `${bonus('hp +1')}${bonus('hit points +1')}`,
        "Your hit point maximum increases by 1 for every level you've attained.",
      );
      expect(guidance(hp.fields)).toEqual([{ kind: 'hpPerLevel', amount: 1 }]);

      const ac = readWith(
        `${bonus('unarmored armor class +2')}${bonus('unarmored ac +2')}`,
        'While wearing these bracers, you gain a +2 bonus to AC if you are wearing no armor and using no shield.',
      );
      expect(guidance(ac.fields)).toEqual([{ kind: 'acBonus', amount: 2, while: 'noArmor' }]);
    });

    it('raises the score on the sheet, to the stated maximum', () => {
      const tome = (prose: string) =>
        worn(wondrous('Tome of Might', mod('ability score', 'strength +4'), prose), (doc) => {
          doc.abilities = {
            method: 'standard',
            base: { str: 19, dex: 14, con: 12, int: 10, wis: 10, cha: 8 },
          };
        }).sheet.abilities.str.value;
      expect(tome('Your Strength score increases by 4, to a maximum of 22.')).toBe(22);
      // With no stated maximum a score stops at the usual 20.
      expect(tome('Your Strength score increases by 4.')).toBe(20);
    });
  });

  describe('the same bonus on every skill', () => {
    it('keeps bonusAbilityCheck and gives the sheet the bonus to every check', () => {
      const { fields } = modifiers(everySkill(2));
      expect(fields.bonusAbilityCheck).toBe('+2');
      expect(guidance(fields)).toEqual([{ kind: 'checkBonus', every: true, amount: 2 }]);
    });

    it('adds the bonus to every skill and plain check on the sheet', () => {
      const none = plain();
      const charm = worn(wondrous('Luck Charm', everySkill(1))).sheet;
      expect(charm.skills.Arcana?.total.value).toBe((none.skills.Arcana?.total.value ?? 0) + 1);
      expect(charm.checks.str.total.value).toBe(none.checks.str.total.value + 1);
    });

    it('is not a bonus to every skill when one is missing or they differ', () => {
      const most = ALL_SKILLS.slice(1)
        .map((s) => mod('skill', `${s} +1`))
        .join('');
      const fields = modifiers(most).fields;
      expect(fields).not.toHaveProperty('bonusAbilityCheck');
      expect(guidance(fields)).toHaveLength(1);
      expect(guidance(fields)[0]).toMatchObject({ kind: 'checkBonus', amount: 1 });
      const mixed = ALL_SKILLS.map((s, i) => mod('skill', `${s} +${i === 0 ? 2 : 1}`)).join('');
      expect(modifiers(mixed).fields).not.toHaveProperty('bonusAbilityCheck');
      expect(guidance(modifiers(mixed).fields)).toHaveLength(2);
    });
  });

  describe('speed', () => {
    it('keeps modifySpeed and gives the sheet the speed bonus, a loss too', () => {
      expect(guidance(modifiers(bonus('speed +10')).fields)).toEqual([
        { kind: 'speedBonus', amount: 10 },
      ]);
      expect(guidance(modifiers(bonus('speed -5')).fields)).toEqual([
        { kind: 'speedBonus', amount: -5 },
      ]);
    });

    it('keeps a change the words give only for a while or on an action as text', () => {
      for (const prose of [
        'You can speak its command word as a bonus action; your speed increases by 10 feet for 1 minute.',
        'As an action you can spend a charge, and your speed increases by 20 feet for 10 minutes.',
      ]) {
        const result = readWith(bonus('speed +10'), prose);
        expect(result.reasons).toEqual(['the bonus "speed +10" is kept as text']);
        expect(guidance(result.fields)).toEqual([]);
        // The 5etools field stays.
        expect(result.fields.modifySpeed).toEqual({ bonus: { walk: 10 } });
      }
      // A change that holds for good, in a curse's words too, and words about other things.
      for (const [text, prose] of [
        ['speed +10', 'While wearing these bracers, all your speeds increase by 10 feet.'],
        [
          'speed -5',
          'Until the curse is broken with remove curse, your speed is reduced by 5 feet.',
        ],
        [
          'speed +10',
          'You can use a bonus action to dash. In addition, your speed increases by 10 feet.',
        ],
        ['speed +5', ''],
      ] as const) {
        const result = readWith(bonus(text), prose);
        expect(result.reasons).toEqual([]);
        expect(guidance(result.fields)).toHaveLength(1);
      }
    });

    it('moves the walking speed on the sheet', () => {
      const none = plain();
      expect(worn(wondrous('Boots', bonus('speed +10'))).sheet.speedWalk.value).toBe(
        none.speedWalk.value + 10,
      );
      expect(worn(wondrous('Loadstone', bonus('speed -5'))).sheet.speedWalk.value).toBe(
        none.speedWalk.value - 5,
      );
    });
  });

  describe('named skill bonuses', () => {
    it('gives checks to the skills, spelled as the sheet spells them, in either category', () => {
      const result = modifiers(
        mod('skill', 'performance +3'),
        mod('skills', 'sleight of hand +3'),
        mod('skills', 'Animal Handling +1'),
      );
      expect(result.reasons).toEqual([]);
      expect(result.fields).not.toHaveProperty('bonusAbilityCheck');
      expect(guidance(result.fields)).toEqual([
        { kind: 'checkBonus', skills: ['Performance', 'Sleight of Hand'], amount: 3 },
        { kind: 'checkBonus', skills: ['Animal Handling'], amount: 1 },
      ]);
    });

    it('gives a group of skills and a negative bonus', () => {
      const result = modifiers(
        mod('skill', 'arcana +1'),
        mod('skill', 'history +1'),
        mod('skill', 'stealth -2'),
      );
      expect(guidance(result.fields)).toEqual([
        { kind: 'checkBonus', skills: ['Arcana', 'History'], amount: 1 },
        { kind: 'checkBonus', skills: ['Stealth'], amount: -2 },
      ]);
    });

    it('adds to those skills only on the sheet', () => {
      const none = plain();
      const banjo = worn(wondrous('Banjo', mod('skill', 'performance +3'))).sheet;
      expect(banjo.skills.Performance?.total.value).toBe(
        (none.skills.Performance?.total.value ?? 0) + 3,
      );
      expect(banjo.skills.Persuasion?.total.value).toBe(none.skills.Persuasion?.total.value);
    });

    it('keeps a skill it does not know as text', () => {
      expect(modifiers(mod('skill', 'juggling +1')).reasons).toEqual([
        'the bonus "juggling +1" is kept as text',
      ]);
    });
  });

  describe('a skill and the proficiency bonus', () => {
    const iounHistory =
      'You gain proficiency in the History skill, or a +1 bonus to checks with that skill if already proficient, while this polished, steely sphere orbits your head.';

    it('gives the proficiency the words grant, in every spelling of the tag', () => {
      for (const tag of [
        mod('skill', 'history +%0'),
        mod('skills', 'history + prof'),
        mod('skills', 'History+%0'),
        mod('skills', 'HISTORY + Proficiency Bonus'),
      ]) {
        const result = readWith(tag, 'You gain proficiency in the History skill.');
        expect(guidance(result.fields)).toEqual([
          { kind: 'skillProf', skill: 'History', level: 1 },
        ]);
        expect(result.reasons).toEqual([]);
      }
    });

    it('keeps the bonus the words give only to someone already proficient as text', () => {
      const result = readWith(mod('skill', 'history +%0'), iounHistory);
      expect(guidance(result.fields)).toEqual([{ kind: 'skillProf', skill: 'History', level: 1 }]);
      expect(result.reasons).toEqual([
        'its bonus to History checks when you are already proficient is kept as text',
      ]);
    });

    it('keeps the tag as text when the words grant no proficiency', () => {
      // Staff of the Forgotten One: the bonus is doubled, which is expertise only if proficient.
      const result = readWith(
        mod('skills', 'arcana+%0') + mod('skills', 'history+%0'),
        'Your proficiency bonus to Intelligence (Arcana) and Intelligence (History) checks is doubled.',
      );
      expect(result.fields).toEqual({});
      expect(result.reasons).toEqual([
        'the modifier "arcana+%0" is kept as text',
        'the modifier "history+%0" is kept as text',
      ]);
      expect(readWith(mod('skill', 'history +%0'), '').reasons).toEqual([
        'the modifier "history +%0" is kept as text',
      ]);
      // Proficiency in another skill is not this one's.
      expect(
        readWith(mod('skill', 'history +%0'), 'You gain proficiency in the Nature skill.').fields,
      ).toEqual({});
    });

    it('is no skill proficiency for a tag on something else', () => {
      const result = readWith(
        mod('bonus', 'initiative +%0'),
        'You gain proficiency in the History skill.',
      );
      expect(result.fields).toEqual({});
      expect(result.reasons).toEqual(['the modifier "initiative +%0" is kept as text']);
      expect(
        readWith(mod('skill', 'juggling +%0'), 'You gain proficiency in the Juggling skill.')
          .fields,
      ).toEqual({});
    });

    it('makes the skill proficient on the sheet', () => {
      const none = plain();
      expect(none.skills.History?.prof).toBe(0);
      const stone = worn(
        wondrous('Ioun Stone, Historical Knowledge', mod('skill', 'history +%0'), iounHistory),
      ).sheet;
      expect(stone.skills.History?.prof).toBe(1);
      expect(stone.skills.History?.total.value).toBe(
        (none.skills.History?.total.value ?? 0) + stone.profBonus.value,
      );
    });
  });

  describe('armor class with no armor', () => {
    const robe =
      "You gain these benefits while wearing the robe: If you aren't wearing armor, your base Armor Class is 15 + your Dexterity modifier.";
    const bracers =
      'While wearing these bracers, you gain a +2 bonus to AC if you are wearing no armor and using no shield.';

    it('reads a base of 15 plus Dexterity while no armor is worn', () => {
      const result = readWith(bonus('unarmored armor class +5'), robe);
      expect(guidance(result.fields)).toEqual([
        { kind: 'acFormula', base: 15, addAbilities: ['dex'], while: 'noArmor' },
      ]);
      expect(result.reasons).toEqual([]);
    });

    it('reads a flat bonus while no armor is worn', () => {
      const result = readWith(bonus('unarmored armor class +2'), bracers);
      expect(guidance(result.fields)).toEqual([{ kind: 'acBonus', amount: 2, while: 'noArmor' }]);
      expect(result.fields).not.toHaveProperty('bonusAc');
      expect(result.reasons).toEqual([]);
      expect(
        guidance(
          readWith(
            bonus('Unarmored AC +2'),
            'You have a +2 bonus to AC while wearing these bracers, if you do not wear armor or use a shield at the same time.',
          ).fields,
        ),
      ).toEqual([{ kind: 'acBonus', amount: 2, while: 'noArmor' }]);
    });

    it('keeps the tag as text when the words say neither', () => {
      for (const [text, prose] of [
        ['unarmored armor class +5', ''],
        // A base that is not 10 plus the tag's amount.
        ['unarmored armor class +3', robe],
        // A bonus of another size.
        ['unarmored armor class +1', bracers],
        // A bonus with no word of wearing no armor.
        ['unarmored armor class +2', 'While wearing these bracers, you gain a +2 bonus to AC.'],
        [
          'unarmored armor class +2',
          'You gain a +2 bonus to AC against ranged attacks while you wield this shield.',
        ],
      ] as const) {
        const result = readWith(bonus(text), prose);
        expect(result.fields).toEqual({});
        expect(result.reasons).toEqual([`the bonus "${text}" is kept as text`]);
      }
    });

    it('gives the AC on the sheet, and not with armor on', () => {
      const ac = (xml: string, armor: boolean) =>
        worn(xml, (doc, mail) => {
          if (!armor) return;
          doc.equipment.push({
            id: 'a',
            ref: mail,
            qty: 1,
            equipped: true,
            attuned: false,
          });
        }).sheet.ac.value;
      const none = ac(wondrous('Plain Charm', ''), false);
      const cuffs = wondrous('Guard Cuffs', bonus('unarmored armor class +2'), bracers);
      expect(ac(cuffs, false)).toBe(none + 2);
      // The robe's base of 15 over the plain 10, both plus the same Dexterity modifier.
      const cloak = wondrous('Archmage Cloak', bonus('unarmored armor class +5'), robe);
      expect(ac(cloak, false)).toBe(none + 5);
      // With armor on, neither holds: the armor's own AC, and nothing more from the charm.
      const mailed = ac(wondrous('Plain Charm', ''), true);
      expect(mailed).not.toBe(none);
      expect(ac(cuffs, true)).toBe(mailed);
      expect(ac(cloak, true)).toBe(mailed);
    });

    it('is not also the plain bonus the text states without its terms', () => {
      const cuffs = item(
        `<name>Guard Cuffs</name><type>W</type><magic>YES</magic><detail>rare (requires attunement)</detail>${bonus('unarmored armor class +2')}<text>${bracers}</text>`,
      );
      expect(cuffs.entity.bonusAc).toBeUndefined();
      expect(guidance(cuffs.entity)).toEqual([{ kind: 'acBonus', amount: 2, while: 'noArmor' }]);
      expect(cuffs.reasons).toEqual([]);
      const robeItem = item(
        `<name>Robe of Embers</name><type>W</type><magic>YES</magic><detail>very rare (requires attunement)</detail>${bonus('unarmored armor class +5')}<text>${robe}</text>`,
      );
      expect(robeItem.entity.bonusAc).toBeUndefined();
      expect(guidance(robeItem.entity)).toEqual([
        { kind: 'acFormula', base: 15, addAbilities: ['dex'], while: 'noArmor' },
      ]);
      expect(robeItem.reasons).toEqual([]);
    });
  });

  it('writes one guidance for an item with several kinds, in a fixed order', () => {
    const result = item(
      `<name>Harkon Charm</name><type>W</type><magic>YES</magic><detail>rare (requires attunement)</detail>${[
        bonus('speed +10'),
        mod('ability score', 'strength +1'),
        mod('skill', 'performance +1'),
        bonus('initiative +1'),
        bonus('wisdom save +1'),
        bonus('charisma save +1'),
      ].join('')}<text>Your Strength score increases by 1.</text>`,
    );
    expect(guidance(result.entity)).toEqual([
      { kind: 'abilityBonus', ability: 'str', amount: 1 },
      { kind: 'saveBonus', abilities: ['wis', 'cha'], amount: 1 },
      { kind: 'initiativeBonus', amount: 1 },
      { kind: 'speedBonus', amount: 10 },
      { kind: 'checkBonus', skills: ['Performance'], amount: 1 },
    ]);
    expect(result.reasons).toEqual([]);
    expect((result.entity.castGuidance as { v: number }).v).toBe(1);
    expect(readMechanics(result.entity.castGuidance).problems).toEqual([]);
  });

  it('writes no guidance when the item has none of these tags', () => {
    expect(item(`<name>Ring</name><type>RG</type>${bonus('ac +1')}`).entity).not.toHaveProperty(
      'castGuidance',
    );
  });
});
