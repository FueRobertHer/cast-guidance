/**
 * A spell's attack roll rules as the Workshop edits them: how many attack
 * rolls one cast makes, what each is for, its critical hit range and dice, and
 * whether a 1 on any makes every one miss (`castGuidance.spellAttack`).
 *
 * The editor shows what the sheet reads (`spellAttackPlan` and
 * `spellAttackModifiers`, the entry's own rules over its text) and writes only
 * what differs from what the text alone reads, so a copy of a book spell keeps
 * following its text until a field is changed, and a `false` is written only
 * where the text says otherwise.
 */
import type { Entity } from '@/data5e/copyMod';
import { isRecord, readSpellAttackRules, type StoredSpellAttack } from '@/engine/castGuidance';
import { formatAttackCount, spellAttackModifiers, spellAttackPlan } from '@/play/spellAttacks';
import { guidanceWith } from './EffectCards';
import type { Json } from './editorTypes';
import { ordinal } from './textReader';

/** The character levels a cantrip's attack count is given at. */
export const CANTRIP_TIERS = [1, 5, 11, 17] as const;

type Tiers = readonly [number, number, number, number];

/** What a 1 on any attack roll does when every attack rolls first. */
export interface Misfire {
  selfDamagePerAttack?: number;
  damageType?: string;
}

/** A spell's attack roll rules, each as the sheet reads it. */
export interface AttackRules {
  /** Attack rolls at the spell's own level (a cantrip's at 1st character level). */
  count: number;
  /** A cantrip's attack rolls at character levels 1, 5, 11 and 17. */
  tiers: Tiers;
  /** More attack rolls for each slot level above the spell's own. */
  perSlot: number;
  /** What each roll is for, singular. */
  unit: string;
  upTo: boolean;
  distinctTargets: boolean;
  /** The least d20 face that scores a critical hit: 20 unless something says otherwise. */
  critFrom: number;
  /** Damage a critical hit rolls in place of doubling the dice. */
  critDice?: string;
  /** Set when every attack rolls first and a 1 on any makes them all miss. */
  misfire?: Misfire;
}

const levelOf = (spell: Json) => (typeof spell.level === 'number' ? spell.level : 0);

/** `spell` with no attack rules of its own: what its text alone reads as. */
function textOnly(spell: Json): Entity {
  return { ...spell, castGuidance: guidanceWith(spell.castGuidance, { spellAttack: undefined }) };
}

/** The attack counts the sheet reads for `entity`, at each level that changes them. */
function countsOf(entity: Entity, level: number) {
  const at = (characterLevel: number, slotLevel: number) =>
    spellAttackPlan(entity, { characterLevel, slotLevel })?.count ?? 1;
  const tiers = CANTRIP_TIERS.map((l) => at(l, level)) as unknown as Tiers;
  const count = tiers[0];
  // A spell of 9th level has no higher slot, and a cantrip none at all.
  const perSlot = level > 0 && level < 9 ? Math.max(0, at(1, level + 1) - count) : 0;
  return { count, tiers, perSlot };
}

function misfireOf(
  m: StoredSpellAttack['allMissOnOne'] | Misfire | undefined,
): Misfire | undefined {
  if (m === undefined || m === false) return undefined;
  return {
    ...(m.selfDamagePerAttack !== undefined ? { selfDamagePerAttack: m.selfDamagePerAttack } : {}),
    ...(m.damageType !== undefined ? { damageType: m.damageType } : {}),
  };
}

/** What the spell's text alone reads as, with no rules of its own. */
export function textAttackRules(spell: Json): AttackRules {
  const entity = textOnly(spell);
  const level = levelOf(spell);
  // The rules beside the count show only on a plan, so it is read where the most rolls are.
  const most = spellAttackPlan(entity, { characterLevel: 20, slotLevel: level > 0 ? 9 : 0 });
  // A 1 that makes every attack miss is read from the text whatever its count,
  // so a count the text never gives still has the text's misfire under it.
  const misfire =
    most?.allMissOnOne ??
    spellAttackPlan(
      { ...entity, castGuidance: { v: 1, spellAttack: { count: 2 } } },
      { characterLevel: 20, slotLevel: level },
    )?.allMissOnOne;
  const crit = spellAttackModifiers(entity);
  return {
    ...countsOf(entity, level),
    unit: most?.unit ?? 'attack',
    upTo: most?.upTo === true,
    distinctTargets: most?.distinctTargets === true,
    critFrom: crit?.critFrom ?? 20,
    ...(crit?.critExpr !== undefined ? { critDice: crit.critExpr } : {}),
    ...(misfire !== undefined ? { misfire: misfireOf(misfire) } : {}),
  };
}

/** The spell's own rules, each field as stored and read back. */
export function ownAttackRules(spell: Json): StoredSpellAttack {
  return readSpellAttackRules(spell.castGuidance) ?? {};
}

/**
 * The rules the sheet reads for `spell`: its own, field by field, over what
 * its text reads as (`text`), as `spellAttackPlan` lays them over each other.
 */
export function attackRulesOf(spell: Json, text = textAttackRules(spell)): AttackRules {
  const own = ownAttackRules(spell);
  const crit = spellAttackModifiers(spell);
  const misfire =
    own.allMissOnOne === false ? undefined : (misfireOf(own.allMissOnOne) ?? text.misfire);
  const critDice = crit?.critExpr;
  return {
    ...countsOf(spell, levelOf(spell)),
    unit: own.unit?.toLowerCase() ?? text.unit,
    upTo: own.upTo ?? text.upTo,
    distinctTargets: own.distinctTargets ?? text.distinctTargets,
    critFrom: crit?.critFrom ?? 20,
    ...(critDice !== undefined ? { critDice } : {}),
    ...(misfire !== undefined ? { misfire } : {}),
  };
}

const sameMisfire = (a: Misfire | undefined, b: Misfire | undefined) =>
  a === undefined || b === undefined
    ? a === b
    : a.selfDamagePerAttack === b.selfDamagePerAttack && a.damageType === b.damageType;

/** A tier list that is not one count at every level. */
export const tiered = (tiers: readonly number[]) => new Set(tiers).size > 1;

/**
 * The `castGuidance` that makes the sheet read `next` for `spell`: only what
 * differs from what its text alone reads, kept only where the reader takes it,
 * and gone (with `castGuidance` when nothing else is in it) when nothing does.
 */
export function withAttackRules(spell: Json, next: AttackRules): Json {
  const text = textAttackRules(spell);
  const level = levelOf(spell);
  const out: Record<string, unknown> = {};
  if (level === 0) {
    if (next.tiers.some((n, i) => n !== text.tiers[i])) {
      out.count = tiered(next.tiers)
        ? { byLevel: Object.fromEntries(CANTRIP_TIERS.map((l, i) => [String(l), next.tiers[i]])) }
        : next.tiers[0];
    }
  } else {
    if (next.count !== text.count) out.count = next.count;
    // A count of its own drops the text's rolls per slot (`spellAttackPlan`),
    // so they are written beside it while they still hold. Conversely, adding
    // rolls per slot to a spell whose text gives no count of its own needs
    // `count` stored alongside `morePerSlot` so `spellAttackPlan` has a base.
    const perSlot = out.count !== undefined ? 0 : text.perSlot;
    if (level < 9 && next.perSlot !== perSlot) {
      out.morePerSlot = next.perSlot;
      if (next.perSlot > 0 && out.count === undefined && text.count === 1 && text.perSlot === 0) {
        out.count = next.count;
      }
    }
  }
  const unit = next.unit.trim().toLowerCase();
  if (unit !== '' && unit !== text.unit) out.unit = unit;
  if (next.upTo !== text.upTo) out.upTo = next.upTo;
  if (next.distinctTargets !== text.distinctTargets) out.distinctTargets = next.distinctTargets;
  if (next.critFrom !== text.critFrom) out.critFrom = next.critFrom;
  if (next.critDice !== undefined && next.critDice !== text.critDice) out.critDice = next.critDice;
  if (!sameMisfire(next.misfire, text.misfire)) out.allMissOnOne = next.misfire ?? false;
  // Only what the sheet reads is kept: a field out of its bounds never lands.
  const kept = readSpellAttackRules({ v: 1, spellAttack: out });
  return { castGuidance: guidanceWith(spell.castGuidance, { spellAttack: kept }) };
}

/** Crit dice as the sheet reads them, without spaces, or undefined when it would not. */
export function readCritDice(typed: string): string | undefined {
  return readSpellAttackRules({ v: 1, spellAttack: { critDice: typed.replaceAll(' ', '') } })
    ?.critDice;
}

/**
 * The spell's own rules once its level is `level`: a count by character level
 * becomes its 1st-level count on a leveled spell, and a cantrip has no slot to
 * add rolls by. Empty when nothing changes.
 */
export function attackRulesAtLevel(spell: Json, level: number): Json {
  const own = readSpellAttackRules(spell.castGuidance);
  if (own === undefined) return {};
  const next: StoredSpellAttack = { ...own };
  if (level > 0 && isRecord(own.count)) {
    const first = own.count.byLevel['1'] ?? 1;
    if (first > 1) next.count = first;
    else delete next.count;
  }
  if (level === 0 || level >= 9) {
    if (own.morePerSlot !== undefined) {
      delete next.morePerSlot;
      if (next.count === 1) delete next.count;
    }
  }
  if (JSON.stringify(next) === JSON.stringify(own)) return {};
  return {
    castGuidance: guidanceWith(spell.castGuidance, {
      spellAttack: Object.keys(next).length > 0 ? next : undefined,
    }),
  };
}

/** "19 or 20", "18 to 20". */
export function critRange(from: number): string {
  return from >= 20 ? '20' : from === 19 ? '19 or 20' : `${String(from)} to 20`;
}

/** Whether a cast can make more than one attack roll. */
export function severalAttacks(rules: AttackRules): boolean {
  return rules.count > 1 || rules.perSlot > 0 || tiered(rules.tiers);
}

/** Whether `rules` make anything of an attack roll past one roll at a normal critical hit. */
export function hasAttackRules(rules: AttackRules): boolean {
  return (
    severalAttacks(rules) ||
    rules.critFrom < 20 ||
    rules.critDice !== undefined ||
    rules.misfire !== undefined
  );
}

/**
 * The rules in a line, for the Attack roll card when its fields are out of
 * sight: "3 darts, 1 more per slot level above 1st · a critical hit rolls 5d4
 * instead of doubling · a 1 on any dart makes every dart miss, 1 force damage
 * per dart to you". Undefined when there are none.
 */
export function attackRulesSummary(rules: AttackRules, level: number): string | undefined {
  const parts: string[] = [];
  const { unit } = rules;
  if (severalAttacks(rules)) {
    let count =
      level === 0 && tiered(rules.tiers)
        ? `${formatAttackCount(rules.tiers[0], unit, rules.upTo)}, then ${rules.tiers.slice(1).join(', ')} at levels 5, 11 and 17`
        : formatAttackCount(rules.count, unit, rules.upTo);
    if (level > 0 && rules.perSlot > 0) {
      count += `, ${String(rules.perSlot)} more per slot level above ${ordinal(level)}`;
    }
    if (rules.distinctTargets) count += ', each at a different target';
    parts.push(count);
  }
  if (rules.critFrom < 20) parts.push(`critical hit on ${critRange(rules.critFrom)}`);
  if (rules.critDice !== undefined) {
    parts.push(`a critical hit rolls ${rules.critDice} instead of doubling`);
  }
  if (rules.misfire !== undefined) {
    const self = rules.misfire.selfDamagePerAttack ?? 0;
    const type = rules.misfire.damageType;
    parts.push(
      `a 1 on any ${unit} makes every ${unit} miss${
        self > 0
          ? `, ${String(self)}${type !== undefined ? ` ${type}` : ''} damage per ${unit} to you`
          : ''
      }`,
    );
  }
  return parts.length > 0 ? parts.join(' · ') : undefined;
}
