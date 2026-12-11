import { describe, expect, it } from 'vitest';
import type { FeatureCard } from '@/engine/types';
import {
  COMBAT_CAPABILITIES,
  capabilityKey,
  collectCapabilityCards,
  weaponCritFrom,
} from './combatCapabilities';

describe('capabilityKey', () => {
  it('lowercases and strips a trailing parenthetical', () => {
    expect(capabilityKey('Extra Attack')).toBe('extra attack');
    expect(capabilityKey('Extra Attack (2)')).toBe('extra attack');
    expect(capabilityKey('Sneak Attack (3d6)')).toBe('sneak attack');
  });

  it('stays linear on a homebrew name full of "("', () => {
    // The budget is the test timeout; the old regex took about eleven seconds.
    expect(capabilityKey(`${'('.repeat(120_000)}X`)).toBe(`${'('.repeat(120_000)}x`);
  }, 2000);

  it('produces keys that match the curated capability map', () => {
    expect(COMBAT_CAPABILITIES[capabilityKey('Extra Attack (2)')]).toBeDefined();
    expect(COMBAT_CAPABILITIES[capabilityKey('Cunning Action')]).toBeDefined();
  });
});

describe('collectCapabilityCards', () => {
  // Race feature cards hold all traits nested in one card, the way collectRace
  // builds them: one card named after the race, traits as named sub-entries.
  const satyr: FeatureCard = {
    name: 'Satyr',
    origin: { label: 'Satyr', uid: 'satyr|mot', type: 'race' },
    entries: [
      {
        name: 'Magic Resistance',
        entries: ['You have advantage on saving throws against spells.'],
      },
      { name: 'Mirthful Leaps', entries: ['Whenever you make a long or high jump…'] },
      { name: 'Reveler', entries: ['You have proficiency in Performance and Persuasion.'] },
    ],
  };
  const extraAttack: FeatureCard = {
    name: 'Extra Attack',
    origin: { label: 'Fighter', uid: 'fighter|phb', type: 'class' },
    entries: ['You can attack twice.'],
  };

  it('finds traits nested inside a race card', () => {
    const cards = collectCapabilityCards([satyr]);
    expect(cards.map((c) => c.key)).toEqual(['magic resistance', 'mirthful leaps']);
    expect(cards[0]).toMatchObject({
      name: 'Magic Resistance',
      origin: 'Satyr',
      blurb: COMBAT_CAPABILITIES['magic resistance'],
    });
    // The trait's own text, not the whole race card, backs the info sheet.
    expect(cards[0]?.entries).toEqual(['You have advantage on saving throws against spells.']);
  });

  it('still matches top-level feature names and drops excluded keys', () => {
    const cards = collectCapabilityCards([extraAttack, satyr], new Set(['magic resistance']));
    expect(cards.map((c) => c.key)).toEqual(['extra attack', 'mirthful leaps']);
  });

  it('dedupes a capability that appears in several cards', () => {
    const twice = collectCapabilityCards([satyr, { ...satyr, name: 'Satyr (again)' }]);
    expect(twice.filter((c) => c.key === 'magic resistance')).toHaveLength(1);
  });

  it("keeps the first of a key, or a later one where `prefer` says, in the first one's place", () => {
    const third = { ...extraAttack, name: 'Extra Attack (3)', entries: ['Four times.'] };
    const cards = [extraAttack, satyr, third];
    expect(collectCapabilityCards(cards).map((c) => c.name)).toEqual([
      'Extra Attack',
      'Magic Resistance',
      'Mirthful Leaps',
    ]);
    const later = collectCapabilityCards(cards, new Set(), (next) => next.endsWith('(3)'));
    expect(later.map((c) => c.name)).toEqual([
      'Extra Attack (3)',
      'Magic Resistance',
      'Mirthful Leaps',
    ]);
    expect(later[0]?.entries).toEqual(['Four times.']);
  });
});

describe('weaponCritFrom', () => {
  it('takes the lowest tier the character has, else 20', () => {
    expect(weaponCritFrom(new Set())).toBe(20);
    expect(weaponCritFrom(new Set(['improved critical']))).toBe(19);
    expect(weaponCritFrom(new Set(['superior critical']))).toBe(18);
    expect(weaponCritFrom(new Set(['improved critical', 'superior critical']))).toBe(18);
  });
});
