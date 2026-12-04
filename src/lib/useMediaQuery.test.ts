// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useMediaQuery } from './useMediaQuery';

const was = window.matchMedia;
afterEach(() => {
  window.matchMedia = was;
});

/** A `matchMedia` whose one query can change its answer, as a resized window would. */
function stub(query: string, matches: boolean) {
  const listeners = new Set<() => void>();
  let now = matches;
  window.matchMedia = ((q: string) => ({
    get matches() {
      return q === query && now;
    },
    media: q,
    addEventListener: (_: string, l: () => void) => listeners.add(l),
    removeEventListener: (_: string, l: () => void) => listeners.delete(l),
  })) as unknown as typeof window.matchMedia;
  return {
    listeners,
    change(to: boolean) {
      now = to;
      act(() => {
        for (const l of listeners) l();
      });
    },
  };
}

describe('useMediaQuery', () => {
  it('is false where matchMedia is missing', () => {
    // jsdom's own window has none.
    Reflect.deleteProperty(window, 'matchMedia');
    const { result } = renderHook(() => useMediaQuery('(min-width: 64rem)'));
    expect(result.current).toBe(false);
  });

  it('answers the query from the first render', () => {
    stub('(min-width: 64rem)', true);
    expect(renderHook(() => useMediaQuery('(min-width: 64rem)')).result.current).toBe(true);
    expect(renderHook(() => useMediaQuery('(min-width: 90rem)')).result.current).toBe(false);
  });

  it('follows a change, and stops listening on unmount', () => {
    const media = stub('(min-width: 64rem)', false);
    const { result, unmount } = renderHook(() => useMediaQuery('(min-width: 64rem)'));
    expect(result.current).toBe(false);
    media.change(true);
    expect(result.current).toBe(true);
    media.change(false);
    expect(result.current).toBe(false);
    expect(media.listeners.size).toBe(1);
    unmount();
    expect(media.listeners.size).toBe(0);
  });
});
