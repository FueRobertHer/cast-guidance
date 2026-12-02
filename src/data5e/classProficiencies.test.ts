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
