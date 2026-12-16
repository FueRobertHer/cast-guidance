import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { CharacterDoc, DerivedSheet } from '@/engine/types';
import type { HpMode } from '@/features/sheet/HpSheet';
import type { useSpellData } from '@/features/sheet/spellData';
import type { DocUpdater } from '@/stores/characterSession';
import type { useIgnoreOnce } from '@/ui/d20Tests';
import { type AttackRolls, attackRolls } from './attackRolls';
import { type AttackTurn, attackTurn } from './attackTurn';
import { type Casting, casting } from './casting';
import { hpAnnouncementKey } from './hp';
import {
  type HpActions,
  hpActions,
  type OwedLater,
  type OwedSoon,
  type PlayNow,
} from './hpActions';
import { type InForce, inForce } from './inForce';
import { type Payments, payments } from './payments';
import { type RestActions, restActions } from './restActions';
import { type SpellLookups, spellLookups } from './spellLookups';

type SpellData = ReturnType<typeof useSpellData>;

/**
 * What the Play model is built from: the character, its sheets and the spell
 * files, and what React keeps for the tab between renders (`usePlayModel`).
 */
export interface PlayDeps {
  doc: CharacterDoc;
  sheet: DerivedSheet;
  /**
   * The sheet without the effects in play, for telling which numbers an
   * effect raised; absent or null reads as `sheet` (CharacterSheetState).
   */
  built?: DerivedSheet | null | undefined;
  update: DocUpdater;
  registry: SpellData['registry'];
  entities: SpellData['entities'];
  /** A spell with no entry may yet get one, so its row waits rather than guesses. */
  spellsSettling: boolean;
  /** The cues' "Ignore once", for as long as the tab is open. */
  ignore: ReturnType<typeof useIgnoreOnce>;
  /** A homebrew condition's entry by name (`useConditionEntry`). */
  conditionEntry: (name: string) => unknown;
  /** The control that opened the HP sheet, which takes focus back as it closes. */
  hpSheetFrom: RefObject<HTMLElement | null>;
  /** The HP total, which a save asked as the HP sheet goes falls back to when its opener has gone. */
  hpNumber: RefObject<HTMLElement | null>;
  /** Opens or closes the HP sheet, on a mode. */
  setHpSheet: Dispatch<SetStateAction<{ open: boolean; mode: HpMode }>>;
  /** The newest render's character and save to ask (`PlayNow`). */
  playNow: RefObject<PlayNow | null>;
  /** The save the HP sheet's hit owes, asked once the sheet has gone. */
  owedAfterSheet: RefObject<OwedLater | null>;
  /** The save a hit owes, asked a tick after it unless another hit lands first. */
  owedSoon: RefObject<OwedSoon | null>;
}

/**
 * Everything the Play tab's cards read, as one object a render: the
 * character and its sheets, then what each factory makes of them, grouped by
 * factory. `play` is `doc.play`.
 */
export interface PlayModel {
  doc: CharacterDoc;
  sheet: DerivedSheet;
  /** The sheet without the effects in play, or `sheet` where it is the same. */
  built: DerivedSheet;
  update: DocUpdater;
  registry: SpellData['registry'];
  entities: SpellData['entities'];
  spellsSettling: boolean;
  ignore: ReturnType<typeof useIgnoreOnce>;
  /** The spells the tab reads, by name and source. */
  lookups: SpellLookups;
  /** The numbers in force, and which effects and conditions moved them. */
  force: InForce;
  /** The rests, and a Hit Point Die spent to heal. */
  rest: RestActions;
  /** The attack rolls and the damage that goes with them. */
  rolls: AttackRolls;
  /** What Use spends and buys back. */
  pay: Payments;
  /** The spells cast from the tab, each as its row casts it. */
  cast: Casting;
  /** The turn's attacks and the damage a hit adds. */
  turn: AttackTurn;
  /** Damage, healing and temp HP, and the HP sheet. */
  hp: HpActions;
}

/**
 * The Play model for one render: the eight factories, called in the order
 * each needs the last. No hooks, so a test can build one from a doc and a
 * sheet. Not memoized: `update` clones the doc, so every tap makes a new one.
 */
export function buildPlayModel(deps: PlayDeps): PlayModel {
  const { doc, sheet, update, registry, entities, ignore, conditionEntry } = deps;
  const play = doc.play;
  const lookups = spellLookups({ registry, doc });
  const force = inForce({
    sheet,
    builtSheet: deps.built,
    doc,
    play,
    conditionEntry,
    ignore,
    registry,
    entities,
  });
  const { hpNow, maxHp } = force;
  const rest = restActions({ sheet, doc, update, entities, conditionEntry, hpNow, maxHp });
  const rolls = attackRolls({
    sheet,
    doc,
    update,
    ignore,
    inPlay: force.inPlay,
    hpNow,
    attackEffects: force.attackEffects,
  });
  const pay = payments({ sheet, doc, play, update, maxHp });
  // Before the casting: a spell that hurts its caster (a misfire) takes it as the HP card does.
  const hp = hpActions({
    sheet,
    play,
    charId: doc.id,
    update,
    hpKey: hpAnnouncementKey(doc.id),
    hpSheetFrom: deps.hpSheetFrom,
    hpNumber: deps.hpNumber,
    setHpSheet: deps.setHpSheet,
    hpNow,
    maxHp,
    concentrationAsk: force.concentrationAsk,
    rollConcentrationSave: force.rollConcentrationSave,
    usedOf: pay.usedOf,
    playNow: deps.playNow,
    owedAfterSheet: deps.owedAfterSheet,
    owedSoon: deps.owedSoon,
  });
  const cast = casting({
    sheet,
    doc,
    update,
    entities,
    hpNow,
    defenses: force.defenses,
    hpDelta: hp.hpDelta,
    playNow: deps.playNow,
    usedOf: pay.usedOf,
    spellEntity: lookups.spellEntity,
    spellLevelOf: lookups.spellLevelOf,
    spellConcentrationOf: lookups.spellConcentrationOf,
    spellCastEconomy: lookups.spellCastEconomy,
  });
  const turn = attackTurn({
    sheet,
    doc,
    play,
    update,
    inPlay: force.inPlay,
    weaponTest: rolls.weaponTest,
    extraCritDice: rolls.extraCritDice,
    rollAttack: rolls.rollAttack,
    attackDamage: rolls.attackDamage,
    triggerAction: pay.triggerAction,
    paying: pay.paying,
    slotUse: pay.slotUse,
    usedOf: pay.usedOf,
    castableSpells: cast.castableSpells,
  });
  return {
    doc,
    sheet,
    built: force.built,
    update,
    registry,
    entities,
    spellsSettling: deps.spellsSettling,
    ignore,
    lookups,
    force,
    rest,
    rolls,
    pay,
    cast,
    turn,
    hp,
  };
}
