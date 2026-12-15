// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  isMultiAttackBatch,
  MULTI_ATTACK_BATCH_KEY,
  setMultiAttackBatch,
  useMultiAttackBatch,
} from './multiAttackPref';

beforeEach(() => localStorage.clear());

afterEach(() => {
  cleanup();
  act(() => setMultiAttackBatch(false));
});

function Shown() {
  return createElement('span', null, useMultiAttackBatch() ? 'batch' : 'one by one');
}

describe('the multi-attack batch preference', () => {
  it('is off by default, rolling one by one', () => {
    expect(isMultiAttackBatch()).toBe(false);
    expect(localStorage.getItem(MULTI_ATTACK_BATCH_KEY)).toBeNull();
  });

  it('keeps on as "1" and leaves nothing stored when off', () => {
    setMultiAttackBatch(true);
    expect(isMultiAttackBatch()).toBe(true);
    expect(localStorage.getItem(MULTI_ATTACK_BATCH_KEY)).toBe('1');
    setMultiAttackBatch(false);
    expect(isMultiAttackBatch()).toBe(false);
    expect(localStorage.getItem(MULTI_ATTACK_BATCH_KEY)).toBeNull();
  });

  it('re-renders on a change here and in another tab', () => {
    render(createElement(Shown));
    expect(screen.getByText('one by one')).toBeTruthy();
    act(() => setMultiAttackBatch(true));
    expect(screen.getByText('batch')).toBeTruthy();
    localStorage.removeItem(MULTI_ATTACK_BATCH_KEY);
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: MULTI_ATTACK_BATCH_KEY }));
    });
    expect(screen.getByText('one by one')).toBeTruthy();
  });
});
