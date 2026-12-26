import {
  ArrowLeft,
  Check,
  ChevronRight,
  ChevronsUp,
  Dices,
  HeartCrack,
  HeartPlus,
  type LucideProps,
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
import { getTableCrit, roll } from '@/dice/roll';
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
import { DEFAULT_ROLL_TOAST_SECONDS, useRollToastDismiss } from '@/lib/rollToastDismissPref';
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
  setHeldDamagePick,
  setHeldMode,
  setHeldWeaponMode,
  toggleHeldExtra,
  toggleHeldOffHand,
  toggleHeldRollIn,
} from '@/stores/heldRoll';
import { rollLogStore, useRollLog } from '@/stores/rollLog';
import { rollOffersStore } from '@/stores/rollOffers';
import { rollToastUiStore } from '@/stores/rollToastUi';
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
import { OUTLINE, PRIMARY, PRIMARY_SHAPE, type ToastAccent, ToastShell } from './ToastShell';
import { EDGE, PROMPT_FITS, useDismissTimer, usePrimaryArming, useToastHold } from './toastFrame';

/**
 * The toast's edge, its top bar and its tile. A plain result has the toast's
 * hairline; a nat 20 or nat 1 a 2px edge in its colour instead, with the top
 * bar to match.
 */
const TONE: Record<RollTone, { edge: string; accent: ToastAccent; tile: string }> = {
  d20: { edge: EDGE, accent: 'roll', tile: 'bg-roll-soft text-roll' },
  dice: { edge: EDGE, accent: 'roll', tile: 'bg-roll-soft text-roll' },
  damage: { edge: EDGE, accent: 'danger', tile: 'bg-danger-soft text-danger' },
  heal: { edge: EDGE, accent: 'heal', tile: 'bg-heal-soft text-heal' },
  crit: { edge: 'ring-strong ring-heal', accent: 'heal', tile: 'bg-heal-soft text-heal' },
  fumble: { edge: 'ring-strong ring-danger', accent: 'danger', tile: 'bg-danger-soft text-danger' },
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

/**
 * How long a finished roll stays up by default (DS-001 RollToast), unless
 * hovered or focused: Settings' "Auto-dismiss roll results" may make it
 * longer, shorter or never. Offers still to decide never time out.
 */
export const ROLL_TOAST_MS = DEFAULT_ROLL_TOAST_SECONDS * 1000;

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
 * It stays as long as Settings says (six seconds unless changed, or until
 * closed), a bar running down the time, and waits while a mouse rests on it
 * or it has focus, so a slow reader can finish it (WCAG 2.2.1). On the
 * sheet's pages its header is a button that opens the dice tray's history,
 * once nothing is left to decide.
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
 * again it comes off and its use comes back. The dice wait for the player,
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
  const choice = useRollToastDismiss();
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
  // No longer waiting: the hit points changed.
  const [settled, setSettled] = useState(false);
  const expired = useStore(rollOffersStore, (s) => s.expired);
  const expiredAt = useRef(expired);
  // The sheet closed, or another character opened: the toast goes unseen.
  const dismissed = useStore(rollToastUiStore, (s) => s.dismissed);
  const dismissedAt = useRef(dismissed);
  // A keyboard roll with dice on offer: focus goes to the first, and back on Esc.
  const firstOffer = useRef<HTMLButtonElement | null>(null);
  const focusOffer = useRef(false);
  const returnTo = useRef<HTMLElement | null>(null);
  // The roll last shown, so only a new roll shows (and is said), and never
  // one made before this mounted (or, loaded late, before the shell did).
  const shown = useRef(since ?? seq);
  const toast = useRef<HTMLDivElement | null>(null);
  const hold = useToastHold(toast);
  const { release, reset } = hold;
  // What had focus before the toast was pressed, for the tray to return to.
  const before = useRef<HTMLElement | null>(null);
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
    reset();
    before.current = null;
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
  }, [seq, reset]);

  // A roll starts waiting: the last toast gives way to it, focus goes to Roll.
  useEffect(() => {
    if (heldSeq === undefined) return;
    // A prompt lets the batch go, but for the damage of its hits.
    if (heldRollStore.getState().held?.batchHits === undefined)
      heldRollStore.setState({ batch: null });
    setVisible(null);
    setJoined([]);
    release();
  }, [heldSeq, release]);
  const batchSeq = batch?.seq;
  // A Quick Roll batch skips the prompt in one tick, so `heldSeq` never moves:
  // drop any earlier toast here too so closing the batch never brings it back.
  useEffect(() => {
    if (batchSeq === undefined) return;
    setVisible(null);
    setJoined([]);
    release();
  }, [batchSeq, release]);
  useLayoutEffect(() => {
    if (heldSeq !== undefined) rollButton.current?.focus();
  }, [heldSeq]);

  // The hit points changed: the offers stop waiting, and the toast becomes a
  // finished result, to hide on its timer. The offers take the focus and
  // pointer in them with them, and an element removed while React commits
  // sends no blur or leave: so the hold lets go here (the timer holds again
  // for a mouse still resting on it), and focus goes back where the roll came
  // from.
  const settle = useCallback(() => {
    const inside = toast.current?.contains(document.activeElement) === true;
    setSettled(true);
    release();
    const back = returnTo.current ?? before.current;
    if (inside && back?.isConnected === true) back.focus();
  }, [release]);
  useEffect(() => {
    if (expired !== expiredAt.current) settle();
  }, [expired, settle]);

  // The x, or Esc: the toast goes now, offers and all, and focus goes back.
  const close = useCallback(() => {
    const inside = toast.current?.contains(document.activeElement) === true;
    const back = returnTo.current ?? before.current;
    setVisible(null);
    release();
    if (inside && back?.isConnected === true) back.focus();
  }, [release]);

  useEffect(() => {
    if (dismissed === dismissedAt.current) return;
    dismissedAt.current = dismissed;
    setVisible(null);
    setJoined([]);
    release();
  }, [dismissed, release]);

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
  // A hit's damage, offered until it is rolled or the hit points change.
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
  // Undecided, it waits for the player; finished, it hides as Settings says.
  const timer = useDismissTimer(
    visible !== null && waiting === null && batch === null && !deciding,
    choice,
    hold,
    () => setVisible(null),
    visible,
  );
  const arm = usePrimaryArming(
    `${String(seq)}:${damageOffer !== null ? 'damage' : nextOffer !== null ? 'next' : ''}`,
  );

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

  // The header: the tile, the words and the total. Spans, shown as blocks,
  // since the header may be a button.
  const headline = (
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
          {critWithoutNatural20(current) && flag('Critical hit', 'text-heal')}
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

  /** Rolls the hit's damage, or opens its prompt; focus goes back where the roll came from. */
  const goDamage = () => {
    if (damageOffer === null) return;
    // The button goes with the toast it was in: focus goes back where the
    // roll came from, as the x sends it.
    const inside = toast.current?.contains(document.activeElement) === true;
    const back = damageOffer.from ?? returnTo.current ?? before.current;
    followUpStore.setState({ offer: null });
    damageOffer.go();
    if (inside && back?.isConnected === true && heldRollStore.getState().held === null)
      back.focus();
  };
  /** Opens the next attack's prompt. */
  const goNext = () => {
    if (nextOffer === null) return;
    const inside = toast.current?.contains(document.activeElement) === true;
    const back = nextOffer.from ?? returnTo.current ?? before.current;
    followUpStore.setState({ next: null });
    nextOffer.go();
    if (inside && back?.isConnected === true && heldRollStore.getState().held === null)
      back.focus();
  };

  // The dice an effect offers, after the roll: tap to add, tap again to take
  // off. Then the weapon's dice to reroll, and the rerolls.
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
  // Which control takes focus first, for a roll made from the keyboard.
  const focusFirst =
    firstOpen >= 0
      ? 'offer'
      : damageOffer !== null
        ? 'damage'
        : damageReroll !== null
          ? 'weapon'
          : nextOffer !== null
            ? 'next'
            : 'reroll';
  const offerRow = (firstOpen >= 0 || damageReroll !== null || firstReroll >= 0) && (
    <div className="flex flex-wrap items-center gap-1.5">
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
                <Check size={14} aria-hidden="true" className="shrink-0" />+{r.value} {o.source}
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
      {damageReroll !== null && (
        <button
          ref={focusFirst === 'weapon' ? firstOffer : undefined}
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
      {rerolls.map(
        (o, i) =>
          shownReroll[i] && (
            <button
              // biome-ignore lint/suspicious/noArrayIndexKey: a reroll's place is its identity in this roll
              key={i}
              ref={i === firstReroll && focusFirst === 'reroll' ? firstOffer : undefined}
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
    </div>
  );
  // The hit's crit rule, stated beside the damage offer so players know what
  // will happen when they press Damage. Matches the active table crit rule.
  const activeCritRule = getTableCrit();
  const critNote = damageOffer !== null && crits && damageOffer.critExpr === undefined && (
    <p className="text-caption text-guide">
      {activeCritRule === 'doubleDice'
        ? 'Doubled for the crit: every damage die rolls twice, the modifiers once.'
        : `Critical damage: ${TABLE_RULE_DEFS.critDamage.values[activeCritRule].words}.`}
    </p>
  );

  // What each roll under the headline rolled and its total: the damage that
  // went with the attack, or every part of damage rolled alone, the weapon's
  // first. Each type rolls apart since the target resists each on its own, so
  // every part keeps its type and its number. Under an attack, damage in parts
  // heads its rows with what it comes to, as large as the attack's total. One
  // grid, so every total stands in the header total's column, the x's width
  // kept clear beside them.
  const rows = split ? [current, ...joined] : joined;
  const damageRows = rows.length > 0 && (
    <div className="grid grid-cols-[minmax(0,1fr)_auto_44px] items-baseline gap-x-3 gap-y-1 pl-14">
      {sum !== undefined && !split && (
        <>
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
            className={`text-right text-stat tabular-nums motion-safe:animate-total-in ${ROLL_INK.damage}`}
          >
            {sum.total}
          </span>
          <span />
        </>
      )}
      {rows.map((d, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the damage rolls' order is fixed once landed
        <div key={i} className="contents">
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
            className={`text-right text-title-sheet tracking-[inherit] tabular-nums ${ROLL_INK[rollTone(d)]}`}
          >
            {d.total}
          </span>
          <span />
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
      <div className="flex flex-wrap items-center gap-1.5">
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
            release();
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

  // The header opens the roll history, once nothing is left to decide: a tap
  // near the total must never drop an offer still waiting.
  const header =
    opensTray && !deciding ? (
      <button
        type="button"
        // Named as it is said, not by its brackets, and for where it leads.
        aria-label={`${toastAnnouncement(current, joined)}. Open roll history`}
        className={`${ROW} w-full rounded-control`}
        // A pressed button takes focus before its click, or never (Safari), so
        // what had it is read on the press; from the keyboard, as it arrives.
        onPointerDown={() => keepBefore(document.activeElement)}
        onFocus={(event) => keepBefore(event.relatedTarget)}
        onClick={() => {
          diceTrayStore.getState().show('history', before.current);
          setVisible(null);
          release();
        }}
      >
        {headline}
      </button>
    ) : (
      <div className={ROW}>{headline}</div>
    );
  // The forward step, bottom-right: the hit's damage, else the next attack.
  // Beside the damage, the next attack waits on the left, quieter.
  const footer = (damageOffer !== null || nextOffer !== null) && (
    <>
      {damageOffer !== null && nextOffer !== null && (
        <button
          ref={focusFirst === 'next' ? firstOffer : undefined}
          type="button"
          onClick={goNext}
          className={OUTLINE}
        >
          <D20Icon size={16} aria-hidden="true" className="shrink-0" />
          {nextOffer.label ?? 'Next attack'}
          <span className="font-normal">· {nextOffer.words}</span>
        </button>
      )}
      {damageOffer !== null ? (
        <button
          ref={focusFirst === 'damage' ? firstOffer : undefined}
          type="button"
          {...arm(goDamage)}
          className={`${PRIMARY_SHAPE} ${PRIMARY.danger}`}
        >
          <HeartCrack size={16} aria-hidden="true" className="shrink-0" />
          {damageOffer.opens === true ? `Damage · ${damageOffer.expr}` : `Roll ${damageOffer.expr}`}
          {damageOffer.opens === true && (
            <ChevronRight size={16} aria-hidden="true" className="shrink-0" />
          )}
        </button>
      ) : (
        nextOffer !== null && (
          <button
            ref={focusFirst === 'next' ? firstOffer : undefined}
            type="button"
            {...arm(goNext)}
            className={`${PRIMARY_SHAPE} ${PRIMARY.roll}`}
          >
            <D20Icon size={16} aria-hidden="true" className="shrink-0" />
            {nextOffer.label ?? 'Next attack'}
            <span className="font-normal">· {nextOffer.words}</span>
          </button>
        )
      )}
    </>
  );
  const hasBody =
    damageRows !== false || offerRow !== false || critNote !== false || ruleRow !== false;

  // Keyed on the roll counter so a second roll while the first is still up
  // replays the animation instead of silently swapping the number.
  return (
    <ToastShell
      key={seq}
      boxRef={toast}
      name="Roll result"
      accent={TONE[tone].accent}
      edge={TONE[tone].edge}
      className={PROMPT_FITS}
      title={header}
      close={{ label: 'Close roll result', onClose: close }}
      body={
        hasBody && (
          <>
            {damageRows}
            {offerRow}
            {critNote}
            {ruleRow}
          </>
        )
      }
      footer={footer}
      hasPrimary={footer !== false}
      timer={timer}
      rootProps={{
        ...hold.pointer,
        ...hold.focus,
        // Esc lets the dice go with the toast, and focus goes back where it was.
        onKeyDown: (event: ReactKeyboardEvent) => {
          if (event.key !== 'Escape') return;
          event.stopPropagation();
          close();
        },
      }}
    />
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

/** Whether a prompt steps out of sight under a modal sheet: not one a sheet asked. */
function hidesUnderSheet(held: HeldRoll): boolean {
  return held.from?.closest('[role="dialog"]') == null;
}

/** A prompt's frame classes: its height cap, and how it hides under a sheet. */
function promptFrame(held: HeldRoll): string {
  return hidesUnderSheet(held) ? `${PROMPT_FITS} ${UNDER_A_SHEET}` : PROMPT_FITS;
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
    // Side by side, nothing to clear: a chip in the left column on a wide
    // screen, beside a prompt at the right.
    const was = from.getBoundingClientRect();
    const is = el.getBoundingClientRect();
    if (was.width > 0 && is.width > 0 && (was.right <= is.left || was.left >= is.right)) return;
    // Where the prompt settles: its rise in (a transform) is not counted.
    const over = was.bottom - el.offsetTop;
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
  const go: { word: string; icon: ComponentType<LucideProps>; accent: ToastAccent } =
    ask !== null
      ? {
          word:
            n > 1
              ? `Roll ${String(n)} ${unit}s`
              : several === undefined
                ? 'Roll'
                : `Roll 1 of ${several.upTo === true ? 'up to ' : ''}${String(several.count)}`,
          icon: D20Icon,
          accent: 'roll',
        }
      : dice === undefined
        ? { word: verb, icon: Sparkles, accent: 'roll' }
        : dice.kind === 'heal'
          ? { word: 'Heal', icon: HeartPlus, accent: 'heal' }
          : dice.kind === 'damage'
            ? { word: 'Roll', icon: HeartCrack, accent: 'danger' }
            : { word: 'Roll', icon: D20Icon, accent: 'roll' };
  const GoIcon = go.icon;
  const leave = (act: () => void) => {
    const inside = box.current?.contains(document.activeElement) === true;
    const back = held.from;
    act();
    if (inside && back?.isConnected === true) back.focus();
  };
  const arm = usePrimaryArming(held.seq);
  useKeepInSight(held, box, held.damage.length);
  useEscapeFromPage(box, held);
  const extras =
    ask !== null &&
    (ask.foretold.length > 0 ||
      ask.rollsIn.length > 0 ||
      ask.once.length > 0 ||
      ask.thisTurn.length > 0);
  return (
    <ToastShell
      key={held.seq}
      boxRef={box}
      name={`${label}, choose and ${several === undefined && n === 1 ? go.word.toLowerCase() : 'roll'}`}
      accent={go.accent}
      className={promptFrame(held)}
      hidesUnderSheet={hidesUnderSheet(held)}
      lead={<PromptHeader face={face} setAside={setAside} />}
      title={
        <>
          {/* Whole, unlike a result's: nothing here competes with it. */}
          <span className="block break-words text-body-strong">{label}</span>
          <span className="block text-dice-small text-ink-muted tabular-nums">
            {ask === null
              ? (line ?? '')
              : `${ask.formula(choice)}${line === undefined ? '' : `, ${line}`}`}
          </span>
        </>
      }
      close={{
        label: ask === null ? `Cancel this ${verb.toLowerCase()}` : 'Cancel this roll',
        onClose: () => leave(cancelHeld),
      }}
      rootProps={{
        onKeyDown: (event) => {
          if (event.key !== 'Escape') return;
          event.stopPropagation();
          leave(cancelHeld);
        },
      }}
      hasPrimary
      body={
        <>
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
          {extras && (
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
                  {'−'}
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
        </>
      }
      footer={
        <>
          {/* The note gives the button room: with text at 200%, or a longer
              word ("Roll 1 of 3"), the button takes a line of its own. */}
          <p className="min-w-0 flex-1 basis-40 text-caption text-ink-muted">{note}</p>
          <button
            ref={rollButton}
            type="button"
            {...arm(() => leave(rollHeld))}
            className={`${PRIMARY_SHAPE} ${PRIMARY[go.accent]}`}
          >
            <GoIcon size={16} aria-hidden="true" />
            {go.word}
          </button>
        </>
      }
    />
  );
}

/** "all 3 rays", "up to 5 targets". */
function severalWords(n: AttackCount): string {
  const units = `${String(n.count)} ${n.unit}s`;
  return n.upTo === true ? `up to ${units}` : `all ${units}`;
}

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
  damage = true,
  onAdd,
  onCancel,
}: {
  keeps: boolean;
  damage?: boolean;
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
      ...(damage && type !== '' ? { damageType: type } : {}),
      once: !keeps || lasts === 'once',
      crit: damage && crit,
      ...(note.trim() === '' ? {} : { note: note.trim() }),
    });
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of fields inside the prompt's group, not a form to submit
    <div
      role="group"
      aria-label={damage ? 'Add damage' : 'Add bonus'}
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
          placeholder={damage ? 'For example, Basic Poison' : 'For example, Disciple of Life'}
          value={source}
          onChange={(event) => setSource(event.target.value)}
          error={tried && !nameOk ? 'Name what adds it' : undefined}
        />
        <TextField
          label={damage ? 'Dice' : 'Dice or bonus'}
          placeholder={damage ? 'For example, 1d4' : 'For example, 1d4 or 4'}
          value={dice}
          onChange={(event) => setDice(event.target.value)}
          error={
            tried && !diceOk
              ? damage
                ? 'Dice like 1d4 or 2d6+1'
                : 'Dice or bonus like 1d4 or 4'
              : undefined
          }
          inputMode="text"
          autoCapitalize="off"
          autoCorrect="off"
        />
      </div>
      {damage && (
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
      )}
      <TextField
        label="Note (optional)"
        placeholder={
          damage ? 'For example, DC 10 CON save or poisoned' : 'For example, once a turn'
        }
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
      {damage && (
        <label className="flex min-h-tap items-center gap-2 text-label text-ink">
          <input
            type="checkbox"
            checked={crit}
            onChange={(event) => setCrit(event.target.checked)}
            className="size-5 shrink-0 accent-ink"
          />
          Its dice double on a critical hit
        </label>
      )}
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
  // A rider used this turn already says so on its own chip, so not again here.
  const notes = hit.extras.flatMap((x, i) =>
    on(i) && shown(x) && x.note !== undefined ? [`${x.source}: ${x.note}.`] : [],
  );
  const spends = [
    slotOn && cast !== undefined ? cast.note(picked) : '',
    adds.length > 0 ? `Adds ${andWords(adds.map((x) => x.source))}.` : '',
    comesOff.length > 0
      ? `${andWords(comesOff.map((x) => x.source))} ${comesOff.length === 1 ? 'comes' : 'come'} off after this hit.`
      : '',
  ]
    .filter((n) => n !== '')
    .join(' ');
  const { weapon, picker } = hit;
  const kind = hit.rollKind ?? 'damage';
  const isDamage = kind === 'damage';
  const isHeal = kind === 'heal';
  const accent: ToastAccent = isHeal ? 'heal' : isDamage ? 'danger' : 'roll';
  const GoIcon = isHeal ? HeartPlus : isDamage ? HeartCrack : D20Icon;
  const goWord = isHeal ? 'Heal' : 'Roll';
  const faceTone = isHeal ? ('heal' as const) : isDamage ? ('danger' as const) : undefined;
  // A weapon's mode or a picked weapon changes its dice: the header shows the dice it rolls now.
  const face =
    held.face === undefined
      ? { text: hit.expr, tone: faceTone }
      : weapon === undefined && picker === undefined
        ? held.face
        : { ...held.face, text: hit.expr, tone: faceTone };
  const offHandHere = weapon?.offHandIn?.(weapon.mode) === true;
  // Only a damage chip that opened it rolls it when tapped again; a hit's offer has none.
  const combinedNote = [hit.note ?? '', spends].filter((n) => n !== '').join(' ');
  const note =
    combinedNote !== ''
      ? combinedNote
      : held.face === undefined
        ? isDamage
          ? 'Choose what to add, then Roll.'
          : `Choose, then ${goWord}.`
        : `Tap ${held.face.text} again to ${goWord.toLowerCase()}.`;
  const leave = (act: () => void) => {
    const inside = box.current?.contains(document.activeElement) === true;
    const back = held.from;
    act();
    if (inside && back?.isConnected === true) back.focus();
  };
  const arm = usePrimaryArming(held.seq);
  // A batch's hits were rolled: Back (and Esc) keeps them, the x lets them go.
  const back = () => leave(() => cancelHeld(true));
  const discard = () => {
    leave(() => cancelHeld());
    announce('Rolled hits discarded.', { key: 'roll', repeat: true });
  };
  return (
    <ToastShell
      key={held.seq}
      boxRef={box}
      name={`${hit.label}, choose and ${goWord.toLowerCase()}`}
      accent={accent}
      edge={hit.crit ? TONE.crit.edge : EDGE}
      className={promptFrame(held)}
      hidesUnderSheet={hidesUnderSheet(held)}
      lead={<PromptHeader face={face} setAside={false} />}
      title={
        <>
          <span className="block break-words text-body-strong">{hit.label}</span>
          <span className="block text-dice-small text-ink-muted tabular-nums">{formula}</span>
          {hit.parts !== '' && (
            <span className="block text-caption text-ink-muted">{hit.parts}</span>
          )}
          {apart.length > 0 && (
            <span className="block text-dice-small text-ink-muted tabular-nums">
              Then {apart.join(', ')}
            </span>
          )}
        </>
      }
      close={
        hits === undefined
          ? { label: 'Cancel this roll', onClose: () => leave(() => cancelHeld()) }
          : { label: 'Close and discard rolled hits', onClose: discard }
      }
      rootProps={{
        onKeyDown: (event) => {
          if (event.key !== 'Escape') return;
          event.stopPropagation();
          // Never the rolled hits: Esc goes back to them.
          if (hits === undefined) leave(() => cancelHeld());
          else back();
        },
      }}
      hasPrimary
      body={
        <>
          {picker !== undefined && picker.options.length > 1 && (
            <div className="flex flex-col gap-1">
              <span className="px-0.5 font-semibold text-caption text-ink-muted">
                {picker.label}
              </span>
              {/* biome-ignore lint/a11y/useSemanticElements: a group of toggle buttons, not a fieldset of inputs */}
              <div role="group" aria-label={picker.label} className="flex flex-wrap gap-1.5">
                {picker.options.map((opt) => {
                  const active = opt.value === picker.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setHeldDamagePick(opt.value)}
                      className={`inline-flex min-h-tap items-center rounded-pill px-3 font-semibold text-label ${
                        active
                          ? 'bg-ink text-bg'
                          : 'bg-surface-raised text-ink hover:bg-surface-hover'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {/* The roll prompt asked the weapon's mode already: it is not asked twice. */}
          {weapon !== undefined && weapon.options.length > 1 && hit.weaponModeShown !== true && (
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
                damage={isDamage}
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
                {isDamage ? 'Add damage' : 'Add bonus'}
              </button>
            ))}
          {/* What it spends, last: the footer keeps its left for Back. */}
          <p className="text-caption text-ink-muted">{note}</p>
        </>
      }
      footer={
        <>
          {hits !== undefined && (
            <button type="button" aria-label="Back to the hits" onClick={back} className={OUTLINE}>
              <ArrowLeft size={16} aria-hidden="true" className="shrink-0" />
              Hits
            </button>
          )}
          <button
            ref={rollButton}
            type="button"
            {...arm(() => leave(hits === undefined ? rollHeld : rollHeldBatchDamage))}
            className={`${PRIMARY_SHAPE} ${PRIMARY[accent]}`}
          >
            <GoIcon size={16} aria-hidden="true" />
            {goWord}
          </button>
        </>
      }
    />
  );
}
