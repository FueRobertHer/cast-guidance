import { isItemChargeKey } from '@/engine/curated/itemCharges';
import { isSpellPoolKey } from '@/engine/effects/additionalSpells';
import type { DerivedResource, DerivedSheet } from '@/engine/types';
import { grantNumbersKey } from '@/features/sheet/castPlan';

type Grant = DerivedSheet['grantedSpells'][number];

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

/** A granted spell's row: the grant it casts, and the free uses it holds besides. */
export interface GrantRow {
  grant: Grant;
  /** A second grant of the spell, whose own pool of free casts this row spends and shows. */
  free?: Grant;
}

/**
 * The granted spells as rows. A spell kept prepared that also has free casts of
 * its own (a Paladin's Divine Smite, a Fey Touched spell) is two grants and one
 * spell: one row, whose Cast offers the slots and the free use together
 * (`grantUseWays`), where `castsWithSlots` says the prepared grant's row casts
 * with slots.
 *
 * Only where the two cast alike: an item's charges, a grant whose numbers an
 * item says, or a feat's copy cast with another ability keeps a row of its own.
 * The row stands where the first of the two did.
 */
export function grantRows(
  grants: DerivedSheet['grantedSpells'],
  castsWithSlots: (g: Grant) => boolean,
): GrantRow[] {
  const spell = (g: Grant) => `${g.name}|${g.source}`.toLowerCase();
  const pairs = new Map<Grant, Grant>();
  for (const free of grants) {
    if (free.resourceKey === undefined || isItemChargeKey(free.resourceKey)) continue;
    if (free.usage === 'prepared' || free.added || grantNumbersKey(free) !== undefined) continue;
    const kept = grants.find(
      (g) =>
        g.usage === 'prepared' &&
        !pairs.has(g) &&
        spell(g) === spell(free) &&
        g.ability === free.ability &&
        grantNumbersKey(g) === undefined &&
        castsWithSlots(g),
    );
    if (kept !== undefined) pairs.set(kept, free);
  }
  const keptBy = new Map([...pairs].map(([kept, free]) => [free, kept]));
  const drawn = new Set<Grant>();
  return grants.flatMap((g): GrantRow[] => {
    const grant = keptBy.get(g) ?? g;
    if (drawn.has(grant)) return [];
    drawn.add(grant);
    const free = pairs.get(grant);
    return [free === undefined ? { grant } : { grant, free }];
  });
}

/** The pools the Resources card lists: every one but those a granted row holds. */
export function resourcePools(
  sheet: Pick<DerivedSheet, 'resources' | 'grantedSpells'>,
): DerivedResource[] {
  const held = rowPoolKeys(sheet.grantedSpells);
  return sheet.resources.filter((r) => !held.has(r.key));
}
