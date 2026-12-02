import {
  AlertTriangle,
  Brain,
  HeartCrack,
  HeartPlus,
  Hourglass,
  Minus,
  Moon,
  Plus,
  Star,
} from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Link, useOutletContext } from 'react-router';
import type { TableRuleId } from '@/engine/castGuidance';
import { applyEffect, endEffect, setConcentration } from '@/engine/effectLife';
import { rollEffects } from '@/engine/playRules';
import { RuleSheet } from '@/features/settings/RuleSheet';
import { quickRollFrom, useQuickRollHold } from '@/lib/quickRoll';
import { randomId } from '@/lib/randomId';
import { signed } from '@/lib/signed';
import { cancelAnnouncement } from '@/stores/announcer';
import { rollFrom } from '@/stores/heldRoll';
import { Badge, badgeClass } from '@/ui/Badge';
import { BreakdownSheet } from '@/ui/BreakdownSheet';
import { Button, buttonClass } from '@/ui/Button';
import { ChipFace, NOT_WORN, useRollMoment } from '@/ui/ChipFace';
import { D20Icon } from '@/ui/D20Icon';
import { conditionWear, d20Ask, effectLines, noteLines, useIgnoreOnce } from '@/ui/d20Tests';
import { askChoice, askConfirm, askText } from '@/ui/dialogs';
import { FeatureInfoSheet, findFeatureInfo } from '@/ui/FeatureInfoSheet';
import { Tip, useTip } from '@/ui/Hint';
import { Lift } from '@/ui/Lift';
import { PackProblem } from '@/ui/PackProblem';
import { RollChip } from '@/ui/RollChip';
import { cardClass, openListClass } from '@/ui/surfaces';
import { RemoveAddedSpell } from '../AddSpellSheet';
import { actionUse } from '../actionUse';
import {
  grantBadgeTitle,
  grantCast,
  grantLimitWords,
  grantRowKey,
  grantUsedUp,
  ritualWay,
} from '../castPlan';
import { isConcentratingOn } from '../castResources';
import { capabilityKey } from '../combatCapabilities';
import { DefensesChip } from '../Defenses';
import { entriesText, oncePerTurn } from '../damageAdds';
import {
  attackDrop,
  attackLift,
  defendedTypes,
  defenseView,
  raisedBy,
  saveDcLoweredBy,
  saveDcRaisedBy,
} from '../effectsInPlay';
import {
  BloomCue,
  CapCues,
  ChipCues,
  CueShield,
  cuePart,
  GlowCue,
  NumberCues,
  TrailCue,
  useHpCues,
} from '../HpCues';
import { type HpMode, HpSheet } from '../HpSheet';
import { restExtras } from '../hitDieHeal';
import { hpBand } from '../hpChange';
import { answersTo, namedStart } from '../namedStarts';
import { RestSheet } from '../RestSheet';
import { RollEffectCue } from '../RollEffectCue';
import { shortRestWouldRestore, slotRecoveries, spentSlots } from '../rest';
import { pricedRollEffects } from '../rollPrice';
import { SpellCastChips } from '../SpellCastChips';
import { SpellInfoSheet } from '../SpellInfoSheet';
import { SpellSlots } from '../SpellSlots';
import { NoSpellsCue, SaveDcBadge } from '../spellcastingMarks';
import { useSpellData } from '../spellData';
import { spellSaves } from '../spellMeta';
import type { CharacterSheetState } from '../useCharacterSheet';
import { useConditionEntry } from '../useConditionEntry';
import { attackSubtitle, damageLabel, weaponInfoEntries } from '../weaponInfo';
import { attackRolls } from './play/attackRolls';
import { attackTurn } from './play/attackTurn';
import { CombatOptions } from './play/CombatOptions';
import { casting } from './play/casting';
import { DeathSaves } from './play/DeathSaves';
import { fmt } from './play/fmt';
import { cancelHeldDeathSave, HP_SETTLE_MS, hpSpeech } from './play/hp';
import { hpActions } from './play/hpActions';
import { inForce } from './play/inForce';
import { OveragesAlert } from './play/OveragesAlert';
import { PendingSpellRow } from './play/PendingSpellRow';
import { payments } from './play/payments';
import { ResourcesCard } from './play/ResourcesCard';
import { longRestDetail, NONE, RestRule } from './play/RestRule';
import { restActions } from './play/restActions';
import { spellLookups } from './play/spellLookups';
import {
  BAND_FILL,
  CUE_TONE,
  FIVE,
  FLUSH,
  H2,
  HELP,
  LINK,
  NAME,
  ROW,
  ROW_ACTIONS,
  ROW_NAME,
  ROW_NAME_WIDE,
  RULES,
  STEP,
  TILE,
  TILE_LABEL,
  TOGGLE,
  TOGGLE_OFF,
  WORN_TILE,
} from './play/styles';
import { TurnCard } from './play/TurnCard';

// Tests read these from the tab.
export { HP_SETTLE_MS, hpSpeech };

export function Component() {
  const { sheet, built: builtSheet, doc, update } = useOutletContext<CharacterSheetState>();
  const { registry, entities, spellsMissing, spellPacks, spellsSettling } = useSpellData(
    sheet,
    doc,
  );
  // Keyed by character, so a settling HP line is only ever about the one it
  // was for; leaving the tab or the character drops one still settling.
  const hpKey = `hp:${doc?.id ?? ''}`;
  useEffect(() => () => cancelAnnouncement(hpKey), [hpKey]);
  // Healing off 0 HP (here or via another action) drops any waiting death save prompt.
  const alive = doc !== null && doc.play.currentHp > 0;
  useEffect(() => {
    if (alive) cancelHeldDeathSave();
  }, [alive]);
  // The cues' "Ignore once", for as long as the tab is open.
  const ignore = useIgnoreOnce(JSON.stringify(doc?.play.conditions ?? []));
  const initiativeRoll = useRollMoment();
  const quickHold = useQuickRollHold();
  const hpTip = useTip('hp-exact');
  const rulesTip = useTip('tap-for-rules');
  const hpNumber = useRef<HTMLButtonElement>(null);
  // The rest whose sheet asks which effects it ends, kept as the sheet closes.
  const [restAsked, setRestAsked] = useState<{ rest: 'short' | 'long'; open: boolean }>({
    rest: 'short',
    open: false,
  });
  // The rest card's rule chip opened, if one is: its sheet sets the rule here.
  const [ruleOpen, setRuleOpen] = useState<TableRuleId | null>(null);
  const restId = useId();
  const [hpSheet, setHpSheet] = useState<{ open: boolean; mode: HpMode }>({
    open: false,
    mode: 'damage',
  });
  const hpSheetFrom = useRef<HTMLElement>(null);
  // The HP card's cues for damage, healing and temp HP. A change made while
  // the HP sheet or the rest sheet covers the card plays as the sheet goes.
  const hpCues = useHpCues({
    id: doc?.id ?? '',
    currentHp: doc?.play.currentHp ?? 0,
    tempHp: doc?.play.tempHp ?? 0,
    follows: doc?.play.hpInitialized === false,
    hold: hpSheet.open || restAsked.open,
  });
  // When a Use that starts an effect last turned into End, or back: the
  // button changes under the finger, so a second tap within a second is the
  // same tap, not an undo.
  const startedAt = useRef(new Map<string, number>());
  const conditionEntry = useConditionEntry(registry, doc?.rulesVersion ?? '2024');
  if (sheet === null || doc === null) return <p className="text-body text-ink-muted">Deriving…</p>;

  const {
    spellEntity,
    spellLevelOf,
    spellConcentrationOf,
    spellCastEconomy,
    hasSpellAttack,
    spellRange,
    spellHasVerbal,
  } = spellLookups({ registry, doc });

  const play = doc.play;
  const {
    rules,
    hpNow,
    inPlay,
    conditions,
    maxHp,
    speed,
    attackEffects,
    initiativeEffects,
    initiativePenalty,
    effectiveInitiative,
    initiativeTileWear,
    deathEffects,
    against,
    built,
    acUp,
    initiativeUp,
    acDown,
    initiativeDown,
    speedUp,
    speedDown,
    maxHpUp,
    maxHpDown,
    defenses,
    defensesUp,
    overages,
    limits,
    attackChipWear,
    castWear,
    limitWarning,
    dying,
    concentrationEffects,
    concentrationRiders,
    deathRiders,
    rollConcentrationSave,
  } = inForce({ sheet, builtSheet, doc, play, conditionEntry, ignore, registry, entities });
  const { finishRest, healWithHitDie } = restActions({
    sheet,
    doc,
    update,
    entities,
    conditionEntry,
    hpNow,
    maxHp,
  });
  const { rollAttack, attackDamage, weaponTest, extraCritDice, attackCue } = attackRolls({
    sheet,
    doc,
    update,
    ignore,
    inPlay,
    hpNow,
    attackEffects,
  });
  const {
    triggerAction,
    restoreUse,
    paying,
    payWithSlot,
    slotUse,
    payWithHitDie,
    restoreWithSlot,
    usedOf,
    setUsed,
  } = payments({ sheet, doc, play, update, maxHp });
  const { alwaysPrepared, classSpellCast, grantSpellCast, castableSpells } = casting({
    sheet,
    doc,
    update,
    entities,
    hpNow,
    usedOf,
    spellEntity,
    spellLevelOf,
    spellConcentrationOf,
    spellCastEconomy,
    hasSpellAttack,
  });
  const {
    attacksAllowed,
    markSurge,
    powerClaims,
    opportunityInPlay,
    markAttack,
    nextAttack,
    markOnce,
    riderLift,
    weaponDamage,
  } = attackTurn({
    sheet,
    doc,
    play,
    update,
    inPlay,
    weaponTest,
    extraCritDice,
    triggerAction,
    paying,
    slotUse,
    usedOf,
    castableSpells,
  });
  const { hpDelta, openHpSheet, applyFromHpSheet } = hpActions({
    sheet,
    play,
    update,
    hpKey,
    hpSheetFrom,
    setHpSheet,
    hpNow,
    maxHp,
    rollConcentrationSave,
    usedOf,
  });

  const rollInitiative = (from: HTMLElement, promptOnly = false) =>
    (promptOnly ? rollFrom : quickRollFrom)(
      from,
      () =>
        d20Ask(`1d20${fmt(sheet.initiative.value)}`, {
          label: 'Initiative',
          effects: initiativeEffects,
          ignored: ignore.take('initiative', initiativeEffects),
          riders: pricedRollEffects(rollEffects(sheet, { kind: 'initiative' }), sheet, doc.play),
        }),
      initiativeRoll.rolled,
      {
        face: {
          text: signed(effectiveInitiative),
          wear: initiativeTileWear,
          lift: initiativeUp.length + initiativeDown.length > 0,
          down: initiativeDown.length > 0,
        },
      },
    );

  return (
    <div className="flex flex-col gap-4">
      {overages.length > 0 && (
        <OveragesAlert
          sheet={sheet}
          update={update}
          overages={overages}
          entities={entities}
          maxHp={maxHp}
        />
      )}
      {/* Phones: single column with Rests last. Desktop/tablet (>= lg): balanced
          2-column grid with vitals/turn/rests on the left and resources/combat/spells
          on the right, keeping mobile DOM order untouched. */}
      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-2 lg:grid-rows-[auto_1fr] lg:items-start lg:gap-x-6 lg:gap-y-4">
        <div className="flex min-w-0 flex-col gap-4 lg:col-start-1 lg:row-start-1">
          {/* HP: the hero card (DS-001 HitPoints), and what its cues move (HpCues.tsx). */}
          <section ref={hpCues} className={`relative ${cardClass}`}>
            {/* Its name, and temp HP on a chip of its own: on the number's caption
            "+5 temp" had no room and wrapped at 375px. */}
            <div className="mb-2 flex min-h-7 flex-wrap items-center justify-between gap-2">
              <span className="text-ink-muted text-overline uppercase">Hit points</span>
              {/* Defenses sit with what they protect, in Temp HP's own shape. */}
              <span className="-mr-2 flex flex-wrap items-center justify-end">
                <DefensesChip view={defenseView(sheet, defenses)} raisedBy={defensesUp} />
                <button
                  type="button"
                  {...cuePart('chip')}
                  aria-label={play.tempHp > 0 ? `+${play.tempHp} temporary hit points` : undefined}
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
                  <span className="relative">
                    {play.tempHp > 0 ? `+${play.tempHp} temp` : 'Temp HP'}
                  </span>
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
                  onClick={() => void hpDelta(-5)}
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
                  onClick={() => void hpDelta(-1)}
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
                {/* `stat` under 360px and `stat-hero` from there: three-digit HP
                between two 94px button pairs has about 50px at 320
                (A11Y-002). The total may break before "/ max" and nowhere
                else: kept on one line whole, even a two-digit total would
                push the heal pair onto a line of its own at 320px. */}
                <div
                  {...cuePart('readout')}
                  className="text-stat tabular-nums min-[360px]:text-stat-hero"
                >
                  {/* Red while dying. The cues' tallies sit beside its digits. */}
                  <span
                    {...cuePart('number')}
                    className={`relative inline-block origin-[50%_85%] ${dying ? 'text-danger' : ''}`}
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
                {maxHp.source !== undefined && (
                  <div className="text-caption text-guide">max halved</div>
                )}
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
                  const left = total - (play.hitDiceSpent[die] ?? 0);
                  return (
                    <button
                      key={die}
                      type="button"
                      aria-label={`Spend a ${die} hit die, ${left} left`}
                      title={`Spend a hit die (${die})`}
                      disabled={left <= 0}
                      onClick={() => healWithHitDie(die)}
                      className="min-h-6 whitespace-nowrap rounded-chip bg-surface-raised px-2 text-ink tabular-nums hover:bg-surface-hover unavailable:bg-surface-raised unavailable:text-ink-faint"
                    >
                      <b>{Math.max(0, left)}</b> of {total} {die}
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
                    {maxHp.source} halves it to{' '}
                    <strong className="tabular-nums">{maxHp.value}</strong>. Exhaustion&apos;s
                    sheet, from the condition strip, can switch that off.
                  </p>
                ) : undefined}
              </BreakdownSheet>
            </div>
            <GlowCue />
          </section>

          {/* Death saves */}
          {dying && (
            <DeathSaves
              play={play}
              update={update}
              deathEffects={deathEffects}
              deathRiders={deathRiders}
              ignore={ignore}
            />
          )}

          {/* Core tiles: one strip, its cells divided by `line` hairlines. */}
          <section className={`@container text-center ${FLUSH}`}>
            <div className="grid grid-cols-2 @min-[18rem]:grid-cols-4">
              {/* A raised cell takes a green edge, which a condition on it gives up,
              and a mark centred on its bottom right corner (the buffs canvas,
              round 7). Tap Armor Class or Speed for the sum. */}
              <BreakdownSheet
                title={`Armor Class (${sheet.acFormulaLabel})`}
                value={sheet.ac}
                built={built.ac}
                onOverride={(v) =>
                  update((d) => {
                    if (v === null) delete d.overrides.ac;
                    else d.overrides.ac = { value: v };
                  })
                }
                trigger={
                  <button
                    type="button"
                    className={`${WORN_TILE} rounded-tl-card @min-[18rem]:rounded-bl-card`}
                  >
                    <ChipFace
                      surface="cell"
                      wear={NOT_WORN}
                      rolls={0}
                      showing={false}
                      lift={acUp.length + acDown.length > 0}
                      down={acDown.length > 0}
                    >
                      <span className="block text-stat tabular-nums">{sheet.ac.value}</span>
                      <span className={`block ${TILE_LABEL}`}>
                        Armor Class{sheet.ac.overridden ? ' •' : ''}
                        {acUp.length > 0 && (
                          <span className="sr-only">, raised by {acUp.join(', ')}</span>
                        )}
                        {acDown.length > 0 && (
                          <span className="sr-only">, lowered by {acDown.join(', ')}</span>
                        )}
                      </span>
                    </ChipFace>
                  </button>
                }
              >
                {sheet.acNotCounted.length > 0 ? (
                  <ul aria-label="Not counted" className="flex flex-col gap-1 text-caption">
                    {sheet.acNotCounted.map((n) => (
                      <li key={`${n.label}:${n.why}`} className="text-ink-muted">
                        Not counted: {n.label} ({n.value}),{' '}
                        {n.why === 'lower'
                          ? 'lower than the AC that counts'
                          : n.why === 'floor'
                            ? 'a floor under an AC already higher'
                            : n.why === 'untrained'
                              ? 'no shield training'
                              : 'the override stands in for it'}
                      </li>
                    ))}
                  </ul>
                ) : undefined}
              </BreakdownSheet>
              <button
                type="button"
                onClick={(event) => rollInitiative(event.currentTarget)}
                {...quickHold((el) => rollInitiative(el, true))}
                className={`${WORN_TILE} rounded-tr-card border-line border-l @min-[18rem]:rounded-tr-none`}
              >
                <ChipFace
                  surface="cell"
                  wear={initiativeTileWear}
                  rolls={initiativeRoll.rolls}
                  showing={initiativeRoll.showing}
                  lift={initiativeUp.length + initiativeDown.length > 0}
                  down={initiativeDown.length > 0}
                >
                  <span className="cx-ink block text-roll text-stat tabular-nums">
                    {signed(effectiveInitiative)}
                    {initiativePenalty !== 0 && (
                      <span className="cx-ink ml-1.5 align-middle font-normal text-body text-ink-muted line-through">
                        <span className="sr-only">, down from </span>
                        {signed(sheet.initiative.value)}
                      </span>
                    )}
                  </span>
                  <span
                    className={`cx-ink flex items-center justify-center gap-0.75 ${TILE_LABEL}`}
                  >
                    Initiative <D20Icon size={14} className="shrink-0" />
                    {initiativeUp.length > 0 && (
                      <span className="sr-only">, raised by {initiativeUp.join(', ')}</span>
                    )}
                    {initiativeDown.length > 0 && (
                      <span className="sr-only">, lowered by {initiativeDown.join(', ')}</span>
                    )}
                  </span>
                </ChipFace>
              </button>
              <BreakdownSheet
                title="Speed"
                value={{ ...sheet.speedWalk, value: speed.value }}
                built={built.speedWalk}
                onOverride={(v) =>
                  update((d) => {
                    if (v === null) delete d.overrides['speed.walk'];
                    else d.overrides['speed.walk'] = { value: v };
                  })
                }
                trigger={
                  <button
                    type="button"
                    className={`${WORN_TILE} rounded-bl-card border-line border-t @min-[18rem]:rounded-bl-none @min-[18rem]:border-t-0 @min-[18rem]:border-l`}
                  >
                    <ChipFace
                      surface="cell"
                      wear={conditionWear(conditions, speed.sources)}
                      rolls={0}
                      showing={false}
                      lift={speedUp.length + speedDown.length > 0}
                      down={speedDown.length > 0}
                    >
                      <span className="block text-stat tabular-nums">
                        {speed.value}
                        <small className="cx-ink ml-0.5 font-semibold text-[0.875rem] text-ink-muted tracking-normal">
                          ft
                        </small>
                        {speed.value < sheet.speedWalk.value && (
                          <span className="cx-ink ml-1.5 align-middle font-normal text-body text-ink-muted line-through">
                            <span className="sr-only">, down from </span>
                            {sheet.speedWalk.value}
                          </span>
                        )}
                      </span>
                      <span className={`cx-ink block ${TILE_LABEL}`}>
                        Speed{sheet.speedWalk.overridden ? ' •' : ''}
                        {speed.sources.length > 0 && (
                          <span
                            className={`cx-ink ${speed.value < sheet.speedWalk.value ? 'text-guide' : ''}`}
                          >
                            {' '}
                            · {speed.sources.join(', ')}
                          </span>
                        )}
                        {speedUp.length > 0 && (
                          <span className="sr-only">, raised by {speedUp.join(', ')}</span>
                        )}
                        {speedDown.length > 0 && (
                          <span className="sr-only">, lowered by {speedDown.join(', ')}</span>
                        )}
                      </span>
                    </ChipFace>
                  </button>
                }
              >
                {speed.value !== sheet.speedWalk.value || sheet.otherSpeeds.length > 0 ? (
                  <div className="flex flex-col gap-1 text-caption">
                    {speed.value !== sheet.speedWalk.value && (
                      <p>
                        Walking {sheet.speedWalk.value} ft., then {speed.sources.join(', ')}:{' '}
                        <strong className="tabular-nums">{speed.value} ft.</strong>
                      </p>
                    )}
                    {sheet.otherSpeeds.map((o) => (
                      <p key={o.mode} className="text-ink-muted">
                        <span className="capitalize">{o.mode}</span> {o.value} ft.: {o.origin}
                      </p>
                    ))}
                  </div>
                ) : undefined}
              </BreakdownSheet>
              <div className={`${TILE} border-line border-t border-l @min-[18rem]:border-t-0`}>
                <div className="text-stat tabular-nums">{signed(sheet.profBonus.value)}</div>
                <div className={TILE_LABEL}>Proficiency</div>
              </div>
            </div>
          </section>

          {/* Under the strip, what conditions say about it: initiative's cue, and
          attacks against the character, which their sheet cannot roll and so
          only states. */}
          {(effectLines(initiativeEffects).length > 0 ||
            noteLines(initiativeEffects).length > 0 ||
            against.length > 0 ||
            sheet.cues.length > 0) && (
            <section className="-mt-2 flex flex-col gap-1">
              {/* What the effects in play say with nothing to work out: a help, a
              ward, a cost, a fact. Each names what says it. */}
              {sheet.cues.length > 0 && (
                <ul aria-label="From effects in play" className="flex flex-col gap-0.5 px-1">
                  {sheet.cues.map((cue) => {
                    const { Icon, className } = CUE_TONE[cue.tone];
                    return (
                      <li
                        key={`${cue.origin}:${cue.text}`}
                        className={`flex gap-1.5 text-caption ${className}`}
                      >
                        <Icon size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
                        <span>
                          {cue.text}: {cue.origin}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
              <RollEffectCue
                heading="Initiative"
                lines={effectLines(initiativeEffects)}
                notes={noteLines(initiativeEffects)}
                rolls="initiative roll"
                ignored={ignore.armed('initiative')}
                onIgnore={() => ignore.toggle('initiative')}
              />
              {against.length > 0 && (
                <ul aria-label="Attacks against you" className={`flex flex-col ${HELP}`}>
                  {against.map((line) => (
                    <li key={line.text}>
                      {line.text}: {line.sources.join(', ')}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {/* Inspiration + concentration */}
          <section className="flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={play.inspiration}
              onClick={() => update((d) => void (d.play.inspiration = !d.play.inspiration))}
              className={`${TOGGLE} ${play.inspiration ? 'bg-guide-soft text-guide' : TOGGLE_OFF}`}
              title={
                doc.rulesVersion === '2024'
                  ? 'Heroic Inspiration: spend it to reroll a die you just rolled'
                  : 'Inspiration: spend it for advantage on an attack, save or check'
              }
            >
              {/* Filled while held: a change of shape as well as colour. */}
              <Star
                size={16}
                fill={play.inspiration ? 'currentColor' : 'none'}
                className="shrink-0"
              />
              <span className="truncate">Inspiration</span>
              <span aria-hidden="true" className={play.inspiration ? 'font-bold' : 'font-normal'}>
                {play.inspiration ? 'On' : 'Off'}
              </span>
            </button>
            <button
              type="button"
              aria-pressed={play.concentratingOn !== undefined}
              onClick={async () => {
                if (play.concentratingOn !== undefined) {
                  update((d) => void setConcentration(d.play, undefined, hpNow));
                  return;
                }
                const label = await askText({
                  title: 'Concentrating on…',
                  placeholder: 'For example, Bless',
                });
                if (label !== null && label.trim() !== '') {
                  update((d) => void setConcentration(d.play, { label: label.trim() }, hpNow));
                }
              }}
              // Sized by its content, so a spell's whole name shows, on a line of
              // its own where it does not fit beside Inspiration.
              className={`${TOGGLE} ${
                play.concentratingOn !== undefined ? 'bg-arcane-soft py-1 text-arcane' : TOGGLE_OFF
              }`}
              title="Concentration: tap to set or clear"
            >
              <Brain size={16} className="shrink-0" />
              {play.concentratingOn !== undefined ? (
                // On, the spell's name takes the place of the word On (DS-001
                // ToggleChip). The name to hear says the same in a sentence.
                <span className="min-w-0 wrap-anywhere">
                  <span aria-hidden="true">Concentrating:</span>{' '}
                  <span className="sr-only">Concentrating on</span>{' '}
                  <span className="font-bold">{play.concentratingOn.label}</span>
                </span>
              ) : (
                <>
                  <span className="truncate">Concentration</span>
                  <span aria-hidden="true" className="font-normal">
                    Off
                  </span>
                </>
              )}
            </button>
            {play.concentratingOn !== undefined && (
              <div className="basis-full">
                <RollEffectCue
                  heading="Concentration saves"
                  lines={effectLines(concentrationEffects, concentrationRiders.advantage)}
                  notes={noteLines(concentrationEffects)}
                  rolls="concentration save"
                  ignored={ignore.armed('concentration')}
                  onIgnore={() => ignore.toggle('concentration')}
                />
              </div>
            )}
          </section>

          {/* Turn tracker: action economy. */}
          <TurnCard
            sheet={sheet}
            play={play}
            update={update}
            hpNow={hpNow}
            attacksAllowed={attacksAllowed}
          />
        </div>

        <div className="flex min-w-0 flex-col gap-4 empty:hidden lg:col-start-2 lg:row-start-1 lg:row-span-2">
          {/* Resources with pips */}
          {sheet.resources.length > 0 && (
            <ResourcesCard
              sheet={sheet}
              play={play}
              update={update}
              usedOf={usedOf}
              setUsed={setUsed}
            />
          )}

          {/* Attacks */}
          {sheet.attacks.length > 0 && (
            <section className="flex flex-col gap-1.5">
              <h2 className={H2}>Attacks</h2>
              {limitWarning("Can't take actions", limits.noActions)}
              {attackCue()}
              <div className={`@container ${openListClass}`}>
                {sheet.attacks.map((a, index) => {
                  const before = built.attacks.find((b) =>
                    a.weaponId !== undefined ? b.weaponId === a.weaponId : b.label === a.label,
                  );
                  const lift = attackLift(a, before);
                  const drop = attackDrop(a, before);
                  return (
                    <div
                      // biome-ignore lint/suspicious/noArrayIndexKey: disambiguates duplicate or custom attacks sharing a label
                      key={`${a.weaponId ?? a.label}:${index}`}
                      className={`min-h-15 ${ROW} py-2 pr-3 pl-4`}
                    >
                      <div className="min-w-0 flex-1 basis-18">
                        {(() => {
                          const info = weaponInfoEntries(
                            registry,
                            a.label,
                            a.properties,
                            doc.rulesVersion,
                          );
                          return info !== undefined ? (
                            <FeatureInfoSheet
                              title={a.label}
                              entries={info}
                              trigger={
                                <button
                                  type="button"
                                  className={`min-h-6 max-w-full text-left text-body-strong ${NAME} ${RULES} underline-offset-4`}
                                >
                                  {a.label}
                                </button>
                              }
                            />
                          ) : (
                            <div className={`text-body-strong ${NAME}`}>{a.label}</div>
                          );
                        })()}
                        <div className={`text-caption text-ink-muted ${NAME}`}>
                          {attackSubtitle(a)}
                        </div>
                      </div>
                      {/* Drops under the name rather than squeezing it: a versatile
                    weapon with a damage rider carries four chips, which is one
                    more than a narrow phone fits on a line. */}
                      <div className={`${ROW_ACTIONS} gap-1.5`}>
                        <RollChip
                          expr={`1d20${fmt(a.toHit.value)}`}
                          display={signed(a.toHit.value)}
                          label={`${a.label} attack`}
                          variant="d20"
                          roller={rollAttack(
                            a.toHit.value,
                            `${a.label} attack`,
                            weaponTest(a),
                            a.label,
                            powerClaims(a),
                          )}
                          wear={attackChipWear}
                          raisedBy={lift.hit ? raisedBy(a.toHit, before?.toHit) : []}
                          loweredBy={drop.hit}
                          onRolled={() => markAttack(a.label)}
                          damageAfter={{
                            expr: a.damage,
                            label: damageLabel(a.label, a.damageType),
                            withAttack: attackDamage(a.label, extraCritDice(a, a.damage)),
                            ask: weaponDamage(
                              a,
                              a.damage,
                              damageLabel(a.label, a.damageType),
                              a.extraDamage,
                            ),
                          }}
                          nextAttack={nextAttack}
                        />
                        {/* Damage asks first (the damage prompt): the riders roll
                      in there, each type apart, since a target immune to fire
                      still takes the slashing, so they have no chips of their
                      own to roll twice by mistake. An effect's rider raises
                      the chips it rolls with. */}
                        <RollChip
                          expr={a.damage}
                          label={damageLabel(a.label, a.damageType)}
                          variant="damage"
                          raisedBy={[
                            ...(lift.damage ? lift.damageBy : []),
                            ...riderLift(a, lift.riders),
                          ]}
                          loweredBy={drop.damage}
                          withAttack={attackDamage(a.label, extraCritDice(a, a.damage))}
                          damagePrompt={weaponDamage(
                            a,
                            a.damage,
                            damageLabel(a.label, a.damageType),
                            a.extraDamage,
                          )}
                        />
                        {a.versatileDamage !== undefined && (
                          <RollChip
                            expr={a.versatileDamage}
                            label={`${damageLabel(a.label, a.damageType)} (two-handed)`}
                            variant="damage"
                            raisedBy={[
                              ...(lift.versatile ? lift.damageBy : []),
                              ...riderLift(a, lift.riders),
                            ]}
                            loweredBy={drop.versatile}
                            withAttack={attackDamage(a.label, extraCritDice(a, a.versatileDamage))}
                            damagePrompt={weaponDamage(
                              a,
                              a.versatileDamage,
                              `${damageLabel(a.label, a.damageType)} (two-handed)`,
                              a.extraDamage,
                            )}
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Action economy */}
          {sheet.actions.length > 0 && (
            <section className="flex flex-col gap-1.5">
              <h2 className={H2}>Actions</h2>
              {/* One tip at a time: this one waits for the HP card's to go. */}
              {rulesTip.shown && !hpTip.shown && (
                <Tip onDismiss={rulesTip.dismiss}>Tap a name for its rules.</Tip>
              )}
              <div className="flex flex-wrap gap-1.5">
                {sheet.actions.map((a) => {
                  const info = findFeatureInfo(sheet.features, a.label, a.origin);
                  // Damage added to a hit once a turn (Sneak Attack): rolled here,
                  // it is marked used for the turn, as the damage prompt marks it.
                  const once = a.roll !== undefined && oncePerTurn(entriesText(info?.entries));
                  // Action Surge: one more action, so one more Attack action's attacks.
                  const surges = capabilityKey(a.label) === 'action surge';
                  // What it spends: a use of the pool sharing its name, and the pool
                  // its cost names. See `actionUse`.
                  const use = actionUse(a, sheet.resources, usedOf, paying);
                  // What its Use puts in play (Rage, Innate Sorcery), and that
                  // effect while it lasts, when the Use button becomes End.
                  const starts = namedStart(a, doc);
                  const started =
                    starts === undefined
                      ? undefined
                      : inPlay.find((e) => e.mine === true && answersTo(e, starts.name));
                  const rowKey = `${a.origin}:${a.label}:${a.economy}`;
                  const recent = () => Date.now() - (startedAt.current.get(rowKey) ?? 0) < 1000;
                  const stamp = () => startedAt.current.set(rowKey, Date.now());
                  // Using it marks the right slice of the turn and spends the pips,
                  // and puts in play what it starts, in the same update.
                  const trigger = async (from: HTMLElement | null = null) => {
                    if (use.slot !== undefined) {
                      payWithSlot(from, a.label, a.economy, use.spends, use.slot, rowKey);
                      return;
                    }
                    if (use.hitDie !== undefined) {
                      payWithHitDie(from, a.label, a.economy, use.spends, use.hitDie, rowKey);
                      return;
                    }
                    if (starts === undefined) {
                      triggerAction(a.economy, use.spends, a.label, use.regains, (d) => {
                        if (once) markOnce(d, rowKey, opportunityInPlay());
                        if (surges) markSurge(d);
                      });
                      return;
                    }
                    if (recent()) return;
                    const focus = play.concentratingOn?.label;
                    if (starts.endsConcentration && focus !== undefined) {
                      // It names what you would lose, and only asks when there is something.
                      const pick = await askChoice({
                        title: `Start ${a.label}?`,
                        detail: `You cannot concentrate while raging, so this ends ${focus}.`,
                        options: [
                          { id: 'start', label: `${a.label} and end ${focus}` },
                          { id: 'keep', label: 'Keep concentrating' },
                        ],
                      });
                      if (pick !== 'start') return;
                    }
                    stamp();
                    triggerAction(a.economy, use.spends, a.label, use.regains, (d) => {
                      if (starts.endsConcentration) setConcentration(d.play, undefined, hpNow);
                      applyEffect(d.play, starts.build(randomId()), hpNow);
                    });
                  };
                  const end = () => {
                    if (started === undefined || recent()) return;
                    stamp();
                    update(
                      (d) => void endEffect(d.play, started.id, hpNow),
                      `Ended ${started.name}`,
                    );
                  };
                  // A named start with no uses left says so, rather than a dead Use.
                  const noneLeft = starts !== undefined && use.disabled;
                  const useWord = noneLeft ? 'None left' : 'Use';
                  const useVerb = noneLeft ? 'None left of' : 'Use';
                  // Incapacitating conditions stop actions/bonus actions/reactions.
                  // A rider takes none of those.
                  const blocked = a.economy === 'none' ? [] : limits.noActions;
                  const economyLabel =
                    a.economy === 'bonus'
                      ? 'bonus action'
                      : a.economy === 'reaction'
                        ? 'reaction'
                        : 'action';
                  // A feature with a chip per slot (summon with an action, command with a
                  // bonus action) shows the same name twice, so each says its slot.
                  const sharesName =
                    sheet.actions.filter((b) => b.origin === a.origin && b.label === a.label)
                      .length > 1;
                  const slot = sharesName
                    ? economyLabel.charAt(0).toUpperCase() + economyLabel.slice(1)
                    : undefined;
                  const mechanics = [
                    slot,
                    a.note,
                    a.save !== undefined
                      ? `${a.save.dc === undefined ? '' : `DC ${a.save.dc} `}${a.save.targetAbility.toUpperCase()} save`
                      : undefined,
                    ...use.caption,
                  ]
                    .filter((s) => s !== undefined)
                    .join(' · ');
                  const name =
                    info !== undefined ? (
                      <FeatureInfoSheet
                        title={info.title}
                        subtitle={[a.origin, mechanics].filter((s) => s !== '').join(' · ')}
                        entries={info.entries}
                        trigger={
                          <button
                            type="button"
                            className={`min-h-6 text-left ${RULES} underline-offset-4`}
                          >
                            {a.label}
                          </button>
                        }
                      />
                    ) : (
                      a.label
                    );
                  return (
                    <span
                      key={rowKey}
                      // Ink, whatever the economy: green and blue outlines read as
                      // statuses, and colour alone is no way to say which slot an
                      // action spends (DS-001 TurnTracker). The Use button's
                      // title says it.
                      className={`flex flex-col ${FLUSH} px-3 py-1.5`}
                    >
                      {/* With large text, Use or the roll wraps under the name. */}
                      <span className="flex flex-wrap items-center gap-1.5">
                        {name}
                        {blocked.length > 0 && (
                          <span
                            className="text-guide"
                            title={`${blocked.join(', ')}: you normally can't take ${
                              a.economy === 'action' ? 'an' : 'a'
                            } ${economyLabel}`}
                          >
                            <AlertTriangle size={14} />
                            {/* lucide hides the icon, so without this nothing is read. */}
                            <span className="sr-only">
                              {`${blocked.join(', ')}: you normally can't take ${
                                a.economy === 'action' ? 'an' : 'a'
                              } ${economyLabel}`}
                            </span>
                          </span>
                        )}
                        {a.roll !== undefined ? (
                          <RollChip
                            expr={a.roll}
                            label={a.label}
                            variant={
                              a.heals === true ? 'heal' : a.plainDice === true ? 'dice' : 'damage'
                            }
                            // The dice still roll; only a use it can pay for is recorded.
                            // A once-a-turn one is marked used either way, as the damage
                            // prompt marks it: on an opportunity attack's turn when one is
                            // in play.
                            onRolled={
                              use.noButton || use.disabled
                                ? once
                                  ? () =>
                                      update(
                                        (d) => markOnce(d, rowKey, opportunityInPlay()),
                                        `Used ${a.label}`,
                                      )
                                  : undefined
                                : () => void trigger()
                            }
                            // Damage with no save is added to a hit (Sneak Attack, a
                            // smite), so a crit doubles it; a save's (Breath Weapon)
                            // is no attack's.
                            withAttack={a.save === undefined ? attackDamage() : undefined}
                          />
                        ) : started !== undefined ? (
                          <Button
                            variant="outline"
                            size="sm"
                            aria-label={`End ${a.label}`}
                            onClick={end}
                            className="-my-1.5"
                            title={`End ${started.name}: what it does stops, and the use stays spent`}
                          >
                            End
                          </Button>
                        ) : use.noButton ? null : (
                          <Button
                            variant="outline"
                            size="sm"
                            // Its name starts with what it shows (WCAG 2.5.3).
                            aria-label={
                              slot === undefined
                                ? `${useVerb} ${a.label}`
                                : `${useVerb} ${a.label}, ${economyLabel}`
                            }
                            onClick={(event) => void trigger(event.currentTarget)}
                            disabled={use.disabled}
                            className="-my-1.5"
                            title={use.title}
                          >
                            {useWord}
                          </Button>
                        )}
                        {use.paid !== undefined && (
                          <Button
                            variant="outline"
                            size="sm"
                            aria-label={use.paid.ariaLabel}
                            onClick={() =>
                              use.paid !== undefined &&
                              triggerAction(a.economy, use.paid.spends, a.label)
                            }
                            disabled={use.paid.disabled}
                            className="-my-1.5"
                            title={use.paid.title}
                          >
                            {use.paid.label}
                          </Button>
                        )}
                        {use.restore !== undefined && (
                          <Button
                            variant="outline"
                            size="sm"
                            aria-label={use.restore.ariaLabel}
                            onClick={(event) => {
                              const { restore } = use;
                              if (restore === undefined) return;
                              if (restore.slot !== undefined) {
                                restoreWithSlot(event.currentTarget, restore, rowKey);
                              } else restoreUse(restore);
                            }}
                            disabled={use.restore.disabled}
                            className="-my-1.5"
                            title={use.restore.title}
                          >
                            Restore
                          </Button>
                        )}
                      </span>
                      {mechanics !== '' && (
                        <span className="text-caption text-ink-muted">{mechanics}</span>
                      )}
                      {/* Rage in heavy armor: said, never stopped. */}
                      {starts?.inHeavyArmor !== undefined && sheet.heavyArmor !== undefined && (
                        <span className="flex gap-1.5 text-caption text-guide">
                          <AlertTriangle size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
                          {`${sheet.heavyArmor}: ${starts.inHeavyArmor}`}
                        </span>
                      )}
                    </span>
                  );
                })}
              </div>
            </section>
          )}

          {/* Passive combat options: things you can always do (Extra Attack,
          Magic Resistance, …) that aren't already a limited-use action chip
          above. Race traits live nested inside the race card, so the collector
          walks named sub-entries too. */}
          <CombatOptions sheet={sheet} />

          {spellsMissing && <PackProblem packs={spellPacks} what="spell details" />}

          {/* Spell slots (spend/restore) — the leveled pool is character-wide,
          so render its pips only on the first casting class. */}
          {sheet.spellcasting.map((sc, scIdx) => (
            <section key={sc.classUid} className={cardClass}>
              <div className="mb-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <span className="text-heading">{sc.className} spellcasting</span>
                <span className="flex flex-wrap gap-1">
                  <SaveDcBadge
                    value={sc.saveDc.value}
                    raisedBy={saveDcRaisedBy(sc, built)}
                    loweredBy={saveDcLoweredBy(sc, built)}
                  />
                  <Badge tone="arcane">
                    Attack <strong>{signed(sc.attackMod.value)}</strong>
                  </Badge>
                </span>
              </div>
              <NoSpellsCue sheet={sheet} className="mb-2" />
              <SpellSlots
                block={sc}
                play={play}
                update={update}
                showSlots={
                  scIdx === sheet.spellcasting.findIndex((b) => b.slots.some((n) => n > 0))
                }
                shared={sheet.spellcasting.length > 1}
              />

              {/* Known / prepared spells, castable right here */}
              {(() => {
                const state = doc.spellcasting[sc.classUid];
                if (state === undefined || state.known.length === 0) return null;
                const preparedUids = new Set(
                  state.prepared.map((r) => `${r.name}|${r.source}`.toLowerCase()),
                );
                // A class that prepares its spells casts those here, and a
                // wizard's unprepared rituals as rituals; the rest wait on Spells,
                // a tap from preparing. A cantrip is never prepared, always cast,
                // and a spell whose level no file says yet stays, as it was.
                const prepares = sc.mode === 'prepared' || sc.mode === 'spellbook';
                let unprepared = 0;
                const rows = state.known.flatMap((ref) => {
                  const entity = spellEntity(ref.name, ref.source);
                  const prepared =
                    !prepares ||
                    typeof entity?.level !== 'number' ||
                    entity.level === 0 ||
                    preparedUids.has(`${ref.name}|${ref.source}`.toLowerCase());
                  const ritual = ritualWay(sheet, sc, entity, doc.rulesVersion, prepared);
                  if (prepared || ritual === 'only') return [{ ref, entity, ritual }];
                  // Always prepared too: its grant's row below casts it.
                  if (!alwaysPrepared.has(ref.name.toLowerCase())) unprepared += 1;
                  return [];
                });
                // Sorted by level (cantrips first), then name — not alphabetically.
                rows.sort(
                  (a, b) =>
                    spellLevelOf(a.ref.name, a.ref.source) -
                      spellLevelOf(b.ref.name, b.ref.source) ||
                    a.ref.name.localeCompare(b.ref.name),
                );
                // A leveled spell ready to cast, else the line below says none is
                // prepared: an always-prepared grant's row counts.
                const anyPrepared =
                  alwaysPrepared.size > 0 ||
                  rows.some((r) => r.ritual !== 'only' && r.entity?.level !== 0);
                return (
                  <div className="@container mt-2 flex flex-col gap-1 border-line border-t pt-2">
                    {rows.some((r) => hasSpellAttack(r.entity)) && attackCue('Spell attacks')}
                    {rows.map(({ ref, entity, ritual }) => {
                      const uid = `${ref.name}|${ref.source}`.toLowerCase();
                      const ritualOnly = ritual === 'only';
                      const prepared = preparedUids.has(uid);
                      const tag = prepared ? 'prepared' : ritualOnly ? 'ritual' : undefined;
                      const subtitle = `${sc.className} spell${tag === undefined ? '' : ` · ${tag}`}`;
                      const level = spellLevelOf(ref.name, ref.source);
                      if (entity === undefined && spellsSettling) {
                        return (
                          <PendingSpellRow
                            key={uid}
                            name={ref.name}
                            source={ref.source}
                            version={doc.rulesVersion}
                            subtitle={subtitle}
                            className="min-h-10"
                          />
                        );
                      }
                      // Already running, a concentration spell's dice are the slot it
                      // was cast with, and rolling them spends nothing more.
                      const running = isConcentratingOn(play, ref.name);
                      const hasAttack = hasSpellAttack(entity);
                      const cast = { ...classSpellCast(sc, ref), ritual };
                      return (
                        <div key={uid} className={`min-h-10 ${ROW}`}>
                          <div className={ROW_NAME}>
                            <span className="w-6 shrink-0 text-caption text-ink-muted">
                              {typeof entity?.level !== 'number' ? (
                                <span title="Level unknown: this spell isn't in the downloaded data">
                                  ?<span className="sr-only"> level unknown</span>
                                </span>
                              ) : level === 0 ? (
                                'c'
                              ) : (
                                `L${level}`
                              )}
                            </span>
                            <SpellInfoSheet
                              name={ref.name}
                              source={ref.source}
                              version={doc.rulesVersion}
                              subtitle={subtitle}
                              trigger={
                                <button
                                  type="button"
                                  className={`min-h-6 min-w-0 flex-1 text-left ${NAME} ${RULES} underline-offset-2 ${
                                    ritualOnly ? 'text-ink-muted' : ''
                                  }`}
                                >
                                  {ref.name}
                                  {/* Where the name wraps, `wbr` lets the tag move
                                  to the next line whole rather than break
                                  mid-word, with no space added to the name.
                                  Hidden where the name truncates, since
                                  Chromium breaks at a `wbr` even then. */}
                                  {tag !== undefined && (
                                    <>
                                      <wbr className="@min-[15rem]:hidden" />
                                      <span className="ml-1.5 text-arcane text-caption">{tag}</span>
                                    </>
                                  )}
                                </button>
                              }
                            />
                            {limits.noVerbal.length > 0 && spellHasVerbal(ref.name, ref.source) && (
                              <span
                                className="shrink-0 text-guide"
                                title={`${limits.noVerbal.join(', ')}: you can't speak, and this spell has a verbal component`}
                              >
                                <AlertTriangle size={14} />
                                <span className="sr-only">
                                  {`${limits.noVerbal.join(', ')}: you can't speak, and this spell has a verbal component`}
                                </span>
                              </span>
                            )}
                          </div>
                          <span className={`${ROW_ACTIONS} gap-1`}>
                            <SpellCastChips
                              cast={cast}
                              running={running}
                              runningLevel={play.concentratingOn?.level}
                              attack={
                                hasAttack
                                  ? {
                                      expr: `1d20${fmt(sc.attackMod.value)}`,
                                      display: `Atk ${signed(sc.attackMod.value)}`,
                                      roller: rollAttack(
                                        sc.attackMod.value,
                                        `${ref.name} spell attack`,
                                        {
                                          kind: 'attack',
                                          attack: 'spell',
                                          className: sc.className,
                                          ability: sc.ability,
                                          ...spellRange(entity),
                                        },
                                        ref.name,
                                      ),
                                    }
                                  : undefined
                              }
                              wear={attackChipWear}
                              castWear={castWear}
                              castTitle={
                                level === 0
                                  ? 'Cast cantrip (marks the action economy its casting time uses)'
                                  : 'Cast: choose how to cast it'
                              }
                            />
                          </span>
                        </div>
                      );
                    })}
                    {unprepared > 0 && (
                      <p className="text-caption text-ink-muted">
                        {anyPrepared
                          ? `${String(unprepared)} more not prepared. `
                          : 'No spells prepared. '}
                        {/* Relative to the sheet: Play is its index route. */}
                        <Link to="spells" className={LINK}>
                          Prepare on Spells
                        </Link>
                      </p>
                    )}
                  </div>
                );
              })()}
            </section>
          ))}

          {/* Innate / granted spells — cast per their own rules (no slots) */}
          {sheet.grantedSpells.length > 0 && (
            <section className={cardClass}>
              <div className="mb-1 text-heading">Innate &amp; granted spells</div>
              <div className="@container flex flex-col gap-1">
                {sheet.grantedSpells.some(
                  (g) =>
                    grantCast(g, sheet).attack !== undefined &&
                    hasSpellAttack(spellEntity(g.name, g.source)),
                ) && attackCue('Spell attacks')}
                {sheet.grantedSpells.map((g) => {
                  const entity = spellEntity(g.name, g.source);
                  const subtitle = `${g.origin}${g.usage === 'prepared' ? ' · always prepared' : ''}`;
                  if (entity === undefined && spellsSettling) {
                    return (
                      <PendingSpellRow
                        key={grantRowKey(g)}
                        name={g.name}
                        source={g.source}
                        version={doc.rulesVersion}
                        subtitle={subtitle}
                        className="min-h-11 border-line border-b py-1.5 last:border-b-0"
                      />
                    );
                  }
                  const numbers = grantCast(g, sheet);
                  const attackModifier = numbers.attack;
                  const running = isConcentratingOn(play, g.name);
                  const { cast, remaining, limited } = grantSpellCast(g);
                  const hasAttack = attackModifier !== undefined && hasSpellAttack(entity);
                  // Rolling dice is always allowed, but a spent grant must not go
                  // on marking your action and your concentration: most limited
                  // spells cast through a roll chip rather than the Cast button, so
                  // guarding only the button would leave the limit unenforced for
                  // every one of them.
                  const depleted = remaining !== undefined && remaining <= 0;
                  const usedUp = grantUsedUp(cast, remaining);
                  return (
                    <div
                      key={grantRowKey(g)}
                      className={`min-h-11 ${ROW} border-line border-b py-1.5 last:border-b-0`}
                    >
                      <div className={g.ability !== undefined ? ROW_NAME : ROW_NAME_WIDE}>
                        <SpellInfoSheet
                          name={g.name}
                          source={g.source}
                          version={doc.rulesVersion}
                          subtitle={subtitle}
                          footer={
                            g.added ? <RemoveAddedSpell name={g.name} update={update} /> : undefined
                          }
                          trigger={
                            // Name and badges on one line while there is room;
                            // with large text the badges wrap under the name. An
                            // added spell's mark is too long to share the line
                            // with a short name and its uses, so its badges wrap.
                            <button
                              type="button"
                              className={`flex min-h-6 min-w-0 ${
                                g.ability !== undefined ? 'flex-1' : 'grow'
                              } flex-wrap items-center gap-1.5 text-left ${
                                g.added ? '' : '@min-[15rem]:flex-nowrap'
                              }`}
                            >
                              <span
                                className={`min-w-0 capitalize ${NAME} ${RULES} underline-offset-2`}
                              >
                                {g.name}
                              </span>
                              {g.usage === 'prepared' && (
                                <Badge className="shrink-0">Always prepared</Badge>
                              )}
                              {g.added && (
                                <Badge tone="guide" className="shrink-0">
                                  Outside your class
                                </Badge>
                              )}
                              {remaining !== undefined && limited !== undefined && (
                                <span
                                  title={grantBadgeTitle(g.usage, g.origin, depleted)}
                                  // Uses left of an innate spell are magic's to spend,
                                  // so `arcane`; spent, a neutral badge.
                                  className={`shrink-0 ${badgeClass(depleted ? 'neutral' : 'arcane')}`}
                                >
                                  {remaining}/{limited.max} {grantLimitWords(g.usage)}
                                </span>
                              )}
                            </button>
                          }
                        />
                        <span
                          className={`${
                            g.ability !== undefined ? 'shrink-0' : 'ml-auto min-w-0'
                          } text-caption text-ink-muted`}
                        >
                          {g.ability !== undefined ? g.ability.toUpperCase() : g.origin}
                        </span>
                        {limits.noVerbal.length > 0 && spellHasVerbal(g.name, g.source) && (
                          <span
                            className="shrink-0 text-guide"
                            title={`${limits.noVerbal.join(', ')}: you can't speak, and this spell has a verbal component`}
                          >
                            <AlertTriangle size={14} />
                            <span className="sr-only">
                              {`${limits.noVerbal.join(', ')}: you can't speak, and this spell has a verbal component`}
                            </span>
                          </span>
                        )}
                      </div>
                      <span className={`${ROW_ACTIONS} gap-1`}>
                        {spellSaves(entity).length > 0 && numbers.dc !== undefined && (
                          <Badge tone="arcane">DC {numbers.dc}</Badge>
                        )}
                        <SpellCastChips
                          cast={cast}
                          running={running}
                          runningLevel={play.concentratingOn?.level}
                          usedUp={usedUp}
                          attack={
                            hasAttack
                              ? {
                                  expr: `1d20${fmt(attackModifier)}`,
                                  display: `Atk ${signed(attackModifier)}`,
                                  roller: rollAttack(
                                    attackModifier,
                                    `${g.name} spell attack`,
                                    {
                                      kind: 'attack',
                                      attack: 'spell',
                                      className: g.className,
                                      ability: g.ability,
                                      ...spellRange(entity),
                                    },
                                    g.name,
                                  ),
                                }
                              : undefined
                          }
                          wear={attackChipWear}
                          castWear={castWear}
                          castTitle={
                            cast.block === undefined && limited === undefined
                              ? 'Cast (marks the action economy its casting time uses)'
                              : 'Cast: choose how to cast it'
                          }
                        />
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>

        {/* Rests, last: they end a stretch of play rather than take part in a
          turn, and a long rest should not be a thumb's slip from the slots.
          How long each takes and what a long one heals follow the table's
          rules, each a chip opening its sheet (the Rules board, C). */}
        <section
          aria-labelledby={`${restId}-h`}
          className="flex min-w-0 flex-col gap-2 lg:col-start-1 lg:row-start-2"
        >
          <h2 id={`${restId}-h`} className="sr-only">
            Rests
          </h2>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              // Always a sheet: hit dice to spend, what comes back, and which
              // effects in play the rest ends.
              onClick={() => setRestAsked({ rest: 'short', open: true })}
              className={buttonClass({ variant: 'outline' })}
            >
              <Hourglass size={18} /> Short rest
            </button>
            <button
              type="button"
              onClick={async () => {
                if (inPlay.length > 0) {
                  setRestAsked({ rest: 'long', open: true });
                  return;
                }
                const ok = await askConfirm({
                  title: 'Long rest',
                  detail: longRestDetail(rules.hpOnLongRest),
                  confirmLabel: 'Rest',
                });
                if (ok) finishRest('long', NONE);
              }}
              className={buttonClass({ variant: 'outline' })}
            >
              <Moon size={18} /> Long rest
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <RestRule id="restLength" value={rules.restLength} onOpen={setRuleOpen} />
            <RestRule id="hpOnLongRest" value={rules.hpOnLongRest} onOpen={setRuleOpen} />
          </div>
        </section>
      </div>
      <HpSheet
        open={hpSheet.open}
        mode={hpSheet.mode}
        hp={{ currentHp: play.currentHp, tempHp: play.tempHp, maxHp: maxHp.value }}
        defenses={defenses}
        types={defendedTypes(defenses)}
        onApply={applyFromHpSheet}
        onOpenChange={(open) => setHpSheet((s) => ({ ...s, open }))}
        openedFrom={hpSheetFrom}
      />
      <RuleSheet rule={ruleOpen} onClose={() => setRuleOpen(null)} character={{ doc, update }} />
      <RestSheet
        rest={restAsked.rest}
        length={rules.restLength}
        open={restAsked.open}
        effects={inPlay}
        {...(restAsked.rest === 'long'
          ? { detail: longRestDetail(rules.hpOnLongRest) }
          : {
              short: {
                hp: { current: play.currentHp, max: maxHp.value, temp: play.tempHp },
                hitDice: Object.entries(sheet.hitDice).map(([die, total]) => ({
                  die,
                  total,
                  left: Math.max(0, total - (play.hitDiceSpent[die] ?? 0)),
                })),
                // Worked out only while it is asked; the sheet keeps the first.
                restores: restAsked.open ? shortRestWouldRestore(play, sheet) : [],
                recoveries: slotRecoveries(play, sheet),
                spentSlots: spentSlots(play, sheet),
                extras: restExtras(sheet, doc.rulesVersion),
              },
            })}
        onOpenChange={(open) => setRestAsked((was) => ({ ...was, open }))}
        onRest={(rest, ends, recover, picks) => {
          setRestAsked((was) => ({ ...was, open: false }));
          finishRest(rest, ends, recover, picks);
        }}
      />
    </div>
  );
}
