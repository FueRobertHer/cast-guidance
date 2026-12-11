// The content scope at the registry build (LEGAL-001): under the free rules
// the registry shows only the official entries the data marks as free to
// share, under the names the free rules print them, and keeps the rest on a
// shelf no list or lookup reads, where a homebrew copy still finds them.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { itemDcIn } from '@/engine/curated/itemCharges';
import { writeChange } from '@/features/workshop/copyWriter';
import { BUILT_IN_RULE_SETS } from '../../tests-fixtures/testWorld';
import type { Entity } from './copyMod';
import {
  ENTITY_TYPES,
  EntityRegistry,
  type EntityType,
  mergeHomebrew,
  normalizeDataset,
  normalizeDatasetYielding,
} from './normalize';

/** A small release: some of it in the free rules, some not, two under other names there. */
function release(): Map<string, unknown> {
  return new Map<string, unknown>([
    [
      'races.json',
      {
        race: [
          { name: 'Dwarf', source: 'PHB', srd: true, entries: ['Short and stout.'] },
          { name: 'Aarakocra', source: 'MPMM', entries: ['Winged.'] },
        ],
        subrace: [
          { name: 'Hill', source: 'PHB', raceName: 'Dwarf', raceSource: 'PHB', srd: true },
          { name: 'Mark of Warding', source: 'ERLW', raceName: 'Dwarf', raceSource: 'PHB' },
        ],
      },
    ],
    [
      'backgrounds.json',
      {
        background: [
          { name: 'Acolyte', source: 'PHB', srd: true },
          // Free to read, not to share.
          { name: 'Sage', source: 'PHB', basicRules: true },
        ],
      },
    ],
    ['feats.json', { feat: [{ name: 'Grappler', source: 'PHB', srd: true }] }],
    [
      'items-base.json',
      {
        baseitem: [
          { name: 'Longsword', source: 'PHB', type: 'M', srd: true },
          { name: 'Yklwa', source: 'ToA', type: 'M' },
        ],
        itemProperty: [
          { abbreviation: 'V', source: 'PHB' },
          { abbreviation: 'BF', source: 'EGW' },
        ],
        itemType: [
          { abbreviation: 'M', source: 'PHB' },
          { abbreviation: 'SPC', source: 'AAG' },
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
            entries: ['An orb.'],
          },
          { name: 'Bag of Holding', source: 'DMG', srd: true, rarity: 'uncommon' },
          { name: 'Wand of Orcus', source: 'DMG', rarity: 'artifact' },
        ],
      },
    ],
    [
      'magicvariants.json',
      {
        magicvariant: [
          { name: '+1 Weapon', inherits: { source: 'DMG', srd: true } },
          { name: 'Adamantine Weapon', inherits: { source: 'DMG' } },
        ],
      },
    ],
    ['books.json', { book: [{ name: "Player's Handbook", source: 'PHB', id: 'PHB' }] }],
    [
      'class/class-wizard.json',
      {
        class: [{ name: 'Wizard', source: 'PHB', srd: true }],
        subclass: [
          {
            name: 'School of Evocation',
            shortName: 'Evocation',
            source: 'PHB',
            className: 'Wizard',
            classSource: 'PHB',
            srd: true,
          },
          {
            name: 'Bladesinging',
            shortName: 'Bladesinging',
            source: 'TCE',
            className: 'Wizard',
            classSource: 'PHB',
          },
        ],
      },
    ],
    [
      'spells/spells-phb.json',
      {
        spell: [
          { name: 'Fireball', source: 'PHB', level: 3, srd: true, entries: ['Boom.'] },
          {
            name: "Tasha's Hideous Laughter",
            source: 'PHB',
            level: 1,
            srd: 'Hideous Laughter',
            entries: ['A creature perceives everything as hilariously funny.'],
          },
        ],
      },
    ],
    [
      'spells/spells-xge.json',
      { spell: [{ name: 'Toll the Dead', source: 'XGE', level: 0, entries: ['Dong.'] }] },
    ],
  ]);
}

const names = (reg: EntityRegistry, type: EntityType) =>
  reg.byType(type).map((e) => String(e.name ?? e.abbreviation));

const srd = () => normalizeDataset(release(), { scope: 'srd' });

/** A homebrew file of one book, `HB`. */
const brew = (content: Record<string, Entity[]>) => ({
  _meta: { sources: [{ json: 'HB', full: 'Homebrew' }] },
  ...content,
});

describe("the content scope at the registry build: 'full'", () => {
  it('builds what a build with no scope builds, and shelves nothing', () => {
    const plain = normalizeDataset(release());
    const full = normalizeDataset(release(), { scope: 'full' });
    expect(full).toEqual(plain);
    for (const type of ENTITY_TYPES) {
      expect(full.shelvedOf(type)).toEqual([]);
      expect(full.byType(type).every((e) => e.bookName === undefined)).toBe(true);
    }
    expect(names(full, 'spell')).toEqual(['Fireball', "Tasha's Hideous Laughter", 'Toll the Dead']);
    expect(full.isShelved('spell', 'Toll the Dead', 'XGE')).toBe(false);
  });

  it('builds the same with the steps yielding', async () => {
    const yielded = await normalizeDatasetYielding(release(), () => Promise.resolve(), {
      scope: 'srd',
    });
    expect(yielded).toEqual(srd());
  });
});

describe("the content scope at the registry build: 'srd'", () => {
  it('shows the entries either flag marks, and none other', () => {
    const reg = srd();
    expect(names(reg, 'race')).toEqual(['Dwarf']);
    expect(names(reg, 'subrace')).toEqual(['Hill']);
    expect(names(reg, 'background')).toEqual(['Acolyte']);
    expect(names(reg, 'feat')).toEqual(['Grappler']);
    expect(names(reg, 'baseitem')).toEqual(['Longsword']);
    expect(names(reg, 'item')).toEqual(['Dragon Orb', 'Bag of Holding']);
    expect(names(reg, 'magicvariant')).toEqual(['+1 Weapon']);
    expect(names(reg, 'class')).toEqual(['Wizard']);
    expect(names(reg, 'subclass')).toEqual(['School of Evocation']);
    expect(names(reg, 'spell')).toEqual(['Fireball', 'Hideous Laughter']);
    // The core books' vocabulary stays, and no book's own entry shows.
    expect(names(reg, 'itemProperty')).toEqual(['V']);
    expect(names(reg, 'itemType')).toEqual(['M']);
    expect(names(reg, 'book')).toEqual([]);
  });

  it('keeps the rest on a shelf that no lookup, list or count reads', () => {
    const reg = srd();
    expect(reg.get('spell', 'Toll the Dead', 'XGE')).toBe(undefined);
    expect(reg.get('spell', 'Toll the Dead')).toBe(undefined);
    expect(reg.get('background', 'Sage', 'PHB')).toBe(undefined);
    expect(reg.counts().spell).toBe(2);
    expect(reg.sourceCounts().has('XGE')).toBe(false);
    expect(reg.officialCount('spell')).toBe(2);
    expect(reg.shelvedOf('spell').map((e) => e.name)).toEqual(['Toll the Dead']);
    expect(reg.shelvedOf('book').map((e) => e.name)).toEqual(["Player's Handbook"]);
  });

  it('tells an entry outside the free rules from a missing one', () => {
    const reg = srd();
    expect(reg.isShelved('spell', 'Toll the Dead', 'XGE')).toBe(true);
    expect(reg.isShelved('spell', 'toll the dead', 'xge')).toBe(true);
    expect(reg.isShelved('subclass', 'Bladesinging', 'TCE')).toBe(true);
    expect(reg.isShelved('spell', 'Fireball', 'PHB')).toBe(false);
    expect(reg.isShelved('spell', 'Nothing At All', 'PHB')).toBe(false);
    expect(reg.isShelved('spell', 'Toll the Dead', 'PHB')).toBe(false);
  });

  it('says nothing is shelved once homebrew of the same name and book is shown', () => {
    const reg = srd();
    mergeHomebrew(
      reg,
      new Map([['hb', { ...brew({}), spell: [{ name: 'Toll the Dead', source: 'XGE' }] }]]),
    );
    expect(reg.get('spell', 'Toll the Dead', 'XGE')).toBeDefined();
    expect(reg.isShelved('spell', 'Toll the Dead', 'XGE')).toBe(false);
  });

  it("reads a shelved race's traits for its shown subraces' versions", () => {
    const files = release();
    files.set('races.json', {
      race: [{ name: 'Dwarf', source: 'XYZ', entries: [{ name: 'Stout', entries: ['Old.'] }] }],
      subrace: [
        {
          name: 'Hill',
          source: 'XYZ',
          raceName: 'Dwarf',
          raceSource: 'XYZ',
          srd: true,
          _versions: [
            {
              name: 'Hill (Deep)',
              _mod: {
                entries: {
                  mode: 'replaceArr',
                  replace: 'Stout',
                  items: { name: 'Stout', entries: ['New.'] },
                },
              },
            },
          ],
        },
      ],
    });
    const reg = normalizeDataset(files, { scope: 'srd' });
    expect(reg.get('race', 'Dwarf', 'XYZ')).toBe(undefined);
    expect(reg.byType('subrace').map((e) => e.name)).toEqual(['Hill', 'Hill (Deep)']);
    expect(reg.warnings).toEqual([]);
  });
});

describe("the free rules' names", () => {
  it("show where the free rules print an entry under another, the book's kept beside it", () => {
    const reg = srd();
    const laughter = reg.byType('spell')[1];
    expect(laughter).toMatchObject({
      name: 'Hideous Laughter',
      bookName: "Tasha's Hideous Laughter",
      source: 'PHB',
      srd: 'Hideous Laughter',
    });
    expect(reg.byType('item')[0]).toMatchObject({
      name: 'Dragon Orb',
      bookName: 'Orb of Dragonkind',
    });
    // A name the free rules keep is left as it is.
    expect(reg.get('spell', 'Fireball', 'PHB')).not.toHaveProperty('bookName');
  });

  it('find the entry under both names, in both scopes', () => {
    for (const scope of ['srd', 'full'] as const) {
      const reg = normalizeDataset(release(), { scope });
      const laughter = reg.byType('spell').find((e) => e.source === 'PHB' && e.level === 1);
      expect(laughter).toBeDefined();
      expect(reg.get('spell', 'Hideous Laughter', 'PHB')).toBe(laughter);
      expect(reg.get('spell', "Tasha's Hideous Laughter", 'PHB')).toBe(laughter);
      expect(reg.get('spell', 'hideous laughter')).toBe(laughter);
      expect(reg.get('item', 'Dragon Orb', 'XDMG')).toBe(
        reg.get('item', 'Orb of Dragonkind', 'XDMG'),
      );
      // Listed once, whichever name it shows.
      expect(reg.byType('spell').filter((e) => e === laughter)).toHaveLength(1);
    }
  });

  it("find the built-in rows written under the book's name", () => {
    for (const scope of ['srd', 'full'] as const) {
      const reg = normalizeDataset(release(), { scope });
      for (const name of ['Dragon Orb', 'Orb of Dragonkind']) {
        const ref = { name, source: 'XDMG' };
        expect(itemDcIn(BUILT_IN_RULE_SETS, ref, reg.get('item', name, 'XDMG'))).toEqual({
          dc: 18,
        });
      }
    }
  });
});

describe('homebrew under the free rules', () => {
  it('is never filtered', () => {
    const reg = srd();
    mergeHomebrew(
      reg,
      new Map([['hb', brew({ spell: [{ name: 'Sparks', source: 'HB', level: 0 }] })]]),
    );
    expect(reg.get('spell', 'Sparks', 'HB')).toMatchObject({ name: 'Sparks' });
    expect(reg.sourceCounts().get('HB')).toBe(1);
  });

  it('copies a shelved entry, which stays shelved itself', () => {
    const reg = srd();
    mergeHomebrew(
      reg,
      new Map([
        [
          'hb',
          brew({
            spell: [
              {
                name: 'Toll the Bells',
                source: 'HB',
                _copy: { name: 'Toll the Dead', source: 'XGE' },
              },
            ],
          }),
        ],
      ]),
    );
    expect(reg.get('spell', 'Toll the Bells', 'HB')).toMatchObject({
      level: 0,
      entries: ['Dong.'],
    });
    expect(reg.get('spell', 'Toll the Dead', 'XGE')).toBe(undefined);
    expect(reg.isShelved('spell', 'Toll the Dead', 'XGE')).toBe(true);
    expect(reg.warnings).toEqual([]);
  });

  it('copies an entry by its book name, without taking that name or the flag', () => {
    const reg = srd();
    mergeHomebrew(
      reg,
      new Map([
        [
          'hb',
          brew({
            spell: [
              {
                name: 'Giggles',
                source: 'HB',
                _copy: { name: "Tasha's Hideous Laughter", source: 'PHB' },
              },
            ],
          }),
        ],
      ]),
    );
    const copy = reg.get('spell', 'Giggles', 'HB');
    expect(copy).toMatchObject({ level: 1, name: 'Giggles' });
    expect(copy).not.toHaveProperty('bookName');
    expect(copy).not.toHaveProperty('srd');
    expect(reg.warnings).toEqual([]);
  });
});

/** A file the player's Changes to the books would be. */
const changesFile = (content: Record<string, Entity[]>) => ({
  _meta: { sources: [{ json: 'MyChanges', full: 'Changes to the books' }] },
  ...content,
});

function withChanges(reg: EntityRegistry, content: Record<string, Entity[]>): EntityRegistry {
  mergeHomebrew(reg, new Map([['changes', changesFile(content)]]), new Map(), new Set(['changes']));
  return reg;
}

/** The change the Workshop writes for `entry` with new text. */
function textChange(entry: Entity, text: string): Entity {
  return writeChange('spell', structuredClone(entry), {
    ...structuredClone(entry),
    entries: [text],
  });
}

describe('changes to the books under the free rules', () => {
  it('leave out a change to a shelved entry, quietly, as its entry is', () => {
    const full = normalizeDataset(release());
    const change = textChange(full.get('spell', 'Toll the Dead', 'XGE') as Entity, 'Ding.');
    const reg = withChanges(srd(), { spell: [change] });
    expect(reg.get('spell', 'Toll the Dead', 'XGE')).toBe(undefined);
    expect(reg.changedEntries()).toEqual([]);
    expect(reg.warnings).toEqual([]);
    // Under all game data, the same change is in place again.
    const back = withChanges(normalizeDataset(release()), { spell: [change] });
    expect(back.get('spell', 'Toll the Dead', 'XGE')?.entries).toEqual(['Ding.']);
  });

  it('still warn about a change to an entry that is nowhere', () => {
    const reg = withChanges(srd(), {
      spell: [{ name: 'Nothing', source: 'XGE', entries: ['None.'] }],
    });
    expect(reg.warnings.map((w) => w.message)).toEqual([
      'change to spell: nothing of that identity to change, so it is left out',
    ]);
  });

  it('take the place of a shown entry under either of its names, in either scope', () => {
    const books = {
      srd: srd().get('spell', 'Hideous Laughter', 'PHB') as Entity,
      full: normalizeDataset(release()).get('spell', "Tasha's Hideous Laughter", 'PHB') as Entity,
    };
    for (const madeUnder of ['srd', 'full'] as const) {
      const change = textChange(books[madeUnder], 'A creature laughs.');
      for (const scope of ['srd', 'full'] as const) {
        const reg = withChanges(normalizeDataset(release(), { scope }), { spell: [change] });
        const placed = reg.byType('spell').find((e) => e.source === 'PHB' && e.level === 1);
        expect(placed?.entries, `made under ${madeUnder}, read under ${scope}`).toEqual([
          'A creature laughs.',
        ]);
        expect(placed?.name).toBe(
          scope === 'srd' ? 'Hideous Laughter' : "Tasha's Hideous Laughter",
        );
        // Both names find the changed entry, not the one below it.
        expect(reg.get('spell', 'Hideous Laughter', 'PHB')).toBe(placed);
        expect(reg.get('spell', "Tasha's Hideous Laughter", 'PHB')).toBe(placed);
        expect(reg.changedEntries()).toHaveLength(1);
        expect(reg.warnings).toEqual([]);
      }
    }
  });
});

describe('a registry built from another', () => {
  it('shelves what the other shelved', () => {
    const view = new EntityRegistry();
    view.shelveFrom(srd());
    expect(view.isShelved('spell', 'Toll the Dead', 'XGE')).toBe(true);
    expect(view.get('spell', 'Toll the Dead', 'XGE')).toBe(undefined);
  });
});

/**
 * The free rules' counts in the pinned release, as the design measured them,
 * for the rows this filter decides: each type's entries by name and book, its
 * versions left out (a race's are expanded from its base and share its flag).
 * A subclass is printed once and listed under the 2014 and the 2024 class, so
 * it counts once. The vocabulary is the core books' (`contentScope.ts`).
 */
const SRD_COUNTS: Partial<Record<EntityType, number>> = {
  class: 24,
  subclass: 24,
  classFeature: 537,
  subclassFeature: 153,
  race: 18,
  subrace: 9,
  background: 5,
  feat: 18,
  optionalfeature: 87,
  spell: 658,
  item: 949,
  baseitem: 185,
  itemGroup: 31,
  magicvariant: 92,
  variantrule: 116,
  language: 37,
  action: 37,
  condition: 30,
  status: 5,
  skill: 36,
  sense: 8,
  disease: 6,
  itemProperty: 25,
  itemType: 66,
  book: 0,
};

const SHARED_PRINTINGS = new Set<EntityType>(['subclass']);

// The pinned release is never in the repo: set BENCH_RELEASE as `bun run bench`
// does, or this skips.
const pinned = process.env.BENCH_RELEASE;
describe.skipIf(pinned === undefined || pinned === '' || !existsSync(pinned))(
  'the free rules in the pinned release',
  () => {
    it('hold what the design measured', () => {
      const body = JSON.parse(readFileSync(pinned as string, 'utf8')) as Record<string, unknown>;
      const reg = normalizeDataset(new Map(Object.entries(body)), { scope: 'srd' });
      const counted: Partial<Record<EntityType, number>> = {};
      for (const type of Object.keys(SRD_COUNTS) as EntityType[]) {
        const bases = reg.byType(type).filter((e) => e._versionOf === undefined);
        counted[type] = SHARED_PRINTINGS.has(type)
          ? new Set(bases.map((e) => `${e.name}|${e.source}`)).size
          : bases.length;
      }
      expect(counted).toEqual(SRD_COUNTS);
      // Each entry the free rules print under another name shows it.
      const renamed = ['spell', 'item', 'itemGroup'].flatMap((t) =>
        reg.byType(t as EntityType).filter((e) => e.bookName !== undefined),
      );
      expect(renamed).toHaveLength(17 + 17 + 14 + 16 + 1);
      expect(reg.warnings).toEqual([]);
    }, 60_000);
  },
);
