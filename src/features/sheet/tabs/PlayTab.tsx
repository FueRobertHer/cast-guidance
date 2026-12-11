import {
  Fragment,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useOutletContext } from 'react-router';
import { diceMod } from '@/dice/expr';
import type { TableRuleId } from '@/engine/castGuidance';
import { rollEffects } from '@/engine/playRules';
import { RuleSheet } from '@/features/settings/RuleSheet';
import { scrollBehavior } from '@/lib/motion';
import {
  movedSectionOrder,
  type PlaySectionId,
  setReorderMode,
  setSectionOrder,
  useReorderMode,
  useSectionOrder,
  useShowSaves,
} from '@/lib/playPrefs';
import { quickRollFrom, useQuickRollHold } from '@/lib/quickRoll';
import { signed } from '@/lib/signed';
import { useMediaQuery } from '@/lib/useMediaQuery';
import { cancelAnnouncement } from '@/stores/announcer';
import { rollFrom } from '@/stores/heldRoll';
import { clearHpGlance, hpGlanceStore, watchHpCard } from '@/stores/hpGlance';
import { useRollMoment } from '@/ui/ChipFace';
import { d20Ask, effectLines, noteLines, useIgnoreOnce } from '@/ui/d20Tests';
import { useTip } from '@/ui/Hint';
import { PackProblem } from '@/ui/PackProblem';
import { defendedTypes } from '../effectsInPlay';
import { useHpCues } from '../HpCues';
import { type HpMode, HpSheet } from '../HpSheet';
import { restExtras } from '../hitDieHeal';
import { RestSheet } from '../RestSheet';
import { shortRestWouldRestore, slotRecoveries, spentSlots } from '../rest';
import { pricedRollEffects } from '../rollPrice';
import { useSpellData } from '../spellData';
import type { CharacterSheetState } from '../useCharacterSheet';
import { useConditionEntry } from '../useConditionEntry';
import { ActionsCard } from './play/ActionsCard';
import { AttacksCard } from './play/AttacksCard';
import { attackRolls } from './play/attackRolls';
import { attackTurn } from './play/attackTurn';
import { CombatOptions } from './play/CombatOptions';
import { CoreTiles } from './play/CoreTiles';
import { casting } from './play/casting';
import { hasCombatOptions } from './play/combatOptionCards';
import { DeathSaves } from './play/DeathSaves';
import { GrantedSpellsCard } from './play/GrantedSpellsCard';
import { resourcePools } from './play/grantPools';
import { HpCard } from './play/HpCard';
import { cancelHeldDeathSave, HP_SETTLE_MS, hpSpeech } from './play/hp';
import { hpActions, type OwedLater, type OwedSoon, type PlayNow } from './play/hpActions';
import { InspirationConcentration } from './play/InspirationConcentration';
import { inForce } from './play/inForce';
import { OveragesAlert } from './play/OveragesAlert';
import { PlayQuickJump } from './play/PlayQuickJump';
import { type PlayReorder, PlayReorderContext } from './play/PlaySection';
import { payments } from './play/payments';
import { QuickSavesCard } from './play/QuickSavesCard';
import { ReorderBanner } from './play/ReorderBanner';
import { ResourcesCard } from './play/ResourcesCard';
import { RestsCard } from './play/RestsCard';
import { restActions } from './play/restActions';
import { SpellcastingCard } from './play/SpellcastingCard';
import { spellLookups } from './play/spellLookups';
import { useStickyColumn } from './play/stickyColumn';
import { TileCues } from './play/TileCues';
import { TurnCard } from './play/TurnCard';

// Tests read these from the tab.
export { HP_SETTLE_MS, hpSpeech };

/** Tailwind's `lg`, where the tab is two columns and the first one sticks. */
const TWO_COLUMNS = '(min-width: 64rem)';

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
  // The button that asked, which takes focus back as the sheet closes.
  const restFrom = useRef<HTMLElement>(null);
  // The rule a rest sheet's chip opened, if one is: its sheet, over the rest's,
  // sets the rule here. The chip, kept as the sheet closes, takes focus back.
  const [ruleOpen, setRuleOpen] = useState<TableRuleId | null>(null);
  const [ruleFrom, setRuleFrom] = useState<HTMLElement | null>(null);
  const restId = useId();
  const [hpSheet, setHpSheet] = useState<{ open: boolean; mode: HpMode }>({
    open: false,
    mode: 'damage',
  });
  const hpSheetFrom = useRef<HTMLElement>(null);
  // A concentration save lands after the render that asked for it: what it
  // settles against is the newest render's. One the HP sheet's hit owes waits
  // for the sheet to go.
  const playNow = useRef<PlayNow | null>(null);
  const owedAfterSheet = useRef<OwedLater | null>(null);
  const owedSoon = useRef<OwedSoon | null>(null);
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
  const twoColumns = useMediaQuery(TWO_COLUMNS);
  const sticky = useStickyColumn(twoColumns);
  const showSaves = useShowSaves();
  // Reorder mode (DS PlaySection) never outlives a visit: off as Play opens on
  // a character and as it closes. Before the early return, since the sheet
  // menu offers the item even while the sheet shows a data problem instead.
  const charId = doc?.id ?? '';
  // biome-ignore lint/correctness/useExhaustiveDependencies: the character is the trigger; another one ends the mode
  useEffect(() => {
    setReorderMode(false);
    return () => setReorderMode(false);
  }, [charId]);
  const reorderMode = useReorderMode();
  const order = useSectionOrder(charId);
  // As the mode starts, its banner comes into view and its heading takes focus:
  // on a phone the second column starts below the whole first one.
  const reorderHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const heading = reorderHeading.current;
    if (!reorderMode || heading === null) return;
    heading.focus({ preventScroll: true });
    heading.parentElement?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
  }, [reorderMode]);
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
    concentrationAsk,
    rollConcentrationSave,
  } = inForce({ sheet, builtSheet, doc, play, conditionEntry, ignore, registry, entities });
  playNow.current = { charId: doc.id, play, hp: hpNow, ask: concentrationAsk };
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
  // A spell's own pool is on its row in Granted spells, not in Resources.
  const resourceList = resourcePools(sheet);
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
  const { hpDelta, openHpSheet, applyFromHpSheet, askAfterHpSheet } = hpActions({
    sheet,
    play,
    charId: doc.id,
    update,
    hpKey,
    hpSheetFrom,
    hpNumber,
    setHpSheet,
    hpNow,
    maxHp,
    concentrationAsk,
    rollConcentrationSave,
    usedOf,
    playNow,
    owedAfterSheet,
    owedSoon,
  });

  const rollInitiative = (from: HTMLElement, promptOnly = false) =>
    (promptOnly ? rollFrom : quickRollFrom)(
      from,
      () =>
        d20Ask(`1d20${diceMod(sheet.initiative.value)}`, {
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

  // Rests, last: they end a stretch of play rather than take part in a turn,
  // and a long rest should not be a thumb's slip from the slots. Each opens
  // its sheet, which shows the table rules that rest follows. One card, placed
  // by width: last on a phone, at the foot of the first column from `lg`, so
  // focus follows what is seen.
  const rests = (
    <RestsCard
      askRest={(rest, from) => {
        restFrom.current = from;
        setRestAsked({ rest, open: true });
      }}
      restId={restId}
    />
  );

  // The second column's cards, each drawn only with something in it, in the
  // order the player has put them in (DS PlaySection). Keep in mind is worked
  // out here as well as in the card, so an empty one is not counted among
  // the cards to reorder.
  const cards: Record<PlaySectionId, { drawn: boolean; card: () => ReactNode }> = {
    resources: {
      drawn: resourceList.length > 0,
      card: () => (
        <ResourcesCard
          charId={doc.id}
          sheet={sheet}
          pools={resourceList}
          play={play}
          update={update}
          usedOf={usedOf}
          setUsed={setUsed}
        />
      ),
    },
    attacks: {
      drawn: sheet.attacks.length > 0,
      card: () => (
        <AttacksCard
          sheet={sheet}
          doc={doc}
          registry={registry}
          built={built}
          limits={limits}
          attackChipWear={attackChipWear}
          limitWarning={limitWarning}
          rollAttack={rollAttack}
          attackDamage={attackDamage}
          weaponTest={weaponTest}
          extraCritDice={extraCritDice}
          attackCue={attackCue}
          powerClaims={powerClaims}
          markAttack={markAttack}
          nextAttack={nextAttack}
          riderLift={riderLift}
          weaponDamage={weaponDamage}
        />
      ),
    },
    actions: {
      drawn: sheet.actions.length > 0,
      card: () => (
        <ActionsCard
          sheet={sheet}
          doc={doc}
          play={play}
          update={update}
          hpTip={hpTip}
          rulesTip={rulesTip}
          startedAt={startedAt}
          hpNow={hpNow}
          inPlay={inPlay}
          limits={limits}
          attackDamage={attackDamage}
          triggerAction={triggerAction}
          restoreUse={restoreUse}
          paying={paying}
          payWithSlot={payWithSlot}
          payWithHitDie={payWithHitDie}
          restoreWithSlot={restoreWithSlot}
          usedOf={usedOf}
          markSurge={markSurge}
          opportunityInPlay={opportunityInPlay}
          markOnce={markOnce}
        />
      ),
    },
    // Keep in mind: features to remember (Extra Attack, Magic Resistance, …)
    // that aren't already a limited-use action chip above. Race traits live
    // nested inside the race card, so the collector walks named sub-entries too.
    'combat-options': {
      drawn: hasCombatOptions(sheet),
      card: () => <CombatOptions charId={doc.id} sheet={sheet} />,
    },
    // Every casting class's slots and spells, in one card (DS SpellRow).
    spellcasting: {
      drawn: sheet.spellcasting.length > 0,
      card: () => (
        <SpellcastingCard
          blocks={sheet.spellcasting}
          sheet={sheet}
          doc={doc}
          play={play}
          update={update}
          spellsSettling={spellsSettling}
          spellEntity={spellEntity}
          spellLevelOf={spellLevelOf}
          spellConcentrationOf={spellConcentrationOf}
          hasSpellAttack={hasSpellAttack}
          spellRange={spellRange}
          spellHasVerbal={spellHasVerbal}
          built={built}
          limits={limits}
          attackChipWear={attackChipWear}
          castWear={castWear}
          hpNow={hpNow}
          rollAttack={rollAttack}
          attackCue={attackCue}
          alwaysPrepared={alwaysPrepared}
          classSpellCast={classSpellCast}
        />
      ),
    },
    // Innate / granted spells, cast per their own rules (no slots).
    'granted-spells': {
      drawn: sheet.grantedSpells.length > 0,
      card: () => (
        <GrantedSpellsCard
          sheet={sheet}
          doc={doc}
          play={play}
          update={update}
          spellsSettling={spellsSettling}
          spellEntity={spellEntity}
          hasSpellAttack={hasSpellAttack}
          spellRange={spellRange}
          spellHasVerbal={spellHasVerbal}
          limits={limits}
          attackChipWear={attackChipWear}
          castWear={castWear}
          rollAttack={rollAttack}
          attackCue={attackCue}
          grantSpellCast={grantSpellCast}
          usedOf={usedOf}
          setUsed={setUsed}
        />
      ),
    },
  };
  const drawn = order.filter((id) => cards[id].drawn);
  // A move swaps two drawn cards in the whole stored order, never stores only
  // the drawn ones: a card not drawn keeps its place for when it comes back.
  const reorder: PlayReorder = {
    drawn,
    move: (id, by) => setSectionOrder(doc.id, movedSectionOrder(order, drawn, id, by)),
  };
  // A missing spell pack is said just above the first spell card, wherever
  // the player has put it.
  const firstSpells = drawn.find((id) => id === 'spellcasting' || id === 'granted-spells');
  const spellProblem = spellsMissing && (
    <PackProblem key="spells-missing" packs={spellPacks} what="spell details" />
  );

  return (
    <div data-play-tab="" className="flex flex-col gap-4">
      {/* On a phone, a pill for each part below, in the order they are drawn
          (DS PlaySection). It reads them from the page: each part's section
          has a `play-` id, and the second column's cards are the children
          of `data-play-other`, which it watches. */}
      <PlayQuickJump />
      {overages.length > 0 && (
        <OveragesAlert
          sheet={sheet}
          update={update}
          overages={overages}
          entities={entities}
          maxHp={maxHp}
        />
      )}
      {/* A phone: one column, Rests last. From `lg`: two, vitals, the turn and
          Rests in the first, which stays in sight under the sticky header as
          the second (resources, combat, spells) scrolls. A first column taller
          than the screen moves with the page until its foot or top shows, then
          stays (stickyColumn.ts). One grid row, and the first column's cell
          stretched to it, so the column can travel the row's whole height. */}
      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-6">
        <div ref={sticky.cell} data-play-cell="" className="min-w-0 lg:self-stretch">
          <div ref={sticky.column} data-play-column="" className="flex flex-col gap-4">
            {/* HP: the hero card (DS-001 HitPoints), and what its cues move (HpCues.tsx). */}
            <HpCard
              sheet={sheet}
              play={play}
              update={update}
              hpTip={hpTip}
              hpNumber={hpNumber}
              hpCues={hpCues}
              maxHp={maxHp}
              built={built}
              maxHpUp={maxHpUp}
              maxHpDown={maxHpDown}
              defenses={defenses}
              defensesUp={defensesUp}
              dying={dying}
              healWithHitDie={healWithHitDie}
              hpDelta={hpDelta}
              openHpSheet={openHpSheet}
            />
            {/* What the header's HP button shows while the card is out of view. */}
            <HpGlance
              card={hpCues}
              current={play.currentHp}
              max={maxHp.value}
              temp={play.tempHp}
              open={(from) => openHpSheet('damage', from)}
            />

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
            <CoreTiles
              sheet={sheet}
              update={update}
              initiativeRoll={initiativeRoll}
              quickHold={quickHold}
              rollInitiative={rollInitiative}
              conditions={conditions}
              speed={speed}
              initiativePenalty={initiativePenalty}
              effectiveInitiative={effectiveInitiative}
              initiativeTileWear={initiativeTileWear}
              built={built}
              acUp={acUp}
              initiativeUp={initiativeUp}
              acDown={acDown}
              initiativeDown={initiativeDown}
              speedUp={speedUp}
              speedDown={speedDown}
            />

            {/* Under the strip, what conditions say about it: initiative's cue, and
          attacks against the character, which their sheet cannot roll and so
          only states. */}
            {(effectLines(initiativeEffects).length > 0 ||
              noteLines(initiativeEffects).length > 0 ||
              against.length > 0 ||
              sheet.cues.length > 0) && (
              <TileCues
                sheet={sheet}
                ignore={ignore}
                initiativeEffects={initiativeEffects}
                against={against}
              />
            )}

            {/* The saving throws, when the player put them here (DS SaveStrip):
                under the strip and its cues, so the initiative cue never reads
                as theirs. */}
            {showSaves && <QuickSavesCard sheet={sheet} built={built} doc={doc} ignore={ignore} />}

            {/* Inspiration + concentration */}
            <InspirationConcentration
              doc={doc}
              play={play}
              update={update}
              ignore={ignore}
              hpNow={hpNow}
              concentrationEffects={concentrationEffects}
              concentrationRiders={concentrationRiders}
            />

            {/* Turn tracker: action economy. */}
            <TurnCard
              sheet={sheet}
              play={play}
              update={update}
              hpNow={hpNow}
              attacksAllowed={attacksAllowed}
            />
            {twoColumns && rests}
          </div>
        </div>

        {/* Keyed by card, so a move moves each card's section, a direct
            child here (the jump strip watches these children), and keeps
            what the card holds, a spell filter's choice among them. */}
        <div
          ref={sticky.other}
          data-play-other=""
          className="flex min-w-0 flex-col gap-4 empty:hidden"
        >
          {reorderMode && (
            <ReorderBanner charId={doc.id} count={drawn.length} heading={reorderHeading} />
          )}
          {/* A lone card has nowhere to go, so it gets no Move buttons. */}
          <PlayReorderContext value={reorderMode && drawn.length > 1 ? reorder : null}>
            {drawn.flatMap((id) => [
              ...(id === firstSpells ? [spellProblem] : []),
              <Fragment key={id}>{cards[id].card()}</Fragment>,
            ])}
          </PlayReorderContext>
          {firstSpells === undefined && spellProblem}
        </div>

        {!twoColumns && rests}
      </div>
      <HpSheet
        open={hpSheet.open}
        mode={hpSheet.mode}
        hp={{ currentHp: play.currentHp, tempHp: play.tempHp, maxHp: maxHp.value }}
        defenses={defenses}
        types={defendedTypes(defenses)}
        onApply={applyFromHpSheet}
        onOpenChange={(open) => setHpSheet((s) => ({ ...s, open }))}
        onClosed={askAfterHpSheet}
        openedFrom={hpSheetFrom}
      />
      <RuleSheet
        rule={ruleOpen}
        onClose={() => setRuleOpen(null)}
        character={{ doc, update }}
        returnFocus={ruleFrom}
        // Only a rest sheet's chips open it, so it is always over that sheet.
        over
      />
      <RestSheet
        rest={restAsked.rest}
        length={rules.restLength}
        hpOnLongRest={rules.hpOnLongRest}
        open={restAsked.open}
        effects={inPlay}
        // A rule's sheet opens over this one, and closing it comes back here.
        onRule={(id, from) => {
          setRuleFrom(from);
          setRuleOpen(id);
        }}
        openedFrom={restFrom}
        {...(restAsked.rest === 'long'
          ? {}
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

/**
 * The HP card's numbers and its number's way into the HP sheet, published for
 * the HP button the header shows while no part of the card is in view (DS
 * SheetHeader, hpGlance.ts), and the watch that says when that is. Its own
 * component, beside the card: the max in force is only worked out once the
 * sheet has loaded, and the card's section only exists from then. Leaving the
 * tab takes it all back, so the button never shows anywhere else.
 */
function HpGlance({
  card,
  current,
  max,
  temp,
  open,
}: {
  card: RefObject<HTMLElement | null>;
  current: number;
  max: number;
  temp: number;
  open: (from: HTMLElement) => void;
}) {
  // A new function each render: the store keeps one that calls the latest.
  const latest = useRef(open);
  useLayoutEffect(() => {
    latest.current = open;
  });
  useEffect(() => {
    hpGlanceStore.setState({ open: (from) => latest.current(from) });
    const el = card.current;
    const stop = el === null ? undefined : watchHpCard(el);
    return () => {
      stop?.();
      clearHpGlance();
    };
  }, [card]);
  useEffect(() => {
    hpGlanceStore.setState({ hp: { current, max, temp } });
  }, [current, max, temp]);
  return null;
}
