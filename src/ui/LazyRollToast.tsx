import { lazy, Suspense, useState } from 'react';
import { rollLogStore } from '@/stores/rollLog';

/**
 * The roll toast, out of the entry chunk: it and its chip faces (with their
 * stylesheet) load as the shell first renders, long before a roll can be
 * made. Nothing shows until a roll does, so there is nothing to flash.
 */
const RollToast = lazy(() => import('./RollToast').then((m) => ({ default: m.RollToast })));

/**
 * Mounts the roll toast for the app's shell. The toast shows only rolls made
 * after it mounts, so the roll log's place is kept from the shell's first
 * render: a roll made while the toast's code was still loading shows once it
 * lands, as it would have with the toast in the entry chunk.
 */
export function LazyRollToast() {
  const [since] = useState(() => rollLogStore.getState().seq);
  return (
    <Suspense fallback={null}>
      <RollToast since={since} />
    </Suspense>
  );
}
