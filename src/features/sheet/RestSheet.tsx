import { type ReactNode, type RefObject, useId, useState } from 'react';
import type { TableRuleChoices } from '@/engine/castGuidance';
import { endsAtRest } from '@/engine/effectLife';
import { restTakes } from '@/engine/tableRuleDefs';
import type { ActiveEffect } from '@/engine/types';
import { choiceTitle } from '@/features/settings/RuleSheet';
import { andList, restLasts } from '@/play/effectsInPlay';
import { Button } from '@/ui/Button';
import { FoldMark } from '@/ui/FoldMark';
import { Select } from '@/ui/Select';
import { Sheet } from '@/ui/sheet';
import { ordinal } from './castResources';
import type { PickedExtra, RestExtra } from './hitDieHeal';
import { pickedLevels, type SlotPicks, type SlotRecovery } from './rest';

type Rest = 'short' | 'long';
type Length = TableRuleChoices['restLength'];
type HpBack = TableRuleChoices['hpOnLongRest'];
/** The table rules a rest follows: how long it takes, and what a long one heals. */
export type RestRuleId = 'restLength' | 'hpOnLongRest';

/** What a long rest does, said before it is taken, under the table's HP on a long rest rule. */
export function longRestDetail(hp: HpBack): string {
  const back =
    hp === 'all'
      ? 'Full HP'
      : hp === 'half'
        ? 'Half your maximum HP back'
        : 'No HP back (spend hit dice to heal)';
  return `${back}, all spell slots and resources restored; regain half your hit dice.`;
}

/** What the short rest sheet shows besides the effects: hit points, hit dice, what comes back. */
export interface ShortRestView {
  /** Hit points now, of the maximum the HP card heals up to. */
  hp: { current: number; max: number; temp: number };
  /** Each size of hit die, with how many are left to spend. */
  hitDice: ReadonlyArray<{ die: string; left: number; total: number }>;
  /** What the rest would give back, in the rest's own words (`shortRestWouldRestore`). */
  restores: readonly string[];
  /** Pools that give back spent slots as the rest ends, with a use left (`slotRecoveries`). */
  recoveries?: readonly SlotRecovery[];
  /** Each level with slots spent (`spentSlots`). */
  spentSlots?: ReadonlyArray<{ level: number; spent: number }>;
  /**
   * What heals once as the rest ends, when a Hit Point Die is spent in it: the
   * character's own, then an ally's of a kind they lack (`restExtras`).
   */
  extras?: readonly RestExtra[];
}

/** Slots picked to give back, by recovery pool key. */
export type RecoveryPicks = ReadonlyMap<string, SlotPicks>;

/** What a short rest spends and heals as it ends, picked in its sheet. */
export interface ShortRestPicks {
  /** Hit Point Dice to spend, by size, each rolled and healed by as the rest ends. */
  hitDice: Readonly<Record<string, number>>;
  /** The extras checked to heal once (`PickedExtra`), whether or not a die is spent. */
  extras: readonly PickedExtra[];
}

/** A long rest's picks: it spends no Hit Point Dice. */
export const NO_SHORT_PICKS: ShortRestPicks = { hitDice: {}, extras: [] };

/**
 * A rest: which of the effects in play it ends, ticked by what each one
 * lasts (a short rest ends an hour or less, a long one eight hours or less),
 * for the player to untick what their table says stays (the buffs canvas,
 * Together). The app counts neither rounds nor hours, so this is the moment a
 * duration decides anything. A short rest always asks (`short`): it is where
 * hit dice are picked to spend, rolled only as the rest is taken, and it says
 * what it gives back. Each rest shows the table rules it follows, a chip
 * each opening that rule's sheet over this one: a short rest its length, a
 * long rest its length and what it heals.
 */
export function RestSheet({
  rest,
  length = 'standard',
  hpOnLongRest = 'all',
  open,
  effects,
  short,
  onRule,
  openedFrom,
  onOpenChange,
  onRest,
}: {
  /** The rest asked about, kept while the sheet slides away so it says the same. */
  rest: Rest;
  /** How long the table's rests take (the rest length rule): what each one ends. */
  length?: Length;
  /** What a long rest heals (the HP on a long rest rule), said above the list. */
  hpOnLongRest?: HpBack;
  open: boolean;
  effects: readonly ActiveEffect[];
  /** A short rest's hit points, hit dice and what it gives back. */
  short?: ShortRestView;
  /** Opens a rule's sheet, from its chip; without it the rules are not shown. */
  onRule?: (id: RestRuleId, from: HTMLElement) => void;
  /** The button that asked, which takes focus back as the sheet closes. */
  openedFrom?: RefObject<HTMLElement | null>;
  onOpenChange: (open: boolean) => void;
  onRest: (
    rest: Rest,
    ends: ReadonlySet<string>,
    recover: RecoveryPicks,
    picks: ShortRestPicks,
  ) => void;
}) {
  // Each opening counted, so each one ticks afresh.
  const [openings, setOpenings] = useState(open ? 1 : 0);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setOpenings((n) => n + 1);
  }
  return (
    <Sheet.Root open={open} onOpenChange={onOpenChange}>
      <Sheet.Portal>
        <Sheet.Scrim />
        <Sheet.Panel
          aria-describedby={undefined}
          className="flex max-h-[85dvh] flex-col"
          onCloseAutoFocus={(event) => {
            const from = openedFrom?.current;
            if (from?.isConnected === true) {
              event.preventDefault();
              from.focus({ preventScroll: true });
            }
          }}
        >
          {/* How long it takes under the table's rest length rule. */}
          <Sheet.Heading aside={restTakes(length, rest)}>
            {rest === 'short' ? 'Short rest' : 'Long rest'}
          </Sheet.Heading>
          <RestEnds
            key={`${rest} ${openings}`}
            rest={rest}
            length={length}
            effects={effects}
            {...(rest === 'long' ? { detail: longRestDetail(hpOnLongRest) } : {})}
            rules={
              onRule === undefined ? null : (
                <div className="mb-3 flex flex-wrap gap-1.5">
                  <RuleChip id="restLength" value={length} onOpen={onRule} />
                  {rest === 'long' && (
                    <RuleChip id="hpOnLongRest" value={hpOnLongRest} onOpen={onRule} />
                  )}
                </div>
              )
            }
            short={short}
            onRest={onRest}
          />
        </Sheet.Panel>
      </Sheet.Portal>
    </Sheet.Root>
  );
}

/**
 * One table rule a rest follows, as a chip (the Rules board, C): the rule's
 * value in words, opening its sheet.
 */
function RuleChip<K extends RestRuleId>({
  id,
  value,
  onOpen,
}: {
  id: K;
  value: TableRuleChoices[K];
  onOpen: (id: RestRuleId, from: HTMLElement) => void;
}) {
  const words = choiceTitle(id, value);
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={(event) => onOpen(id, event.currentTarget)}
      className="inline-flex min-h-tap items-center gap-1 rounded-pill bg-surface-raised px-3 text-label text-ink hover:bg-surface-hover"
    >
      {id === 'restLength' ? words : `Long rest HP: ${words.replace(/^./, (c) => c.toLowerCase())}`}
      <span className="text-ink-muted">· Change</span>
    </button>
  );
}

function RestEnds({
  rest,
  length,
  effects,
  detail,
  rules,
  short,
  onRest,
}: {
  rest: Rest;
  length: Length;
  effects: readonly ActiveEffect[];
  detail?: string | undefined;
  /** The rule chips, first in the sheet. */
  rules: ReactNode;
  short?: ShortRestView | undefined;
  onRest: (
    rest: Rest,
    ends: ReadonlySet<string>,
    recover: RecoveryPicks,
    picks: ShortRestPicks,
  ) => void;
}) {
  // The list as it opened, so the rows a rest ends stay put while it slides
  // away; what comes back too, which the rest taken would otherwise empty.
  const [listed] = useState(effects);
  const [restores] = useState(short?.restores);
  // The pools and spent slots as it opened.
  const [recoveries] = useState(short?.recoveries ?? []);
  const [spent] = useState(short?.spentSlots ?? []);
  const [picks, setPicks] = useState<RecoveryPicks>(new Map());
  // Hit dice picked to spend, by size: none is rolled until the rest is taken.
  const [spend, setSpend] = useState<ReadonlyMap<string, number>>(new Map());
  const spending = [...spend.values()].reduce((sum, n) => sum + n, 0);
  // The extras as it opened, and the ticks the player gave them. Until then,
  // one with no condition (a bard's own song) is checked while a Hit Die is
  // picked, as the rules give it, and one with a condition as it says. A
  // checked one heals, die or not: the player's tick is their table's call.
  const [extras] = useState(short?.extras ?? []);
  const [ticks, setTicks] = useState<ReadonlyMap<string, boolean>>(new Map());
  const checked = (x: RestExtra) =>
    ticks.get(x.id) ?? (x.when === undefined ? spending > 0 : x.ticked);
  const [allyDice, setAllyDice] = useState<ReadonlyMap<string, string>>(new Map());
  const picked = (): ShortRestPicks => ({
    hitDice: Object.fromEntries([...spend].filter(([, n]) => n > 0)),
    extras: extras.filter(checked).map((x) => {
      const rolled = allyDice.get(x.id) ?? x.dice;
      return {
        source: x.source,
        ...(rolled === undefined ? {} : { dice: rolled }),
        ...(x.amount === undefined ? {} : { amount: x.amount }),
      };
    }),
  });
  // The player's own ticks. Until then each row follows what it lasts under
  // the rest length in force, which a chip can change while the sheet is open.
  const [endTicks, setEndTicks] = useState<ReadonlyMap<string, boolean>>(new Map());
  const ends: ReadonlySet<string> = new Set(
    listed.filter((e) => endTicks.get(e.id) ?? endsAtRest(e, rest, length)).map((e) => e.id),
  );
  const tick = (id: string, on: boolean) => setEndTicks((was) => new Map(was).set(id, on));
  return (
    <>
      <Sheet.Body className="text-body">
        {rules}
        {detail !== undefined && <p className="mb-3 text-ink-muted">{detail}</p>}
        {/* With nothing back by itself, a recovery pool below still gives slots back. */}
        {restores !== undefined && (restores.length > 0 || recoveries.length === 0) && (
          <p className="mb-3 text-ink-muted">
            {restores.length > 0
              ? `Gives back ${andList(restores)}.`
              : 'Nothing spent comes back on a short rest.'}
          </p>
        )}
        {short !== undefined && (
          <HitDiceSpend
            short={short}
            spend={spend}
            onSpend={(die, n) => setSpend((was) => new Map(was).set(die, n))}
          />
        )}
        {short !== undefined && extras.length > 0 && (
          <RestExtras
            extras={extras}
            checked={checked}
            spending={spending}
            onTick={(id, on) => setTicks((was) => new Map(was).set(id, on))}
            allyDice={allyDice}
            onAllyDie={(id, d) => setAllyDice((was) => new Map(was).set(id, d))}
          />
        )}
        {recoveries.map((pool) => (
          <SlotRecoveryPick
            key={pool.key}
            pool={pool}
            spent={spent}
            picks={picks}
            onPick={(next) => setPicks((was) => new Map(was).set(pool.key, next))}
          />
        ))}
        {listed.length > 0 && (
          <>
            <fieldset>
              <legend className="mb-1 text-heading">Ends, by what each one lasts</legend>
              {listed.map((e) => {
                const on = ends.has(e.id);
                return (
                  <label
                    key={e.id}
                    className="-mx-2 flex min-h-tap items-center gap-3 rounded-control px-2 py-2 hover:bg-surface-raised"
                  >
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={(event) => tick(e.id, event.target.checked)}
                      className="size-5 shrink-0 accent-ink"
                    />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="text-body-strong">{e.name}</span>
                      <span className="text-caption text-ink-muted">{restLasts(e, on)}</span>
                    </span>
                  </label>
                );
              })}
            </fieldset>
            <p className="mt-2 text-caption text-ink-muted">Untick what your table says stays.</p>
          </>
        )}
      </Sheet.Body>
      <div className="mt-2 shrink-0 border-line border-t bg-surface pt-3">
        <Button
          variant="brand"
          size="lg"
          block
          onClick={() => onRest(rest, ends, picks, rest === 'short' ? picked() : NO_SHORT_PICKS)}
        >
          {rest === 'short' ? 'Take the short rest' : 'Take the long rest'}
        </Button>
      </div>
    </>
  );
}

/**
 * Hit dice to spend as the short rest ends, a stepper a size up to what is
 * left. None is rolled until the rest is taken, when each is rolled under the
 * character's rules and healed by, as the rules spend them at a rest's end.
 */
function HitDiceSpend({
  short,
  spend,
  onSpend,
}: {
  short: ShortRestView;
  spend: ReadonlyMap<string, number>;
  onSpend: (die: string, n: number) => void;
}) {
  const { hp, hitDice } = short;
  const none = hitDice.every((d) => d.left <= 0);
  const id = useId();
  const rolls = hitDice.flatMap(({ die }) => {
    const n = spend.get(die) ?? 0;
    return n > 0 ? [`${String(n)}${die}`] : [];
  });
  return (
    <section aria-labelledby={id} className="mb-3">
      <h3 id={id} className="mb-1 text-heading">
        Hit Dice
      </h3>
      <p className="text-ink-muted">
        <span className="tabular-nums">
          HP {hp.current} of {hp.max}
          {hp.temp > 0 ? `, plus ${hp.temp} temporary` : ''}
        </span>
      </p>
      {none ? (
        <p className="mt-1 text-ink-muted">
          {hitDice.length === 0
            ? 'No Hit Dice to spend.'
            : 'No Hit Dice left to spend. A long rest gives some back.'}
        </p>
      ) : (
        <>
          <ul className="mt-1 flex flex-col">
            {hitDice.map(({ die, left, total }) => {
              const count = spend.get(die) ?? 0;
              return (
                <li key={die} className="flex min-h-tap items-center justify-between gap-3">
                  <span className="tabular-nums">
                    <b>{left}</b> of {total} {die} left
                  </span>
                  <span className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={`One fewer ${die} to spend`}
                      disabled={count <= 0}
                      onClick={() => onSpend(die, count - 1)}
                    >
                      &minus;
                    </Button>
                    <span className="w-5 text-center text-body-strong tabular-nums">{count}</span>
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={`One more ${die} to spend, ${left - count} left`}
                      disabled={count >= left}
                      onClick={() => onSpend(die, count + 1)}
                    >
                      +
                    </Button>
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="mt-1 text-caption text-ink-muted tabular-nums" aria-live="polite">
            {rolls.length === 0
              ? 'Pick the dice to spend: they roll as the rest ends.'
              : `Rolls ${rolls.join(' + ')} as the rest ends, your Constitution modifier on each die.`}
          </p>
        </>
      )}
    </section>
  );
}

/** What an extra heals, in words: "1d8", "5 hit points". */
const heals = (x: Pick<RestExtra, 'dice' | 'amount'>, dice?: string) =>
  dice ?? x.dice ?? `${String(x.amount ?? 0)} hit points`;

/**
 * What heals once more as the short rest ends (Song of Rest, Chef), a tick
 * each: the character's own first, then an ally's under "From an ally", a
 * bard's with the die picked. A checked one heals. By the rules each needs a
 * Hit Die spent, which a bard's own song follows until ticked; one checked
 * with none picked says the rule and heals anyway. An ally's of a kind the
 * character has says that only the better heals, and still heals when ticked,
 * for a table with two bards that lets both songs heal. A character with none
 * of their own sees one closed line, "Healing from an ally", so a plain rest
 * stays plain.
 */
function RestExtras({
  extras,
  checked,
  spending,
  onTick,
  allyDice,
  onAllyDie,
}: {
  extras: readonly RestExtra[];
  checked: (x: RestExtra) => boolean;
  /** How many Hit Dice are picked to spend. */
  spending: number;
  onTick: (id: string, on: boolean) => void;
  allyDice: ReadonlyMap<string, string>;
  onAllyDie: (id: string, dice: string) => void;
}) {
  const id = useId();
  const allies = extras.filter((x) => x.id.startsWith('ally:'));
  const own = extras.filter((x) => !allies.includes(x));
  const words = (x: RestExtra, picked?: string) => (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="text-body-strong">{x.source}</span>
      <span className="text-caption text-ink-muted">
        {x.when === undefined ? '' : `${x.when} · `}heals {heals(x, picked)}
      </span>
      {x.beside !== undefined && (
        <span className="text-caption text-ink-muted">
          By the rules only the better of this and your {x.beside} heals (same-named features don't
          combine): to use only this, untick yours. Ticked with yours, both heal.
        </span>
      )}
    </span>
  );
  const row = (x: RestExtra) => {
    const picked = allyDice.get(x.id);
    return (
      <li key={x.id} className="flex min-h-tap items-center gap-3">
        <label className="-mx-2 flex min-w-0 flex-1 items-center gap-3 rounded-control px-2 py-2 hover:bg-surface-raised">
          <input
            type="checkbox"
            checked={checked(x)}
            onChange={(event) => onTick(x.id, event.target.checked)}
            className="size-5 shrink-0 accent-ink"
          />
          {words(x, picked)}
        </label>
        {x.ally !== undefined && x.ally.dice.length > 1 && (
          <div className="w-24 shrink-0">
            <Select
              aria-label={`${x.source}: die`}
              value={picked ?? x.dice}
              onChange={(event) => onAllyDie(x.id, event.target.value)}
            >
              {x.ally.dice.map((d) => (
                <option key={d} value={d} className="bg-surface-raised text-ink">
                  {d}
                </option>
              ))}
            </Select>
          </div>
        )}
      </li>
    );
  };
  const lead = <p className="text-ink-muted">Each one checked heals once more.</p>;
  // A checked one with no Hit Die picked heals anyway, and says the rule.
  const anyway = spending === 0 && extras.some(checked);
  const rule = (
    <p className="mt-1 text-caption text-ink-muted" aria-live="polite">
      {anyway
        ? 'No Hit Die is picked here: by the rules these heal only when you spend one in the rest. Checked, they heal anyway.'
        : ''}
    </p>
  );
  if (own.length === 0) {
    return (
      <details className="group/fold mb-4">
        <summary className="flex min-h-tap cursor-pointer list-none items-center gap-1 py-2 text-heading">
          <FoldMark />
          Healing from an ally
        </summary>
        {lead}
        <ul className="flex flex-col">{allies.map(row)}</ul>
        {rule}
      </details>
    );
  }
  return (
    <section aria-labelledby={id} className="mb-4">
      <h3 id={id} className="mb-1 text-heading">
        As the rest ends
      </h3>
      {lead}
      <ul className="flex flex-col" aria-label="Your own">
        {own.map(row)}
      </ul>
      {allies.length > 0 && (
        <details className="group/fold mt-1">
          <summary className="flex min-h-tap cursor-pointer list-none items-center gap-1 py-2 text-body-strong">
            <FoldMark />
            From an ally
          </summary>
          <ul className="flex flex-col">{allies.map(row)}</ul>
        </details>
      )}
      {rule}
    </section>
  );
}

/**
 * A pool that gives back spent slots as the rest ends (Arcane Recovery): a
 * stepper for each spent level under its cap, within its level budget. The
 * pools share the spent slots, so what one picks another cannot. Picking any
 * spends the pool's use when the rest is taken; picking none keeps it.
 */
function SlotRecoveryPick({
  pool,
  spent,
  picks,
  onPick,
}: {
  pool: SlotRecovery;
  spent: ReadonlyArray<{ level: number; spent: number }>;
  picks: RecoveryPicks;
  onPick: (next: SlotPicks) => void;
}) {
  const id = useId();
  const mine = picks.get(pool.key) ?? {};
  const left = pool.levels - pickedLevels(mine);
  const levels = spent.filter((s) => s.level < pool.below);
  const takenElsewhere = (level: number) =>
    [...picks].reduce((sum, [key, p]) => sum + (key === pool.key ? 0 : (p[level] ?? 0)), 0);
  const cap = pool.below < 10 ? `, none ${ordinal(pool.below)} level or higher` : '';
  return (
    <section aria-labelledby={id} className="mb-3">
      <h3 id={id} className="mb-1 text-heading">
        {pool.label}
      </h3>
      <p className="text-ink-muted">
        Spent slots back, up to {pool.levels} {pool.levels === 1 ? 'level' : 'levels'} in all
        {cap}. Picking any uses it until a long rest.
      </p>
      {levels.length === 0 ? (
        <p className="mt-1 text-ink-muted">No spent slots it can give back.</p>
      ) : (
        <>
          <ul className="mt-1 flex flex-col">
            {levels.map(({ level, spent: n }) => {
              const count = mine[level] ?? 0;
              const name = `${ordinal(level)}-level`;
              const more = count < n - takenElsewhere(level) && level <= left;
              return (
                <li key={level} className="flex min-h-tap items-center justify-between gap-3">
                  <span className="tabular-nums">
                    {name} slots, {n} spent
                  </span>
                  <span className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={`One fewer ${name} slot back, ${pool.label}`}
                      disabled={count <= 0}
                      onClick={() => onPick({ ...mine, [level]: count - 1 })}
                    >
                      &minus;
                    </Button>
                    <span className="w-5 text-center text-body-strong tabular-nums">{count}</span>
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={`One more ${name} slot back, ${pool.label}`}
                      disabled={!more}
                      onClick={() => onPick({ ...mine, [level]: count + 1 })}
                    >
                      +
                    </Button>
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="mt-1 text-caption text-ink-muted tabular-nums" aria-live="polite">
            {left} of {pool.levels} {pool.levels === 1 ? 'level' : 'levels'} left
          </p>
        </>
      )}
    </section>
  );
}
