// @vitest-environment jsdom
import { act, cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cancelHeld,
  followUpStore,
  type HeldCast,
  heldRollStore,
  rollFrom,
  setHeldMode,
  whenLanded,
} from '@/stores/heldRoll';
import { rollLogStore } from '@/stores/rollLog';
import { d20Ask } from '@/ui/d20Tests';
import {
  isQuickRoll,
  QUICK_ROLL_HOLD_MS,
  quickRollFrom,
  setQuickRoll,
  useQuickRoll,
  useQuickRollHold,
} from './quickRoll';
import { LEGACY_QUICK_ROLL_KEY, moveQuickRollKey, QUICK_ROLL_KEY } from './quickRollKey';

function QuickRollProbe() {
  return createElement('span', { 'data-testid': 'qr' }, String(useQuickRoll()));
}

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

describe('quickRoll preference store', () => {
  it('defaults to false when nothing is stored', () => {
    expect(isQuickRoll()).toBe(false);
    expect(localStorage.getItem(QUICK_ROLL_KEY)).toBeNull();
  });

  it('persists on and clears storage when turned back off', () => {
    setQuickRoll(true);
    expect(isQuickRoll()).toBe(true);
    expect(localStorage.getItem(QUICK_ROLL_KEY)).toBe('1');

    setQuickRoll(false);
    expect(isQuickRoll()).toBe(false);
    expect(localStorage.getItem(QUICK_ROLL_KEY)).toBeNull();
  });

  it('accepts truthy legacy/manual values and treats anything else as false', () => {
    localStorage.setItem(QUICK_ROLL_KEY, 'true');
    expect(isQuickRoll()).toBe(true);
    localStorage.setItem(QUICK_ROLL_KEY, 'on');
    expect(isQuickRoll()).toBe(true);
    localStorage.setItem(QUICK_ROLL_KEY, '0');
    expect(isQuickRoll()).toBe(false);
    localStorage.setItem(QUICK_ROLL_KEY, 'false');
    expect(isQuickRoll()).toBe(false);
  });

  it('falls back safely in memory if localStorage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('blocked');
    });

    expect(isQuickRoll()).toBe(false);
    expect(() => setQuickRoll(true)).not.toThrow();
    expect(isQuickRoll()).toBe(true);
    expect(() => setQuickRoll(false)).not.toThrow();
    expect(isQuickRoll()).toBe(false);
  });

  it('updates useQuickRoll on local toggles and cross-tab storage events', () => {
    render(createElement(QuickRollProbe));
    expect(screen.getByTestId('qr').textContent).toBe('false');

    act(() => setQuickRoll(true));
    expect(screen.getByTestId('qr').textContent).toBe('true');

    // Unrelated key does not affect it.
    localStorage.removeItem(QUICK_ROLL_KEY);
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'other.key' }));
    });
    expect(screen.getByTestId('qr').textContent).toBe('true');

    // Matching key syncs across tabs.
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: QUICK_ROLL_KEY }));
    });
    expect(screen.getByTestId('qr').textContent).toBe('false');
  });
});

describe('moving the choice off the old key', () => {
  it('lives under a cast-guidance: key, which backups carry and Reset sweeps', () => {
    expect(QUICK_ROLL_KEY.startsWith('cast-guidance:')).toBe(true);
  });

  it('brings an on across and drops the old key', () => {
    localStorage.setItem(LEGACY_QUICK_ROLL_KEY, '1');
    expect(isQuickRoll()).toBe(false);
    moveQuickRollKey();
    expect(localStorage.getItem(QUICK_ROLL_KEY)).toBe('1');
    expect(localStorage.getItem(LEGACY_QUICK_ROLL_KEY)).toBeNull();
    expect(isQuickRoll()).toBe(true);
  });

  it("reads 'true' and 'on' as on, anything else as nothing to bring", () => {
    localStorage.setItem(LEGACY_QUICK_ROLL_KEY, 'true');
    moveQuickRollKey();
    expect(localStorage.getItem(QUICK_ROLL_KEY)).toBe('1');

    localStorage.clear();
    localStorage.setItem(LEGACY_QUICK_ROLL_KEY, 'on');
    moveQuickRollKey();
    expect(localStorage.getItem(QUICK_ROLL_KEY)).toBe('1');

    localStorage.clear();
    localStorage.setItem(LEGACY_QUICK_ROLL_KEY, '0');
    moveQuickRollKey();
    expect(localStorage.getItem(QUICK_ROLL_KEY)).toBeNull();
    expect(localStorage.getItem(LEGACY_QUICK_ROLL_KEY)).toBeNull();
  });

  it('leaves a choice already under the new key alone when the old key is absent or off', () => {
    localStorage.setItem(QUICK_ROLL_KEY, '1');
    moveQuickRollKey();
    expect(localStorage.getItem(QUICK_ROLL_KEY)).toBe('1');

    localStorage.setItem(LEGACY_QUICK_ROLL_KEY, 'false');
    moveQuickRollKey();
    expect(localStorage.getItem(QUICK_ROLL_KEY)).toBe('1');
    expect(localStorage.getItem(LEGACY_QUICK_ROLL_KEY)).toBeNull();
  });

  it('keeps the old key for the next start when storage refuses the write, and never throws', () => {
    localStorage.setItem(LEGACY_QUICK_ROLL_KEY, '1');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(() => moveQuickRollKey()).not.toThrow();
    vi.restoreAllMocks();
    expect(localStorage.getItem(LEGACY_QUICK_ROLL_KEY)).toBe('1');
    expect(localStorage.getItem(QUICK_ROLL_KEY)).toBeNull();
  });

  it('never throws when storage is blocked outright', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    expect(() => moveQuickRollKey()).not.toThrow();
  });
});

describe('quickRollFrom', () => {
  const control = () => document.createElement('button');

  it('holds the d20 prompt when Quick Roll is off', () => {
    const landed = vi.fn();
    quickRollFrom(control(), () => d20Ask('1d20+3', { label: 'Athletics check' }), landed);
    expect(heldRollStore.getState().held?.ask?.label).toBe('Athletics check');
    expect(rollLogStore.getState().rolls).toHaveLength(0);
    expect(landed).not.toHaveBeenCalled();
  });

  it('rolls immediately with condition-derived mode and runs whenLanded effects when Quick Roll is on', () => {
    setQuickRoll(true);
    const landed = vi.fn();
    const effect = vi.fn();
    quickRollFrom(
      control(),
      () => {
        whenLanded(effect);
        return d20Ask('1d20+4', {
          label: 'Stealth check',
          effects: { advantage: [], disadvantage: ['Poisoned'], autoFail: [], notes: [] },
        });
      },
      landed,
    );

    expect(heldRollStore.getState().held).toBeNull();
    expect(effect).toHaveBeenCalledOnce();
    expect(landed).toHaveBeenCalledOnce();
    const rolled = rollLogStore.getState().rolls[0];
    expect(rolled?.label).toBe('Stealth check');
    expect(rolled?.meta?.cue).toContain('Disadvantage: Poisoned');
    expect(rolled?.terms[0]).toMatchObject({ kind: 'dice', sides: 20 });
    if (rolled?.terms[0]?.kind === 'dice') {
      expect(rolled.terms[0].rolls).toHaveLength(2);
    }
  });

  it('always holds slot-spending casts even when Quick Roll is on', () => {
    setQuickRoll(true);
    const cast: HeldCast = {
      id: 'spell-1',
      spell: 'Guiding Bolt',
      groups: [],
      picked: 'slot-1',
      note: () => 'Spends a 1st-level slot.',
      dice: () => undefined,
      line: () => undefined,
      cast: vi.fn(),
    };
    quickRollFrom(
      control(),
      () => d20Ask('1d20+5', { label: 'Guiding Bolt spell attack' }),
      undefined,
      { cast },
    );
    expect(heldRollStore.getState().held?.cast?.spell).toBe('Guiding Bolt');
    expect(rollLogStore.getState().rolls).toHaveLength(0);
    expect(cast.cast).not.toHaveBeenCalled();
  });

  it('respects an already-open prompt mode when tapped again under Quick Roll', () => {
    setQuickRoll(true);
    const el = control();
    rollFrom(el, () => d20Ask('1d20+2', { label: 'Perception check' }));
    setHeldMode('adv');

    // Tapping the same control rolls the held prompt with Advantage.
    quickRollFrom(el, () => d20Ask('1d20+2', { label: 'Perception check' }));
    expect(heldRollStore.getState().held).toBeNull();
    const rolled = rollLogStore.getState().rolls[0];
    expect(rolled?.meta?.cue).toContain('Advantage chosen for this roll');
  });

  it('offers damage follow-up and next attack on quick-rolled weapon attacks', () => {
    setQuickRoll(true);
    // Natural 20 triggers crit doubling on the offered follow-up expression.
    vi.spyOn(crypto, 'getRandomValues').mockImplementation((buf) => {
      if (buf instanceof Uint32Array) buf[0] = 19;
      return buf;
    });
    const nextGo = vi.fn();
    quickRollFrom(
      control(),
      () =>
        d20Ask('1d20+5', {
          label: 'Longsword attack',
          settlesOnNatural: true,
          attack: { by: 'c1', of: 'Longsword' },
        }),
      undefined,
      {
        afterHit: { expr: '1d8+3', go: vi.fn() },
        next: () => ({ words: 'Attack 2 of 2', go: nextGo }),
      },
    );

    const rolled = rollLogStore.getState().rolls[0];
    expect(rolled?.meta?.attack?.crit).toBe(true);
    expect(followUpStore.getState().offer?.id).toBe(rolled?.id);
    expect(followUpStore.getState().offer?.expr).toBe('2d8+3');
    expect(followUpStore.getState().next?.words).toBe('Attack 2 of 2');
  });
});

describe('useQuickRollHold', () => {
  const onPrompt = vi.fn();
  const onClick = vi.fn();

  function HoldTarget({ active = true }: { active?: boolean }) {
    const hold = useQuickRollHold();
    return createElement('button', { type: 'button', onClick, ...hold(onPrompt, active) }, 'Roll');
  }

  afterEach(() => {
    onPrompt.mockClear();
    onClick.mockClear();
  });

  it('leaves contextmenu and touch untouched when Quick Roll is off', () => {
    vi.useFakeTimers();
    render(createElement(HoldTarget));
    const button = screen.getByRole('button');
    const event = createEvent.contextMenu(button);
    fireEvent(button, event);
    expect(event.defaultPrevented).toBe(false);
    expect(onPrompt).not.toHaveBeenCalled();

    fireEvent.pointerDown(button, {
      pointerType: 'touch',
      isPrimary: true,
      clientX: 0,
      clientY: 0,
    });
    act(() => vi.advanceTimersByTime(QUICK_ROLL_HOLD_MS));
    expect(onPrompt).not.toHaveBeenCalled();
  });

  it('opens the prompt on right-click and suppresses the native menu when Quick Roll is on', () => {
    setQuickRoll(true);
    render(createElement(HoldTarget));
    const button = screen.getByRole('button');
    const event = createEvent.contextMenu(button);
    fireEvent(button, event);
    expect(event.defaultPrevented).toBe(true);
    expect(onPrompt).toHaveBeenCalledWith(button);
  });

  it('keeps an already-open prompt open if right-clicked a second time', () => {
    setQuickRoll(true);
    render(createElement(HoldTarget));
    const button = screen.getByRole('button');
    rollFrom(button, () => d20Ask('1d20+2', { label: 'Check' }));

    const event = createEvent.contextMenu(button);
    fireEvent(button, event);
    expect(event.defaultPrevented).toBe(true);
    expect(onPrompt).not.toHaveBeenCalled();
    expect(heldRollStore.getState().held?.from).toBe(button);
  });

  it('opens the prompt on touch long-press and swallows only the pointer lift click', () => {
    vi.useFakeTimers();
    setQuickRoll(true);
    render(createElement(HoldTarget));
    const button = screen.getByRole('button');

    fireEvent.pointerDown(button, {
      pointerType: 'touch',
      isPrimary: true,
      clientX: 0,
      clientY: 0,
    });
    act(() => vi.advanceTimersByTime(QUICK_ROLL_HOLD_MS - 1));
    expect(onPrompt).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onPrompt).toHaveBeenCalledOnce();

    // Synthetic click sent on finger lift is swallowed.
    fireEvent.pointerUp(button);
    fireEvent.click(button, { detail: 1 });
    expect(onClick).not.toHaveBeenCalled();

    // Next normal tap clicks normally.
    fireEvent.click(button, { detail: 1 });
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('fires once when Android dispatches contextmenu during a touch hold, and preserves keyboard clicks', () => {
    vi.useFakeTimers();
    setQuickRoll(true);
    render(createElement(HoldTarget));
    const button = screen.getByRole('button');

    fireEvent.pointerDown(button, {
      pointerType: 'touch',
      isPrimary: true,
      clientX: 0,
      clientY: 0,
    });
    act(() => vi.advanceTimersByTime(300));
    const menu = createEvent.contextMenu(button);
    fireEvent(button, menu);
    expect(menu.defaultPrevented).toBe(true);
    expect(onPrompt).toHaveBeenCalledOnce();

    // Elapsed timer must not fire a second time.
    act(() => vi.advanceTimersByTime(QUICK_ROLL_HOLD_MS));
    expect(onPrompt).toHaveBeenCalledOnce();

    // Keyboard Enter (detail 0) is never swallowed.
    fireEvent.click(button, { detail: 0 });
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('cancels touch long-press on early release or finger drift', () => {
    vi.useFakeTimers();
    setQuickRoll(true);
    render(createElement(HoldTarget));
    const button = screen.getByRole('button');

    fireEvent.pointerDown(button, {
      pointerType: 'touch',
      isPrimary: true,
      clientX: 0,
      clientY: 0,
    });
    fireEvent.pointerUp(button);
    act(() => vi.advanceTimersByTime(QUICK_ROLL_HOLD_MS));
    expect(onPrompt).not.toHaveBeenCalled();

    fireEvent.pointerDown(button, {
      pointerType: 'touch',
      isPrimary: true,
      clientX: 0,
      clientY: 0,
    });
    fireEvent.pointerMove(button, { clientX: 15, clientY: 0 });
    act(() => vi.advanceTimersByTime(QUICK_ROLL_HOLD_MS));
    expect(onPrompt).not.toHaveBeenCalled();
  });
});
