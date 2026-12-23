import { Check, Dices, Info, Lightbulb, TriangleAlert } from 'lucide-react';
import { type ReactNode, useId, useRef, useState } from 'react';
import { POINT_BUY_BUDGET, POINT_BUY_COSTS, STANDARD_ARRAY } from '@/engine/calc/abilities';
import { ABILITIES, type Ability, type CharacterDoc, type DerivedAbility } from '@/engine/types';
import { listJoin } from '@/lib/describeRemoval';
import { signed } from '@/lib/signed';
import { badgeClass } from '@/ui/Badge';
import { Button, buttonClass } from '@/ui/Button';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { Select } from '@/ui/Select';
import { cardClass } from '@/ui/surfaces';
import {
  ABILITY_NAMES,
  type AbilityRoll,
  allAt,
  assignRolledForClass,
  holderOf,
  isStandardArray,
  matchesPool,
  POINT_BUY_MAX,
  POINT_BUY_MIN,
  type PointBuyStatus,
  pointBuyStatus,
  rollAbilitySet,
  type Scores,
  scoresLine,
  standardInOrder,
  stepCost,
  swapRolled,
  swapStandard,
  swapTarget,
} from './abilityMethods';
import { classAbilityHint, pointBuyFocusFor, standardArrayFor } from './pickerHints';

export type ShownMethod = CharacterDoc['abilities']['method'];

const METHODS: ReadonlyArray<{ value: ShownMethod; label: string }> = [
  { value: 'standard', label: 'Standard array' },
  { value: 'pointbuy', label: 'Point buy' },
  { value: 'roll', label: 'Roll' },
  { value: 'manual', label: 'Manual' },
];

/** The line under the method row: what the picked method is, in one breath. */
const METHOD_NOTES: Readonly<Record<ShownMethod, string>> = {
  standard: `Recommended: ${STANDARD_ARRAY.join(' ')}, each once.`,
  pointbuy: `${POINT_BUY_BUDGET} points to spend, every score from ${POINT_BUY_MIN} to ${POINT_BUY_MAX}.`,
  roll: 'Roll 4d6, drop the lowest die, six times. Assign the totals to any abilities.',
  manual: 'Manual: rolled or house-rule scores. No budget or array checks.',
};

/** A small secondary action; its tap border pulls it in by 4px to line up with the text. */
const SECONDARY = `${buttonClass({ size: 'sm' })} -ml-1 self-start`;
const STEP = 'tap rounded-full';
const STEP_DOT = 'flex size-8 items-center justify-center rounded-full bg-surface-raised';
/** A score's card: the scores sit on the page, each a card of its own. */
const SCORE_CARD = 'cg-card rounded-card bg-surface p-3 shadow-card ring ring-line ring-inset';
/**
 * The scores picked from a list: two across below `sm`, and one where large text
 * leaves a second no room for its number beside the chevron.
 */
const SELECT_GRID =
  'grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(8rem,calc(50%_-_0.25rem))),1fr))] gap-2 sm:grid-cols-3';

/** The point-buy status in words, for the summary line and the live region. */
export function pointBuyText(status: PointBuyStatus): string {
  switch (status.kind) {
    case 'range':
      return `Not a point-buy spread: ${listJoin(
        status.out.map(
          (o) =>
            `${o.ability.toUpperCase()} ${o.value} is ${
              o.side === 'high' ? `above ${POINT_BUY_MAX}` : `below ${POINT_BUY_MIN}`
            }`,
        ),
      )}.`;
    case 'over':
      return `Over budget: ${status.spent} of ${POINT_BUY_BUDGET} points (${status.over} over).`;
    case 'under':
      return `${status.spent} of ${POINT_BUY_BUDGET} points spent, ${status.left} left to spend.`;
    case 'exact':
      return `All ${POINT_BUY_BUDGET} points spent.`;
  }
}

/**
 * The creator's abilities step (UX-001). Standard array is the recommended
 * path and gets a real allocator: one labelled select per ability, where
 * picking a value another ability holds swaps the two. Point buy and Manual
 * keep the steppers, and only they can move a score off the array; reaching
 * Manual is an explicit switch, after which nothing nags.
 *
 * The page owns the draft: `onScores` is a plain edit, `onReplace` an
 * overwrite it offers to undo, `onMethod` a method switch.
 */
export function AbilitiesStep({
  abilities,
  finals,
  className,
  onMethod,
  onScores,
  onReplace,
}: {
  abilities: CharacterDoc['abilities'];
  finals?: Record<Ability, DerivedAbility>;
  className?: string;
  onMethod: (m: ShownMethod) => void;
  onScores: (base: Scores) => void;
  onReplace: (base: Scores, title: string) => void;
}) {
  const { base, method } = abilities;
  // Mounted empty, so each change is announced as it lands.
  const [announce, setAnnounce] = useState('');
  const [rolledSet, setRolledSet] = useState<AbilityRoll[] | null>(null);
  const hint = className !== undefined ? classAbilityHint(className) : undefined;
  const autoArray = className !== undefined ? standardArrayFor(className) : undefined;
  // Recover the class's priority order from its curated standard-array mapping.
  const classOrder =
    autoArray !== undefined
      ? [...ABILITIES].sort((a, b) => autoArray[b] - autoArray[a])
      : undefined;
  const focus = className !== undefined ? pointBuyFocusFor(className) : undefined;
  const status = method === 'pointbuy' ? pointBuyStatus(base) : undefined;

  // Keep the rolled dice breakdown only while `base` still matches those totals
  // (e.g. an Undo that restores earlier scores clears any stale dice display).
  const shownRolls =
    rolledSet !== null &&
    matchesPool(
      base,
      rolledSet.map((r) => r.total),
    )
      ? rolledSet
      : null;
  const activePool =
    shownRolls !== null
      ? shownRolls.map((r) => r.total)
      : !allAt(base, 10)
        ? ABILITIES.map((a) => base[a]).sort((a, b) => b - a)
        : null;

  const rollScores = () => {
    const next = rollAbilitySet();
    setRolledSet(next);
    const totals = next.map((r) => r.total);
    const assigned = assignRolledForClass(totals, classOrder ?? ABILITIES);
    onReplace(assigned, 'Rolled 4d6 (drop lowest)');
    setAnnounce(
      `Rolled ${totals.join(', ')}. ${ABILITIES.map((a) => `${a.toUpperCase()} ${assigned[a]}`).join(', ')}.`,
    );
  };

  const step = (a: Ability, delta: 1 | -1) => {
    const next = { ...base, [a]: Math.min(18, Math.max(3, base[a] + delta)) };
    onScores(next);
    const said = `${a.toUpperCase()} ${next[a]}.`;
    setAnnounce(method === 'pointbuy' ? `${said} ${pointBuyText(pointBuyStatus(next))}` : said);
  };

  const keepAsManual = (label: string) => (
    <button type="button" onClick={() => onMethod('manual')} className={SECONDARY}>
      {label}
    </button>
  );

  return (
    <div className="flex flex-col gap-4">
      {/* The guide's tip (DS-001's hint): led by the class it is about. */}
      {hint !== undefined && (
        <p className="flex items-start gap-3 rounded-control bg-guide-soft p-3 text-sm">
          <Lightbulb size={18} aria-hidden className="mt-0.5 shrink-0 text-guide" />
          <span>
            As a <strong>{className}</strong>, put your highest score in <strong>{hint}</strong>:
            they power your attacks and key features.
          </span>
        </p>
      )}
      <div className="flex flex-col gap-1.5">
        <SegmentedControl
          label="Score method"
          options={METHODS}
          value={method}
          onChange={onMethod}
          block
        />
        <p className="px-1 text-caption text-ink-muted">{METHOD_NOTES[method]}</p>
      </div>

      {/* Secondary: the step's one primary action is Next, in the footer. */}
      {method === 'standard' && autoArray !== undefined && (
        <Button
          onClick={() => onReplace(autoArray, `Applied the standard array for a ${className}`)}
        >
          Auto-assign the standard array for a {className}
        </Button>
      )}

      {/* One allocator in one place, waiting or assigned, so the first pick
          (which lays down the whole array) keeps focus on the select it was
          made in. Nothing assigned yet, the six rows are there from the start
          (review item 2), each waiting on a value: the first one picked places
          the rest from 15 down to 8, so every later pick is a swap. */}
      {method === 'standard' && (isStandardArray(base) || allAt(base, 10)) && (
        <>
          {allAt(base, 10) && (
            <p className="flex items-start gap-1.5 px-1 text-sm text-ink-muted">
              <Info size={16} aria-hidden className="mt-0.5 shrink-0" />
              Pick a score for any ability. The rest fill in from 15 down to 8, ready to swap.
            </p>
          )}
          <StandardAllocator
            base={base}
            unassigned={allAt(base, 10)}
            finals={finals}
            onScores={onScores}
            onAnnounce={setAnnounce}
          />
          {isStandardArray(base) && (
            <p className="flex items-center gap-1.5 text-sm text-heal">
              <Check size={16} aria-hidden className="shrink-0" /> Standard array: each value used
              once
            </p>
          )}
        </>
      )}

      {method === 'standard' && !isStandardArray(base) && !allAt(base, 10) && (
        <div className={`${cardClass} flex flex-col gap-2`}>
          <p className="flex items-start gap-1.5 text-sm">
            <Info size={16} aria-hidden className="mt-0.5 shrink-0 text-ink-muted" />
            {`Your scores (${scoresLine(base)}) aren't the standard array.`}
          </p>
          <button
            type="button"
            onClick={() => onReplace(standardInOrder(), 'Placed the standard array in order')}
            className={SECONDARY}
          >
            Place 15 down to 8 in order (STR to CHA), then swap
          </button>
          {keepAsManual('Keep these as Manual scores')}
        </div>
      )}

      {status !== undefined && (
        <div className="flex flex-col gap-2">
          <PointBuySummary status={status} />
          {(status.kind === 'range' || status.kind === 'over') &&
            keepAsManual('Keep as Manual scores')}
          {focus !== undefined && (
            <button
              type="button"
              onClick={() => onReplace(focus, `Focused a ${className}`)}
              className={SECONDARY}
            >
              Focus a {className} (15/15/15 in key abilities)
            </button>
          )}
        </div>
      )}

      {method === 'roll' && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            <Button onClick={rollScores}>
              <Dices size={18} aria-hidden />
              {shownRolls !== null ? 'Roll again' : 'Roll 4d6 (drop lowest)'}
            </Button>
            {classOrder !== undefined && activePool !== null && (
              <Button
                variant="outline"
                onClick={() => {
                  const assigned = assignRolledForClass(activePool, classOrder);
                  onReplace(assigned, `Assigned rolled scores for a ${className}`);
                  setAnnounce(ABILITIES.map((a) => `${a.toUpperCase()} ${assigned[a]}`).join(', '));
                }}
              >
                Assign for a {className}
              </Button>
            )}
          </div>
          {shownRolls !== null && <RolledDiceGrid rolls={shownRolls} />}
          {activePool !== null ? (
            <RolledAllocator
              base={base}
              pool={activePool}
              finals={finals}
              onScores={onScores}
              onAnnounce={setAnnounce}
            />
          ) : (
            <p className="flex items-start gap-1.5 px-1 text-sm text-ink-muted">
              <Info size={16} aria-hidden className="mt-0.5 shrink-0" />
              Roll six sets of 4d6 (dropping the lowest die), then swap the totals into any
              abilities.
            </p>
          )}
        </div>
      )}

      {(method === 'pointbuy' || method === 'manual') && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {ABILITIES.map((a) => (
            <StepperCard
              key={a}
              ability={a}
              score={base[a]}
              final={finals?.[a]}
              pointBuy={method === 'pointbuy'}
              onStep={(delta) => step(a, delta)}
            />
          ))}
        </div>
      )}

      <p aria-live="polite" className="sr-only">
        {announce}
      </p>
    </div>
  );
}

/** The point-buy line: an icon and words for every state, never colour alone. */
function PointBuySummary({ status }: { status: PointBuyStatus }) {
  const text = pointBuyText(status);
  let icon: ReactNode;
  let tone: string;
  let after: string | undefined;
  // DS-001's hint tones: the guide's gold for a spread to fix, neutral while
  // points are left, healing's green once all are spent.
  switch (status.kind) {
    case 'range':
      icon = <TriangleAlert size={16} aria-hidden className="mt-0.5 shrink-0 text-guide" />;
      tone = 'bg-guide-soft';
      break;
    case 'over':
      icon = <TriangleAlert size={16} aria-hidden className="mt-0.5 shrink-0 text-guide" />;
      tone = 'bg-guide-soft';
      after = 'Lower a score, or keep them as Manual scores.';
      break;
    case 'under':
      icon = <Info size={16} aria-hidden className="mt-0.5 shrink-0" />;
      tone = 'bg-surface-raised text-ink-muted';
      break;
    case 'exact':
      icon = <Check size={16} aria-hidden className="mt-0.5 shrink-0 text-heal" />;
      tone = 'bg-heal-soft';
      break;
  }
  return (
    <p className={`flex items-start gap-1.5 rounded-control px-3 py-2 text-sm ${tone}`}>
      {icon}
      <span>
        {text}
        {after !== undefined && ` ${after}`}
      </span>
    </p>
  );
}

/** The score with racial and other bonuses applied, under each card. */
function FinalLine({ score, final }: { score: number; final?: DerivedAbility }) {
  if (final === undefined) return null;
  const mod = signed(final.mod);
  return final.value !== score ? (
    <span className="text-caption text-heal tabular-nums">
      → {final.value} ({mod})
    </span>
  ) : (
    <span className="text-caption text-ink-muted tabular-nums">mod {mod}</span>
  );
}

/**
 * Whether a key steps a closed select to another option: the arrows, Home,
 * End, Page Up and Down, and type-ahead. Alt+Arrow, Space, Enter and F4 open
 * the list instead.
 */
function isNavigationKey(e: { key: string; altKey: boolean; ctrlKey: boolean; metaKey: boolean }) {
  if (e.altKey || e.ctrlKey || e.metaKey) return false;
  return (
    [
      'ArrowUp',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
      'Home',
      'End',
      'PageUp',
      'PageDown',
    ].includes(e.key) ||
    (e.key.length === 1 && e.key !== ' ')
  );
}

/**
 * One select per ability, each listing the six array values. A value another
 * ability holds reads "14 (swap with DEX)", and picking it swaps the two.
 *
 * A closed native select fires a change per option as it is arrowed through
 * (Windows does), so those changes are worked out from the scores as they were
 * when that run began, not from the last change: arrowing STR through every
 * value moves only STR and whichever ability held the value it lands on. The
 * option labels read from that snapshot too.
 *
 * What opens the list differs by platform (on a Mac a plain arrow does), so
 * the run is told apart by what caused the change, not by how the list was
 * opened: a change in the same task as a navigation key on the select is a
 * closed select stepping, and works from the snapshot; any other change is a
 * pick from the open list, which works from the current scores and ends the
 * run, so the next pick builds on it. Blur ends the run too.
 *
 * `unassigned` is the untouched all-10 state: each select shows "Choose…",
 * and a pick works from the array placed in order, so it lands the whole array.
 */
function StandardAllocator({
  base,
  unassigned = false,
  finals,
  onScores,
  onAnnounce,
}: {
  base: Scores;
  unassigned?: boolean;
  finals?: Record<Ability, DerivedAbility>;
  onScores: (base: Scores) => void;
  onAnnounce: (text: string) => void;
}) {
  const id = useId();
  const snapshot = useRef<Scores | null>(null);
  // The same snapshot for rendering the labels; the ref is what a change
  // reads, since two changes can land before a render.
  const [shown, setShown] = useState<Scores | null>(null);
  const labels = shown ?? base;
  // Set by a navigation key until the end of its task: a change that lands
  // while it is set came from that key on a closed select.
  const stepping = useRef(false);
  const endRun = () => {
    snapshot.current = null;
    setShown(null);
  };
  return (
    <div className={SELECT_GRID}>
      {ABILITIES.map((a) => (
        <div key={a} className={`${SCORE_CARD} flex flex-col gap-1`}>
          <label htmlFor={`${id}-${a}`} className="text-label text-ink-muted">
            {ABILITY_NAMES[a]} ({a.toUpperCase()})
          </label>
          <Select
            score
            id={`${id}-${a}`}
            value={unassigned ? '' : base[a]}
            onKeyDown={(e) => {
              if (unassigned || !isNavigationKey(e)) return;
              if (snapshot.current === null) {
                snapshot.current = { ...base };
                setShown(snapshot.current);
              }
              stepping.current = true;
              setTimeout(() => {
                stepping.current = false;
              }, 0);
            }}
            onBlur={endRun}
            onChange={(e) => {
              const fromRun = stepping.current ? snapshot.current : null;
              const from = fromRun ?? (unassigned ? standardInOrder() : base);
              const next = swapStandard(from, a, Number(e.target.value));
              if (fromRun === null) endRun();
              onScores(next);
              // Said against the scores just before this change, which is
              // what the player last heard.
              // The first pick lays down all six, so all six are said.
              const moved = unassigned ? ABILITIES : ABILITIES.filter((b) => next[b] !== base[b]);
              onAnnounce(
                (moved.length > 0 ? moved : [a])
                  .map((b) => `${b.toUpperCase()} ${next[b]}`)
                  .join(', '),
              );
            }}
          >
            {unassigned && (
              <option value="" disabled>
                Choose…
              </option>
            )}
            {STANDARD_ARRAY.map((v) => {
              const holder = unassigned ? undefined : holderOf(labels, v);
              return (
                <option key={v} value={v}>
                  {v}
                  {holder !== undefined && holder !== a
                    ? ` (swap with ${holder.toUpperCase()})`
                    : ''}
                </option>
              );
            })}
          </Select>
          {/* No score yet, so no total to show under it. */}
          {!unassigned && <FinalLine score={base[a]} final={finals?.[a]} />}
        </div>
      ))}
    </div>
  );
}

const DIE_POSITIONS = [0, 1, 2, 3] as const;

/** The six 4d6-drop-lowest rolls, showing every die with the lowest struck through. */
function RolledDiceGrid({ rolls }: { rolls: readonly AbilityRoll[] }) {
  const sum = rolls.reduce((acc, r) => acc + r.total, 0);
  return (
    <div className={`${cardClass} flex flex-col gap-2`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-overline text-ink-muted uppercase">Rolled set (4d6 drop lowest)</span>
        <span className="text-caption text-ink-muted tabular-nums">Total {sum}</span>
      </div>
      <ul aria-label="Rolled ability scores" className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
        {rolls.map((r, rollIdx) => (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: six independent rolls in one rolled set
            key={rollIdx}
            className="flex items-center justify-between gap-1 rounded-control bg-surface-raised px-2.5 py-1.5 text-dice-small tabular-nums"
          >
            <span className="flex items-center gap-0.5">
              {DIE_POSITIONS.map((di) => {
                const d = r.dice[di];
                return (
                  <span key={di}>
                    {di === r.droppedIndex ? (
                      <del className="text-ink-muted line-through" title={`Dropped ${d}`}>
                        <span className="sr-only">dropped </span>
                        {d}
                      </del>
                    ) : (
                      <span className="text-ink">{d}</span>
                    )}
                    {di < 3 && <span className="text-ink-muted">, </span>}
                  </span>
                );
              })}
            </span>
            <span className="font-bold text-ink">
              <span className="font-normal text-ink-muted">= </span>
              {r.total}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * One select per ability for a rolled pool, listing each distinct total in
 * descending order and swapping cleanly even when the pool contains duplicate
 * totals (e.g. two 14s). Uses the same closed-select keyboard run handling as
 * `StandardAllocator`.
 */
function RolledAllocator({
  base,
  pool,
  finals,
  onScores,
  onAnnounce,
}: {
  base: Scores;
  pool: readonly number[];
  finals?: Record<Ability, DerivedAbility>;
  onScores: (base: Scores) => void;
  onAnnounce: (text: string) => void;
}) {
  const id = useId();
  const snapshot = useRef<Scores | null>(null);
  const [shown, setShown] = useState<Scores | null>(null);
  const labels = shown ?? base;
  const stepping = useRef(false);
  const endRun = () => {
    snapshot.current = null;
    setShown(null);
  };
  const distinctValues = [...new Set(pool)].sort((a, b) => b - a);
  return (
    <div className={SELECT_GRID}>
      {ABILITIES.map((a) => (
        <div key={a} className={`${SCORE_CARD} flex flex-col gap-1`}>
          <label htmlFor={`${id}-${a}`} className="text-label text-ink-muted">
            {ABILITY_NAMES[a]} ({a.toUpperCase()})
          </label>
          <Select
            score
            id={`${id}-${a}`}
            value={base[a]}
            onKeyDown={(e) => {
              if (!isNavigationKey(e)) return;
              if (snapshot.current === null) {
                snapshot.current = { ...base };
                setShown(snapshot.current);
              }
              stepping.current = true;
              setTimeout(() => {
                stepping.current = false;
              }, 0);
            }}
            onBlur={endRun}
            onChange={(e) => {
              const fromRun = stepping.current ? snapshot.current : null;
              const from = fromRun ?? base;
              const next = swapRolled(from, pool, a, Number(e.target.value));
              if (fromRun === null) endRun();
              onScores(next);
              const moved = ABILITIES.filter((b) => next[b] !== base[b]);
              onAnnounce(
                (moved.length > 0 ? moved : [a])
                  .map((b) => `${b.toUpperCase()} ${next[b]}`)
                  .join(', '),
              );
            }}
          >
            {distinctValues.map((v) => {
              const target = swapTarget(labels, a, v);
              return (
                <option key={v} value={v}>
                  {v}
                  {target !== undefined ? ` (swap with ${target.toUpperCase()})` : ''}
                </option>
              );
            })}
          </Select>
          <FinalLine score={base[a]} final={finals?.[a]} />
        </div>
      ))}
    </div>
  );
}

/**
 * A score with its steppers, for Point buy and Manual. In point buy the card
 * shows what the score costs and, to a screen reader, what one more point
 * costs; a score outside 8 to 15 gets a dashed border and a worded badge. The
 * steppers stay live at 8 and 15, so a deviation is always possible: the cue
 * says what it is, and "Keep as Manual scores" makes it a choice.
 */
function StepperCard({
  ability,
  score,
  final,
  pointBuy,
  onStep,
}: {
  ability: Ability;
  score: number;
  final?: DerivedAbility;
  pointBuy: boolean;
  onStep: (delta: 1 | -1) => void;
}) {
  const id = useId();
  const label = ability.toUpperCase();
  const cost = POINT_BUY_COSTS[score];
  const out =
    pointBuy && cost === undefined
      ? score > POINT_BUY_MAX
        ? `Above ${POINT_BUY_MAX}`
        : `Below ${POINT_BUY_MIN}`
      : undefined;
  const next = stepCost(score);
  // From below 8, one up can land back in range: say so, with what it costs.
  const landing = POINT_BUY_COSTS[score + 1];
  const upNote =
    next !== undefined
      ? `+1 costs ${next} more`
      : landing !== undefined
        ? `+1 brings ${label} back into point-buy range at ${score + 1}, costing ${landing}`
        : `${label} ${score + 1} is outside point buy (${POINT_BUY_MIN} to ${POINT_BUY_MAX})`;
  const badgeId = `${id}-badge`;
  const upId = `${id}-up`;
  return (
    <div
      className={`flex flex-col items-center gap-1 ${
        out !== undefined
          ? 'rounded-card border border-guide border-dashed bg-surface p-3'
          : SCORE_CARD
      }`}
    >
      <span className="text-overline text-ink-muted uppercase">{ability}</span>
      {/* 44px targets around a 32px circle (A11Y-002), with no gap, so the
          pair and the score still fit half of a 320px screen. */}
      <div className="flex items-center">
        <button
          type="button"
          aria-label={`Decrease ${label}`}
          aria-describedby={out !== undefined ? badgeId : undefined}
          onClick={() => onStep(-1)}
          className={STEP}
        >
          <span aria-hidden="true" className={STEP_DOT}>
            −
          </span>
        </button>
        <span className="w-7 text-center text-lg font-bold tabular-nums">{score}</span>
        <button
          type="button"
          aria-label={`Increase ${label}`}
          aria-describedby={
            pointBuy ? [out !== undefined ? badgeId : '', upId].join(' ').trim() : undefined
          }
          onClick={() => onStep(1)}
          className={STEP}
        >
          <span aria-hidden="true" className={STEP_DOT}>
            +
          </span>
        </button>
      </div>
      {pointBuy && cost !== undefined && (
        <span className="text-caption text-ink-muted tabular-nums">
          {cost} {cost === 1 ? 'pt' : 'pts'}
        </span>
      )}
      {out !== undefined && (
        <span id={badgeId} className={badgeClass('guide')}>
          <TriangleAlert size={12} aria-hidden /> {out}
        </span>
      )}
      {pointBuy && (
        <span id={upId} className="sr-only">
          {upNote}
        </span>
      )}
      <FinalLine score={score} final={final} />
    </div>
  );
}
