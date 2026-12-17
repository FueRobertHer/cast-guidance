import type { RollResult } from '@/dice/types';
import {
  asksAnything,
  type BatchHit,
  type BatchResult,
  batchMax,
  type DamageAsk,
  type DamageExtra,
  type HeldCast,
  heldRollStore,
  rollDamage,
  startsOn,
  weaponRoll,
} from '@/stores/heldRoll';
import { rollLogStore } from '@/stores/rollLog';

/**
 * Attacks rolled all at once (`RollBatch`), past their d20s: the prompt's
 * switch and count, the hits picked, and their damage, each hit's rolled on
 * its own. Loaded with the roll toast, never with the sheet.
 */

/** Rolls the waiting attacks all at once, or one by one. */
export function setHeldBatch(on: boolean): void {
  const { held } = heldRollStore.getState();
  // A volley that must roll first (Jim's Magic Missile) is never rolled one by one.
  if (!on && held?.batch?.requireBatch === true) return;
  if (held?.batch !== undefined && held.batchOn !== on)
    heldRollStore.setState({ held: { ...held, batchOn: on } });
}

/** One more or one fewer of the waiting batch's targets, from 1 to its most. */
export function stepHeldBatch(by: number): void {
  const { held } = heldRollStore.getState();
  if (held?.batch === undefined) return;
  const max = batchMax(held);
  const count = Math.max(1, Math.min(max, Math.min(held.batchCount ?? max, max) + by));
  if (count !== held.batchCount) heldRollStore.setState({ held: { ...held, batchCount: count } });
}

/** Which hits an extra rides on (`DamageExtra.per`): a paid one goes once. */
export function perOf(x: DamageExtra): 'hit' | 'first' | 'turn' {
  return x.per ?? (x.pay !== undefined || x.slot !== undefined || x.best === true ? 'turn' : 'hit');
}

/** A hit's damage rolls, by its place in the batch. */
export interface HitDamage {
  n: number;
  crit: boolean;
  rolls: RollResult[];
  /** The weapon's own part, before folded extras, for a 2014 Savage Attacker reroll. */
  weapon?: { terms: number; total: number } | undefined;
}

/**
 * The damage of the hits picked, each hit's own: its dice twice on its own
 * crit, under the table's rule, with the riders of every hit. What rides on
 * the first alone (a coating, a once-per-cast bonus) goes on the first hit,
 * as its crit says; what goes once a turn (Sneak Attack, a smite, Savage
 * Attacker's second roll) on the first crit, else the first hit. Each extra
 * is paid once, as the one hit it rides on rolls it.
 */
export function rollBatchDamage(
  ask: DamageAsk,
  on: readonly boolean[],
  hits: readonly BatchHit[],
  cast: HeldCast | undefined,
  picked: string | null,
): HitDamage[] {
  const crit = hits.findIndex((h) => h.crit);
  const once = Math.max(0, crit);
  return hits.map((h, j) => {
    const mask = ask.extras.map((x, i) => {
      const per = perOf(x);
      return on[i] === true && (per === 'hit' || (per === 'first' ? j === 0 : j === once));
    });
    const { rolls, weapon } = rollDamage({ ...ask, crit: h.crit }, mask, cast, picked, h.roll.id);
    return { n: h.n, crit: h.crit, rolls, weapon };
  });
}

/** The damage lands, every hit's at once, and the toast shows it in place of the hits. */
function landBatchDamage(groups: HitDamage[], was: BatchResult, ask?: DamageAsk): void {
  // The hits give way to their own damage first, so its landing replaces nothing.
  heldRollStore.setState({ batch: null });
  rollLogStore.getState().appendMany(groups.flatMap((g) => g.rolls));
  const first = groups[0];
  const r = ask?.reroll;
  const reroll =
    ask !== undefined && r !== undefined && first?.weapon !== undefined
      ? {
          source: r.source,
          used: r.used,
          terms: first.weapon.terms,
          total: first.weapon.total,
          weapon: () => weaponRoll({ ...ask, crit: first.crit }),
          pay: r.pay,
        }
      : undefined;
  heldRollStore.setState((s) => ({
    seq: s.seq + 1,
    batch: {
      seq: s.seq + 1,
      logSeq: rollLogStore.getState().seq,
      kind: 'damage',
      label: was.label,
      unit: was.unit,
      distinct: was.distinct,
      from: was.from,
      next: was.next,
      groups,
      ...(reroll === undefined ? {} : { reroll }),
    },
  }));
}

/**
 * The hits picked of the batch shown: their damage rolls at once when there
 * is nothing to choose, else the damage prompt asks first (an extra to add).
 */
export function rollBatchHits(selected: readonly boolean[]): void {
  const { batch } = heldRollStore.getState();
  if (batch?.kind !== 'hits') return;
  const ask = batch.damage?.();
  const hits = batch.rolls.flatMap((roll, i): BatchHit[] =>
    selected[i] === true ? [{ roll, n: i + 1, crit: roll.meta?.attack?.crit === true }] : [],
  );
  if (ask === undefined || hits.length === 0) return;
  const plain = { ...ask, crit: false };
  if (!asksAnything(plain)) {
    landBatchDamage(
      rollBatchDamage(plain, plain.extras.map(startsOn), hits, undefined, null),
      batch,
      plain,
    );
    return;
  }
  heldRollStore.setState((s) => ({
    seq: s.seq + 1,
    batch: { ...batch, picked: [...selected] },
    held: {
      seq: s.seq + 1,
      ask: null,
      cast: undefined,
      picked: null,
      onLanded: undefined,
      effects: [],
      from: batch.from,
      face: undefined,
      mode: 'normal',
      rollsIn: [],
      named: [],
      declared: [],
      foretold: null,
      damage: [],
      afterHit: undefined,
      hit: plain,
      hitOn: plain.extras.map(startsOn),
      batchHits: hits,
    },
  }));
}

/** The batch's damage prompt rolls: each hit's damage, under what it chose. */
export function rollHeldBatchDamage(): void {
  const { held, batch } = heldRollStore.getState();
  if (held?.hit == null || held.batchHits === undefined || batch == null) return;
  heldRollStore.setState({ held: null });
  landBatchDamage(
    rollBatchDamage(held.hit, held.hitOn, held.batchHits, held.cast, held.picked),
    batch,
    held.hit,
  );
}

/** Lets the batch on the toast go. */
export function closeBatch(): void {
  heldRollStore.setState({ batch: null });
}
