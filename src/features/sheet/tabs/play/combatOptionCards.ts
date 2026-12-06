import { attacksForName, attacksPerAction } from '@/engine/calc/attacksPerAction';
import type { FeatureCard } from '@/engine/types';
import {
  type CapabilityCard,
  collectCapabilityCards,
  weaponCritFrom,
} from '@/features/sheet/combatCapabilities';

const TIMES = ['', 'once', 'twice', 'three times', 'four times'];

/** What the Attack action gives, in words: "Attack four times whenever you take the Attack action." */
function attacksBlurb(attacks: number): string {
  return `Attack ${TIMES[attacks] ?? `${attacks} times`} whenever you take the Attack action.`;
}

/**
 * The lines of Play's Combat options card: the character's capability cards,
 * with a rule that grows by level shown once, at the step reached.
 *
 * - Extra Attack and its later steps ("Extra Attack (3)", "Three Extra
 *   Attacks"): one line, the feature that gives the most attacks, under its
 *   own name and with its own text, in the first step's place, so it stays
 *   put as the character levels. It says how many attacks the Attack action
 *   gives as `attacksPerAction` counts them, so it agrees with This turn's
 *   count.
 * - Improved and Superior Critical: only the one `weaponCritFrom` picks, the
 *   range the weapon attack rolls use.
 *
 * `actionKeys` drops what is already an action chip, as the collector does.
 */
export function combatOptionCards(
  features: readonly FeatureCard[],
  actionKeys: ReadonlySet<string> = new Set(),
): CapabilityCard[] {
  const moreAttacks = (later: string, kept: string) => attacksForName(later) > attacksForName(kept);
  const cards = collectCapabilityCards(features, actionKeys, moreAttacks);
  const most = cards.reduce<CapabilityCard | undefined>(
    (best, c) =>
      attacksForName(c.name) > (best === undefined ? 0 : attacksForName(best.name)) ? c : best,
    undefined,
  );
  // The tier the attack rolls use: from every capability, action chip or not.
  const critFrom = weaponCritFrom(new Set(collectCapabilityCards(features).map((c) => c.key)));
  let placed = false;
  return cards.flatMap((c) => {
    if (attacksForName(c.name) > 0) {
      if (placed || most === undefined) return [];
      placed = true;
      return [{ ...most, blurb: attacksBlurb(attacksPerAction(features)) }];
    }
    const tier = weaponCritFrom(new Set([c.key]));
    return tier < 20 && tier !== critFrom ? [] : [c];
  });
}
