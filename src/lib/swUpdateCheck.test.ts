// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  installSwUpdateChecks,
  SW_UPDATE_INTERVAL_MS,
  SW_UPDATE_THROTTLE_MS,
} from './swUpdateCheck';

interface MockRegistration {
  installing: ServiceWorker | null;
  waiting: ServiceWorker | null;
  update: ReturnType<typeof vi.fn<() => Promise<void>>>;
}

function setVisibility(state: DocumentVisibilityState): void {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value: state,
  });
}

function setOnline(online: boolean): void {
  Object.defineProperty(navigator, 'onLine', {
    configurable: true,
    value: online,
  });
}

function makeRegistration(overrides: Partial<MockRegistration> = {}): MockRegistration {
  const update = overrides.update ?? vi.fn<() => Promise<void>>(() => Promise.resolve());
  return {
    installing: overrides.installing ?? null,
    waiting: overrides.waiting ?? null,
    update,
  };
}

let release: (() => void) | undefined;

afterEach(() => {
  release?.();
  release = undefined;
  vi.useRealTimers();
  setVisibility('visible');
  setOnline(true);
});

describe('installSwUpdateChecks', () => {
  it('checks on visibilitychange after the throttle window and skips hidden transitions', async () => {
    vi.useFakeTimers();
    const reg = makeRegistration();
    release = installSwUpdateChecks(reg);

    // Still inside the initial throttle window after an online boot.
    document.dispatchEvent(new Event('visibilitychange'));
    expect(reg.update).not.toHaveBeenCalled();

    vi.advanceTimersByTime(SW_UPDATE_THROTTLE_MS);
    setVisibility('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(reg.update).not.toHaveBeenCalled();

    setVisibility('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(reg.update).toHaveBeenCalledTimes(1);

    // Let the first check settle so the next check tests throttling, not inFlight.
    await vi.advanceTimersByTimeAsync(0);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(reg.update).toHaveBeenCalledTimes(1);
  });

  it('checks right away when coming back online after an offline boot', () => {
    vi.useFakeTimers();
    setOnline(false);
    const reg = makeRegistration();
    release = installSwUpdateChecks(reg);

    // Still offline: foregrounding does nothing and does not start the throttle.
    document.dispatchEvent(new Event('visibilitychange'));
    expect(reg.update).not.toHaveBeenCalled();

    setOnline(true);
    window.dispatchEvent(new Event('online'));
    expect(reg.update).toHaveBeenCalledTimes(1);
  });

  it('checks on online when visible after the throttle, but not while hidden', () => {
    vi.useFakeTimers();
    const reg = makeRegistration();
    release = installSwUpdateChecks(reg);

    vi.advanceTimersByTime(SW_UPDATE_THROTTLE_MS);
    setVisibility('hidden');
    window.dispatchEvent(new Event('online'));
    expect(reg.update).not.toHaveBeenCalled();

    setVisibility('visible');
    window.dispatchEvent(new Event('online'));
    expect(reg.update).toHaveBeenCalledTimes(1);
  });

  it('checks periodically while open and visible, skipping hidden or offline ticks', async () => {
    vi.useFakeTimers();
    const reg = makeRegistration();
    release = installSwUpdateChecks(reg);

    await vi.advanceTimersByTimeAsync(SW_UPDATE_INTERVAL_MS);
    expect(reg.update).toHaveBeenCalledTimes(1);

    setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(SW_UPDATE_INTERVAL_MS);
    expect(reg.update).toHaveBeenCalledTimes(1);

    setVisibility('visible');
    setOnline(false);
    await vi.advanceTimersByTimeAsync(SW_UPDATE_INTERVAL_MS);
    expect(reg.update).toHaveBeenCalledTimes(1);

    setOnline(true);
    await vi.advanceTimersByTimeAsync(SW_UPDATE_INTERVAL_MS);
    expect(reg.update).toHaveBeenCalledTimes(2);
  });

  it('skips checking when a worker is already installing or waiting', () => {
    vi.useFakeTimers();
    const reg = makeRegistration({ installing: {} as ServiceWorker });
    release = installSwUpdateChecks(reg);

    vi.advanceTimersByTime(SW_UPDATE_THROTTLE_MS);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(reg.update).not.toHaveBeenCalled();

    reg.installing = null;
    reg.waiting = {} as ServiceWorker;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(reg.update).not.toHaveBeenCalled();

    reg.waiting = null;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(reg.update).toHaveBeenCalledTimes(1);
  });

  it('does not overlap in-flight checks and recovers after rejection or throw', async () => {
    vi.useFakeTimers();
    let resolveFirst!: () => void;
    const update = vi
      .fn<() => Promise<void>>()
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockRejectedValueOnce(new Error('offline'))
      .mockImplementationOnce(() => {
        throw new Error('invalid state');
      })
      .mockResolvedValueOnce(undefined);
    const reg = makeRegistration({ update });
    release = installSwUpdateChecks(reg);

    vi.advanceTimersByTime(SW_UPDATE_THROTTLE_MS);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(update).toHaveBeenCalledTimes(1);

    // Even past the throttle window, an in-flight check blocks a second one.
    vi.advanceTimersByTime(SW_UPDATE_THROTTLE_MS);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(update).toHaveBeenCalledTimes(1);

    resolveFirst();
    await Promise.resolve();
    await Promise.resolve();

    // Rejection is swallowed and does not leave inFlight stuck.
    vi.advanceTimersByTime(SW_UPDATE_THROTTLE_MS);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(update).toHaveBeenCalledTimes(2);
    await Promise.resolve();
    await Promise.resolve();

    // Synchronous throw is also caught and does not leave inFlight stuck.
    vi.advanceTimersByTime(SW_UPDATE_THROTTLE_MS);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(update).toHaveBeenCalledTimes(3);

    vi.advanceTimersByTime(SW_UPDATE_THROTTLE_MS);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(update).toHaveBeenCalledTimes(4);
  });

  it('stops listening and clears the interval on cleanup', () => {
    vi.useFakeTimers();
    const reg = makeRegistration();
    release = installSwUpdateChecks(reg);
    release();
    release = undefined;

    vi.advanceTimersByTime(SW_UPDATE_INTERVAL_MS);
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('online'));
    expect(reg.update).not.toHaveBeenCalled();
  });
});
