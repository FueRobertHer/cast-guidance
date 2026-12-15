// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { forgetPlayPrefs } from '@/lib/playPrefs';
import {
  noteWeaponMode,
  REMEMBER_WEAPON_MODE_KEY,
  setRememberWeaponMode,
  startingWeaponMode,
} from '@/lib/weaponModePref';
import { RememberWeaponModeSwitch } from './RememberWeaponModeSwitch';

const getSwitch = () => screen.getByRole('switch', { name: 'Remember weapon mode' });
const checked = () => getSwitch().getAttribute('aria-checked');

beforeEach(() => localStorage.clear());

afterEach(() => {
  cleanup();
  act(() => setRememberWeaponMode(false));
});

describe('the "Remember weapon mode" switch', () => {
  it('is off by default, with words saying what it does', () => {
    render(<RememberWeaponModeSwitch />);
    expect(checked()).toBe('false');
    expect(getSwitch().textContent).toContain('Off');
    const descId = getSwitch().getAttribute('aria-describedby');
    expect(document.getElementById(descId ?? '')?.textContent).toBe(
      'Each weapon starts one-handed, two-handed or thrown, as you last used it.',
    );
  });

  it('turns on, keeps it on this device, and turns off leaving nothing stored', () => {
    render(<RememberWeaponModeSwitch />);
    fireEvent.click(getSwitch());
    expect(checked()).toBe('true');
    expect(localStorage.getItem(REMEMBER_WEAPON_MODE_KEY)).toBe('1');
    fireEvent.click(getSwitch());
    expect(checked()).toBe('false');
    expect(localStorage.getItem(REMEMBER_WEAPON_MODE_KEY)).toBeNull();
  });

  it('follows a choice made in another tab', () => {
    render(<RememberWeaponModeSwitch />);
    localStorage.setItem(REMEMBER_WEAPON_MODE_KEY, '1');
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: REMEMBER_WEAPON_MODE_KEY }));
    });
    expect(checked()).toBe('true');
  });
});

describe('a remembered weapon mode', () => {
  const ALL = ['1h', '2h', 'thrown'] as const;

  it('starts one-handed and keeps nothing while the setting is off', () => {
    noteWeaponMode('c1', 'e1', '2h');
    expect(startingWeaponMode('c1', 'e1', ALL)).toBe('1h');
    expect(Object.keys(localStorage)).toEqual([]);
  });

  it('starts each weapon of each character on the way it was last used, while on', () => {
    setRememberWeaponMode(true);
    noteWeaponMode('c1', 'e1', '2h');
    noteWeaponMode('c1', 'e2', 'thrown');
    expect(startingWeaponMode('c1', 'e1', ALL)).toBe('2h');
    expect(startingWeaponMode('c1', 'e2', ALL)).toBe('thrown');
    expect(startingWeaponMode('c2', 'e1', ALL)).toBe('1h');
    // A way the weapon no longer has (it is not versatile now) starts one-handed.
    expect(startingWeaponMode('c1', 'e1', ['1h', 'thrown'])).toBe('1h');
    // Back to one-handed leaves no entry, and with none, no key.
    noteWeaponMode('c1', 'e1', '1h');
    noteWeaponMode('c1', 'e2', '1h');
    expect(Object.keys(localStorage)).toEqual([REMEMBER_WEAPON_MODE_KEY]);
  });

  it('goes with the character', () => {
    setRememberWeaponMode(true);
    noteWeaponMode('c1', 'e1', 'thrown');
    forgetPlayPrefs('c1');
    expect(startingWeaponMode('c1', 'e1', ALL)).toBe('1h');
  });

  it('reads a damaged entry as nothing remembered', () => {
    setRememberWeaponMode(true);
    localStorage.setItem('cast-guidance:play:c1:weaponModes', '{"e1":"sideways","e2":"2h"}');
    expect(startingWeaponMode('c1', 'e1', ALL)).toBe('1h');
    expect(startingWeaponMode('c1', 'e2', ALL)).toBe('2h');
    localStorage.setItem('cast-guidance:play:c1:weaponModes', 'not json');
    expect(startingWeaponMode('c1', 'e2', ALL)).toBe('1h');
  });
});
