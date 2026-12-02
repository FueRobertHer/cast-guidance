// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CONDITION_MOTION_KEY, setAnimateConditions } from '@/lib/conditionMotion';
import { ConditionMotionSwitch } from './ConditionMotionSwitch';

const getSwitch = () => screen.getByRole('switch', { name: 'Animate condition effects' });
const checked = () => getSwitch().getAttribute('aria-checked');

beforeEach(() => localStorage.clear());

afterEach(() => {
  cleanup();
  act(() => setAnimateConditions(true));
});

describe('the "Animate condition effects" switch (WCAG 2.2.2)', () => {
  it('is on by default as a labelled switch with visible state words and description', () => {
    render(<ConditionMotionSwitch />);
    const control = getSwitch();
    expect(checked()).toBe('true');
    expect(control.textContent).toContain('On');
    const descId = control.getAttribute('aria-describedby');
    expect(descId).not.toBeNull();
    expect(document.getElementById(descId ?? '')?.textContent).toContain('Conditions keep moving');
  });

  it('turns off, remembers it, and turns back on leaving nothing stored', () => {
    render(<ConditionMotionSwitch />);
    fireEvent.click(getSwitch());
    expect(checked()).toBe('false');
    expect(getSwitch().textContent).toContain('Off');
    expect(localStorage.getItem(CONDITION_MOTION_KEY)).toBe('off');

    fireEvent.click(getSwitch());
    expect(checked()).toBe('true');
    expect(getSwitch().textContent).toContain('On');
    expect(localStorage.getItem(CONDITION_MOTION_KEY)).toBeNull();
  });

  it('starts off where this device chose it', () => {
    localStorage.setItem(CONDITION_MOTION_KEY, 'off');
    render(<ConditionMotionSwitch />);
    expect(checked()).toBe('false');
    expect(getSwitch().textContent).toContain('Off');
  });

  it('follows a choice made in another tab', () => {
    render(<ConditionMotionSwitch />);
    localStorage.setItem(CONDITION_MOTION_KEY, 'off');
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: CONDITION_MOTION_KEY }));
    });
    expect(checked()).toBe('false');
  });
});
