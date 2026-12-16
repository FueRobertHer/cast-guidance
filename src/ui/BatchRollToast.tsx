import { Check, HeartCrack, RefreshCw, X } from 'lucide-react';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RollResult } from '@/dice/types';
import { DAMAGE_TYPE_PATTERN } from '@/engine/vocabulary';
import { announce } from '@/stores/announcer';
import { type BatchResult, followUpStore, heldRollStore } from '@/stores/heldRoll';
import { rollLogStore } from '@/stores/rollLog';
import { closeBatch, rollBatchHits } from './batchRolls';
import { D20Icon } from './D20Icon';
import { RollDetail } from './RollDetail';
import { naturalOf } from './rollTone';
import { FRAME, PROMPT_FITS } from './toastFrame';

/**
 * Attacks rolled all at once, on the toast (DS-001): every attack a row of
 * its own, to pick the hits from, then the damage of the hits picked. It
 * scrolls inside when it is taller than the screen allows, waits for the
 * player (no timer, and no tap on its header closes it), and closes from its
 * x or Esc, focus going back where the roll came from.
 */
export function BatchRollToast({ batch }: { batch: BatchResult }) {
  return batch.kind === 'hits' ? (
    <HitPicker key={batch.seq} batch={batch} />
  ) : (
    <BatchDamage key={batch.seq} batch={batch} />
  );
}

/** The foot's damage button: roll the hits' damage, or take a misfire's. */
const DANGER_PILL =
  'inline-flex min-h-tap max-w-full items-center gap-1.5 rounded-pill bg-danger-soft px-3.5 font-bold text-danger text-label hover:brightness-112';

/** The foot's quieter button: All missed, or the damage a house rule's hits leave beside Roll. */
const OUTLINE_PILL =
  'inline-flex min-h-tap max-w-full items-center gap-1.5 rounded-pill px-3.5 font-semibold text-ink text-label ring ring-line-strong ring-inset hover:bg-surface-hover';

/** "ray" as a row's name starts: "Ray". */
const head = (unit: string) => `${unit.charAt(0).toUpperCase()}${unit.slice(1)}`;

/** "1 hit", "2 hits". */
const count = (n: number, word: string) => `${String(n)} ${word}${n === 1 ? '' : 's'}`;

/** Was this focused from the keyboard? A browser that cannot say counts it as not. */
function keyboardFocus(): boolean {
  const el = document.activeElement;
  try {
    return el instanceof HTMLElement && el !== document.body && el.matches(':focus-visible');
  } catch {
    return false;
  }
}

/** What a roll's d20 settled, in words and its ink: a crit is said once, a natural 1 in full red. */
function flagOf(r: RollResult): { word: string; ink: string } | undefined {
  if (r.meta?.autoFail === true) return { word: 'Fails', ink: 'text-danger' };
  const nat = naturalOf(r);
  if (nat === 20) return { word: 'Natural 20!', ink: 'text-heal' };
  if (r.meta?.attack?.crit === true) return { word: 'Critical', ink: 'text-heal' };
  if (nat === 1) return { word: 'Natural 1', ink: 'text-danger' };
  return undefined;
}

/** The frame, its top row (words and the x), and Esc: shared by the hits and their damage. */
function BatchFrame({
  batch,
  name,
  title,
  sub,
  first,
  children,
}: {
  batch: BatchResult;
  /** The group's accessible name. */
  name: string;
  title: string;
  sub?: ReactNode;
  /** Takes focus as it opens, when the roll came from the keyboard; absent, the x does. */
  first?: { current: HTMLButtonElement | null };
  /**
   * Its controls, given what closes it. `then` runs once it has gone, before
   * focus goes back: a prompt it opens (a concentration save) keeps the focus.
   */
  children: (close: (then?: () => void) => void) => ReactNode;
}) {
  const box = useRef<HTMLDivElement | null>(null);
  const x = useRef<HTMLButtonElement | null>(null);
  const fromKeys = useRef(keyboardFocus());
  useLayoutEffect(() => {
    if (fromKeys.current) (first?.current ?? x.current)?.focus();
  }, [first]);
  const close = (then?: () => void) => {
    const inside = box.current?.contains(document.activeElement) === true;
    closeBatch();
    then?.();
    // A prompt opened as it closed (a concentration save) has the focus now.
    if (heldRollStore.getState().held !== null) return;
    if (inside && batch.from?.isConnected === true) batch.from.focus();
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of controls, not a fieldset of inputs
    <div
      ref={box}
      role="group"
      aria-label={name}
      className={`${FRAME} ring ring-line ${PROMPT_FITS} flex flex-col gap-2`}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        close();
      }}
    >
      <div className="flex items-start gap-3">
        <span className="block min-w-0 flex-1">
          <span className="block break-words text-body-strong">{title}</span>
          {sub}
        </span>
        <button
          ref={x}
          type="button"
          aria-label="Close"
          onClick={() => close()}
          className="-mt-1 -mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-surface-hover"
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      {children(close)}
    </div>
  );
}

/** The next attack the batch leaves (an Attack action's after Action Surge), as the toast offers one. */
function NextButton({ batch }: { batch: BatchResult }) {
  const [next] = useState(() => batch.next?.());
  if (next === undefined) return null;
  return (
    <button
      type="button"
      onClick={() => {
        closeBatch();
        followUpStore.setState({ next: null });
        next.go();
      }}
      className="inline-flex min-h-tap items-center gap-1.5 rounded-pill bg-roll-soft px-3.5 font-bold text-label text-roll hover:brightness-112"
    >
      <D20Icon size={16} aria-hidden="true" className="shrink-0" />
      {next.label ?? 'Next attack'}
      <span className="font-normal">· {next.words}</span>
    </button>
  );
}

/**
 * The attacks, a row each, to pick the hits from: a crit is picked to start,
 * and every other row starts unpicked and plain, since only the table knows
 * what a total hits. A natural 1 says so in full red and can still be picked
 * (a house rule may let it). The damage of the hits picked is rolled from the
 * foot, on the left, where Roll was not; with none picked, All missed closes.
 */
/** Hit batches already announced, so cancelling batch damage does not repeat them. */
const announcedHitRolls = new WeakSet<readonly RollResult[]>();

/**
 * What a volley's 1 did (Jim's Magic Missile): "A dart rolled a 1: all 3 darts
 * miss and deal 3 force damage to you." Undefined when no roll came up a 1, or
 * the volley has no such rule.
 */
function misfireWords(batch: Extract<BatchResult, { kind: 'hits' }>): string | undefined {
  const m = batch.allMissOnOne;
  if (m === undefined || !batch.rolls.some((r) => naturalOf(r) === 1)) return undefined;
  const all = `A ${m.unit} rolled a 1: all ${count(m.count, m.unit)} miss`;
  if (m.selfDamage <= 0) return `${all}.`;
  const type = m.damageType === undefined ? '' : ` ${m.damageType}`;
  return `${all} and deal ${String(m.selfDamage)}${type} damage to you.`;
}

function HitPicker({ batch }: { batch: Extract<BatchResult, { kind: 'hits' }> }) {
  // A 1 on any roll of a volley that rolls first makes every one miss: none starts picked.
  const misfire = misfireWords(batch);
  const view = misfire === undefined ? undefined : batch.allMissOnOne;
  const [selected, setSelected] = useState(() =>
    batch.picked !== undefined
      ? [...batch.picked]
      : batch.rolls.map((r) => misfire === undefined && r.meta?.attack?.crit === true),
  );
  const [ask] = useState(() => batch.damage?.());
  const first = useRef<HTMLButtonElement | null>(null);
  /** Taken once: a second tap while the first settles takes nothing more. */
  const took = useRef(false);
  const unit = head(batch.unit);
  useEffect(() => {
    if (announcedHitRolls.has(batch.rolls)) return;
    announcedHitRolls.add(batch.rolls);
    const rows = batch.rolls.map((r, i) => {
      const f = flagOf(r);
      return `${unit} ${String(i + 1)}: ${String(r.total)}${f === undefined ? '' : `, ${f.word.replace('!', '')}`}`;
    });
    const words = misfireWords(batch);
    const why = batch.allMissOnOne?.why;
    const ending =
      words !== undefined
        ? why !== undefined && why !== ''
          ? `${words} ${why}`
          : words
        : `Pick the hits${ask === undefined ? '' : ', then roll damage'}.`;
    announce(
      `${batch.label}: ${count(batch.rolls.length, batch.unit)}. ${rows.join('. ')}. ${ending}`,
      {
        key: 'roll',
        repeat: true,
      },
    );
  }, [batch, unit, ask]);
  const k = selected.filter(Boolean).length;
  const crits = batch.rolls.filter((r, i) => selected[i] === true && r.meta?.attack?.crit === true);
  const typeWord = view?.damageType === undefined ? '' : ` ${view.damageType}`;
  const apply = view?.applySelfDamage;
  /** Takes the volley's damage to the caster, the batch gone first. */
  const takeIt = (close: (then?: () => void) => void) => {
    if (took.current || apply === undefined) return;
    took.current = true;
    close(() => apply(batch.from));
  };
  const takeLabel = `Take ${String(view?.taken ?? 0)}${typeWord} damage`;
  return (
    <BatchFrame
      batch={batch}
      name={`${batch.label}, ${misfire === undefined ? 'pick the hits' : 'all missed'}`}
      title={batch.label}
      sub={
        <span className="block text-caption text-ink-muted">
          {count(batch.rolls.length, batch.unit)} ·{' '}
          {misfire === undefined ? 'pick the hits' : `a 1 makes every ${batch.unit} miss`}
        </span>
      }
      first={first}
    >
      {(close) => (
        <>
          {misfire !== undefined && view !== undefined && (
            <div role="note" className="rounded-control bg-danger-soft px-3 py-2">
              <p className="font-bold text-danger text-label">{misfire}</p>
              {view.selfDamage > 0 && view.why !== '' && (
                <p className="text-caption text-ink">{view.why}</p>
              )}
              {view.selfDamage > 0 && view.note !== undefined && (
                <p className="text-caption text-ink">{view.note}</p>
              )}
            </div>
          )}
          {/* biome-ignore lint/a11y/useSemanticElements: a group of toggle buttons, not a fieldset of inputs */}
          <div role="group" aria-label="Select hits" className="flex flex-col gap-1.5">
            {batch.rolls.map((r, i) => {
              const on = selected[i] === true;
              const f = flagOf(r);
              const name = `${unit} ${String(i + 1)}`;
              return (
                <button
                  // biome-ignore lint/suspicious/noArrayIndexKey: a roll's place in the batch is its name
                  key={i}
                  ref={i === 0 ? first : undefined}
                  type="button"
                  aria-pressed={on}
                  aria-label={`${name}, ${String(r.total)}${f === undefined ? '' : `, ${f.word}`}`}
                  onClick={() => setSelected(selected.map((v, j) => (j === i ? !v : v)))}
                  className={`flex min-h-tap w-full items-center gap-3 rounded-control px-3 py-1.5 text-left ${
                    on
                      ? 'bg-surface ring-strong ring-ink ring-inset'
                      : 'bg-surface-raised hover:bg-surface-hover'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`flex size-6 shrink-0 items-center justify-center rounded-full ${
                      on ? 'bg-ink text-bg' : 'ring ring-line-strong ring-inset'
                    }`}
                  >
                    {on && <Check size={14} />}
                  </span>
                  <span className="block min-w-0 flex-1">
                    <span className="flex flex-wrap items-baseline gap-x-1.5">
                      <span className="text-body-strong text-ink">{name}</span>
                      {f !== undefined && (
                        <span className={`font-bold text-dice-small ${f.ink}`}>{f.word}</span>
                      )}
                    </span>
                    <span className="block break-words text-dice-small text-ink-muted tabular-nums">
                      <RollDetail roll={r} />
                    </span>
                  </span>
                  <span className="shrink-0 text-title-sheet tracking-[inherit] text-ink tabular-nums">
                    {r.total}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 border-line border-t pt-2">
            {ask !== undefined && k > 0 && (
              <button type="button" onClick={() => rollBatchHits(selected)} className={DANGER_PILL}>
                <HeartCrack size={16} aria-hidden="true" className="shrink-0" />
                Roll {ask.expr} · {count(k, 'hit')}
                {crits.length > 0 ? `, ${String(crits.length)} critical` : ''}
              </button>
            )}
            {/* The volley's damage to the caster: the one thing to do with none
                picked, and still there, plainer, when the table counts hits anyway. */}
            {view !== undefined && view.taken > 0 && apply !== undefined && (
              <button
                type="button"
                onClick={() => takeIt(close)}
                className={k === 0 ? DANGER_PILL : OUTLINE_PILL}
              >
                <HeartCrack size={16} aria-hidden="true" className="shrink-0" />
                {takeLabel}
              </button>
            )}
            {k === 0 &&
              (view !== undefined && view.selfDamage > 0 && view.taken === 0 ? (
                // Nothing gets through the caster's defenses: no HP change to make.
                <button type="button" onClick={() => close()} className={OUTLINE_PILL}>
                  Done: no damage
                </button>
              ) : ask !== undefined || view !== undefined ? (
                <button type="button" onClick={() => close()} className={OUTLINE_PILL}>
                  All missed
                </button>
              ) : null)}
            <NextButton batch={batch} />
          </div>
        </>
      )}
    </BatchFrame>
  );
}

const TYPED = new RegExp(`\\b(${DAMAGE_TYPE_PATTERN}) damage\\b`, 'i');

/** "Scorching Ray fire damage" as the damage it heads: "Scorching Ray damage". */
function headline(label: string): string {
  return label.replace(new RegExp(`\\s(?:${DAMAGE_TYPE_PATTERN})(?= damage)`, 'i'), '');
}

/**
 * The damage of the hits picked: what it comes to before resistances, then
 * each hit's, its parts by type. A spell against a target each (Steel Wind
 * Strike) adds up nothing: each target's damage is its own number.
 */
function BatchDamage({ batch }: { batch: Extract<BatchResult, { kind: 'damage' }> }) {
  const unit = head(batch.unit);
  const totals = batch.groups.map((g) => g.rolls.reduce((n, r) => n + r.total, 0));
  const total = totals.reduce((n, t) => n + t, 0);
  const lead = batch.groups[0]?.rolls[0];
  const title = batch.distinct
    ? `${count(batch.groups.length, 'target')} hit`
    : headline(lead?.label ?? 'Damage');
  // By type, when more than one rolled: the target resists each on its own.
  const byType = new Map<string, number>();
  for (const r of batch.groups.flatMap((g) => g.rolls)) {
    const type = r.label?.match(TYPED)?.[1]?.toLowerCase() ?? '';
    byType.set(type, (byType.get(type) ?? 0) + r.total);
  }
  const types = [...byType].filter(([t]) => t !== '');
  useEffect(() => {
    const u = head(batch.unit);
    const sums = batch.groups.map((g) => g.rolls.reduce((n, r) => n + r.total, 0));
    const sumAll = sums.reduce((n, t) => n + t, 0);
    const heading = batch.distinct
      ? `${count(batch.groups.length, 'target')} hit`
      : headline(batch.groups[0]?.rolls[0]?.label ?? 'Damage');
    const rows = batch.groups.map(
      (g, i) => `${u} ${String(g.n)}${g.crit ? ', critical' : ''}: ${String(sums[i] ?? 0)}`,
    );
    const cue = batch.groups[0]?.rolls[0]?.meta?.cue;
    const said = batch.distinct ? heading : `${heading}: ${String(sumAll)} before resistances`;
    announce(`${cue === undefined ? '' : `${cue}. `}${said}. ${rows.join('. ')}`, {
      key: 'roll',
      repeat: true,
    });
  }, [batch]);
  const rerollFirst = () => {
    const r = batch.reroll;
    const firstGroup = batch.groups[0];
    const base = firstGroup?.rolls[0];
    if (r === undefined || firstGroup === undefined || base === undefined) return;
    r.pay();
    const fresh = r.weapon();
    const rest = base.terms.slice(r.terms);
    const shift = fresh.terms.length - r.terms;
    const from = [
      ...(fresh.meta?.from ?? []),
      ...(base.meta?.from ?? [])
        .filter((f) => f.term >= r.terms)
        .map((f) => ({ ...f, term: f.term + shift })),
    ];
    const better = fresh.total > r.total;
    const kept = better ? fresh.total : r.total;
    const cue = `${r.source}: rolled ${String(r.total)}, then ${String(fresh.total)}, kept ${String(kept)}`;
    const nextRoll: RollResult = better
      ? {
          ...base,
          terms: [...fresh.terms, ...rest],
          total: base.total - r.total + fresh.total,
          meta: { ...base.meta, from, cue },
        }
      : { ...base, meta: { ...base.meta, cue } };
    rollLogStore.getState().replace(nextRoll);
    const groups = batch.groups.map((g, i) =>
      i === 0 ? { ...g, rolls: [nextRoll, ...g.rolls.slice(1)] } : g,
    );
    const { reroll: _spent, ...restBatch } = batch;
    heldRollStore.setState({ batch: { ...restBatch, groups } });
  };
  return (
    <BatchFrame
      batch={batch}
      name={`${title}, damage`}
      title={title}
      sub={
        batch.distinct ? undefined : (
          <span className="flex items-baseline justify-between gap-3">
            <span className="text-dice-small text-ink-muted">Before resistances</span>
            <span className="text-stat text-danger tabular-nums">{total}</span>
          </span>
        )
      }
    >
      {() => (
        <>
          {types.length > 1 && (
            <p className="text-caption text-ink-muted">
              By type: {types.map(([t, n]) => `${String(n)} ${t}`).join(', ')}
            </p>
          )}
          <div className="flex flex-col gap-1.5 border-line border-t pt-2">
            {batch.groups.map((g, i) => (
              <div key={g.n} className="flex items-start justify-between gap-3">
                <span className="block min-w-0">
                  <span className="block text-body-strong">
                    {unit} {g.n}
                    {g.crit && <span className="font-bold text-danger"> · Critical</span>}
                  </span>
                  {g.rolls.map((r, j) => (
                    <span
                      // biome-ignore lint/suspicious/noArrayIndexKey: a hit's rolls keep their order once landed
                      key={j}
                      className="block break-words text-dice-small text-ink-muted tabular-nums"
                    >
                      {r.label ?? r.expr}: <RollDetail roll={r} /> = {r.total}
                      {r.meta?.cue !== undefined && (
                        <span className="block text-caption text-guide">{r.meta.cue}</span>
                      )}
                    </span>
                  ))}
                </span>
                <span
                  className={`shrink-0 tabular-nums text-danger ${batch.distinct ? 'text-stat' : 'text-title-sheet tracking-[inherit]'}`}
                >
                  {totals[i]}
                </span>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 empty:hidden">
            {batch.reroll !== undefined && (
              <button
                type="button"
                aria-label={`Reroll the weapon's dice with ${batch.reroll.source}, keeping the higher`}
                onClick={rerollFirst}
                className="inline-flex min-h-tap items-center gap-1 rounded-pill bg-surface-raised px-3 font-semibold text-ink text-label hover:bg-surface-hover"
              >
                <RefreshCw size={14} aria-hidden="true" className="shrink-0 text-heal" />
                Reroll weapon dice, {batch.reroll.source}
                <span className="font-normal text-ink-muted">
                  · {batch.reroll.used === true ? 'used this turn' : 'once a turn'}
                </span>
              </button>
            )}
            <NextButton batch={batch} />
          </div>
        </>
      )}
    </BatchFrame>
  );
}
