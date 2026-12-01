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
  /** Ticked as the sheet opens. */
  ticked: boolean;
  /** An ally's (a bard's song), whose die the player may pick. */
  ally?: { dice: readonly string[] };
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
 * ally's of a kind they lack. A bard needs no other bard's song, which would
 * give one die either way, the better of the two.
 */
export function restExtras(sheet: Pick<DerivedSheet, 'restHeals'>, edition: Edition): RestExtra[] {
  const own = ownRestExtras(sheet);
  const allies = allyRestExtras(edition).filter((a) => !own.some((x) => x.group === a.group));
  return [...own, ...allies];
}

/** An extra the player ticked, with the die picked for an ally's. */
export interface PickedExtra {
  source: string;
  group: string;
  dice?: string;
  amount?: number;
}

/**
 * The extras that heal, of those picked: the best of each group, so a bard's
 * own song and another's give one die. Each is rolled (or its number taken)
 * and named for its source.
 */
export function rollRestExtras(
  picked: readonly PickedExtra[],
  rng?: (sides: number) => number,
): RollResult[] {
  const best = new Map<string, PickedExtra>();
  for (const x of picked) {
    const was = best.get(x.group);
    if (was === undefined || extraWorth(x) > extraWorth(was)) best.set(x.group, x);
  }
  return [...best.values()].flatMap((x) => {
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
