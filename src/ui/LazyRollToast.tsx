import { Component, lazy, type ReactNode, Suspense, useState } from 'react';
import { rollLogStore } from '@/stores/rollLog';
import type { CritRuleSheet } from './RollToast';

/**
 * The roll toast, out of the entry chunk: it and its chip faces (with their
 * stylesheet) start loading as soon as the app's code runs, beside the first
 * page's own chunks, long before a roll can be made. Nothing shows until a
 * roll does, so there is nothing to flash.
 */
const loading = import('./RollToast');
/** The toast's code could not load. Set before the boundary below hears of it. */
let loadFailed = false;
loading.catch(() => {
  loadFailed = true;
});
const RollToast = lazy(() => loading.then((m) => ({ default: m.RollToast })));

/**
 * Where the toast's code could not load (offline on a first visit, before the
 * service worker has it): no toast, rather than the whole app's error page.
 * Rolls still land in the roll log and the dice tray's history. Any other
 * error from the toast goes on up, as it did when the toast was in the entry.
 */
class WithoutToast extends Component<
  { children: ReactNode },
  { error: { thrown: unknown } | null }
> {
  state: { error: { thrown: unknown } | null } = { error: null };

  static getDerivedStateFromError(thrown: unknown): { error: { thrown: unknown } } {
    return { error: { thrown } };
  }

  render() {
    if (this.state.error === null) return this.props.children;
    if (loadFailed) return null;
    throw this.state.error.thrown;
  }
}

/**
 * Mounts the roll toast for the app's shell. The toast shows only rolls made
 * after it mounts, so the roll log's place is kept from the shell's first
 * render: a roll made while the toast's code was still loading shows once it
 * lands, as it would have with the toast in the entry chunk.
 */
export function LazyRollToast({ ruleSheet }: { ruleSheet?: CritRuleSheet } = {}) {
  const [since] = useState(() => rollLogStore.getState().seq);
  return (
    <WithoutToast>
      <Suspense fallback={null}>
        <RollToast since={since} ruleSheet={ruleSheet} />
      </Suspense>
    </WithoutToast>
  );
}
