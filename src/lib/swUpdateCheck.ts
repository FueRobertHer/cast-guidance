import { isOnline } from '@/lib/useOnline';

/** Shortest gap between foreground or reconnect checks (1 minute). */
export const SW_UPDATE_THROTTLE_MS = 60_000;

/** How often an open, visible app checks on its own (30 minutes). */
export const SW_UPDATE_INTERVAL_MS = 30 * 60_000;

export interface UpdatableSwRegistration {
  readonly installing: ServiceWorker | null;
  readonly waiting: ServiceWorker | null;
  update(): Promise<unknown>;
}

export interface SwUpdateCheckOptions {
  /** Minimum wait between checks. Defaults to {@link SW_UPDATE_THROTTLE_MS}. */
  throttleMs?: number;
  /** Periodic interval while visible. Defaults to {@link SW_UPDATE_INTERVAL_MS}. */
  intervalMs?: number;
  /** Clock source, for tests. Defaults to `Date.now`. */
  now?: () => number;
}

/**
 * Keeps an open app checking for a new service worker without waiting for a
 * full page reload: when the app returns to the foreground, when the device
 * comes back online, and periodically while it stays open and visible.
 *
 * Returns a cleanup that removes the listeners and timer.
 */
export function installSwUpdateChecks(
  registration: UpdatableSwRegistration,
  options: SwUpdateCheckOptions = {},
): () => void {
  const throttleMs = options.throttleMs ?? SW_UPDATE_THROTTLE_MS;
  const intervalMs = options.intervalMs ?? SW_UPDATE_INTERVAL_MS;
  const now = options.now ?? (() => Date.now());

  // An online load just asked the browser to check sw.js, so start the
  // throttle window now; an offline boot could not check, so the first
  // reconnect checks right away.
  let lastCheck = isOnline() ? now() : Number.NEGATIVE_INFINITY;
  let inFlight = false;

  const check = () => {
    if (inFlight) return;
    if (document.visibilityState !== 'visible') return;
    if (!isOnline()) return;
    if (registration.installing || registration.waiting) return;
    const current = now();
    if (current - lastCheck < throttleMs) return;
    lastCheck = current;
    inFlight = true;
    try {
      Promise.resolve(registration.update())
        .catch(() => undefined)
        .finally(() => {
          inFlight = false;
        });
    } catch {
      inFlight = false;
    }
  };

  const onVisibilityChange = () => {
    if (document.visibilityState === 'visible') check();
  };

  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('online', check);
  const timer = window.setInterval(check, intervalMs);

  return () => {
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('online', check);
    window.clearInterval(timer);
  };
}
