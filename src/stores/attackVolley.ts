import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

/**
 * A paid attack volley still in flight: a leveled spell of several attack
 * rolls (Scorching Ray's rays, Steel Wind Strike's targets) or a Flurry of
 * Blows, whose cost was spent with the first roll and whose later rolls cost
 * nothing. Cantrips never make one: they cost nothing to begin with.
 */
export interface AttackVolley {
  /** The row it was started from (a spell row's `castRowId`, or the Flurry's). */
  key: string;
  charId: string;
  kind: 'spell' | 'flurry';
  /** What is cast or used: "Scorching Ray", "Flurry of Blows". */
  label: string;
  /** What each roll is for, singular: `ray`, `target`, `strike`. */
  unit: string;
  total: number;
  /** Rolls made so far, the first included. */
  made: number;
  /** `total` is a most: the player may stop short. */
  upTo?: true;
  /** The slot level it was cast with, so each later roll's dice are that slot's. */
  slotLevel?: number;
  /** Whether a once-per-cast damage bonus (Empowered Evocation) has been added. */
  onceBonusUsed: boolean;
}

/**
 * The volleys in flight, by key, for as long as the app is open (as
 * `castLevels.ts` keeps cast levels). Never saved: a new turn, a rest, the
 * last roll or End clears one.
 */
export const attackVolleyStore = createStore<{
  volleys: Readonly<Record<string, AttackVolley>>;
}>(() => ({ volleys: {} }));

function without(
  volleys: Readonly<Record<string, AttackVolley>>,
  drop: (v: AttackVolley) => boolean,
): Readonly<Record<string, AttackVolley>> | undefined {
  const kept = Object.values(volleys).filter((v) => !drop(v));
  if (kept.length === Object.keys(volleys).length) return undefined;
  return Object.fromEntries(kept.map((v) => [v.key, v]));
}

/**
 * Starts a volley after its first roll (`made` is 1 unless given), replacing
 * any under the same key. One whose first roll was its last is not kept.
 */
export function startVolley(
  volley: Omit<AttackVolley, 'made' | 'onceBonusUsed'> & { made?: number; onceBonusUsed?: boolean },
): void {
  const started: AttackVolley = {
    ...volley,
    made: volley.made ?? 1,
    onceBonusUsed: volley.onceBonusUsed ?? false,
  };
  attackVolleyStore.setState((s) => {
    if (started.made >= started.total) {
      const left = without(s.volleys, (v) => v.key === started.key);
      return left === undefined ? s : { volleys: left };
    }
    return { volleys: { ...s.volleys, [started.key]: started } };
  });
}

/**
 * Counts one more roll of volley `key`, ending it with its last. Returns the
 * volley as it now stands (`made` counted), or undefined for none in flight.
 */
export function advanceVolley(key: string): AttackVolley | undefined {
  const at = attackVolleyStore.getState().volleys[key];
  if (at === undefined) return undefined;
  const next = { ...at, made: Math.min(at.total, at.made + 1) };
  if (next.made >= next.total) endVolley(key);
  else attackVolleyStore.setState((s) => ({ volleys: { ...s.volleys, [key]: next } }));
  return next;
}

/** Notes that volley `key`'s once-per-cast bonus has been added. */
export function markVolleyOnceUsed(key: string): void {
  attackVolleyStore.setState((s) => {
    const at = s.volleys[key];
    if (at === undefined || at.onceBonusUsed) return s;
    return { volleys: { ...s.volleys, [key]: { ...at, onceBonusUsed: true } } };
  });
}

/** Ends volley `key` early (End), or after its last roll. */
export function endVolley(key: string): void {
  attackVolleyStore.setState((s) => {
    const left = without(s.volleys, (v) => v.key === key);
    return left === undefined ? s : { volleys: left };
  });
}

/** Ends every volley of character `charId`: a new turn or a rest. */
export function clearCharVolleys(charId: string): void {
  attackVolleyStore.setState((s) => {
    const left = without(s.volleys, (v) => v.charId === charId);
    return left === undefined ? s : { volleys: left };
  });
}

/** The volley in flight under `key`, re-rendering as it moves on. */
export function useVolley(key: string): AttackVolley | undefined {
  return useStore(attackVolleyStore, (s) => s.volleys[key]);
}
