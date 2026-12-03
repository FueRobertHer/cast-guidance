/**
 * The built-in conditions' names, on their own so a character's migration can
 * spell them without loading the rules tables (`conditions.ts`, which types
 * its tables by {@link BuiltInCondition}, so the two cannot drift apart).
 */

/**
 * The conditions the app counts by its own rules, as the sheet spells their
 * ids. Any other name is homebrew: what it does is its entry's to say (H5).
 */
export const BUILT_IN_CONDITIONS = [
  'Blinded',
  'Charmed',
  'Deafened',
  'Frightened',
  'Grappled',
  'Incapacitated',
  'Invisible',
  'Paralyzed',
  'Petrified',
  'Poisoned',
  'Prone',
  'Restrained',
  'Stunned',
  'Unconscious',
  // Counted by level, so it has no row in the rules tables.
  'Exhaustion',
] as const;

export type BuiltInCondition = (typeof BUILT_IN_CONDITIONS)[number];

const BY_LOWER: ReadonlyMap<string, BuiltInCondition> = new Map(
  BUILT_IN_CONDITIONS.map((c) => [c.toLowerCase(), c]),
);

/**
 * A built-in condition's id as the sheet spells it ("exhaustion" is
 * "Exhaustion"), whatever the case it was written in; undefined for any other
 * name, which is homebrew and kept as written.
 */
export function builtInConditionId(name: string): BuiltInCondition | undefined {
  return BY_LOWER.get(name.trim().toLowerCase());
}

/** One of the conditions the app counts by its own rules, whatever its case. */
export function isBuiltInCondition(name: string): boolean {
  return builtInConditionId(name) !== undefined;
}
