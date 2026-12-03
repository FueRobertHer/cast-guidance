// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setQuickRoll } from '@/lib/quickRoll';
import { QUICK_ROLL_KEY } from '@/lib/quickRollKey';
import { QuickRollSwitch } from './QuickRollSwitch';

const getSwitch = () => screen.getByRole('switch', { name: 'Quick roll' });
const checked = () => getSwitch().getAttribute('aria-checked');

beforeEach(() => localStorage.clear());

afterEach(() => {
  cleanup();
  act(() => setQuickRoll(false));
});

describe('the "Quick roll" switch', () => {
  it('is off by default as a labelled switch with visible state words and helper text', () => {
    render(<QuickRollSwitch />);
    const control = getSwitch();
    expect(checked()).toBe('false');
    expect(control.textContent).toContain('Off');
    const descId = control.getAttribute('aria-describedby');
    expect(descId).not.toBeNull();
    expect(document.getElementById(descId ?? '')?.textContent).toBe(
      'Tap once for a normal roll. Right-click or hold for advantage or disadvantage.',
    );
  });

  it('turns on, remembers it on this device, and turns back off leaving nothing stored', () => {
    render(<QuickRollSwitch />);
    fireEvent.click(getSwitch());
    expect(checked()).toBe('true');
    expect(getSwitch().textContent).toContain('On');
    expect(localStorage.getItem(QUICK_ROLL_KEY)).toBe('1');

    fireEvent.click(getSwitch());
    expect(checked()).toBe('false');
    expect(getSwitch().textContent).toContain('Off');
    expect(localStorage.getItem(QUICK_ROLL_KEY)).toBeNull();
  });

  it('starts on when this device already enabled it', () => {
    localStorage.setItem(QUICK_ROLL_KEY, '1');
    render(<QuickRollSwitch />);
    expect(checked()).toBe('true');
    expect(getSwitch().textContent).toContain('On');
  });

  it('follows a choice made in another tab', () => {
    render(<QuickRollSwitch />);
    localStorage.setItem(QUICK_ROLL_KEY, '1');
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: QUICK_ROLL_KEY }));
    });
    expect(checked()).toBe('true');
  });
});
