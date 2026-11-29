import { useId } from 'react';
import { ABILITIES, type DerivedSheet } from '@/engine/types';
import { signed } from '@/lib/signed';
import { ProfDot } from '@/ui/ProfDot';
import { ABILITY_NAMES } from './abilityMethods';

/** A tile on `bg` (DS-001), the sheet's ground: `surface`, a `line` hairline, `shadow-card`. */
const TILE = 'bg-surface shadow-card ring ring-line ring-inset';

/** A section heading inside a step, as the sheet's are. */
const H2 = 'px-1 text-heading';

/** A short ability name, the one part of a label in capitals. */
const ABBR = 'font-semibold text-[0.75rem] uppercase leading-4 tracking-[0.04em]';

/**
 * The saves as the sheet lays them out: three across, never a tile narrower
 * than 5.75rem, six across from `sm` once six fit. In rem against the
 * section, so larger text drops it to two columns, then one, rather than
 * spilling sideways.
 */
const SAVES =
  'grid grid-cols-[repeat(auto-fit,minmax(max(5.75rem,(100%_-_1rem)/3),1fr))] gap-2 sm:@min-[37rem]:grid-cols-6';

/**
 * The skills' card: no row dividers, since a hairline at the top of each row
 * would also draw one across the top of the second column.
 */
const SKILLS_CARD = `cg-card block overflow-hidden rounded-card py-1 ${TILE} @min-[34rem]:columns-2 @min-[34rem]:gap-x-0`;

/**
 * The finished numbers on Review, before Create: each ability's check bonus
 * over its score, the saves, and every skill with its bonus. The numbers and
 * marks are the ones the sheet will show, but nothing here rolls: the point
 * is to check the build, so every number is plain text. Only the short names
 * are in capitals; the full names a screen reader hears are not, so they are
 * not shouted.
 */
export function ReviewStats({ sheet }: { sheet: DerivedSheet }) {
  const id = useId();
  return (
    <>
      <section aria-labelledby={`${id}-abilities`} className="flex flex-col gap-2">
        <h2 id={`${id}-abilities`} className={H2}>
          Abilities
        </h2>
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {ABILITIES.map((a) => {
            const ability = sheet.abilities[a];
            const check = sheet.checks[a];
            return (
              <li
                key={a}
                className={`cg-card flex min-w-0 flex-col items-center gap-1 rounded-card p-3 text-center ${TILE}`}
              >
                {/* As on the sheet: half proficiency marks the name when it
                    adds to every check of the ability. */}
                <span className="inline-flex flex-wrap items-center justify-center gap-x-1.5 text-ink-muted">
                  {check.halfProf && <ProfDot level="half" />}
                  <span aria-hidden="true" className="text-overline uppercase">
                    {a}
                  </span>
                  <span className="sr-only">{ABILITY_NAMES[a]}</span>
                </span>
                <span className="text-stat tabular-nums">{signed(check.total.value)}</span>
                <span className="h-5.5 min-w-8.5 rounded-pill bg-surface-raised px-2 text-ink-muted text-label leading-5.5 tabular-nums">
                  <span className="sr-only">score </span>
                  {ability.value}
                  {ability.overridden ? (
                    <>
                      <span aria-hidden="true">•</span>
                      <span className="sr-only"> (set manually)</span>
                    </>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby={`${id}-saves`} className="@container flex flex-col gap-2">
        <h2 id={`${id}-saves`} className={H2}>
          Saving throws
        </h2>
        <ul className={SAVES}>
          {ABILITIES.map((a) => {
            const save = sheet.saves[a];
            return (
              <li
                key={a}
                className={`flex min-h-tap min-w-0 items-center justify-center gap-2 rounded-control px-2 ${TILE}`}
              >
                <span className="inline-flex items-center gap-2 text-label">
                  <ProfDot level={save.prof ? 1 : 0} />
                  <span className="text-ink-muted">
                    <span aria-hidden="true" className="uppercase">
                      {a}
                    </span>
                    <span className="sr-only">{ABILITY_NAMES[a]}</span>
                  </span>
                </span>
                <span className="font-bold tabular-nums">{signed(save.total.value)}</span>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Column by column, so the alphabet reads down; two of them once a
          row of each fits, measured on the section so larger text keeps one. */}
      <section aria-labelledby={`${id}-skills`} className="@container flex flex-col gap-2">
        <h2 id={`${id}-skills`} className={H2}>
          Skills
        </h2>
        <ul className={SKILLS_CARD}>
          {Object.entries(sheet.skills).map(([name, s]) => (
            <li
              key={name}
              className="flex min-h-11 break-inside-avoid items-center gap-3 px-4 py-2 text-ink"
            >
              <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3">
                <ProfDot level={s.halfProf ? 'half' : s.prof} />
                {name}
                <span className="text-ink-muted">
                  <span aria-hidden="true" className={ABBR}>
                    {s.ability}
                  </span>
                  <span className="sr-only">{`(${ABILITY_NAMES[s.ability]})`}</span>
                </span>
              </span>
              <span className="min-w-9 text-right font-bold tabular-nums">
                {signed(s.total.value)}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
