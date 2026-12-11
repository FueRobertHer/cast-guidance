/**
 * The rules' words that the engine, the converters, the editors and the sheet
 * all read: the damage types, the six abilities, and how a dice expression is
 * written. Each list was copied into the modules that read it, and the copies
 * had started to differ in shape under one name.
 *
 * Plain data with no imports, so any layer can take it.
 */

/** The 13 damage types, lowercase, in alphabetical order. */
export const DAMAGE_TYPES = [
  'acid',
  'bludgeoning',
  'cold',
  'fire',
  'force',
  'lightning',
  'necrotic',
  'piercing',
  'poison',
  'psychic',
  'radiant',
  'slashing',
  'thunder',
] as const;

/** The damage types as a regex alternation, `acid|bludgeoning|...|thunder`, to put in a group. */
export const DAMAGE_TYPE_PATTERN = DAMAGE_TYPES.join('|');

export type Ability = 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';

/** The six abilities, as the sheet orders them. */
export const ABILITIES: readonly Ability[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

/** Each ability by the word prose names it with, in the same order. */
export const ABILITY_BY_NAME = {
  strength: 'str',
  dexterity: 'dex',
  constitution: 'con',
  intelligence: 'int',
  wisdom: 'wis',
  charisma: 'cha',
} as const satisfies Record<string, Ability>;

/**
 * A dice expression as a rule row writes one: dice, then dice or whole numbers
 * added or taken away (`1d6`, `d8`, `2d8 + 2`, `1d6 + 1d4 - 1`).
 */
export const DICE_RE = /^\d{0,3}d\d{1,3}(\s*[+-]\s*(\d{0,3}d\d{1,3}|\d{1,4}))*$/;
