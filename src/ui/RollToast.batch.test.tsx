// @vitest-environment jsdom
// The hit picker of attacks rolled all at once (DS-001): a crit picked to
// start, said "Natural 20!" or, in an expanded range, "Critical"; the rest
// plain; no timer and no tap on its header closes it; Esc and the x do. It
// says every total once, and the hits' damage lands in one toast.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAnnouncerState, resetAnnouncer } from '@/stores/announcer';
import {
  cancelHeld,
  type DamageAsk,
  installHeldRoll,
  resetHeldRoll,
  rollFrom,
} from '@/stores/heldRoll';
import { rollLogStore } from '@/stores/rollLog';
import { d20Ask } from './d20Tests';
import { RollToast } from './RollToast';

/** The faces the next dice show, in order (the roller draws from crypto). */
function nextFaces(...faces: number[]) {
  const queue = [...faces];
  vi.spyOn(crypto, 'getRandomValues').mockImplementation((buf) => {
    const face = queue.shift();
    if (face === undefined) throw new Error('rolled more dice than the test set up');
    if (buf instanceof Uint32Array) buf[0] = face - 1;
    return buf;
  });
}

/** A Champion's longsword: it crits on 19 or 20. */
const swing = () =>
  d20Ask('1d20+5', {
    label: 'Longsword attack',
    settlesOnNatural: true,
    attack: { by: 'c1', of: 'Longsword', critFrom: 19 },
  });

const damage = () => ({
  kind: 'damage' as const,
  label: 'Longsword slashing damage',
  expr: '1d8+3',
  damageType: 'slashing',
  parts: '',
  crit: false,
  extras: [],
});

let release: () => void = () => undefined;
beforeEach(() => {
  release = installHeldRoll();
  resetAnnouncer();
});
afterEach(() => {
  cleanup();
  release();
  vi.useRealTimers();
  vi.restoreAllMocks();
  resetHeldRoll();
  rollLogStore.getState().clear();
});

/** Rolls three Longsword attacks at once: a 19, a natural 20 and a 7. */
function rollThree() {
  render(<RollToast />);
  act(() => {
    rollFrom(null, swing, undefined, {
      afterHit: { expr: '1d8+3', go: () => undefined, ask: damage },
      batch: { max: () => 3, unit: 'attack' },
    });
  });
  fireEvent.click(screen.getByRole('button', { name: /^Roll all at once/ }));
  nextFaces(19, 20, 7);
  fireEvent.click(screen.getByRole('button', { name: 'Roll 3 attacks' }));
}

const row = (n: number) =>
  within(screen.getByRole('group', { name: 'Select hits' })).getByRole('button', {
    name: new RegExp(`^Attack ${String(n)}, `),
  });

describe('the hit picker', () => {
  it('picks a crit in the expanded range to start, said "Critical" with no "!"', async () => {
    rollThree();
    expect(row(1).getAttribute('aria-label')).toBe('Attack 1, 24, Critical');
    expect(row(1).getAttribute('aria-pressed')).toBe('true');
    expect(row(2).getAttribute('aria-label')).toBe('Attack 2, 25, Natural 20!');
    expect(row(2).getAttribute('aria-pressed')).toBe('true');
    expect(row(3).getAttribute('aria-pressed')).toBe('false');
    expect(row(1).className).toContain('ring-ink');
    expect(row(3).className).not.toContain('ring-ink');
    // Said once, every total and what its d20 settled (A11Y-002).
    await waitFor(() =>
      expect(getAnnouncerState().messages.map((m) => m.text)).toContain(
        'Longsword attack: 3 attacks. Attack 1: 24, Critical. Attack 2: 25, Natural 20. Attack 3: 12. Pick the hits, then roll damage.',
      ),
    );
  });

  it('stays until closed: no timer, and no tap on its header', () => {
    vi.useFakeTimers();
    rollThree();
    act(() => {
      vi.advanceTimersByTime(120_000);
    });
    fireEvent.click(screen.getByText('Longsword attack'));
    expect(screen.getByRole('group', { name: 'Select hits' })).toBeTruthy();
    fireEvent.keyDown(row(1), { key: 'Escape' });
    expect(screen.queryByRole('group', { name: 'Select hits' })).toBeNull();
  });

  it('closes from its x, a 44px target', () => {
    rollThree();
    const x = screen.getByRole('button', { name: 'Close' });
    expect(x.className).toContain('size-11');
    fireEvent.click(x);
    expect(screen.queryByRole('group', { name: 'Select hits' })).toBeNull();
  });

  it("rolls the hits' damage, each crit's twice, in one toast with its total", () => {
    rollThree();
    // Attack 1 and 2 crit: 2d8 each.
    nextFaces(1, 2, 3, 4);
    fireEvent.click(screen.getByRole('button', { name: 'Roll 1d8+3 · 2 hits, 2 critical' }));
    const dealt = screen.getByRole('group', { name: 'Longsword damage, damage' });
    expect(within(dealt).getByText(String(1 + 2 + 3 + 3 + 4 + 3))).toBeTruthy();
    expect(dealt.textContent).toContain('Attack 1 · Critical');
    // A roll after it lets it go.
    act(() => {
      rollLogStore.getState().append({ expr: '1d6', total: 4, terms: [], at: 0 });
    });
    expect(screen.queryByRole('group', { name: 'Longsword damage, damage' })).toBeNull();
  });

  it('closes with All missed when no hit is picked', () => {
    rollThree();
    fireEvent.click(row(1));
    fireEvent.click(row(2));
    fireEvent.click(screen.getByRole('button', { name: 'All missed' }));
    expect(screen.queryByRole('group', { name: 'Select hits' })).toBeNull();
  });

  it('clears the batch when cancelHeld runs on leaving the sheet', () => {
    rollThree();
    expect(screen.getByRole('group', { name: 'Select hits' })).toBeTruthy();
    act(() => cancelHeld());
    expect(screen.queryByRole('group', { name: 'Select hits' })).toBeNull();
  });

  it('keeps manual hit picks when cancelling the batch damage prompt', () => {
    render(<RollToast />);
    const withAdd = (): DamageAsk => ({
      ...damage(),
      extras: [
        {
          key: 'sneak',
          dice: '2d6',
          source: 'Sneak Attack',
          label: 'Sneak Attack',
          kind: 'add',
          tag: 'once a turn',
        },
      ],
    });
    act(() => {
      rollFrom(null, swing, undefined, {
        afterHit: { expr: '1d8+3', go: () => undefined, ask: withAdd },
        batch: { max: () => 3, unit: 'attack' },
      });
    });
    fireEvent.click(screen.getByRole('button', { name: /^Roll all at once/ }));
    nextFaces(19, 20, 7);
    fireEvent.click(screen.getByRole('button', { name: 'Roll 3 attacks' }));
    // Manually add Attack 3 and unpick Attack 1.
    fireEvent.click(row(1));
    fireEvent.click(row(3));
    fireEvent.click(screen.getByRole('button', { name: 'Roll 1d8+3 · 2 hits, 1 critical' }));
    // Cancel the damage prompt: the hit picker returns with those exact picks.
    fireEvent.click(screen.getByRole('button', { name: 'Cancel this roll' }));
    expect(row(1).getAttribute('aria-pressed')).toBe('false');
    expect(row(2).getAttribute('aria-pressed')).toBe('true');
    expect(row(3).getAttribute('aria-pressed')).toBe('true');
  });

  it('offers 2014 Savage Attacker reroll on batch damage and keeps the higher roll', () => {
    const pay = vi.fn();
    render(<RollToast />);
    const withReroll = (): DamageAsk => ({
      ...damage(),
      reroll: { source: 'Savage Attacker', pay },
    });
    act(() => {
      rollFrom(null, swing, undefined, {
        afterHit: { expr: '1d8+3', go: () => undefined, ask: withReroll },
        batch: { max: () => 2, unit: 'attack' },
      });
    });
    fireEvent.click(screen.getByRole('button', { name: /^Roll all at once/ }));
    nextFaces(14, 15);
    fireEvent.click(screen.getByRole('button', { name: 'Roll 2 attacks' }));
    fireEvent.click(row(1));
    fireEvent.click(row(2));
    // Hit 1 rolls 1 (+3 = 4), Hit 2 rolls 3 (+3 = 6); total = 10.
    nextFaces(1, 3);
    fireEvent.click(screen.getByRole('button', { name: 'Roll 1d8+3 · 2 hits' }));
    expect(screen.getByText('10')).toBeTruthy();
    // Reroll Hit 1's weapon die: rolls 7 (+3 = 10); total rises from 10 to 16.
    nextFaces(7);
    fireEvent.click(
      screen.getByRole('button', {
        name: "Reroll the weapon's dice with Savage Attacker, keeping the higher",
      }),
    );
    expect(pay).toHaveBeenCalledTimes(1);
    expect(screen.getByText('16')).toBeTruthy();
  });
});
