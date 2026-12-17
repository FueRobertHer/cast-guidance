import {
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { RollToastDismiss } from '@/lib/rollToastDismissPref';

/**
 * Where the roll toast and its prompts float, and the behaviour every one of
 * them shares (`ToastShell`, `RollToast`, `BatchRollToast`), which load with
 * the toast.
 */

/**
 * Where every toast floats, whatever its edge. No padding of its own: the top
 * accent bar and the bottom timer bar sit flush in its corners, and the zones
 * inside carry the padding, so a focus ring or the x is never cut by its
 * `overflow-hidden`. Its edge is `EDGE`, or a crit's or fumble's in its place.
 */
export const FRAME =
  'fixed inset-x-3 bottom-[calc(76px+env(safe-area-inset-bottom))] z-30 flex flex-col overflow-hidden rounded-sheet bg-surface-toast shadow-toast ring-inset motion-safe:animate-toast-in lg:right-6 lg:bottom-6 lg:left-auto lg:w-80 [:root:has([data-dice-dock])_&]:bottom-[calc(136px+env(safe-area-inset-bottom))] lg:[:root:has([data-dice-dock])_&]:bottom-21';

/** The toast's plain edge: a hairline that holds on a page of any colour. */
export const EDGE = 'ring ring-line-toast';

/**
 * A toast's tallest: the screen above its foot (FRAME's, the dice button's
 * too), less 0.75rem at the top, so its top row and its x stay on screen with
 * text at 200%. Taller, its body scrolls between its header and its footer. On
 * a screen too short for even those (a phone on its side, 212px tall), the
 * whole toast scrolls instead, so both the x and the footer can be reached.
 */
export const PROMPT_FITS =
  'max-h-[calc(100dvh-76px-env(safe-area-inset-bottom)-0.75rem)] lg:max-h-[calc(100dvh-2.25rem)] [:root:has([data-dice-dock])_&]:max-h-[calc(100dvh-136px-env(safe-area-inset-bottom)-0.75rem)] lg:[:root:has([data-dice-dock])_&]:max-h-[calc(100dvh-6rem)] [@media(max-height:500px)]:overflow-y-auto';

/** What holds a toast up: a mouse resting on it, or focus in it. */
export interface ToastHold {
  /** Held: the dismiss timer waits. */
  held: boolean;
  setHovered: (hovered: boolean) => void;
  setFocused: (focused: boolean) => void;
  /** Lets go of the hold, as a toast's controls leave with no blur or leave event. */
  release: () => void;
  /** Lets go of the hold and forgets what pressed the toast: a new roll shows. */
  reset: () => void;
  /**
   * Whether a mouse rests on the toast now: one that rose under a still mouse
   * has had no enter event. Only where there is hover, and never after a finger
   * or pen pressed it, since a tapped element keeps `:hover` (a phone, a
   * touchscreen laptop).
   */
  resting: () => boolean;
  /** For the toast's root: a mouse's enter and leave (a tap's enter has no leave after it). */
  pointer: {
    onPointerEnter: (event: PointerEvent) => void;
    onPointerLeave: (event: PointerEvent) => void;
    onPointerDown: (event: PointerEvent) => void;
  };
  /** For the toast's root: focus coming in, and leaving it altogether. */
  focus: {
    onFocus: (event: FocusEvent) => void;
    onBlur: (event: FocusEvent) => void;
  };
}

/**
 * The hold every toast shares: it waits while the pointer is on it or it has
 * focus, so a slow reader can finish it (WCAG 2.2.1).
 */
export function useToastHold(box: RefObject<HTMLElement | null>): ToastHold {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  // What last pressed the toast: a tap leaves `:hover` behind.
  const pressedBy = useRef<string | null>(null);
  const release = useCallback(() => {
    setHovered(false);
    setFocused(false);
  }, []);
  const reset = useCallback(() => {
    release();
    pressedBy.current = null;
  }, [release]);
  const resting = useCallback(
    () =>
      window.matchMedia?.('(hover: hover)').matches === true &&
      (pressedBy.current === null || pressedBy.current === 'mouse') &&
      box.current?.matches(':hover') === true,
    [box],
  );
  return {
    held: hovered || focused,
    setHovered,
    setFocused,
    release,
    reset,
    resting,
    pointer: {
      onPointerEnter: (event) => {
        if (event.pointerType === 'mouse') setHovered(true);
      },
      onPointerLeave: (event) => {
        if (event.pointerType === 'mouse') setHovered(false);
      },
      onPointerDown: (event) => {
        pressedBy.current = event.pointerType;
      },
    },
    focus: {
      onFocus: () => setFocused(true),
      onBlur: (event) => {
        if (
          !(event.relatedTarget instanceof Node) ||
          !event.currentTarget.contains(event.relatedTarget)
        )
          setFocused(false);
      },
    },
  };
}

/** The bottom timer bar's state: how long it drains, whether it waits, and its round. */
export interface ToastTimer {
  seconds: number;
  paused: boolean;
  /** Changes when the timer starts over in full, so the bar does too. */
  round: number;
}

/**
 * A finished result's timer (Settings, "Auto-dismiss roll results"): `done`
 * after `choice` seconds unless held, starting over in full once the hold lets
 * go, or `what` it times changes (a reroll's new roll). `'off'`, or not
 * `active` (a result with something still to decide), it never runs. Returns
 * the bar to draw, or null for none.
 */
export function useDismissTimer(
  active: boolean,
  choice: RollToastDismiss,
  hold: ToastHold,
  done: () => void,
  what?: unknown,
): ToastTimer | null {
  const live = active && choice !== 'off';
  const seconds = choice === 'off' ? 0 : choice;
  const latest = useRef(done);
  latest.current = done;
  const { held, resting, setHovered } = hold;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `what` starts it over
  useEffect(() => {
    if (!live || held) return;
    const timer = setTimeout(() => {
      if (resting()) setHovered(true);
      else latest.current();
    }, seconds * 1000);
    return () => clearTimeout(timer);
  }, [live, held, seconds, resting, setHovered, what]);
  // The timer starts over in full once a hold lets go, so the bar does as well.
  const [round, setRound] = useState(0);
  const wasHeld = useRef(held);
  const wasWhat = useRef(what);
  useLayoutEffect(() => {
    if ((wasHeld.current && !held) || wasWhat.current !== what) setRound((n) => n + 1);
    wasHeld.current = held;
    wasWhat.current = what;
  }, [held, what]);
  return live ? { seconds, paused: held, round } : null;
}

/**
 * The quiet guard on a toast's forward button (its bottom-right corner), so a
 * double tap never lands on the next step that takes its place (Roll, then
 * Damage, then Roll damage, then Next attack). It never disables the button,
 * nor dims it: a click it ignores simply does nothing.
 *
 * - A key held down (`repeat`) never presses it again.
 * - A press that started before this step showed never finishes on it.
 * - Within `ARMING_MS` of a forward button pressing this step into place, a
 *   tap or click does nothing. A step opened any other way (a prompt from a
 *   chip on the sheet) takes a click at once.
 *
 * What ties consecutive steps together is kept here, outside any one toast:
 * each step is a toast of its own, mounted in the last one's place.
 */
export const ARMING_MS = 300;
let armingMs = ARMING_MS;

/** Sets the arming window, for tests: 0 turns it off (tests-fixtures/jsdomSetup.ts). */
export function setArmingMs(ms: number): void {
  armingMs = ms;
}

/** When a forward button last went through, by `Date.now()`. */
let firedAt = Number.NEGATIVE_INFINITY;
/**
 * Presses and steps in the order they happened: a press is stale when a step
 * showed after it. A count, not a time, so two in the same millisecond still
 * have an order.
 */
let tick = 0;
/** The tick of a press not yet finished by a click, or null when none is down. */
let downTick: number | null = null;
/** Pointer presses are watched once, for the whole page. */
let watching = false;

function watchPresses(): void {
  if (watching || typeof document === 'undefined') return;
  watching = true;
  document.addEventListener(
    'pointerdown',
    () => {
      tick += 1;
      downTick = tick;
    },
    true,
  );
  // On the way back up, after the toast's own handler read it.
  const done = () => {
    downTick = null;
  };
  document.addEventListener('click', done);
  document.addEventListener('pointercancel', done);
}

/** Forgets every press and step, for tests. */
export function resetArming(): void {
  firedAt = Number.NEGATIVE_INFINITY;
  downTick = null;
}

/** What to spread on a forward button: its press and its keys. */
export interface PrimaryProps {
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
}

/**
 * Arms the toast's forward button for the step `transitionKey` names, and
 * returns `arm`, which wraps what the button does in the guards above.
 */
export function usePrimaryArming(
  transitionKey: unknown,
): (act: (event: MouseEvent<HTMLButtonElement>) => void) => PrimaryProps {
  const shownTick = useRef(0);
  const armedUntil = useRef(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each new step arms again
  useLayoutEffect(() => {
    watchPresses();
    tick += 1;
    shownTick.current = tick;
    const now = Date.now();
    // Pressed into place by the forward button just now: the window opens.
    armedUntil.current = now - firedAt <= armingMs ? now + armingMs : 0;
  }, [transitionKey]);
  return (act) => ({
    // A held key presses once: Enter's repeats would each press it again.
    onKeyDown: (event) => {
      if ((event.key === 'Enter' || event.key === ' ') && event.repeat) event.preventDefault();
    },
    onClick: (event) => {
      // A click from the keyboard has no pointer (`detail` 0), and none is stale.
      const fromPointer = event.detail > 0;
      if (fromPointer && downTick !== null && downTick < shownTick.current) return;
      if (fromPointer && Date.now() < armedUntil.current) return;
      firedAt = Date.now();
      act(event);
    },
  });
}
