import { isSpellPoolKey } from '@/engine/effects/additionalSpells';
import type { DerivedResource, DerivedSheet } from '@/engine/types';

/**
 * The pools a granted spell's row spends and gives back itself, by key: a
 * spell's own pool (Fey Touched's Misty Step, a species' Hellish Rebuke, a
 * spell the player added) that one row alone carries. Resources leaves them
 * out (`resourcePools`), so each pool has one place on Play. An item's
 * charges, a feature's pool (Favored Enemy's free Hunter's Mark) and a pool
 * two spells share stay in Resources, under their own name, and their rows
 * keep a badge of what is left.
 */
export function rowPoolKeys(grants: DerivedSheet['grantedSpells']): ReadonlySet<string> {
  const rows = new Map<string, number>();
  for (const { resourceKey: key } of grants) {
    if (key !== undefined && isSpellPoolKey(key)) rows.set(key, (rows.get(key) ?? 0) + 1);
  }
  return new Set([...rows].flatMap(([key, n]) => (n === 1 ? [key] : [])));
}

/** The pools the Resources card lists: every one but those a granted row holds. */
export function resourcePools(
  sheet: Pick<DerivedSheet, 'resources' | 'grantedSpells'>,
): DerivedResource[] {
  const held = rowPoolKeys(sheet.grantedSpells);
  return sheet.resources.filter((r) => !held.has(r.key));
}
