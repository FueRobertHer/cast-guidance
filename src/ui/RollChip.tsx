import { type MouseEvent, useEffect, useRef, useState } from 'react';
import { parseDice } from '@/dice/parse';
import { roll } from '@/dice/roll';
import type { RollKind, RollResult } from '@/dice/types';
import { quickRollFrom, useQuickRollHold } from '@/lib/quickRoll';
import type { WeaponMode } from '@/lib/weaponModePref';
import {
  attackInPlay,
  castFrom,
  type DamageAsk,
  damageFrom,
  type FollowUp,
  type HeldCast,
  type HeldWeapon,
  type NextAttack,
  ownBonusForThisRoll,
  ownForThisRoll,
  type RollBatch,
  rollFrom,
  type WeaponModeOption,
  withDice,
} from '@/stores/heldRoll';
import { ChipFace, type ChipWear, TOTAL_MS } from './ChipFace';
import { type D20Ask, d20Ask } from './d20Tests';
import { Lift } from './Lift';

export interface RollChipProps {
  /** Dice expression, e.g. "2d6+3". Invalid expressions render as plain text. */
  expr: string;
  /** What shows on the chip; defaults to the expression. */
  display?: string;
  /** Log label, e.g. "Fireball damage". */
  label?: string;
  /**
   * The chip's colour: `roll` for a d20 (`d20`) and other dice (`dice`),
   * `danger` for damage, `heal` for healing.
   */
  variant?: 'dice' | 'damage' | 'd20' | 'heal';
  /**
   * Fires after a successful roll (e.g. to spend a limited-use resource), once
   * it lands: a d20 test that waits in the roll prompt fires it then,
   * and one cancelled never does.
   */
  onRolled?: (total: number) => void;
  /**
   * Asks about a sheet's d20 test in place of the chip's own roll (`d20Ask`):
   * the roll prompt opens, with the chip's look in its header, and the chip
   * tapped again or Roll rolls it. The chip still shows and logs what lands.
   * Without one, a `d20` chip of a d20 and a modifier (`{@hit}` in rules text)
   * asks plainly: nothing on a sheet reaches it, and its mode is the prompt's.
   */
  roller?: () => D20Ask;
  /**
   * An attack chip's damage, which its result offers after a hit (the rolls
   * canvas): rolled as that damage chip rolls it, so a crit doubles it. With
   * `ask`, the offer opens the damage prompt instead (`damageFrom`).
   */
  damageAfter?: {
    expr: string;
    /** What a crit rolls in place of `expr` twice (Jim's Magic Missile's `5d4`). */
    critExpr?: string | undefined;
    label?: string;
    withAttack?: RollChipProps['withAttack'];
    ask?: (() => DamageAsk) | undefined;
  };
  /**
   * A damage chip's prompt (`damageFrom`): the chip opens it instead of
   * rolling, with the weapon's riders and what the character may add. Built as
   * the chip is tapped, so it knows whether the attack in play crit.
   */
  damagePrompt?: (() => DamageAsk) | undefined;
  /**
   * An attack chip's next attack in the Attack action, in words ("Attack 2 of
   * 2"), asked once this one misses or its damage lands; undefined when none is
   * left. Its button opens this chip's prompt again.
   */
  nextAttack?: (() => string | undefined) | undefined;
  /**
   * What follows this chip's roll, offered as `nextAttack` is but opening what
   * it says itself (the next ray of a spell, never this chip's cast again),
   * from `chip` (this chip, while it is on the screen).
   */
  next?: ((chip: HTMLElement | null) => NextAttack | undefined) | undefined;
  /**
   * What a tap does in place of the chip's own roll (a spell's next ray): it
   * opens that roll from the chip, and `landed` shows its total on the chip.
   * `promptOnly`: held under Quick Roll, it asks rather than rolls at once.
   */
  opens?:
    | ((from: HTMLElement | null, landed: (r: RollResult) => void, promptOnly: boolean) => void)
    | undefined;
  /**
   * An attack chip's weapon with more than one way to attack (one-handed,
   * two-handed, thrown) or an off hand: the prompt's mode control and Off-hand
   * claim. A tap starts on `start()` (the next attack of the Attack action on
   * the mode the last was rolled in), and `at` gives the roll and its damage
   * in each, in place of `roller` and `damageAfter`.
   */
  weapon?: RollChipWeapon | undefined;
  /**
   * In running text: sized by the line, as WCAG 2.5.8 allows a target in a
   * sentence. Otherwise (a row of controls) the chip is at least 24 by 24.
   * Marked `data-inline-target`, the one exemption the E2E size check allows.
   */
  inline?: boolean;
  /**
   * The conditions that reach the roll, for a chip they can change: a sheet's
   * attack chips and the dice chip that casts a spell, plain ones included, so a
   * condition can arrive on them. It draws the chip on a `ChipFace`, in the same
   * tone; every other chip has no use for one.
   */
  wear?: ChipWear | undefined;
  /**
   * The effects in play that raised this roll (Rage on a damage chip): the
   * chip wears their ring and lift mark, and its name says who raised it. On a
   * chip that wears conditions they are its face's, so they move with it.
   */
  raisedBy?: readonly string[];
  /**
   * The effects in play that lowered this roll (a homebrew condition's -2 to
   * hit): the same edge in danger red, chevrons down, and its name says who.
   */
  loweredBy?: readonly string[];
  /**
   * The attack a damage chip's roll goes with: the character's (`by`) attack
   * named `of` (a weapon's or a spell's), or any of theirs when `of` is absent
   * (Sneak Attack). When the attack in play (`attackInPlay`) is that one and
   * it crit, the dice roll twice and the modifiers once, and `critDice` roll
   * in after them, named (Savage Attacks' extra weapon die).
   */
  withAttack?: { by: string; of?: string; critDice?: { dice: string; source: string } };
  /**
   * The spell this chip casts (the rolls canvas, "Level at cast" A): the
   * prompt opens with every way to cast it as tiles, and Roll, or the chip
   * again, spends the tile picked and rolls. With a `roller` it rides on the
   * spell attack's prompt; without one, the chip's own dice are the spell's
   * at the level picked. Built as the chip is tapped, from what is left then.
   */
  cast?: (() => HeldCast) | undefined;
  /**
   * Nothing is left to pay for the spell it casts (DS SpellRow): it reads as an
   * Off toggle does, `ink-muted` on a `line-strong` outline with no tint, and
   * stays pressable. A condition it wears still covers it.
   */
  muted?: boolean;
  /** Its tooltip, where the label is not what it should say. */
  title?: string | undefined;
  /**
   * Words `display` starts with ("Cast ·") that may take a line of their own:
   * where the row is too narrow for the whole label (320px with text at 200%),
   * the chip grows to two lines rather than run past the row. `display` stays
   * the whole label, its name and its log text.
   */
  breakAfter?: string | undefined;
  /**
   * The attacks this one may be rolled with, all at once (an Attack action's
   * attacks left, a spell's rays): the prompt's switch, and what the batch
   * marks in place of `onRolled`.
   */
  batch?: RollBatch | undefined;
  /** Extra details shown under the dice in the prompt (e.g. "DC 13 DEX save"). */
  promptParts?: string | undefined;
  /** What confirming the prompt spends or marks (action economy, resource uses). */
  promptNote?: string | undefined;
}

/** An attack chip's ways to attack (`RollChipProps.weapon`). */
export interface RollChipWeapon {
  options: readonly WeaponModeOption[];
  start: () => WeaponMode;
  at: (
    mode: WeaponMode,
    offHand: boolean,
  ) => { roller: () => D20Ask; damageAfter: NonNullable<RollChipProps['damageAfter']> };
  picked?: ((mode: WeaponMode) => void) | undefined;
}

/** Can this be rolled? Free text (a custom attack's damage) cannot. */
function isDice(expr: string): boolean {
  try {
    parseDice(expr);
    return true;
  } catch {
    return false;
  }
}

/** Did the attack this damage goes with crit? */
function critFor(withAttack: NonNullable<RollChipProps['withAttack']>): boolean {
  const attack = attackInPlay();
  return (
    attack?.crit === true &&
    attack.by === withAttack.by &&
    (withAttack.of === undefined || attack.of === withAttack.of)
  );
}

/** A d20 and a modifier, which a plain d20 test's prompt can ask about (`d20Ask`). */
const PLAIN_D20 = /^1d20([+-]\d+)?$/;

/**
 * A chip's own roll, made at once. Damage that goes with an attack that crit
 * rolls its dice twice, with `critDice` after them, or its own `critExpr` once
 * in their place.
 */
function chipRoll(
  expr: string,
  label: string | undefined,
  variant: NonNullable<RollChipProps['variant']>,
  withAttack: RollChipProps['withAttack'],
  critExpr?: string,
): RollResult {
  const crit = variant === 'damage' && withAttack !== undefined && critFor(withAttack);
  if (crit && critExpr !== undefined) {
    const own = roll(critExpr, { label, kind: KIND[variant] });
    return { ...own, meta: { ...own.meta, critical: true, critReplaced: true } };
  }
  const result = roll(expr, {
    label,
    kind: KIND[variant],
    ...(crit ? { critical: true } : {}),
  });
  const extra = crit ? withAttack?.critDice : undefined;
  return extra === undefined ? result : withDice(result, extra.dice, extra.source);
}

/**
 * The kind a chip's roll is logged with, so the toast and the history colour
 * it as the chip does. Plain `dice` have no known use, so they get none.
 */
const KIND: Record<NonNullable<RollChipProps['variant']>, RollKind | undefined> = {
  dice: undefined,
  d20: 'd20',
  damage: 'damage',
  heal: 'heal',
};

/** A chip's tone: its text colour on that colour's tint (DS-001). */
const TONE: Record<NonNullable<RollChipProps['variant']>, string> = {
  dice: 'bg-roll-soft text-roll',
  d20: 'bg-roll-soft text-roll',
  damage: 'bg-danger-soft text-danger',
  heal: 'bg-heal-soft text-heal',
};

/** The same tone on a `ChipFace`: roll blue is its own plain colour. */
const FACE_TONE: Record<NonNullable<RollChipProps['variant']>, 'danger' | 'heal' | undefined> = {
  dice: undefined,
  d20: undefined,
  damage: 'danger',
  heal: 'heal',
};

/**
 * Tappable dice roll. Shows the result on the chip for a moment, landing as
 * the toast's total does. In a row of controls it is 34px tall, a tap past
 * WCAG 2.5.8's 24 without crowding an attack row's other chips.
 */
export function RollChip({
  expr,
  display,
  label,
  variant = 'dice',
  onRolled,
  roller,
  damageAfter,
  inline,
  wear,
  raisedBy = [],
  loweredBy = [],
  withAttack,
  cast,
  damagePrompt,
  nextAttack,
  next,
  opens,
  weapon,
  muted = false,
  title,
  breakAfter,
  batch,
  promptParts,
  promptNote,
}: RollChipProps) {
  const [result, setResult] = useState<number | null>(null);
  const [rolls, setRolls] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const button = useRef<HTMLButtonElement | null>(null);
  const valid = useRef<boolean | null>(null);
  const quickHold = useQuickRollHold();

  if (valid.current === null) valid.current = isDice(expr);

  useEffect(() => () => clearTimeout(timer.current), []);

  if (!valid.current) return <span>{display ?? expr}</span>;

  const raised = raisedBy.length > 0;
  const lowered = !raised && loweredBy.length > 0;

  // The roll lands through `rollFrom`: a d20 test waits in the roll prompt
  // first, and the total and `onRolled` wait for it. Damage tapped while an
  // attack waits, when it goes with one, is made once the attack lands, so a
  // crit doubles it.
  const landed = (r: RollResult) => {
    onRolled?.(r.total);
    setResult(r.total);
    setRolls((n) => n + 1);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setResult(null), TOTAL_MS);
  };
  const face = {
    text: display ?? expr,
    wear,
    lift: raised || lowered,
    down: lowered,
    tone: FACE_TONE[variant],
  };
  const isPlainD20 =
    cast === undefined &&
    damagePrompt === undefined &&
    (roller !== undefined || weapon !== undefined || (variant === 'd20' && PLAIN_D20.test(expr)));
  /** What a hit offers: `after`'s damage, rolled as its chip rolls it, or its prompt. */
  const afterHitOf = (after: RollChipProps['damageAfter']): FollowUp | undefined =>
    after === undefined || !isDice(after.expr)
      ? undefined
      : {
          expr: after.expr,
          ...(after.critExpr === undefined ? {} : { critExpr: after.critExpr }),
          go: () =>
            rollFrom(null, () =>
              chipRoll(after.expr, after.label, 'damage', after.withAttack, after.critExpr),
            ),
          ask: after.ask,
        };
  const onRoll = (event: MouseEvent<HTMLButtonElement>) => open(event.currentTarget);
  /** `carry`: the mode the attack before this one was rolled in (the next attack). */
  const open = (from: HTMLElement | null, promptOnly = false, carry?: WeaponMode) => {
    if (opens !== undefined) {
      opens(from, landed, promptOnly);
      return;
    }
    // A spell with no d20 waits in the prompt with its ways to cast.
    if (cast !== undefined && roller === undefined) {
      castFrom(from, cast(), landed, { face });
      return;
    }
    // Damage asks first: what is in it, and what the character may add.
    if (damagePrompt !== undefined) {
      damageFrom(from, damagePrompt, landed, {
        face,
        of: withAttack?.of,
        label,
        joins: withAttack !== undefined,
      });
      return;
    }
    const mode =
      weapon === undefined
        ? undefined
        : carry !== undefined && weapon.options.some((o) => o.value === carry)
          ? carry
          : weapon.start();
    const inMode = weapon === undefined || mode === undefined ? undefined : weapon.at(mode, false);
    const rollNow = inMode?.roller ?? roller;
    const isD20Test = rollNow !== undefined || (variant === 'd20' && PLAIN_D20.test(expr));
    if (!isD20Test) {
      const rollKind = variant === 'heal' ? 'heal' : variant === 'damage' ? 'damage' : 'dice';
      const isAttackDamage = rollKind === 'damage' && withAttack !== undefined;
      damageFrom(
        from,
        () => ({
          kind: 'damage',
          rollKind,
          label: label ?? expr,
          expr,
          parts: promptParts ?? '',
          crit: isAttackDamage && critFor(withAttack),
          ...(isAttackDamage && withAttack.critDice !== undefined
            ? { critDice: withAttack.critDice }
            : {}),
          extras: [],
          addOwn: rollKind === 'damage' ? ownForThisRoll : ownBonusForThisRoll,
          ...(promptNote === undefined ? {} : { note: promptNote }),
        }),
        landed,
        { face, of: withAttack?.of, label, joins: isAttackDamage },
      );
      return;
    }
    const afterHit = afterHitOf(inMode?.damageAfter ?? damageAfter);
    const held: HeldWeapon | undefined =
      weapon === undefined || mode === undefined
        ? undefined
        : {
            options: weapon.options,
            mode,
            build: (m, offHand) => {
              const at = weapon.at(m, offHand);
              return { ask: at.roller(), afterHit: afterHitOf(at.damageAfter) };
            },
            picked: weapon.picked,
          };
    (promptOnly ? rollFrom : quickRollFrom)(
      from,
      () =>
        rollNow?.() ??
        (variant === 'd20' && PLAIN_D20.test(expr)
          ? d20Ask(expr, { label: label ?? expr })
          : chipRoll(expr, label, variant, withAttack)),
      landed,
      {
        face,
        ...(cast === undefined ? {} : { cast: cast() }),
        ...(variant === 'damage' && withAttack !== undefined
          ? { joins: { label: label ?? 'Damage', of: withAttack.of } }
          : {}),
        ...(afterHit === undefined ? {} : { afterHit }),
        ...(held === undefined ? {} : { weapon: held }),
        ...(batch === undefined ? {} : { batch }),
        ...(next !== undefined
          ? { next: () => next(button.current?.isConnected ? button.current : null) }
          : nextAttack === undefined
            ? {}
            : {
                next: () => {
                  const words = nextAttack();
                  // The next attack is made the way this one was, in the main hand.
                  const was = weapon === undefined ? undefined : attackInPlay()?.weaponMode;
                  return words === undefined
                    ? undefined
                    : {
                        words,
                        go: () =>
                          open(button.current?.isConnected ? button.current : null, false, was),
                      };
                },
              }),
      },
    );
  };

  // A label that may take two lines breaks after its first words alone, so
  // "Cast ·" sits over "Atk +5" rather than "+5" over the rest.
  const rest =
    breakAfter !== undefined && display?.startsWith(`${breakAfter} `)
      ? display.slice(breakAfter.length + 1)
      : undefined;
  const total = result !== null && (
    <strong className="inline-block motion-safe:animate-total-in">{result}</strong>
  );
  const text =
    rest !== undefined ? (
      // Under a total the label keeps its place, unseen, so a chip on two
      // lines keeps its size while the total shows.
      <span className="inline-grid">
        <span
          className={`col-start-1 row-start-1 text-center ${total ? 'invisible' : ''}`}
          aria-hidden={total ? true : undefined}
        >
          <span className="whitespace-nowrap">{breakAfter}</span>{' '}
          <span className="whitespace-nowrap">{rest}</span>
        </span>
        {total && <span className="col-start-1 row-start-1 place-self-center">{total}</span>}
      </span>
    ) : (
      total || (display ?? expr)
    );

  const chip = (
    <button
      ref={button}
      type="button"
      onClick={onRoll}
      {...quickHold((el) => open(el, true), isPlainD20)}
      data-inline-target={inline ? '' : undefined}
      className={`${
        inline
          ? 'inline-block px-1.25 py-px align-baseline text-[0.92em] leading-snug'
          : `inline-flex ${rest !== undefined ? 'min-h-8.5' : 'h-8.5'} min-w-13 items-center justify-center text-dice ${
              // A tint on a cream card, which hover lifts to near white: the
              // resting edge keeps it a button in light (nothing in dark), the
              // strong line on hover, which the brightness filter lifts too.
              // Muted, the strong line is its edge at rest.
              wear !== undefined
                ? 'relative'
                : muted
                  ? 'px-2 ring ring-line-strong ring-inset'
                  : 'px-2 ring ring-edge ring-inset hover:ring-(--cg-cx-edge-hover)'
            }`
      } rounded-chip font-semibold tabular-nums transition-[filter,transform] duration-120 ease-out ${
        // Muted, it lifts as an outline button does: a raised fill, so its
        // `ink-muted` text stays on a ground the contrast test holds.
        muted ? 'hover:bg-surface-raised' : 'hover:brightness-112'
      } active:scale-95 ${wear !== undefined ? '' : muted ? 'text-ink-muted' : TONE[variant]}`}
      title={title ?? label ?? expr}
    >
      {wear === undefined ? (
        text
      ) : (
        <ChipFace
          wear={wear}
          rolls={rolls}
          showing={result !== null}
          tone={FACE_TONE[variant]}
          lift={inline ? undefined : raised || lowered}
          down={lowered}
          muted={muted}
          wraps={rest !== undefined}
        >
          {text}
        </ChipFace>
      )}
      {raised && <span className="sr-only">, raised by {raisedBy.join(', ')}</span>}
      {lowered && <span className="sr-only">, lowered by {loweredBy.join(', ')}</span>}
    </button>
  );
  // Always wrapped in a row, so the ring can draw in as an effect arrives; a
  // chip in running text never wears one, and a face draws its own.
  return inline || wear !== undefined ? (
    chip
  ) : (
    <Lift on={raised || lowered} down={lowered} className="rounded-chip">
      {chip}
    </Lift>
  );
}
