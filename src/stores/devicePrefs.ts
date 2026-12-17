import { TABLE_RULE_IDS } from '@/engine/tableRuleDefs';
import { conditionMotionPref } from '@/lib/conditionMotion';
import type { DevicePref } from '@/lib/devicePref';
import { multiAttackBatchPref } from '@/lib/multiAttackPref';
import { showSavesPref } from '@/lib/playPrefs';
import { quickRollPref } from '@/lib/quickRoll';
import { isValidRollToastDismissRaw, rollToastDismissPref } from '@/lib/rollToastDismissPref';
import { setThemeChoice, THEME_KEY, type ThemeChoice } from '@/lib/theme';
import { rememberWeaponModePref } from '@/lib/weaponModePref';
import { ONBOARDING_KEY, onboardingStore } from './onboarding';
import { tableRulePrefs } from './tableRules';

/**
 * A preference of this device that a full backup carries: its `localStorage`
 * key, and how a backed-up text is brought back so open screens follow at
 * once (a restore does not reload the app).
 */
export interface BackedUpPref {
  readonly key: string;
  /** `null` is a key the backup does not hold: the preference goes back to its default. */
  restore(raw: string | null): void;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * A preference brought back through its own setter, so open screens follow at
 * once. Text `accepts` refuses leaves the choice as it is.
 */
function restoring<T>(
  pref: DevicePref<T>,
  accepts: (raw: string) => boolean = () => true,
): BackedUpPref {
  return {
    key: pref.key,
    restore(raw) {
      if (raw === null || accepts(raw)) pref.set(pref.parse(raw));
    },
  };
}

const themePref: BackedUpPref = {
  key: THEME_KEY,
  restore(raw) {
    if (raw === null) {
      localStorage.removeItem(THEME_KEY);
    } else if (raw === 'system' || raw === 'light' || raw === 'dark') {
      if (typeof document !== 'undefined') setThemeChoice(raw as ThemeChoice);
      else localStorage.setItem(THEME_KEY, raw);
    }
  },
};

const onboardingPref: BackedUpPref = {
  key: ONBOARDING_KEY,
  restore(raw) {
    if (raw === null) {
      onboardingStore.getState().reopen();
      return;
    }
    localStorage.setItem(ONBOARDING_KEY, raw);
    try {
      const parsed: unknown = JSON.parse(raw);
      if (isPlainObject(parsed) && parsed.v === 1) onboardingStore.setState({ dismissed: true });
    } catch {
      // Leave store as-is for unreadable JSON.
    }
  },
};

/**
 * Every preference a backup carries, in the order it exports them. Written out
 * rather than gathered as modules load, so a backup taken before a screen has
 * opened still holds them all; `devicePrefs.test.ts` fails when a `devicePref(`
 * call is missing here. Which Play sections a character has folded stays on its
 * device and is not carried.
 */
export const BACKED_UP_PREFS: readonly BackedUpPref[] = [
  themePref,
  restoring(conditionMotionPref),
  onboardingPref,
  restoring(quickRollPref),
  restoring(rememberWeaponModePref),
  restoring(multiAttackBatchPref),
  // Only `off` or whole seconds from 2 to 60; anything else is left alone.
  restoring(rollToastDismissPref, isValidRollToastDismissRaw),
  // One setting for every character.
  restoring(showSavesPref),
  // A value the rule does not have is left alone, as one from a newer build.
  ...TABLE_RULE_IDS.map((id) =>
    restoring(tableRulePrefs[id], (raw) => tableRulePrefs[id].parse(raw) !== undefined),
  ),
];
