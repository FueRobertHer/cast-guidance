// @vitest-environment jsdom
// The hit picker of attacks rolled all at once (DS-001): a crit picked to
// start, said "Natural 20!" or, in an expanded range, "Critical"; the rest
// plain; no timer and no tap on its header closes it; Esc and the x do. It
// says every total once, and the hits' damage lands in one toast.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAnnouncerState, resetAnnouncer } from '@/stores/announcer';
import {
  type AllMissRule,
  cancelHeld,
  type DamageAsk,
  heldRollStore,
  installHeldRoll,
  resetHeldRoll,
  rollFrom,
} from '@/stores/heldRoll';
import { rollLogStore } from '@/stores/rollLog';
import { rollOffersStore } from '@/stores/rollOffers';
import { d20Ask } from './d20Tests';
import { ROLL_TOAST_MS, RollToast } from './RollToast';
import { ARMING_MS, resetArming, setArmingMs } from './toastFrame';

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
  rollOffersStore.setState({ pay: undefined });
});

/** The damage with a rider to add, so its button opens the damage prompt. */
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

/** A tap, as a pointer makes it: pressed, then clicked (`detail` 1). */
const tap = (el: HTMLElement) => {
  fireEvent.pointerDown(el);
  fireEvent.click(el, { detail: 1 });
};

/** Rolls three Longsword attacks at once: a 19, a natural 20 and a 7. */
function rollThree(ask: () => DamageAsk = damage) {
  render(<RollToast />);
  act(() => {
    rollFrom(null, swing, undefined, {
      afterHit: { expr: '1d8+3', go: () => undefined, ask },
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
    expect(row(1).className).toContain('bg-surface-raised');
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

  it('closes from its x, a 44px target, and says the rolled hits are gone', async () => {
    rollThree();
    const x = screen.getByRole('button', { name: 'Close and discard rolled hits' });
    expect(x.className).toContain('size-11');
    fireEvent.click(x);
    expect(screen.queryByRole('group', { name: 'Select hits' })).toBeNull();
    expect(heldRollStore.getState().batch).toBeNull();
    await waitFor(
      () =>
        expect(getAnnouncerState().messages.map((m) => m.text)).toContain('Rolled hits discarded.'),
      { timeout: 3000 },
    );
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
    fireEvent.click(screen.getByRole('button', { name: 'Damage · 2 hits, 1 critical' }));
    // Back from the damage prompt: the hit picker returns with those exact picks.
    fireEvent.click(screen.getByRole('button', { name: 'Back to the hits' }));
    expect(row(1).getAttribute('aria-pressed')).toBe('false');
    expect(row(2).getAttribute('aria-pressed')).toBe('true');
    expect(row(3).getAttribute('aria-pressed')).toBe('true');
  });

  it('goes back to the hits on Esc from the damage prompt, discarding nothing', () => {
    rollThree(withAdd);
    fireEvent.click(screen.getByRole('button', { name: 'Damage · 2 hits, 2 critical' }));
    const prompt = screen.getByRole('group', { name: /choose and roll$/ });
    fireEvent.keyDown(prompt, { key: 'Escape' });
    expect(screen.getByRole('group', { name: 'Select hits' })).toBeTruthy();
    expect(row(1).getAttribute('aria-pressed')).toBe('true');
    expect(row(2).getAttribute('aria-pressed')).toBe('true');
    expect(heldRollStore.getState().batch).not.toBeNull();
  });

  it('discards the hits from the damage prompt’s x, saying so', async () => {
    rollThree(withAdd);
    fireEvent.click(screen.getByRole('button', { name: 'Damage · 2 hits, 2 critical' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close and discard rolled hits' }));
    expect(screen.queryByRole('group', { name: 'Select hits' })).toBeNull();
    expect(screen.queryByRole('group', { name: /choose and roll$/ })).toBeNull();
    expect(heldRollStore.getState().batch).toBeNull();
    await waitFor(
      () =>
        expect(getAnnouncerState().messages.map((m) => m.text)).toContain('Rolled hits discarded.'),
      { timeout: 3000 },
    );
  });

  it('ignores a second tap that lands on the damage prompt’s Roll just after', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    setArmingMs(ARMING_MS);
    resetArming();
    rollThree(withAdd);
    // The picker was pressed into place by Roll 3 attacks: its own window first.
    tap(screen.getByRole('button', { name: 'Damage · 2 hits, 2 critical' }));
    expect(screen.queryByRole('group', { name: /choose and roll$/ })).toBeNull();
    vi.advanceTimersByTime(ARMING_MS + 1);
    tap(screen.getByRole('button', { name: 'Damage · 2 hits, 2 critical' }));
    const prompt = screen.getByRole('group', { name: /choose and roll$/ });
    const rolled = rollLogStore.getState().rolls.length;
    tap(within(prompt).getByRole('button', { name: 'Roll' }));
    expect(rollLogStore.getState().rolls.length).toBe(rolled);
    expect(screen.getByRole('group', { name: /choose and roll$/ })).toBe(prompt);

    vi.advanceTimersByTime(ARMING_MS + 1);
    nextFaces(4, 5, 6, 1, 2);
    tap(within(prompt).getByRole('button', { name: 'Roll' }));
    expect(rollLogStore.getState().rolls.length).toBeGreaterThan(rolled);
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

  it('stays while its reroll waits, then goes on the timer once used', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    render(<RollToast />);
    const withReroll = (): DamageAsk => ({
      ...damage(),
      reroll: { source: 'Savage Attacker', pay: () => undefined },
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
    nextFaces(1, 3);
    fireEvent.click(screen.getByRole('button', { name: 'Roll 1d8+3 · 2 hits' }));
    const result = () => screen.queryByRole('group', { name: /, damage$/ });
    expect(document.querySelector('[data-toast-timer]')).toBeNull();
    act(() => {
      vi.advanceTimersByTime(5 * 60_000);
    });
    expect(result()).not.toBeNull();

    nextFaces(7);
    fireEvent.click(
      screen.getByRole('button', {
        name: "Reroll the weapon's dice with Savage Attacker, keeping the higher",
      }),
    );
    expect(document.querySelector('[data-toast-timer]')).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(ROLL_TOAST_MS);
    });
    expect(result()).toBeNull();
  });
});

describe('one attack, step by step', () => {
  it('ignores a second tap that lands on the hit’s Damage just after Roll', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    setArmingMs(ARMING_MS);
    resetArming();
    render(<RollToast />);
    act(() => {
      rollFrom(null, swing, undefined, {
        afterHit: { expr: '1d8+3', go: () => undefined, ask: withAdd },
      });
    });
    // Opened from the sheet, not pressed into place: Roll takes a tap at once.
    nextFaces(15);
    tap(screen.getByRole('button', { name: 'Roll' }));
    const damageButton = screen.getByRole('button', { name: 'Damage · 1d8+3' });
    tap(damageButton);
    expect(screen.queryByRole('group', { name: /choose and roll$/ })).toBeNull();

    vi.advanceTimersByTime(ARMING_MS + 1);
    tap(screen.getByRole('button', { name: 'Damage · 1d8+3' }));
    expect(
      screen.getByRole('group', { name: 'Longsword slashing damage, choose and roll' }),
    ).toBeTruthy();
  });
});

/** Jim's Magic Missile's darts: every one rolls first, and a 1 on any misses them all. */
const dart = () =>
  d20Ask('1d20+5', {
    label: "Jim's Magic Missile spell attack",
    settlesOnNatural: true,
    attack: { by: 'c1', of: "Jim's Magic Missile", critFrom: 20 },
  });

const missile = (): DamageAsk => ({
  kind: 'damage',
  label: 'Force damage',
  expr: '2d4',
  critExpr: '5d4',
  damageType: 'force',
  parts: '',
  crit: false,
  extras: [],
});

/** Rolls three darts, the faces given, under `rule`. */
function rollDarts(faces: number[], rule: Partial<AllMissRule> = {}) {
  render(<RollToast />);
  act(() => {
    rollFrom(null, dart, undefined, {
      afterHit: { expr: '2d4', critExpr: '5d4', go: () => undefined, ask: missile },
      batch: {
        max: () => 3,
        unit: 'dart',
        requireBatch: true,
        allMissOnOne: {
          reason: 'All darts roll first: a 1 on any dart makes every dart miss.',
          selfDamagePerAttack: 1,
          damageType: 'force',
          ...rule,
        },
      },
    });
  });
  const ask = screen.getByRole('group', { name: /, choose and roll$/ });
  expect(within(ask).queryByRole('button', { name: /^Roll all at once/ })).toBeNull();
  expect(ask.textContent).toContain('All darts roll first: a 1 on any dart makes every dart miss.');
  nextFaces(...faces);
  fireEvent.click(within(ask).getByRole('button', { name: 'Roll 3 darts' }));
}

const dartRow = (n: number) =>
  within(screen.getByRole('group', { name: 'Select hits' })).getByRole('button', {
    name: new RegExp(`^Dart ${String(n)}, `),
  });
const foot = (name: string | RegExp) => screen.queryByRole('button', { name });

describe('a volley that misfires on a 1', () => {
  it('picks nothing, the natural 20 included, and says why with no "!"', async () => {
    rollDarts([20, 1, 9], {
      hurt: (amount) => ({ taken: amount, why: '', apply: vi.fn() }),
    });
    expect([1, 2, 3].map((n) => dartRow(n).getAttribute('aria-pressed'))).toEqual([
      'false',
      'false',
      'false',
    ]);
    const group = screen.getByRole('group', {
      name: "Jim's Magic Missile spell attack, all missed",
    });
    const note = within(group).getByRole('note');
    expect(note.className).toContain('bg-danger-soft');
    expect(note.className).toContain('rounded-control');
    expect(note.textContent).toBe(
      'A dart rolled a 1: all 3 darts miss and deal 3 force damage to you.',
    );
    expect(group.textContent).toContain('3 darts · a 1 makes every dart miss');
    // Said after the prompt's words, past the announcer's throttle.
    await waitFor(
      () =>
        expect(
          getAnnouncerState()
            .messages.map((m) => m.text)
            .join(' '),
        ).toContain('A dart rolled a 1: all 3 darts miss and deal 3 force damage to you.'),
      { timeout: 3000 },
    );
  });

  it('takes the damage with one tap, the batch gone first, once', () => {
    const order: string[] = [];
    const apply = vi.fn(() => {
      order.push(heldRollStore.getState().batch === null ? 'gone' : 'open');
    });
    rollDarts([20, 1, 9], {
      hurt: (amount) => ({ taken: amount - 1, why: '3 force: Tiefling halves it to 2.', apply }),
    });
    expect(screen.getByRole('note').textContent).toContain('3 force: Tiefling halves it to 2.');
    expect(foot('All missed')).toBeTruthy();
    const take = foot('Take 2 force damage');
    expect(take?.className).toContain('bg-danger-fill');
    if (take === null) throw new Error('no Take button');
    fireEvent.click(take);
    fireEvent.click(take);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(order).toEqual(['gone']);
    expect(screen.queryByRole('group', { name: 'Select hits' })).toBeNull();
  });

  it('speaks the defense adjustment alongside the misfire announcement', async () => {
    rollDarts([1, 12, 9], {
      hurt: (amount) => ({
        taken: amount - 1,
        why: '3 force: Tiefling halves it to 2.',
        apply: vi.fn(),
      }),
    });
    await waitFor(
      () =>
        expect(
          getAnnouncerState()
            .messages.map((m) => m.text)
            .join(' '),
        ).toContain('3 force: Tiefling halves it to 2.'),
      { timeout: 3000 },
    );
  });

  it('triggers a misfire when a foretold Portent 1 lands on the first dart', () => {
    rollOffersStore.setState({ pay: () => true });
    const ask = () =>
      d20Ask('1d20+5', {
        label: "Jim's Magic Missile attack",
        riders: {
          dice: [],
          offers: [],
          advantage: [],
          disadvantage: [],
          foretold: [{ source: 'Portent', v: 1, pay: { kind: 'free' } as never }],
        },
        settlesOnNatural: true,
        attack: { by: 'c1', of: "Jim's Magic Missile", critFrom: 20 },
      });
    render(<RollToast />);
    act(() => {
      rollFrom(null, ask, undefined, {
        batch: {
          max: () => 3,
          unit: 'dart',
          requireBatch: true,
          allMissOnOne: {
            selfDamagePerAttack: 1,
            damageType: 'force',
            reason: 'All darts roll first: a 1 on any dart makes every dart miss.',
            hurt: (amount) => ({ taken: amount, why: '', apply: vi.fn() }),
          },
        },
      });
    });
    fireEvent.click(screen.getByRole('button', { name: /Portent.*1/i }));
    nextFaces(15, 16);
    fireEvent.click(screen.getByRole('button', { name: /Roll 3 darts/i }));
    expect(screen.getByRole('note').textContent).toContain(
      'A dart rolled a 1: all 3 darts miss and deal 3 force damage to you.',
    );
    expect(foot('Take 3 force damage')).toBeTruthy();
  });

  it('says Done when the defenses stop all of it, changing no HP', () => {
    const apply = vi.fn();
    rollDarts([1, 12, 9], {
      hurt: () => ({ taken: 0, why: '3 force: Golem stops all of it.', apply }),
    });
    expect(foot(/^Take /)).toBeNull();
    const done = foot('Done: no damage');
    if (done === null) throw new Error('no Done button');
    fireEvent.click(done);
    expect(apply).not.toHaveBeenCalled();
    expect(screen.queryByRole('group', { name: 'Select hits' })).toBeNull();
  });

  it('says only that they all miss when the rule deals the caster nothing', () => {
    rollDarts([1, 12, 9], { selfDamagePerAttack: 0 });
    expect(screen.getByRole('note').textContent).toBe('A dart rolled a 1: all 3 darts miss.');
    expect(foot(/^Take /)).toBeNull();
    expect(foot('All missed')).toBeTruthy();
  });

  it('still lets the table pick hits, with Take quieter beside the damage', () => {
    rollDarts([20, 1, 9], { hurt: (amount) => ({ taken: amount, why: '', apply: vi.fn() }) });
    fireEvent.click(dartRow(1));
    const roll = foot('Roll 2d4 · 1 hit, 1 critical');
    expect(roll?.className).toContain('bg-danger-fill');
    // Never two danger-red buttons: Take steps down to an outline.
    expect(foot('Take 3 force damage')?.className).not.toContain('bg-danger-fill');
    expect(foot('Take 3 force damage')?.className).toContain('ring-line-strong');
    expect(foot('All missed')).toBeNull();
  });

  it('rolls a crit dart’s 5d4 and the rest 2d4, with no misfire', () => {
    rollDarts([20, 12, 9]);
    expect(screen.queryByRole('note')).toBeNull();
    expect(dartRow(1).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(dartRow(2));
    nextFaces(1, 1, 1, 1, 1, 2, 2);
    fireEvent.click(screen.getByRole('button', { name: 'Roll 2d4 · 2 hits, 1 critical' }));
    const dealt = rollLogStore.getState().rolls.filter((r) => r.kind === 'damage');
    expect(dealt.map((r) => r.expr).sort()).toEqual(['2d4', '5d4']);
  });
});
