import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

/**
 * What the roll toast tells the rest of the app, kept apart from the toast so
 * a reader (the dice button, the sheet) never pulls the toast's code into its
 * own chunk.
 *
 * - `hasPrimary`: the toast shows a forward action in its bottom-right corner
 *   (Roll, Damage, Next attack). The floating dice button steps down to an
 *   outline while it does, so the screen has one loud button at a time. The
 *   toast's shell sets it while mounted and clears it as it goes.
 * - `dismissed`: counts the times the toast was told to go without a word (the
 *   sheet it belonged to closed, or another character opened), so an
 *   undecided result never outlives the sheet whose dice it offers.
 */
export interface RollToastUiState {
  hasPrimary: boolean;
  dismissed: number;
  setHasPrimary(hasPrimary: boolean): void;
  /** Closes whatever result the toast shows. */
  dismiss(): void;
}

export const rollToastUiStore = createStore<RollToastUiState>((set) => ({
  hasPrimary: false,
  dismissed: 0,
  setHasPrimary: (hasPrimary) => set((s) => (s.hasPrimary === hasPrimary ? s : { hasPrimary })),
  dismiss: () => set((s) => ({ dismissed: s.dismissed + 1 })),
}));

export function useRollToastUi<T>(selector: (state: RollToastUiState) => T): T {
  return useStore(rollToastUiStore, selector);
}
