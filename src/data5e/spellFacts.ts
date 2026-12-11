/**
 * What a spell's own file says about casting it, read the same way on Play, on
 * the Spells tab and in the spell lists: its spell attacks, a verbal component
 * and concentration. Each reads a missing or malformed field as "no".
 */
import type { Entity } from './copyMod';

/** The spell attacks a spell makes, as its file lists them (`M` melee, `R` ranged); none is empty. */
export function spellAttackKinds(entity: Entity | undefined): readonly unknown[] {
  return Array.isArray(entity?.spellAttack) ? entity.spellAttack : [];
}

/** Whether casting the spell makes a spell attack. */
export function hasSpellAttack(entity: Entity | undefined): boolean {
  return spellAttackKinds(entity).length > 0;
}

/**
 * A spell attack's range when the spell makes only the one kind (`M` melee,
 * `R` ranged), for what asks it: a melee spell attack is a melee attack
 * (flanking, a melee rider). Undefined for both kinds, or neither.
 */
export function spellAttackRange(entity: Entity | undefined): 'melee' | 'ranged' | undefined {
  const kinds = new Set(spellAttackKinds(entity));
  if (kinds.size !== 1) return undefined;
  return kinds.has('M') ? 'melee' : kinds.has('R') ? 'ranged' : undefined;
}

/** Whether the spell has a verbal component, which a character who cannot speak cannot give. */
export function hasVerbal(entity: Entity | undefined): boolean {
  return (entity?.components as { v?: boolean } | undefined)?.v === true;
}

/** Whether the spell requires concentration (from its `duration` block). */
export function needsConcentration(entity: Entity | undefined): boolean {
  const d = entity?.duration;
  return (
    Array.isArray(d) &&
    d.some((x) => (x as { concentration?: boolean } | null)?.concentration === true)
  );
}
