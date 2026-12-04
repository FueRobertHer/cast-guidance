import { useCallback, useSyncExternalStore } from 'react';

/**
 * Whether the media query `query` matches, kept current as the window
 * changes. False where `matchMedia` is missing (tests' jsdom), as in
 * `prefersReducedMotion`.
 *
 * For a choice CSS cannot make: where an element sits in the DOM. Order alone
 * (CSS `order`) moves what is seen but not where focus goes, so a layout that
 * puts one card in a different place by width renders it in that place.
 */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (changed: () => void) => {
      if (typeof window.matchMedia !== 'function') return () => {};
      const list = window.matchMedia(query);
      list.addEventListener('change', changed);
      return () => list.removeEventListener('change', changed);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => typeof window.matchMedia === 'function' && window.matchMedia(query).matches,
  );
}
