import { lazy } from 'react';
import { LazyRollToast } from '@/ui/LazyRollToast';

/**
 * The sheet the roll toast's critical hit chip opens: the table rule sheet
 * from Settings, loaded only when a crit's chip is first used. The toast is in
 * `src/ui`, which does not reach into features, so the shell hands it over.
 */
const CritRuleSheet = lazy(() =>
  import('@/features/settings/RuleSheet').then((m) => ({ default: m.RuleSheet })),
);

/** The roll toast, as the app's shell mounts it. */
export function RollToastMount() {
  return <LazyRollToast ruleSheet={CritRuleSheet} />;
}
