import { describe, expect, it } from 'vitest';
import { bookShelf, entityShelf } from './bookShelf';
import { isAlternateBook, isKnownSource } from './sourceNames';

describe('bookShelf', () => {
  it('keeps the core rulebooks and the rules supplements on the main shelf', () => {
    for (const code of ['PHB', 'XPHB', 'DMG', 'XDMG', 'MM', 'XMM', 'TCE', 'XGE', 'MPMM', 'VGM']) {
      expect(bookShelf(code), code).toBe('main');
    }
  });

  it('puts setting, adventure, partnered, playtest and other books under More books', () => {
    for (const code of ['SCAG', 'ERLW', 'EGW', 'EFA', 'TTP', 'WoW', 'UATheMysticClass', 'EEPC']) {
      expect(bookShelf(code), code).toBe('more');
    }
  });

  it('puts the novelty and Plane Shift books under More books though their group is a main one', () => {
    for (const code of ['AWM', 'OGA', 'MGELFT', 'ABH', 'PL', 'PSA', 'PSK', 'PSZ', 'LFL']) {
      expect(bookShelf(code), code).toBe('more');
    }
  });

  it('names only books the table knows as alternate', () => {
    // A code missing from the table would read as homebrew instead.
    for (const code of ['AATM', 'ABH', 'AWM', 'DoD', 'HAT-TG', 'MaBJoV', 'MCV1SC', 'MCV4EC']) {
      expect(isAlternateBook(code), code).toBe(true);
      expect(isKnownSource(code), code).toBe(true);
    }
    for (const code of ['MGELFT', 'OGA', 'PL', 'RMR', 'TD', 'LFL', 'NF', 'PSA', 'PSD', 'PSI']) {
      expect(isKnownSource(code), code).toBe(true);
    }
    for (const code of ['PSK', 'PSX', 'PSZ']) expect(isKnownSource(code), code).toBe(true);
    expect(isAlternateBook('TCE')).toBe(false);
  });

  it('keeps homebrew on the main shelf, but not a playtest file', () => {
    expect(bookShelf('MyBrew')).toBe('main');
    expect(bookShelf('FCValdasSpireOfSecrets')).toBe('main');
    expect(bookShelf('UA2020SubclassesPt1')).toBe('more');
    expect(bookShelf('uaGremlins')).toBe('more');
  });
});

describe('entityShelf', () => {
  it("files the DMG's monster races under More books by the data's own tag", () => {
    expect(
      entityShelf({ name: 'Skeleton', source: 'DMG', traitTags: ['Improved Resting', 'NPC Race'] }),
    ).toBe('more');
    expect(entityShelf({ name: 'Aasimar', source: 'DMG' })).toBe('main');
    expect(entityShelf({ name: 'Elf', source: 'PHB', traitTags: ['Improved Resting'] })).toBe(
      'main',
    );
  });

  it("follows the entry's book otherwise", () => {
    expect(entityShelf({ name: 'Oath of the Holy', source: 'WoW' })).toBe('more');
    expect(entityShelf({ name: 'Champion', source: 'PHB' })).toBe('main');
    expect(entityShelf({ name: 'Nameless' })).toBe('main');
  });
});
