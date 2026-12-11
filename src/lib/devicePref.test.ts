// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { devicePref, devicePrefFamily } from './devicePref';

const flag = devicePref<boolean>({
  key: 'cast-guidance:test-flag',
  parse: (raw) => raw === '1',
  serialize: (on) => (on ? '1' : null),
  fallback: false,
});

function Probe() {
  return createElement('span', { 'data-testid': 'flag' }, String(flag.use()));
}

function storageEvent(key: string | null): void {
  window.dispatchEvent(new StorageEvent('storage', { key }));
}

beforeEach(() => {
  localStorage.clear();
  flag.set(false);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('devicePref', () => {
  it('reads, writes and removes through storage', () => {
    expect(flag.get()).toBe(false);
    flag.set(true);
    expect(localStorage.getItem(flag.key)).toBe('1');
    expect(flag.get()).toBe(true);
    flag.set(false);
    expect(localStorage.getItem(flag.key)).toBeNull();
  });

  it('keeps a refused write in memory, and reads the fallback when storage cannot be read', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(flag.get()).toBe(false);
    expect(() => flag.set(true)).not.toThrow();
    expect(flag.get()).toBe(true);
    expect(() => flag.set(false)).not.toThrow();
    expect(flag.get()).toBe(false);
  });

  it('follows another tab through the storage event, dropping what this tab kept', () => {
    render(createElement(Probe));
    expect(screen.getByTestId('flag').textContent).toBe('false');

    act(() => {
      localStorage.setItem(flag.key, '1');
      storageEvent(flag.key);
    });
    expect(screen.getByTestId('flag').textContent).toBe('true');

    // A write storage refused is replaced by what the other tab stored.
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementationOnce(() => {
      throw new Error('quota');
    });
    act(() => flag.set(false));
    expect(flag.get()).toBe(false);
    act(() => {
      localStorage.setItem(flag.key, '1');
      storageEvent(flag.key);
    });
    expect(flag.get()).toBe(true);
  });

  it('ignores another key, and follows a cleared storage', () => {
    render(createElement(Probe));
    act(() => {
      localStorage.setItem(flag.key, '1');
      storageEvent('cast-guidance:other');
    });
    // Nothing told it: the rendered value is the one it last read.
    expect(screen.getByTestId('flag').textContent).toBe('false');
    act(() => {
      localStorage.clear();
      storageEvent(null);
    });
    expect(screen.getByTestId('flag').textContent).toBe('false');
  });

  it('shares one storage listener across every preference', () => {
    const add = vi.spyOn(window as Window, 'addEventListener');
    const other = devicePref<boolean>({
      key: 'cast-guidance:test-other',
      parse: (raw) => raw === '1',
      serialize: (on) => (on ? '1' : null),
      fallback: false,
    });
    const offA = flag.subscribe(() => {});
    const offB = other.subscribe(() => {});
    offA();
    offB();
    // The first test that subscribed added it; no later one adds another.
    expect(add.mock.calls.filter((call) => call[0] === 'storage')).toHaveLength(0);
  });
});

describe('devicePrefFamily', () => {
  const family = devicePrefFamily('cast-guidance:test-family:');

  it('keeps a refused write in memory and forgets a prefix from both', () => {
    family.write('cast-guidance:test-family:a:x', '1');
    family.write('cast-guidance:test-family:b:x', '1');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    family.write('cast-guidance:test-family:a:y', '2');
    expect(family.read('cast-guidance:test-family:a:y')).toBe('2');
    vi.restoreAllMocks();

    const onChange = vi.fn();
    const off = family.subscribe(onChange);
    family.forget('cast-guidance:test-family:a:');
    expect(onChange).toHaveBeenCalledTimes(1);
    off();
    expect(family.read('cast-guidance:test-family:a:x')).toBeNull();
    expect(family.read('cast-guidance:test-family:a:y')).toBeNull();
    expect(family.read('cast-guidance:test-family:b:x')).toBe('1');
  });
});
