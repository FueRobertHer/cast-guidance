import { useEffect, useRef } from 'react';
import type { SpellRollAction } from '@/play/spellRolls';
import { useCastLevel } from '@/stores/castLevels';
import {
  attackInPlay,
  cancelHeldCast,
  castFrom,
  type DamageAsk,
  refreshHeldCast,
  spellDamageAsk,
} from '@/stores/heldRoll';
import { type ChipWear, NOT_WORN } from '@/ui/ChipFace';
import type { D20Ask } from '@/ui/d20Tests';
import { RollChip } from '@/ui/RollChip';
import { CastButton } from './CastButton';
import {
  castNow,
  castPlan,
  castRolls,
  castRowId,
  castStartLevel,
  castsByPrompt,
  castWaysKey,
  castWaysOf,
  type SpellCast,
  usedUpTitle,
} from './castPlan';
import { castsLater } from './damageAdds';

/**
 * What a casting chip's label starts with; on a row too narrow for the whole
 * label (320px with text at 200%) it takes a line of its own.
 */
const CAST = 'Cast ·';

/** The title of a casting control nothing can pay for (DS SpellRow). */
const NOTHING_LEFT = 'Nothing left to pay: casting marks only your turn';

/**
 * A spell row's dice and Cast (DS-001 SpellRow, with the rolls canvas's
 * "Level at cast" A), the same on Play and on Spells. The control that casts
 * (the spell attack, else the first dice chip, else Cast) opens the prompt
 * with every way to cast as tiles, and the cast spends the tile as it lands. A
 * cantrip or an at-will grant casts at once, with nothing to choose. A spell
 * cast now for damage on later hits (Hex, Divine Favor: `castsLater`) casts
 * from Cast and rolls nothing; its dice chip only rolls, and its hits' damage
 * comes from the damage prompt.
 *
 * The casting chip shows the dice at the level the prompt starts on, prefixed
 * with `Cast · ` when tapping it opens the cast prompt (spending a slot, charge
 * or limited use) so slot-spending damage/healing spells never read like free
 * weapon dice. A leveled attack spell's attack chip says it too ("Cast · Atk
 * +7"), since a tap on it spends the slot, hit or miss. Cantrips, running
 * concentration spells and used-up grants keep their bare dice and attack
 * (owner, 2026-12-06): "Cast ·" means a tap that spends. The row's other dice,
 * an attack spell's damage among them, keep the level last cast, so closing
 * the result loses nothing; a running concentration spell's roll at the level
 * it was cast with, and spend nothing more.
 *
 * A class row the prompt would offer no tile that can pay for (no slot left at
 * its level or above, and no pact slot, Mystic Arcanum, ritual, Sorcery Points,
 * grant's use or item's charges) reads muted on the control that casts, and
 * stays pressable: its cast then spends nothing and marks only the turn
 * (TEST-003, "guidance, not gatekeeping"). A grant with no class block is not
 * a prompt row once nothing can pay, so it never reads muted.
 */
export function SpellCastChips({
  cast,
  running,
  runningLevel,
  usedUp = false,
  castButton = true,
  attack,
  wear,
  castWear,
  castTitle,
  castName,
}: {
  cast: SpellCast;
  /** Concentrating on it already: its dice are paid for. */
  running: boolean;
  /** The level the running spell was cast with. */
  runningLevel?: number | undefined;
  /** An innate grant with no use left and nothing else to cast it with. */
  usedUp?: boolean;
  /** Whether a spell with no dice shows Cast (Spells shows End there while it runs). */
  castButton?: boolean;
  /** The spell attack chip: its expression, what it shows, and its d20 test. */
  attack?: { expr: string; display: string; roller: () => D20Ask } | undefined;
  /** The conditions on the attack chip. */
  wear: ChipWear;
  /** On Cast and the dice chip that casts: only what stops casting. */
  castWear: ChipWear;
  /** Cast's tooltip. */
  castTitle: string;
  /**
   * Cast's accessible name, where "Cast <spell>" alone would not tell two rows
   * apart (Play's row per class: "Cast Bless as Cleric").
   */
  castName?: string;
}) {
  const { doc, info } = cast;
  const rowId = castRowId(cast);
  const last = useCastLevel(rowId);
  const prompts = !usedUp && castsByPrompt(cast);
  // A spell cast now for damage on later hits (Hex, Divine Favor) casts from
  // Cast, rolling nothing: its dice mean nothing yet. Its dice chip only rolls.
  const later = attack === undefined && castsLater(cast.entity);
  const plan = () => (later ? { ...castPlan(cast), dice: () => undefined } : castPlan(cast));
  // A cast waiting in the prompt shows what is left now: a slot spent on the
  // sheet behind it, or a rest, rebuilds its tiles. With nothing left to cast
  // it with, or the row gone from the screen, the cast goes.
  const shown = useRef<string | undefined>(undefined);
  useEffect(() => {
    const key = prompts ? castWaysKey(cast) : '';
    if (key === shown.current) return;
    shown.current = key;
    if (prompts) refreshHeldCast(rowId, plan);
    else cancelHeldCast(rowId);
  });
  useEffect(() => () => cancelHeldCast(rowId), [rowId]);
  const start = prompts ? castStartLevel(cast) : cast.level;
  const rollsAt = (slotLevel: number) => castRolls(cast, slotLevel);
  const rolls = rollsAt(running ? (runningLevel ?? cast.level) : (last ?? start));
  // The chip that casts shows what the prompt starts on.
  const castingRolls = running || attack !== undefined ? rolls : rollsAt(start);
  // What a tap on the casting chip does: the prompt, or cast at once.
  const casts = !running && !usedUp;
  const castChip = casts ? (prompts ? { cast: plan } : { onRolled: () => castNow(cast) }) : {};
  // The prompt's own test of a way left to pay (`castsByPrompt`), on a class row.
  const nothingLeft =
    casts &&
    prompts &&
    cast.block !== undefined &&
    !castWaysOf(cast).some((w) => w.tiles.some((t) => t.ok));
  const muted = nothingLeft ? { muted: true, title: NOTHING_LEFT } : {};
  const withAttack = attack === undefined ? undefined : { by: doc.id, of: info.name };
  /**
   * A spell attack's damage asked as a weapon's is (the damage prompt): its
   * dice as the chip shows them, twice when this spell's attack in play crit.
   */
  const damageAsk = (roll: SpellRollAction) => (): DamageAsk => {
    const struck = attackInPlay();
    const crit = struck?.crit === true && struck.by === doc.id && struck.of === info.name;
    return spellDamageAsk({ expr: roll.expr, label: roll.label, kind: 'damage' }, crit);
  };
  // What a hit offers: the spell's damage (a cantrip's at the character's level).
  // A spell cast through the prompt offers its own at the level picked instead.
  const hitDamage = rolls.find((r) => r.variant === 'damage');
  return (
    <>
      {attack !== undefined && (
        <RollChip
          expr={attack.expr}
          display={casts && prompts ? `${CAST} ${attack.display}` : attack.display}
          breakAfter={CAST}
          label={`${info.name} spell attack`}
          variant="d20"
          roller={attack.roller}
          wear={wear}
          {...castChip}
          {...muted}
          {...(hitDamage === undefined
            ? {}
            : {
                damageAfter: {
                  expr: hitDamage.expr,
                  label: hitDamage.label,
                  withAttack,
                  ask: damageAsk(hitDamage),
                },
              })}
        />
      )}
      {rolls.map((action, index) => {
        const first = attack === undefined && index === 0 && !later;
        const shown = first ? (castingRolls[0] ?? action) : action;
        const castsFromChip = first && casts && prompts;
        return (
          <RollChip
            // biome-ignore lint/suspicious/noArrayIndexKey: a spell's rolls keep their order at every level
            key={`${index}:${action.label}`}
            expr={shown.expr}
            display={castsFromChip ? `${CAST} ${shown.expr}` : undefined}
            breakAfter={CAST}
            label={shown.label}
            variant={shown.variant}
            withAttack={withAttack}
            // An attack spell's damage asks first, as a weapon's does.
            {...(attack !== undefined && shown.variant === 'damage'
              ? { damagePrompt: damageAsk(shown) }
              : {})}
            {...(first ? castChip : {})}
            {...(castsFromChip ? muted : {})}
            wear={first ? (casts ? castWear : NOT_WORN) : undefined}
          />
        );
      })}
      {castButton && attack === undefined && (rolls.length === 0 || later) && (
        <CastButton
          wear={castWear}
          aria-label={castName ?? `Cast ${info.name}`}
          disabled={usedUp}
          muted={nothingLeft}
          title={usedUp ? usedUpTitle(cast) : nothingLeft ? NOTHING_LEFT : castTitle}
          onClick={(event) => {
            if (prompts) {
              castFrom(event.currentTarget, plan(), undefined, {
                face: { text: 'Cast', wear: castWear, tone: 'cast' },
              });
            } else {
              castNow(cast);
            }
          }}
        />
      )}
    </>
  );
}
