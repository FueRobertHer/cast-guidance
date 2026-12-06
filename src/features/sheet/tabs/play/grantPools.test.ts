import { describe, expect, it } from 'vitest';
import { addedSpellPoolKey } from '@/engine/effects/addedSpells';
import { spellPoolKey } from '@/engine/effects/additionalSpells';
import type { DerivedResource, DerivedSheet } from '@/engine/types';
import { resourcePools, rowPoolKeys } from './grantPools';

type Grant = DerivedSheet['grantedSpells'][number];
const grant = (name: string, resourceKey?: string): Grant =>
  ({ name, source: 'TST', origin: 'Somewhere', resourceKey }) as Grant;
const pool = (key: string): DerivedResource =>
  ({ key, label: key, max: 1, resetOn: 'long', origin: 'Somewhere' }) as DerivedResource;

const own = spellPoolKey('race:tiefling|tst', ['Hellish Rebuke']);
const added = addedSpellPoolKey('Searing Bolt');
const shared = spellPoolKey('subclass:guardian|tst', ['Augury', 'Clairvoyance']);
const charges = 'item-charges:e1';
const feature = 'favored-enemy';

const sheet = {
  resources: [own, added, shared, charges, feature, 'ki'].map(pool),
  grantedSpells: [
    grant('Hellish Rebuke', own),
    grant('Searing Bolt', added),
    grant('Augury', shared),
    grant('Clairvoyance', shared),
    grant('Cure Wounds', charges),
    grant("Hunter's Mark", feature),
    grant('Light'),
  ],
};

describe('rowPoolKeys', () => {
  it("gives a row the spell's own pool it alone casts from, granted or added", () => {
    expect([...rowPoolKeys(sheet.grantedSpells)]).toEqual([own, added]);
  });

  it("leaves a pool two spells share, an item's charges and a feature's pool to Resources", () => {
    const held = rowPoolKeys(sheet.grantedSpells);
    for (const key of [shared, charges, feature]) expect(held.has(key)).toBe(false);
  });
});

describe('resourcePools', () => {
  it('lists every pool but those a row holds', () => {
    expect(resourcePools(sheet).map((r) => r.key)).toEqual([shared, charges, feature, 'ki']);
  });

  it('puts each pool in one place on Play: a row or Resources, never both or neither', () => {
    const held = rowPoolKeys(sheet.grantedSpells);
    const listed = new Set(resourcePools(sheet).map((r) => r.key));
    for (const { key } of sheet.resources) {
      expect([held.has(key), listed.has(key)].filter(Boolean)).toHaveLength(1);
    }
  });
});
