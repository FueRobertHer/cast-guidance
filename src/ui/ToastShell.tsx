import { X } from 'lucide-react';
import {
  type HTMLAttributes,
  type ReactNode,
  type Ref,
  useCallback,
  useLayoutEffect,
  useState,
} from 'react';
import { rollToastUiStore } from '@/stores/rollToastUi';
import { EDGE, FRAME, type ToastTimer } from './toastFrame';

/** The toast's role, as its top bar and its forward button show it. */
export type ToastAccent = 'roll' | 'danger' | 'heal';

const ACCENT: Record<ToastAccent, string> = {
  roll: 'bg-roll',
  danger: 'bg-danger',
  heal: 'bg-heal',
};

/**
 * The forward button in the footer's bottom-right corner, in its role's
 * colour: a d20 test, an attack or a cast in `roll`, damage in `danger-fill`,
 * healing in `heal`. Spread with `usePrimaryArming`'s guard.
 */
export const PRIMARY: Record<ToastAccent, string> = {
  roll: 'bg-roll text-on-roll hover:brightness-108',
  danger: 'bg-danger-fill text-on-danger hover:brightness-108',
  heal: 'bg-heal text-on-heal hover:brightness-108',
};

/** The forward button's shape: anchored right, wrapping to a line of its own when it must. */
export const PRIMARY_SHAPE =
  'ml-auto inline-flex min-h-tap max-w-full items-center gap-1.5 rounded-pill px-5 font-bold text-label';

/** A quieter footer button: back, a second way forward, or a way out. */
export const OUTLINE =
  'inline-flex min-h-tap max-w-full items-center gap-1.5 rounded-pill px-3.5 font-semibold text-ink text-label ring ring-line-strong ring-inset hover:bg-surface-hover';

/**
 * Publishes the toast's height on the root element as `--roll-toast-h`, and
 * `--roll-toast-gap` beside it (`0.5rem` while it has one), so a notice rises
 * above it (NoticeToast). Zero while a modal sheet hides it (`hides`, and
 * `data-aria-hidden` on it or a box around it), and gone once it unmounts.
 */
function useToastHeight(hides: boolean): (el: HTMLElement | null) => void {
  const [el, ref] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (el === null) return;
    const root = document.documentElement.style;
    const measure = () => {
      const hidden = hides && el.closest('[data-aria-hidden]') !== null;
      const h = hidden ? 0 : el.offsetHeight;
      root.setProperty('--roll-toast-h', `${h}px`);
      root.setProperty('--roll-toast-gap', h > 0 ? '0.5rem' : '0px');
    };
    measure();
    const size = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    size?.observe(el);
    // A modal sheet marks what it hides from assistive tech as it opens and closes.
    const sheet =
      !hides || typeof MutationObserver === 'undefined' ? null : new MutationObserver(measure);
    sheet?.observe(document.body, {
      attributes: true,
      attributeFilter: ['data-aria-hidden'],
      subtree: true,
    });
    return () => {
      size?.disconnect();
      sheet?.disconnect();
      root.removeProperty('--roll-toast-h');
      root.removeProperty('--roll-toast-gap');
    };
  }, [el, hides]);
  return ref;
}

/** Says whether the toast shows a forward button, for the dice button to step down. */
function useHasPrimary(hasPrimary: boolean): void {
  useLayoutEffect(() => {
    rollToastUiStore.getState().setHasPrimary(hasPrimary);
  }, [hasPrimary]);
  useLayoutEffect(() => () => rollToastUiStore.getState().setHasPrimary(false), []);
}

/**
 * Every roll toast's frame (DS-001 RollToast), in three zones:
 *
 * - a 3px bar across the top in its role's colour (`accent`);
 * - the header: `lead` (the control that rolled, or a tile), `title`, and the
 *   x, always top-right at 44 by 44. In a toast under 15rem wide (text at
 *   about 110% or more on a 320px phone) the title takes a line of its own
 *   under the lead and the x, rather than push the x past the toast (WCAG
 *   1.4.4 and 1.4.10);
 * - the body, which alone scrolls when the toast is taller than the screen;
 * - the footer, with the forward button in its bottom-right corner;
 *
 * and, for a finished result that hides itself, a bar under the footer that
 * drains as its time runs out, waiting while it is held.
 */
export function ToastShell({
  boxRef,
  name,
  accent,
  edge = EDGE,
  className = '',
  hidesUnderSheet = false,
  lead,
  title,
  close,
  body,
  footer,
  hasPrimary,
  timer,
  rootProps,
}: {
  boxRef?: Ref<HTMLDivElement> | undefined;
  /** The group's accessible name. */
  name: string;
  accent: ToastAccent;
  /** Its edge: the hairline, or a crit's or a fumble's in its colour. */
  edge?: string | undefined;
  /** More classes for the frame: its height cap, how it hides under a sheet. */
  className?: string | undefined;
  /** It steps out of sight while a modal sheet holds the page, so it has no height then. */
  hidesUnderSheet?: boolean | undefined;
  lead?: ReactNode;
  title: ReactNode;
  close: {
    /** The x's accessible name. */
    label: string;
    onClose: () => void;
    ref?: Ref<HTMLButtonElement> | undefined;
  };
  body?: ReactNode;
  footer?: ReactNode;
  /** Whether the footer shows a forward button. */
  hasPrimary: boolean;
  timer?: ToastTimer | null | undefined;
  rootProps?: HTMLAttributes<HTMLDivElement> | undefined;
}) {
  const measure = useToastHeight(hidesUnderSheet);
  useHasPrimary(hasPrimary);
  const setRef = useCallback(
    (el: HTMLDivElement | null) => {
      measure(el);
      if (typeof boxRef === 'function') boxRef(el);
      else if (boxRef != null) boxRef.current = el;
    },
    [measure, boxRef],
  );
  const hasBody = body !== undefined && body !== null && body !== false;
  const hasFooter = footer !== undefined && footer !== null && footer !== false;
  const hasLead = lead !== undefined && lead !== null && lead !== false;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of controls, not a fieldset of inputs
    <div
      {...rootProps}
      ref={setRef}
      role="group"
      aria-label={name}
      className={`${FRAME} ${edge} ${className}`}
    >
      <div aria-hidden="true" className={`h-[3px] w-full shrink-0 ${ACCENT[accent]}`} />
      <div
        className={`@container shrink-0 pt-2 pr-2 pl-3 ${hasBody || hasFooter ? 'pb-1' : 'pb-3'}`}
      >
        <div className="flex items-center gap-3 text-left @max-[15rem]:grid @max-[15rem]:grid-cols-[minmax(0,1fr)_auto] @max-[15rem]:gap-y-1">
          {hasLead && (
            <span className="flex shrink-0 @max-[15rem]:col-start-1 @max-[15rem]:row-start-1">
              {lead}
            </span>
          )}
          <div
            className={`block min-w-20 flex-1 @max-[15rem]:min-w-0 ${
              hasLead
                ? '@max-[15rem]:col-span-2 @max-[15rem]:row-start-2'
                : '@max-[15rem]:col-start-1 @max-[15rem]:row-start-1'
            }`}
          >
            {title}
          </div>
          <button
            ref={close.ref}
            type="button"
            aria-label={close.label}
            onClick={close.onClose}
            className="inline-flex size-11 shrink-0 items-center justify-center self-start rounded-full text-ink-muted hover:bg-surface-hover @max-[15rem]:col-start-2 @max-[15rem]:row-start-1"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
      </div>
      {hasBody && (
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pt-1 pr-2 pb-3 pl-3 empty:hidden [@media(max-height:500px)]:flex-none [@media(max-height:500px)]:overflow-visible">
          {body}
        </div>
      )}
      {hasFooter && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-line border-t px-3 py-2">
          {footer}
        </div>
      )}
      {timer != null && (
        <div aria-hidden="true" className="h-[3px] w-full shrink-0 bg-line motion-reduce:hidden">
          <div
            key={timer.round}
            data-toast-timer=""
            className="toast-timer-bar h-full w-full bg-ink-muted"
            style={{
              animationDuration: `${timer.seconds}s`,
              animationPlayState: timer.paused ? 'paused' : 'running',
            }}
          />
        </div>
      )}
    </div>
  );
}
