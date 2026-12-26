import { useEffect, useRef } from 'react';
import type { RollResult } from '@/dice/types';
import { quickRollFrom } from '@/lib/quickRoll';
import type { SpellRollAction } from '@/play/spellRolls';
import {
  advanceVolley,
  attackVolleyStore,
  endVolley,
  markVolleyOnceUsed,
  startVolley,
  useVolley,
} from '@/stores/attackVolley';
import { useCastLevel } from '@/stores/castLevels';
import {
  type AttackCount,
  attackInPlay,
  cancelHeld,
  cancelHeldCast,
  castFrom,
  type DamageAsk,
  type FollowUp,
  type HeldCast,
  type NextAttack,
  type RollBatch,
  refreshHeldCast,
  rollFrom,
  spellDamageAsk,
} from '@/stores/heldRoll';
import { Button } from '@/ui/Button';
import { type ChipWear, NOT_WORN } from '@/ui/ChipFace';
import type { D20Ask } from '@/ui/d20Tests';
import { RollChip } from '@/ui/RollChip';
import { CastButton } from './CastButton';
import {
  castAttackCount,
  castDiceAt,
  castNow,
  castOnceExtras,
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

/** "2 of 3", "2 of up to 5": which roll of a cast's several this is. */
function rollOf(n: number, total: number, upTo: boolean | undefined): string {
  return `${String(n)} of ${upTo === true ? 'up to ' : ''}${String(total)}`;
}

/**
 * A volley whose rolls are all made first, a 1 on any of them missing them all
 * (Jim's Magic Missile): always rolled at once, with the rule and what it costs.
 */
function mustRollFirst(
  n: AttackCount | undefined,
): Pick<RollBatch, 'requireBatch' | 'allMissOnOne'> {
  return n?.allMissOnOne === undefined ? {} : { requireBatch: true, allMissOnOne: n.allMissOnOne };
}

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
 *
 * A spell of several attack rolls (Scorching Ray's rays, Eldritch Blast's
 * beams) pays with its first roll alone: each roll's result offers the next
 * ("Next ray · 2 of 3"), which opens the attack with no cast. A leveled one
 * keeps its paid rolls in flight on the row (`attackVolley`): its attack chip
 * reads "2 of 3 · +7" and rolls the next, beside End, until the last.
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
  // The paid rolls of a leveled cast still to make (Scorching Ray's rays).
  const volley = useVolley(rowId);
  /**
   * Whether this cast's once-per-cast bonus (Empowered Evocation) went on a
   * hit already: the volley's, kept here too past its last roll, when the
   * volley has gone and that roll's damage still asks. Cantrips keep it here alone.
   */
  const tally = useRef({ used: false });
  const castLevel = useRef(cast.level);
  const onceUsed = () =>
    attackVolleyStore.getState().volleys[rowId]?.onceBonusUsed === true || tally.current.used;
  const onceExtras = (slotLevel: number) =>
    castOnceExtras(cast, slotLevel, onceUsed(), () => {
      tally.current.used = true;
      markVolleyOnceUsed(rowId);
    });
  /**
   * The prompt's cast. A leveled spell attack of several rolls starts its
   * volley as the first roll spends the tile, at that tile's level.
   */
  const plan = (): HeldCast => {
    const base = later ? { ...castPlan(cast), dice: () => undefined } : castPlan(cast);
    if (attack === undefined) return base;
    return {
      ...base,
      cast: (id) => {
        base.cast(id);
        tally.current = { used: false };
        const n = base.attackCount?.(id);
        castLevel.current = n?.slotLevel ?? cast.level;
        if (n === undefined) return;
        startVolley({
          key: rowId,
          charId: doc.id,
          kind: 'spell',
          label: info.name,
          unit: n.unit,
          total: n.count,
          slotLevel: n.slotLevel,
          ...(n.upTo === true ? { upTo: true as const } : {}),
        });
      },
      damageExtras: () =>
        onceExtras(attackVolleyStore.getState().volleys[rowId]?.slotLevel ?? castLevel.current),
    };
  };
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
  const critNow = () => {
    const struck = attackInPlay();
    return struck?.crit === true && struck.by === doc.id && struck.of === info.name;
  };
  /** The level the row's damage is rolled at now: a volley's, else the last cast's. */
  const damageLevel = () =>
    attackVolleyStore.getState().volleys[rowId]?.slotLevel ??
    (running ? (runningLevel ?? cast.level) : (last ?? start));
  const damageAsk = (roll: SpellRollAction) => (): DamageAsk =>
    spellDamageAsk(
      {
        expr: roll.expr,
        label: roll.label,
        kind: 'damage',
        ...(roll.critExpr === undefined ? {} : { critExpr: roll.critExpr }),
      },
      critNow(),
      onceExtras(damageLevel()),
    );
  // What a hit offers: the spell's damage (a cantrip's at the character's level).
  // A spell cast through the prompt offers its own at the level picked instead.
  const hitDamage = rolls.find((r) => r.variant === 'damage');
  /** The damage a later roll's hit offers, at `slotLevel`, with the cast's once-per-cast bonus. */
  const laterHit = (slotLevel: number): FollowUp | undefined => {
    const dice = castDiceAt(cast, slotLevel);
    if (dice === undefined) return undefined;
    return {
      expr: dice.expr,
      ...(dice.critExpr === undefined ? {} : { critExpr: dice.critExpr }),
      go: () => undefined,
      ask: () => spellDamageAsk(dice, critNow(), onceExtras(slotLevel)),
    };
  };
  /**
   * A later roll of the cast, opened from `from` with no cast, so it spends
   * nothing: the attack, the damage its hit offers, and the roll after it.
   * `landed` counts it; `promptOnly` asks under Quick Roll.
   */
  const openLater = (
    from: HTMLElement | null,
    face: string,
    slotLevel: number,
    landed: (r: RollResult) => void,
    next: () => NextAttack | undefined,
    promptOnly: boolean,
    batch?: RollBatch,
  ) => {
    if (attack === undefined) return;
    const afterHit = laterHit(slotLevel);
    (promptOnly ? rollFrom : quickRollFrom)(from, attack.roller, landed, {
      face: { text: face, wear },
      ...(afterHit === undefined ? {} : { afterHit }),
      next,
      ...(batch === undefined ? {} : { batch }),
    });
  };
  /** The volley's next paid roll, from the row or the last roll's result. */
  const openVolleyRoll = (
    from: HTMLElement | null,
    landed?: (r: RollResult) => void,
    promptOnly = false,
  ) => {
    const v = attackVolleyStore.getState().volleys[rowId];
    if (v === undefined || attack === undefined) return;
    if (v.onceBonusUsed) tally.current.used = true;
    openLater(
      from,
      `${rollOf(v.made + 1, v.total, v.upTo)} · ${attack.display}`,
      v.slotLevel ?? cast.level,
      (r) => {
        advanceVolley(rowId);
        landed?.(r);
      },
      () => volleyNext(from),
      promptOnly,
      // The paid rolls left, all at once.
      {
        max: () => v.total - v.made,
        unit: v.unit,
        ...(v.upTo === true ? { upTo: true as const } : {}),
        ...(several0?.distinctTargets === true ? { distinctTargets: true as const } : {}),
        ...mustRollFirst(several0),
        blockedReason: several0?.batchBlocked,
        onBatchLanded: (count) => {
          for (let i = 0; i < count; i++) advanceVolley(rowId);
        },
      },
    );
  };
  /** What a roll of the volley offers next, while one is left. */
  const volleyNext = (from: HTMLElement | null): NextAttack | undefined => {
    const v = attackVolleyStore.getState().volleys[rowId];
    if (v === undefined || v.made >= v.total) return undefined;
    return {
      label: `Next ${v.unit}`,
      words: rollOf(v.made + 1, v.total, v.upTo),
      go: () => openVolleyRoll(from),
    };
  };
  /**
   * A cast of several attack rolls that is not paid through the prompt (a
   * cantrip's beams, an at-will grant): its rolls are counted here, with no
   * volley on the row, since nothing waits to be paid.
   */
  const several =
    attack !== undefined && !(casts && prompts)
      ? castAttackCount(cast, running ? (runningLevel ?? cast.level) : cast.level)
      : undefined;
  /**
   * The spell's attack rolls at any level, for their unit and what holds
   * them back from rolling all at once: at the start tile, else at the
   * highest (a spell of one roll that makes more upcast).
   */
  const several0 =
    attack === undefined
      ? undefined
      : (several ?? castAttackCount(cast, start) ?? castAttackCount(cast, 9));
  /** A cantrip's beams paid from a grant's pool: its later beams stay on the row. */
  const pooled = several !== undefined && casts && cast.grantPool !== undefined;
  /** The first roll of a cast of several, as the cast's own roll: spends, and counts. */
  const castSeveral = (made: number) => {
    firstOfSeveral();
    chain.current.made = made;
    if (casts) castNow(cast);
    if (pooled && several !== undefined) {
      startVolley({
        key: rowId,
        charId: doc.id,
        kind: 'spell',
        label: info.name,
        unit: several.unit,
        total: several.count,
        made,
        slotLevel: several.slotLevel,
        ...(several.upTo === true ? { upTo: true as const } : {}),
      });
    }
  };
  /** All of a cast's attack rolls at once (`RollBatch`): what spends it, and its count. */
  const castBatch: RollBatch | undefined =
    several0 === undefined
      ? undefined
      : several !== undefined
        ? {
            max: () => several.count,
            unit: several.unit,
            // Up to a count (Blade of Disaster's turn): Quick Roll leaves the
            // player to stop short, so it never rolls them all at a tap.
            ...(several.upTo === true ? { upTo: true as const } : { quick: true as const }),
            ...(several.distinctTargets === true ? { distinctTargets: true as const } : {}),
            ...mustRollFirst(several),
            blockedReason: several.batchBlocked,
            onBatchLanded: (count) => castSeveral(count),
          }
        : casts && prompts
          ? {
              unit: several0.unit,
              ...(several0.upTo === true ? { upTo: true as const } : {}),
              ...(several0.distinctTargets === true ? { distinctTargets: true as const } : {}),
              ...mustRollFirst(several0),
              blockedReason: several0.batchBlocked,
              // The cast started a volley of one roll made: they are all made.
              onBatchLanded: () => endVolley(rowId),
            }
          : undefined;
  const chain = useRef({ made: 0 });
  const chainNext = (from: HTMLElement | null): NextAttack | undefined => {
    const n = several;
    const now = chain.current;
    if (n === undefined || attack === undefined || now.made < 1 || now.made >= n.count) {
      return undefined;
    }
    const at = now.made + 1;
    return {
      label: `Next ${n.unit}`,
      words: rollOf(at, n.count, n.upTo),
      go: () =>
        openLater(
          from,
          `${rollOf(at, n.count, n.upTo)} · ${attack.display}`,
          n.slotLevel,
          () => {
            // Counted on the cast it belongs to, not one started since.
            if (chain.current === now) now.made = Math.max(now.made, at);
          },
          () => chainNext(from),
          false,
        ),
    };
  };
  // The first roll casts (a cantrip, an at-will grant) and starts the count.
  const firstOfSeveral = () => {
    chain.current = { made: 1 };
    tally.current = { used: false };
  };
  const attackChip =
    volley !== undefined
      ? // In flight: the next paid roll, which spends nothing.
        {
          display: `${rollOf(volley.made + 1, volley.total, volley.upTo)} · ${attack?.display ?? ''}`,
          // On a row too narrow for it all, the count takes a line of its own.
          breakAfter: `${rollOf(volley.made + 1, volley.total, volley.upTo)} ·`,
          opens: (from: HTMLElement | null, landed: (r: RollResult) => void, promptOnly: boolean) =>
            openVolleyRoll(from, landed, promptOnly),
        }
      : {
          display: casts && prompts ? `${CAST} ${attack?.display ?? ''}` : attack?.display,
          ...(several === undefined ? castChip : { onRolled: () => castSeveral(1) }),
          ...muted,
          next: several !== undefined && !pooled ? chainNext : volleyNext,
          ...(castBatch === undefined ? {} : { batch: castBatch }),
          ...(hitDamage === undefined
            ? {}
            : {
                damageAfter: {
                  expr: hitDamage.expr,
                  ...(hitDamage.critExpr === undefined ? {} : { critExpr: hitDamage.critExpr }),
                  label: hitDamage.label,
                  withAttack,
                  ask: damageAsk(hitDamage),
                },
              }),
        };
  return (
    <>
      {attack !== undefined && (
        <RollChip
          expr={attack.expr}
          breakAfter={CAST}
          label={`${info.name} spell attack`}
          variant="d20"
          roller={attack.roller}
          wear={wear}
          {...attackChip}
        />
      )}
      {attack !== undefined && volley !== undefined && (
        <Button
          variant="outline"
          size="sm"
          aria-label={`End ${info.name}`}
          title={`End ${info.name}: the ${volley.unit}s left are not rolled, and what it cost stays spent`}
          onClick={() => {
            endVolley(rowId);
            cancelHeld();
          }}
        >
          End
        </Button>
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
            {...(first && casts && !prompts && castTitle !== ''
              ? { promptNote: castTitle.endsWith('.') ? castTitle : `${castTitle}.` }
              : {})}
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
