import type { RefObject } from 'react';
import { hasSpellAttack } from '@/data5e/spellFacts';
import { ADDED_SLOTS_USAGE } from '@/engine/effects/addedSpells';
import type { CharacterDoc, DerivedSheet, SpellcastingBlock } from '@/engine/types';
import {
  grantCast,
  grantNumbersKey,
  grantSlotBlock,
  ritualWay,
  type SpellCast,
} from '@/features/sheet/castPlan';
import { selfDamageAfter } from '@/features/sheet/HpSheet';
import type { useSpellData } from '@/features/sheet/spellData';
import { grantedSpellName } from '@/features/sheet/spellMeta';
import type { DocUpdater } from '@/stores/characterSession';
import type { SelfHurt } from '@/stores/heldRoll';
import type { HpActions, PlayNow } from './hpActions';
import type { InForce } from './inForce';
import type { Payments } from './payments';
import type { SpellLookups } from './spellLookups';

/** The spells the character casts from the Play tab, each as its row casts it. */
export function casting({
  sheet,
  doc,
  update,
  entities,
  hpNow,
  defenses,
  hpDelta,
  playNow,
  usedOf,
  spellEntity,
  spellLevelOf,
  spellConcentrationOf,
  spellCastEconomy,
}: {
  sheet: DerivedSheet;
  doc: CharacterDoc;
  update: DocUpdater;
  entities: ReturnType<typeof useSpellData>['entities'];
  playNow?: RefObject<PlayNow | null>;
} & Pick<InForce, 'hpNow' | 'defenses'> &
  Pick<HpActions, 'hpDelta'> &
  Pick<Payments, 'usedOf'> &
  Pick<
    SpellLookups,
    'spellEntity' | 'spellLevelOf' | 'spellConcentrationOf' | 'spellCastEconomy'
  >) {
  /** Spells a grant keeps prepared (a domain's), by name: their grant's row casts them. */
  const alwaysPrepared = new Set(
    sheet.grantedSpells.filter((g) => g.usage === 'prepared').map((g) => g.name.toLowerCase()),
  );
  /**
   * Damage the character's own spell deals them (Jim's Magic Missile's
   * misfire): through the defenses that always hold, taken as a hit from the
   * HP card is (temp HP first, Relentless Endurance, a concentration save).
   */
  const selfHurt = (amount: number, damageType: string | undefined): SelfHurt => {
    const { taken, why, note } = selfDamageAfter(amount, damageType, defenses);
    return {
      taken,
      why,
      ...(note === undefined ? {} : { note }),
      apply: (from) => {
        if (taken > 0) void (playNow?.current?.hpDelta ?? hpDelta)(-taken, from);
      },
    };
  };
  /** A class spell's cast, as its row and a hit's damage prompt (a smite) both make it. */
  const classSpellCast = (
    sc: SpellcastingBlock,
    ref: { name: string; source: string },
  ): SpellCast => {
    const entity = spellEntity(ref.name, ref.source);
    return {
      doc,
      sheet,
      update,
      hp: hpNow,
      info: {
        name: ref.name,
        source: ref.source,
        concentration: spellConcentrationOf(ref.name, ref.source),
        economy: spellCastEconomy(ref.name, ref.source),
      },
      entity,
      level: spellLevelOf(ref.name, ref.source),
      block: sc,
      abilityModifier: sheet.abilities[sc.ability].mod,
      attack: hasSpellAttack(entity),
      entities,
      selfHurt,
    };
  };
  /**
   * A granted spell's cast, and the uses its own pool has left ("1/day"). An
   * always-prepared grant casts with class slots, as a class spell does; an
   * innate grant spends its own pool, or an item's charges, through the same
   * prompt.
   */
  const grantSpellCast = (
    g: DerivedSheet['grantedSpells'][number],
  ): {
    cast: SpellCast;
    remaining: number | undefined;
    limited: DerivedSheet['resources'][number] | undefined;
  } => {
    const entity = spellEntity(g.name, g.source);
    const block = grantSlotBlock(g, sheet, doc.classes);
    const numbers = grantCast(g, sheet);
    // "1/day" grants carry their own pool; casting spends from it.
    const limited =
      g.resourceKey !== undefined
        ? sheet.resources.find((r) => r.key === g.resourceKey)
        : undefined;
    const remaining = limited !== undefined ? limited.max - usedOf(limited.key) : undefined;
    const cast: SpellCast = {
      doc,
      sheet,
      update,
      hp: hpNow,
      info: {
        name: grantedSpellName(entity, g.name),
        source: g.source,
        concentration: spellConcentrationOf(g.name, g.source),
        economy: spellCastEconomy(g.name, g.source),
      },
      entity,
      level: spellLevelOf(g.name, g.source),
      block,
      // Always prepared, so a ritual casts as one where its class's would.
      ritual:
        g.usage === 'prepared' && block !== undefined
          ? ritualWay(sheet, block, entity, doc.rulesVersion, true)
          : undefined,
      className: g.className,
      ...(g.usage === ADDED_SLOTS_USAGE ? { outsideClass: true as const } : {}),
      abilityModifier: numbers.mod,
      grantPool:
        limited === undefined ? undefined : { key: limited.key, label: g.origin, max: limited.max },
      numbers: grantNumbersKey(g),
      attack: numbers.attack !== undefined && hasSpellAttack(entity),
      entities,
      selfHurt,
    };
    return { cast, remaining, limited };
  };
  /**
   * The spells the character can cast now, each as its row casts it: a
   * granted one first (it may carry a free use, as Paladin's Smite does), then
   * each class's prepared spells, or its known ones where it prepares none.
   */
  const castableSpells = (): SpellCast[] => {
    const out = sheet.grantedSpells.map((g) => grantSpellCast(g).cast);
    for (const sc of sheet.spellcasting) {
      const state = doc.spellcasting[sc.classUid];
      if (state === undefined) continue;
      const prepared = new Set(state.prepared.map((r) => `${r.name}|${r.source}`.toLowerCase()));
      const prepares = sc.mode === 'prepared' || sc.mode === 'spellbook';
      for (const ref of state.known) {
        if (prepares && !prepared.has(`${ref.name}|${ref.source}`.toLowerCase())) continue;
        out.push(classSpellCast(sc, ref));
      }
    }
    return out;
  };
  return { alwaysPrepared, classSpellCast, grantSpellCast, castableSpells };
}

/** What casting gives the Play tab. */
export type Casting = ReturnType<typeof casting>;
