/**
 * How a spell row casts (the rolls canvas, "Level at cast" A and "Every way to
 * cast" A): the prompt's ways to cast as tiles by source, what the tile picked
 * spends and rolls, and the level the row's dice show. Play and Spells both
 * build their rows' casting here, so the two tabs offer the same ways.
 */
import type { Entity } from '@/data5e/copyMod';
import {
  type ChargeLookup,
  chargeCosts,
  isItemChargeKey,
  itemChargeKey,
  itemChargesOf,
} from '@/engine/curated/itemCharges';
import { applyEffect, type HpLimits } from '@/engine/effectLife';
import { ADDED_SLOTS_USAGE } from '@/engine/effects/addedSpells';
import {
  type CharacterDoc,
  type DerivedSheet,
  refUid,
  type SpellcastingBlock,
} from '@/engine/types';
import { randomId } from '@/lib/randomId';
import { type AllMissOnOne, spellAttackPlan } from '@/play/spellAttacks';
import { type SpellRollAction, spellRollActions } from '@/play/spellRolls';
import { rememberCastLevel } from '@/stores/castLevels';
import type { DocUpdater } from '@/stores/characterSession';
import type {
  AllMissRule,
  AttackCount,
  CastDice,
  DamageExtra,
  HeldCast,
  SelfHurt,
} from '@/stores/heldRoll';
import {
  type CastContext,
  type CastResource,
  type CastSpellInfo,
  type CastTile,
  type CastWay,
  type ChargeWay,
  castNote,
  castResourceId,
  castResourceLabel,
  castWays,
  defaultCastTile,
  ordinal,
  type RitualWay,
  type UseWay,
  upcastEffectSummary,
} from './castResources';
import { castBuff } from './damageAdds';
import { castGrantedAsking, castSpellAsking } from './namedStarts';

/** One spell on one row, and what casting it can spend. */
export interface SpellCast {
  doc: CharacterDoc;
  sheet: DerivedSheet;
  update: DocUpdater;
  hp: HpLimits;
  info: CastSpellInfo;
  /**
   * The name a grant was written with, which may be the spell's other one (the
   * free rules' for the book's, or the reverse). The sheet's grants and an
   * item's charges hold that name, so they are matched on it, never on `info`'s.
   */
  grantedAs?: string | undefined;
  entity: Entity | undefined;
  /** The spell's own level. */
  level: number;
  /** The class whose slots it casts with: none for an innate grant. */
  block?: SpellcastingBlock | undefined;
  /**
   * The class it is a spell of, when that is not `block`'s: an innate grant from
   * a class or subclass (a Light Domain's Light is a Cleric cantrip).
   */
  className?: string | undefined;
  abilityModifier?: number | undefined;
  /** An innate grant's own pool of uses, which this row casts from. */
  grantPool?: UseWay | undefined;
  /**
   * The pool of free uses a slot row also holds (`grantRows`): while one is
   * left the cast starts on it, so a free cast is spent before a slot.
   */
  freeFirst?: string | undefined;
  /**
   * An item's grant's numbers (`grantNumbersKey`): two grants of one spell
   * cast with other ones are two rows, and two casts (`castRowId`).
   */
  numbers?: string | undefined;
  /** It casts with a spell attack: its hit offers the damage, and its d20 is the prompt's. */
  attack: boolean;
  /** It can be cast as a ritual (`ritualWay`): beside its slots, or as the only way. */
  ritual?: RitualWay | undefined;
  /**
   * A spell the player added "With your slots": it spends `block`'s slots, yet
   * is no spell of that class, so its row is its own (`castRowId`) and what
   * the class adds to its spells' damage does not reach it.
   */
  outsideClass?: true | undefined;
  /** The registry's lookups: what a carried item's charges cast (`itemChargesOf`). */
  entities: ChargeLookup;
  /**
   * What the caster takes of damage of `damageType` their own spell deals them
   * (Jim's Magic Missile's misfire), once their defenses have their say, and
   * taking it. Absent where the sheet cannot take damage from the row.
   */
  selfHurt?: ((amount: number, damageType: string | undefined) => SelfHurt) | undefined;
}

const lower = (s: string) => s.trim().toLowerCase();

/** What the sheet's grants and an item's charges call this cast's spell. */
const writtenName = (c: SpellCast) => c.grantedAs ?? c.info.name;

/** The character's spell damage bonuses whose limits all hold for this cast, as a spell of its row's class. */
function castBonusesThatApply(c: SpellCast): DerivedSheet['spellDamageBonuses'] {
  const name = typeof c.entity?.name === 'string' ? lower(c.entity.name) : lower(c.info.name);
  const cls = c.outsideClass === true ? undefined : (c.className ?? c.block?.className);
  const school = typeof c.entity?.school === 'string' ? c.entity.school.toUpperCase() : undefined;
  return c.sheet.spellDamageBonuses.filter(
    (b) =>
      (b.spells === undefined || b.spells.some((s) => lower(s) === name)) &&
      (b.className === undefined || (cls !== undefined && lower(cls) === lower(b.className))) &&
      (b.cantrips !== true || c.level === 0) &&
      (b.school === undefined || school === b.school.toUpperCase()),
  );
}

/**
 * What the character adds to this cast's damage (`DerivedSheet.spellDamageBonuses`):
 * each bonus whose limits all hold for the spell, cast as a spell of its row's class.
 */
export function castDamageBonuses(c: SpellCast): Array<{ amount: number; oneRoll?: true }> {
  return castBonusesThatApply(c).map((b) => ({
    amount: b.amount,
    ...(b.oneRoll === true ? { oneRoll: true as const } : {}),
  }));
}

/**
 * The bonuses this cast adds to one damage roll alone (Empowered Evocation,
 * 2024 Elemental Affinity), with what gives each: what a spell of several
 * attack rolls offers once per cast rather than on every hit.
 */
export function castOnceDamageBonuses(c: SpellCast): Array<{ source: string; amount: number }> {
  return castBonusesThatApply(c)
    .filter((b) => b.oneRoll === true)
    .map((b) => ({ source: b.origin, amount: b.amount }));
}

/** A volley's rule that a 1 on any roll misses them all, with the caster's defenses to read its damage. */
function missRule(c: SpellCast, miss: AllMissOnOne): AllMissRule {
  const hurtBy = c.selfHurt;
  return {
    reason: miss.reason,
    ...(miss.selfDamagePerAttack === undefined
      ? {}
      : { selfDamagePerAttack: miss.selfDamagePerAttack }),
    ...(miss.damageType === undefined ? {} : { damageType: miss.damageType }),
    ...(hurtBy === undefined ? {} : { hurt: (amount: number) => hurtBy(amount, miss.damageType) }),
  };
}

/**
 * The attack rolls a cast of this row's spell makes at `slotLevel`, when it
 * makes more than one (Scorching Ray's rays, Eldritch Blast's beams).
 */
export function castAttackCount(c: SpellCast, slotLevel: number): AttackCount | undefined {
  if (!c.attack) return undefined;
  const plan = spellAttackPlan(c.entity, { characterLevel: c.sheet.totalLevel, slotLevel });
  if (plan === undefined) return undefined;
  const miss = plan.allMissOnOne;
  return {
    count: plan.count,
    unit: plan.unit,
    ...(plan.upTo === true ? { upTo: true as const } : {}),
    ...(plan.batchBlocked === undefined ? {} : { batchBlocked: plan.batchBlocked }),
    ...(plan.distinctTargets === true ? { distinctTargets: true as const } : {}),
    ...(miss === undefined ? {} : { allMissOnOne: missRule(c, miss) }),
    slotLevel,
  };
}

/**
 * What a cast of several attack rolls offers once, on the damage of one hit
 * (Empowered Evocation, 2024 Elemental Affinity): on to start until `used`
 * says it went on an earlier hit of the cast, and `pay` notes it went. Rolled
 * into the spell's own damage, once on a crit. None for a spell of one roll,
 * whose damage chip has it already.
 */
export function castOnceExtras(
  c: SpellCast,
  slotLevel: number,
  used: boolean,
  pay: () => void,
): DamageExtra[] {
  if (castAttackCount(c, slotLevel) === undefined) return [];
  // Nothing to add with no bonus (a modifier of +0 or less).
  const adds = castOnceDamageBonuses(c).filter((b) => b.amount > 0);
  return adds.map((b, i) => ({
    key: `once-cast:${String(i)}`,
    dice: String(b.amount),
    source: b.source,
    label: b.source,
    kind: 'add',
    folds: true,
    noCrit: true,
    per: 'first',
    tag: used ? 'once per cast, used' : 'once per cast',
    on: !used,
    ...(used ? { note: `${b.source} went on an earlier hit of this cast.` } : {}),
    pay: () => {
      pay();
      return true;
    },
  }));
}

/** The spell's rolls when cast at `slotLevel`, with what the character adds to its damage. */
export function castRolls(c: SpellCast, slotLevel: number): SpellRollAction[] {
  return spellRollActions(c.entity, {
    characterLevel: c.sheet.totalLevel,
    slotLevel,
    abilityModifier: c.abilityModifier,
    damageBonuses: castDamageBonuses(c),
  });
}

/** The carried items whose charges cast `name`, with what each level costs (`itemChargesOf`). */
export function itemChargeWays(
  doc: CharacterDoc,
  sheet: DerivedSheet,
  name: string,
  spellLevel: number,
  entities: ChargeLookup,
): ChargeWay[] {
  const out: ChargeWay[] = [];
  for (const entry of doc.equipment) {
    if (!entry.equipped || entry.ref === undefined) continue;
    const row = itemChargesOf(entities, doc.id, entry.ref);
    // The pool is there only while the item's magic works (attuned, where it asks).
    const pool = sheet.resources.find((r) => r.key === itemChargeKey(entry.id));
    if (row === undefined || pool === undefined) continue;
    const costs = chargeCosts(row, name, spellLevel);
    if (costs.length === 0) continue;
    const fixed = row.dc !== undefined || row.attack !== undefined;
    out.push({
      key: pool.key,
      label: pool.origin,
      max: pool.max,
      costs,
      ...(fixed ? { fixed: true as const } : {}),
    });
  }
  // Two of one item are two pools: number them, so each tile says which.
  return out.map((way) => {
    const same = out.filter((w) => w.label === way.label);
    return same.length < 2 ? way : { ...way, label: `${way.label} ${same.indexOf(way) + 1}` };
  });
}

/**
 * The innate and feat grants of `name` with a pool of their own (Infernal
 * Legacy's Hellish Rebuke), so a class row offers them beside its slots. An
 * item's charges are not a use: `itemChargeWays` offers them, priced by level.
 * Nor is a use of an item whose text fixes its DC (`fixed`): its own row has it.
 */
export function grantUseWays(sheet: DerivedSheet, name: string): UseWay[] {
  return sheet.grantedSpells.flatMap((g) => {
    if (
      g.usage === 'prepared' ||
      g.resourceKey === undefined ||
      isItemChargeKey(g.resourceKey) ||
      g.fixed !== undefined ||
      lower(g.name) !== lower(name)
    ) {
      return [];
    }
    const pool = sheet.resources.find((r) => r.key === g.resourceKey);
    return pool === undefined ? [] : [{ key: pool.key, label: g.origin, max: pool.max }];
  });
}

/** A named entry anywhere in a feature's entries: "Ritual Casting" inside a 2014 Spellcasting. */
function namesEntry(entries: unknown, name: RegExp): boolean {
  if (Array.isArray(entries)) return entries.some((e) => namesEntry(e, name));
  if (entries === null || typeof entries !== 'object') return false;
  const e = entries as { name?: unknown; entries?: unknown; items?: unknown };
  if (typeof e.name === 'string' && name.test(e.name)) return true;
  return namesEntry(e.entries, name) || namesEntry(e.items, name);
}

const RITUAL_FEATURE = /^ritual (casting|adept)$/i;

/**
 * Whether a class's own features say it casts rituals: 2014's "Ritual
 * Casting" (Bard, Cleric, Druid, Wizard and Artificer write it inside their
 * Spellcasting) or 2024's Ritual Adept, as the data has them.
 */
function classCastsRituals(sheet: DerivedSheet, block: SpellcastingBlock): boolean {
  return sheet.features.some(
    (f) =>
      f.origin.uid === block.classUid &&
      (RITUAL_FEATURE.test(f.name) || namesEntry(f.entries, RITUAL_FEATURE)),
  );
}

/**
 * How a class spell can be cast as a ritual, if at all. The spell needs the
 * Ritual tag. Under the 2024 rules any caster casts a prepared ritual spell as
 * a ritual; under 2014 only a class whose features say so (Ritual Casting). A
 * spell the class has not prepared casts as a ritual only from a spellbook
 * whose class says it need not be prepared (a wizard's, both editions).
 */
export function ritualWay(
  sheet: DerivedSheet,
  block: SpellcastingBlock,
  entity: Entity | undefined,
  rulesVersion: CharacterDoc['rulesVersion'],
  prepared: boolean,
): RitualWay | undefined {
  if ((entity?.meta as { ritual?: unknown } | undefined)?.ritual !== true) return undefined;
  if (entity?.level === 0) return undefined;
  const byFeature = classCastsRituals(sheet, block);
  if (prepared) return rulesVersion === '2024' || byFeature ? 'also' : undefined;
  return block.mode === 'spellbook' && byFeature ? 'only' : undefined;
}

function contextOf(c: SpellCast): CastContext {
  return {
    block: c.block,
    play: c.doc.play,
    pools: c.sheet.resources,
    spell: c.entity,
    spellLevel: c.level,
    characterLevel: c.sheet.totalLevel,
    rulesVersion: c.doc.rulesVersion,
    classes: c.doc.classes,
  };
}

/**
 * The class block a granted spell casts with: its own class's when a class or
 * subclass grants it, since two classes can share an ability (a Fiend
 * Patron's spells are the Warlock's, pact slots and all, beside a Paladin who
 * also casts with Charisma), else the first block of its ability.
 */
export function grantBlock(
  g: Pick<DerivedSheet['grantedSpells'][number], 'ability' | 'className'>,
  sheet: Pick<DerivedSheet, 'spellcasting'>,
  classes: CharacterDoc['classes'],
): SpellcastingBlock | undefined {
  const own = classes.find((c) => c.ref.name === g.className);
  const ownBlock =
    own === undefined
      ? undefined
      : sheet.spellcasting.find((sc) => sc.classUid === refUid(own.ref));
  return ownBlock ?? sheet.spellcasting.find((sc) => sc.ability === g.ability);
}

/**
 * The class block a granted spell's row spends slots from: an always-prepared
 * grant's (`grantBlock`, else the first class's), or for a spell the player
 * added "With your slots" the block of its ability, else the first, without
 * the Mystic Arcanum, which pays only for the Warlock's own chosen spell. None
 * for an innate grant, which spends its own pool or casts at will, nor for an
 * added one on a character with no casting class to spend from.
 */
export function grantSlotBlock(
  g: Pick<DerivedSheet['grantedSpells'][number], 'ability' | 'className' | 'usage'>,
  sheet: Pick<DerivedSheet, 'spellcasting'>,
  classes: CharacterDoc['classes'],
): SpellcastingBlock | undefined {
  if (g.usage !== 'prepared' && g.usage !== ADDED_SLOTS_USAGE) return undefined;
  const block = grantBlock(g, sheet, classes) ?? sheet.spellcasting[0];
  if (block === undefined || g.usage === 'prepared') return block;
  const { mysticArcanum: _arcanum, ...slots } = block;
  return slots;
}

/**
 * What a granted spell casts with: its save DC, its spell attack bonus, and
 * the ability modifier its dice add. An item's says them (what its text fixes,
 * or the character's own spellcasting); any other grant's are by its ability,
 * and absent with none.
 */
export function grantCast(
  g: DerivedSheet['grantedSpells'][number],
  sheet: Pick<DerivedSheet, 'abilities' | 'profBonus'>,
): { dc?: number; attack?: number; mod?: number } {
  const mod = g.ability === undefined ? g.mod : sheet.abilities[g.ability].mod;
  const byAbility =
    g.ability === undefined ? undefined : sheet.profBonus.value + sheet.abilities[g.ability].mod;
  const attack = g.attack ?? byAbility;
  const dc = g.dc ?? (byAbility === undefined ? undefined : 8 + byAbility);
  return {
    ...(dc === undefined ? {} : { dc }),
    ...(attack === undefined ? {} : { attack }),
    ...(mod === undefined ? {} : { mod }),
  };
}

/** Whether a grant's row is paid in a carried item's charges (an item's own `charges` effect's spell). */
export function paidInCharges(c: SpellCast): boolean {
  return c.block === undefined && c.grantPool !== undefined && isItemChargeKey(c.grantPool.key);
}

/** Every way this row's spell can be cast now, grouped by source. */
export function castWaysOf(c: SpellCast): CastWay[] {
  // An at-will grant casts for nothing, at once: an item's charges are the class row's.
  if (c.block === undefined && c.grantPool === undefined) return [];
  const charges = itemChargeWays(c.doc, c.sheet, writtenName(c), c.level, c.entities);
  // A grant paid in an item's charges offers that copy's, priced by level, and no use.
  if (paidInCharges(c)) {
    return castWays(contextOf(c), { charges: charges.filter((w) => w.key === c.grantPool?.key) });
  }
  // A class row offers every grant's pool of the spell; a grant's row, its own.
  const uses =
    c.block !== undefined
      ? grantUseWays(c.sheet, writtenName(c))
      : c.grantPool === undefined
        ? []
        : [c.grantPool];
  // A spell cast only as a ritual spends nothing else.
  if (c.block !== undefined && c.ritual === 'only')
    return castWays(contextOf(c), { ritual: 'only' });
  // Another row offers an item's charges only where the item casts with the
  // character's numbers: one whose text fixes a DC has its own row for them.
  return castWays(contextOf(c), {
    uses,
    charges: charges.filter((w) => w.fixed !== true),
    ...(c.block !== undefined && c.ritual !== undefined ? { ritual: c.ritual } : {}),
  });
}

/**
 * What a cast with nothing to choose (`castNow`) takes from a grant's pool:
 * one use, or the charges the spell costs at its own level from the item's.
 * None when the item no longer casts it, so the row cannot cast it.
 */
function directCost(c: SpellCast): number | undefined {
  if (!paidInCharges(c)) return 1;
  const way = itemChargeWays(c.doc, c.sheet, writtenName(c), c.level, c.entities).find(
    (w) => w.key === c.grantPool?.key,
  );
  return way?.costs.find((x) => x.level === c.level)?.cost;
}

/**
 * Whether a grant's row cannot cast now, with `remaining` left in its pool:
 * spent, with nothing else to cast it with, or paid in an item's charges with
 * too few left for any level. It must not then go on marking the turn.
 */
export function grantUsedUp(c: SpellCast, remaining: number | undefined): boolean {
  if (remaining === undefined || castsByPrompt(c)) return false;
  const cost = directCost(c);
  return cost === undefined || remaining < cost;
}

/** Why a row's cast button is off (`grantUsedUp`): its charges cannot pay, or its uses are spent. */
export function usedUpTitle(c: SpellCast): string {
  return paidInCharges(c) ? 'Not enough charges left' : 'No uses left until you rest';
}

/** A limited grant's badge title: where its uses come from, or that none are left. */
export function grantBadgeTitle(usage: string | undefined, origin: string, spent: boolean): string {
  if (!spent) return `${usage ?? ''} from ${origin}`;
  return usage === 'charges' ? 'No charges left' : 'No uses left until you rest';
}

/**
 * The words after a limited grant's count: "per day" for "1/day", and an
 * item's charges by their name, "charges".
 */
export function grantLimitWords(usage: string | undefined): string {
  const per = usage?.split('/')[1];
  return per === undefined ? (usage ?? '') : `per ${per}`;
}

/**
 * The row a cast comes from: a spell can sit on a class's row and on a
 * grant's (Bless always prepared, and once a day from a feat).
 */
export function castRowId(c: SpellCast): string {
  const from =
    c.outsideClass === true ? 'added' : (c.block?.classUid ?? c.grantPool?.key ?? 'innate');
  // A class's or a pool's row is one of its kind already; two at-will grants
  // of one spell are not, without their numbers.
  const row = from === 'innate' && c.numbers !== undefined ? `|${c.numbers}` : '';
  // By the name it was written with: a class's own pick of the spell under its
  // other name is a row of its own on Play, with its own ways to cast.
  return `${c.doc.id}|${from}|${writtenName(c)}|${c.info.source}${row}`.toLowerCase();
}

type Grant = DerivedSheet['grantedSpells'][number];

/**
 * An item's grant's numbers (`DerivedSheet.grantedSpells`) as a key, which
 * keeps its row apart from another grant of the spell cast with other ones:
 * those its text fixes (and whether it names an ability), or `own` for the
 * character's, never their values, which an effect in play moves (the row
 * would be another, and a cast waiting in the prompt dropped). None for a
 * grant without numbers.
 */
export function grantNumbersKey(g: Grant): string | undefined {
  if (g.fixed !== undefined) {
    return `${g.fixed.dc ?? ''}/${g.fixed.attack ?? ''}/${g.ability ?? ''}`;
  }
  return g.dc === undefined && g.attack === undefined && g.mod === undefined ? undefined : 'own';
}

/** A granted spell's row, one of a kind as the sheet lists them (`dedupeGrantedSpells`). */
export function grantRowKey(g: Grant): string {
  return `${g.name}|${g.source}|${g.resourceKey ?? ''}|${g.added ? 'added' : ''}|${grantNumbersKey(g) ?? ''}`;
}

/**
 * What the prompt says for this row now (each heading, tile and note): when it
 * changes, a waiting cast is rebuilt.
 */
export function castWaysKey(c: SpellCast): string {
  const ctx = contextOf(c);
  return castWaysOf(c)
    .flatMap((w) => [
      `${w.title}:${w.sub ?? ''}`,
      ...w.tiles.map(
        (t) =>
          `${castResourceId(t.resource)}:${t.sub}:${String(t.ok)}:${castNote(t.resource, ctx)}`,
      ),
    ])
    .join('\n');
}

/** The tile this row's cast starts on: the free use its row holds, while one is left, else the usual. */
function startTile(c: SpellCast, ways: readonly CastWay[]): CastTile | undefined {
  const free =
    c.freeFirst === undefined
      ? undefined
      : ways
          .flatMap((w) => w.tiles)
          .find((t) => t.ok && t.resource.kind === 'uses' && t.resource.key === c.freeFirst);
  return free ?? defaultCastTile(ways, contextOf(c));
}

/** The level a cast of this row starts at: its first tile's, or the spell's own. */
export function castStartLevel(c: SpellCast): number {
  return startTile(c, castWaysOf(c))?.resource.level ?? c.level;
}

/** Can this row cast through the prompt: a leveled spell with a class's slots, or a way left that can pay. */
export function castsByPrompt(c: SpellCast): boolean {
  if (c.level === 0) return false;
  if (c.block !== undefined) return true;
  return castWaysOf(c).some((w) => w.tiles.some((t) => t.ok));
}

/**
 * The spell's dice at `level`: the chip that casts it, or the damage its
 * attack's hit offers; with `label`, its roll of that label, in any case (the
 * 2024 text writes "Fire damage", the 2014 "fire damage").
 */
export function castDiceAt(c: SpellCast, level: number, label?: string): CastDice | undefined {
  const rolls = castRolls(c, level);
  const roll =
    label !== undefined
      ? rolls.find((r) => r.label.toLowerCase() === label.toLowerCase())
      : c.attack
        ? rolls.find((r) => r.variant === 'damage')
        : rolls[0];
  if (roll === undefined) return undefined;
  const kind = roll.variant === 'dice' ? undefined : roll.variant;
  return {
    expr: roll.expr,
    label: roll.label,
    kind,
    ...(roll.critExpr === undefined ? {} : { critExpr: roll.critExpr }),
  };
}

/**
 * The prompt's cast: the ways to cast as tiles, starting on the one an
 * unchosen cast has always spent, and what the tile picked spends and rolls.
 * Casting remembers the level, for the row's damage chip.
 */
export function castPlan(c: SpellCast): HeldCast {
  const ctx = contextOf(c);
  const ways = castWaysOf(c);
  const tiles = ways.flatMap((w) => w.tiles);
  const resourceOf = (id: string | null): CastResource | undefined =>
    tiles.find((t) => t.ok && castResourceId(t.resource) === id)?.resource;
  const levelOf = (id: string | null) => resourceOf(id)?.level ?? c.level;
  const start = startTile(c, ways);
  return {
    id: castRowId(c),
    spell: c.info.name,
    groups: ways.map((w) => ({
      title: w.title,
      sub: w.sub,
      tiles: w.tiles.map((t) => ({
        id: castResourceId(t.resource),
        head: t.resource.kind === 'ritual' ? 'Ritual' : ordinal(t.resource.level),
        sub: t.sub,
        ok: t.ok,
        aria: `${castResourceLabel(t.resource)}, ${t.sub}${t.ok ? '' : ', cannot pay now'}`,
      })),
    })),
    picked: start === undefined ? null : castResourceId(start.resource),
    note: (id) => castNote(resourceOf(id), ctx),
    dice: (id, label) => castDiceAt(c, levelOf(id), label),
    attackCount: (id) => castAttackCount(c, levelOf(id)),
    line: (id) => {
      const level = levelOf(id);
      const dice = upcastEffectSummary(c.entity, c.sheet.totalLevel, level);
      const at = `${ordinal(level)} level${resourceOf(id)?.kind === 'ritual' ? ', as a ritual' : ''}`;
      if (dice === undefined) return at;
      return c.attack ? `${at}, then ${dice}` : `${at}: ${dice}`;
    },
    cast: (id) => {
      const resource = resourceOf(id) ?? { kind: 'none', level: c.level };
      rememberCastLevel(castRowId(c), resource.level);
      castSpellAsking(c.update, c.hp, c.block, c.level, c.info, resource);
      startBuff(c);
    },
  };
}

/**
 * Puts in play what a spell does to the character's weapon hits for its
 * duration, with no concentration to hold it (2024 Divine Favor's d4): an
 * effect named for the spell, so its dice roll with every weapon's damage, and
 * it ends on a rest or by hand as other effects do.
 */
function startBuff(c: SpellCast): void {
  const buff = castBuff(c.entity);
  if (buff === undefined) return;
  c.update(
    (d) =>
      void applyEffect(
        d.play,
        {
          id: randomId(),
          name: c.info.name,
          parts: [
            {
              kind: 'damageDie',
              scope: 'all',
              dice: buff.dice,
              ...(buff.damageType === undefined ? {} : { damageType: buff.damageType }),
              weaponsOnly: true,
            },
          ],
          ...(buff.minutes === undefined ? {} : { lasts: { minutes: buff.minutes } }),
        },
        c.hp,
      ),
    `Started ${c.info.name}`,
  );
}

/**
 * Casts at once, with nothing to choose: a cantrip, or an innate grant cast at
 * will. Either marks its slice of the turn, and concentration when it needs it.
 */
export function castNow(c: SpellCast): void {
  if (c.block === undefined) {
    // A grant's own pool, when it has one, still pays for a cantrip: an item's
    // charges, what the cantrip costs.
    const pool = c.grantPool;
    const cost = directCost(c) ?? 1;
    castGrantedAsking(c.update, c.hp, c.info, pool && { key: pool.key, max: pool.max, cost });
  } else if (c.level === 0) {
    castSpellAsking(c.update, c.hp, c.block, 0, c.info, { kind: 'cantrip', level: 0 });
  } else {
    castSpellAsking(c.update, c.hp, c.block, c.level, c.info);
  }
  startBuff(c);
}
