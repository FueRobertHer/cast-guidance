import { roll } from '@/dice/roll';
import type { DerivedResource, DerivedSheet, PlayState } from '@/engine/types';
import { ForetoldNumbers } from '@/features/sheet/ForetoldNumbers';
import { backCaption } from '@/features/sheet/rest';
import { payOffer } from '@/features/sheet/rollPrice';
import type { DocUpdater } from '@/stores/characterSession';
import { FeatureInfoSheet, findFeatureInfo } from '@/ui/FeatureInfoSheet';
import { Pips } from '@/ui/Pips';
import { listClass } from '@/ui/surfaces';
import { PlaySection } from './PlaySection';
import { PoolAmountSheet } from './PoolAmountSheet';
import { POOL_STEP, RULES } from './styles';

/**
 * Folded, what is left: one pool says how much of it ("2 of 2 Channel
 * Divinity"), several how many still have some. Never a sum of uses, which
 * would add Lay on Hands' points to Channel Divinity's uses.
 */
export function resourcesSummary(
  pools: readonly DerivedResource[],
  usedOf: (key: string) => number,
): string {
  const [only] = pools;
  if (pools.length === 1 && only !== undefined) {
    return `${Math.max(0, only.max - usedOf(only.key))} of ${only.max} ${only.label}`;
  }
  const withUses = pools.filter((r) => usedOf(r.key) < r.max).length;
  return `${withUses} of ${pools.length} with uses left`;
}

/**
 * The resources with pips: a row per pool, and a point pool's stepper. `pools`
 * is what it lists (`resourcePools`): a spell's own pool is on its row in
 * Granted spells instead.
 */
export function ResourcesCard({
  charId,
  sheet,
  pools,
  play,
  update,
  usedOf,
  setUsed,
}: {
  charId: string;
  sheet: DerivedSheet;
  pools: readonly DerivedResource[];
  play: PlayState;
  update: DocUpdater;
  usedOf: (key: string) => number;
  setUsed: (key: string, used: number) => void;
}) {
  return (
    <PlaySection
      charId={charId}
      id="resources"
      title="Resources"
      summary={resourcesSummary(pools, usedOf)}
    >
      {/* One list, a row per pool: its name and when it comes back on the
              left, the pips (or a point pool's stepper) at the end, wrapping
              under the name where a long pool does not fit beside it. The row
              is the stepper's query container. */}
      <div className={listClass}>
        {pools.map((r) => {
          const used = usedOf(r.key);
          const info = findFeatureInfo(sheet.features, r.label, r.origin);
          return (
            <div
              key={r.key}
              className="@container flex min-h-14 flex-wrap items-center justify-end gap-x-2 py-1 pr-2 pl-4"
            >
              <div className="flex min-w-0 flex-1 basis-32 flex-col items-start py-1">
                {info !== undefined ? (
                  <FeatureInfoSheet
                    title={info.title}
                    subtitle={r.origin}
                    entries={info.entries}
                    trigger={
                      <button
                        type="button"
                        className={`min-h-6 min-w-6 text-left text-body-strong ${RULES} underline-offset-4`}
                        title="What does this do?"
                      >
                        {r.label}
                      </button>
                    }
                  />
                ) : (
                  <span className="text-body-strong">{r.label}</span>
                )}
                <span className="text-caption text-ink-muted">{backCaption(r)}</span>
              </div>
              {r.foretell === true ? (
                <ForetoldNumbers
                  pool={r}
                  used={used}
                  numbers={play.foretold?.[r.key]}
                  onUse={(v) =>
                    update(
                      (d) =>
                        void payOffer(d.play, {
                          spends: [{ key: r.key, max: r.max, amount: 1 }],
                          reaction: false,
                          words: `uses the foretold ${v}`,
                          foretold: { key: r.key, v },
                        }),
                      `Used ${r.label}'s ${v}`,
                    )
                  }
                  onRoll={(count) =>
                    update((d) => {
                      d.play.foretold = {
                        ...d.play.foretold,
                        [r.key]: Array.from({ length: count }, () => roll('1d20').total),
                      };
                    }, `Rolled ${r.label}`)
                  }
                />
              ) : r.max > 12 ? (
                // Point pools (Lay on Hands, ki, sorcery points) outgrow
                // pips fast, and pips can't even reach uses beyond the
                // twelfth; a stepper covers the whole range. ±5 as well as
                // ±1, because a level 20 paladin heals out of a 100-point
                // pool and single taps would not get there. The number
                // between opens a sheet to type an exact amount, and its
                // ring says it is a control: `line-strong`, the 3:1 edge of
                // an outlined control, since `line` is as faint as the
                // rows' own dividers. In a row narrower than 28rem
                // the stepper takes a line of its own, spread across it;
                // at 200% text it wraps, since the card clips what overflows.
                <div className="flex w-full flex-wrap items-center justify-between gap-1.5 @min-[28rem]:w-auto @min-[28rem]:justify-end">
                  {([5, 1] as const).map((step) => (
                    <button
                      key={`spend-${String(step)}`}
                      type="button"
                      aria-label={`Spend ${step} ${r.label}`}
                      onClick={() => setUsed(r.key, Math.min(r.max, used + step))}
                      disabled={used >= r.max}
                      className={POOL_STEP}
                    >
                      −{step}
                    </button>
                  ))}
                  <PoolAmountSheet
                    label={r.label}
                    left={r.max - used}
                    max={r.max}
                    onSet={(left) => setUsed(r.key, r.max - left)}
                    trigger={
                      <button
                        type="button"
                        title="Type an exact amount"
                        className="tap min-w-16 rounded-control px-1 text-body-strong tabular-nums ring ring-line-strong ring-inset hover:bg-surface-hover"
                      >
                        {/* One span, so its spaces stay: the button is a flex
                            box, which drops a space between its own items. */}
                        <span>
                          {r.max - used}{' '}
                          <span className="font-normal text-ink-muted">/ {r.max}</span>{' '}
                          <span className="sr-only">{r.label} left</span>
                        </span>
                      </button>
                    }
                  />
                  {([1, 5] as const).map((step) => (
                    <button
                      key={`restore-${String(step)}`}
                      type="button"
                      aria-label={`Restore ${step} ${r.label}`}
                      onClick={() => setUsed(r.key, Math.max(0, used - step))}
                      disabled={used === 0}
                      className={POOL_STEP}
                    >
                      +{step}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-end">
                  <Pips
                    total={r.max}
                    spent={used}
                    onChange={(next) => setUsed(r.key, next)}
                    label={(use) => `${r.label} use ${use}`}
                    tone="ink"
                    title={`${r.max - used} of ${r.max} left`}
                  />
                  {/* The count in words: a row of dots is no quick read past
                          three or four. */}
                  <span className="pr-2 pl-1 text-caption text-ink-muted tabular-nums">
                    {r.max - used} of {r.max}
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </PlaySection>
  );
}
