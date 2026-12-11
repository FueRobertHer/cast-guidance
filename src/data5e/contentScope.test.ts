import { describe, expect, it } from 'vitest';
import { isOpenContent, srdNameOf, srdVersionOf } from './contentScope';

describe('isOpenContent', () => {
  it.each([
    'class',
    'subclass',
    'classFeature',
    'subclassFeature',
    'race',
    'subrace',
    'background',
    'feat',
    'optionalfeature',
    'spell',
    'item',
    'baseitem',
    'itemGroup',
    'variantrule',
    'language',
    'action',
    'condition',
    'status',
    'skill',
    'sense',
    'disease',
  ])('counts a %s either free-rules flag marks, and no other', (type) => {
    expect(isOpenContent(type, { name: 'A', source: 'PHB', srd: true })).toBe(true);
    expect(isOpenContent(type, { name: 'A', source: 'XPHB', srd52: true })).toBe(true);
    // A name the free rules print it under is a flag too.
    expect(isOpenContent(type, { name: 'A', source: 'PHB', srd: 'B' })).toBe(true);
    expect(isOpenContent(type, { name: 'A', source: 'PHB' })).toBe(false);
  });

  it('does not count the basic rules, which are free to read, not to share', () => {
    expect(isOpenContent('background', { name: 'Sage', source: 'PHB', basicRules: true })).toBe(
      false,
    );
    expect(
      isOpenContent('background', { name: 'Sage', source: 'XPHB', basicRules2024: true }),
    ).toBe(false);
  });

  it('reads no flag that is not set: false, an empty name, or one from the prototype', () => {
    expect(isOpenContent('spell', { name: 'A', source: 'PHB', srd: false })).toBe(false);
    expect(isOpenContent('spell', { name: 'A', source: 'PHB', srd52: '' })).toBe(false);
    expect(isOpenContent('spell', { name: 'A', source: 'PHB', srd: '  ' })).toBe(false);
    expect(isOpenContent('spell', { name: 'A', source: 'PHB', srd: 1 })).toBe(false);
    const inherited = Object.create({ srd: true }) as Record<string, unknown>;
    expect(isOpenContent('spell', inherited)).toBe(false);
  });

  it("reads a magic variant's flags from what it gives the items it makes", () => {
    expect(isOpenContent('magicvariant', { name: '+1 Weapon', inherits: { srd: true } })).toBe(
      true,
    );
    expect(isOpenContent('magicvariant', { name: '+1 Weapon', inherits: { srd52: true } })).toBe(
      true,
    );
    expect(isOpenContent('magicvariant', { name: 'Adamantine', inherits: { source: 'DMG' } })).toBe(
      false,
    );
    expect(isOpenContent('magicvariant', { name: 'Odd', inherits: 'srd' })).toBe(false);
  });

  it.each(['itemProperty', 'itemType', 'itemEntry', 'languageScript'])(
    'keeps the %s vocabulary of the core books, which the data marks none of',
    (type) => {
      for (const source of ['PHB', 'XPHB', 'DMG', 'XDMG']) {
        expect(isOpenContent(type, { name: 'V', source })).toBe(true);
      }
      expect(isOpenContent(type, { name: 'V', source: 'AAG' })).toBe(false);
      expect(isOpenContent(type, { name: 'V' })).toBe(false);
      // A flag counts wherever it is.
      expect(isOpenContent(type, { name: 'V', source: 'EGW', srd: true })).toBe(true);
    },
  );

  it("never counts a book's own entry, flag or not", () => {
    expect(isOpenContent('book', { name: "Player's Handbook", source: 'PHB' })).toBe(false);
    expect(isOpenContent('book', { name: 'Odd', source: 'PHB', srd: true })).toBe(false);
  });
});

describe('srdNameOf', () => {
  it('is the name either flag prints the entry under', () => {
    expect(
      srdNameOf({ name: "Tasha's Hideous Laughter", source: 'PHB', srd: 'Hideous Laughter' }),
    ).toBe('Hideous Laughter');
    expect(srdNameOf({ name: 'Orb of Dragonkind', source: 'XDMG', srd52: 'Dragon Orb' })).toBe(
      'Dragon Orb',
    );
  });

  it('is undefined where the free rules keep the book name, or do not hold it', () => {
    expect(srdNameOf({ name: 'Fireball', source: 'PHB', srd: true })).toBe(undefined);
    expect(srdNameOf({ name: 'Toll the Dead', source: 'XGE' })).toBe(undefined);
    expect(srdNameOf({ name: 'Odd', source: 'PHB', srd: '' })).toBe(undefined);
  });
});

describe('srdVersionOf', () => {
  it('is 5.1 for the 2014 flag and 5.2 for the 2024 one, whether a name or true', () => {
    expect(srdVersionOf({ name: 'Fireball', source: 'PHB', srd: true })).toBe('5.1');
    expect(
      srdVersionOf({ name: "Tasha's Hideous Laughter", source: 'PHB', srd: 'Hideous Laughter' }),
    ).toBe('5.1');
    expect(srdVersionOf({ name: 'Fireball', source: 'XPHB', srd52: true })).toBe('5.2');
    expect(srdVersionOf({ name: 'Orb of Dragonkind', source: 'XDMG', srd52: 'Dragon Orb' })).toBe(
      '5.2',
    );
  });

  it("reads a magic variant's flags in what it gives its items", () => {
    expect(srdVersionOf({ name: '+1 Weapon', inherits: { source: 'DMG', srd: true } })).toBe('5.1');
    expect(srdVersionOf({ name: '+1 Weapon', inherits: { source: 'XDMG', srd52: true } })).toBe(
      '5.2',
    );
    expect(srdVersionOf({ name: 'Adamantine Weapon', inherits: { source: 'DMG' } })).toBe(
      undefined,
    );
  });

  it('is undefined for an entry neither flag marks, or an empty name', () => {
    expect(srdVersionOf({ name: 'Toll the Dead', source: 'XGE' })).toBe(undefined);
    expect(srdVersionOf({ name: 'Odd', source: 'PHB', srd: '' })).toBe(undefined);
    expect(srdVersionOf({ name: 'Odd', source: 'PHB', srd: false })).toBe(undefined);
  });
});
