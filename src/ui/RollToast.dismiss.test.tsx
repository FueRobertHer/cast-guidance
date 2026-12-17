// @vitest-environment jsdom
// How long the roll toast stays, as Settings says: off keeps it until closed,
// a number of seconds hides it then, with a bar running down that a resting
// pointer or the focus pauses. Its frame: the header that opens the roll
// history once nothing is left to decide, the x beside it, the forward button
// the dice dock gives way to, and the height notices sit above.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { setTableCrit } from '@/dice/roll';
import type { RollResult } from '@/dice/types';
import { setRollToastDismiss } from '@/lib/rollToastDismissPref';
import { getAnnouncerState, resetAnnouncer } from '@/stores/announcer';
import { diceTrayStore } from '@/stores/diceTray';
import { cancelHeld, followUpStore, rollFrom } from '@/stores/heldRoll';
import { rollLogStore } from '@/stores/rollLog';
import { rollOffersStore } from '@/stores/rollOffers';
import { rollToastUiStore } from '@/stores/rollToastUi';
import { d20Ask } from '@/ui/d20Tests';
import { ROLL_TOAST_MS, RollToast } from './RollToast';

const bardic = {
  dice: '1d8',
  source: 'Bardic Inspiration',
  effectId: 'b1',
  once: true,
  ifFailed: false,
};

const save: RollResult = {
  expr: '1d20+2',
  label: 'DEX save',
  total: 11,
  at: 0,
  terms: [
    { kind: 'dice', sign: 1, sides: 20, rolls: [{ v: 9, kept: true }] },
    { kind: 'mod', value: 2 },
  ],
  meta: { d20: { natural: 9 } },
};
const offered: RollResult = { ...save, meta: { d20: { natural: 9 }, offers: [bardic] } };

const result = () => screen.queryByRole('group', { name: 'Roll result' });
const bar = () => document.querySelector<HTMLElement>('[data-toast-timer]');
const spoken = () => getAnnouncerState().messages.map((m) => m.text);
const land = (r: RollResult) => act(() => rollLogStore.getState().append(r));
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const rootStyle = () => document.documentElement.style;

/** A d20 check from a chip on the page, so its prompt is the page's, not a sheet's. */
function askCheck(): HTMLButtonElement {
  const chip = document.createElement('button');
  chip.textContent = 'Athletics';
  document.body.appendChild(chip);
  act(() => rollFrom(chip, () => d20Ask('1d20+3', { label: 'Athletics check' })));
  return chip;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  resetAnnouncer();
});

afterEach(() => {
  cleanup();
  act(() => cancelHeld());
  setRollToastDismiss(6);
  vi.useRealTimers();
  vi.restoreAllMocks();
  resetAnnouncer();
  rollLogStore.setState({ rolls: [], seq: 0 });
  rollOffersStore.setState({ spend: null, pay: null, expired: 0, before: false });
  followUpStore.setState({ offer: null });
  diceTrayStore.setState({ mounted: 0, open: false, returnTo: null });
  document.body.replaceChildren();
});

describe('how long the result stays', () => {
  it('stays until closed when Settings turns hiding off, with no bar', () => {
    setRollToastDismiss('off');
    render(<RollToast />);
    land(save);
    expect(bar()).toBeNull();
    wait(10 * 60_000);
    expect(result()).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Close roll result' }));
    expect(result()).toBeNull();
  });

  it('goes after the seconds Settings picked, its bar running for as long', () => {
    setRollToastDismiss(4);
    render(<RollToast />);
    land(save);
    expect(bar()?.style.animationDuration).toBe('4s');
    expect(bar()?.style.animationPlayState).toBe('running');
    wait(3999);
    expect(result()).not.toBeNull();
    wait(1);
    expect(result()).toBeNull();
  });

  it('goes after the default when nothing was picked', () => {
    render(<RollToast />);
    land(save);
    wait(ROLL_TOAST_MS - 1);
    expect(result()).not.toBeNull();
    wait(1);
    expect(result()).toBeNull();
  });

  it('pauses under a resting mouse, then starts over in full once it leaves', () => {
    setRollToastDismiss(4);
    render(<RollToast />);
    land(save);
    wait(3000);
    const box = result() as HTMLElement;
    fireEvent.pointerEnter(box, { pointerType: 'mouse' });
    expect(bar()?.style.animationPlayState).toBe('paused');
    wait(60_000);
    expect(result()).not.toBeNull();

    const before = bar();
    fireEvent.pointerLeave(box, { pointerType: 'mouse' });
    // The bar is a new one, run again from full.
    expect(bar()).not.toBe(before);
    expect(bar()?.style.animationPlayState).toBe('running');
    wait(3999);
    expect(result()).not.toBeNull();
    wait(1);
    expect(result()).toBeNull();
  });

  it('pauses while the focus is inside, and not for a touch', () => {
    setRollToastDismiss(4);
    render(<RollToast />);
    land(save);
    const box = result() as HTMLElement;
    // A finger passing over is no resting pointer.
    fireEvent.pointerEnter(box, { pointerType: 'touch' });
    expect(bar()?.style.animationPlayState).toBe('running');

    act(() => screen.getByRole('button', { name: 'Close roll result' }).focus());
    expect(bar()?.style.animationPlayState).toBe('paused');
    wait(60_000);
    expect(result()).not.toBeNull();
    act(() => (document.activeElement as HTMLElement).blur());
    wait(4000);
    expect(result()).toBeNull();
  });

  it('waits on a die still to add, however long, with no bar', () => {
    setRollToastDismiss(4);
    render(<RollToast />);
    land(offered);
    expect(bar()).toBeNull();
    wait(5 * 60_000);
    expect(result()).not.toBeNull();
  });

  it('closes when the sheet behind it goes', () => {
    setRollToastDismiss('off');
    render(<RollToast />);
    land(save);
    act(() => rollToastUiStore.getState().dismiss());
    expect(result()).toBeNull();
  });
});

describe('the result header', () => {
  it('opens the roll history once nothing is left to decide, the x apart from it', () => {
    act(() => {
      diceTrayStore.getState().mount();
    });
    render(<RollToast />);
    land(save);
    const header = screen.getByRole('button', { name: /^DEX save: 11\. .*Open roll history$/ });
    expect(screen.getByRole('button', { name: 'Close roll result' })).not.toBe(header);
    fireEvent.click(header);
    expect(diceTrayStore.getState()).toMatchObject({ open: true, view: 'history' });
    expect(result()).toBeNull();
  });

  it('is no button while a die waits to be added', () => {
    act(() => {
      diceTrayStore.getState().mount();
    });
    render(<RollToast />);
    land(offered);
    expect(screen.queryByRole('button', { name: /Open roll history$/ })).toBeNull();
  });

  it('is no button with no tray to open', () => {
    render(<RollToast />);
    land(save);
    expect(screen.queryByRole('button', { name: /Open roll history$/ })).toBeNull();
  });
});

describe('the frame', () => {
  it('tells the dice dock when a forward button shows, and when it goes', () => {
    render(<RollToast />);
    land(save);
    // A plain result has nothing to step forward to.
    expect(rollToastUiStore.getState().hasPrimary).toBe(false);
    act(() => cancelHeld());
    askCheck();
    expect(rollToastUiStore.getState().hasPrimary).toBe(true);
    act(() => cancelHeld());
    expect(rollToastUiStore.getState().hasPrimary).toBe(false);
  });

  it('publishes its height for notices to sit above, and takes it back closed', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(120);
    setRollToastDismiss('off');
    render(<RollToast />);
    land(save);
    expect(rootStyle().getPropertyValue('--roll-toast-h')).toBe('120px');
    expect(rootStyle().getPropertyValue('--roll-toast-gap')).toBe('0.5rem');
    fireEvent.click(screen.getByRole('button', { name: 'Close roll result' }));
    expect(rootStyle().getPropertyValue('--roll-toast-h')).toBe('');
    expect(rootStyle().getPropertyValue('--roll-toast-gap')).toBe('');
  });

  it('counts a prompt hidden under a sheet as no height', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(200);
    render(
      <div data-aria-hidden="true">
        <RollToast />
      </div>,
    );
    askCheck();
    expect(rootStyle().getPropertyValue('--roll-toast-h')).toBe('0px');
    expect(rootStyle().getPropertyValue('--roll-toast-gap')).toBe('0px');
  });
  it('keeps the height of a prompt a sheet asked, which stays in sight over it', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(200);
    render(
      <div data-aria-hidden="true">
        <RollToast />
      </div>,
    );
    const sheet = document.createElement('div');
    sheet.setAttribute('role', 'dialog');
    const chip = document.createElement('button');
    sheet.appendChild(chip);
    document.body.appendChild(sheet);
    act(() => rollFrom(chip, () => d20Ask('1d20+3', { label: 'Athletics check' })));
    expect(rootStyle().getPropertyValue('--roll-toast-h')).toBe('200px');
    expect(rootStyle().getPropertyValue('--roll-toast-gap')).toBe('0.5rem');
  });
});

describe('the prompt', () => {
  it('cancels from its x, and from Esc', () => {
    render(<RollToast />);
    askCheck();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel this roll' }));
    expect(screen.queryByRole('group', { name: /choose and roll$/ })).toBeNull();

    askCheck();
    const group = screen.getByRole('group', { name: 'Athletics check, choose and roll' });
    fireEvent.keyDown(group, { key: 'Escape' });
    expect(screen.queryByRole('group', { name: /choose and roll$/ })).toBeNull();
    expect(rollLogStore.getState().rolls).toEqual([]);
  });

  it('scrolls its chip clear only when the prompt would cover it', () => {
    const rect = (left: number, right: number, top: number, bottom: number) =>
      ({ left, right, top, bottom, width: right - left, height: bottom - top }) as DOMRect;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      rect(500, 820, 600, 800),
    );
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockReturnValue(600);
    const scrolled = vi.spyOn(window, 'scrollBy').mockImplementation(() => {});
    // jsdom leaves the page's scrolling element out; a browser has one.
    Object.defineProperty(document, 'scrollingElement', {
      configurable: true,
      get: () => document.documentElement,
    });
    onTestFinished(() => {
      Reflect.deleteProperty(document, 'scrollingElement');
    });
    render(<RollToast />);

    // A chip in the left column, beside the prompt at the right: nothing to clear.
    const beside = document.createElement('button');
    beside.getBoundingClientRect = () => rect(0, 200, 650, 700);
    document.body.appendChild(beside);
    act(() => rollFrom(beside, () => d20Ask('1d20+3', { label: 'Athletics check' })));
    expect(scrolled).not.toHaveBeenCalled();
    act(() => cancelHeld());

    // A chip under the prompt: scrolled up past its top, with room to spare.
    const under = document.createElement('button');
    under.getBoundingClientRect = () => rect(520, 600, 650, 700);
    document.body.appendChild(under);
    act(() => rollFrom(under, () => d20Ask('1d20+1', { label: 'Stealth check' })));
    expect(scrolled).toHaveBeenCalledWith({ top: 700 - 600 + 8 });
  });

  it('says so when another roll takes a waiting one’s place', () => {
    render(<RollToast />);
    askCheck();
    const chip = document.createElement('button');
    document.body.appendChild(chip);
    act(() => rollFrom(chip, () => d20Ask('1d20+1', { label: 'Stealth check' })));
    expect(spoken()).toContain('Athletics check: not rolled, another roll took its place.');
    expect(screen.getByRole('group', { name: 'Stealth check, choose and roll' })).not.toBeNull();
  });
});

describe('critical damage note', () => {
  const critAttack = (id: string): RollResult => ({
    id,
    expr: '1d20+5',
    label: 'Longsword attack',
    total: 25,
    at: 0,
    terms: [
      { kind: 'dice', sign: 1, sides: 20, rolls: [{ v: 20, kept: true }] },
      { kind: 'mod', value: 5 },
    ],
    meta: { d20: { natural: 20 }, attack: { by: 'c1', of: 'longsword', crit: true } },
  });

  it('matches the active critical damage table rule', () => {
    onTestFinished(() => setTableCrit('doubleDice'));
    render(<RollToast />);

    // Default as-written rule: double the dice.
    setTableCrit('doubleDice');
    act(() => {
      followUpStore.setState({
        offer: { id: 'crit-1', expr: '2d8+3', opens: true, from: null, go: () => {} },
      });
    });
    land(critAttack('crit-1'));
    expect(
      screen.getByText('Doubled for the crit: every damage die rolls twice, the modifiers once.'),
    ).not.toBeNull();

    // Crunchy crits: max the dice, then roll.
    setTableCrit('maxPlusRoll');
    act(() => {
      followUpStore.setState({
        offer: { id: 'crit-2', expr: '2d8+3', opens: true, from: null, go: () => {} },
      });
    });
    land(critAttack('crit-2'));
    expect(screen.getByText('Critical damage: max the dice, then roll.')).not.toBeNull();
    expect(screen.queryByText(/every damage die rolls twice/)).toBeNull();

    // Double the total.
    setTableCrit('doubleTotal');
    act(() => {
      followUpStore.setState({
        offer: { id: 'crit-3', expr: '2d8+3', opens: true, from: null, go: () => {} },
      });
    });
    land(critAttack('crit-3'));
    expect(screen.getByText('Critical damage: double the total.')).not.toBeNull();
    expect(screen.queryByText(/every damage die rolls twice/)).toBeNull();
  });
});
