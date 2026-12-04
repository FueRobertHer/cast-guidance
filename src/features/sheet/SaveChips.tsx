import type { ReactNode } from 'react';
import { type D20Effects, type D20Test, d20Effects } from '@/engine/conditions';
import { rollEffects } from '@/engine/playRules';
import { ABILITIES, type Ability, type CharacterDoc, type DerivedSheet } from '@/engine/types';
import { quickRollFrom, useQuickRollHold } from '@/lib/quickRoll';
import { signed } from '@/lib/signed';
import { rollFrom } from '@/stores/heldRoll';
import { ChipFace, type ChipWear, useRollMoment } from '@/ui/ChipFace';
import {
  d20Ask,
  type RollGroup,
  rollWear,
  saveEffectLines,
  type useIgnoreOnce,
} from '@/ui/d20Tests';
import { ProfDot } from '@/ui/ProfDot';
import { conditionsInForce, loweredBy, raisedBy } from './effectsInPlay';
import { RollEffectCue } from './RollEffectCue';
import { pricedRollEffects } from './rollPrice';

/**
 * The saving throws, one code path wherever they show: the Stats tab's
 * section and the strip on Play (DS SaveStrip). The numbers, what effects and
 * conditions do to them, and how a tap rolls are all worked out here, so a
 * save rolled from either place is the same roll.
 */

/** A modifier for a dice expression, whose parser reads a hyphen; on screen, see `signed`. */
const fmt = (n: number) => `${n >= 0 ? '+' : ''}${n}`;

/** A tile on `bg` (DS-001): `surface`, a `line` hairline, `shadow-card` in light. */
export const TILE = 'bg-surface shadow-card ring ring-line ring-inset';

/** A press rolls: one fill step on hover, the roll tint while held. */
export const ROLLS = 'transition-colors duration-120 hover:bg-surface-raised active:bg-roll-soft';

/** A section heading inside a screen, as Settings has them. */
const H2 = 'px-1 text-heading';

/**
 * The saves: three across, but never a tile narrower than 5.75rem, which
 * holds "● CHA +3" on one line; six across from `sm` once six such tiles fit
 * (37rem, gaps included). Both are in rem, so with larger text the grid drops
 * to two columns, then one, instead of the row spilling out sideways (WCAG
 * 1.4.4, `layout.spec.ts`), and it is always 6, 3, 2 or 1 across, never a
 * row of four over two. The section is the query container, so in Play's
 * first column (half the page from `lg`) it is three across.
 */
const SAVES =
  'grid grid-cols-[repeat(auto-fit,minmax(max(5.75rem,(100%_-_1rem)/3),1fr))] gap-2 sm:@min-[37rem]:grid-cols-6';

/** Rolls from a control; `landed` plays its face's moment once the roll lands. */
export type RollFromControl = (from: HTMLElement, landed: () => void, promptOnly?: boolean) => void;

/**
 * A check or save, with what the effects in play bring to it (Bless,
 * Guidance), from the control that rolled it (`rollFrom`: under the house
 * rule it may wait for a one-use die to be named first). One tap rolls at
 * once under Quick Roll; `promptOnly` (a hold) always asks.
 */
export function testRoller({
  sheet,
  doc,
  ignore,
}: {
  sheet: DerivedSheet;
  doc: CharacterDoc | null;
  ignore: ReturnType<typeof useIgnoreOnce>;
}) {
  return (label: string, modifier: number, group: RollGroup, effects: D20Effects, test: D20Test) =>
    (from: HTMLElement, landed: () => void, promptOnly = false) =>
      (promptOnly ? rollFrom : quickRollFrom)(
        from,
        () =>
          d20Ask(`1d20${fmt(modifier)}`, {
            label,
            effects,
            ignored: ignore.take(group, effects),
            riders: pricedRollEffects(rollEffects(sheet, test), sheet, doc?.play),
          }),
        landed,
        { face: { text: signed(modifier) } },
      );
}

/**
 * A save: a proficiency dot where the old fill was. The button's name stays
 * "STR +2", which never said the level either.
 */
function SaveButton({
  name,
  save,
  wear,
  lifted,
  lowered,
  onRoll,
}: {
  name: Ability;
  save: DerivedSheet['saves'][Ability];
  wear: ChipWear;
  /** The effects in play that raised it. */
  lifted: readonly string[];
  /** The ones that lowered it: its edge in red. */
  lowered: readonly string[];
  onRoll: RollFromControl;
}) {
  const moment = useRollMoment();
  const quickHold = useQuickRollHold();
  // Its ring is the face's, so it moves as Paralyzed or Petrified moves the face.
  return (
    <button
      type="button"
      onClick={(event) => onRoll(event.currentTarget, moment.rolled)}
      {...quickHold((el) => onRoll(el, moment.rolled, true))}
      className={`relative flex min-h-tap min-w-0 flex-1 rounded-control text-ink ${TILE} ${ROLLS}`}
    >
      <ChipFace
        surface="save"
        wear={wear}
        rolls={moment.rolls}
        showing={moment.showing}
        lift={lifted.length + lowered.length > 0}
        down={lowered.length > 0}
      >
        <span className="inline-flex items-center gap-2 text-label">
          <ProfDot level={save.prof ? 1 : 0} decorative />
          <span className="cx-ink text-ink-muted">{name.toUpperCase()}</span>
        </span>{' '}
        <span className="font-bold tabular-nums">{signed(save.total.value)}</span>
        {lifted.length > 0 && <span className="sr-only">, raised by {lifted.join(', ')}</span>}
        {lowered.length > 0 && <span className="sr-only">, lowered by {lowered.join(', ')}</span>}
      </ChipFace>
    </button>
  );
}

/**
 * The "Saving throws" section: its heading, with `action` at the heading's
 * end (Stats' "Show on Play", the strip's Hide), what the character's
 * conditions do to saves with "Ignore once", and the six chips. A condition
 * the character is immune to is held off, as one switched off is. `built` is
 * the build alone, so a save an effect raised wears its ring, and one it
 * lowered the red one. `ignore` is the tab's own, shared with its other cues.
 */
export function SaveChips({
  sheet,
  built,
  doc,
  ignore,
  action,
}: {
  sheet: DerivedSheet;
  built: DerivedSheet;
  doc: CharacterDoc | null;
  ignore: ReturnType<typeof useIgnoreOnce>;
  action: ReactNode;
}) {
  const edition = doc?.rulesVersion ?? '2014';
  const immune = { immune: sheet.conditionImmunities };
  const conditions = conditionsInForce(doc?.play.conditions ?? [], sheet.conditionImmunities);
  const saveEffects = Object.fromEntries(
    ABILITIES.map((a) => [
      a,
      d20Effects(conditions, edition, { kind: 'save', ability: a }, immune),
    ]),
  ) as Record<Ability, D20Effects>;
  const rollTest = testRoller({ sheet, doc, ignore });
  return (
    <section className="@container flex flex-col gap-2">
      {/* The control wraps under the heading where both do not fit (large text). */}
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h2 className={H2}>Saving throws</h2>
        {action}
      </div>
      <RollEffectCue
        lines={saveEffectLines(saveEffects)}
        rolls="save"
        ignored={ignore.armed('save')}
        onIgnore={() => ignore.toggle('save')}
      />
      <div className={SAVES}>
        {ABILITIES.map((a) => (
          <SaveButton
            key={a}
            name={a}
            save={sheet.saves[a]}
            wear={rollWear(conditions, saveEffects[a], ignore.armed('save'))}
            lifted={raisedBy(sheet.saves[a].total, built.saves[a].total)}
            lowered={loweredBy(sheet.saves[a].total, built.saves[a].total)}
            onRoll={rollTest(
              `${a.toUpperCase()} save`,
              sheet.saves[a].total.value,
              'save',
              saveEffects[a],
              { kind: 'save', ability: a },
            )}
          />
        ))}
      </div>
    </section>
  );
}
