import { HeartCrack, HeartPlus, Minus, Plus } from 'lucide-react';
import type { RefObject } from 'react';
import type { DerivedSheet, PlayState } from '@/engine/types';
import { DefensesChip } from '@/features/sheet/Defenses';
import { defenseView } from '@/features/sheet/effectsInPlay';
import {
  BloomCue,
  CapCues,
  ChipCues,
  CueShield,
  cuePart,
  GlowCue,
  NumberCues,
  TrailCue,
  type useHpCues,
} from '@/features/sheet/HpCues';
import { hpBand } from '@/features/sheet/hpChange';
import type { DocUpdater } from '@/stores/characterSession';
import { BreakdownSheet } from '@/ui/BreakdownSheet';
import { Button } from '@/ui/Button';
import { Tip, type useTip } from '@/ui/Hint';
import { Lift } from '@/ui/Lift';
import { cardClass } from '@/ui/surfaces';
import type { HpActions } from './hpActions';
import type { InForce } from './inForce';
import { PLAY_PART, playPartId } from './PlayQuickJump';
import type { RestActions } from './restActions';
import { BAND_FILL, FIVE, LINK, STEP } from './styles';

/**
 * The HP card (DS-001 HitPoints), the hero of the tab. Its `<section>` is the
 * jump strip's HP (`play-vitals`), and the one the HP button watches.
 */
export function HpCard({
  sheet,
  play,
  update,
  hpTip,
  hpNumber,
  hpCues,
  maxHp,
  built,
  maxHpUp,
  maxHpDown,
  defenses,
  defensesUp,
  dying,
  healWithHitDie,
  hpDelta,
  openHpSheet,
}: {
  sheet: DerivedSheet;
  play: PlayState;
  update: DocUpdater;
  hpTip: ReturnType<typeof useTip>;
  hpNumber: RefObject<HTMLButtonElement | null>;
  hpCues: ReturnType<typeof useHpCues>;
} & Pick<
  InForce,
  'maxHp' | 'built' | 'maxHpUp' | 'maxHpDown' | 'defenses' | 'defensesUp' | 'dying'
> &
  Pick<RestActions, 'healWithHitDie'> &
  Pick<HpActions, 'hpDelta' | 'openHpSheet'>) {
  return (
    <section
      ref={hpCues}
      id={playPartId('vitals')}
      className={`relative ${cardClass} ${PLAY_PART}`}
    >
      {/* Its name, and temp HP on a chip of its own: on the number's caption
            "+5 temp" had no room and wrapped at 375px. */}
      <div className="mb-2 flex min-h-7 flex-wrap items-center justify-between gap-2">
        <span className="text-ink-muted text-overline uppercase">Hit points</span>
        {/* Defenses sit with what they protect, in Temp HP's own shape. Stacked,
            each chip's tap target clears the other's: the row gap grows with
            the text, as the chips' negative margins do, where their 8px tap
            edge does not. */}
        <span className="-mr-2 flex flex-wrap items-center justify-end gap-y-4">
          <DefensesChip view={defenseView(sheet, defenses)} raisedBy={defensesUp} />
          <button
            type="button"
            {...cuePart('chip')}
            aria-label={play.tempHp > 0 ? `+${play.tempHp} temp hit points` : undefined}
            aria-haspopup="dialog"
            title="Temporary hit points"
            className={`relative -my-2 inline-flex min-h-tap items-center gap-1 whitespace-nowrap rounded-pill-tap border-8 border-transparent bg-clip-padding [--tap-inset:0.5rem] px-2 text-caption tabular-nums transition-colors duration-120 ${
              play.tempHp > 0
                ? 'bg-ward-soft font-bold text-ward'
                : 'font-semibold text-ink-muted ring ring-line-strong ring-inset hover:text-ink'
            }`}
            onClick={(event) => openHpSheet('temp', event.currentTarget)}
          >
            {/* The cues' flash and glint on the pill, under its words. */}
            <ChipCues />
            <CueShield />
            <span className="relative">{play.tempHp > 0 ? `+${play.tempHp} temp` : 'Temp HP'}</span>
          </button>
        </span>
      </div>
      {/* Wraps where the row cannot fit (large text), the heal pair kept
            at the right, rather than push the page sideways (A11Y-003). */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        {/* Explicit amounts — a reliable single click each. (The old single/
              double-tap combo double-fired: a "double-tap −5" applied −6 and
              rolled up to three concentration saves.) Tap the total for the
              HP sheet's keypad and an exact amount. */}
        <div className="flex items-center gap-0.5">
          {/* ±5 keep their smaller circle so ±1 still reads as the main
                control, inside a 44px target (A11Y-002). They are the HP
                card's damage and heal tints; ±1 are its round steppers. */}
          <button
            type="button"
            aria-label="Damage 5 hit points"
            onClick={(event) => void hpDelta(-5, event.currentTarget)}
            className={FIVE}
            title="Damage 5"
          >
            <span className="flex size-9 items-center justify-center rounded-full bg-danger-soft text-danger">
              −5
            </span>
          </button>
          <button
            type="button"
            aria-label="Damage 1 hit point"
            onClick={(event) => void hpDelta(-1, event.currentTarget)}
            className={`${STEP} text-danger`}
            title="Damage 1"
          >
            <Minus size={24} />
          </button>
        </div>
        {/* Zero basis: the row wraps only when the HP's narrowest layout
              cannot fit, never just because a long total would rather not
              break onto two lines. The 3.25rem floor is what fits between
              the pairs at 320px; with large text it no longer fits beside
              a pair, so the total gets a line of its own rather than split
              "0 / 0" in two. Never below min-content, though: a floor that
              replaced it let a long total run into the heal pair. */}
        <button
          ref={hpNumber}
          type="button"
          className="min-w-[max(3.25rem,min-content)] grow basis-0 text-center"
          aria-haspopup="dialog"
          title="Type an exact amount"
          onClick={(event) => {
            // Used once, the tip has said what it had to.
            hpTip.dismiss();
            openHpSheet('damage', event.currentTarget);
          }}
        >
          {/* `stat` under 360px, `stat-hero-sm` from there and `stat-hero`
                from `sm`: three-digit HP between two 90px button pairs has
                64px at 320 (A11Y-002), and at `stat-hero` "174 / 264"
                wraps at 390. At `stat-hero-sm` it keeps one line from 375
                up, with 1 to 2px to spare at 375 in Atkinson and Inter, so
                a changed max's padding (Lift) wraps it there but not at
                390. The total may break before "/ max" and nowhere else:
                kept on one line whole, even a two-digit total would push
                the heal pair onto a line of its own at 320px. */}
          <div
            {...cuePart('readout')}
            className="text-stat tabular-nums min-[360px]:text-stat-hero-sm sm:text-stat-hero"
          >
            {/* Red while dying. The cues' tallies sit beside its digits, over
                "/ max" where it shares their line (`z-1`: the max comes later
                and would draw over a damage tally drifting down onto it). */}
            <span
              {...cuePart('number')}
              className={`relative z-1 inline-block origin-[50%_85%] ${dying ? 'text-danger' : ''}`}
            >
              {play.currentHp}
              <NumberCues />
            </span>{' '}
            <Lift
              on={maxHpUp.length + maxHpDown.length > 0}
              down={maxHpDown.length > 0}
              className={`rounded-chip ${maxHpUp.length + maxHpDown.length > 0 ? 'px-1' : ''}`}
            >
              <span className="whitespace-nowrap text-title-sheet tracking-[inherit] text-ink-muted">
                / {maxHp.value}
                {sheet.maxHp.overridden ? ' •' : ''}
              </span>
            </Lift>
            {/* Spaced in the text, as a name drops one at a span's edge. */}{' '}
            <span className="sr-only">
              hit points
              {maxHpUp.length > 0 && `, maximum raised by ${maxHpUp.join(', ')}`}
              {maxHpDown.length > 0 && `, maximum lowered by ${maxHpDown.join(', ')}`}
            </span>
          </div>
          {maxHp.source !== undefined && <div className="text-caption text-guide">max halved</div>}
        </button>
        <div className="ml-auto flex items-center gap-0.5">
          <button
            type="button"
            aria-label="Heal 1 hit point"
            onClick={() => void hpDelta(1)}
            className={`${STEP} text-heal`}
            title="Heal 1"
          >
            <Plus size={24} />
          </button>
          <button
            type="button"
            aria-label="Heal 5 hit points"
            onClick={() => void hpDelta(5)}
            className={FIVE}
            title="Heal 5"
          >
            <span className="flex size-9 items-center justify-center rounded-full bg-heal-soft text-heal">
              +5
            </span>
          </button>
        </div>
      </div>
      {/* HP bar: green → amber → red as it drops; temp HP shows as a cyan cap.
            The colour is a glance cue only: the numbers above say the same
            thing, and the bar is a meter that reports them (A11Y-002). */}
      {maxHp.value > 0 &&
        (() => {
          const max = maxHp.value;
          const ratio = Math.max(0, Math.min(1, play.currentHp / max));
          const color = BAND_FILL[hpBand(play.currentHp, max)];
          const tempPct = play.tempHp > 0 ? Math.min(100, (play.tempHp / max) * 100) : 0;
          // valuenow has to sit inside the range, but the text says what the
          // screen says: a house rule can leave HP above max (140 / 136).
          const now = Math.max(0, Math.min(max, play.currentHp));
          return (
            // biome-ignore lint/a11y/useSemanticElements: a native <meter> draws one fill and cannot show the temp HP cap beside it
            <div
              role="meter"
              aria-label="Hit points"
              aria-valuemin={0}
              aria-valuemax={max}
              aria-valuenow={now}
              aria-valuetext={`${play.currentHp} of ${max}${
                play.tempHp > 0 ? `, plus ${play.tempHp} temporary` : ''
              }`}
              {...cuePart('meter')}
              className="relative mt-3 flex h-2.5 overflow-hidden rounded-pill bg-track"
            >
              {/* The fill keeps up in 120ms: the trail under it and the
                    bloom over it show what moved. */}
              <TrailCue />
              <div
                className={`relative h-full ${color} transition-[width,background-color] duration-120 ease-arrive`}
                style={{ width: `${ratio * 100}%` }}
              />
              <BloomCue />
              {/* Striped `ward`, so temp HP differs from the fill in
                    pattern as well as hue. */}
              {tempPct > 0 && (
                <div
                  className="relative h-full overflow-hidden rounded-r-pill bg-[repeating-linear-gradient(135deg,var(--cg-ward)_0_4px,transparent_4px_7px)] shadow-[inset_0_0_0_1.5px_var(--cg-ward)]"
                  style={{ width: `${tempPct}%` }}
                >
                  <CapCues />
                </div>
              )}
            </div>
          );
        })()}
      {/* Two across, stacked where large text would not fit both: a floor in
            rem, so it grows with the words it has to hold. */}
      <div className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(min(100%,7.5rem),1fr))] gap-2">
        <Button
          variant="damage"
          aria-haspopup="dialog"
          onClick={(event) => openHpSheet('damage', event.currentTarget)}
        >
          <HeartCrack size={18} aria-hidden="true" className="shrink-0" /> Damage
        </Button>
        <Button
          variant="heal"
          aria-haspopup="dialog"
          onClick={(event) => openHpSheet('heal', event.currentTarget)}
        >
          <HeartPlus size={18} aria-hidden="true" className="shrink-0" /> Heal
        </Button>
      </div>
      {/* How to type an amount is a first-use tip (DS-001 HitPoints), not
            a line that stays on the card. */}
      {hpTip.shown && (
        <div className="mt-3">
          {/* The dismiss button goes with it: focus moves to what the tip
                was about rather than drop to the page. */}
          <Tip
            onDismiss={() => {
              hpTip.dismiss();
              hpNumber.current?.focus();
            }}
          >
            Tap the number to type an exact amount.
          </Tip>
        </div>
      )}
      {/* Wraps whole items onto a second line at 320px rather than
            breaking a hit die chip in two. */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-caption text-ink-muted">
          Hit Dice:
          {Object.entries(sheet.hitDice).map(([die, total]) => {
            const left = Math.max(0, total - (play.hitDiceSpent[die] ?? 0));
            return (
              <button
                key={die}
                type="button"
                aria-label={`Spend a hit die, ${left} of ${total} ${die} left`}
                title={`Spend a hit die (${die})`}
                disabled={left <= 0}
                onClick={() => healWithHitDie(die)}
                className="min-h-6 whitespace-nowrap rounded-chip bg-surface-raised px-2 text-ink tabular-nums hover:bg-surface-hover unavailable:bg-surface-raised unavailable:text-ink-faint"
              >
                <b>{left}</b> of {total} {die}
              </button>
            );
          })}
        </div>
        <BreakdownSheet
          title="Max HP"
          value={sheet.maxHp}
          built={built.maxHp}
          onOverride={(v) =>
            update((d) => {
              if (v === null) delete d.overrides.maxHp;
              else d.overrides.maxHp = { value: v };
            })
          }
          trigger={
            <button type="button" className={LINK}>
              How is this worked out?
            </button>
          }
        >
          {/* 2014 exhaustion halves the maximum on top of all of this. */}
          {maxHp.source !== undefined ? (
            <p className="text-body text-guide">
              {maxHp.source} halves it to <strong className="tabular-nums">{maxHp.value}</strong>.
              Exhaustion&apos;s sheet, from the condition strip, can switch that off.
            </p>
          ) : undefined}
        </BreakdownSheet>
      </div>
      <GlowCue />
    </section>
  );
}
