import { describe, expect, it } from 'vitest';
import { makeTestContext } from '../../../tests-fixtures/testWorld';
import { deriveSheet } from '../derive';
import {
  type CharacterDoc,
  type DataEntity,
  type EffectOrigin,
  type EngineContext,
  newCharacterDoc,
} from '../types';
import { Collector } from './base';
import { emitBuiltInRows, readMechanics } from './mechanics';

// What changes Hit Point Dice heals (`hitDieRoll`) and what heals once as a
// short rest ends (`restHeal`): the reader's terms, and the built-in rows for
// the feats, traits, class features and items that have them.

const world = makeTestContext();
const placeholder = ['Placeholder text.'];
const trait = (name: string) => ({ type: 'entries', name, entries: placeholder });
const FEATS: DataEntity[] = [
  { name: 'Durable', source: 'PHB', entries: placeholder },
  { name: 'Chef', source: 'TCE', entries: placeholder },
  { name: 'Boon of Bountiful Health', source: 'FRHoF', entries: placeholder },
  { name: 'Bloodlust', source: 'ABH', entries: placeholder },
  { name: 'Vigor of the Hill Giant', source: 'BGG', entries: placeholder },
];
const RACES: DataEntity[] = [
  { name: 'Verdan', source: 'AI', entries: [trait('Black Blood Healing')] },
  { name: 'Earthen', source: 'WoW', entries: [trait('Quiet Contemplation')] },
  { name: 'Troll', source: 'WoW', entries: [trait('Troll Healing')] },
];
const ITEMS: DataEntity[] = [
  { name: 'Periapt of Wound Closure', source: 'DMG', type: 'W', reqAttune: true },
  { name: 'Piercer', source: 'AI', type: 'M', reqAttune: true },
];
const find = (list: DataEntity[], name: string, source?: string) =>
  list.find(
    (e) =>
      String(e.name).toLowerCase() === name.toLowerCase() &&
      (source === undefined || String(e.source).toLowerCase() === source.toLowerCase()),
  );
const ctx: EngineContext = {
  get: (type, name, source) =>
    type === 'feat'
      ? find(FEATS, name, source)
      : type === 'race'
        ? (find(RACES, name, source) ?? world.get(type, name, source))
        : type === 'item'
          ? (find(ITEMS, name, source) ?? world.get(type, name, source))
          : world.get(type, name, source),
  byType: (type) =>
    type === 'feat'
      ? FEATS
      : type === 'race'
        ? [...world.byType(type), ...RACES]
        : type === 'item'
          ? [...world.byType(type), ...ITEMS]
          : world.byType(type),
};

const warrior = (edit: (doc: CharacterDoc) => void = () => undefined) => {
  const doc = newCharacterDoc('c', 'H', 't');
  doc.classes = [{ ref: { name: 'Warrior', source: 'TST' }, levels: 4, hp: [] }];
  doc.abilities.base.con = 16;
  edit(doc);
  return deriveSheet(doc, ctx);
};
const withFeat = (name: string, source: string) =>
  warrior((doc) => {
    doc.feats = [{ ref: { name, source }, instanceId: 'f0' }];
  });
const ofRace = (name: string, source: string) =>
  warrior((doc) => {
    doc.race = { name, source };
  });
const wearing = (name: string, source: string, attuned: boolean) =>
  warrior((doc) => {
    doc.equipment = [{ id: 'i1', ref: { name, source }, qty: 1, equipped: true, attuned }];
  });

describe('the hitDieRoll and restHeal kinds', () => {
  const read = (effects: unknown[]) => readMechanics({ v: 1, effects });

  it('reads each term, a formula in its numbers', () => {
    const got = read([
      { kind: 'hitDieRoll', max: true, shortRest: true },
      { kind: 'hitDieRoll', reroll: 2, dieAtLeast: 3 },
      { kind: 'hitDieRoll', atLeast: { f: 'max(2, 2 * mod.con)' }, bonus: 1, times: 2 },
      { kind: 'restHeal', dice: '1d6', group: 'song of rest' },
      { kind: 'restHeal', amount: { f: 'prof' }, when: 'You rested inside', ticked: false },
    ]);
    expect(got.problems).toEqual([]);
    expect(got.effects.map((t) => t.effect)).toEqual([
      { kind: 'hitDieRoll', max: true, shortRest: true },
      { kind: 'hitDieRoll', reroll: 2, dieAtLeast: 3 },
      { kind: 'hitDieRoll', atLeast: 0, bonus: 1, times: 2 },
      { kind: 'restHeal', dice: '1d6', group: 'song of rest' },
      { kind: 'restHeal', amount: 0, when: 'You rested inside', ticked: false },
    ]);
  });

  it('leaves out one that does nothing, or says two things that cannot both hold', () => {
    const got = read([
      { kind: 'hitDieRoll' },
      { kind: 'hitDieRoll', shortRest: true },
      { kind: 'hitDieRoll', max: true, reroll: 2 },
      { kind: 'hitDieRoll', times: 3 },
      { kind: 'restHeal' },
      { kind: 'restHeal', dice: '1d6', amount: 2 },
      { kind: 'restHeal', dice: '1d6', ticked: false },
    ]);
    expect(got.effects).toEqual([]);
    expect(got.problems).toHaveLength(7);
  });
});

describe('the built-in Hit Point Die rows', () => {
  const origin: EffectOrigin = { label: 'Song of Rest (d8)', uid: 'class|bard|phb', type: 'class' };
  const emitted = (keys: string[]) => {
    const col = new Collector(newCharacterDoc('c', 'H', 't'), ctx);
    emitBuiltInRows(col, 'curated', keys, origin, {});
    return col.effects.map(({ origin: _, ...e }) => e);
  };

  it('give each of Song of Rest’s features its die, one group', () => {
    for (const die of ['d6', 'd8', 'd10', 'd12']) {
      expect(emitted([`song of rest (${die})|bard|phb`])).toEqual([
        { kind: 'restHeal', dice: `1${die}`, group: 'song of rest' },
      ]);
    }
  });

  it('give 2014 Durable its least, twice the Constitution modifier and at least 2', () => {
    expect(withFeat('Durable', 'PHB').hitDieRules).toEqual([{ atLeast: 6, origin: 'Durable' }]);
    const frail = warrior((doc) => {
      doc.abilities.base.con = 8;
      doc.feats = [{ ref: { name: 'Durable', source: 'PHB' }, instanceId: 'f0' }];
    });
    expect(frail.hitDieRules).toEqual([{ atLeast: 2, origin: 'Durable' }]);
  });

  it('give the feats their rule on each die, beside what the feat already had', () => {
    expect(withFeat('Boon of Bountiful Health', 'FRHoF').hitDieRules).toEqual([
      { max: true, origin: 'Boon of Bountiful Health' },
    ]);
    const bloodlust = withFeat('Bloodlust', 'ABH');
    expect(bloodlust.hitDieRules).toEqual([{ dieAtLeast: 3, origin: 'Bloodlust' }]);
  });

  it('give Chef its meal and keeps its treats, and Vigor of the Hill Giant its number', () => {
    const chef = withFeat('Chef', 'TCE');
    expect(chef.restHeals).toEqual([
      {
        dice: '1d8',
        group: 'chef',
        when: 'You cooked the food and ate it',
        origin: 'Chef',
      },
    ]);
    expect(chef.resources.map((r) => r.label)).toContain('Chef Treats');
    // Constitution 16 and proficiency bonus 2.
    expect(withFeat('Vigor of the Hill Giant', 'BGG').restHeals).toEqual([
      {
        amount: 5,
        group: 'vigor of the hill giant',
        when: 'You ate food as part of the rest',
        origin: 'Vigor of the Hill Giant',
      },
    ]);
  });

  // A trait's curated row is named for its race, as every trait's is.
  it('give the traits theirs, for a short rest’s dice alone', () => {
    expect(ofRace('Verdan', 'AI').hitDieRules).toEqual([
      { reroll: 2, shortRest: true, origin: 'Verdan' },
    ]);
    expect(ofRace('Earthen', 'WoW').hitDieRules).toEqual([
      { bonus: 1, shortRest: true, origin: 'Earthen' },
    ]);
    expect(ofRace('Troll', 'WoW').hitDieRules).toEqual([
      { max: true, shortRest: true, origin: 'Troll' },
    ]);
  });

  it('give an item its rule only while its magic works', () => {
    expect(wearing('Periapt of Wound Closure', 'DMG', true).hitDieRules).toEqual([
      { times: 2, origin: 'Periapt of Wound Closure' },
    ]);
    expect(wearing('Periapt of Wound Closure', 'DMG', false).hitDieRules).toEqual([]);
    expect(wearing('Piercer', 'AI', true).hitDieRules).toEqual([{ max: true, origin: 'Piercer' }]);
  });

  it('give nothing to a character without them', () => {
    const plain = warrior();
    expect(plain.hitDieRules).toEqual([]);
    expect(plain.restHeals).toEqual([]);
  });
});
