import { describe, expect, it } from 'vitest';
import { parseXml } from '../xml';
import {
  convertClassOption,
  isClassOption,
  isOnOfficialList,
  optionListPrefix,
  readOptionPrerequisite,
} from './classOption';
import { fc5Context } from './compendium';

const option = (fields: string) => parseXml(`<spell>${fields}</spell>`);

describe('isClassOption', () => {
  it('is an entry with no school on a list that is not a plain class list', () => {
    expect(
      isClassOption(
        option(
          '<name>Invocation: Ember Sight</name><level>0</level><classes>Eldritch Invocations</classes>',
        ),
      ),
    ).toBe(true);
    expect(
      isClassOption(
        option(
          '<name>Ash Rite</name><level>0</level><classes>Ember Knight (Order of Ash): Rites</classes>',
        ),
      ),
    ).toBe(true);
  });

  it('is not a spell that only lost its school, on spell lists of classes or subclasses', () => {
    expect(
      isClassOption(
        option('<name>Ember Lance</name><level>1</level><classes>Wizard, Cleric (Forge)</classes>'),
      ),
    ).toBe(false);
  });

  it('is one at a higher level only when named for its own class list, with no school', () => {
    const at = (name: string, classes: string, school = '') =>
      isClassOption(
        option(`<name>${name}</name><level>3</level>${school}<classes>${classes}</classes>`),
      );
    expect(at('Draconic Power: Ring of Fire', 'Dragonblade (Tanares): Draconic Powers')).toBe(true);
    expect(at('Esoteric Theory: Flux', 'Sage: Esoteric Theories')).toBe(true);
    expect(at('Grand Hex: Doom', 'Sage: Grand Hexes')).toBe(true);
    expect(
      isClassOption(
        option(
          '<name>Draconic Power: Ring of Fire</name><level>high</level><classes>Dragonblade (Tanares): Draconic Powers</classes>',
        ),
      ),
    ).toBe(false);
    expect(
      at(
        'Draconic Power: Ring of Fire',
        'Dragonblade (Tanares): Draconic Powers',
        '<school>EV</school>',
      ),
    ).toBe(false);
    expect(at('Ring of Fire', 'Dragonblade (Tanares): Draconic Powers')).toBe(false);
    expect(at('Draconic Power: Ring of Fire', 'Dragonblade (Tanares): Draconic Feats')).toBe(false);
    expect(at('Draconic Power: Ring of Fire', 'Draconic Powers')).toBe(false);
    expect(
      at(
        'Draconic Power: Ring of Fire',
        'Dragonblade (Tanares): Draconic Powers, Ember Knight: Tricks',
      ),
    ).toBe(false);
  });

  it('is an entry with no list whose name opens with an official list', () => {
    const bare = (name: string, rest = '<level>0</level>') =>
      isClassOption(option(`<name>${name}</name>${rest}`));
    expect(bare('Invocation: Ember Sight (HB)')).toBe(true);
    expect(bare('Eldritch Invocation: Ember Sight')).toBe(true);
    expect(bare('Metamagic: Ember Spell', '<level>1</level><classes></classes>')).toBe(true);
    expect(bare('Maneuver: Ember Feint')).toBe(true);
    expect(bare('Infusion: Ember Blade')).toBe(true);
    expect(bare('Arcane Shot: Ember Arrow')).toBe(true);
  });

  it('is not an entry with no list and no official prefix, a school, or a higher level', () => {
    const bare = (name: string, rest = '<level>0</level>') =>
      isClassOption(option(`<name>${name}</name>${rest}`));
    expect(bare('Ember Sight')).toBe(false);
    expect(bare('Rite: Ember Sight')).toBe(false);
    expect(bare('Invocation: Ember Sight', '<level>0</level><school>EV</school>')).toBe(false);
    expect(bare('Invocation: Ember Sight', '<level>2</level>')).toBe(false);
  });

  it('is not a starred copy of a spell, on whatever list', () => {
    expect(
      isClassOption(
        option(
          '<name>Ember Lance*</name><level>1</level><school>EV</school><classes>Monk (Way of the Four Elements)</classes>',
        ),
      ),
    ).toBe(false);
  });

  it('is not a spell that only lost its school', () => {
    expect(
      isClassOption(
        option('<name>Ember Lance</name><level>1</level><classes>Wizard, Sorcerer</classes>'),
      ),
    ).toBe(false);
    expect(
      isClassOption(
        option('<name>Ember Storm</name><level>5</level><classes>Ember Knight</classes>'),
      ),
    ).toBe(false);
  });

  it('is an entry with a school on an official option list', () => {
    expect(
      isClassOption(
        option(
          '<name>Arcane Shot: Ember Arrow</name><level>0</level><school>EV</school><classes>Fighter (Arcane Archer): Arcane Shot</classes>',
        ),
      ),
    ).toBe(true);
    expect(
      isClassOption(
        option(
          '<name>Ember Arrow</name><level>1</level><school>EV</school><classes>Fighter [5.5e] (Arcane Archer)</classes>',
        ),
      ),
    ).toBe(true);
    expect(
      isClassOption(
        option(
          '<name>Infusion: Ember Plate</name><level>0</level><school>EN</school><classes>Artificer Infusions</classes>',
        ),
      ),
    ).toBe(true);
  });

  it('is an entry named for its list on a subclass`s list', () => {
    expect(
      isClassOption(
        option(
          '<name>Trick Shot: Ember Shot</name><level>0</level><classes>Fighter (Gunslinger)</classes>',
        ),
      ),
    ).toBe(true);
  });

  it('is an entry with a school named for its list, on a list of no plain class', () => {
    expect(
      isClassOption(
        option(
          '<name>Ember Graft: Ashen Hide</name><level>0</level><school>T</school><classes>Tamer (Ember): Ember Grafts</classes>',
        ),
      ),
    ).toBe(true);
  });

  it('is not a spell with a school on subclass or school lists', () => {
    expect(
      isClassOption(
        option(
          '<name>Ember Lance*</name><level>1</level><school>EV</school><classes>Cleric (Forge)</classes>',
        ),
      ),
    ).toBe(false);
    expect(
      isClassOption(
        option(
          '<name>Ember Rite: Ash</name><level>1</level><school>EV</school><classes>School: Evocation, Ember Mage</classes>',
        ),
      ),
    ).toBe(false);
  });
});

describe('readOptionPrerequisite', () => {
  it('reads a level of the list`s class, a pact and anything else as text', () => {
    expect(
      readOptionPrerequisite(
        ['5th level, Pact of the Blade feature', 'Ember Lance cantrip'],
        'Warlock',
      ),
    ).toEqual([
      {
        level: { level: 5, class: { name: 'Warlock', visible: true } },
        pact: 'Blade',
        other: 'Ember Lance cantrip',
      },
    ]);
  });

  it('reads a bare level when the list has no class', () => {
    expect(readOptionPrerequisite(['level 7+'], undefined)).toEqual([{ level: 7 }]);
  });

  it('reads a level of the class the line names, in either order', () => {
    const warlock = (level: number) => ({
      level: { level, class: { name: 'Warlock', visible: true } },
    });
    expect(
      readOptionPrerequisite(['Level 2+ Warlock, a Warlock Cantrip That Deals Damage'], undefined),
    ).toEqual([{ ...warlock(2), other: 'a Warlock Cantrip That Deals Damage' }]);
    expect(readOptionPrerequisite(['5th-level warlock'], undefined)).toEqual([warlock(5)]);
    expect(readOptionPrerequisite(['Warlock Level 9+'], undefined)).toEqual([warlock(9)]);
    expect(readOptionPrerequisite(['Ember Level 3+'], 'Ember')).toEqual([
      { level: { level: 3, class: { name: 'Ember', visible: true } } },
    ]);
  });

  it('keeps a level of a class it does not know as text', () => {
    expect(readOptionPrerequisite(['5th-level tamer'], undefined)).toEqual([
      { other: '5th-level tamer' },
    ]);
    expect(readOptionPrerequisite(['5th-level vestige'], 'Binder')).toEqual([
      { other: '5th-level vestige' },
    ]);
  });

  it('reads multi-word homebrew class levels, parenthesized classes, and trailing qualifiers', () => {
    expect(readOptionPrerequisite(['7th-level Blood Hunter'], undefined, ['Blood Hunter'])).toEqual(
      [{ level: { level: 7, class: { name: 'Blood Hunter', visible: true } } }],
    );
    expect(readOptionPrerequisite(['Redeemer Level 5+'], undefined, ['Redeemer'])).toEqual([
      { level: { level: 5, class: { name: 'Redeemer', visible: true } } },
    ]);
    expect(
      readOptionPrerequisite(['9th level Warmage (Valda), House of Dice'], undefined, [
        'Warmage (Valda)',
      ]),
    ).toEqual([
      {
        level: { level: 9, class: { name: 'Warmage', visible: true } },
        other: 'House of Dice',
      },
    ]);
    expect(
      readOptionPrerequisite(['9th level Warmage (Valda (TP))'], undefined, ['Warmage (Valda)']),
    ).toEqual([{ level: { level: 9, class: { name: 'Warmage', visible: true } } }]);
    expect(
      readOptionPrerequisite(['Warmage (Valda) Level 9+'], undefined, ['Warmage (Valda)']),
    ).toEqual([{ level: { level: 9, class: { name: 'Warmage', visible: true } } }]);
    expect(readOptionPrerequisite(['Warlock level 5 or higher'], undefined)).toEqual([
      { level: { level: 5, class: { name: 'Warlock', visible: true } } },
    ]);
    expect(
      readOptionPrerequisite(['7th-level Blood Hunter required'], undefined, ['Blood Hunter']),
    ).toEqual([{ level: { level: 7, class: { name: 'Blood Hunter', visible: true } } }]);
    expect(readOptionPrerequisite(['7th Level or Higher'], 'Fighter')).toEqual([
      { level: { level: 7, class: { name: 'Fighter', visible: true } } },
    ]);
    expect(readOptionPrerequisite(['11th Level Required'], 'Bard')).toEqual([
      { level: { level: 11, class: { name: 'Bard', visible: true } } },
    ]);
  });

  it('preserves parenthesized pact boons and subclass qualifiers while dropping book/edition tags', () => {
    expect(readOptionPrerequisite(['5th-level Warlock (Pact of the Blade)'], 'Warlock')).toEqual([
      { level: { level: 5, class: { name: 'Warlock', visible: true } }, pact: 'Blade' },
    ]);
    expect(readOptionPrerequisite(['Warlock (Pact of the Tome) Level 5+'], 'Warlock')).toEqual([
      { level: { level: 5, class: { name: 'Warlock', visible: true } }, pact: 'Tome' },
    ]);
    expect(
      readOptionPrerequisite(
        ['5th-level Warlock (Pact of the Blade or Pact of the Chain)'],
        'Warlock',
      ),
    ).toEqual([
      {
        level: { level: 5, class: { name: 'Warlock', visible: true } },
        other: 'Pact of the Blade or Pact of the Chain',
      },
    ]);
    expect(
      readOptionPrerequisite(['7th-level Blood Hunter (Order of the Mutant)'], undefined, [
        'Blood Hunter',
      ]),
    ).toEqual([
      {
        level: { level: 7, class: { name: 'Blood Hunter', visible: true } },
        other: 'Order of the Mutant',
      },
    ]);
    expect(readOptionPrerequisite(['5th-level Fighter (Battle Master)'], undefined)).toEqual([
      { level: { level: 5, class: { name: 'Fighter', visible: true } }, other: 'Battle Master' },
    ]);
    expect(
      readOptionPrerequisite(['5th-level Wizard (School of Necromancy) or higher'], undefined),
    ).toEqual([
      {
        level: { level: 5, class: { name: 'Wizard', visible: true } },
        other: 'School of Necromancy',
      },
    ]);
    expect(readOptionPrerequisite(['5th-level Warlock (2024)'], undefined)).toEqual([
      { level: { level: 5, class: { name: 'Warlock', visible: true } } },
    ]);
    expect(readOptionPrerequisite(['5th-level Warlock (UA)'], undefined)).toEqual([
      { level: { level: 5, class: { name: 'Warlock', visible: true } } },
    ]);
    expect(readOptionPrerequisite(['7th-level Warmage (TP)'], undefined, ['Warmage'])).toEqual([
      { level: { level: 7, class: { name: 'Warmage', visible: true } } },
    ]);
    expect(readOptionPrerequisite(['5th-level Warlock (Legacy)'], undefined)).toEqual([
      { level: { level: 5, class: { name: 'Warlock', visible: true } } },
    ]);
  });

  it('reads nothing from no lines', () => {
    expect(readOptionPrerequisite([], 'Warlock')).toBeUndefined();
  });
});

describe('convertClassOption', () => {
  const ctx = fc5Context('ember.xml');

  it('gives an option on an official list its feature type and drops the list from its name', () => {
    const result = convertClassOption(
      option(
        '<name>Invocation: Ember Sight</name><level>0</level><classes>Eldritch Invocations</classes>' +
          '<text>Prerequisite: 5th level\nYou see through smoke.\nSource: Ember Codex p. 4</text>',
      ),
      ctx,
    );
    if ('skip' in result) throw new Error(result.skip);
    expect(result.kind).toBe('optionalfeature');
    expect(result.entity).toEqual({
      name: 'Ember Sight',
      source: 'FCEmberCodex',
      page: 4,
      featureType: ['EI'],
      prerequisite: [{ level: { level: 5, class: { name: 'Warlock', visible: true } } }],
      entries: ['You see through smoke.'],
    });
    expect(isOnOfficialList(result.entity)).toBe(true);
  });

  it('reads an official list marked (UA) as that list', () => {
    const result = convertClassOption(
      option(
        '<name>Invocation: Ember Sight</name><level>0</level><school>EV</school><classes>Eldritch Invocations (UA)</classes>',
      ),
      ctx,
    );
    if ('skip' in result) throw new Error(result.skip);
    expect(result.entity).toMatchObject({ name: 'Ember Sight', featureType: ['EI'] });
  });

  it('puts an option with no list on the official list its name opens with', () => {
    const typeOf = (name: string) => {
      const result = convertClassOption(
        option(`<name>${name}</name><level>0</level><text>It works.</text>`),
        ctx,
      );
      if ('skip' in result) throw new Error(result.skip);
      return [result.entity.name, result.entity.featureType];
    };
    expect(typeOf('Invocation: Ember Sight (HB)')).toEqual(['Ember Sight', ['EI']]);
    expect(typeOf('Eldritch Invocation: Ember Sight')).toEqual(['Ember Sight', ['EI']]);
    expect(typeOf('Metamagic: Ember Spell')).toEqual(['Ember Spell', ['MM']]);
    expect(typeOf('Maneuver: Ember Feint')).toEqual(['Ember Feint', ['MV:B']]);
    expect(typeOf('Infusion: Ember Blade')).toEqual(['Ember Blade', ['AI']]);
    expect(typeOf('Arcane Shot: Ember Arrow')).toEqual(['Ember Arrow', ['AS']]);
  });

  it("reads a classless option's level prerequisite as its list's class", () => {
    const result = convertClassOption(
      option(
        '<name>Invocation: Ember Sight (HB)</name><level>0</level><text>Prerequisite: 5th level\nYou see through smoke.</text>',
      ),
      ctx,
    );
    if ('skip' in result) throw new Error(result.skip);
    expect(result.entity).toMatchObject({
      name: 'Ember Sight',
      featureType: ['EI'],
      prerequisite: [{ level: { level: 5, class: { name: 'Warlock', visible: true } } }],
      entries: ['You see through smoke.'],
    });
    expect(isOnOfficialList(result.entity)).toBe(true);
  });

  it('keeps an option on another list whole, with the list as its feature type', () => {
    const result = convertClassOption(
      option(
        '<name>Ash Rite</name><level>0</level><time>1 action</time>' +
          '<classes>Ember Knight (Order of Ash) : Rites</classes><text>Ash falls.</text>',
      ),
      ctx,
    );
    if ('skip' in result) throw new Error(result.skip);
    expect(result.entity).toMatchObject({
      name: 'Ash Rite',
      featureType: ['Ember Knight (Order of Ash): Rites'],
      entries: ['{@b Casting Time:} 1 action', 'Ash falls.'],
    });
    expect(isOnOfficialList(result.entity)).toBe(false);
  });

  it("keeps a higher-level option's level to read, and says nothing gates it", () => {
    const result = convertClassOption(
      option(
        '<name>Draconic Power: Ring of Fire</name><level>3</level>' +
          '<classes>Dragonblade (Tanares): Draconic Powers</classes><text>Flames rise.</text>',
      ),
      ctx,
    );
    if ('skip' in result) throw new Error(result.skip);
    expect(result.entity).toMatchObject({ entries: ['{@b Level:} 3', 'Flames rise.'] });
    expect(result.reasons).toEqual([
      'its level (3) is kept as text; nothing stops an earlier pick',
    ]);
    const low = convertClassOption(
      option(
        '<name>Draconic Power: Spark</name><level>1</level><classes>Dragonblade (Tanares): Draconic Powers</classes><text>A spark.</text>',
      ),
      ctx,
    );
    if ('skip' in low) throw new Error(low.skip);
    expect(low.entity).toMatchObject({ entries: ['A spark.'] });
    expect(low.reasons).toEqual([]);
  });

  it('does not fabricate class names from bare tagged lists and handles Auxiliary Level classes', () => {
    const withClasses = {
      ...fc5Context('ember.xml'),
      classes: new Map([
        ['binder (test)', { name: 'Binder (Test)', source: 'X' }],
        ['warmage (valda)', { name: 'Warmage (Valda)', source: 'X' }],
        ['blood hunter', { name: 'Blood Hunter', source: 'X' }],
        [
          'auxiliary level: courier (valda)',
          { name: 'Auxiliary Level: Courier (Valda)', source: 'X' },
        ],
      ]),
    };

    // Bare tagged lists (`Vestige (TP)`, `Combo Actions (Ryoko)`) do NOT invent class names.
    const vestige = convertClassOption(
      option(
        '<name>Vestige: Astaroth</name><level>0</level><classes>Vestige (TP)</classes>' +
          '<text>Prerequisite: 5th-level vestige\nPower.</text>',
      ),
      withClasses,
    );
    if ('skip' in vestige) throw new Error(vestige.skip);
    expect(vestige.entity.prerequisite).toEqual([{ other: '5th-level vestige' }]);

    const combo = convertClassOption(
      option(
        '<name>Combo Action: Sweep</name><level>0</level><classes>Combo Actions (Ryoko)</classes>' +
          '<text>Prerequisite: 5th level\nSweep.</text>',
      ),
      withClasses,
    );
    if ('skip' in combo) throw new Error(combo.skip);
    expect(combo.entity.prerequisite).toEqual([{ level: 5 }]);

    // `Auxiliary Level: Courier (Valda)` strips the prefix so `Courier` is recognized and `Auxiliary Level` is not.
    const courier = convertClassOption(
      option(
        '<name>Courier Trick: Dash</name><level>0</level><classes>Courier (Valda): Tricks</classes>' +
          '<text>Prerequisite: 3rd-level Courier (Valda)\nDash.</text>',
      ),
      withClasses,
    );
    if ('skip' in courier) throw new Error(courier.skip);
    expect(courier.entity.prerequisite).toEqual([
      { level: { level: 3, class: { name: 'Courier', visible: true } } },
    ]);

    const notAux = convertClassOption(
      option(
        '<name>Odd Trick</name><level>0</level><classes>Combo Actions (Ryoko)</classes>' +
          '<text>Prerequisite: 3rd-level Auxiliary Level\nOdd.</text>',
      ),
      withClasses,
    );
    if ('skip' in notAux) throw new Error(notAux.skip);
    expect(notAux.entity.prerequisite).toEqual([{ other: '3rd-level Auxiliary Level' }]);

    // Qualified class name in `ctx.classes` drops `(Valda)`, while subclass qualifier is preserved.
    const warmage = convertClassOption(
      option(
        '<name>Warmage Trick: Flip</name><level>0</level><classes>Warmage (Valda): Tricks</classes>' +
          '<text>Prerequisite: 9th level Warmage (Valda (TP)), House of Dice\nFlip.</text>',
      ),
      withClasses,
    );
    if ('skip' in warmage) throw new Error(warmage.skip);
    expect(warmage.entity.prerequisite).toEqual([
      { level: { level: 9, class: { name: 'Warmage', visible: true } }, other: 'House of Dice' },
    ]);

    const mutagen = convertClassOption(
      option(
        '<name>Mutagen: Celerity</name><level>0</level><classes>Blood Hunter (Order of the Mutant): Mutagens</classes>' +
          '<text>Prerequisite: 7th-level Blood Hunter (Order of the Mutant)\nFast.</text>',
      ),
      withClasses,
    );
    if ('skip' in mutagen) throw new Error(mutagen.skip);
    expect(mutagen.entity.prerequisite).toEqual([
      {
        level: { level: 7, class: { name: 'Blood Hunter', visible: true } },
        other: 'Order of the Mutant',
      },
    ]);

    // Case-insensitive deduplication of list class owners preserves single `ownerClass`.
    const dupCase = convertClassOption(
      option(
        '<name>Trick: Spark</name><level>0</level><classes>Warmage: Tricks, warmage (Valda): Flairs</classes>' +
          '<text>Prerequisite: 5th level\nSpark.</text>',
      ),
      withClasses,
    );
    if ('skip' in dupCase) throw new Error(dupCase.skip);
    expect(dupCase.entity.prerequisite).toEqual([
      { level: { level: 5, class: { name: 'Warmage', visible: true } } },
    ]);
  });
});

describe('optionListPrefix', () => {
  it('extracts prefixes and strips trailing version tags', () => {
    expect(optionListPrefix(option('<name>Elemental Discipline: Fangs</name>'))).toBe(
      'Elemental Discipline',
    );
    expect(optionListPrefix(option('<name>Unsealed Aspect v3.0.1: Ethereal Tendril</name>'))).toBe(
      'Unsealed Aspect',
    );
    expect(optionListPrefix(option('<name>Plain Feature</name>'))).toBeUndefined();
  });
});
