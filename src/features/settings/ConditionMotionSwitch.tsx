import { useId } from 'react';
import { setAnimateConditions, useAnimateConditions } from '@/lib/conditionMotion';

/**
 * "Animate condition effects" (WCAG 2.2.2): the one thing in the app that moves
 * at rest can be stopped here, whatever the device's reduced-motion setting
 * says. The colours and marks stay in their still poses.
 */
export function ConditionMotionSwitch() {
  const on = useAnimateConditions();
  const labelId = useId();
  const descId = useId();
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-labelledby={labelId}
        aria-describedby={descId}
        onClick={() => setAnimateConditions(!on)}
        className="-mx-2 flex min-h-tap items-center justify-between gap-3 rounded-control px-2 py-1 text-left transition-colors duration-120 hover:bg-surface-raised"
      >
        <span id={labelId} className="min-w-0 text-body-strong text-ink">
          Animate condition effects
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <span className={`text-label ${on ? 'text-ink' : 'text-ink-muted'}`}>
            {on ? 'On' : 'Off'}
          </span>
          <span
            aria-hidden="true"
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors duration-120 ${
              on ? 'bg-brand' : 'bg-surface-raised ring ring-line-strong ring-inset'
            }`}
          >
            <span
              className={`size-5 rounded-full transition-transform duration-120 ${
                on ? 'translate-x-6 bg-on-brand' : 'translate-x-1 bg-ink-muted'
              }`}
            />
          </span>
        </span>
      </button>
      <p id={descId} className="text-caption text-ink-muted">
        Conditions keep moving on the rolls and stats they change. Off keeps their colours and
        marks, held still.
      </p>
    </div>
  );
}
