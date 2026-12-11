import type { ReactNode } from 'react';
import { Pips, type PipTone } from '@/ui/Pips';
import { PoolAmountSheet } from './PoolAmountSheet';
import { POOL_STEP } from './styles';

/** Up to this many uses a pool is pips; past it, a stepper. */
export const POOL_PIPS_MAX = 12;

/**
 * A pool's uses on Play, spent and given back in place: a pip per use, or past
 * 12 a stepper. Resources draws one per pool, and a granted spell's row its
 * own pool's (`rowPoolKeys`).
 *
 * Point pools (Lay on Hands, ki, sorcery points) outgrow pips fast, and pips
 * can't even reach uses beyond the twelfth; a stepper covers the whole range.
 * ±5 as well as ±1, because a level 20 paladin heals out of a 100-point pool
 * and single taps would not get there. The number between opens a sheet to
 * type an exact amount, and its ring says it is a control: `line-strong`, the
 * 3:1 edge of an outlined control, since `line` is as faint as the rows' own
 * dividers. Where its container (`@container`) is narrower than 28rem the
 * stepper takes a line of its own, spread across it; at 200% text it wraps,
 * since the card clips what overflows.
 */
export function PoolControl({
  label,
  max,
  used,
  onSet,
  tone,
  frame,
}: {
  /** The pool's name, which names each control. */
  label: string;
  max: number;
  used: number;
  /** Sets how many of the pool are spent. */
  onSet: (used: number) => void;
  /** The pips' fill (`Pips`). */
  tone: PipTone;
  /** Up to 12 uses: the pips in the box they share with their count. */
  frame: (pips: ReactNode) => ReactNode;
}) {
  if (max <= POOL_PIPS_MAX) {
    return frame(
      <Pips
        total={max}
        spent={used}
        onChange={onSet}
        label={(use) => `${label} use ${use}`}
        tone={tone}
        title={`${max - used} of ${max} left`}
      />,
    );
  }
  return (
    <div className="flex w-full flex-wrap items-center justify-between gap-1.5 @min-[28rem]:w-auto @min-[28rem]:justify-end">
      {([5, 1] as const).map((step) => (
        <button
          key={`spend-${String(step)}`}
          type="button"
          aria-label={`Spend ${step} ${label}`}
          onClick={() => onSet(Math.min(max, used + step))}
          disabled={used >= max}
          className={POOL_STEP}
        >
          −{step}
        </button>
      ))}
      <PoolAmountSheet
        label={label}
        left={max - used}
        max={max}
        onSet={(left) => onSet(max - left)}
        trigger={
          <button
            type="button"
            title="Type an exact amount"
            className="tap min-w-16 rounded-control px-1 text-body-strong tabular-nums ring ring-line-strong ring-inset hover:bg-surface-hover"
          >
            {/* One span, so its spaces stay: the button is a flex box, which
                drops a space between its own items. */}
            <span>
              {max - used} <span className="font-normal text-ink-muted">/ {max}</span>{' '}
              <span className="sr-only">{label} left</span>
            </span>
          </button>
        }
      />
      {([1, 5] as const).map((step) => (
        <button
          key={`restore-${String(step)}`}
          type="button"
          aria-label={`Restore ${step} ${label}`}
          onClick={() => onSet(Math.max(0, used - step))}
          disabled={used === 0}
          className={POOL_STEP}
        >
          +{step}
        </button>
      ))}
    </div>
  );
}
