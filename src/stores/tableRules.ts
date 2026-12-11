import { useSyncExternalStore } from 'react';
import { TABLE_RULES, type TableRuleChoices, type TableRuleId } from '@/engine/castGuidance';
import { TABLE_RULE_DEFS, TABLE_RULE_IDS } from '@/engine/tableRuleDefs';
import { type DevicePref, devicePref } from '@/lib/devicePref';

/**
 * The app's own table rules, chosen in Settings: one choice for the app, a
 * preference of this device like the theme, so each lives in localStorage
 * under its own key. A rule left unchosen is absent, which plays as written
 * for each character's edition; a character's own choice and a pack applied
 * to them come first (`engine/rules.ts`). The engine reads these through
 * `EngineContext.rules` (`data5e/engineAdapter.ts`).
 */
export type AppTableRules = Readonly<Partial<TableRuleChoices>>;

/** Each rule's key, as `engine/tableRuleDefs.ts` defines it. */
const keyOf = (id: TableRuleId) => TABLE_RULE_DEFS[id].key;

/** One preference per rule: the stored choice, or undefined when absent or not a known value. */
export const tableRulePrefs: Readonly<Record<TableRuleId, DevicePref<string | undefined>>> =
  Object.fromEntries(
    TABLE_RULE_IDS.map((id) => [
      id,
      devicePref<string | undefined>({
        key: keyOf(id),
        // Anything else stored there (an older or newer value) plays as written.
        parse: (raw) =>
          raw !== null && (TABLE_RULES[id] as readonly string[]).includes(raw) ? raw : undefined,
        serialize: (value) => value ?? null,
        fallback: undefined,
      }),
    ]),
  ) as Record<TableRuleId, DevicePref<string | undefined>>;

const EMPTY: AppTableRules = {};
let last: AppTableRules = EMPTY;

/** The app's choices, read now: the same object while nothing changed. */
export function appTableRules(): AppTableRules {
  const next: Record<string, string> = {};
  for (const id of TABLE_RULE_IDS) {
    const value = tableRulePrefs[id].get();
    if (value !== undefined) next[id] = value;
  }
  const same =
    TABLE_RULE_IDS.every((id) => next[id] === last[id]) &&
    Object.keys(next).length === Object.keys(last).length;
  if (!same) last = Object.keys(next).length === 0 ? EMPTY : next;
  return last;
}

/**
 * Choose a rule for the app, or (`undefined`) take the choice back: then a
 * pack made the app's default decides, else the rule plays as written.
 */
export function setAppTableRule<K extends TableRuleId>(
  id: K,
  value: TableRuleChoices[K] | undefined,
): void {
  tableRulePrefs[id].set(value);
}

/** Listen for the app's choices changing, here or in another tab. */
export function subscribeTableRules(onChange: () => void): () => void {
  const offs = TABLE_RULE_IDS.map((id) => tableRulePrefs[id].subscribe(onChange));
  return () => {
    for (const off of offs) off();
  };
}

/** The app's choices, re-rendering when they change here or in another tab. */
export function useAppTableRules(): AppTableRules {
  return useSyncExternalStore(subscribeTableRules, appTableRules, () => EMPTY);
}
