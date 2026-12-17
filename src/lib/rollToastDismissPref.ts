import { devicePref } from './devicePref';

/**
 * "Auto-dismiss roll results" in Settings: how long a finished roll result
 * stays before it hides itself, or `'off'` to keep it until it is closed.
 * Prompts and results with an offer still to decide never hide on a timer.
 * On by default at 6 seconds. A preference of this device, as Quick Roll is,
 * carried in a full backup.
 *
 * The choice is a plain number or `'off'`, never an object, so
 * `useSyncExternalStore` sees the same value until it changes.
 */
export const ROLL_TOAST_DISMISS_KEY = 'cast-guidance:roll-toast-dismiss';

export const DEFAULT_ROLL_TOAST_SECONDS = 6;
export const MIN_ROLL_TOAST_SECONDS = 2;
export const MAX_ROLL_TOAST_SECONDS = 60;
/** The lengths Settings offers as one tap each; any other is a custom one. */
export const ROLL_TOAST_PRESETS = [4, 6, 10] as const;

/** Seconds before a finished result hides, or `'off'` to keep it open. */
export type RollToastDismiss = number | 'off';

/** Whether a stored text is a choice: `'off'`, or whole seconds from 2 to 60. */
export function isValidRollToastDismissRaw(raw: string): boolean {
  if (raw === 'off') return true;
  if (!/^\d+$/.test(raw)) return false;
  const seconds = Number(raw);
  return seconds >= MIN_ROLL_TOAST_SECONDS && seconds <= MAX_ROLL_TOAST_SECONDS;
}

/** Whole seconds from 2 to 60; a number that is not finite is the default. */
export function clampRollToastSeconds(seconds: number): number {
  if (!Number.isFinite(seconds)) return DEFAULT_ROLL_TOAST_SECONDS;
  return Math.min(MAX_ROLL_TOAST_SECONDS, Math.max(MIN_ROLL_TOAST_SECONDS, Math.round(seconds)));
}

export const rollToastDismissPref = devicePref<RollToastDismiss>({
  key: ROLL_TOAST_DISMISS_KEY,
  parse: (raw) => {
    if (raw === null || !isValidRollToastDismissRaw(raw)) return DEFAULT_ROLL_TOAST_SECONDS;
    return raw === 'off' ? 'off' : Number(raw);
  },
  serialize: (choice) => {
    if (choice === 'off') return 'off';
    const seconds = clampRollToastSeconds(choice);
    return seconds === DEFAULT_ROLL_TOAST_SECONDS ? null : String(seconds);
  },
  fallback: DEFAULT_ROLL_TOAST_SECONDS,
});

/** How long finished roll results stay on this device, or `'off'`. */
export function getRollToastDismiss(): RollToastDismiss {
  return rollToastDismissPref.get();
}

/** Sets how long finished roll results stay, and tells the screens that show it. */
export function setRollToastDismiss(choice: RollToastDismiss): void {
  rollToastDismissPref.set(choice);
}

/** How long finished roll results stay, re-rendering when it changes here or in another tab. */
export function useRollToastDismiss(): RollToastDismiss {
  return rollToastDismissPref.use();
}
