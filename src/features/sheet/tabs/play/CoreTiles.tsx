import { diceMod } from '@/dice/expr';
import { rollEffects } from '@/engine/playRules';
import { pricedRollEffects } from '@/features/sheet/rollPrice';
import { quickRollFrom, type useQuickRollHold } from '@/lib/quickRoll';
import { signed } from '@/lib/signed';
import { rollFrom } from '@/stores/heldRoll';
import { BreakdownSheet } from '@/ui/BreakdownSheet';
import { ChipFace, NOT_WORN, type useRollMoment } from '@/ui/ChipFace';
import { D20Icon } from '@/ui/D20Icon';
import { conditionWear, d20Ask } from '@/ui/d20Tests';
import { FLUSH, TILE, TILE_LABEL, WORN_TILE } from './styles';
import { usePlay } from './usePlay';

/** The core stat tiles: Armor Class, Initiative, Speed and Proficiency. */
export function CoreTiles({
  initiativeRoll,
  quickHold,
}: {
  /** Initiative's roll moment, which the tab keeps for as long as it is open. */
  initiativeRoll: ReturnType<typeof useRollMoment>;
  quickHold: ReturnType<typeof useQuickRollHold>;
}) {
  const {
    sheet,
    doc,
    update,
    ignore,
    built,
    force: {
      conditions,
      speed,
      initiativeEffects,
      initiativePenalty,
      effectiveInitiative,
      initiativeTileWear,
      acUp,
      initiativeUp,
      acDown,
      initiativeDown,
      speedUp,
      speedDown,
    },
  } = usePlay();
  /** Rolls initiative from the tile: quick, or as a prompt (`promptOnly`). */
  const rollInitiative = (from: HTMLElement, promptOnly = false) =>
    (promptOnly ? rollFrom : quickRollFrom)(
      from,
      () =>
        d20Ask(`1d20${diceMod(sheet.initiative.value)}`, {
          label: 'Initiative',
          effects: initiativeEffects,
          ignored: ignore.take('initiative', initiativeEffects),
          riders: pricedRollEffects(rollEffects(sheet, { kind: 'initiative' }), sheet, doc.play),
        }),
      initiativeRoll.rolled,
      {
        face: {
          text: signed(effectiveInitiative),
          wear: initiativeTileWear,
          lift: initiativeUp.length + initiativeDown.length > 0,
          down: initiativeDown.length > 0,
        },
      },
    );
  return (
    <section className={`@container text-center ${FLUSH}`}>
      <div className="grid grid-cols-2 @min-[18rem]:grid-cols-4">
        {/* A raised cell takes a green edge, which a condition on it gives up,
              and a mark centred on its bottom right corner (the buffs canvas,
              round 7). Tap Armor Class or Speed for the sum. */}
        <BreakdownSheet
          title={`Armor Class (${sheet.acFormulaLabel})`}
          value={sheet.ac}
          built={built.ac}
          onOverride={(v) =>
            update((d) => {
              if (v === null) delete d.overrides.ac;
              else d.overrides.ac = { value: v };
            })
          }
          trigger={
            <button
              type="button"
              className={`${WORN_TILE} rounded-tl-card @min-[18rem]:rounded-bl-card`}
            >
              <ChipFace
                surface="cell"
                wear={NOT_WORN}
                rolls={0}
                showing={false}
                lift={acUp.length + acDown.length > 0}
                down={acDown.length > 0}
              >
                <span className="block text-stat tabular-nums">{sheet.ac.value}</span>
                <span className={`block ${TILE_LABEL}`}>
                  Armor Class{sheet.ac.overridden ? ' •' : ''}
                  {acUp.length > 0 && (
                    <span className="sr-only">, raised by {acUp.join(', ')}</span>
                  )}
                  {acDown.length > 0 && (
                    <span className="sr-only">, lowered by {acDown.join(', ')}</span>
                  )}
                </span>
              </ChipFace>
            </button>
          }
        >
          {sheet.acNotCounted.length > 0 ? (
            <ul aria-label="Not counted" className="flex flex-col gap-1 text-caption">
              {sheet.acNotCounted.map((n) => (
                <li key={`${n.label}:${n.why}`} className="text-ink-muted">
                  Not counted: {n.label} ({n.value}),{' '}
                  {n.why === 'lower'
                    ? 'lower than the AC that counts'
                    : n.why === 'floor'
                      ? 'a floor under an AC already higher'
                      : n.why === 'untrained'
                        ? 'no shield training'
                        : 'the override stands in for it'}
                </li>
              ))}
            </ul>
          ) : undefined}
        </BreakdownSheet>
        <button
          type="button"
          onClick={(event) => rollInitiative(event.currentTarget)}
          {...quickHold((el) => rollInitiative(el, true))}
          className={`${WORN_TILE} rounded-tr-card border-line border-l @min-[18rem]:rounded-tr-none`}
        >
          <ChipFace
            surface="cell"
            wear={initiativeTileWear}
            rolls={initiativeRoll.rolls}
            showing={initiativeRoll.showing}
            lift={initiativeUp.length + initiativeDown.length > 0}
            down={initiativeDown.length > 0}
          >
            <span className="cx-ink block text-roll text-stat tabular-nums">
              {signed(effectiveInitiative)}
              {initiativePenalty !== 0 && (
                <span className="cx-ink ml-1.5 align-middle font-normal text-body text-ink-muted line-through">
                  <span className="sr-only">, down from </span>
                  {signed(sheet.initiative.value)}
                </span>
              )}
            </span>
            <span className={`cx-ink flex items-center justify-center gap-0.75 ${TILE_LABEL}`}>
              Initiative <D20Icon size={14} className="shrink-0" />
              {initiativeUp.length > 0 && (
                <span className="sr-only">, raised by {initiativeUp.join(', ')}</span>
              )}
              {initiativeDown.length > 0 && (
                <span className="sr-only">, lowered by {initiativeDown.join(', ')}</span>
              )}
            </span>
          </ChipFace>
        </button>
        <BreakdownSheet
          title="Speed"
          value={{ ...sheet.speedWalk, value: speed.value }}
          built={built.speedWalk}
          onOverride={(v) =>
            update((d) => {
              if (v === null) delete d.overrides['speed.walk'];
              else d.overrides['speed.walk'] = { value: v };
            })
          }
          trigger={
            <button
              type="button"
              className={`${WORN_TILE} rounded-bl-card border-line border-t @min-[18rem]:rounded-bl-none @min-[18rem]:border-t-0 @min-[18rem]:border-l`}
            >
              <ChipFace
                surface="cell"
                wear={conditionWear(conditions, speed.sources)}
                rolls={0}
                showing={false}
                lift={speedUp.length + speedDown.length > 0}
                down={speedDown.length > 0}
              >
                <span className="block text-stat tabular-nums">
                  {speed.value}
                  <small className="cx-ink ml-0.5 font-semibold text-[0.875rem] text-ink-muted tracking-normal">
                    ft
                  </small>
                  {speed.value < sheet.speedWalk.value && (
                    <span className="cx-ink ml-1.5 align-middle font-normal text-body text-ink-muted line-through">
                      <span className="sr-only">, down from </span>
                      {sheet.speedWalk.value}
                    </span>
                  )}
                </span>
                <span className={`cx-ink block ${TILE_LABEL}`}>
                  Speed{sheet.speedWalk.overridden ? ' •' : ''}
                  {speed.sources.length > 0 && (
                    <span
                      className={`cx-ink ${speed.value < sheet.speedWalk.value ? 'text-guide' : ''}`}
                    >
                      {' '}
                      · {speed.sources.join(', ')}
                    </span>
                  )}
                  {speedUp.length > 0 && (
                    <span className="sr-only">, raised by {speedUp.join(', ')}</span>
                  )}
                  {speedDown.length > 0 && (
                    <span className="sr-only">, lowered by {speedDown.join(', ')}</span>
                  )}
                </span>
              </ChipFace>
            </button>
          }
        >
          {speed.value !== sheet.speedWalk.value || sheet.otherSpeeds.length > 0 ? (
            <div className="flex flex-col gap-1 text-caption">
              {speed.value !== sheet.speedWalk.value && (
                <p>
                  Walking {sheet.speedWalk.value} ft., then {speed.sources.join(', ')}:{' '}
                  <strong className="tabular-nums">{speed.value} ft.</strong>
                </p>
              )}
              {sheet.otherSpeeds.map((o) => (
                <p key={o.mode} className="text-ink-muted">
                  <span className="capitalize">{o.mode}</span> {o.value} ft.: {o.origin}
                </p>
              ))}
            </div>
          ) : undefined}
        </BreakdownSheet>
        <div className={`${TILE} border-line border-t border-l @min-[18rem]:border-t-0`}>
          <div className="text-stat tabular-nums">{signed(sheet.profBonus.value)}</div>
          <div className={TILE_LABEL}>Proficiency</div>
        </div>
      </div>
    </section>
  );
}
