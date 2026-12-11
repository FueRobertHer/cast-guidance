/**
 * Development aid: log every main-thread task over 50 ms, so a slow tap or a
 * registry rebuild shows up while working (`PerformanceObserver` `longtask`,
 * the same threshold the browser uses). `main.tsx` loads this only behind
 * `import.meta.env.DEV`, so it is not in the production build.
 */

/** A `longtask` entry's length is at least this, in ms, by the platform's definition. */
export const LONG_TASK_MS = 50;

/**
 * Start logging long tasks to the console. Returns a stop function, or
 * undefined where the browser has no `longtask` entries (Safari, Firefox).
 */
export function observeLongTasks(
  log: (message: string) => void = (message) => console.warn(message),
): (() => void) | undefined {
  if (typeof PerformanceObserver === 'undefined') return undefined;
  if (!PerformanceObserver.supportedEntryTypes?.includes('longtask')) return undefined;
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (entry.duration > LONG_TASK_MS) {
        log(`Long task: ${Math.round(entry.duration)} ms at ${Math.round(entry.startTime)} ms`);
      }
    }
  });
  observer.observe({ type: 'longtask', buffered: true });
  return () => observer.disconnect();
}
