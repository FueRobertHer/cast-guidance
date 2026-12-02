import {
  type MouseEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useRef,
  useSyncExternalStore,
} from 'react';
import type { RollResult } from '@/dice/types';
import type { D20Ask } from '@/features/sheet/d20Tests';
import {
  critDice,
  damageFrom,
  followUpStore,
  heldRollStore,
  isD20Ask,
  type Landed,
  rollFrom,
} from '@/stores/heldRoll';
import { rollLogStore } from '@/stores/rollLog';
import { rollOffersStore } from '@/stores/rollOffers';

/**
 * "Quick roll" in Settings: off by default so players see the guided
 * Dis / Normal / Adv prompt first. When on, a single tap on a plain d20
 * control (check, save, skill, initiative, death save, weapon attack or
 * cantrip spell attack) rolls immediately using the sheet's preset mode,
 * while right-clicking or holding opens the full prompt.
 *
 * A preference of this device, not character data, so it lives in localStorage
 * like the theme and condition-motion preferences.
 */
export const QUICK_ROLL_KEY = 'cg.quickRoll';

/** How long a touch/pen press rests before opening the Adv/Dis prompt under Quick Roll. */
export const QUICK_ROLL_HOLD_MS = 450;

/** How far a finger may drift and still count as holding still (matches useLongPress). */
const SLOP_PX = 10;

/** A choice this tab made that storage refused (blocked, or full). */
let unstored: boolean | null = null;

/** Whether Quick Roll is enabled on this device. Defaults to `false`. */
export function isQuickRoll(): boolean {
  if (unstored !== null) return unstored;
  try {
    const stored = localStorage.getItem(QUICK_ROLL_KEY);
    return stored === '1' || stored === 'true' || stored === 'on';
  } catch {
    return false;
  }
}

const listeners = new Set<() => void>();

/** Persists the Quick Roll preference and notifies subscribed components. */
export function setQuickRoll(on: boolean): void {
  try {
    if (on) localStorage.setItem(QUICK_ROLL_KEY, '1');
    else localStorage.removeItem(QUICK_ROLL_KEY);
    unstored = null;
  } catch {
    // Unremembered: this tab keeps it until it closes.
    unstored = on;
  }
  for (const listener of listeners) listener();
}

function subscribe(onChange: () => void): () => void {
  // A choice another tab made arrives through the `storage` event.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== QUICK_ROLL_KEY && event.key !== null) return;
    unstored = null;
    onChange();
  };
  listeners.add(onChange);
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(onChange);
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
  };
}

/** Whether Quick Roll is enabled, re-rendering when it changes here or in another tab. */
export function useQuickRoll(): boolean {
  return useSyncExternalStore(subscribe, isQuickRoll, () => false);
}

type RollFromOptions = Parameters<typeof rollFrom>[3];

/**
 * Like `rollFrom`, but when Quick Roll is enabled on a plain d20 test (no
 * cast-slot prompt and not already waiting for this control), rolls immediately
 * using the sheet's preset condition-derived mode instead of opening the prompt.
 */
export function quickRollFrom(
  from: HTMLElement | null,
  make: () => RollResult | D20Ask,
  onLanded?: Landed,
  options?: RollFromOptions,
): void {
  const { held } = heldRollStore.getState();
  // Same control tapped while its prompt waits: roll with whatever choices were
  // picked in the prompt (Adv/Dis, Portent, Reckless, etc.).
  if (held !== null && from !== null && held.from === from && held.hit === null) {
    rollFrom(from, make, onLanded, options);
    return;
  }
  // Quick Roll off, slot-spending cast, or damage joining a waiting attack:
  // preserve standard prompt/join behaviour untouched.
  if (!isQuickRoll() || options?.cast !== undefined || options?.joins !== undefined) {
    rollFrom(from, make, onLanded, options);
    return;
  }
  let wasAsk = false;
  const quickMake = (): RollResult => {
    const value = make();
    if (!isD20Ask(value)) return value;
    wasAsk = true;
    return {
      ...value.roll({ dropUnnamed: rollOffersStore.getState().before }),
      id: crypto.randomUUID(),
    };
  };
  const quickLanded: Landed = (result) => {
    onLanded?.(result);
    if (!wasAsk || result.id === undefined) return;
    const rollId = result.id;
    const missed = result.meta?.autoFail === true || result.meta?.d20?.natural === 1;
    const crit = result.meta?.attack?.crit === true;
    const after = options?.afterHit;
    if (after !== undefined && !missed) {
      const { ask } = after;
      const go =
        ask === undefined
          ? after.go
          : () => {
              const shown = rollLogStore.getState().rolls.find((r) => r.id === rollId);
              const critWords = shown?.meta?.attack?.crit === true ? ', critical hit' : '';
              const afterWords =
                shown === undefined
                  ? undefined
                  : `${shown.label ?? 'Attack'}: ${shown.total}${critWords}`;
              damageFrom(from, () => ({
                ...ask(),
                after: afterWords,
                ...(options?.next === undefined ? {} : { next: options.next }),
              }));
            };
      followUpStore.setState({
        offer: { id: rollId, expr: crit ? critDice(after.expr) : after.expr, go, from },
      });
    }
    const next = options?.next?.();
    if (next !== undefined) {
      followUpStore.setState({ next: { id: rollId, words: next.words, go: next.go, from } });
    }
  };
  rollFrom(from, quickMake, quickLanded, options);
}

export interface QuickRollHoldHandlers {
  onPointerDown?: (e: PointerEvent<HTMLElement>) => void;
  onPointerMove?: (e: PointerEvent<HTMLElement>) => void;
  onPointerUp?: () => void;
  onPointerCancel?: () => void;
  onContextMenu?: (e: MouseEvent<HTMLElement>) => void;
  onClickCapture?: (e: MouseEvent<HTMLElement>) => void;
}

/**
 * Returns a prop-binder for plain d20 triggers: when Quick Roll is on, a
 * right-click or touch/pen hold (~450ms) opens the full Dis / Normal / Adv
 * prompt instead of rolling immediately. When Quick Roll is off (or `active`
 * is false), native context menu and click behaviour stay untouched.
 */
export function useQuickRollHold() {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const start = useRef<{ x: number; y: number }>(undefined);
  const pressing = useRef<{ el: HTMLElement; run: () => void } | null>(null);
  const heldEl = useRef<HTMLElement | null>(null);

  useEffect(() => () => clearTimeout(timer.current), []);

  const release = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    start.current = undefined;
    pressing.current = null;
  }, []);

  const openPrompt = useCallback((el: HTMLElement, run: () => void) => {
    // If this button's prompt is already open, keep it open rather than rolling it.
    const { held } = heldRollStore.getState();
    if (held !== null && held.from === el && held.hit === null) return;
    run();
  }, []);

  const fire = useCallback(
    (entry: { el: HTMLElement; run: () => void }) => {
      release();
      heldEl.current = entry.el;
      openPrompt(entry.el, entry.run);
    },
    [openPrompt, release],
  );

  return (onPrompt: (from: HTMLElement) => void, active = true): QuickRollHoldHandlers => {
    if (!active) return {};
    return {
      onPointerDown: (e) => {
        heldEl.current = null;
        release();
        if (!isQuickRoll() || e.pointerType === 'mouse' || !e.isPrimary) return;
        const el = e.currentTarget;
        const entry = { el, run: () => onPrompt(el) };
        pressing.current = entry;
        start.current = { x: e.clientX, y: e.clientY };
        timer.current = setTimeout(() => fire(entry), QUICK_ROLL_HOLD_MS);
      },
      onPointerMove: (e) => {
        const from = start.current;
        if (from !== undefined && Math.hypot(e.clientX - from.x, e.clientY - from.y) > SLOP_PX) {
          release();
        }
      },
      onPointerUp: release,
      onPointerCancel: release,
      onContextMenu: (e) => {
        if (!isQuickRoll()) return;
        e.preventDefault();
        const el = e.currentTarget;
        if (pressing.current !== null && pressing.current.el === el) {
          fire(pressing.current);
        } else if (heldEl.current !== el) {
          openPrompt(el, () => onPrompt(el));
        }
      },
      onClickCapture: (e) => {
        if (heldEl.current !== e.currentTarget) return;
        heldEl.current = null;
        if (e.detail > 0) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
    };
  };
}
