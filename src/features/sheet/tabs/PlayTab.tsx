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
import type { TableRuleId } from '@/engine/castGuidance';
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
import { useQuickRollHold } from '@/lib/quickRoll';
import { useMediaQuery } from '@/lib/useMediaQuery';
import { defendedTypes } from '@/play/effectsInPlay';
import { cancelAnnouncement } from '@/stores/announcer';
import { clearHpGlance, hpGlanceStore, watchHpCard } from '@/stores/hpGlance';
import { useRollMoment } from '@/ui/ChipFace';
import { effectLines, noteLines } from '@/ui/d20Tests';
import { useTip } from '@/ui/Hint';
import { PackProblem } from '@/ui/PackProblem';
import { useHpCues } from '../HpCues';
import { type HpMode, HpSheet } from '../HpSheet';
import { restExtras } from '../hitDieHeal';
import { RestSheet } from '../RestSheet';
import { shortRestWouldRestore, slotRecoveries, spentSlots } from '../rest';
import { useSpellData } from '../spellData';
import type { CharacterSheetState } from '../useCharacterSheet';
import { ActionsCard } from './play/ActionsCard';
import { AttacksCard } from './play/AttacksCard';
import { CombatOptions } from './play/CombatOptions';
import { CoreTiles } from './play/CoreTiles';
import { hasCombatOptions } from './play/combatOptionCards';
import { DeathSaves } from './play/DeathSaves';
import { GrantedSpellsCard } from './play/GrantedSpellsCard';
import { resourcePools } from './play/grantPools';
import { HpCard } from './play/HpCard';
import { cancelHeldDeathSave, HP_SETTLE_MS, hpAnnouncementKey, hpSpeech } from './play/hp';
import { InspirationConcentration } from './play/InspirationConcentration';
import { OveragesAlert } from './play/OveragesAlert';
import { PlayQuickJump } from './play/PlayQuickJump';
import { type PlayReorder, PlayReorderContext } from './play/PlaySection';
import { QuickSavesCard } from './play/QuickSavesCard';
import { ReorderBanner } from './play/ReorderBanner';
import { ResourcesCard } from './play/ResourcesCard';
import { RestsCard } from './play/RestsCard';
import { SpellcastingCard } from './play/SpellcastingCard';
import { useStickyColumn } from './play/stickyColumn';
import { TileCues } from './play/TileCues';
import { TurnCard } from './play/TurnCard';
import { PlayContext, usePlayModel } from './play/usePlay';

// Tests read these from the tab.
export { HP_SETTLE_MS, hpSpeech };

/** Tailwind's `lg`, where the tab is two columns and the first one sticks. */
const TWO_COLUMNS = '(min-width: 64rem)';

export function Component() {
  const { sheet, built, doc, update } = useOutletContext<CharacterSheetState>();
  const { registry, entities, spellsMissing, spellPacks, spellsSettling } = useSpellData(
    sheet,
    doc,
  );
  // Keyed by character, so a settling HP line is only ever about the one it
  // was for; leaving the tab or the character drops one still settling.
  const hpKey = hpAnnouncementKey(doc?.id ?? '');
  useEffect(() => () => cancelAnnouncement(hpKey), [hpKey]);
  // Healing off 0 HP (here or via another action) drops any waiting death save prompt.
  const alive = doc !== null && doc.play.currentHp > 0;
  useEffect(() => {
    if (alive) cancelHeldDeathSave();
  }, [alive]);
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
  // What the cards read (`usePlay`): null until the sheet has derived.
  const model = usePlayModel({
    doc,
    sheet,
    built,
    update,
    registry,
    entities,
    spellsSettling,
    hpSheetFrom,
    hpNumber,
    setHpSheet,
  });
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
  if (model === null || sheet === null || doc === null) {
    return <p className="text-body text-ink-muted">Deriving…</p>;
  }
  const play = doc.play;
  const { maxHp, inPlay, initiativeEffects, against, defenses } = model.force;
  const { openHpSheet } = model.hp;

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
      drawn: resourcePools(sheet).length > 0,
      card: () => <ResourcesCard />,
    },
    attacks: {
      drawn: sheet.attacks.length > 0,
      card: () => <AttacksCard />,
    },
    actions: {
      drawn: sheet.actions.length > 0,
      card: () => <ActionsCard hpTip={hpTip} rulesTip={rulesTip} startedAt={startedAt} />,
    },
    // Keep in mind: features to remember (Extra Attack, Magic Resistance, …)
    // that aren't already a limited-use action chip above. Race traits live
    // nested inside the race card, so the collector walks named sub-entries too.
    'combat-options': {
      drawn: hasCombatOptions(sheet),
      card: () => <CombatOptions />,
    },
    // Every casting class's slots and spells, in one card (DS SpellRow).
    spellcasting: {
      drawn: sheet.spellcasting.length > 0,
      card: () => <SpellcastingCard />,
    },
    // Innate / granted spells, cast per their own rules (no slots).
    'granted-spells': {
      drawn: sheet.grantedSpells.length > 0,
      card: () => <GrantedSpellsCard />,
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
    <PlayContext value={model}>
      <div data-play-tab="" className="flex flex-col gap-4">
        {/* On a phone, a pill for each part below, in the order they are drawn
            (DS PlaySection). It reads them from the page: each part's section
            has a `play-` id, and the second column's cards are the children
            of `data-play-other`, which it watches. */}
        <PlayQuickJump />
        {model.force.overages.length > 0 && <OveragesAlert />}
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
              <HpCard hpTip={hpTip} hpNumber={hpNumber} hpCues={hpCues} />
              {/* What the header's HP button shows while the card is out of view. */}
              <HpGlance
                card={hpCues}
                current={play.currentHp}
                max={maxHp.value}
                temp={play.tempHp}
                open={(from) => openHpSheet('damage', from)}
              />

              {/* Death saves */}
              {model.force.dying && <DeathSaves />}

              {/* Core tiles: one strip, its cells divided by `line` hairlines. */}
              <CoreTiles initiativeRoll={initiativeRoll} quickHold={quickHold} />

              {/* Under the strip, what conditions say about it: initiative's cue, and
                  attacks against the character, which their sheet cannot roll and so
                  only states. */}
              {(effectLines(initiativeEffects).length > 0 ||
                noteLines(initiativeEffects).length > 0 ||
                against.length > 0 ||
                sheet.cues.length > 0) && <TileCues />}

              {/* The saving throws, when the player put them here (DS SaveStrip):
                  under the strip and its cues, so the initiative cue never reads
                  as theirs. */}
              {showSaves && <QuickSavesCard />}

              {/* Inspiration + concentration */}
              <InspirationConcentration />

              {/* Turn tracker: action economy. */}
              <TurnCard />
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
          onApply={model.hp.applyFromHpSheet}
          onOpenChange={(open) => setHpSheet((s) => ({ ...s, open }))}
          onClosed={model.hp.askAfterHpSheet}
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
          length={model.force.rules.restLength}
          hpOnLongRest={model.force.rules.hpOnLongRest}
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
            model.rest.finishRest(rest, ends, recover, picks);
          }}
        />
      </div>
    </PlayContext>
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
