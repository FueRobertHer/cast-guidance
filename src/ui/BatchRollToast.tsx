import { Check, ChevronRight, HeartCrack, RefreshCw } from 'lucide-react';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import type { RollResult } from '@/dice/types';
import { DAMAGE_TYPE_PATTERN } from '@/engine/vocabulary';
import { useRollToastDismiss } from '@/lib/rollToastDismissPref';
import { announce } from '@/stores/announcer';
import { diceTrayStore } from '@/stores/diceTray';
import {
  asksAnything,
  type BatchResult,
  followUpStore,
  heldRollStore,
  type NextAttack,
} from '@/stores/heldRoll';
import { rollLogStore } from '@/stores/rollLog';
import { closeBatch, rollBatchHits } from './batchRolls';
import { D20Icon } from './D20Icon';
import { RollDetail } from './RollDetail';
import { naturalOf } from './rollTone';
import { OUTLINE, PRIMARY, PRIMARY_SHAPE, type ToastAccent, ToastShell } from './ToastShell';
import {
  PROMPT_FITS,
  type ToastTimer,
  useDismissTimer,
  usePrimaryArming,
  useToastHold,
} from './toastFrame';

/**
 * Attacks rolled all at once, on the toast (DS-001): every attack a row of
 * its own, to pick the hits from, then the damage of the hits picked. Its body
 * scrolls when it is taller than the screen allows. The hits wait for the
 * player (no timer, and no tap on its header closes them); their damage waits
 * while a reroll or the next attack is still to decide, then hides itself as
 * a finished result does. Its x or Esc closes it, focus going back where the
 * roll came from.
 */
export function BatchRollToast({ batch }: { batch: BatchResult }) {
  return batch.kind === 'hits' ? (
    <HitPicker key={batch.seq} batch={batch} />
  ) : (
    <BatchDamage key={batch.seq} batch={batch} />
  );
}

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

/** What closing the batch does, `then` run once it has gone and before focus goes back. */
type Close = (then?: () => void) => void;

/**
 * The shell, its x, and Esc: shared by the hits and their damage. The title
 * and its line under it go in the header, or a `header` of the caller's own
 * (the history button of a finished result).
 */
function BatchFrame({
  batch,
  name,
  accent,
  lead,
  title,
  sub,
  header,
  closeLabel,
  onClosed,
  first,
  body,
  footer,
  hasPrimary,
  timer,
  hold,
  box: given,
}: {
  batch: BatchResult;
  /** The group's accessible name. */
  name: string;
  accent: ToastAccent;
  lead?: ReactNode;
  title: string;
  sub?: ReactNode;
  header?: ReactNode;
  closeLabel: string;
  /** Said once the x has closed it. */
  onClosed?: (() => void) | undefined;
  /** Takes focus as it opens, when the roll came from the keyboard; absent, the x does. */
  first?: { current: HTMLButtonElement | null };
  body: (close: Close) => ReactNode;
  footer: (close: Close) => ReactNode;
  hasPrimary: boolean;
  timer?: ToastTimer | null;
  hold?: ReturnType<typeof useToastHold> | undefined;
  /** The toast's box, when the caller needs it too (its hold reads `:hover`). */
  box?: { current: HTMLDivElement | null } | undefined;
}) {
  const own = useRef<HTMLDivElement | null>(null);
  const box = given ?? own;
  const x = useRef<HTMLButtonElement | null>(null);
  const fromKeys = useRef(keyboardFocus());
  useLayoutEffect(() => {
    if (fromKeys.current) (first?.current ?? x.current)?.focus();
  }, [first]);
  const close: Close = (then) => {
    const inside = box.current?.contains(document.activeElement) === true;
    closeBatch();
    then?.();
    // A prompt opened as it closed (a concentration save) has the focus now.
    if (heldRollStore.getState().held !== null) return;
    if (inside && batch.from?.isConnected === true) batch.from.focus();
  };
  return (
    <ToastShell
      boxRef={box}
      name={name}
      accent={accent}
      className={PROMPT_FITS}
      lead={header === undefined ? lead : undefined}
      title={
        header ?? (
          <>
            <span className="block break-words text-body-strong">{title}</span>
            {sub}
          </>
        )
      }
      close={{
        label: closeLabel,
        ref: x,
        onClose: () => {
          close();
          onClosed?.();
        },
      }}
      body={body(close)}
      footer={footer(close)}
      hasPrimary={hasPrimary}
      timer={timer}
      rootProps={{
        ...hold?.pointer,
        ...hold?.focus,
        onKeyDown: (event) => {
          if (event.key !== 'Escape') return;
          event.stopPropagation();
          close();
          onClosed?.();
        },
      }}
    />
  );
}

/** The next attack the batch leaves (an Attack action's after Action Surge), taken once. */
function useNext(batch: BatchResult): NextAttack | undefined {
  const [next] = useState(() => batch.next?.());
  return next;
}

/** Goes on to the next attack: the batch closes first. */
function goNext(next: NextAttack): void {
  closeBatch();
  followUpStore.setState({ next: null });
  next.go();
}

/** The next attack's words, as its button says them. */
function NextWords({ next }: { next: NextAttack }) {
  return (
    <>
      <D20Icon size={16} aria-hidden="true" className="shrink-0" />
      {next.label ?? 'Next attack'}
      <span className="font-normal">· {next.words}</span>
    </>
  );
}

/** Says the hits are gone, from the x: they were rolled, so going is worth saying. */
function sayDiscarded(): void {
  announce('Rolled hits discarded.', { key: 'roll', repeat: true });
}

/**
 * The attacks, a row each, to pick the hits from: a crit is picked to start,
 * and every other row starts unpicked and plain, since only the table knows
 * what a total hits. A natural 1 says so in full red and can still be picked
 * (a house rule may let it). The damage of the hits picked is the forward
 * button, bottom-right; with none picked, All missed closes, bottom-left.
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
  const next = useNext(batch);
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
  const takeIt = (close: Close) => {
    if (took.current || apply === undefined) return;
    took.current = true;
    close(() => apply(batch.from));
  };
  const takeLabel = `Take ${String(view?.taken ?? 0)}${typeWord} damage`;
  // The one forward button: the hits' damage, else the volley's damage to the
  // caster, else the next attack. Never two in danger red at once.
  const damageOn = ask !== undefined && k > 0;
  const takeOn = view !== undefined && view.taken > 0 && apply !== undefined;
  const primary = damageOn ? 'damage' : takeOn ? 'take' : next !== undefined ? 'next' : null;
  // The hits' damage asks first when there is something to add, else rolls at once.
  const opens = ask !== undefined && asksAnything({ ...ask, crit: false });
  const arm = usePrimaryArming(`${String(batch.seq)}:${primary ?? ''}`);
  const critWords = crits.length > 0 ? `, ${String(crits.length)} critical` : '';
  return (
    <BatchFrame
      batch={batch}
      name={`${batch.label}, ${misfire === undefined ? 'pick the hits' : 'all missed'}`}
      accent="roll"
      title={batch.label}
      sub={
        <span className="block text-caption text-ink-muted">
          {count(batch.rolls.length, batch.unit)} ·{' '}
          {misfire === undefined ? 'pick the hits' : `a 1 makes every ${batch.unit} miss`}
        </span>
      }
      closeLabel="Close and discard rolled hits"
      onClosed={sayDiscarded}
      first={first}
      hasPrimary={primary !== null}
      body={() => (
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
                  className={`flex min-h-tap w-full items-center gap-3 rounded-control bg-surface-raised px-3 py-1.5 text-left ${
                    on ? 'ring-strong ring-ink ring-inset' : 'hover:bg-surface-hover'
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
        </>
      )}
      footer={(close) => (
        <>
          {/* A way out on the left: none hit, or nothing got through. */}
          {k === 0 &&
            (view !== undefined && view.selfDamage > 0 && view.taken === 0 ? (
              // Nothing gets through the caster's defenses: no HP change to make.
              <button type="button" onClick={() => close()} className={OUTLINE}>
                Done: no damage
              </button>
            ) : ask !== undefined || view !== undefined ? (
              <button type="button" onClick={() => close()} className={OUTLINE}>
                All missed
              </button>
            ) : null)}
          {/* The volley's damage to the caster, plainer when the table counts hits anyway. */}
          {takeOn && primary !== 'take' && (
            <button type="button" onClick={() => takeIt(close)} className={OUTLINE}>
              <HeartCrack size={16} aria-hidden="true" className="shrink-0" />
              {takeLabel}
            </button>
          )}
          {next !== undefined && primary !== 'next' && (
            <button type="button" onClick={() => goNext(next)} className={OUTLINE}>
              <NextWords next={next} />
            </button>
          )}
          {primary === 'damage' && ask !== undefined && (
            <button
              type="button"
              {...arm(() => rollBatchHits(selected))}
              className={`${PRIMARY_SHAPE} ${PRIMARY.danger}`}
            >
              <HeartCrack size={16} aria-hidden="true" className="shrink-0" />
              {opens ? 'Damage' : `Roll ${ask.expr}`} · {count(k, 'hit')}
              {critWords}
              {opens && <ChevronRight size={16} aria-hidden="true" className="shrink-0" />}
            </button>
          )}
          {primary === 'take' && (
            <button
              type="button"
              {...arm(() => takeIt(close))}
              className={`${PRIMARY_SHAPE} ${PRIMARY.danger}`}
            >
              <HeartCrack size={16} aria-hidden="true" className="shrink-0" />
              {takeLabel}
            </button>
          )}
          {primary === 'next' && next !== undefined && (
            <button
              type="button"
              {...arm(() => goNext(next))}
              className={`${PRIMARY_SHAPE} ${PRIMARY.roll}`}
            >
              <NextWords next={next} />
            </button>
          )}
        </>
      )}
    />
  );
}

const TYPED = new RegExp(`\\b(${DAMAGE_TYPE_PATTERN}) damage\\b`, 'i');

/** "Scorching Ray fire damage" as the damage it heads: "Scorching Ray damage". */
function headline(label: string): string {
  return label.replace(new RegExp(`\\s(?:${DAMAGE_TYPE_PATTERN})(?= damage)`, 'i'), '');
}

/** The damage of the hits in words, as a screen reader hears it, and as its history button is named. */
function batchSpeech(batch: Extract<BatchResult, { kind: 'damage' }>): string {
  const u = head(batch.unit);
  const sums = batch.groups.map((g) => g.rolls.reduce((n, r) => n + r.total, 0));
  const sumAll = sums.reduce((n, t) => n + t, 0);
  const heading = batch.distinct
    ? `${count(batch.groups.length, 'target')} hit`
    : headline(batch.groups[0]?.rolls[0]?.label ?? 'Damage');
  const rows = batch.groups.map(
    (g, i) => `${u} ${String(g.n)}${g.crit ? ', critical' : ''}: ${String(sums[i] ?? 0)}`,
  );
  const said = batch.distinct ? heading : `${heading}: ${String(sumAll)} before resistances`;
  return `${said}. ${rows.join('. ')}`;
}

/**
 * The damage of the hits picked: what it comes to before resistances, then
 * each hit's, its parts by type, the totals in one column. A spell against a
 * target each (Steel Wind Strike) adds up nothing: each target's damage is its
 * own number.
 */
function BatchDamage({ batch }: { batch: Extract<BatchResult, { kind: 'damage' }> }) {
  const unit = head(batch.unit);
  const totals = batch.groups.map((g) => g.rolls.reduce((n, r) => n + r.total, 0));
  const total = totals.reduce((n, t) => n + t, 0);
  const lead = batch.groups[0]?.rolls[0];
  const title = batch.distinct
    ? `${count(batch.groups.length, 'target')} hit`
    : headline(lead?.label ?? 'Damage');
  const next = useNext(batch);
  const opensTray = useStore(diceTrayStore, (s) => s.mounted > 0);
  const choice = useRollToastDismiss();
  const box = useRef<HTMLDivElement | null>(null);
  const hold = useToastHold(box);
  // What had focus before the history button was pressed, for the tray to return to.
  const before = useRef<HTMLElement | null>(null);
  // By type, when more than one rolled: the target resists each on its own.
  const byType = new Map<string, number>();
  for (const r of batch.groups.flatMap((g) => g.rolls)) {
    const type = r.label?.match(TYPED)?.[1]?.toLowerCase() ?? '';
    byType.set(type, (byType.get(type) ?? 0) + r.total);
  }
  const types = [...byType].filter(([t]) => t !== '');
  useEffect(() => {
    const cue = batch.groups[0]?.rolls[0]?.meta?.cue;
    announce(`${cue === undefined ? '' : `${cue}. `}${batchSpeech(batch)}`, {
      key: 'roll',
      repeat: true,
    });
  }, [batch]);
  // Still to decide: the reroll, or the next attack. Then it is a finished result.
  const pending = batch.reroll !== undefined || next !== undefined;
  const timer = useDismissTimer(!pending, choice, hold, closeBatch);
  const arm = usePrimaryArming(`${String(batch.seq)}:${next === undefined ? '' : 'next'}`);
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
  const tile = (
    <span className="flex size-11 shrink-0 items-center justify-center rounded-tile bg-danger-soft text-danger">
      <HeartCrack size={24} strokeWidth={1.75} aria-hidden="true" />
    </span>
  );
  const words = <span className="block min-w-0 flex-1 break-words text-body-strong">{title}</span>;
  // Settled, its header opens the roll history, as a finished result's does.
  const history =
    !pending && opensTray ? (
      <button
        type="button"
        aria-label={`${batchSpeech(batch)}. Open roll history`}
        className="flex w-full items-center gap-3 rounded-control text-left"
        onPointerDown={() => {
          const el = document.activeElement;
          if (el instanceof HTMLElement && el !== document.body && !box.current?.contains(el))
            before.current = el;
        }}
        onFocus={(event) => {
          if (
            event.relatedTarget instanceof HTMLElement &&
            !box.current?.contains(event.relatedTarget)
          )
            before.current = event.relatedTarget;
        }}
        onClick={() => {
          diceTrayStore.getState().show('history', before.current);
          closeBatch();
        }}
      >
        {tile}
        {words}
      </button>
    ) : undefined;
  return (
    <BatchFrame
      batch={batch}
      name={`${title}, damage`}
      accent="danger"
      lead={tile}
      title={title}
      header={history}
      closeLabel="Close roll result"
      hasPrimary={next !== undefined}
      timer={timer}
      hold={hold}
      box={box}
      body={() => (
        <>
          {/* One grid, so the total and every hit's line up in one column,
              the x's width kept clear beside them. */}
          <div className="grid grid-cols-[minmax(0,1fr)_auto_44px] items-baseline gap-x-3 gap-y-1.5">
            {!batch.distinct && (
              <>
                <span className="text-dice-small text-ink-muted">Before resistances</span>
                <span className="text-stat text-danger tabular-nums">{total}</span>
                <span />
              </>
            )}
            {types.length > 1 && (
              <p className="col-span-3 text-caption text-ink-muted">
                By type: {types.map(([t, n]) => `${String(n)} ${t}`).join(', ')}
              </p>
            )}
            <span className="col-span-3 border-line border-t" />
            {batch.groups.map((g, i) => (
              <div key={g.n} className="contents">
                <span className="block min-w-0">
                  <span className="block text-body-strong">
                    {unit} {g.n}
                    {g.crit && <span className="font-bold text-heal"> · Critical</span>}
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
                  className={`text-right tabular-nums text-danger ${batch.distinct ? 'text-stat' : 'text-title-sheet tracking-[inherit]'}`}
                >
                  {totals[i]}
                </span>
                <span />
              </div>
            ))}
          </div>
          {batch.reroll !== undefined && (
            <div className="flex flex-wrap items-center gap-1.5">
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
            </div>
          )}
        </>
      )}
      footer={() =>
        next !== undefined && (
          <button
            type="button"
            {...arm(() => goNext(next))}
            className={`${PRIMARY_SHAPE} ${PRIMARY.roll}`}
          >
            <NextWords next={next} />
          </button>
        )
      }
    />
  );
}
