import { afterEach, describe, expect, it, vi } from 'vitest';
import { observeLongTasks } from './longTasks';

type Callback = (list: {
  getEntries: () => Array<{ duration: number; startTime: number }>;
}) => void;

/** A stand-in for the browser's observer, which jsdom and Node do not have. */
function fakeObserver(types: string[]) {
  const state: { callback?: Callback; observed?: unknown; disconnected: boolean } = {
    disconnected: false,
  };
  class Fake {
    static supportedEntryTypes = types;
    constructor(callback: Callback) {
      state.callback = callback;
    }
    observe(options: unknown) {
      state.observed = options;
    }
    disconnect() {
      state.disconnected = true;
    }
  }
  vi.stubGlobal('PerformanceObserver', Fake);
  return state;
}

describe('observeLongTasks', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('does nothing where the browser reports no long tasks', () => {
    fakeObserver(['paint']);
    expect(observeLongTasks(vi.fn())).toBeUndefined();
  });

  it('does nothing without a PerformanceObserver', () => {
    vi.stubGlobal('PerformanceObserver', undefined);
    expect(observeLongTasks(vi.fn())).toBeUndefined();
  });

  it('logs only the tasks over 50 ms, and stops on request', () => {
    const state = fakeObserver(['longtask']);
    const log = vi.fn();
    const stop = observeLongTasks(log);
    expect(state.observed).toEqual({ type: 'longtask', buffered: true });
    state.callback?.({
      getEntries: () => [
        { duration: 50, startTime: 10 },
        { duration: 120.4, startTime: 2000.6 },
      ],
    });
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith('Long task: 120 ms at 2001 ms');
    stop?.();
    expect(state.disconnected).toBe(true);
  });
});
