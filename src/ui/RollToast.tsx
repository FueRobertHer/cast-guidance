import {
  Check,
  ChevronsUp,
  Dices,
  HeartCrack,
  HeartPlus,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Swords,
  X,
  Zap,
} from 'lucide-react';
import {
  type ComponentType,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useStore } from 'zustand';
import { parseDice } from '@/dice/parse';
import { canReroll, rawTotal, rerollD20, withRaw } from '@/dice/reroll';
import { roll } from '@/dice/roll';
import type {
  CritDamage,
  DiceRollDetail,
  ModDetail,
  RerollOffer,
  RollOffer,
  RollResult,
} from '@/dice/types';
import { TABLE_RULE_DEFS } from '@/engine/tableRuleDefs';
import type { CharacterDoc } from '@/engine/types';
import { DAMAGE_TYPE_PATTERN, DAMAGE_TYPES } from '@/engine/vocabulary';
import { signed } from '@/lib/signed';
import { announce } from '@/stores/announcer';
import {
  characterSessionStore,
  type DocUpdater,
  useCharacterSession,
} from '@/stores/characterSession';
import { diceTrayStore, useDiceTray } from '@/stores/diceTray';
import {
  type AttackCount,
  addHeldDamage,
  batchClaimed,
  batchMax,
  batchSize,
  cancelHeld,
  critDice,
  type DamageAsk,
  type DamageExtra,
  declareHeld,
  followUpStore,
  foretellHeld,
  type HeldRoll,
  heldRollStore,
  modeAlone,
  nameHeldDie,
  type OwnDamage,
  pickHeldTile,
  type RollFace,
  removeHeldExtra,
  rollHeld,
  setHeldDamageMode,
  setHeldMode,
  setHeldWeaponMode,
  toggleHeldExtra,
  toggleHeldOffHand,
  toggleHeldRollIn,
} from '@/stores/heldRoll';
import { rollLogStore, useRollLog } from '@/stores/rollLog';
import { rollOffersStore } from '@/stores/rollOffers';
import { BatchRollToast } from './BatchRollToast';
import { rollHeldBatchDamage, setHeldBatch, stepHeldBatch } from './batchRolls';
import { ChipFace } from './ChipFace';
import { D20Icon } from './D20Icon';
import { Lift } from './Lift';
import { RollDetail } from './RollDetail';
import { ROLL_MODES } from './rollModes';
import { critWithoutNatural20, naturalOf, ROLL_INK, type RollTone, rollTone } from './rollTone';
import { SegmentedControl } from './SegmentedControl';
import { fieldClass, TextField } from './TextField';
import { FRAME, PROMPT_FITS } from './toastFrame';

/**
 * The toast's edge and its tile. A plain result has the `line` hairline every
 * floating panel has; a nat 20 or nat 1 a 2px edge in its colour instead.
 */
const TONE: Record<RollTone, { edge: string; tile: string }> = {
  d20: { edge: 'ring ring-line', tile: 'bg-roll-soft text-roll' },
  dice: { edge: 'ring ring-line', tile: 'bg-roll-soft text-roll' },
  damage: { edge: 'ring ring-line', tile: 'bg-danger-soft text-danger' },
  heal: { edge: 'ring ring-line', tile: 'bg-heal-soft text-heal' },
  crit: { edge: 'ring-strong ring-heal', tile: 'bg-heal-soft text-heal' },
  fumble: { edge: 'ring-strong ring-danger', tile: 'bg-danger-soft text-danger' },
};

type Term = RollResult['terms'][number];

/**
 * One die group in words: the kept faces, then any dropped ones. Dice a
 * critical hit set to their maximum come first, said so ("maximum 8, rolled 3").
 */
function diceSpeech(term: Pick<DiceRollDetail, 'rolls' | 'maxed'>): string {
  const maxed = term.maxed ?? 0;
  const rolls = term.rolls.slice(maxed);
  const kept = rolls.filter((r) => r.kept).map((r) => r.v);
  const dropped = rolls.filter((r) => !r.kept).map((r) => r.v);
  const said = kept.length > 0 ? kept.join(', ') : 'none kept';
  const top =
    maxed > 0
      ? `maximum ${term.rolls
          .slice(0, maxed)
          .map((r) => r.v)
          .join(', ')}, rolled `
      : '';
  return `${top}${dropped.length > 0 ? `${said}, dropped ${dropped.join(', ')}` : said}`;
}

/** One term in words, signed as "plus" or "minus" after the first. */
function termSpeech(term: Term, first: boolean): string {
  if (term.kind === 'multiplier') {
    const by = term.detail.kind === 'dice' ? diceSpeech(term.detail) : String(term.value);
    return `times ${by}`;
  }
  const negative = term.kind === 'dice' ? term.sign < 0 : term.value < 0;
  const body = term.kind === 'dice' ? diceSpeech(term) : String(Math.abs(term.value));
  if (first) return negative ? `minus ${body}` : body;
  return `${negative ? 'minus' : 'plus'} ${body}`;
}

/**
 * A roll as a screen reader hears it: what, the total, then the dice in words
 * ("Initiative: 18. Rolled 13, dropped 4, plus 5"). The on-screen detail is
 * brackets and parentheses, which a reader spells out symbol by symbol.
 */
export function rollAnnouncement(result: RollResult): string {
  const nat = naturalOf(result);
  const flag =
    result.meta?.autoFail === true
      ? ', automatic failure'
      : nat === 20
        ? ', natural 20'
        : nat === 1
          ? ', natural 1'
          : critWithoutNatural20(result)
            ? ', critical hit'
            : result.meta?.critical === true
              ? ', critical'
              : '';
  const rerolled = result.meta?.rerolled ?? [];
  const setBy = result.meta?.setBy ?? [];
  const foretold = result.meta?.foretold;
  const dice = result.terms
    .map((t, i) => {
      if (i > 0) return termSpeech(t, false);
      return [
        termSpeech(t, true),
        ...(foretold !== undefined ? [`foretold by ${foretold}`] : []),
        ...(rerolled.length > 0 ? [`rerolled by ${andWords(rerolled)}`] : []),
        ...(setBy.length > 0 ? [`set by ${andWords(setBy)}`] : []),
      ].join(', ');
    })
    .join(', ');
  const floor = result.meta?.floor;
  const held =
    floor !== undefined && floor.raw < floor.at
      ? `, ${floor.raw} set to ${floor.at} by ${floor.source}`
      : '';
  const rolled = dice === '' ? '' : `. Rolled ${dice}${held}`;
  const cue = result.meta?.cue === undefined ? '' : `. ${result.meta.cue}`;
  return `${result.label ?? result.expr}${flag}: ${result.total}${rolled}${cue}`;
}

/**
 * Damage that rolled apart by type (a Divine Smite's radiant, a coating's
 * poison), with the weapon's own or under the attack it went with: its parts,
 * and what the target takes before it resists each. Undefined when one roll or
 * none is damage, since that roll's own total says it all.
 */
export function damageSum(
  lead: RollResult,
  joined: readonly RollResult[],
): { parts: RollResult[]; total: number } | undefined {
  const parts = [lead, ...joined].filter((r) => r.kind === 'damage');
  if (parts.length < 2) return undefined;
  return { parts, total: parts.reduce((n, r) => n + r.total, 0) };
}

/** "Longsword slashing damage (two-handed)" as the damage it leads: "Longsword damage (two-handed)". */
export function damageHeadline(lead: RollResult): string {
  const label = lead.label ?? lead.expr;
  const typed = label.match(
    new RegExp(`^(.+) (?:${DAMAGE_TYPE_PATTERN}) damage( \\([^)]+\\))?$`, 'i'),
  );
  return typed?.[1] === undefined ? label : `${typed[1]} damage${typed[2] ?? ''}`;
}

/** The damage total in words, said before its parts: "Longsword damage: 24 before resistances". */
function damageSpeech(sum: { parts: RollResult[]; total: number }): string {
  const lead = sum.parts[0];
  return `${lead === undefined ? 'Damage' : damageHeadline(lead)}: ${sum.total} before resistances`;
}

/**
 * The toast's rolls as a screen reader hears them, in the order shown. Damage
 * in parts says its total first, then each part: after the attack it went
 * with, or ahead of all of it when the damage rolled alone.
 */
export function toastAnnouncement(lead: RollResult, joined: readonly RollResult[]): string {
  const sum = damageSum(lead, joined);
  const said = [lead, ...joined].map(rollAnnouncement);
  if (sum === undefined) return said.join('. ');
  const at = lead.kind === 'damage' ? 0 : 1;
  return [...said.slice(0, at), damageSpeech(sum), ...said.slice(at)].join('. ');
}

/** A roll that changed in words, after the damage total it changed when the damage is in parts. */
function changedAnnouncement(
  changed: RollResult,
  lead: RollResult,
  joined: readonly RollResult[],
): string {
  const sum = damageSum(lead, joined);
  const said = rollAnnouncement(changed);
  return sum === undefined || changed.kind !== 'damage' ? said : `${damageSpeech(sum)}. ${said}`;
}

/** "Bless", "Bless and Heroism", "Bless, Heroism and Enlarge". */
function andWords(names: readonly string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/**
 * The newest roll as the toast shows it: an attack with the damage tapped
 * while it waited (`meta.withRoll`), which landed after it in the order tapped,
 * or the newest roll alone.
 */
export function withItsDamage(
  rolls: readonly RollResult[],
): { roll: RollResult; damage: RollResult[] } | undefined {
  let i = 0;
  while (rolls[i]?.meta?.withRoll !== undefined) i++;
  const attack = rolls[i];
  const damage = rolls.slice(0, i);
  if (i > 0 && attack?.id !== undefined && damage.every((d) => d.meta?.withRoll === attack.id)) {
    return { roll: attack, damage: damage.reverse() };
  }
  const newest = rolls[0];
  return newest === undefined ? undefined : { roll: newest, damage: [] };
}

/** How long a roll stays up (DS-001 RollToast), unless hovered or focused. */
export const ROLL_TOAST_MS = 4000;
/** How long offered dice wait to be added, at most (the buffs canvas, Dice A). */
export const OFFER_WAIT_MS = 60_000;

/** A die rolled for an offer: once per toast, so taking it off and on keeps it. */
interface Rolled {
  value: number;
  /** A die rolled, or a flat bonus a feature adds (Guided Strike's +10). */
  term: DiceRollDetail | ModDetail;
}

/** The roll with the offered dice that are added: their terms, named, and the total. */
export function withAdded(
  base: RollResult,
  rolled: ReadonlyArray<Rolled | undefined>,
  on: readonly boolean[],
): RollResult {
  const offers = base.meta?.offers ?? [];
  const terms = [...base.terms];
  const from = [...(base.meta?.from ?? [])];
  // Counted from what the terms come to, so a floor (Indomitable Might) still holds.
  let total = rawTotal(base);
  offers.forEach((o, i) => {
    const r = rolled[i];
    if (on[i] !== true || r === undefined) return;
    from.push({ term: terms.length, source: o.source });
    terms.push(r.term);
    total += r.value;
  });
  if (from.length === (base.meta?.from ?? []).length) return base;
  return withRaw({ ...base, terms, meta: { ...base.meta, from } }, total);
}

/** "1d8" as the chip says it: "d8". */
const dieWord = (dice: string) => dice.replace(/^1d/, 'd');

/** What an offered die's chip is named, for a screen reader. */
function offerName(o: RollOffer, rolled: Rolled | undefined, on: boolean): string {
  if (on && rolled !== undefined) return `${o.source}, ${rolled.value} added. Tap to take it off`;
  const price = o.pay !== undefined ? `. It ${o.pay.words}` : '';
  const when = o.when !== undefined ? `. ${o.when}` : '';
  return `Add ${o.source}, +${dieWord(o.dice)}${o.ifFailed ? ', if the roll failed' : ''}${price}${when}`;
}

/**
 * What adding a feature's own extra pays and when it holds, said once under
 * the offers: "Precision Attack spends 1 Superiority Dice." One spent only if
 * the roll then succeeds says that taking it off gives the use back.
 */
export function offerPrices(offers: readonly RollOffer[]): string {
  return offers
    .flatMap((o) => {
      if (o.pay === undefined) return [];
      const parts = [`${o.source} ${o.pay.words}`];
      if (o.when !== undefined) parts.push(o.when);
      if (o.spentOnSuccess === true)
        parts.push('If the roll still fails, take it off for the use back');
      return [`${parts.join('. ')}.`];
    })
    .join(' ');
}

/**
 * What each reroll on offer pays and when it holds, said once under the
 * offers: "Indomitable spends an Indomitable use." One that is free says only
 * when it holds ("Fanatical Focus: Once a Rage."), and one with neither, nothing.
 */
export function rerollPrices(rerolls: readonly RerollOffer[]): string {
  return rerolls
    .flatMap((o) => {
      if (o.pay !== undefined)
        return [`${[`${o.source} ${o.pay.words}`, o.when].filter(Boolean).join('. ')}.`];
      return o.when !== undefined ? [`${o.source}: ${o.when}.`] : [];
    })
    .join(' ');
}

/** What a reroll's chip is named, for a screen reader: a set says the number. */
function rerollName(o: RerollOffer): string {
  const price = o.pay !== undefined ? `. It ${o.pay.words}` : '';
  const when = o.when !== undefined ? `. ${o.when}` : '';
  const what = o.to !== undefined ? `Set the d20 to ${o.to} with` : 'Reroll with';
  return `${what} ${o.source}${o.ifFailed ? ', if the roll failed' : ''}${price}${when}`;
}

/** Was this focused from the keyboard? A browser that cannot say counts it as not. */
function keyboardFocus(el: HTMLElement): boolean {
  try {
    return el !== document.body && el.matches(':focus-visible');
  } catch {
    return false;
  }
}

/**
 * The sheet a critical hit's rule chip opens: the table rule sheet, which
 * belongs to Settings, so the app hands it in (`app/RollToastMount`, lazily
 * loaded) rather than the toast reaching into features for it. Without one, the chip is not shown.
 */
export type CritRuleSheet = ComponentType<{
  rule: 'critDamage' | null;
  onClose: () => void;
  character: { doc: CharacterDoc; update: DocUpdater } | null;
  mine: boolean;
  returnFocus: HTMLElement | null;
}>;

/**
 * Global roll feedback: whenever anything rolls, a toast slides up for a
 * moment so the result is never missed. It sits just above the tab bar, or
 * where the dice button is on screen (Play and Stats), just above it, so the
 * two never cover each other.
 *
 * It stays four seconds, and waits while the pointer is on it or it has
 * focus, so a slow reader can finish it (WCAG 2.2.1). On the sheet's pages it
 * is a button that opens the dice tray's history.
 *
 * The toast itself is no live region. It remounts for every roll, and a
 * region that mounts with its text is announced unreliably, so the result is
 * said through the announcer (A11Y-002), once per roll: a roll removed from
 * the log, or the toast pausing, says nothing again. Every roll is a new
 * event, so the same result twice is said twice; a burst of taps is cut to
 * its first and last.
 *
 * A roll an effect offers dice to (Guidance, Bardic Inspiration) is a group:
 * the history button and the dice are siblings (the buffs canvas, Dice A). A
 * die tapped rolls once and joins the total, which is said again; tapped
 * again it comes off and its use comes back. The dice wait a minute at most,
 * until the toast closes, another roll comes, or the hit points change. A roll
 * made from the keyboard moves focus to the first die (or a hit's damage);
 * Esc closes, and focus goes back.
 *
 * A d20 test waits here first, as the roll prompt (`stores/heldRoll`): the
 * mode, the extras, then Roll (or the same control again), or Cancel. It never
 * times out, since nothing has happened yet; focus goes to Roll, and back when
 * it lands. Damage tapped while the attack waits lands with it, and the two
 * show together; a hit with nothing joined offers its damage instead.
 */
export function RollToast({
  since,
  ruleSheet: RuleSheet,
}: {
  /**
   * The roll log's `seq` when the app's shell mounted, where this loads after
   * it (`LazyRollToast`): a roll made while this was on its way still shows.
   * Absent, only rolls made after this mounts do.
   */
  since?: number;
  /** The sheet a crit's rule chip opens; the chip shows only with one. */
  ruleSheet?: CritRuleSheet | undefined;
} = {}) {
  // The critical hit rule's sheet, opened from a crit's chip (`ruleSheet`).
  const [rule, setRule] = useState<{
    open: boolean;
    mine: boolean;
    back: HTMLElement | null;
  } | null>(null);
  const doc = useCharacterSession((s) => s.doc);
  return (
    <>
      <RollResultToast
        sheetDoc={doc}
        since={since}
        onRule={
          RuleSheet === undefined ? undefined : (mine, back) => setRule({ open: true, mine, back })
        }
      />
      {rule !== null && RuleSheet !== undefined && (
        <Suspense fallback={null}>
          <RuleSheet
            rule={rule.open ? 'critDamage' : null}
            onClose={() => setRule({ ...rule, open: false })}
            character={
              doc === null ? null : { doc, update: characterSessionStore.getState().update }
            }
            mine={rule.mine}
            returnFocus={rule.back}
          />
        </Suspense>
      )}
    </>
  );
}

/** The rule a critical roll was counted under, and whether it is the open character's own. */
function critRuleOf(rolls: readonly RollResult[]): CritDamage | undefined {
  const crit = rolls.find((r) => r.meta?.critical === true);
  // A crit with dice of its own (Jim's Magic Missile's 5d4) was counted under no table rule.
  if (crit === undefined || crit.meta?.critReplaced === true) return undefined;
  return crit.meta?.critRule ?? 'doubleDice';
}

function RollResultToast({
  sheetDoc,
  since,
  onRule,
}: {
  /** The open character, whose rule a crit's chip names when it is their own. */
  sheetDoc: CharacterDoc | null;
  /**
   * Open the rule's sheet; `back` takes focus as it closes, since the toast is
   * gone by then. Absent, there is no sheet to open, so no chip.
   */
  onRule: ((mine: boolean, back: HTMLElement | null) => void) | undefined;
  /** Rolls after this `seq` are new (`RollToast`'s `since`). */
  since: number | undefined;
}) {
  const seq = useRollLog((s) => s.seq);
  const opensTray = useDiceTray((s) => s.mounted > 0);
  const [visible, setVisible] = useState<RollResult | null>(null);
  // Damage that went with the shown attack, landed after it.
  const [joined, setJoined] = useState<readonly RollResult[]>([]);
  const waiting = useStore(heldRollStore, (s) => s.held);
  // Attacks rolled all at once, or their damage: shown in place of the newest roll.
  const batch = useStore(heldRollStore, (s) => s.batch ?? null);
  const followUp = useStore(followUpStore, (s) => s.offer);
  const nextUp = useStore(followUpStore, (s) => s.next ?? null);
  const rerollUp = useStore(followUpStore, (s) => s.reroll ?? null);
  const heldSeq = waiting?.seq;
  const rollButton = useRef<HTMLButtonElement | null>(null);
  // The offered dice: rolled once each, and which are added.
  const [rolled, setRolled] = useState<ReadonlyArray<Rolled | undefined>>([]);
  const [added, setAdded] = useState<readonly boolean[]>([]);
  // Which offered rerolls were made: each once a roll, and the new roll stands.
  const [rerolledWith, setRerolledWith] = useState<readonly boolean[]>([]);
  // Kept as it is (the x), or no longer waiting (hit points changed).
  const [settled, setSettled] = useState(false);
  const expired = useStore(rollOffersStore, (s) => s.expired);
  const expiredAt = useRef(expired);
  // A keyboard roll with dice on offer: focus goes to the first, and back on Esc.
  const firstOffer = useRef<HTMLButtonElement | null>(null);
  const focusOffer = useRef(false);
  const returnTo = useRef<HTMLElement | null>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  // The roll last shown, so only a new roll shows (and is said), and never
  // one made before this mounted (or, loaded late, before the shell did).
  const shown = useRef(since ?? seq);
  const toast = useRef<HTMLElement | null>(null);
  const setToast = (el: HTMLElement | null) => {
    toast.current = el;
  };
  // What had focus before the toast was pressed, for the tray to return to.
  const before = useRef<HTMLElement | null>(null);
  // What last pressed the toast: a tap leaves `:hover` behind.
  const pressedBy = useRef<string | null>(null);
  /** Keep `el` as what had focus before the toast, when it is outside it. */
  const keepBefore = (el: EventTarget | null) => {
    if (el instanceof HTMLElement && el !== document.body && !toast.current?.contains(el)) {
      before.current = el;
    }
  };

  useEffect(() => {
    if (seq === shown.current) return;
    shown.current = seq;
    // The batch's own rolls show as the batch; a roll after them lets it go.
    const landed = heldRollStore.getState().batch;
    if (landed != null) {
      if (landed.logSeq === seq) return;
      heldRollStore.setState({ batch: null });
    }
    const newest = withItsDamage(rollLogStore.getState().rolls);
    if (newest === undefined) return;
    const { roll: shownRoll, damage } = newest;
    setVisible(shownRoll);
    setJoined(damage);
    setRolled([]);
    setAdded([]);
    setRerolledWith([]);
    setSettled(false);
    expiredAt.current = rollOffersStore.getState().expired;
    // The last toast is gone, and with it whatever pointer or focus it had.
    setHovered(false);
    setFocused(false);
    before.current = null;
    pressedBy.current = null;
    const active = document.activeElement;
    const offering =
      (shownRoll.meta?.offers?.length ?? 0) > 0 ||
      (shownRoll.meta?.rerolls?.length ?? 0) > 0 ||
      followUpStore.getState().offer?.id === shownRoll.id ||
      followUpStore.getState().next?.id === shownRoll.id ||
      followUpStore.getState().reroll?.id === shownRoll.id;
    const fromKeys = offering && active instanceof HTMLElement && keyboardFocus(active);
    focusOffer.current = fromKeys;
    returnTo.current = fromKeys ? (active as HTMLElement) : null;
    announce(toastAnnouncement(shownRoll, damage), { key: 'roll', repeat: true });
  }, [seq]);

  // A roll starts waiting: the last toast gives way to it, focus goes to Roll.
  useEffect(() => {
    if (heldSeq === undefined) return;
    // A prompt lets the batch go, but for the damage of its hits.
    if (heldRollStore.getState().held?.batchHits === undefined)
      heldRollStore.setState({ batch: null });
    setVisible(null);
    setJoined([]);
    setHovered(false);
    setFocused(false);
  }, [heldSeq]);
  const batchSeq = batch?.seq;
  // A Quick Roll batch skips the prompt in one tick, so `heldSeq` never moves:
  // drop any earlier toast here too so closing the batch never brings it back.
  useEffect(() => {
    if (batchSeq === undefined) return;
    setVisible(null);
    setJoined([]);
    setHovered(false);
    setFocused(false);
  }, [batchSeq]);
  useLayoutEffect(() => {
    if (heldSeq !== undefined) rollButton.current?.focus();
  }, [heldSeq]);

  // The dice stop waiting (the x, or the hit points changed). The group gives
  // way to the plain toast and takes the focus and pointer in it with it, and
  // an element removed while React commits sends no blur or leave: so the hold
  // lets go here (the timer holds again for a mouse still resting on it), and
  // focus goes back where the roll came from.
  const letGo = useCallback(() => {
    const inside = toast.current?.contains(document.activeElement) === true;
    setSettled(true);
    setFocused(false);
    setHovered(false);
    const back = returnTo.current ?? before.current;
    if (inside && back?.isConnected === true) back.focus();
  }, []);

  // The hit points changed: the dice stop waiting.
  useEffect(() => {
    if (expired !== expiredAt.current) letGo();
  }, [expired, letGo]);

  useLayoutEffect(() => {
    if (!focusOffer.current || firstOffer.current === null) return;
    focusOffer.current = false;
    firstOffer.current.focus();
  });

  const offers = settled ? [] : (visible?.meta?.offers ?? []);
  // A reroll can land an attack on a natural 1, 20 or crit, which settles it as the
  // roll itself does (`d20Ask`): no die left to add, no damage on the 1, and no
  // reroll after a crit. A die already added stays, to be taken off.
  const struck = visible?.meta?.attack;
  const crits = struck !== undefined && (visible?.meta?.d20?.natural === 20 || struck.crit);
  const misses = struck !== undefined && visible?.meta?.d20?.natural === 1;
  const open = offers.map((_, i) => !(crits || misses) || added[i] === true);
  // A hit's damage, offered until it is rolled or the toast is kept as it is.
  const damageOffer =
    !settled &&
    !misses &&
    followUp !== null &&
    visible?.id !== undefined &&
    followUp.id === visible.id
      ? followUp
      : null;
  // The Attack action's next attack (Extra Attack), once this one missed or its damage landed.
  const nextOffer =
    !settled && nextUp !== null && visible?.id !== undefined && nextUp.id === visible.id
      ? nextUp
      : null;
  // The weapon's dice to reroll, the higher kept (2014 Savage Attacker), once.
  const damageReroll =
    !settled && rerollUp !== null && visible?.id !== undefined && rerollUp.id === visible.id
      ? rerollUp
      : null;
  // A reroll not made yet that could still change the roll.
  const rerolls = settled || visible === null ? [] : (visible.meta?.rerolls ?? []);
  const rerollable = rerolls.map(
    (o, i) => !crits && visible !== null && rerolledWith[i] !== true && canReroll(visible, o),
  );
  // Still to decide: a die not added yet, or one whose use comes back if the
  // roll still fails (Tactical Mind), until the player knows; or a reroll.
  const deciding =
    offers.some((o, i) => open[i] && (added[i] !== true || o.spentOnSuccess === true)) ||
    rerollable.includes(true) ||
    damageOffer !== null ||
    nextOffer !== null ||
    damageReroll !== null;
  const held = hovered || focused;
  useEffect(() => {
    if (visible === null || held) return;
    if (deciding) {
      const timer = setTimeout(() => setVisible(null), OFFER_WAIT_MS);
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(() => {
      // A toast that rose under a resting mouse has had no enter event. Only
      // where there is hover, and never after a finger or pen pressed it: a
      // tapped element keeps `:hover`, on a phone or a touchscreen laptop.
      const resting =
        window.matchMedia?.('(hover: hover)').matches === true &&
        (pressedBy.current === null || pressedBy.current === 'mouse') &&
        toast.current?.matches(':hover') === true;
      if (resting) setHovered(true);
      else setVisible(null);
    }, ROLL_TOAST_MS);
    return () => clearTimeout(timer);
  }, [visible, held, deciding]);

  if (waiting !== null) {
    return waiting.hit !== null ? (
      <DamagePrompt held={waiting} hit={waiting.hit} rollButton={rollButton} />
    ) : (
      <RollPrompt held={waiting} rollButton={rollButton} />
    );
  }
  if (batch !== null) return <BatchRollToast batch={batch} />;
  if (visible === null) return null;
  const current = withAdded(visible, rolled, added);
  const autoFail = current.meta?.autoFail === true;
  const nat = naturalOf(current);
  const tone = rollTone(current);
  const Icon =
    tone === 'damage'
      ? HeartCrack
      : tone === 'heal'
        ? HeartPlus
        : tone === 'dice'
          ? Dices
          : D20Icon;
  const flag = (word: string, ink: string) => (
    <span className={`shrink-0 font-bold text-dice-small ${ink}`}>{word}</span>
  );
  // Damage that rolled apart by type: the total is the number to say. Rolled
  // alone (`split`), it heads the toast, and every part, the weapon's first, is
  // a row under it; under its attack, it heads the damage rows.
  const sum = damageSum(current, joined);
  const split = sum !== undefined && current.kind === 'damage';
  // A crit is said once, at the total, and on a part only when some part did not double.
  const sumCrit = sum?.parts.some((r) => r.meta?.critical === true) === true;
  const allCrit = sum?.parts.every((r) => r.meta?.critical === true) === true;
  const total = split ? sum.total : current.total;

  // Where it floats and its edge, then how its row is laid out.
  const frame = `${FRAME} ${TONE[tone].edge}`;
  // Spans, shown as blocks, since the toast may be a button.
  const body = (
    <>
      <span
        className={`flex size-11 shrink-0 items-center justify-center rounded-tile ${TONE[tone].tile}`}
      >
        <Icon size={24} strokeWidth={1.75} aria-hidden="true" />
      </span>
      <span className="block min-w-0 flex-1">
        {/* The label gives way to the words: a long one is cut, never
            "Natural 20!". */}
        <span className="flex items-baseline gap-1.5">
          <span className="min-w-0 truncate text-body-strong">
            {split ? damageHeadline(current) : (current.label ?? current.expr)}
          </span>
          {nat === 20 && flag('Natural 20!', 'text-heal')}
          {critWithoutNatural20(current) && flag('Critical hit!', 'text-heal')}
          {nat === 1 && flag('Natural 1', 'text-danger')}
          {/* Damage a crit doubled: why the dice show twice what the chip says. */}
          {(split ? sumCrit : current.meta?.critical === true) && flag('Critical', 'text-danger')}
          {autoFail && flag('Fails', 'text-danger')}
        </span>
        {split ? (
          // Its dice are in the weapon's row, under it.
          <span className="block text-dice-small text-ink-muted">Before resistances</span>
        ) : (
          <>
            {/* Whole, wrapping: a cut line hid the last die (Bless's d4). */}
            <span className="block break-words text-dice-small text-ink-muted tabular-nums">
              <RollDetail roll={current} />
            </span>
            {/* What the character's conditions did to the roll, whole, since a
                cut line could hide why the total is what it is. */}
            {current.meta?.cue !== undefined && (
              <span className="block text-caption text-guide">{current.meta.cue}</span>
            )}
          </>
        )}
      </span>
      {/* Keyed on the total, so a die added or a part rerolled lands it again. */}
      <span
        key={total}
        className={`shrink-0 text-stat tabular-nums motion-safe:animate-total-in ${ROLL_INK[tone]}`}
      >
        {total}
      </span>
    </>
  );
  // A mouse only: a tap fires a mouse enter with no leave after it, which
  // would hold the toast up until the next tap somewhere else.
  const hold = {
    onPointerEnter: (event: ReactPointerEvent) => {
      if (event.pointerType === 'mouse') setHovered(true);
    },
    onPointerLeave: (event: ReactPointerEvent) => {
      if (event.pointerType === 'mouse') setHovered(false);
    },
    onPointerDown: (event: ReactPointerEvent) => {
      pressedBy.current = event.pointerType;
    },
  };

  /** Add an offered die, rolling it the first time, or take it off again. */
  const toggle = (i: number) => {
    const o = offers[i];
    if (o === undefined) return;
    let r = rolled[i];
    if (r === undefined) {
      const res = roll(o.dice);
      const term = res.terms[0];
      if (term === undefined || term.kind === 'multiplier') return;
      r = { value: res.total, term };
    }
    const on = added[i] !== true;
    const nextRolled = [...rolled];
    nextRolled[i] = r;
    // A feature's own die goes on only once paid for, as its Use is; with
    // nothing left to pay with it stays off, and the notice says why.
    if (on && o.pay !== undefined && rollOffersStore.getState().pay?.(o, true) !== true) {
      setRolled(nextRolled);
      return;
    }
    const nextAdded = [...added];
    nextAdded[i] = on;
    setRolled(nextRolled);
    setAdded(nextAdded);
    const next = withAdded(visible, nextRolled, nextAdded);
    rollLogStore.getState().replace(next);
    if (o.once && o.effectId !== undefined) rollOffersStore.getState().spend?.(o.effectId, on);
    // Taken off, a feature's own die gives back what it paid.
    if (!on && o.pay !== undefined) rollOffersStore.getState().pay?.(o, false);
    const said = changedAnnouncement(next, next, joined);
    announce(`${o.source} ${on ? `added, ${r.value}` : 'taken off'}. ${said}`, {
      key: 'roll',
      repeat: true,
    });
  };

  /**
   * Reroll with a feature, paid first as its Use is: with nothing left to pay
   * with, the roll stands, and the notice says why. The new roll stands too,
   * so there is no taking it back; the dice added stay on it.
   */
  const rerollWith = (i: number) => {
    const o = rerolls[i];
    // A reroll made, or one that can change nothing, rolls no die.
    if (o === undefined || rerollable[i] !== true) return;
    // A free set the player claims for the roll holds for a reroll after it (Trance of Order).
    const base = rerollD20(
      visible,
      o.to !== undefined && o.pay === undefined ? { ...o, hold: true } : o,
    );
    if (base === undefined) return;
    if (o.pay !== undefined && rollOffersStore.getState().pay?.(o, true) !== true) return;
    const nextRerolled = [...rerolledWith];
    nextRerolled[i] = true;
    setRerolledWith(nextRerolled);
    setVisible(base);
    // Rerolled into a crit, the damage offered says it rolls its dice twice, as it will.
    if (damageOffer !== null && base.meta?.attack?.crit === true && struck?.crit !== true)
      followUpStore.setState({
        offer: { ...damageOffer, expr: damageOffer.critExpr ?? critDice(damageOffer.expr) },
      });
    const next = withAdded(base, rolled, added);
    rollLogStore.getState().replace(next);
    const done = o.to !== undefined ? `set to ${o.to}` : 'rerolled';
    announce(`${o.source}: ${done}. ${rollAnnouncement(next)}`, { key: 'roll', repeat: true });
  };

  /**
   * Rerolls the weapon's own dice of the damage shown (2014 Savage Attacker),
   * paid as its once a turn is: the extras rolled in it and its flat bonuses
   * stay, and the higher total stands, both said.
   */
  const rerollWeapon = () => {
    if (damageReroll === null) return;
    // The damage it rerolls: the toast's own roll, or one shown under its attack.
    const own = damageReroll.target === visible.id;
    const base = own ? visible : joined.find((r) => r.id === damageReroll.target);
    if (base === undefined) return;
    followUpStore.setState({ reroll: null });
    damageReroll.pay();
    const fresh = damageReroll.weapon();
    const { terms: n, total: was } = damageReroll;
    const rest = base.terms.slice(n);
    const shift = fresh.terms.length - n;
    const from = [
      ...(fresh.meta?.from ?? []),
      ...(base.meta?.from ?? [])
        .filter((f) => f.term >= n)
        .map((f) => ({ ...f, term: f.term + shift })),
    ];
    const better = fresh.total > was;
    const kept = better ? fresh.total : was;
    const cue = `${damageReroll.source}: rolled ${String(was)}, then ${String(fresh.total)}, kept ${String(kept)}`;
    const next: RollResult = better
      ? {
          ...base,
          terms: [...fresh.terms, ...rest],
          total: base.total - was + fresh.total,
          meta: { ...base.meta, from, cue },
        }
      : { ...base, meta: { ...base.meta, cue } };
    const nextJoined = own ? joined : joined.map((r) => (r.id === next.id ? next : r));
    if (own) setVisible(next);
    else setJoined(nextJoined);
    rollLogStore.getState().replace(next);
    // The total it changed is said first, as the toast shows it.
    const said = changedAnnouncement(
      next,
      own ? withAdded(next, rolled, added) : current,
      nextJoined,
    );
    announce(`${cue}. ${said}`, { key: 'roll', repeat: true });
  };

  // The dice an effect offers, after the roll: tap to add, tap again to take
  // off. Then a hit's damage, rolled as its chip rolls it, and the rerolls.
  const prices = [
    offerPrices(offers.filter((_, i) => open[i])),
    rerollPrices(rerolls.filter((_, i) => rerollable[i])),
  ]
    .filter((p) => p !== '')
    .join(' ');
  // A reroll made stays as a chip that says so, so the focus on it stays in the toast.
  const shownReroll = rerolls.map((_, i) => rerollable[i] === true || rerolledWith[i] === true);
  const firstReroll = shownReroll.indexOf(true);
  const firstOpen = open.indexOf(true);
  const offerRow = (firstOpen >= 0 ||
    damageOffer !== null ||
    nextOffer !== null ||
    damageReroll !== null ||
    firstReroll >= 0) && (
    <div className="mt-2 flex flex-wrap items-center gap-1.5 border-line border-t pt-2">
      {offers.map((o, i) => {
        if (open[i] !== true) return null;
        const on = added[i] === true;
        const r = rolled[i];
        return (
          <button
            // biome-ignore lint/suspicious/noArrayIndexKey: an offer's place is its identity in this roll
            key={i}
            ref={i === firstOpen ? firstOffer : undefined}
            type="button"
            aria-pressed={on}
            aria-label={offerName(o, r, on)}
            onClick={() => toggle(i)}
            className={`inline-flex min-h-tap items-center gap-1 rounded-pill px-3 font-semibold text-label ${
              on ? 'bg-ink text-bg' : 'bg-surface-raised text-ink hover:bg-surface-hover'
            }`}
          >
            {on && r !== undefined ? (
              <>
                +{r.value} {o.source}
                <X size={14} aria-hidden="true" className="shrink-0" />
              </>
            ) : (
              <>
                <ChevronsUp size={14} aria-hidden="true" className="shrink-0 text-heal" />+
                {dieWord(o.dice)} {o.source}
                {o.ifFailed ? ', if it failed' : ''}
                {o.pay !== undefined && <span className="font-normal text-ink-muted">· paid</span>}
              </>
            )}
          </button>
        );
      })}
      {damageOffer !== null && (
        <button
          ref={firstOpen < 0 ? firstOffer : undefined}
          type="button"
          onClick={() => {
            // The button goes with the toast it was in: focus goes back where
            // the roll came from, as the x sends it.
            const inside = toast.current?.contains(document.activeElement) === true;
            const back = damageOffer.from ?? returnTo.current ?? before.current;
            followUpStore.setState({ offer: null });
            damageOffer.go();
            if (inside && back?.isConnected === true) back.focus();
          }}
          className="inline-flex min-h-tap items-center gap-1.5 rounded-pill bg-danger-soft px-3.5 font-bold text-danger text-label hover:brightness-112"
        >
          <HeartCrack size={16} aria-hidden="true" className="shrink-0" />
          Roll {damageOffer.expr}
        </button>
      )}
      {damageReroll !== null && (
        <button
          ref={firstOpen < 0 && damageOffer === null ? firstOffer : undefined}
          type="button"
          aria-label={`Reroll the weapon's dice with ${damageReroll.source}, keeping the higher`}
          onClick={rerollWeapon}
          className="inline-flex min-h-tap items-center gap-1 rounded-pill bg-surface-raised px-3 font-semibold text-ink text-label hover:bg-surface-hover"
        >
          <RefreshCw size={14} aria-hidden="true" className="shrink-0 text-heal" />
          Reroll weapon dice, {damageReroll.source}
          <span className="font-normal text-ink-muted">
            · {damageReroll.used === true ? 'used this turn' : 'once a turn'}
          </span>
        </button>
      )}
      {nextOffer !== null && (
        <button
          ref={
            firstOpen < 0 && damageOffer === null && damageReroll === null ? firstOffer : undefined
          }
          type="button"
          onClick={() => {
            const inside = toast.current?.contains(document.activeElement) === true;
            const back = nextOffer.from ?? returnTo.current ?? before.current;
            followUpStore.setState({ next: null });
            nextOffer.go();
            if (inside && back?.isConnected === true && heldRollStore.getState().held === null)
              back.focus();
          }}
          className="inline-flex min-h-tap items-center gap-1.5 rounded-pill bg-roll-soft px-3.5 font-bold text-label text-roll hover:brightness-112"
        >
          <D20Icon size={16} aria-hidden="true" className="shrink-0" />
          {nextOffer.label ?? 'Next attack'}
          <span className="font-normal">· {nextOffer.words}</span>
        </button>
      )}
      {rerolls.map(
        (o, i) =>
          shownReroll[i] && (
            <button
              // biome-ignore lint/suspicious/noArrayIndexKey: a reroll's place is its identity in this roll
              key={i}
              ref={
                i === firstReroll && firstOpen < 0 && damageOffer === null && nextOffer === null
                  ? firstOffer
                  : undefined
              }
              type="button"
              aria-label={
                rerolledWith[i] !== true
                  ? rerollName(o)
                  : o.to !== undefined
                    ? `Set to ${o.to} with ${o.source}`
                    : `Rerolled with ${o.source}`
              }
              aria-disabled={rerolledWith[i] === true}
              onClick={() => rerollWith(i)}
              className={`inline-flex min-h-tap items-center gap-1 rounded-pill px-3 font-semibold text-ink text-label ${
                rerolledWith[i] === true
                  ? 'bg-heal-soft ring-[1.5px] ring-heal ring-inset'
                  : 'bg-surface-raised hover:bg-surface-hover'
              }`}
            >
              {rerolledWith[i] === true ? (
                <>
                  <Check size={14} aria-hidden="true" className="shrink-0 text-heal" />
                  {o.to !== undefined ? `Set to ${o.to}` : 'Rerolled'}, {o.source}
                </>
              ) : (
                <>
                  {o.to !== undefined ? (
                    <ChevronsUp size={14} aria-hidden="true" className="shrink-0 text-heal" />
                  ) : (
                    <RefreshCw size={14} aria-hidden="true" className="shrink-0 text-heal" />
                  )}
                  {o.to !== undefined ? `Set ${o.to}` : 'Reroll'}, {o.source}
                  {o.ifFailed ? ', if it failed' : ''}
                  {o.pay !== undefined && (
                    <span className="font-normal text-ink-muted">· paid</span>
                  )}
                </>
              )}
            </button>
          ),
      )}
      {prices !== '' && <p className="basis-full text-caption text-ink-muted">{prices}</p>}
      {deciding && (
        <button
          type="button"
          aria-label="Keep this roll as it is"
          onClick={letGo}
          className="ml-auto inline-flex size-11 items-center justify-center rounded-full text-ink-muted hover:bg-surface-hover"
        >
          <X size={18} aria-hidden="true" />
        </button>
      )}
    </div>
  );

  // What each roll under the headline rolled and its total: the damage that
  // went with the attack, or every part of damage rolled alone, the weapon's
  // first. Each type rolls apart since the target resists each on its own, so
  // every part keeps its type and its number. Under an attack, damage in parts
  // heads its rows with what it comes to, as large as the attack's total.
  const rows = split ? [current, ...joined] : joined;
  const damageRows = rows.length > 0 && (
    <div className="mt-2 flex flex-col gap-1 border-line border-t pt-2 pl-14">
      {sum !== undefined && !split && (
        <div className="flex items-center justify-between gap-3">
          <span className="block min-w-0">
            <span className="flex items-baseline gap-1.5">
              <span className="min-w-0 truncate text-body-strong">
                {damageHeadline(sum.parts[0] ?? current)}
              </span>
              {sumCrit && flag('Critical', 'text-danger')}
            </span>
            <span className="block text-dice-small text-ink-muted">Before resistances</span>
          </span>
          <span
            key={sum.total}
            className={`shrink-0 text-stat tabular-nums motion-safe:animate-total-in ${ROLL_INK.damage}`}
          >
            {sum.total}
          </span>
        </div>
      )}
      {rows.map((d, i) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: the damage rolls' order is fixed once landed
          key={i}
          className="flex items-baseline justify-between gap-3"
        >
          <span className="min-w-0 break-words text-dice-small text-ink-muted tabular-nums">
            {d.label ?? d.expr}
            {d.meta?.critical === true && (sum === undefined || !allCrit) ? ', critical' : ''}:{' '}
            <RollDetail roll={d} />
            {/* What changed it once it landed (a Savage Attacker reroll). */}
            {d.meta?.cue !== undefined && (
              <span className="block text-caption text-guide">{d.meta.cue}</span>
            )}
          </span>
          <span
            className={`shrink-0 text-title-sheet tracking-[inherit] tabular-nums ${ROLL_INK[rollTone(d)]}`}
          >
            {d.total}
          </span>
        </div>
      ))}
    </div>
  );

  // A critical hit's rule (the Rules board, C's chip): what counted the damage,
  // opening the same sheet as Settings, for the open character or everyone.
  const critRule = opensTray ? critRuleOf([current, ...joined]) : undefined;
  // Their own only when it is a value the app reads (a stored one it does not
  // know counts nothing), and only for the character who rolled, when the roll says.
  const ownValue = sheetDoc?.tableRules?.critDamage;
  const ownCrit =
    ownValue !== undefined && Object.hasOwn(TABLE_RULE_DEFS.critDamage.values, ownValue);
  const rolledBy = [current, ...joined].find((r) => r.meta?.attack !== undefined)?.meta?.attack?.by;
  const ruleRow = critRule !== undefined &&
    onRule !== undefined &&
    sheetDoc !== null &&
    (rolledBy === undefined || rolledBy === sheetDoc.id) && (
      <div className="mt-2 flex flex-wrap items-center gap-1.5 border-line border-t pt-2">
        <button
          type="button"
          aria-haspopup="dialog"
          // The chip goes with its toast, so the sheet hands focus back to what
          // had it before: read on the press, or as focus arrives from the keys.
          onPointerDown={() => keepBefore(document.activeElement)}
          onFocus={(event) => keepBefore(event.relatedTarget)}
          onClick={() => {
            const back = returnTo.current ?? before.current;
            setVisible(null);
            setHovered(false);
            setFocused(false);
            onRule(ownCrit, back);
          }}
          className="inline-flex min-h-tap items-center gap-1.5 rounded-pill bg-surface-raised px-3 font-semibold text-label text-ink hover:bg-surface-hover"
        >
          <SlidersHorizontal size={14} aria-hidden="true" className="shrink-0 text-ink-muted" />
          {ownCrit
            ? sheetDoc.name.trim()
              ? `${sheetDoc.name.trim()}’s rule`
              : 'Their rule'
            : 'Rule'}
          : {TABLE_RULE_DEFS.critDamage.values[critRule].words}
          <span className="font-normal text-ink-muted">· Change</span>
        </button>
      </div>
    );

  // Keyed on the roll counter so a second roll while the first is still up
  // replays the animation instead of silently swapping the number. The dice
  // button marks itself `data-dice-dock` (DiceTray); its top is 128px up, and
  // the toast clears it by 8.
  const grouped = offerRow !== false || damageRows !== false || ruleRow !== false;
  const history = opensTray && (
    <button
      key={grouped ? undefined : seq}
      ref={grouped ? undefined : setToast}
      type="button"
      // Named as it is said, not by its brackets, and for where it leads.
      aria-label={`${toastAnnouncement(current, joined)}. Open roll history`}
      className={grouped ? `${ROW} w-full` : `${frame} ${ROW}`}
      {...(grouped ? {} : hold)}
      // A pressed button takes focus before its click, or never (Safari), so
      // what had it is read on the press; from the keyboard, as it arrives.
      onPointerDown={(event) => {
        if (!grouped) hold.onPointerDown(event);
        const el = document.activeElement;
        if (el instanceof HTMLElement && el !== document.body && !toast.current?.contains(el)) {
          before.current = el;
        }
      }}
      onFocus={(event) => {
        setFocused(true);
        if (
          event.relatedTarget instanceof HTMLElement &&
          !toast.current?.contains(event.relatedTarget)
        )
          before.current = event.relatedTarget;
      }}
      onBlur={grouped ? undefined : () => setFocused(false)}
      onClick={() => {
        diceTrayStore.getState().show('history', before.current);
        setVisible(null);
        setHovered(false);
        setFocused(false);
      }}
    >
      {body}
    </button>
  );
  if (!grouped) {
    if (history !== false) return history;
    return (
      <div key={seq} ref={setToast} className={`${frame} ${ROW}`} {...hold}>
        {body}
      </div>
    );
  }
  // Esc lets the dice go with the toast, and focus goes back where it was.
  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    const back = returnTo.current ?? before.current;
    setVisible(null);
    setHovered(false);
    setFocused(false);
    if (back?.isConnected === true) back.focus();
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of controls, not a fieldset of inputs
    <div
      key={seq}
      ref={setToast}
      role="group"
      aria-label="Roll result"
      className={frame}
      {...hold}
      onKeyDown={onKeyDown}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (
          !(event.relatedTarget instanceof Node) ||
          !event.currentTarget.contains(event.relatedTarget)
        )
          setFocused(false);
      }}
    >
      {history !== false ? history : <div className={ROW}>{body}</div>}
      {damageRows}
      {offerRow}
      {ruleRow}
    </div>
  );
}

/** A toast's top row: the tile, the words, the total. */
const ROW = 'flex items-center gap-3 text-left';

/**
 * One extra in the prompt: a die that rolls in (Bless), a one-use die
 * (Guidance, Bardic Inspiration), or something declared for the turn with no
 * die of its own (Reckless Attack). On, it keeps the heal green of a raised
 * number with a tick, so the mode's ink pill and Roll stay the loudest.
 *
 * A `context` one says how the attack is made (Off-hand, an opportunity
 * attack), which raises nothing: off, its own icon in muted ink; on, an ink
 * pill with a tick, as a picked segment is. The green chevrons are a buff's.
 */
function Extra({
  on,
  dice,
  bonus,
  source,
  when,
  holds,
  variant,
  icon,
  onClick,
}: {
  on: boolean;
  dice?: string;
  /** What it adds to the roll with no die of its own (flanking's +2). */
  bonus?: number | undefined;
  source: string;
  when: string;
  /**
   * Said to a screen reader after `when`: when it holds, for one the app cannot
   * see (flanking), or what a feature's own die pays.
   */
  holds?: string | undefined;
  variant?: 'context' | undefined;
  icon?: 'swords' | 'zap' | 'dices' | undefined;
  onClick: () => void;
}) {
  const context = variant === 'context';
  const Icon = icon === 'zap' ? Zap : icon === 'dices' ? Dices : Swords;
  const name =
    dice !== undefined
      ? `+${dieWord(dice)} ${source}`
      : bonus !== undefined && bonus !== 0
        ? `${signed(bonus)} ${source}`
        : source;
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={`${name}, ${when}${holds === undefined ? '' : `: ${holds}`}`}
      onClick={onClick}
      className={`inline-flex min-h-tap items-center gap-1 rounded-pill px-3 font-semibold text-label ${
        on
          ? context
            ? 'bg-ink text-bg'
            : 'bg-heal-soft text-ink ring-[1.5px] ring-heal ring-inset'
          : 'bg-surface-raised text-ink hover:bg-surface-hover'
      }`}
    >
      {on ? (
        <Check size={14} aria-hidden="true" className={`shrink-0 ${context ? '' : 'text-heal'}`} />
      ) : context ? (
        <Icon size={14} aria-hidden="true" className="shrink-0 text-ink-muted" />
      ) : (
        <ChevronsUp size={14} aria-hidden="true" className="shrink-0 text-heal" />
      )}
      {name}
      <span className={`font-normal ${on && context ? 'opacity-80' : 'text-ink-muted'}`}>
        · {when}
      </span>
    </button>
  );
}

/**
 * The prompt's header: a copy of the control that rolled, wearing what it
 * wears on the sheet (a condition's face, a buff's ring and lift; the rolls
 * canvas, Wear B). A mode that sets the conditions aside drains the face, as
 * Ignore once does. No control's look, and it is the d20 tile.
 */
function PromptHeader({ face, setAside }: { face: RollFace | undefined; setAside: boolean }) {
  if (face === undefined) {
    return (
      <span
        className={`flex size-11 shrink-0 items-center justify-center rounded-tile ${TONE.d20.tile}`}
      >
        <D20Icon size={24} strokeWidth={1.75} aria-hidden="true" />
      </span>
    );
  }
  // It may narrow in a row too tight for it (`PromptTop`), its words wrapping,
  // so it grows a line rather than run past the prompt. Dice with no space
  // ("1d12+10") break inside, as the last resort before running into Cancel.
  const chip =
    'inline-flex min-h-11 min-w-14 items-center justify-center rounded-chip text-center font-semibold text-dice tabular-nums wrap-anywhere';
  const cast = face.tone === 'cast';
  if (face.wear !== undefined) {
    return (
      <span className={`relative ${chip} ${cast ? 'ring ring-line-strong ring-inset' : ''}`}>
        <span aria-hidden="true" className="contents">
          <ChipFace
            wear={{ ...face.wear, ignored: face.wear.ignored || setAside }}
            rolls={0}
            showing={false}
            surface={cast ? 'cast' : 'chip'}
            tone={face.tone === 'cast' ? undefined : face.tone}
            lift={face.lift}
            down={face.down}
            wraps
          >
            {face.text}
          </ChipFace>
        </span>
      </span>
    );
  }
  return (
    <Lift on={face.lift === true} down={face.down === true} shrink className="rounded-chip">
      <span className={`${chip} px-2 ${FACE_TONE[face.tone ?? 'roll']}`} aria-hidden="true">
        {face.text}
      </span>
    </Lift>
  );
}

/**
 * A prompt's top row: the control that rolled (`PromptHeader`), the words for
 * what rolls, and Cancel. In a prompt under 15rem wide (text at about 110% or
 * more on a 320px phone, 130% on a 375px one) the words take a line of their
 * own under the chip and Cancel, the chip's words wrapping where it is still
 * too wide: side by side, the three left the words no width and pushed Cancel
 * past the prompt (WCAG 1.4.4 and 1.4.10). Wider, the words keep room for a
 * word a line, the chip narrowing first.
 */
function PromptTop({
  face,
  setAside,
  cancel,
  onCancel,
  children,
}: {
  face: RollFace | undefined;
  setAside: boolean;
  /** Cancel's accessible name. */
  cancel: string;
  onCancel: () => void;
  children: ReactNode;
}) {
  return (
    <div className="@container">
      <div className="flex items-center gap-3 text-left @max-[15rem]:grid @max-[15rem]:grid-cols-[minmax(0,1fr)_auto] @max-[15rem]:gap-y-1">
        <span className="flex @max-[15rem]:col-start-1 @max-[15rem]:row-start-1">
          <PromptHeader face={face} setAside={setAside} />
        </span>
        <span className="block min-w-20 flex-1 @max-[15rem]:col-span-2 @max-[15rem]:row-start-2 @max-[15rem]:min-w-0">
          {children}
        </span>
        <button
          type="button"
          aria-label={cancel}
          onClick={onCancel}
          className="-mt-1 -mr-2 inline-flex size-11 shrink-0 items-center justify-center self-start rounded-full text-ink-muted hover:bg-surface-hover @max-[15rem]:col-start-2 @max-[15rem]:row-start-1"
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

/** The header chip's plain colour, as the chip it copies has it. */
const FACE_TONE = {
  roll: 'bg-roll-soft text-roll',
  danger: 'bg-danger-soft text-danger',
  heal: 'bg-heal-soft text-heal',
  cast: 'text-ink ring ring-line-strong ring-inset',
} as const;

/**
 * The ways to cast a spell, as tiles by source (the rolls canvas, "Every way
 * to cast" A): each group under its heading, its tiles filling the row, each
 * its level over what is left or what it costs. One that cannot pay stays,
 * faint, so what is gone is said rather than hidden.
 */
function CastTiles({ held }: { held: HeldRoll }) {
  const groups = held.cast?.groups ?? [];
  if (groups.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      {groups.map((group) => (
        <div key={group.tiles[0]?.id ?? group.title} className="flex flex-col gap-1">
          <span className="px-0.5 font-semibold text-caption text-ink-muted">
            {group.title}
            {group.sub === undefined ? '' : <span className="font-normal"> · {group.sub}</span>}
          </span>
          {/* biome-ignore lint/a11y/useSemanticElements: a group of toggle buttons, not a fieldset of inputs */}
          <div role="group" aria-label={group.title} className="flex flex-wrap gap-1.5">
            {group.tiles.map((tile) => {
              const on = held.picked === tile.id;
              return (
                <button
                  key={tile.id}
                  type="button"
                  aria-pressed={on}
                  aria-disabled={!tile.ok}
                  aria-label={tile.aria}
                  onClick={() => pickHeldTile(tile.id)}
                  className={`flex min-h-tap min-w-14 flex-1 flex-col items-center justify-center rounded-control px-1.5 py-1 leading-tight ${
                    on
                      ? 'bg-ink text-bg'
                      : tile.ok
                        ? 'bg-surface-raised text-ink hover:bg-surface-hover'
                        : 'cursor-default text-ink-muted ring ring-line ring-inset'
                  }`}
                >
                  <span className="font-bold text-label">{tile.head}</span>
                  <span className={`text-caption ${on ? 'text-bg' : 'text-ink-muted'}`}>
                    {tile.sub}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * A prompt waiting while a modal sheet holds the page (the sheet hides the
 * page from assistive tech with `data-aria-hidden`, on the prompt itself or a
 * box around it): it steps out of sight,
 * since it sat dimmed beside the sheet, and comes back as the sheet closes.
 * Not one asked from inside a sheet (a rules text's d20 chip), which is the
 * sheet's own.
 */
const UNDER_A_SHEET = 'data-aria-hidden:opacity-0 [[data-aria-hidden]_&]:opacity-0';

function promptFrame(held: HeldRoll): string {
  return held.from?.closest('[role="dialog"]') != null ? FRAME : `${FRAME} ${UNDER_A_SHEET}`;
}

/**
 * Escape lets a waiting prompt go from anywhere on the page, as it does from
 * inside it, and focus goes back to the control that asked: focus that tabbed
 * out can still close it (the 2026-11-21 keyboard review). Not from a field,
 * whose Escape is its own, nor while a modal sheet holds the page, whose
 * Escape closes the sheet, nor once the control that asked has left the page
 * (a chip on another page), where Escape belongs to the page now shown.
 */
function useEscapeFromPage(box: RefObject<HTMLElement | null>, held: HeldRoll): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target !== null && box.current?.contains(target) === true) return;
      const own =
        'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="dialog"]';
      if (target?.closest(own)) return;
      if (box.current?.closest('[data-aria-hidden]') != null) return;
      const from = held.from;
      if (from?.isConnected !== true) return;
      cancelHeld(held.batchHits !== undefined);
      from.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [box, held]);
}

/**
 * The control that rolled stays in sight above the prompt, as it opens and as
 * it grows (`grows`: damage joining, an extra added). Near the foot of the page
 * there is no room to scroll it clear, so a spacer past the page's end lends
 * what it lacks, while a prompt is up.
 */
function useKeepInSight(
  held: HeldRoll,
  box: { current: HTMLDivElement | null },
  grows: number | string,
): void {
  const spacer = useRef<HTMLDivElement | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: as each prompt opens, and as it grows
  useLayoutEffect(() => {
    const from = held.from;
    const el = box.current;
    if (from?.isConnected !== true || el === null) return;
    // Where the prompt settles: its rise in (a transform) is not counted.
    const over = from.getBoundingClientRect().bottom - el.offsetTop;
    if (over <= 0) return;
    const page = document.scrollingElement;
    if (page !== null) {
      const short = over + 8 - (page.scrollHeight - window.innerHeight - window.scrollY);
      if (short > 0) {
        const s = spacer.current ?? document.createElement('div');
        s.setAttribute('aria-hidden', 'true');
        s.style.cssText = `position:absolute;left:0;width:1px;height:1px;pointer-events:none;top:${page.scrollHeight + short - 1}px`;
        if (!s.isConnected) document.body.appendChild(s);
        spacer.current = s;
      }
    }
    window.scrollBy?.({ top: over + 8 });
  }, [held.seq, grows]);
  useEffect(
    () => () => {
      spacer.current?.remove();
      spacer.current = null;
    },
    [],
  );
}

/**
 * The roll prompt (the rolls canvas, picked 2026-11-09): a d20 test waiting
 * before its d20 is rolled, in the toast's place above the thumb. The header
 * is the control that rolled; the mode is preset to what the sheet sets, with
 * why; the extras are the dice that roll in (on), the one-use dice that may
 * be added first (off), and what may be declared for the turn (off: Reckless
 * Attack, which moves the mode). One note sits by Roll: what a declaration
 * costs and what the roll spends, else what happens to the dice left, else
 * that the control tapped again rolls too.
 * Roll and Cancel, or Esc, send focus back to the control, when it was in here,
 * and the sheet scrolls that control clear of the prompt as it opens.
 *
 * A spell cast here ("Level at cast" A) shows its ways to cast as tiles by
 * source, and the note says what the tile picked spends. One with no d20
 * (Cure Wounds, Fireball, Bless) has no mode to pick: its header shows its dice
 * at the level picked, and its button says what it does (Heal, Roll, Cast).
 */
function RollPrompt({
  held,
  rollButton,
}: {
  held: HeldRoll;
  rollButton: { current: HTMLButtonElement | null };
}) {
  const box = useRef<HTMLDivElement | null>(null);
  const countId = useId();
  const dropUnnamed = useStore(rollOffersStore, (s) => s.before);
  const { ask, cast, picked } = held;
  const choice = {
    mode: held.mode,
    rollsIn: held.rollsIn,
    named: held.named,
    declared: held.declared,
    ...(held.foretold !== null ? { foretold: held.foretold } : {}),
  };
  const told = held.foretold === null ? undefined : ask?.foretold[held.foretold];
  const why = ask?.cueFor(held.mode, choice) ?? '';
  const setAside = ask !== null && held.mode !== ask.presetFor(choice) && ask.conditions;
  const once = ask?.once ?? [];
  const named = once.filter((_, i) => held.named[i] === true);
  const left = once.filter((_, i) => held.named[i] !== true);
  // Under the house rule an effect's die left is gone; a feature's own comes back.
  // A roll settled as it lands offers nothing after it, so every die left is gone.
  const gone =
    ask?.settled === true ? left : dropUnnamed ? left.filter((o) => o.pay === undefined) : [];
  // What declaring costs comes first: it lasts past this roll.
  // One that holds for this roll alone says, by its name, what it pays and
  // when it holds ("Flanking: only with an ally next to the target ...",
  // "Lucky: spends 1 Luck Points.").
  // A claim of the mode alone gives nothing with a foretold d20, so it is not paid.
  const costs = (ask?.thisTurn ?? [])
    .filter((t, i) => held.declared[i] === true && (told === undefined || !modeAlone(t)))
    .map((t) =>
      t.thisRoll === true
        ? `${t.source}: ${t.cost.charAt(0).toLowerCase()}${t.cost.slice(1)}.`
        : `${t.cost}.`,
    );
  // An effect's die spends the effect; a feature's own die says what it pays.
  const unpaid = named.filter((o) => o.pay === undefined);
  const spends = [
    told !== undefined ? `Uses ${told.source}'s ${told.v}.` : '',
    unpaid.length > 0 ? `Spends ${andWords(unpaid.map((o) => o.source))}.` : '',
    offerPrices(named),
  ]
    .filter((n) => n !== '')
    .join(' ');
  const leftNote =
    left.length === 0
      ? ''
      : gone.length === left.length
        ? 'Dice you leave are gone once the d20 shows.'
        : gone.length === 0
          ? 'Dice you leave come back after the roll.'
          : `Left, ${andWords(gone.map((o) => o.source))} ${gone.length === 1 ? 'is' : 'are'} gone once the d20 shows; the rest come back after the roll.`;
  // One note: what declaring costs and what the roll spends (the cast's
  // tile, then the dice added), else what happens to the dice left, else
  // that the control rolls too (or the ask's own line, when no control does).
  // A cast of several attack rolls (Scorching Ray): the tile pays for them all,
  // and Roll says this is the first.
  const several = ask !== null ? cast?.attackCount?.(picked) : undefined;
  // Attacks that may roll all at once: the switch, unless a claim makes this one alone.
  const max = batchMax(held);
  const offersBatch = ask !== null && max > 1 && !batchClaimed(held);
  // A volley that must roll first (Jim's Magic Missile): no switch, it always does.
  const forced = ask !== null && max > 1 && held.batch?.requireBatch === true;
  const n = batchSize(held);
  const unit = held.batch?.unit ?? several?.unit ?? 'attack';
  const blocked = held.batch?.blockedReason;
  const misfireNote = forced ? (held.batch?.allMissOnOne?.reason ?? '') : '';
  const castNote =
    cast === undefined
      ? ''
      : n > 1
        ? [cast.note(picked), `Pays once for all ${String(n)} ${unit}s.`]
            .filter((w) => w !== '')
            .join(' ')
        : several === undefined
          ? cast.note(picked)
          : [cast.note(picked), `Pays once for ${severalWords(several)}.`, blocked ?? '']
              .filter((w) => w !== '')
              .join(' ');
  const together = n > 1 ? `Rolls all ${String(n)} ${unit}s at once, then you pick the hits.` : '';
  const plainNote =
    cast !== undefined
      ? [
          ...costs,
          castNote,
          misfireNote,
          spends !== '' ? spends.replace(/^Spends/, 'Also spends') : leftNote,
        ]
          .filter((w) => w !== '')
          .join(' ')
      : costs.length > 0 || spends !== ''
        ? [...costs, spends, together].filter((w) => w !== '').join(' ')
        : n > 1
          ? [
              ask?.note === undefined ? '' : `${ask.note} Once for all ${String(n)} ${unit}s.`,
              together,
            ]
              .filter((w) => w !== '')
              .join(' ')
          : leftNote !== ''
            ? leftNote
            : (ask?.note ?? `Tap ${held.face?.text ?? 'it'} again to roll.`);
  const note = cast !== undefined || misfireNote === '' ? plainNote : `${plainNote} ${misfireNote}`;
  // A cast with no d20: its header chip shows the dice at the level picked,
  // and its button says what it does.
  const dice = cast?.dice(picked);
  const face =
    ask === null && held.face !== undefined
      ? { ...held.face, text: dice?.expr ?? held.face.text }
      : held.face;
  const line = cast?.line(picked);
  const verb = cast?.verb ?? 'Cast';
  const label = ask?.label ?? `${verb} ${cast?.spell ?? ''}`;
  const go =
    ask !== null
      ? {
          word:
            n > 1
              ? `Roll ${String(n)} ${unit}s`
              : several === undefined
                ? 'Roll'
                : `Roll 1 of ${several.upTo === true ? 'up to ' : ''}${String(several.count)}`,
          icon: D20Icon,
          tone: GO.roll,
        }
      : dice === undefined
        ? { word: verb, icon: Sparkles, tone: GO.roll }
        : dice.kind === 'heal'
          ? { word: 'Heal', icon: HeartPlus, tone: GO.heal }
          : { word: 'Roll', icon: dice.kind === 'damage' ? HeartCrack : D20Icon, tone: GO.roll };
  const GoIcon = go.icon;
  const leave = (act: () => void) => {
    const inside = box.current?.contains(document.activeElement) === true;
    const back = held.from;
    act();
    if (inside && back?.isConnected === true) back.focus();
  };
  useKeepInSight(held, box, held.damage.length);
  useEscapeFromPage(box, held);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of controls, not a fieldset of inputs
    <div
      key={held.seq}
      ref={box}
      role="group"
      aria-label={`${label}, choose and ${several === undefined && n === 1 ? go.word.toLowerCase() : 'roll'}`}
      className={`${promptFrame(held)} ${TONE.d20.edge} ${PROMPT_FITS} flex flex-col gap-2`}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        leave(cancelHeld);
      }}
    >
      <PromptTop
        face={face}
        setAside={setAside}
        cancel={ask === null ? `Cancel this ${verb.toLowerCase()}` : 'Cancel this roll'}
        onCancel={() => leave(cancelHeld)}
      >
        {/* Whole, unlike a result's: nothing here competes with it. */}
        <span className="block break-words text-body-strong">{label}</span>
        <span className="block text-dice-small text-ink-muted tabular-nums">
          {ask === null
            ? (line ?? '')
            : `${ask.formula(choice)}${line === undefined ? '' : `, ${line}`}`}
        </span>
      </PromptTop>
      <CastTiles held={held} />
      {/* A weapon with more than one way to attack: the grip, or a throw. */}
      {ask !== null && held.weapon !== undefined && held.weapon.options.length > 1 && (
        <SegmentedControl
          label="Weapon mode"
          options={held.weapon.options}
          value={held.weapon.mode}
          onChange={setHeldWeaponMode}
          block
        />
      )}
      {/* A foretold d20 is not rolled: there is no mode to pick. */}
      {ask !== null && told === undefined && (
        <SegmentedControl
          label="Roll mode"
          options={ROLL_MODES}
          value={held.mode}
          onChange={setHeldMode}
          block
        />
      )}
      {why !== '' && <p className="text-caption text-guide">{why}</p>}
      {ask !== null &&
        (ask.foretold.length > 0 ||
          ask.rollsIn.length > 0 ||
          ask.once.length > 0 ||
          ask.thisTurn.length > 0) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {ask.foretold.map((f, i) => (
              <Extra
                // biome-ignore lint/suspicious/noArrayIndexKey: an extra's place is its identity in this roll
                key={`told${i}`}
                on={held.foretold === i}
                source={`${f.source} ${f.v}`}
                when="foretold"
                holds={`${f.v} in place of the d20`}
                onClick={() => foretellHeld(i)}
              />
            ))}
            {ask.rollsIn.map((d, i) => (
              <Extra
                // biome-ignore lint/suspicious/noArrayIndexKey: an extra's place is its identity in this roll
                key={`in${i}`}
                on={held.rollsIn[i] === true}
                dice={d.dice}
                source={d.source}
                when="rolls in"
                onClick={() => toggleHeldRollIn(i)}
              />
            ))}
            {ask.once.map((o, i) => (
              <Extra
                // biome-ignore lint/suspicious/noArrayIndexKey: an extra's place is its identity in this roll
                key={`once${i}`}
                on={held.named[i] === true}
                dice={o.dice}
                source={o.source}
                // A feature's own die is paid for: what it pays is said to a screen reader.
                when={o.pay !== undefined ? 'paid' : 'once'}
                holds={o.pay !== undefined ? offerPrices([o]) : undefined}
                onClick={() => nameHeldDie(i)}
              />
            ))}
            {ask.thisTurn.map((t, i) =>
              // With a foretold d20 there is no mode for a claim of it alone to give.
              told !== undefined && modeAlone(t) ? null : (
                <Extra
                  // biome-ignore lint/suspicious/noArrayIndexKey: an extra's place is its identity in this roll
                  key={`turn${i}`}
                  on={held.declared[i] === true}
                  bonus={t.bonus}
                  source={t.source}
                  // Flanking holds for this roll alone, when an ally stands across.
                  when={t.tag ?? (t.thisRoll === true ? 'this roll' : 'this turn')}
                  holds={t.thisRoll === true ? t.cost : undefined}
                  variant={t.variant}
                  icon={t.icon}
                  onClick={() => declareHeld(i)}
                />
              ),
            )}
          </div>
        )}
      {offersBatch && !forced && (
        <div className="flex flex-wrap items-center gap-1.5">
          <Extra
            on={held.batchOn === true}
            source="Roll all at once"
            when={`${held.batch?.upTo === true ? 'up to ' : ''}${String(max)} ${unit}s`}
            variant="context"
            icon="dices"
            onClick={() => setHeldBatch(held.batchOn !== true)}
          />
        </div>
      )}
      {(offersBatch || forced) && held.batchOn === true && held.batch?.upTo === true && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="min-w-0 flex-1 basis-32 text-label text-ink" id={countId}>
            {`${unit.charAt(0).toUpperCase()}${unit.slice(1)}s`} (up to {max})
          </span>
          {/* biome-ignore lint/a11y/useSemanticElements: a stepper's buttons and its count, not a fieldset */}
          <div role="group" aria-labelledby={countId} className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label={`Fewer ${unit}s`}
              disabled={n <= 1}
              onClick={() => stepHeldBatch(-1)}
              className="inline-flex size-11 items-center justify-center rounded-full font-bold text-ink text-title-sheet tracking-[inherit] ring ring-line-strong ring-inset hover:bg-surface-hover unavailable:cursor-default unavailable:bg-surface-raised unavailable:text-ink-faint unavailable:ring-0"
            >
              {'\u2212'}
            </button>
            <span
              className="min-w-8 text-center text-title-sheet tracking-[inherit] tabular-nums"
              aria-live="polite"
            >
              {n}
            </span>
            <button
              type="button"
              aria-label={`More ${unit}s`}
              disabled={n >= max}
              onClick={() => stepHeldBatch(1)}
              className="inline-flex size-11 items-center justify-center rounded-full font-bold text-ink text-title-sheet tracking-[inherit] ring ring-line-strong ring-inset hover:bg-surface-hover unavailable:cursor-default unavailable:bg-surface-raised unavailable:text-ink-faint unavailable:ring-0"
            >
              +
            </button>
          </div>
        </div>
      )}
      {held.damage.length > 0 && (
        <p className="text-dice-small text-ink-muted">
          {held.damage.length === 1
            ? 'Damage rolls with the attack'
            : `${held.damage.length} damage rolls go with the attack`}
        </p>
      )}
      {held.queued !== undefined && (
        <p className="text-dice-small text-ink-muted">Damage asks once the attack hits</p>
      )}
      {/* "Roll 1 of 3" is longer: at 320px with text at 200% it takes a line
          of its own rather than crush the note. */}
      <div
        className={`flex items-center gap-3 border-line border-t pt-2 ${several === undefined && n === 1 ? '' : 'flex-wrap'}`}
      >
        <p
          className={`min-w-0 flex-1 text-caption text-ink-muted ${several === undefined && n === 1 ? '' : 'basis-40'}`}
        >
          {note}
        </p>
        <button
          ref={rollButton}
          type="button"
          onClick={() => leave(rollHeld)}
          className={`inline-flex min-h-tap items-center gap-1.5 rounded-pill px-5 font-bold text-label ${several === undefined && n === 1 ? 'shrink-0 whitespace-nowrap' : 'ml-auto max-w-full'} ${go.tone}`}
        >
          <GoIcon size={16} aria-hidden="true" />
          {go.word}
        </button>
      </div>
    </div>
  );
}

/** "all 3 rays", "up to 5 targets". */
function severalWords(n: AttackCount): string {
  const units = `${String(n.count)} ${n.unit}s`;
  return n.upTo === true ? `up to ${units}` : `all ${units}`;
}

/** The prompt's main button: the roll blue, or the heal green for a spell that heals. */
const GO = {
  roll: 'bg-brand text-on-brand hover:bg-brand-hover',
  heal: 'bg-heal text-on-brand hover:brightness-112',
} as const;

/** Can this be rolled? Read, never rolled: a die rolled here would be one the toast never shows. */
function rollable(expr: string): boolean {
  if (expr === '') return false;
  try {
    parseDice(expr);
    return true;
  } catch {
    return false;
  }
}

/**
 * One extra in the damage prompt: a rider that rolls in, something to add,
 * or what the player put on the weapon, which can come off it for good.
 */
function DamageExtraChip({
  extra,
  dice,
  on,
  onClick,
  onRemove,
}: {
  extra: DamageExtra;
  /** Its dice as this roll makes them: twice on a crit, a slot's at the tile picked. */
  dice: string | undefined;
  on: boolean;
  onClick: () => void;
  onRemove: (() => void) | undefined;
}) {
  const type = extra.damageType === undefined ? '' : ` ${extra.damageType}`;
  const name = dice === undefined ? extra.source : `+${dieWord(dice)}${type} ${extra.source}`;
  const tag = extra.usedThisTurn === true ? `${extra.tag}, used this turn` : extra.tag;
  return (
    <span className="inline-flex items-center">
      <button
        type="button"
        aria-pressed={on}
        aria-label={`${name}, ${tag}${extra.note === undefined ? '' : `: ${extra.note}`}`}
        onClick={onClick}
        className={`inline-flex min-h-tap items-center gap-1 rounded-pill px-3 font-semibold text-label ${
          on
            ? 'bg-heal-soft text-ink ring-[1.5px] ring-heal ring-inset'
            : 'bg-surface-raised text-ink hover:bg-surface-hover'
        } ${onRemove === undefined ? '' : 'rounded-r-none'}`}
      >
        {on ? (
          <Check size={14} aria-hidden="true" className="shrink-0 text-heal" />
        ) : (
          <ChevronsUp size={14} aria-hidden="true" className="shrink-0 text-heal" />
        )}
        {name}
        <span className="font-normal text-ink-muted">· {tag}</span>
      </button>
      {onRemove !== undefined && (
        <button
          type="button"
          aria-label={`Take ${extra.source} off`}
          onClick={onRemove}
          className="inline-flex min-h-tap items-center rounded-r-full bg-surface-raised px-2 text-ink-muted hover:bg-surface-hover"
        >
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </span>
  );
}

/**
 * What the player adds to a damage roll by hand (a coated blade, a special
 * arrow): its name, dice and type, whether it is gone after the next hit or
 * stays on the weapon, and whether a crit doubles its dice.
 */
function AddDamageForm({
  keeps,
  onAdd,
  onCancel,
}: {
  keeps: boolean;
  onAdd: (own: OwnDamage) => void;
  onCancel: () => void;
}) {
  const [source, setSource] = useState('');
  const [dice, setDice] = useState('');
  const [type, setType] = useState('');
  const [lasts, setLasts] = useState<'once' | 'kept'>('once');
  const [crit, setCrit] = useState(true);
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);
  const typeId = useId();
  const diceOk = rollable(dice.trim());
  const nameOk = source.trim() !== '';
  const add = () => {
    setTried(true);
    if (!diceOk || !nameOk) return;
    onAdd({
      source: source.trim(),
      dice: dice.trim(),
      ...(type === '' ? {} : { damageType: type }),
      once: !keeps || lasts === 'once',
      crit,
      ...(note.trim() === '' ? {} : { note: note.trim() }),
    });
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of fields inside the prompt's group, not a form to submit
    <div
      role="group"
      aria-label="Add damage"
      className="flex flex-col gap-2 rounded-control bg-surface-raised/50 p-2"
      onKeyDown={(event) => {
        if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
          event.preventDefault();
          add();
        }
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        <TextField
          label="Name"
          placeholder="For example, Basic Poison"
          value={source}
          onChange={(event) => setSource(event.target.value)}
          error={tried && !nameOk ? 'Name what adds it' : undefined}
        />
        <TextField
          label="Dice"
          placeholder="For example, 1d4"
          value={dice}
          onChange={(event) => setDice(event.target.value)}
          error={tried && !diceOk ? 'Dice like 1d4 or 2d6+1' : undefined}
          inputMode="text"
          autoCapitalize="off"
          autoCorrect="off"
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={typeId} className="text-label text-ink-muted">
          Damage type
        </label>
        <select
          id={typeId}
          value={type}
          onChange={(event) => setType(event.target.value)}
          className={fieldClass}
        >
          <option value="">The weapon's own</option>
          {DAMAGE_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>
      <TextField
        label="Note (optional)"
        placeholder="For example, DC 10 CON save or poisoned"
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
      {keeps && (
        <SegmentedControl
          label="How long it stays on the weapon"
          options={[
            { value: 'once', label: 'Next hit' },
            { value: 'kept', label: 'Every hit' },
          ]}
          value={lasts}
          onChange={setLasts}
          block
        />
      )}
      <label className="flex min-h-tap items-center gap-2 text-label text-ink">
        <input
          type="checkbox"
          checked={crit}
          onChange={(event) => setCrit(event.target.checked)}
          className="size-5 shrink-0 accent-ink"
        />
        Its dice double on a critical hit
      </label>
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex min-h-tap items-center rounded-pill px-4 font-semibold text-ink-muted text-label hover:bg-surface-hover"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={add}
          className="inline-flex min-h-tap items-center rounded-pill bg-ink px-4 font-semibold text-bg text-label"
        >
          Add
        </button>
      </div>
    </div>
  );
}

/**
 * The damage prompt: a weapon's damage asked before it is rolled, in the
 * toast's place, as the roll prompt asks a d20 test. The header is the chip
 * that rolled, the lines say what rolls (twice on a crit) and what the
 * modifiers are, and the extras are the riders that roll in (on), what the
 * character may add (off: Sneak Attack, Divine Smite with its slot tiles,
 * Bardic Inspiration), and what the player put on the weapon (on, and
 * removable). Add damage puts on something new: a coating, a special arrow.
 * One note sits by Roll: what it spends, else that the chip rolls too.
 */
function DamagePrompt({
  held,
  hit,
  rollButton,
}: {
  held: HeldRoll;
  hit: DamageAsk;
  rollButton: { current: HTMLButtonElement | null };
}) {
  const box = useRef<HTMLDivElement | null>(null);
  const [adding, setAdding] = useState(false);
  const { cast, picked } = held;
  useKeepInSight(held, box, `${hit.extras.length}:${adding ? 1 : 0}`);
  useEscapeFromPage(box, held);
  const on = (i: number) => held.hitOn[i] === true;
  const twice = (x: DamageExtra) => hit.crit && x.noCrit !== true;
  /** An extra's dice as this roll makes them. */
  const diceOf = (x: DamageExtra) => {
    if (x.best === true) return undefined;
    if (x.slot !== undefined) {
      const d = (cast?.dice(picked, x.diceLabel) ?? cast?.dice(picked))?.expr;
      return d === undefined ? undefined : hit.crit ? critDice(d) : d;
    }
    return twice(x) ? critDice(x.dice) : x.dice;
  };
  const type = hit.damageType === undefined ? '' : ` ${hit.damageType}`;
  // An extra riding on another (Divine Smite's d8 against a Fiend) shows and rolls only with it.
  const shown = (x: DamageExtra) =>
    x.needs === undefined || hit.extras.some((y, j) => y.key === x.needs && on(j));
  const folded = hit.extras
    .filter(
      (x, i) => on(i) && shown(x) && x.folds === true && x.slot === undefined && x.best !== true,
    )
    .map((x) => ` + ${dieWord(diceOf(x) ?? x.dice)} ${x.source}`);
  const crits =
    hit.crit && hit.critDice !== undefined
      ? [` + ${dieWord(hit.critDice.dice)} ${hit.critDice.source}`]
      : [];
  // A batch's hits each roll it, a crit's twice.
  const hits = held.batchHits;
  const critHits = hits?.filter((h) => h.crit).length ?? 0;
  const own = hit.crit ? (hit.critExpr ?? critDice(hit.expr)) : hit.expr;
  const formula = `${own}${type}${[...folded, ...crits].join('')}${hits === undefined ? '' : `, ${String(hits.length)} ${hits.length === 1 ? 'hit' : 'hits'}`}`;
  const apart = hit.extras.flatMap((x, i) => {
    if (!on(i) || !shown(x) || x.best === true || (x.folds === true && x.slot === undefined))
      return [];
    const d = diceOf(x);
    const t = x.damageType === undefined ? '' : ` ${x.damageType}`;
    return [d === undefined ? x.source : `${dieWord(d)}${t} ${x.source}`];
  });
  // What it spends and what holds: an add's use and its when, a slot, a coating that comes off.
  const adds = hit.extras.filter(
    (x, i) => on(i) && shown(x) && x.kind === 'add' && x.slot === undefined,
  );
  const slotOn = hit.extras.some((x, i) => on(i) && x.slot !== undefined);
  const comesOff = hit.extras.filter((x, i) => on(i) && x.kind === 'own' && x.tag === 'next hit');
  const notes = hit.extras.flatMap((x, i) => {
    if (!on(i) || !shown(x)) return [];
    const said = [
      x.note === undefined ? '' : `${x.source}: ${x.note}.`,
      x.usedThisTurn === true ? `${x.source} was used this turn already.` : '',
    ];
    return said.filter((n) => n !== '');
  });
  const spends = [
    slotOn && cast !== undefined ? cast.note(picked) : '',
    adds.length > 0 ? `Adds ${andWords(adds.map((x) => x.source))}.` : '',
    comesOff.length > 0
      ? `${andWords(comesOff.map((x) => x.source))} ${comesOff.length === 1 ? 'comes' : 'come'} off after this hit.`
      : '',
  ]
    .filter((n) => n !== '')
    .join(' ');
  const { weapon } = hit;
  // A weapon's mode changes its dice: the header shows the dice it rolls now.
  const face =
    held.face === undefined
      ? { text: hit.expr, tone: 'danger' as const }
      : weapon === undefined
        ? held.face
        : { ...held.face, text: hit.expr };
  const offHandHere = weapon?.offHandIn?.(weapon.mode) === true;
  // Only a damage chip that opened it rolls it when tapped again; a hit's offer has none.
  const note =
    spends !== ''
      ? spends
      : held.face === undefined
        ? 'Choose what to add, then Roll.'
        : `Tap ${held.face.text} again to roll.`;
  const leave = (act: () => void) => {
    const inside = box.current?.contains(document.activeElement) === true;
    const back = held.from;
    act();
    if (inside && back?.isConnected === true) back.focus();
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of controls, not a fieldset of inputs
    <div
      key={held.seq}
      ref={box}
      role="group"
      aria-label={`${hit.label}, choose and roll`}
      className={`${promptFrame(held)} ${hit.crit ? TONE.crit.edge : TONE.damage.edge} ${PROMPT_FITS} flex flex-col gap-2`}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        leave(() => cancelHeld(held.batchHits !== undefined));
      }}
    >
      <PromptTop
        face={face}
        setAside={false}
        cancel="Cancel this roll"
        onCancel={() => leave(() => cancelHeld(held.batchHits !== undefined))}
      >
        <span className="block break-words text-body-strong">{hit.label}</span>
        <span className="block text-dice-small text-ink-muted tabular-nums">{formula}</span>
        {hit.parts !== '' && <span className="block text-caption text-ink-muted">{hit.parts}</span>}
        {apart.length > 0 && (
          <span className="block text-dice-small text-ink-muted tabular-nums">
            Then {apart.join(', ')}
          </span>
        )}
      </PromptTop>
      {weapon !== undefined && weapon.options.length > 1 && (
        <SegmentedControl
          label="Weapon mode"
          options={weapon.options}
          value={weapon.mode}
          onChange={setHeldDamageMode}
          block
        />
      )}
      {weapon !== undefined && offHandHere && (
        <div className="flex flex-wrap items-center gap-1.5">
          <Extra
            on={weapon.offHand}
            source="Off-hand"
            when={weapon.offHandTag ?? 'bonus action'}
            variant="context"
            icon="swords"
            onClick={toggleHeldOffHand}
          />
        </div>
      )}
      {hits !== undefined && critHits > 0 && (
        <p className="text-caption text-guide">
          {`${String(critHits)} critical: ${
            hit.critExpr !== undefined
              ? `${critHits === 1 ? 'it rolls' : 'each rolls'} ${hit.critExpr} instead of doubling`
              : `${critHits === 1 ? 'its' : 'their'} damage dice roll twice`
          }, and what goes once a turn goes on the first critical hit`}
        </p>
      )}
      {(hit.after !== undefined || hit.crit) && (
        <p className="text-caption text-guide">
          {[
            hit.after,
            !hit.crit
              ? ''
              : hit.critExpr !== undefined
                ? `Critical hit: rolls ${hit.critExpr} instead of doubling`
                : 'Critical hit: every damage die rolls twice, the modifiers once',
          ]
            .filter((w) => w !== undefined && w !== '')
            .join(' · ')}
        </p>
      )}
      {hit.extras.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {hit.extras.map((x, i) =>
            !shown(x) ? null : (
              <DamageExtraChip
                key={x.key}
                extra={x}
                dice={diceOf(x)}
                on={on(i)}
                onClick={() => toggleHeldExtra(i)}
                onRemove={x.remove === undefined ? undefined : () => removeHeldExtra(i)}
              />
            ),
          )}
        </div>
      )}
      {slotOn && <CastTiles held={held} />}
      {notes.length > 0 && <p className="text-caption text-ink-muted">{notes.join(' ')}</p>}
      {hit.addOwn !== undefined &&
        (adding ? (
          <AddDamageForm
            keeps={hit.keeps === true}
            onAdd={(own) => {
              addHeldDamage(own);
              setAdding(false);
              rollButton.current?.focus();
            }}
            onCancel={() => setAdding(false)}
          />
        ) : (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="inline-flex min-h-tap items-center gap-1.5 self-start rounded-pill px-3 font-semibold text-ink text-label ring ring-line-strong ring-inset hover:bg-surface-hover"
          >
            <Plus size={14} aria-hidden="true" className="shrink-0" />
            Add damage
          </button>
        ))}
      <div className="flex items-center gap-3 border-line border-t pt-2">
        <p className="min-w-0 flex-1 text-caption text-ink-muted">{note}</p>
        <button
          ref={rollButton}
          type="button"
          onClick={() => leave(hits === undefined ? rollHeld : rollHeldBatchDamage)}
          className={`inline-flex min-h-tap shrink-0 items-center gap-1.5 whitespace-nowrap rounded-pill px-5 font-bold text-label ${GO.roll}`}
        >
          <HeartCrack size={16} aria-hidden="true" />
          Roll
        </button>
      </div>
    </div>
  );
}
