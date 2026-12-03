/**
 * Where the "Quick roll" choice is kept on this device; the behaviour is in
 * `quickRoll.ts`. A module of its own, with no imports, so the entry point can
 * move the old key at startup without loading the dice.
 */

/**
 * A preference of this device, not character data, so it lives in
 * localStorage like the theme and condition-motion preferences. Under a
 * `cast-guidance:` key, so a full backup carries it and Reset app data clears it.
 */
export const QUICK_ROLL_KEY = 'cast-guidance:quick-roll';

/**
 * Where earlier builds kept the choice. Neither a backup nor Reset reached it;
 * {@link moveQuickRollKey} brings it across.
 */
export const LEGACY_QUICK_ROLL_KEY = 'cg.quickRoll';

/** Whether a stored Quick Roll value means on: `'1'`, or `'true'` / `'on'` set by hand. */
export function quickRollStoredOn(stored: string | null): boolean {
  return stored === '1' || stored === 'true' || stored === 'on';
}

/**
 * Brings a choice stored under {@link LEGACY_QUICK_ROLL_KEY} across to
 * {@link QUICK_ROLL_KEY}, once at startup before anything reads it. Run on
 * every start rather than once for good: a tab still on an older build can
 * write the old key again. The old key holds a value only when that build last
 * turned Quick Roll on, so an on there turns it on here. The new key is written
 * before the old one goes, so a refused write leaves the old key for next time.
 */
export function moveQuickRollKey(): void {
  try {
    const legacy = localStorage.getItem(LEGACY_QUICK_ROLL_KEY);
    if (legacy === null) return;
    if (quickRollStoredOn(legacy)) localStorage.setItem(QUICK_ROLL_KEY, '1');
    localStorage.removeItem(LEGACY_QUICK_ROLL_KEY);
  } catch {
    // Blocked or full: the old key stays for the next start.
  }
}
