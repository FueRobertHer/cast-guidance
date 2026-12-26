import { roll } from '@/dice/roll';
import type { DerivedResource } from '@/engine/types';
import { ForetoldNumbers } from '@/features/sheet/ForetoldNumbers';
import { backCaption } from '@/features/sheet/rest';
import { payOffer } from '@/features/sheet/rollPrice';
import { castFrom } from '@/stores/heldRoll';
import { FeatureInfoSheet, findFeatureInfo } from '@/ui/FeatureInfoSheet';
import { listClass } from '@/ui/surfaces';
import { setForetold } from './commands';
import { resourcePools } from './grantPools';
import { PlaySection } from './PlaySection';
import { PoolControl } from './PoolControl';
import { RULES } from './styles';
import { usePlay } from './usePlay';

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
 * The resources with pips: a row per pool, and a point pool's stepper. It
 * lists `resourcePools`: a spell's own pool is on its row in Granted spells
 * instead.
 */
export function ResourcesCard() {
  const {
    doc,
    sheet,
    update,
    pay: { usedOf, setUsed },
  } = usePlay();
  const play = doc.play;
  const pools = resourcePools(sheet);
  return (
    <PlaySection
      charId={doc.id}
      id="resources"
      title="Resources"
      summary={resourcesSummary(pools, usedOf)}
    >
      {/* One list, a row per pool: its name and when it comes back on the
              left, its control (`PoolControl`) at the end, wrapping under the
              name where a long pool does not fit beside it. The row is the
              stepper's query container. */}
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
                  onRoll={(count, from) => {
                    const expr = `${String(count)}d20`;
                    let faces: number[] | undefined;
                    castFrom(
                      from,
                      {
                        id: `${doc.id}|foretell|${r.key}`,
                        spell: r.label,
                        verb: 'Roll',
                        groups: [],
                        picked: null,
                        note: () =>
                          `Rolls ${String(count)} d20${count === 1 ? '' : 's'} to foretell.`,
                        line: () => expr,
                        dice: () => ({
                          expr,
                          label: r.label,
                          kind: undefined,
                          make: () => roll(expr, { label: r.label }),
                        }),
                        cast: () => {
                          if (faces === undefined || faces.length === 0) return;
                          const rolled = faces;
                          update((d) => setForetold(d, r.key, rolled), `Rolled ${r.label}`);
                        },
                      },
                      (result) => {
                        faces = result.terms.flatMap((t) =>
                          t.kind === 'dice' ? t.rolls.map((x) => x.v) : [],
                        );
                      },
                      { face: { text: expr } },
                    );
                  }}
                />
              ) : (
                <PoolControl
                  label={r.label}
                  max={r.max}
                  used={used}
                  onSet={(next) => setUsed(r.key, next)}
                  tone="ink"
                  frame={(pips) => (
                    <div className="flex flex-wrap items-center justify-end">
                      {pips}
                      {/* The count in words: a row of dots is no quick read past
                          three or four. */}
                      <span className="pr-2 pl-1 text-caption text-ink-muted tabular-nums">
                        {r.max - used} of {r.max}
                      </span>
                    </div>
                  )}
                />
              )}
            </div>
          );
        })}
      </div>
    </PlaySection>
  );
}
