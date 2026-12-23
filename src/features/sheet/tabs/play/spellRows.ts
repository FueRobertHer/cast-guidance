import type { Entity } from '@/data5e/copyMod';
import { hasSpellAttack, hasVerbal, spellAttackRange } from '@/data5e/spellFacts';
import { d20Expr } from '@/dice/expr';
import type { D20Test } from '@/engine/conditions';
import type { Ability, CharacterDoc, DerivedSheet, SpellcastingBlock } from '@/engine/types';
import { castRolls, grantCast, ritualWay, type SpellCast } from '@/features/sheet/castPlan';
import {
  castingEconomy,
  isConcentratingOn,
  longCastTime,
  type RitualWay,
} from '@/features/sheet/castResources';
import type { ConditionLimits } from '@/play/conditionEffects';

/** A spell's slice of the turn on Play's filter: the turn's three, or longer. */
export type SpellTime = 'action' | 'bonus' | 'reaction' | 'longer';

/** What Play's filter narrows by beside the casting time and the level. */
export type SpellTrait = 'concentration' | 'ritual';

/** One row of Play's spell card: a spell, and the class it casts as. */
export interface PlaySpellRow {
  /** Unique in the card: a spell's row per class is its own. */
  key: string;
  ref: { name: string; source: string };
  entity: Entity | undefined;
  block: SpellcastingBlock;
  ritual: RitualWay | undefined;
  /** Its class's name, where the spell has a row for another class too. */
  tag?: string;
  /**
   * Every class uid whose list the row stands for, its own first: a class
   * whose cast another covers joins the row that covers it. The class filter
   * reads it; the row shows no class words for it.
   */
  classes: readonly string[];
  /** Undefined while no file says (still downloading, or a spell no file holds). */
  level: number | undefined;
  time: SpellTime | undefined;
  /** "1 min" for a cast longer than a turn (`longCastTime`). */
  longTime: string | undefined;
  concentration: boolean;
}

/**
 * A spell's slice of the turn, as Play's filter and its rail read it. A spell
 * cast only as a ritual takes 10 minutes longer, so it takes no slice of the
 * turn: its rail stays empty and it answers "Longer" (the owner's call,
 * 2026-12-09), whatever its own casting time. Undefined while no file says.
 */
function spellTime(
  entity: Entity | undefined,
  ritual: RitualWay | undefined,
): SpellTime | undefined {
  if (ritual === 'only') return 'longer';
  return castingEconomy(entity) ?? (longCastTime(entity) !== undefined ? 'longer' : undefined);
}

/** A spell attack chip's numbers: the modifier, its d20 expression, and its range where it has one. */
export interface SpellRowAttack {
  modifier: number;
  expr: string;
  range: 'melee' | 'ranged' | undefined;
}

/**
 * What a spell row shows of its spell (DS-001 SpellRow), on Play's spell card,
 * Play's granted spells and the Spells tab alike (`SpellRowLine`).
 */
export interface SpellRowModel {
  /** Undefined while no file says. */
  level: number | undefined;
  /** Its slice of the turn on Play's filter (`spellTime`). */
  time: SpellTime | undefined;
  /**
   * The mark in the rail before the name (plan PR 15): the slice of the turn
   * it takes. None for a cast longer than a turn, one cast only as a ritual,
   * or one whose casting time no file says.
   */
  rail: 'action' | 'bonus' | 'reaction' | undefined;
  /** "1 min" for a cast longer than a turn (`longCastTime`). */
  longTime: string | undefined;
  concentration: boolean;
  /** The character is concentrating on it now. */
  running: boolean;
  ritual: RitualWay | undefined;
  /** Why a character who cannot speak cannot cast it as written, or undefined. */
  verbalBlock: string | undefined;
  /** Its spell attack, where it makes one and the row has a modifier for it. */
  attack: SpellRowAttack | undefined;
}

/**
 * A spell row's model, the same rules for every row: the rail and the filter
 * read the one casting time, a spell cast only as a ritual leaves the rail
 * empty, the verbal warning reads the conditions that stop speech, and the
 * spell attack is the class's modifier (`block`) or the grant's (`grant`,
 * `grantCast`). `cast` is the row's own cast, as its surface pays for it:
 * its ritual is the row's.
 */
export function spellRowModel(
  entity: Entity | undefined,
  cast: Pick<SpellCast, 'doc' | 'sheet' | 'info' | 'grantedAs' | 'ritual'>,
  where: { block: SpellcastingBlock } | { grant: DerivedSheet['grantedSpells'][number] },
  conditions: Pick<ConditionLimits, 'noVerbal'>,
): SpellRowModel {
  const time = spellTime(entity, cast.ritual);
  const modifier =
    'block' in where ? where.block.attackMod.value : grantCast(where.grant, cast.sheet).attack;
  return {
    level: typeof entity?.level === 'number' ? entity.level : undefined,
    time,
    rail: time === 'longer' ? undefined : time,
    longTime: longCastTime(entity),
    concentration: cast.info.concentration === true,
    // Under any of its names: another row may have cast it under its other one.
    running: [cast.info.name, cast.grantedAs, entity?.name].some(
      (n) => typeof n === 'string' && isConcentratingOn(cast.doc.play, n),
    ),
    ritual: cast.ritual,
    verbalBlock:
      conditions.noVerbal.length > 0 && hasVerbal(entity)
        ? `${conditions.noVerbal.join(', ')}: you can't speak, and this spell has a verbal component`
        : undefined,
    attack:
      modifier !== undefined && hasSpellAttack(entity)
        ? { modifier, expr: d20Expr(modifier), range: spellAttackRange(entity) }
        : undefined,
  };
}

/**
 * A spell attack as an effect's filter reads it on Play (`D20Test`): whose
 * spell it is (Innate Sorcery), the ability it is cast with (Elven Accuracy),
 * and its range where it has one (a melee spell attack is a melee attack:
 * flanking, a melee rider).
 */
export function spellAttackTest(
  attack: SpellRowAttack,
  className: string | undefined,
  ability: Ability | undefined,
): D20Test {
  return {
    kind: 'attack',
    attack: 'spell',
    className,
    ability,
    ...(attack.range === undefined ? {} : { range: attack.range }),
  };
}

/** Past this many rows, the card gains a search field and filter chips (DS-001 FilterChips). */
export const SPELLS_BEFORE_FILTER = 6;

const uidOf = (ref: { name: string; source: string }) => `${ref.name}|${ref.source}`.toLowerCase();

/** The ways a row casts: with slots (prepared, or a cantrip) and as a ritual. */
function ways(ritual: RitualWay | undefined): { slots: boolean; ritual: boolean } {
  return { slots: ritual !== 'only', ritual: ritual !== undefined };
}

// A class's own pact slot: another class's spells reach the Warlock's too
// (`sharedPactSlots`), but only after their own slots, so the Warlock's cast,
// which starts on it, is still the one that covers a spell both share.
const pactFor = (block: SpellcastingBlock, level: number) =>
  block.pactSlots !== undefined && block.pactSlots.count > 0 && block.pactSlots.level >= level;

const arcanumFor = (block: SpellcastingBlock, level: number) =>
  block.mysticArcanum?.includes(level) === true;

/** The spell's rolls cast at its own level: its dice with what the class adds to them. */
const rollsKey = (cast: SpellCast) => JSON.stringify(castRolls(cast, cast.level));

/**
 * Whether casting a spell as one class offers everything casting it as another
 * does (an owner decision, 2026-12-05, on Play D5): the same save DC, attack and
 * ability modifier, the same damage additions, and every way the other has to
 * pay for it (its pact slot, its Mystic Arcanum, a ritual). The leveled slots
 * are every class's alike. A Paladin's spell a Warlock casts too is covered by
 * the Warlock's, which adds the pact slot.
 *
 * Damage additions count where they change the spell's rolls: one class's
 * bonus to cantrip damage leaves a Guidance with no dice the same either way.
 */
export function castCovers(
  a: { block: SpellcastingBlock; ritual: RitualWay | undefined; cast: SpellCast },
  b: { block: SpellcastingBlock; ritual: RitualWay | undefined; cast: SpellCast },
): boolean {
  if (a.block.saveDc.value !== b.block.saveDc.value) return false;
  if (a.block.attackMod.value !== b.block.attackMod.value) return false;
  if (a.cast.abilityModifier !== b.cast.abilityModifier) return false;
  if (rollsKey(a.cast) !== rollsKey(b.cast)) return false;
  const wa = ways(a.ritual);
  const wb = ways(b.ritual);
  if ((wb.slots && !wa.slots) || (wb.ritual && !wa.ritual)) return false;
  const level = b.cast.level;
  if (level > 0 && pactFor(b.block, level) && !pactFor(a.block, level)) return false;
  if (level > 0 && arcanumFor(b.block, level) && !arcanumFor(a.block, level)) return false;
  return true;
}

/**
 * Every casting class's spells to cast on Play, as one list (DS-001 SpellRow,
 * "On Play"): what each class has prepared (or knows), a wizard's unprepared
 * rituals as rituals, by level then name. A spell two classes both cast is one
 * row when one's cast covers the other's (`castCovers`), cast as that class;
 * otherwise one row per class, each tagged with its class, so Cast knows whose
 * numbers to use. With three, each class another covers goes and the rest are
 * tagged. `unprepared` counts the leveled spells left to Spells, per class: a
 * Cleric's unprepared copy of the Wizard's spell is still one to gain.
 */
export function playSpellRows({
  blocks,
  doc,
  sheet,
  spellEntity,
  spellLevelOf,
  concentrationOf,
  alwaysPrepared,
  classSpellCast,
}: {
  blocks: readonly SpellcastingBlock[];
  doc: CharacterDoc;
  sheet: DerivedSheet;
  spellEntity: (name: string, source: string) => Entity | undefined;
  spellLevelOf: (name: string, source: string) => number;
  concentrationOf: (name: string, source: string) => boolean;
  alwaysPrepared: ReadonlySet<string>;
  classSpellCast: (sc: SpellcastingBlock, ref: { name: string; source: string }) => SpellCast;
}): { rows: PlaySpellRow[]; unprepared: number } {
  let unprepared = 0;
  // Each class's castable spells, in class order, grouped by spell.
  const bySpell = new Map<
    string,
    Array<{
      ref: { name: string; source: string };
      entity: Entity | undefined;
      block: SpellcastingBlock;
      ritual: RitualWay | undefined;
    }>
  >();
  for (const block of blocks) {
    const state = doc.spellcasting[block.classUid];
    if (state === undefined) continue;
    const preparedUids = new Set(state.prepared.map(uidOf));
    // A class that prepares its spells casts those here, and a wizard's
    // unprepared rituals as rituals; the rest wait on Spells, a tap from
    // preparing. A cantrip is never prepared, always cast, and a spell whose
    // level no file says yet stays, as it was.
    const prepares = block.mode === 'prepared' || block.mode === 'spellbook';
    for (const ref of state.known) {
      const entity = spellEntity(ref.name, ref.source);
      const prepared =
        !prepares ||
        typeof entity?.level !== 'number' ||
        entity.level === 0 ||
        preparedUids.has(uidOf(ref));
      const ritual = ritualWay(sheet, block, entity, doc.rulesVersion, prepared);
      if (prepared || ritual === 'only') {
        const uid = uidOf(ref);
        const list = bySpell.get(uid) ?? [];
        list.push({ ref, entity, block, ritual });
        bySpell.set(uid, list);
      } else if (!alwaysPrepared.has(ref.name.toLowerCase())) {
        // Always prepared too: its grant's row casts it.
        unprepared += 1;
      }
    }
  }

  const row = (
    c: {
      ref: { name: string; source: string };
      entity: Entity | undefined;
      block: SpellcastingBlock;
      ritual: RitualWay | undefined;
    },
    tagged: boolean,
    classes: readonly string[],
  ): PlaySpellRow => {
    return {
      key: `${uidOf(c.ref)}${tagged ? `|${c.block.classUid}` : ''}`,
      ref: c.ref,
      entity: c.entity,
      block: c.block,
      ritual: c.ritual,
      ...(tagged ? { tag: c.block.className } : {}),
      classes: [...new Set(classes)],
      level: typeof c.entity?.level === 'number' ? c.entity.level : undefined,
      time: spellTime(c.entity, c.ritual),
      longTime: longCastTime(c.entity),
      concentration: concentrationOf(c.ref.name, c.ref.source),
    };
  };

  const rows: PlaySpellRow[] = [];
  for (const candidates of bySpell.values()) {
    const first = candidates[0];
    if (first === undefined) continue;
    if (candidates.length === 1) {
      rows.push(row(first, false, [first.block.classUid]));
      continue;
    }
    // Each class whose cast another's covers goes; of two that cover each
    // other (the same class listed twice, or two alike), the first stays.
    const withCast = candidates.map((c) => ({ ...c, cast: classSpellCast(c.block, c.ref) }));
    const kept = withCast.filter(
      (a, i) =>
        !withCast.some((b, j) => j !== i && castCovers(b, a) && (j < i || !castCovers(a, b))),
    );
    // A class that went is still one the row stands for, on every kept row
    // that covers it (covering is transitive, so at least one does).
    for (const c of kept) {
      const covered = withCast.filter((d) => !kept.includes(d) && castCovers(c, d));
      rows.push(
        row(c, kept.length > 1, [c.block.classUid, ...covered.map((d) => d.block.classUid)]),
      );
    }
  }
  // By level (cantrips first), then name, then class order: not alphabetically.
  const order = new Map(blocks.map((b, i) => [b.classUid, i]));
  rows.sort(
    (a, b) =>
      spellLevelOf(a.ref.name, a.ref.source) - spellLevelOf(b.ref.name, b.ref.source) ||
      a.ref.name.localeCompare(b.ref.name) ||
      (order.get(a.block.classUid) ?? 0) - (order.get(b.block.classUid) ?? 0),
  );
  return { rows, unprepared };
}

/** Play's spell filters: chips on in each group, and the search field's words. */
export interface SpellFilters {
  times: readonly SpellTime[];
  levels: readonly number[];
  traits: readonly SpellTrait[];
  /** Class uids. */
  classes: readonly string[];
  query: string;
}

export const NO_SPELL_FILTERS: SpellFilters = {
  times: [],
  levels: [],
  traits: [],
  classes: [],
  query: '',
};

const TIME_ORDER: readonly SpellTime[] = ['action', 'bonus', 'reaction', 'longer'];

/**
 * The chips worth offering for these rows: a casting time or a level only
 * where the rows have two or more (one alone narrows nothing), a trait only
 * where some rows have it and some do not, and a class, in class order, only
 * where two or more classes each stand for some row (a class whose spells all
 * went into another's rows counts).
 */
export function spellFilterOptions(
  rows: readonly PlaySpellRow[],
  blocks: readonly SpellcastingBlock[],
): {
  times: SpellTime[];
  levels: number[];
  traits: SpellTrait[];
  classes: Array<{ uid: string; name: string }>;
} {
  const classes: Array<{ uid: string; name: string }> = [];
  for (const b of blocks) {
    if (classes.some((c) => c.uid === b.classUid)) continue;
    if (rows.some((r) => r.classes.includes(b.classUid))) {
      classes.push({ uid: b.classUid, name: b.className });
    }
  }
  const times = TIME_ORDER.filter((t) => rows.some((r) => r.time === t));
  const levels = [...new Set(rows.flatMap((r) => (r.level === undefined ? [] : [r.level])))].sort(
    (a, b) => a - b,
  );
  const has: Record<SpellTrait, (r: PlaySpellRow) => boolean> = {
    concentration: (r) => r.concentration,
    ritual: (r) => r.ritual !== undefined,
  };
  const traits = (['concentration', 'ritual'] as const).filter((t) => {
    const n = rows.filter(has[t]).length;
    return n > 0 && n < rows.length;
  });
  return {
    times: times.length > 1 ? times : [],
    levels: levels.length > 1 ? levels : [],
    traits,
    classes: classes.length > 1 ? classes : [],
  };
}

/**
 * The rows the filters leave: chips in one group widen the list together,
 * chips in different groups (and the search) narrow it. A row whose file has
 * not said its level or casting time matches no chip of that group.
 */
export function filterSpellRows(rows: readonly PlaySpellRow[], f: SpellFilters): PlaySpellRow[] {
  const query = f.query.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (query === '' || r.ref.name.toLowerCase().includes(query)) &&
      (f.times.length === 0 || (r.time !== undefined && f.times.includes(r.time))) &&
      (f.levels.length === 0 || (r.level !== undefined && f.levels.includes(r.level))) &&
      (f.traits.length === 0 ||
        f.traits.some((t) => (t === 'concentration' ? r.concentration : r.ritual !== undefined))) &&
      (f.classes.length === 0 || r.classes.some((uid) => f.classes.includes(uid))),
  );
}
