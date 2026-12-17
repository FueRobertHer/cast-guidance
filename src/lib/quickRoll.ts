import { type MouseEvent, type PointerEvent, useCallback, useEffect, useRef } from 'react';
import type { RollResult } from '@/dice/types';
import {
  critDice,
  damageFrom,
  followUpStore,
  heldRollStore,
  isD20Ask,
  type Landed,
  rollFrom,
  rollHeld,
} from '@/stores/heldRoll';
import { rollLogStore } from '@/stores/rollLog';
import { rollOffersStore } from '@/stores/rollOffers';
import type { D20Ask } from '@/ui/d20Tests';
import { devicePref } from './devicePref';
import { isMultiAttackBatch } from './multiAttackPref';
import { QUICK_ROLL_KEY, quickRollStoredOn } from './quickRollKey';

/**
 * "Quick roll" in Settings: off by default so players see the guided
 * Dis / Normal / Adv prompt first. When on, a single tap on a plain d20
 * control (check, save, skill, initiative, death save, weapon attack or
 * cantrip spell attack) rolls immediately using the sheet's preset mode,
 * while right-clicking or holding opens the full prompt.
 *
 * The stored choice, its key and the move off the old key live in
 * `quickRollKey.ts`, which the entry point loads without this module's dice.
 */

/** How long a touch/pen press rests before opening the Adv/Dis prompt under Quick Roll. */
export const QUICK_ROLL_HOLD_MS = 450;

/** How far a finger may drift and still count as holding still (matches useLongPress). */
const SLOP_PX = 10;

export const quickRollPref = devicePref<boolean>({
  key: QUICK_ROLL_KEY,
  parse: quickRollStoredOn,
  serialize: (on) => (on ? '1' : null),
  fallback: false,
});

/** Whether Quick Roll is enabled on this device. Defaults to `false`. */
export function isQuickRoll(): boolean {
  return quickRollPref.get();
}

/** Persists the Quick Roll preference and notifies subscribed components. */
export function setQuickRoll(on: boolean): void {
  quickRollPref.set(on);
}

/** Whether Quick Roll is enabled, re-rendering when it changes here or in another tab. */
export function useQuickRoll(): boolean {
  return quickRollPref.use();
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
  // A cantrip's beams with "all at once" on: every beam rolls with the tap,
  // into the hit picker. A weapon's attacks never do: a tap is one attack. A
  // volley that must roll first (every dart before any lands) always does.
  const batch = options?.batch;
  const forced = batch?.requireBatch === true;
  if (
    batch !== undefined &&
    (forced || (batch.quick === true && isMultiAttackBatch())) &&
    batch.blockedReason === undefined &&
    (batch.max?.(null) ?? 1) > 1
  ) {
    // Up to a count the player sets: the prompt asks how many first.
    if (forced && batch.upTo === true) {
      rollFrom(from, make, onLanded, options);
      return;
    }
    rollFrom(from, make, onLanded, { ...options, silent: true });
    if (heldRollStore.getState().held?.from === from) rollHeld();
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
        offer: {
          id: rollId,
          expr: crit ? (after.critExpr ?? critDice(after.expr)) : after.expr,
          ...(after.critExpr === undefined ? {} : { critExpr: after.critExpr }),
          go,
          ...(ask === undefined ? {} : { opens: true }),
          from,
        },
      });
    }
    const next = options?.next?.();
    if (next !== undefined) {
      followUpStore.setState({
        next: { id: rollId, words: next.words, go: next.go, from, label: next.label },
      });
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
