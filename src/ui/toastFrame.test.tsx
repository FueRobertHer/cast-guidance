// @vitest-environment jsdom
// The arming guard on a toast's forward button: a second tap that lands on the
// next step just after the first one pressed it into place does nothing, nor
// does a tap begun before a step showed. The keyboard always goes through and
// the button is never disabled.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ARMING_MS, resetArming, setArmingMs, usePrimaryArming } from './toastFrame';

/** A toast whose forward button moves it a step on; `step` can also move it from outside. */
function Steps({ outside = 0 }: { outside?: number }) {
  const [step, setStep] = useState(0);
  const key = `${outside}:${step}`;
  const arm = usePrimaryArming(key);
  return (
    <button type="button" {...arm(() => setStep((s) => s + 1))}>
      {`Step ${outside + step}`}
    </button>
  );
}

const forward = () => screen.getByRole<HTMLButtonElement>('button');
/** A tap, as a pointer makes it: pressed, then clicked (`detail` 1). */
const tap = (el: HTMLElement) => {
  fireEvent.pointerDown(el);
  fireEvent.click(el, { detail: 1 });
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  setArmingMs(ARMING_MS);
  resetArming();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('usePrimaryArming', () => {
  it('takes a tap at once on a step nothing pressed into place', () => {
    render(<Steps />);
    tap(forward());
    expect(forward().textContent).toBe('Step 1');
  });

  it('ignores a second tap inside the window, then takes one after it', () => {
    render(<Steps />);
    tap(forward());
    tap(forward());
    expect(forward().textContent).toBe('Step 1');
    // Never disabled while it waits: a screen reader hears it as usual.
    expect(forward().disabled).toBe(false);
    expect(forward().hasAttribute('aria-disabled')).toBe(false);

    vi.advanceTimersByTime(ARMING_MS + 1);
    tap(forward());
    expect(forward().textContent).toBe('Step 2');
  });

  it('lets the keyboard through inside the window', () => {
    render(<Steps />);
    tap(forward());
    // A click from Enter or Space carries no pointer.
    fireEvent.click(forward(), { detail: 0 });
    expect(forward().textContent).toBe('Step 2');
  });

  it('ignores a tap pressed down before the step showed', () => {
    const { rerender } = render(<Steps />);
    fireEvent.pointerDown(forward());
    // Something else moved the toast on while the finger was down.
    rerender(<Steps outside={5} />);
    fireEvent.click(forward(), { detail: 1 });
    expect(forward().textContent).toBe('Step 5');

    // A fresh tap on the step now showing goes through.
    tap(forward());
    expect(forward().textContent).toBe('Step 6');
  });

  it('presses once for a held Enter or Space', () => {
    render(<Steps />);
    // fireEvent returns false when the handler prevented the default.
    expect(fireEvent.keyDown(forward(), { key: 'Enter', repeat: true })).toBe(false);
    expect(fireEvent.keyDown(forward(), { key: ' ', repeat: true })).toBe(false);
    expect(fireEvent.keyDown(forward(), { key: 'Enter' })).toBe(true);
    expect(fireEvent.keyDown(forward(), { key: 'Tab', repeat: true })).toBe(true);
  });

  it('turns off with a zero window, as the other unit tests run', () => {
    act(() => setArmingMs(0));
    render(<Steps />);
    tap(forward());
    tap(forward());
    expect(forward().textContent).toBe('Step 2');
  });
});
