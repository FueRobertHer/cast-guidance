// @vitest-environment jsdom
import { act, cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { d20Ask } from '@/features/sheet/d20Tests';
import { QUICK_ROLL_HOLD_MS, setQuickRoll } from '@/lib/quickRoll';
import {
  cancelHeld,
  followUpStore,
  type HeldCast,
  heldRollStore,
  setHeldMode,
} from '@/stores/heldRoll';
import { rollLogStore } from '@/stores/rollLog';
import { RollChip } from './RollChip';

beforeEach(() => {
  localStorage.clear();
  setQuickRoll(false);
  cancelHeld();
  followUpStore.setState({ offer: null, next: null, reroll: null });
  rollLogStore.getState().clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  setQuickRoll(false);
  cancelHeld();
  followUpStore.setState({ offer: null, next: null, reroll: null });
  rollLogStore.getState().clear();
});

describe('RollChip Quick Roll behaviour', () => {
  it('holds the prompt on click and leaves contextmenu untouched when Quick Roll is off', () => {
    const onRolled = vi.fn();
    render(
      <RollChip
        expr="1d20+5"
        display="+5"
        label="Longsword attack"
        variant="d20"
        onRolled={onRolled}
      />,
    );
    const chip = screen.getByRole('button', { name: '+5' });
    fireEvent.click(chip);
    expect(heldRollStore.getState().held?.ask?.label).toBe('Longsword attack');
    expect(rollLogStore.getState().rolls).toHaveLength(0);
    expect(onRolled).not.toHaveBeenCalled();

    const menu = createEvent.contextMenu(chip);
    fireEvent(chip, menu);
    expect(menu.defaultPrevented).toBe(false);
  });

  it('rolls a plain d20 chip immediately on 1 tap when Quick Roll is on', () => {
    setQuickRoll(true);
    const onRolled = vi.fn();
    render(
      <RollChip
        expr="1d20+5"
        display="+5"
        label="Longsword attack"
        variant="d20"
        onRolled={onRolled}
      />,
    );
    const chip = screen.getByRole('button', { name: '+5' });
    fireEvent.click(chip);
    expect(heldRollStore.getState().held).toBeNull();
    expect(rollLogStore.getState().rolls).toHaveLength(1);
    expect(rollLogStore.getState().rolls[0]?.label).toBe('Longsword attack');
    expect(onRolled).toHaveBeenCalledOnce();
  });

  it('respects active condition disadvantage and offers damage follow-up on 1-tap weapon attack', () => {
    setQuickRoll(true);
    // Avoid nat 1 so damage follow-up is offered.
    vi.spyOn(crypto, 'getRandomValues').mockImplementation((buf) => {
      if (buf instanceof Uint32Array) buf[0] = 11;
      return buf;
    });
    render(
      <RollChip
        expr="1d20+4"
        display="+4"
        label="Longsword attack"
        variant="d20"
        roller={() =>
          d20Ask('1d20+4', {
            label: 'Longsword attack',
            effects: { advantage: [], disadvantage: ['Poisoned'], autoFail: [], notes: [] },
            settlesOnNatural: true,
            attack: { by: 'c1', of: 'Longsword' },
          })
        }
        damageAfter={{ expr: '1d8+3', label: 'Longsword slashing damage' }}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '+4' }));
    expect(heldRollStore.getState().held).toBeNull();
    const rolled = rollLogStore.getState().rolls[0];
    expect(rolled?.meta?.cue).toContain('Disadvantage: Poisoned');
    expect(followUpStore.getState().offer?.expr).toBe('1d8+3');
  });

  it('opens the Dis / Normal / Adv prompt on right-click and rolls the chosen mode when tapped again', () => {
    setQuickRoll(true);
    render(<RollChip expr="1d20+5" display="+5" label="Dagger attack" variant="d20" />);
    const chip = screen.getByRole('button', { name: '+5' });

    const menu = createEvent.contextMenu(chip);
    fireEvent(chip, menu);
    expect(menu.defaultPrevented).toBe(true);
    expect(heldRollStore.getState().held?.ask?.label).toBe('Dagger attack');
    expect(rollLogStore.getState().rolls).toHaveLength(0);

    // Choose Advantage in the prompt, then tap the chip again to roll with Advantage.
    act(() => setHeldMode('adv'));
    fireEvent.click(chip);
    expect(heldRollStore.getState().held).toBeNull();
    expect(rollLogStore.getState().rolls[0]?.meta?.cue).toContain('Advantage chosen for this roll');
  });

  it('opens the prompt on touch long-press without triggering a quick roll on finger lift', () => {
    vi.useFakeTimers();
    setQuickRoll(true);
    render(<RollChip expr="1d20+5" display="+5" label="Fire Bolt spell attack" variant="d20" />);
    const chip = screen.getByRole('button', { name: '+5' });

    fireEvent.pointerDown(chip, { pointerType: 'touch', isPrimary: true, clientX: 0, clientY: 0 });
    act(() => vi.advanceTimersByTime(QUICK_ROLL_HOLD_MS));
    expect(heldRollStore.getState().held?.ask?.label).toBe('Fire Bolt spell attack');
    expect(rollLogStore.getState().rolls).toHaveLength(0);

    // Lifting the finger sends a synthetic click that must be swallowed.
    fireEvent.pointerUp(chip);
    fireEvent.click(chip, { detail: 1 });
    expect(heldRollStore.getState().held?.ask?.label).toBe('Fire Bolt spell attack');
    expect(rollLogStore.getState().rolls).toHaveLength(0);
  });

  it('always opens the Cast prompt for slot-spending spell attacks even when Quick Roll is on', () => {
    setQuickRoll(true);
    const castFn = vi.fn();
    const cast = (): HeldCast => ({
      id: 'row-1',
      spell: 'Chromatic Orb',
      groups: [],
      picked: 'slot-1',
      note: () => 'Spends a 1st-level slot.',
      dice: () => undefined,
      line: () => undefined,
      cast: castFn,
    });
    render(
      <RollChip
        expr="1d20+6"
        display="Atk +6"
        label="Chromatic Orb spell attack"
        variant="d20"
        roller={() => d20Ask('1d20+6', { label: 'Chromatic Orb spell attack' })}
        cast={cast}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Atk +6' }));
    expect(heldRollStore.getState().held?.cast?.spell).toBe('Chromatic Orb');
    expect(rollLogStore.getState().rolls).toHaveLength(0);
    expect(castFn).not.toHaveBeenCalled();
  });
});
