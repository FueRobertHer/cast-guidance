// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ROLL_TOAST_DISMISS_KEY, setRollToastDismiss } from '@/lib/rollToastDismissPref';
import { RollToastDismissSetting } from './RollToastDismissSetting';

const getSwitch = () => screen.getByRole('switch', { name: 'Auto-dismiss roll results' });
const checked = () => getSwitch().getAttribute('aria-checked');
const delay = () => screen.queryByRole('group', { name: 'Auto-dismiss delay' });
const segment = (name: string) => screen.getByRole('button', { name });
const pressed = () =>
  screen
    .getAllByRole('button')
    .filter((b) => b.getAttribute('aria-pressed') === 'true')
    .map((b) => b.textContent);
const field = () => screen.queryByRole<HTMLInputElement>('textbox', { name: 'Seconds' });
const fieldValue = () => field()?.value;
const stored = () => localStorage.getItem(ROLL_TOAST_DISMISS_KEY);
const OFF_NOTE = 'Finished results stay open until you close them or make another roll.';
const CUSTOM_NOTE = 'Seconds (2 to 60). Pauses on hover or focus.';

beforeEach(() => localStorage.clear());

afterEach(() => {
  cleanup();
  act(() => setRollToastDismiss(6));
});

function type(value: string, how: 'blur' | 'enter') {
  const input = field();
  if (input === null) throw new Error('no Seconds field');
  fireEvent.change(input, { target: { value } });
  if (how === 'blur') fireEvent.blur(input);
  else fireEvent.keyDown(input, { key: 'Enter' });
}

describe('the "Auto-dismiss roll results" setting', () => {
  it('is on at 6 seconds by default, with words saying what it does', () => {
    render(<RollToastDismissSetting />);
    expect(checked()).toBe('true');
    const descId = getSwitch().getAttribute('aria-describedby');
    expect(document.getElementById(descId ?? '')?.textContent).toBe(
      'Hide finished results after a pause. Prompts and undecided offers stay open until you act or close them.',
    );
    expect(delay()).not.toBeNull();
    expect(pressed()).toEqual(['6 s']);
    expect(field()).toBeNull();
    expect(screen.queryByText(OFF_NOTE)).toBeNull();
    expect(stored()).toBeNull();
  });

  it('keeps a preset length, the default as no key', () => {
    render(<RollToastDismissSetting />);
    fireEvent.click(segment('4 s'));
    expect(stored()).toBe('4');
    expect(pressed()).toEqual(['4 s']);
    fireEvent.click(segment('10 s'));
    expect(stored()).toBe('10');
    fireEvent.click(segment('6 s'));
    expect(stored()).toBeNull();
    expect(pressed()).toEqual(['6 s']);
  });

  it('turns off, saying results stay open, and on again at the length chosen before', () => {
    render(<RollToastDismissSetting />);
    fireEvent.click(segment('10 s'));
    fireEvent.click(getSwitch());
    expect(checked()).toBe('false');
    expect(stored()).toBe('off');
    expect(screen.getByText(OFF_NOTE)).toBeTruthy();
    expect(delay()).toBeNull();
    fireEvent.click(getSwitch());
    expect(checked()).toBe('true');
    expect(stored()).toBe('10');
    expect(pressed()).toEqual(['10 s']);
    expect(screen.queryByText(OFF_NOTE)).toBeNull();
  });

  it('brings back a custom length after off and on', () => {
    localStorage.setItem(ROLL_TOAST_DISMISS_KEY, '25');
    render(<RollToastDismissSetting />);
    fireEvent.click(getSwitch());
    fireEvent.click(getSwitch());
    expect(stored()).toBe('25');
    expect(fieldValue()).toBe('25');
  });

  it('opens a 16px numeric field for Custom, saying the range', () => {
    render(<RollToastDismissSetting />);
    fireEvent.click(segment('Custom'));
    expect(pressed()).toEqual(['Custom']);
    const input = field();
    if (input === null) throw new Error('no Seconds field');
    expect(input.getAttribute('type')).toBe('text');
    expect(input.getAttribute('inputmode')).toBe('numeric');
    expect(input.className).toContain('text-input');
    expect(input.className).toContain('min-h-tap');
    expect(input.value).toBe('6');
    const noteId = input.getAttribute('aria-describedby');
    expect(document.getElementById(noteId ?? '')?.textContent).toBe(CUSTOM_NOTE);
    // Picking Custom alone keeps the length as it was.
    expect(stored()).toBeNull();
  });

  it('rounds and clamps what is typed to whole seconds from 2 to 60, on blur or Enter', () => {
    render(<RollToastDismissSetting />);
    fireEvent.click(segment('Custom'));
    const cases: Array<[string, 'blur' | 'enter', string]> = [
      ['25', 'blur', '25'],
      ['1', 'blur', '2'],
      ['99', 'enter', '60'],
      ['7.6', 'enter', '8'],
      ['0', 'enter', '2'],
      [' 45 ', 'blur', '45'],
    ];
    for (const [typed, how, kept] of cases) {
      type(typed, how);
      expect(stored(), `${typed} on ${how}`).toBe(kept);
      expect(fieldValue(), `${typed} on ${how}`).toBe(kept);
    }
  });

  it('keeps the length when nothing or no number is typed', () => {
    localStorage.setItem(ROLL_TOAST_DISMISS_KEY, '15');
    render(<RollToastDismissSetting />);
    type('', 'blur');
    expect(stored()).toBe('15');
    expect(fieldValue()).toBe('15');
    type('soon', 'enter');
    expect(stored()).toBe('15');
    expect(fieldValue()).toBe('15');
  });

  it('stays in Custom when a preset length is typed there', () => {
    localStorage.setItem(ROLL_TOAST_DISMISS_KEY, '15');
    render(<RollToastDismissSetting />);
    type('4', 'enter');
    expect(stored()).toBe('4');
    expect(pressed()).toEqual(['Custom']);
    expect(field()).not.toBeNull();
    fireEvent.click(segment('10 s'));
    expect(pressed()).toEqual(['10 s']);
    expect(field()).toBeNull();
  });

  it('opens on Custom for a stored length that is not a preset', () => {
    localStorage.setItem(ROLL_TOAST_DISMISS_KEY, '15');
    render(<RollToastDismissSetting />);
    expect(pressed()).toEqual(['Custom']);
    expect(fieldValue()).toBe('15');
  });

  it('follows a choice made in another tab', () => {
    render(<RollToastDismissSetting />);
    localStorage.setItem(ROLL_TOAST_DISMISS_KEY, 'off');
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: ROLL_TOAST_DISMISS_KEY }));
    });
    expect(checked()).toBe('false');
    localStorage.setItem(ROLL_TOAST_DISMISS_KEY, '10');
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: ROLL_TOAST_DISMISS_KEY }));
    });
    expect(checked()).toBe('true');
    expect(pressed()).toEqual(['10 s']);
  });
});
