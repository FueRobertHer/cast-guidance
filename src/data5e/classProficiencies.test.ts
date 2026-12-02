import { describe, expect, it } from 'vitest';
import { classProficiencies, classProficienciesPlain } from './classProficiencies';

describe('classProficiencies (Gemini 43)', () => {
  it('reads the words, tagged names and choices the data writes', () => {
    expect(
      classProficiencies({
        name: 'Fighter',
        startingProficiencies: {
          armor: ['light', 'medium', 'heavy', 'shield'],
          weapons: ['simple', 'martial', { proficiency: 'firearms', optional: true }],
          tools: ["{@item thieves' tools|PHB}"],
          skills: [{ choose: { from: ['athletics', 'sleight of hand'], count: 2 } }],
        },
      }),
    ).toEqual([
      ['Armor', 'Light armor, Medium armor, Heavy armor, Shields'],
      ['Weapons', 'Simple weapons, Martial weapons, Firearms (optional rule)'],
      ['Tools', "{@item thieves' tools|PHB}"],
      ['Skills', 'Choose 2 from Athletics, Sleight of Hand'],
    ]);
  });

  it("keeps a druid's shield caveat and counts any skills", () => {
    expect(
      classProficiencies({
        name: 'Druid',
        startingProficiencies: {
          armor: [{ proficiency: 'shield', full: 'shields (druids will not wear metal)' }],
          skills: [{ any: 3 }],
        },
      }),
    ).toEqual([
      ['Armor', 'Shields (druids will not wear metal)'],
      ['Skills', 'Any 3 skills'],
    ]);
  });

  it('reads 2024 tool objects when there is no tools list', () => {
    expect(
      classProficiencies({
        name: 'Bard',
        startingProficiencies: { toolProficiencies: [{ anyMusicalInstrument: 3 }] },
      }),
    ).toEqual([['Tools', 'Any 3 musical instruments']]);
  });

  it('is empty for a class that lists none', () => {
    expect(classProficiencies({ name: 'Homebrew' })).toEqual([]);
  });
});

describe('read from homebrew and older shapes', () => {
  it('reads a tool object in the tools list, and named skills', () => {
    expect(
      classProficiencies({
        name: 'Rogue',
        startingProficiencies: {
          tools: [{ "thieves' tools": true }],
          skills: [{ stealth: true, 'animal handling': true }],
        },
      }),
    ).toEqual([
      ['Tools', "Thieves' tools"],
      ['Skills', 'Stealth, Animal Handling'],
    ]);
  });
});

describe('classProficienciesPlain', () => {
  it('gives the same rows with the tags read as words', () => {
    expect(
      classProficienciesPlain({
        name: 'Bard',
        startingProficiencies: {
          weapons: ['simple', '{@item hand crossbow|phb|hand crossbows}'],
          tools: ['three {@item musical instrument|PHB|musical instruments} of your choice'],
        },
      }),
    ).toEqual([
      ['Weapons', 'Simple weapons, hand crossbows'],
      ['Tools', 'Three musical instruments of your choice'],
    ]);
  });
});

describe('homebrew shapes the review found', () => {
  it('leaves a tagged skill as written, so it still links', () => {
    expect(
      classProficiencies({
        name: 'X',
        startingProficiencies: {
          skills: [{ choose: { from: ['{@skill sleight of hand|XPHB}', 'arcana'], count: 1 } }],
        },
      }),
    ).toEqual([['Skills', 'Choose 1 from {@skill sleight of hand|XPHB}, Arcana']]);
  });

  it('capitalizes words, not letters after an apostrophe', () => {
    expect(
      classProficiencies({
        name: 'X',
        startingProficiencies: { skills: [{ "beast's lore": true }] },
      }),
    ).toEqual([['Skills', "Beast's Lore"]]);
  });

  it('reads only true keys of an object with no proficiency, with its optional mark', () => {
    expect(
      classProficiencies({
        name: 'X',
        startingProficiencies: {
          armor: [{ optional: true }, { proficiency: 5, optional: true }, { light: true }],
          tools: [{ "thieves' tools": true, optional: true }],
        },
      }),
    ).toEqual([
      ['Armor', 'Light armor'],
      ['Tools', "Thieves' tools (optional rule)"],
    ]);
  });

  it('keeps named skills beside a choice', () => {
    expect(
      classProficiencies({
        name: 'X',
        startingProficiencies: {
          skills: [{ stealth: true, choose: { from: ['arcana'], count: 1 } }],
        },
      }),
    ).toEqual([['Skills', 'Stealth, Choose 1 from Arcana']]);
    // Written after the choice, a named skill still reads as given, not as an option.
    expect(
      classProficiencies({
        name: 'X',
        startingProficiencies: {
          skills: [{ choose: { from: ['arcana'], count: 1 }, stealth: true }],
        },
      }),
    ).toEqual([['Skills', 'Stealth, Choose 1 from Arcana']]);
  });

  it('capitalizes a skill that starts with a letter outside ASCII', () => {
    expect(
      classProficiencies({ name: 'X', startingProficiencies: { skills: [{ élan: true }] } }),
    ).toEqual([['Skills', 'Élan']]);
  });

  it('starts a plain row with a capital when it starts with a tag', () => {
    expect(
      classProficienciesPlain({
        name: 'X',
        startingProficiencies: { tools: ["{@item thieves' tools|PHB}"] },
      }),
    ).toEqual([['Tools', "Thieves' tools"]]);
  });
});
