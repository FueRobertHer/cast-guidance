/**
 * Who to tell when the stored homebrew changes.
 *
 * The repos announce every write to the homebrew tables once it has committed
 * (`announceHomebrewWrite` in `homebrewRepo.ts`), and the registry listens, so
 * no screen or repo has to remember to rebuild it after a write. Announced
 * after the commit, never from a Dexie hook: a hook runs before the write is
 * committed, so a rebuild it started could read the rows from before it.
 *
 * No imports, so the repos, the registry and a test can all reach it without
 * a cycle.
 */

const listeners = new Set<() => void>();

/**
 * The homebrew tables changed and the change is committed: tell every
 * listener, each isolated from the others. A listener that throws must not
 * keep the rest from hearing of it; logged rather than swallowed, as the
 * registry's own subscribers are.
 */
export function homebrewChanged(): void {
  for (const fn of [...listeners]) {
    try {
      fn();
    } catch (err) {
      console.error('a homebrew change subscriber threw', err);
    }
  }
}

/** Hear about every committed homebrew write. Returns the unsubscribe. */
export function onHomebrewChanged(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
