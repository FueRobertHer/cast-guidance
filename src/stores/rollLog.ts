import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import type { RollResult } from '@/dice/types';

const MAX_LOG = 100;

export interface RollLogState {
  rolls: RollResult[];
  /** Monotonic counter: toast trigger even when totals repeat. */
  seq: number;
  append(result: RollResult): void;
  /**
   * Several rolls landed together (attacks rolled all at once), in the order
   * made, as one change: the last given is the newest.
   */
  appendMany(results: readonly RollResult[]): void;
  /** Remove one entry (accidental clicks) by its assigned `id`. */
  remove(id: string): void;
  /** Put a roll in place of the entry with its `id` (a die added after the roll). Says nothing new. */
  replace(result: RollResult): void;
  clear(): void;
}

export const rollLogStore = createStore<RollLogState>((set) => ({
  rolls: [],
  seq: 0,
  append: (result) =>
    set((s) => ({
      // Stamp a collision-proof id so same-millisecond rolls stay distinct.
      rolls: [{ ...result, id: result.id ?? crypto.randomUUID() }, ...s.rolls].slice(0, MAX_LOG),
      seq: s.seq + 1,
    })),
  appendMany: (results) =>
    set((s) => ({
      rolls: [
        ...results.map((r) => ({ ...r, id: r.id ?? crypto.randomUUID() })).reverse(),
        ...s.rolls,
      ].slice(0, MAX_LOG),
      seq: s.seq + 1,
    })),
  remove: (id) => set((s) => ({ rolls: s.rolls.filter((r) => r.id !== id) })),
  replace: (result) =>
    set((s) => ({ rolls: s.rolls.map((r) => (r.id === result.id ? result : r)) })),
  clear: () => set({ rolls: [] }),
}));

export function useRollLog<T>(selector: (s: RollLogState) => T): T {
  return useStore(rollLogStore, selector);
}
