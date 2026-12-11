import { AlertTriangle } from 'lucide-react';
import { diceMod } from '@/dice/expr';
import { attacksAgainst, conditionMaxHp, conditionSpeed, d20Effects } from '@/engine/conditions';
import { idleChargePools } from '@/engine/curated/itemCharges';
import { defensesInForce, rollEffects } from '@/engine/playRules';
import { sheetRules } from '@/engine/rules';
import type { CharacterDoc, DerivedSheet, PlayState } from '@/engine/types';
import { conditionLimits } from '@/features/sheet/conditionEffects';
import {
  conditionsInForce,
  defensesRaisedBy,
  effectsInPlay,
  hpLimits,
  immunityTo,
  loweredBy,
  raisedBy,
} from '@/features/sheet/effectsInPlay';
import { detectPlayStateOverages } from '@/features/sheet/playStateLimits';
import { pricedRollEffects } from '@/features/sheet/rollPrice';
import type { useSpellData } from '@/features/sheet/spellData';
import { conditionWear, d20Ask, rollWear, type useIgnoreOnce } from '@/ui/d20Tests';

/**
 * The numbers in force on the Play tab: what the effects and conditions in
 * play make of the sheet, and which numbers they raised or lowered.
 */
export function inForce({
  sheet,
  builtSheet,
  doc,
  play,
  conditionEntry,
  ignore,
  registry,
  entities,
}: {
  sheet: DerivedSheet;
  builtSheet: DerivedSheet | null | undefined;
  doc: CharacterDoc;
  play: PlayState;
  conditionEntry: (name: string) => unknown;
  ignore: ReturnType<typeof useIgnoreOnce>;
  registry: ReturnType<typeof useSpellData>['registry'];
  entities: ReturnType<typeof useSpellData>['entities'];
}) {
  const rules = sheetRules(sheet, doc.rulesVersion);
  // What ending or switching effects needs, to keep current HP within the maximum.
  const hpNow = hpLimits(sheet, doc.rulesVersion, conditionEntry);
  const inPlay = effectsInPlay(play);
  // What the character's conditions do to their own rolls, speed and hit
  // point maximum (engine/conditions.ts): applied, said in a cue where each
  // roll starts, and never more than guidance (see RollEffectCue). One the
  // character is immune to is held off, as one switched off is.
  const immune = { immune: sheet.conditionImmunities };
  const conditions = conditionsInForce(play.conditions, sheet.conditionImmunities);
  const effectsFor = (test: Parameters<typeof d20Effects>[2]) =>
    d20Effects(conditions, doc.rulesVersion, test, immune);
  const maxHp = conditionMaxHp(sheet.maxHp.value, conditions, doc.rulesVersion, immune);
  // Haste doubles what is left once exhaustion has taken its share.
  const speed = conditionSpeed(sheet.speedWalk.value, conditions, doc.rulesVersion, {
    ...immune,
    multiplier: sheet.speedMultiplier,
  });
  const attackEffects = effectsFor({ kind: 'attack' });
  const initiativeEffects = effectsFor({ kind: 'initiative' });
  const initiativeIgnored = ignore.armed('initiative');
  const initiativeWear = rollWear(conditions, initiativeEffects, initiativeIgnored);
  // Display the condition-modified initiative modifier prominently with the
  // unmodified base struck through (matching Speed), rather than a corner tag.
  const initiativePenalty = initiativeIgnored ? 0 : (initiativeEffects.penalty?.amount ?? 0);
  const effectiveInitiative = sheet.initiative.value + initiativePenalty;
  const { penalty: _initiativeShownInValue, ...initiativeTileWear } = initiativeWear;
  const deathEffects = effectsFor({ kind: 'save' });
  const against = attacksAgainst(conditions, doc.rulesVersion, immune);

  // The same numbers for the build alone, without the effects in play, so the
  // ones an effect raised wear its ring (the buffs canvas, Wear A).
  const built = builtSheet ?? sheet;
  const builtImmune = { immune: built.conditionImmunities };
  const builtConditions = conditionsInForce(play.conditions, built.conditionImmunities);
  const builtSpeed = conditionSpeed(built.speedWalk.value, builtConditions, doc.rulesVersion, {
    ...builtImmune,
    multiplier: built.speedMultiplier,
  });
  const builtMaxHp = conditionMaxHp(
    built.maxHp.value,
    builtConditions,
    doc.rulesVersion,
    builtImmune,
  );
  const acUp = raisedBy(sheet.ac, built.ac);
  const initiativeUp = raisedBy(sheet.initiative, built.initiative);
  // And the ones an effect lowered wear the same edge in red (a homebrew
  // condition's -2 to AC).
  const acDown = loweredBy(sheet.ac, built.ac);
  const initiativeDown = loweredBy(sheet.initiative, built.initiative);
  // A condition on that only an effect holds off (Freedom of Movement while
  // grappled): what raised the number when no part of it says so.
  const heldOffBy = [
    ...new Set(
      play.conditions
        .filter((c) => c.ignored !== true)
        .flatMap((c) =>
          immunityTo(c.id, built.conditionImmunities).length > 0
            ? []
            : immunityTo(c.id, sheet.conditionImmunities),
        ),
    ),
  ];
  const orHeldOff = (names: string[]) => (names.length > 0 ? names : heldOffBy);
  const speedUp =
    speed.value > builtSpeed.value
      ? orHeldOff(
          raisedBy(sheet.speedWalk, built.speedWalk).concat(
            sheet.speedMultiplier.factor > 1 ? sheet.speedMultiplier.sources : [],
          ),
        )
      : [];
  // Only the largest multiplier counts, and it starts at 1, so none slows.
  const speedDown =
    speed.value < builtSpeed.value ? loweredBy(sheet.speedWalk, built.speedWalk) : [];
  const maxHpUp =
    maxHp.value > builtMaxHp.value ? orHeldOff(raisedBy(sheet.maxHp, built.maxHp)) : [];
  const maxHpDown = maxHp.value < builtMaxHp.value ? loweredBy(sheet.maxHp, built.maxHp) : [];
  // What could change the damage the character takes: theirs, and their conditions'.
  const defenses = defensesInForce(sheet, conditions, doc.rulesVersion);
  const builtDefenses = defensesInForce(built, builtConditions, doc.rulesVersion);
  const defensesUp = defensesRaisedBy(
    defenses,
    builtDefenses,
    sheet.conditionImmunities,
    built.conditionImmunities,
  );
  // After a build change lowers a limit, stored play state can hold values above
  // the new maxima — surface them and offer a non-destructive clamp (GAME-007).
  // Exhaustion's halved maximum (2014) is one more such limit. A class whose
  // data has not landed yet derives no slots or pools at all, so there is
  // nothing to compare with: the warning would call every spent slot over a
  // limit of 0, and its button would wipe them. So too a tab just opened,
  // whose registry lands a moment after the sheet: until then it finds no
  // put-away item's charges (`idleChargePools`).
  const overages =
    sheet.classDataMissing || registry === null
      ? []
      : detectPlayStateOverages(
          play,
          sheet,
          idleChargePools(doc, sheet.resources, entities),
          maxHp.value,
        );
  // What the active conditions stop you doing — shown as warnings, never blocks.
  const limits = conditionLimits(conditions, doc.rulesVersion);
  /** The conditions on the attack chips, as the cue over them says them. */
  const attackChipWear = rollWear(
    conditions,
    attackEffects,
    ignore.armed('attack'),
    limits.noActions,
  );
  /** On Cast and the dice chip that casts: only what stops casting. */
  const castWear = conditionWear(conditions, limits.noActions);
  /** A `guide` "you normally can't do this" line for a condition limit. */
  const limitWarning = (text: string, reasons: readonly string[]) =>
    reasons.length > 0 ? (
      <span className="flex items-center gap-1 px-1 text-caption text-guide">
        <AlertTriangle size={14} className="shrink-0" /> {text} ({reasons.join(', ')})
      </span>
    ) : null;
  const dying = play.currentHp === 0 && maxHp.value > 0;
  const concentrationEffects = effectsFor({ kind: 'save', ability: 'con' });
  // The build's advantage on these saves (War Caster on concentration, 2024
  // Durable on death saves), which the character's conditions combine with
  // and can cancel, and which their cues name.
  const concentrationRiders = rollEffects(sheet, {
    kind: 'save',
    ability: 'con',
    purpose: 'concentration',
  });
  const deathRiders = rollEffects(sheet, { kind: 'save', purpose: 'death' });
  /**
   * The concentration save a hit asks for, as any save's prompt asks (Bless
   * rolling in, Bardic Inspiration and the character's own paid extras to add
   * first). It breaks or holds concentration the moment it lands, so nothing
   * is offered after it (`settled`): a die or reroll there could turn a
   * failure into a pass once concentration had already ended.
   */
  const concentrationAsk = (label: string) =>
    d20Ask(`1d20${diceMod(sheet.saves.con.total.value)}`, {
      label,
      effects: concentrationEffects,
      ignored: ignore.take('concentration', concentrationEffects),
      riders: pricedRollEffects(concentrationRiders, sheet, play),
      settled: true,
      note: 'Cancel to roll your own dice: concentration stays until you end it.',
    });
  /** The same save rolled at once, as the sheet sets it (Quick Roll). */
  const rollConcentrationSave = (label: string) => concentrationAsk(label).roll();
  return {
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
  };
}

/** What inForce gives the Play tab. */
export type InForce = ReturnType<typeof inForce>;
