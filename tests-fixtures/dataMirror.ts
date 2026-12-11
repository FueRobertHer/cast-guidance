/**
 * The smallest mirror an install will accept: every file a release must hold,
 * each with the list the installer checks for, plus one class and one spell
 * file named by the indexes. Tests that need an install to succeed serve
 * this, and override the one file they are about.
 *
 * Every entry is marked as part of the free rules (`srd: true`, as the 2014
 * core books' entries in the SRD are), so what a fresh install shows, the free
 * rules, is the whole release: the default path the end-to-end suite runs.
 * The book is not: a book is never free content (`isOpenContent`).
 * {@link MIXED_BODIES} adds entries no flag marks, for the tests about what the
 * free rules hide.
 */

/** A valid body for every path in a minimal complete release. */
export const VALID_BODIES: Readonly<Record<string, unknown>> = {
  'races.json': { race: [{ name: 'Elf', source: 'PHB', srd: true }] },
  'backgrounds.json': { background: [{ name: 'Acolyte', source: 'PHB', srd: true }] },
  'feats.json': { feat: [{ name: 'Alert', source: 'PHB', srd: true }] },
  'items-base.json': { baseitem: [{ name: 'Club', source: 'PHB', srd: true }] },
  'optionalfeatures.json': {
    optionalfeature: [{ name: 'Agonizing Blast', source: 'PHB', srd: true }],
  },
  'skills.json': { skill: [{ name: 'Athletics', source: 'PHB', srd: true }] },
  'languages.json': { language: [{ name: 'Common', source: 'PHB', srd: true }] },
  'senses.json': { sense: [{ name: 'Darkvision', source: 'PHB', srd: true }] },
  'actions.json': { action: [{ name: 'Dash', source: 'PHB', srd: true }] },
  'conditionsdiseases.json': { condition: [{ name: 'Blinded', source: 'PHB', srd: true }] },
  'class/index.json': { Fighter: 'class-fighter.json' },
  'spells/index.json': { PHB: 'spells-phb.json' },
  // Fireball on the Sorcerer list, so a caster's spell list has a spell to show.
  'generated/gendata-spell-source-lookup.json': {
    phb: { fireball: { class: { PHB: { Sorcerer: true } } } },
  },
  'items.json': { item: [{ name: 'Bag of Holding', source: 'DMG', srd: true }] },
  'magicvariants.json': { magicvariant: [{ name: '+1 Weapon', source: 'DMG', srd: true }] },
  'variantrules.json': { variantrule: [{ name: 'Flanking', source: 'DMG', srd: true }] },
  'books.json': { book: [{ name: "Player's Handbook", id: 'PHB', source: 'PHB' }] },
  'class/class-fighter.json': { class: [{ name: 'Fighter', source: 'PHB', srd: true }] },
  'spells/spells-phb.json': { spell: [{ name: 'Fireball', source: 'PHB', level: 3, srd: true }] },
};

/** The species of {@link MIXED_BODIES} that only all game data shows. */
export const HIDDEN_RACE = 'Tabaxi';

/** The class of {@link MIXED_BODIES} that only all game data shows. */
export const HIDDEN_CLASS = { name: 'Artificer', source: 'TCE' } as const;

/**
 * {@link VALID_BODIES} with entries no SRD flag marks beside the flagged ones,
 * as a real release has: a species ({@link HIDDEN_RACE}) and a class
 * ({@link HIDDEN_CLASS}, in a file of its own, as a release keeps one). Under
 * the free rules neither shows, and a character built on the class opens
 * locked; all game data shows both.
 */
export const MIXED_BODIES: Readonly<Record<string, unknown>> = {
  ...VALID_BODIES,
  'races.json': {
    race: [
      ...(VALID_BODIES['races.json'] as { race: readonly unknown[] }).race,
      { name: HIDDEN_RACE, source: 'VGM' },
    ],
  },
  'class/index.json': {
    ...(VALID_BODIES['class/index.json'] as Record<string, string>),
    [HIDDEN_CLASS.name]: 'class-artificer.json',
  },
  'class/class-artificer.json': { class: [{ ...HIDDEN_CLASS }] },
};

/** Every path in {@link VALID_BODIES}. */
export const VALID_PATHS: readonly string[] = Object.keys(VALID_BODIES);

/**
 * A `(tag, path) => body` mirror for a mocked source's `fetchFile`. Bodies in
 * `overrides` replace the valid ones path by path; a path neither knows is
 * refused the way a real mirror refuses it.
 */
export function validMirror(
  overrides: Readonly<Record<string, unknown>> = {},
): (tag: string, path: string) => Promise<unknown> {
  return (_tag, path) => {
    if (path in overrides) return Promise.resolve(structuredClone(overrides[path]));
    if (path in VALID_BODIES) return Promise.resolve(structuredClone(VALID_BODIES[path]));
    return Promise.reject(new Error(`HTTP 404 for ${path}`));
  };
}
