/**
 * What heals with a Hit Point Die, and once as a short rest ends: the
 * character's `hitDieRoll` rules on each die they roll to regain hit points
 * (the HP card, the short rest sheet, an action priced in Hit Point Dice), and
 * the `restHeal` extras a short rest gives a creature that spent a die in it
 * (Song of Rest, Chef), their own and an ally's.
 */
import { cryptoRng, roll } from '@/dice/roll';
import type { DiceRollDetail, RollResult } from '@/dice/types';
import type { Edition } from '@/engine/conditions';
import type { DerivedSheet, HitDieRule } from '@/engine/types';
import { hitDieRoll } from './slotCost';

type NamedRule = HitDieRule & { origin: string };

/** How one Hit Point Die heals, beside the character's rules. */
export interface HitDieHeal {
  /** The heal adds the Constitution modifier (a short rest's, Lifedrinker's), or is the die alone. */
  plusCon: boolean;
  conMod: number;
  /** Spent as a short rest's are (the HP card, the rest sheet), so the rules for those count. */
  shortRest: boolean;
  /** The least the heal's own words give it (Lifedrinker: 1), named for them. */
  atLeast?: { at: number; source: string };
  label: string;
  rng?: (sides: number) => number;
}

/** The rule that gives the most of `pick`, among those that give it. */
function most(rules: readonly NamedRule[], pick: (r: NamedRule) => number | undefined) {
  let best: { at: number; source: string } | undefined;
  for (const r of rules) {
    const at = pick(r);
    if (at !== undefined && (best === undefined || at > best.at)) best = { at, source: r.origin };
  }
  return best;
}

/**
 * Roll one Hit Point Die to heal, under the rules that hold for it
 * (`HitDieRule`): the die at its maximum, else rolled, rolled again on a low
 * number and set to a least one; then the Constitution modifier, a least the
 * two come to, bonuses (a rule reached twice adds once), and doubling. Each step shows in the
 * roll's working, named for what does it: "d8 [1, 6] Black Blood Healing
 * reroll + 2 + 1 Quiet Contemplation".
 */
export function rollHitDie(die: string, rules: readonly NamedRule[], how: HitDieHeal): RollResult {
  const sides = Number(die.replace(/^1?d/, ''));
  const holds = rules.filter((r) => r.shortRest !== true || how.shortRest);
  const rng = how.rng ?? cryptoRng;
  const from: Array<{ term: number; source: string }> = [];
  const rerolled: string[] = [];
  const setBy: string[] = [];

  const maxBy = holds.find((r) => r.max === true);
  const rolls: DiceRollDetail['rolls'] = [];
  if (maxBy !== undefined) {
    rolls.push({ v: sides, kept: true });
    from.push({ term: 0, source: maxBy.origin });
  } else {
    rolls.push({ v: rng(sides), kept: true });
    const again = most(holds, (r) => r.reroll);
    const first = rolls[0];
    if (again !== undefined && first !== undefined && first.v <= again.at) {
      first.kept = false;
      first.out = true;
      rolls.push({ v: rng(sides), kept: true });
      rerolled.push(again.source);
    }
    const set = most(holds, (r) => r.dieAtLeast);
    const kept = rolls.at(-1);
    if (set !== undefined && kept !== undefined && kept.v < Math.min(set.at, sides)) {
      kept.kept = false;
      kept.out = true;
      rolls.push({ v: Math.min(set.at, sides), kept: true });
      setBy.push(set.source);
    }
  }
  const dieTerm: DiceRollDetail = {
    kind: 'dice',
    sign: 1,
    sides,
    rolls,
    ...(maxBy === undefined ? {} : { maxed: 1 }),
  };
  const terms: RollResult['terms'] = [dieTerm];
  let total = rolls.at(-1)?.v ?? 0;
  const add = (value: number, source?: string) => {
    if (value === 0) return;
    if (source !== undefined) from.push({ term: terms.length, source });
    terms.push({ kind: 'mod', value });
    total += value;
  };
  if (how.plusCon) add(how.conMod);
  // The least the die and the modifier come to (2014 Durable), shown as what it adds.
  const floor = most(
    how.atLeast === undefined
      ? holds
      : [...holds, { atLeast: how.atLeast.at, origin: how.atLeast.source }],
    (r) => r.atLeast,
  );
  if (floor !== undefined && total < floor.at) add(floor.at - total, floor.source);
  // A rule reached twice (one trait under a race and its subrace) adds once;
  // two bonuses of one source both add.
  const bonusFrom = new Set<string>();
  for (const r of holds) {
    const same = `${r.origin}|${String(r.bonus)}`;
    if (r.bonus === undefined || r.bonus === 0 || bonusFrom.has(same)) continue;
    bonusFrom.add(same);
    add(r.bonus, r.origin);
  }
  const doubled = holds.find((r) => r.times === 2);
  if (doubled !== undefined) {
    from.push({ term: terms.length, source: doubled.origin });
    terms.push({ kind: 'multiplier', value: 2, detail: { kind: 'mod', value: 2 } });
    total *= 2;
  }
  return {
    expr: hitDieRoll(die, how.plusCon ? 'rollPlusCon' : 'roll', how.conMod),
    label: how.label,
    kind: 'heal',
    total,
    at: Date.now(),
    terms,
    ...(from.length > 0 || rerolled.length > 0 || setBy.length > 0
      ? {
          meta: {
            ...(from.length > 0 ? { from } : {}),
            ...(rerolled.length > 0 ? { rerolled } : {}),
            ...(setBy.length > 0 ? { setBy } : {}),
          },
        }
      : {}),
  };
}

/** An extra a short rest heals, as the rest sheet offers it: the character's own or an ally's. */
export interface RestExtra {
  /** Its row in the rest sheet. */
  id: string;
  /** What it is: "Song of Rest", "Chef". */
  source: string;
  group: string;
  /** Dice to roll, or a number. */
  dice?: string;
  amount?: number;
  /** What must hold, which the player ticks ("You ate the food"); absent, it always holds. */
  when?: string;
  /**
   * Ticked as the sheet opens, for one with a condition. One with none (a
   * bard's own song) follows the Hit Dice picked until the player ticks it.
   */
  ticked: boolean;
  /** An ally's (a bard's song), whose die the player may pick. */
  ally?: { dice: readonly string[] };
  /**
   * An ally's of a kind the character has their own of (`group`): their own's
   * name. By the rules it adds nothing to that one, since two features of one
   * name do not combine (the 2014 DMG's Combining Game Effects); ticked, both
   * heal, as a table that lets two bards' songs add may say.
   */
  beside?: string;
}

/** The average of dice like `1d8` or `2d6 + 1`, to keep the better of two extras of one group. */
function average(dice: string): number {
  let sum = 0;
  for (const m of dice.replace(/\s+/g, '').matchAll(/([+-]?)(\d*)d(\d+)|([+-]?)(\d+)/g)) {
    if (m[3] !== undefined) {
      sum += (m[1] === '-' ? -1 : 1) * Number(m[2] || 1) * ((Number(m[3]) + 1) / 2);
    } else if (m[5] !== undefined) sum += (m[4] === '-' ? -1 : 1) * Number(m[5]);
  }
  return sum;
}

/** What an extra is worth, at its dice's average. */
export const extraWorth = (x: Pick<RestExtra, 'dice' | 'amount'>): number =>
  x.dice !== undefined ? average(x.dice) : (x.amount ?? 0);

/**
 * Heals other creatures give a short rest, which a sheet without them can
 * tick: a bard's Song of Rest (2014 alone; the 2024 Bard has none), its die
 * picked, and a chef's food.
 */
export function allyRestExtras(edition: Edition): RestExtra[] {
  return [
    ...(edition === '2014'
      ? [
          {
            id: 'ally:song of rest',
            source: "A bard's Song of Rest",
            group: 'song of rest',
            dice: '1d6',
            when: 'A bard performed',
            ticked: false,
            ally: { dice: ['1d6', '1d8', '1d10', '1d12'] },
          },
        ]
      : []),
    {
      id: 'ally:chef',
      source: "A chef's food",
      group: 'chef',
      dice: '1d8',
      when: 'You ate food a chef cooked',
      ticked: false,
    },
  ];
}

/** The character's own extras (`DerivedSheet.restHeals`), the best of each group. */
export function ownRestExtras(sheet: Pick<DerivedSheet, 'restHeals'>): RestExtra[] {
  const best = new Map<string, RestExtra>();
  sheet.restHeals.forEach((h, i) => {
    const extra: RestExtra = {
      id: `own:${String(i)}`,
      source: h.origin,
      group: h.group,
      ...(h.dice === undefined ? {} : { dice: h.dice }),
      ...(h.amount === undefined ? {} : { amount: h.amount }),
      ...(h.when === undefined ? {} : { when: h.when }),
      // What holds only when the player says (Chef's meal) waits for their tick.
      ticked: h.ticked ?? h.when === undefined,
    };
    const was = best.get(h.group);
    if (was === undefined || extraWorth(extra) > extraWorth(was)) best.set(h.group, extra);
  });
  return [...best.values()];
}

/**
 * What the short rest sheet offers: the character's own extras, then an
 * ally's. One of a kind the character has their own of is another's ("Another
 * bard's Song of Rest"), with their own named (`beside`) so the sheet can say
 * the rule: a party with two bards may still tick it.
 */
export function restExtras(sheet: Pick<DerivedSheet, 'restHeals'>, edition: Edition): RestExtra[] {
  const own = ownRestExtras(sheet);
  const allies = allyRestExtras(edition).map((a) => {
    const mine = own.find((x) => x.group === a.group);
    return mine === undefined
      ? a
      : { ...a, source: a.source.replace(/^A /, 'Another '), beside: mine.source };
  });
  return [...own, ...allies];
}

/** An extra the player ticked, with the die picked for an ally's. */
export interface PickedExtra {
  source: string;
  dice?: string;
  amount?: number;
}

/**
 * The extras that heal, of those picked, each rolled (or its number taken)
 * and named for its source. The character's own are the best of each kind
 * already (`ownRestExtras`); an ally's ticked beside one is the player's
 * call, so both heal.
 */
export function rollRestExtras(
  picked: readonly PickedExtra[],
  rng?: (sides: number) => number,
): RollResult[] {
  return picked.flatMap((x) => {
    if (x.dice !== undefined) {
      return [
        roll(x.dice, { label: x.source, kind: 'heal', ...(rng === undefined ? {} : { rng }) }),
      ];
    }
    const amount = x.amount ?? 0;
    if (amount <= 0) return [];
    return [roll(String(amount), { label: x.source, kind: 'heal' })];
  });
}

/** What one source healed as a short rest ended: the hit points it brought, and what it rolled. */
export interface HealPart {
  gained: number;
  rolled: number;
}

/**
 * What a short rest healed, for its notice: the total the heals brought,
 * which the title leads with ("+13 HP"), and a line saying what the hit
 * points were before the rest and are now, as a snackbar's small line says
 * what came before ("From 14 to 27 of 31", or "Still 27 of 27" when they did
 * not move), with what the maximum held back ("14 rolled past full"). An
 * effect the rest ended (Aid) can move them too, which the notice names. Each
 * source's roll is in the roll history, one tap away, as the style guide puts
 * a breakdown. Undefined when no source healed.
 */
export function restHealWords(
  parts: readonly HealPart[],
  hp: { was: number; now: number; max: number },
): { total: number; line: string } | undefined {
  if (parts.length === 0) return undefined;
  const total = parts.reduce((sum, p) => sum + Math.max(0, p.gained), 0);
  const rolled = parts.reduce((sum, p) => sum + p.rolled, 0);
  const past = Math.max(0, rolled - total);
  const where =
    hp.was !== hp.now
      ? `From ${String(hp.was)} to ${String(hp.now)} of ${String(hp.max)}`
      : `Still ${String(hp.now)} of ${String(hp.max)}`;
  return { total, line: `${where}${past > 0 ? `, ${String(past)} rolled past full` : ''}` };
}
