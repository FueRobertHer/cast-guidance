// A tag in rules text names an entry by the words its book wrote; the
// registry may show that entry under another name (the free rules' name for a
// book's, or the book's for one a homebrew file names the free rules' way).
// `shownNameOf` is what the entry renderer shows for such a tag.
import { afterEach, describe, expect, it } from 'vitest';
import { ENTITY_TYPES, EntityRegistry, normalizeDataset } from './normalize';
import { setShownNames, shownNameOf } from './shownNames';

function release(): Map<string, unknown> {
  return new Map<string, unknown>([
    [
      'spells/spells-phb.json',
      {
        spell: [
          { name: 'Fireball', source: 'PHB', level: 3, srd: true },
          {
            name: "Tasha's Hideous Laughter",
            source: 'PHB',
            level: 1,
            srd: 'Hideous Laughter',
          },
        ],
      },
    ],
    [
      'items.json',
      {
        item: [
          {
            name: 'Orb of Dragonkind',
            source: 'XDMG',
            srd52: 'Dragon Orb',
            rarity: 'artifact',
          },
        ],
      },
    ],
  ]);
}

afterEach(() => setShownNames(new EntityRegistry(), ENTITY_TYPES));

describe('shownNameOf', () => {
  it("under the free rules, shows a book's name as the free rules print it", () => {
    setShownNames(normalizeDataset(release(), { scope: 'srd' }), ENTITY_TYPES);
    expect(shownNameOf('spell', "tasha's hideous laughter", undefined)).toBe('Hideous Laughter');
    expect(shownNameOf('spell', "Tasha's Hideous Laughter", 'PHB')).toBe('Hideous Laughter');
    expect(shownNameOf('item', 'orb of dragonkind', 'xdmg')).toBe('Dragon Orb');
  });

  it('under all game data, shows the free rules name as the book prints it', () => {
    setShownNames(normalizeDataset(release(), { scope: 'full' }), ENTITY_TYPES);
    expect(shownNameOf('spell', 'hideous laughter', undefined)).toBe("Tasha's Hideous Laughter");
    expect(shownNameOf('spell', "tasha's hideous laughter", undefined)).toBe(undefined);
  });

  it('is undefined for a name shown as written, another source, or another type', () => {
    setShownNames(normalizeDataset(release(), { scope: 'srd' }), ENTITY_TYPES);
    expect(shownNameOf('spell', 'fireball', undefined)).toBe(undefined);
    expect(shownNameOf('spell', "tasha's hideous laughter", 'XPHB')).toBe(undefined);
    expect(shownNameOf('item', "tasha's hideous laughter", undefined)).toBe(undefined);
  });

  it('forgets the names of the registry before', () => {
    setShownNames(normalizeDataset(release(), { scope: 'srd' }), ENTITY_TYPES);
    setShownNames(new EntityRegistry(), ENTITY_TYPES);
    expect(shownNameOf('spell', "tasha's hideous laughter", undefined)).toBe(undefined);
  });
});
