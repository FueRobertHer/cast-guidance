// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MULTI_ATTACK_BATCH_KEY, setMultiAttackBatch } from '@/lib/multiAttackPref';
import { MultiAttackSwitch } from './MultiAttackSwitch';

const getSwitch = () => screen.getByRole('switch', { name: 'Roll multi-attacks all at once' });
const checked = () => getSwitch().getAttribute('aria-checked');

beforeEach(() => localStorage.clear());

afterEach(() => {
  cleanup();
  act(() => setMultiAttackBatch(false));
});

describe('the "Roll multi-attacks all at once" switch', () => {
  it('is off by default, with words saying what it does', () => {
    render(<MultiAttackSwitch />);
    expect(checked()).toBe('false');
    expect(getSwitch().textContent).toContain('Off');
    const descId = getSwitch().getAttribute('aria-describedby');
    expect(document.getElementById(descId ?? '')?.textContent).toBe(
      'Roll all rays, beams or remaining attacks together instead of one by one. You can still switch for one roll.',
    );
  });

  it('turns on, keeps it on this device, and turns off leaving nothing stored', () => {
    render(<MultiAttackSwitch />);
    fireEvent.click(getSwitch());
    expect(checked()).toBe('true');
    expect(localStorage.getItem(MULTI_ATTACK_BATCH_KEY)).toBe('1');
    fireEvent.click(getSwitch());
    expect(checked()).toBe('false');
    expect(localStorage.getItem(MULTI_ATTACK_BATCH_KEY)).toBeNull();
  });

  it('follows a choice made in another tab', () => {
    render(<MultiAttackSwitch />);
    localStorage.setItem(MULTI_ATTACK_BATCH_KEY, '1');
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: MULTI_ATTACK_BATCH_KEY }));
    });
    expect(checked()).toBe('true');
  });
});
