import { needsConcentration } from '@/data5e/spellFacts';
import type { CharacterDoc } from '@/engine/types';
import { castingEconomy } from '@/features/sheet/castResources';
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
    needsConcentration(spellEntity(name, source));
  const spellCastEconomy = (name: string, source: string) =>
    castingEconomy(spellEntity(name, source));
  return {
    spellEntity,
    spellLevelOf,
    spellConcentrationOf,
    spellCastEconomy,
  };
}

/** What spellLookups gives the Play tab. */
export type SpellLookups = ReturnType<typeof spellLookups>;
