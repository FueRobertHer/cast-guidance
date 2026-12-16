import {
  HeartCrack,
  HeartPlus,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldHalf,
  Undo2,
} from 'lucide-react';
import { type KeyboardEvent, type RefObject, useRef, useState } from 'react';
import { type DamageStep, type Defenses, damageTaken } from '@/engine/playRules';
import { Button, type ButtonVariant } from '@/ui/Button';
import { chipClass } from '@/ui/Chip';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { Sheet } from '@/ui/sheet';

/** What the HP sheet is about to do with the amount. */
export type HpMode = 'damage' | 'heal' | 'temp';

/** The hit points the sheet works from. */
export interface HpNow {
  currentHp: number;
  tempHp: number;
  maxHp: number;
}

const MODES: ReadonlyArray<{ value: HpMode; label: string }> = [
  { value: 'damage', label: 'Damage' },
  { value: 'heal', label: 'Heal' },
  { value: 'temp', label: 'Temp HP' },
];

/** Quick amounts add to what is keyed, so the common sums are a tap or two. */
const QUICK = [1, 5, 10, 15];
const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
/** The amount never goes past three digits, however it is made. */
const MOST = 999;

/**
 * `damage` and `heal` are this sheet's own two hues (DS-001 Button). Temp HP has
 * none among the buttons, so its confirm is the sheet's one primary action.
 */
const CONFIRM: Record<HpMode, { variant: ButtonVariant; Icon: typeof Shield }> = {
  damage: { variant: 'damage', Icon: HeartCrack },
  heal: { variant: 'heal', Icon: HeartPlus },
  temp: { variant: 'brand', Icon: Shield },
};

/**
 * 36px to the eye in a 44px tap, as the small button does it. `ink-faint` where
 * it would take the amount past 999: `aria-disabled` rather than `disabled`, as
 * the tap that got there would otherwise drop focus out of the sheet.
 */
const QUICK_KEY =
  'min-h-tap min-w-16 rounded-pill-tap border-4 border-transparent bg-clip-padding text-label tabular-nums ring ring-line-strong ring-inset transition-colors duration-120 [--tap-inset:0.25rem] hover:bg-surface-raised aria-disabled:text-ink-faint aria-disabled:hover:bg-transparent';
const KEY =
  'flex min-h-tap items-center justify-center rounded-control bg-surface-raised px-1 transition-colors duration-120 hover:bg-surface-hover active:bg-surface-hover';
/** A key's digit: the keypad's own size, between `body` and `stat`. */
const DIGIT = 'font-semibold text-[1.375rem] tabular-nums';
/** Half and the damage types: outline chips that fill with ink while on. */
const DEF_CHIP = `${chipClass('outline')} shrink-0 px-3 text-ink`;
const DEF_ICON = { half: ShieldHalf, check: ShieldCheck, alert: ShieldAlert } as const;
const NO_DEFENSES: Defenses = { resist: [], immune: [], vulnerable: [] };

/** A damage type a defense names, offered as a chip to say what hit. */
export interface DefendedType {
  type: string;
  icon: 'half' | 'check' | 'alert';
}

/** One step of what changed a hit, as the sheet's line says it. */
function stepWords(step: DamageStep): string {
  switch (step.kind) {
    case 'immune':
      return `${step.sources.join(', ')} stops all of it`;
    case 'half':
      return `half is ${step.to}`;
    case 'reduced':
      return `${step.source} takes ${step.by} off, to ${step.to}`;
    case 'resisted':
      return `${step.sources.join(', ')} halves it to ${step.to}`;
    case 'vulnerable':
      return `${step.sources.join(', ')} doubles it to ${step.to}`;
  }
}

/**
 * What a hit does once Half and the character's defenses have their say: half
 * for a save first, then resistance, then vulnerability, each rounding down,
 * immunity over all, all before temp HP (the buffs canvas, Damage A). `why` is
 * the sentence that says so, empty when nothing changed it.
 */
export function damageAfter(
  amount: number,
  type: string | null,
  half: boolean,
  defenses: Defenses,
): { taken: number; why: string } {
  if (!(amount > 0)) return { taken: 0, why: '' };
  const hit = damageTaken([{ amount, ...(type === null ? {} : { type }) }], defenses, { half });
  const steps = hit.parts.flatMap((p) => p.steps);
  if (steps.length === 0) return { taken: hit.total, why: '' };
  return {
    taken: hit.total,
    why: `${amount} ${type ?? 'damage'}: ${steps.map(stepWords).join(', then ')}.`,
  };
}

/** A defense that holds only sometimes (Stoneskin: nonmagical), which the keypad asks about. */
export interface AskedDefense {
  key: string;
  kind: 'resist' | 'immune';
  damageType: string;
  origin: string;
  note: string;
}

/**
 * The defenses the keypad applies by itself, and the ones with a note, which
 * count only once the player says they hold (`playRules.Defenses`).
 */
export function splitDefenses(defenses: Defenses): { held: Defenses; asked: AskedDefense[] } {
  const asked: AskedDefense[] = [];
  const keep = (kind: AskedDefense['kind']) =>
    defenses[kind].filter((d) => {
      if (d.note === undefined || d.note.trim() === '') return true;
      const damageType = d.damageType.trim().toLowerCase();
      asked.push({
        key: `${kind}:${damageType}:${d.origin}:${d.note}`,
        kind,
        damageType,
        origin: d.origin,
        note: d.note,
      });
      return false;
    });
  return {
    held: { resist: keep('resist'), immune: keep('immune'), vulnerable: defenses.vulnerable },
    asked,
  };
}

/** The asked defenses a hit of this type could meet: its own type's, and any for all. */
export function askedFor(asked: readonly AskedDefense[], type: string | null): AskedDefense[] {
  return asked.filter((a) => a.damageType === 'all' || a.damageType === type);
}

/**
 * Damage the character's own spell deals them (Jim's Magic Missile's
 * misfire): what gets through the defenses that always hold. One that holds
 * only sometimes (Stoneskin: nonmagical) is the player's call, so it is named
 * in `note` and left out.
 */
export function selfDamageAfter(
  amount: number,
  type: string | undefined,
  defenses: Defenses,
): { taken: number; why: string; note?: string } {
  const { held, asked } = splitDefenses(defenses);
  const { taken, why } = damageAfter(amount, type ?? null, false, held);
  const maybe = askedFor(asked, type ?? null);
  if (maybe.length === 0) return { taken, why };
  const named = maybe.map((a) => `${a.origin} (${a.note})`).join(', ');
  return { taken, why, note: `Not counted, as it holds only sometimes: ${named}.` };
}

/** The held defenses, plus the asked ones the player said hold. */
export function withHolding(
  held: Defenses,
  asked: readonly AskedDefense[],
  holds: ReadonlySet<string>,
): Defenses {
  const yes = asked.filter((a) => holds.has(a.key));
  const add = (kind: AskedDefense['kind']) => [
    ...held[kind],
    ...yes
      .filter((a) => a.kind === kind)
      .map((a) => ({ damageType: a.damageType, origin: a.origin })),
  ];
  return { resist: add('resist'), immune: add('immune'), vulnerable: held.vulnerable };
}

/** A digit on the end of the amount: three at most, no leading zeros. */
export function typeDigit(amount: string, digit: string): string {
  return `${amount}${digit}`.replace(/^0+(?=\d)/, '').slice(0, 3);
}

/** One tap that makes the amount: a digit, or a whole quick amount. */
export type AmountTap = { digit: string } | { add: number };

/**
 * The amount the taps make. A quick amount adds to what is shown, and a digit
 * is typed on the end of what is shown, whatever made it: 14, +1 is 15, and a 0
 * after that is 150. "" is nothing keyed, "0" a deliberate zero.
 */
export function amountOf(taps: readonly AmountTap[]): string {
  let amount = '';
  for (const tap of taps) {
    amount = 'add' in tap ? String(Number(amount) + tap.add) : typeDigit(amount, tap.digit);
  }
  return amount;
}

/**
 * The taps with one more on the end, kept so Undo can take back exactly the
 * last. A tap that would change nothing (a fourth digit, a second leading zero)
 * or take the amount past 999 is not kept, so Undo never seems to do nothing.
 */
export function addTap(taps: readonly AmountTap[], tap: AmountTap): readonly AmountTap[] {
  const next = [...taps, tap];
  const amount = amountOf(next);
  return amount === amountOf(taps) || Number(amount) > MOST ? taps : next;
}

/**
 * What the sheet says for an amount: the confirm's label, which says exactly
 * what will happen (DS-001 BottomSheet), whether it can run, and the line under
 * the keypad. `amount` is what was keyed: "" is nothing yet, "0" a deliberate
 * zero, which only means something for temp HP.
 */
export function hpSheetCopy(
  mode: HpMode,
  amount: string,
  { currentHp, tempHp, maxHp }: HpNow,
): { confirm: string; ready: boolean; line: string } {
  const n = Number(amount);
  const ask = 'Enter an amount';

  if (mode === 'damage') {
    const fromTemp = Math.min(tempHp, n);
    const fromHp = Math.min(currentHp, n - fromTemp);
    const first = 'Temp HP absorbs damage first';
    let line: string;
    if (tempHp === 0) {
      line =
        n === 0
          ? `${first}. You have none.`
          : `No temp HP to absorb it: ${currentHp} down to ${currentHp - fromHp}.`;
    } else if (n === 0) line = `${first}: you have ${tempHp}.`;
    else if (fromHp === 0)
      line = `${first}: ${fromTemp} of your ${tempHp}, none from ${currentHp}.`;
    else line = `${first}: ${fromTemp} temp, then ${fromHp} from ${currentHp}.`;
    return { confirm: n > 0 ? `Take ${n} damage` : ask, ready: n > 0, line };
  }

  if (mode === 'heal') {
    // Also where a house rule has left HP over the maximum: healing caps at the
    // maximum, so going ahead would lower it.
    const room = Math.max(0, maxHp - currentHp);
    if (room === 0) {
      return {
        confirm: 'Already at full HP',
        ready: false,
        line: `You are at your maximum of ${maxHp}.`,
      };
    }
    if (n === 0) {
      return { confirm: ask, ready: false, line: `${room} to reach your maximum of ${maxHp}.` };
    }
    return {
      confirm: `Heal ${Math.min(n, room)} HP`,
      ready: true,
      line:
        n > room
          ? `Only ${room} to reach your maximum of ${maxHp}.`
          : `${currentHp} up to ${currentHp + n} of ${maxHp}.`,
    };
  }

  const line =
    tempHp > 0
      ? `Temp HP doesn't stack: this replaces your ${tempHp}. Enter 0 to clear it.`
      : "Temp HP absorbs damage first. It doesn't stack: a new source replaces the old.";
  if (n > 0) return { confirm: `Set temp HP to ${n}`, ready: true, line };
  if (amount === '0' && tempHp > 0)
    return { confirm: `Clear ${tempHp} temp HP`, ready: true, line };
  return { confirm: ask, ready: false, line };
}

/**
 * The HP sheet (DS-001 HitPoints, BottomSheet): an exact change to hit points,
 * opened on Damage, Heal or Temp HP from the card. Quick amounts that add to
 * the amount for the common case, a keypad for anything else, Undo for the last
 * tap, and a confirm that says what it will do.
 *
 * It only asks. `onApply` makes the change, and the sheet stays up until that
 * is done, because damage can stop to ask about Relentless Endurance: that
 * dialog opens over this one, and focus goes back through it in order.
 */
export function HpSheet({
  open,
  mode,
  hp,
  onApply,
  onOpenChange,
  onClosed,
  openedFrom,
  defenses = NO_DEFENSES,
  types = [],
}: {
  open: boolean;
  /** The mode it opens on; the player can change it from there. */
  mode: HpMode;
  hp: HpNow;
  /** The character's defenses in play, which damage passes through. */
  defenses?: Defenses;
  /** The damage types those defenses name. */
  types?: readonly DefendedType[];
  onApply: (mode: HpMode, amount: number) => void | Promise<void>;
  onOpenChange: (open: boolean) => void;
  /**
   * The sheet has gone from the page and focus is back where it was: what
   * the change set off may now ask in the roll prompt (a concentration save),
   * which a modal sheet would hide and hold focus from.
   */
  onClosed?: () => void;
  /** Where focus goes back to: this sheet has no trigger of its own for Radix to use. */
  openedFrom: RefObject<HTMLElement | null>;
}) {
  return (
    <Sheet.Root open={open} onOpenChange={onOpenChange}>
      <Sheet.Portal>
        <Sheet.Scrim />
        {/* Taller than other sheets may be: fits 320×640 and 390×844 without
            scrolling at normal text, and keeps the confirm button pinned below
            the scrolling body at 200% text or landscape. */}
        <Sheet.Panel
          aria-describedby={undefined}
          className="flex max-h-[calc(100dvh-1.5rem)] flex-col"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            // The header's HP button goes once the card is back in view, so
            // what opened the sheet may be gone: then the sheet's title, as
            // the condition strip's sheets do.
            const from = openedFrom.current;
            (from?.isConnected ? from : document.getElementById('sheet-title'))?.focus({
              preventScroll: true,
            });
            onClosed?.();
          }}
        >
          {/* Inside the panel, so each opening starts from nothing keyed. */}
          <HpSheetBody
            open={open}
            initialMode={mode}
            hp={hp}
            defenses={defenses}
            types={types}
            onApply={onApply}
            onClose={() => onOpenChange(false)}
          />
        </Sheet.Panel>
      </Sheet.Portal>
    </Sheet.Root>
  );
}

function HpSheetBody({
  open,
  initialMode,
  hp,
  defenses,
  types,
  onApply,
  onClose,
}: {
  open: boolean;
  initialMode: HpMode;
  hp: HpNow;
  defenses: Defenses;
  types: readonly DefendedType[];
  onApply: (mode: HpMode, amount: number) => void | Promise<void>;
  onClose: () => void;
}) {
  const [mode, setMode] = useState(initialMode);
  const [taps, setTaps] = useState<readonly AmountTap[]>([]);
  const amount = amountOf(taps);
  // The numbers move behind the sheet the moment it applies. Sliding away it
  // keeps saying what it just did, not what a second go would.
  const shown = useRef(hp);
  if (open) shown.current = hp;
  const { currentHp, tempHp, maxHp } = shown.current;
  // Damage passes through Half and the type the player says hit.
  const [half, setHalf] = useState(false);
  const [type, setType] = useState<string | null>(null);
  // A defense with a note (Stoneskin: nonmagical) counts once the player says it holds.
  const [holds, setHolds] = useState<ReadonlySet<string>>(new Set());
  const { held, asked } = splitDefenses(defenses);
  const askedNow = askedFor(asked, type);
  const damage = mode === 'damage';
  const { taken, why } = damageAfter(
    Number(amount),
    type,
    half,
    withHolding(held, askedNow, holds),
  );
  const changed = damage && amount !== '' && taken !== Number(amount);
  // What goes in: damage once the defenses had their say, anything else as keyed.
  const applied = damage && amount !== '' ? String(taken) : amount;
  const copy = hpSheetCopy(mode, applied, shown.current);
  const noDamage = damage && Number(amount) > 0 && taken === 0;
  const confirm = noDamage ? 'Done: no damage' : copy.confirm;
  const ready = noDamage || copy.ready;
  let line = copy.line;
  // Empty, it says what temp HP will take first, as before, or what to tap.
  if (damage && amount === '' && tempHp === 0)
    line = `Enter the amount, then tap Half${types.length > 0 ? ' or a type' : ''} if one applies.`;
  else if (noDamage) line = `${why} No damage.`;
  else if (why !== '') line = `${why} ${copy.line}`;
  const { variant, Icon } = CONFIRM[mode];

  // The confirm is still there for the half second the sheet takes to go, and a
  // second tap in it must not take the damage twice.
  const applying = useRef(false);
  const run = async () => {
    if (!open || !ready || applying.current) return;
    applying.current = true;
    // A hit that does nothing changes nothing, and so asks for no concentration save.
    if (!noDamage) await onApply(mode, Number(applied));
    applying.current = false;
    onClose();
  };

  const press = (tap: AmountTap) => setTaps((t) => addTap(t, tap));
  // Takes back the last tap, a digit or a whole quick amount. Not a delete:
  // taking digits off a sum would leave a mistaken +10 for Clear to fix.
  const undo = () => setTaps((t) => t.slice(0, -1));
  // The keypad's keys for a keyboard: the prompt this replaced had a field to
  // type in. Enter is left alone, as it presses whichever key has focus.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (/^[0-9]$/.test(event.key)) press({ digit: event.key });
    else if (event.key === 'Backspace') undo();
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: only hears digits typed while focus is on a control inside
    <div className="flex min-h-0 flex-col" onKeyDown={onKeyDown}>
      {/* Wraps the context under the title where both do not fit (large text). */}
      <div className="mb-2 flex shrink-0 flex-wrap items-baseline justify-between gap-x-2">
        <Sheet.Title className="min-w-0 font-display text-title-sheet">Hit points</Sheet.Title>
        <span className="text-caption text-ink-muted tabular-nums">
          {currentHp} / {maxHp}
          {tempHp > 0 ? ` · +${tempHp} temp` : ''}
        </span>
      </div>

      {/* One scroll, its padding keeping focus rings in, and the confirm below
          it always on screen. */}
      <div className="-mx-4 -mt-1 min-h-0 flex-1 scroll-py-1 overflow-y-auto px-4 pt-1">
        <SegmentedControl
          label="Change hit points"
          options={MODES}
          value={mode}
          onChange={setMode}
          block
        />
        <output className="mt-1 flex items-baseline justify-center gap-2 py-1.5">
          {/* What Half or a defense took off: the keyed amount, struck through. */}
          {changed && (
            <span className="font-semibold text-[1.375rem] text-ink-muted tabular-nums line-through">
              <span className="sr-only">down from </span>
              {amount}
            </span>
          )}
          <span className={`text-stat-hero tabular-nums ${amount === '' ? 'text-ink-faint' : ''}`}>
            {amount === '' ? '0' : applied}
          </span>
          <span className="text-body text-ink-muted">HP</span>
        </output>

        {/* A tap on a key that drifts downward would otherwise drag the sheet,
            and a quick one close it. The rest of the sheet still drags. */}
        <div data-vaul-no-drag="">
          {/* biome-ignore lint/a11y/useSemanticElements: a group of buttons, not a fieldset of inputs */}
          <div
            role="group"
            aria-label="Add to the amount"
            className="mb-1.5 flex flex-wrap justify-center"
          >
            {QUICK.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => press({ add: q })}
                aria-disabled={Number(amount) + q > MOST}
                className={QUICK_KEY}
              >
                +{q}
              </button>
            ))}
          </div>
          {/* biome-ignore lint/a11y/useSemanticElements: a group of buttons, not a fieldset of inputs */}
          <div role="group" aria-label="Keypad" className="mb-2 grid grid-cols-3 gap-1.5">
            {DIGITS.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => press({ digit: d })}
                className={`${KEY} ${DIGIT}`}
              >
                {d}
              </button>
            ))}
            <button type="button" onClick={() => setTaps([])} className={`${KEY} text-body-strong`}>
              Clear
            </button>
            <button
              type="button"
              onClick={() => press({ digit: '0' })}
              className={`${KEY} ${DIGIT}`}
            >
              0
            </button>
            {/* The icon goes above the word where both do not fit on a line
                (large text), rather than push the word over the 0. */}
            <button
              type="button"
              onClick={undo}
              className={`${KEY} flex-wrap content-center gap-1.5 text-body-strong`}
            >
              <Undo2 size={18} aria-hidden="true" className="shrink-0" />
              Undo
            </button>
          </div>
          {damage && (
            // One row, scrolling sideways, so a character with many defenses
            // does not push the confirm down on a 320 by 640 phone.
            // biome-ignore lint/a11y/useSemanticElements: a group of toggles, not a fieldset of inputs
            <div
              role="group"
              aria-label="What changes how much you take"
              className="-mx-4 -mt-1 mb-2 flex items-center overflow-x-auto px-2.5 [scrollbar-width:none]"
            >
              <button
                type="button"
                aria-pressed={half}
                aria-label="Half, from a save or a feature"
                onClick={() => setHalf((h) => !h)}
                className={DEF_CHIP}
              >
                {/* The ½ is the chip's icon, as the damage types' chips have
                    theirs, so it is drawn from CSS: the chip's text is the
                    "Half" its name starts with (WCAG 2.5.3). */}
                <span aria-hidden="true" className="font-bold text-[1rem] before:content-['½']" />
                Half
              </button>
              {types.length > 0 && (
                <span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-line-strong" />
              )}
              {types.map((t) => {
                const TypeIcon = DEF_ICON[t.icon];
                const on = type === t.type;
                return (
                  <button
                    key={t.type}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setType(on ? null : t.type)}
                    className={`${DEF_CHIP} capitalize`}
                  >
                    <TypeIcon
                      size={16}
                      aria-hidden="true"
                      className={`shrink-0 ${on ? '' : t.icon === 'alert' ? 'text-danger' : 'text-ward'}`}
                    />
                    {t.type}
                  </button>
                );
              })}
              {askedNow.length > 0 && (
                <span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-line-strong" />
              )}
              {askedNow.map((a) => {
                const on = holds.has(a.key);
                const AskIcon = a.kind === 'immune' ? ShieldCheck : ShieldHalf;
                return (
                  <button
                    key={a.key}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      setHolds((h) => {
                        const next = new Set(h);
                        if (on) next.delete(a.key);
                        else next.add(a.key);
                        return next;
                      })
                    }
                    className={DEF_CHIP}
                  >
                    <AskIcon
                      size={16}
                      aria-hidden="true"
                      className={`shrink-0 ${on ? '' : 'text-ward'}`}
                    />
                    {a.origin}: {a.note}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        {/* Two lines kept for it: it sits under the keypad in a sheet anchored
            to the bottom, so a line that grew as you typed would slide the keys
            out from under your finger. */}
        <p className="mb-2 min-h-[2lh] text-center text-caption text-ink-muted">{line}</p>
      </div>

      <div className="shrink-0 border-line border-t bg-surface pt-2.5">
        <Button
          variant={variant}
          size="lg"
          block
          data-vaul-no-drag=""
          // Not `disabled`: focus would fall out of the sheet if the amount were
          // undone or cleared while the confirm had it.
          aria-disabled={!ready}
          onClick={() => void run()}
        >
          <Icon size={18} aria-hidden="true" className="shrink-0" />
          {confirm}
        </Button>
      </div>
    </div>
  );
}
