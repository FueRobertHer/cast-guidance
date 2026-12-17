// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  clampRollToastSeconds,
  DEFAULT_ROLL_TOAST_SECONDS,
  getRollToastDismiss,
  isValidRollToastDismissRaw,
  MAX_ROLL_TOAST_SECONDS,
  MIN_ROLL_TOAST_SECONDS,
  ROLL_TOAST_DISMISS_KEY,
  ROLL_TOAST_PRESETS,
  type RollToastDismiss,
  rollToastDismissPref,
  setRollToastDismiss,
  useRollToastDismiss,
} from './rollToastDismissPref';

beforeEach(() => localStorage.clear());

afterEach(() => {
  cleanup();
  act(() => setRollToastDismiss(DEFAULT_ROLL_TOAST_SECONDS));
});

function Shown() {
  return createElement('span', null, String(useRollToastDismiss()));
}

describe('the roll toast auto-dismiss preference', () => {
  it('is on at 6 seconds by default, with nothing stored', () => {
    expect(DEFAULT_ROLL_TOAST_SECONDS).toBe(6);
    expect(MIN_ROLL_TOAST_SECONDS).toBe(2);
    expect(MAX_ROLL_TOAST_SECONDS).toBe(60);
    expect(ROLL_TOAST_PRESETS).toEqual([4, 6, 10]);
    expect(getRollToastDismiss()).toBe(6);
    expect(localStorage.getItem(ROLL_TOAST_DISMISS_KEY)).toBeNull();
  });

  it('accepts off and whole seconds from 2 to 60, and nothing else', () => {
    for (const raw of ['off', '2', '6', '10', '45', '60']) {
      expect(isValidRollToastDismissRaw(raw), raw).toBe(true);
    }
    for (const raw of ['', 'on', 'Off', '0', '1', '61', '100', '2.5', '-4', ' 6', '6 ', '1e1']) {
      expect(isValidRollToastDismissRaw(raw), raw).toBe(false);
    }
  });

  it('reads a missing or unreadable key as the default, off as off and seconds as a number', () => {
    const { parse } = rollToastDismissPref;
    expect(parse(null)).toBe(6);
    expect(parse('off')).toBe('off');
    expect(parse('2')).toBe(2);
    expect(parse('60')).toBe(60);
    for (const raw of ['', 'never', '1', '61', '7.5', 'NaN']) expect(parse(raw), raw).toBe(6);
  });

  it('keeps off as "off", another length as its seconds, and the default as no key', () => {
    setRollToastDismiss('off');
    expect(getRollToastDismiss()).toBe('off');
    expect(localStorage.getItem(ROLL_TOAST_DISMISS_KEY)).toBe('off');
    setRollToastDismiss(10);
    expect(getRollToastDismiss()).toBe(10);
    expect(localStorage.getItem(ROLL_TOAST_DISMISS_KEY)).toBe('10');
    setRollToastDismiss(6);
    expect(getRollToastDismiss()).toBe(6);
    expect(localStorage.getItem(ROLL_TOAST_DISMISS_KEY)).toBeNull();
  });

  it('rounds and clamps what it keeps to whole seconds from 2 to 60', () => {
    const kept = (choice: RollToastDismiss) => {
      setRollToastDismiss(choice);
      return localStorage.getItem(ROLL_TOAST_DISMISS_KEY);
    };
    expect(kept(0)).toBe('2');
    expect(kept(1.4)).toBe('2');
    expect(kept(7.6)).toBe('8');
    expect(kept(99)).toBe('60');
    expect(kept(Number.NaN)).toBeNull();
    expect(kept(Number.POSITIVE_INFINITY)).toBeNull();
    expect(clampRollToastSeconds(5.5)).toBe(6);
    expect(clampRollToastSeconds(-3)).toBe(2);
  });

  it('gives the same value on every read, so a hook does not loop', () => {
    setRollToastDismiss(15);
    expect(Object.is(getRollToastDismiss(), getRollToastDismiss())).toBe(true);
    setRollToastDismiss('off');
    expect(Object.is(getRollToastDismiss(), getRollToastDismiss())).toBe(true);
  });

  it('re-renders on a change here and in another tab', () => {
    render(createElement(Shown));
    expect(screen.getByText('6')).toBeTruthy();
    act(() => setRollToastDismiss('off'));
    expect(screen.getByText('off')).toBeTruthy();
    localStorage.setItem(ROLL_TOAST_DISMISS_KEY, '20');
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: ROLL_TOAST_DISMISS_KEY }));
    });
    expect(screen.getByText('20')).toBeTruthy();
  });
});
