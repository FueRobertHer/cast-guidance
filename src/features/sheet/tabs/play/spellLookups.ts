import type { CharacterDoc } from '@/engine/types';
import { castingEconomy } from '@/features/sheet/castResources';
import { spellNeedsConcentration } from '@/features/sheet/SpellManager';
import { findSpell, type useSpellData } from '@/features/sheet/spellData';

/** The spells the Play tab reads, by name and source, and what it asks of each. */
export function spellLookups({
  registry,
  doc,
}: {
  registry: ReturnType<typeof useSpellData>['registry'];
  doc: CharacterDoc;
}) {
  const spellEntity = (name: string, source: string) =>
    findSpell(registry, name, source, doc.rulesVersion);
  const spellLevelOf = (name: string, source: string): number => {
    const e = spellEntity(name, source);
    return typeof e?.level === 'number' ? e.level : 1;
  };
  const spellConcentrationOf = (name: string, source: string): boolean =>
    spellNeedsConcentration(spellEntity(name, source));
  const spellCastEconomy = (name: string, source: string) =>
    castingEconomy(spellEntity(name, source));
  const hasSpellAttack = (entity: ReturnType<typeof spellEntity>) =>
    Array.isArray(entity?.spellAttack) && entity.spellAttack.length > 0;
  // A spell attack's range when the spell makes only the one kind (`M` melee,
  // `R` ranged): a melee spell attack is a melee attack (flanking, a melee rider).
  const spellRange = (entity: ReturnType<typeof spellEntity>) => {
    const kinds = new Set(Array.isArray(entity?.spellAttack) ? entity.spellAttack : []);
    if (kinds.size !== 1) return {};
    return kinds.has('M')
      ? { range: 'melee' as const }
      : kinds.has('R')
        ? { range: 'ranged' as const }
        : {};
  };
  const spellHasVerbal = (name: string, source: string): boolean => {
    const e = spellEntity(name, source);
    return (e?.components as { v?: boolean } | undefined)?.v === true;
  };
  return {
    spellEntity,
    spellLevelOf,
    spellConcentrationOf,
    spellCastEconomy,
    hasSpellAttack,
    spellRange,
    spellHasVerbal,
  };
}

/** What spellLookups gives the Play tab. */
export type SpellLookups = ReturnType<typeof spellLookups>;
