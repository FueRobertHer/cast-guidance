import { Component, lazy, type ReactNode, Suspense, useState } from 'react';
import { rollLogStore } from '@/stores/rollLog';

/**
 * The roll toast, out of the entry chunk: it and its chip faces (with their
 * stylesheet) start loading as soon as the app's code runs, beside the first
 * page's own chunks, long before a roll can be made. Nothing shows until a
 * roll does, so there is nothing to flash.
 */
const loading = import('./RollToast');
// Seen by the boundary below once rendered; until then, not an unhandled rejection.
loading.catch(() => undefined);
const RollToast = lazy(() => loading.then((m) => ({ default: m.RollToast })));

/**
 * Where the toast's code could not load (offline on a first visit, before the
 * service worker has it): no toast, rather than the whole app's error page.
 * Rolls still land in the roll log and the dice tray's history.
 */
class WithoutToast extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * Mounts the roll toast for the app's shell. The toast shows only rolls made
 * after it mounts, so the roll log's place is kept from the shell's first
 * render: a roll made while the toast's code was still loading shows once it
 * lands, as it would have with the toast in the entry chunk.
 */
export function LazyRollToast() {
  const [since] = useState(() => rollLogStore.getState().seq);
  return (
    <WithoutToast>
      <Suspense fallback={null}>
        <RollToast since={since} />
      </Suspense>
    </WithoutToast>
  );
}
