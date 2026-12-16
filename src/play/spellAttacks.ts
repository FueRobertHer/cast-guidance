import type { Entity } from '@/data5e/copyMod';
import { hasSpellAttack } from '../data5e/spellFacts';
import { readSpellAttackRules, type StoredSpellAttack } from '../engine/castGuidance';
import type { CharacterDoc } from '../engine/types';
import { DAMAGE_TYPE_PATTERN } from '../engine/vocabulary';

/**
 * Every attack rolls first, and a 1 on any of them makes them all miss
 * (Jim's Magic Missile): with `selfDamagePerAttack` of `damageType` to the
 * caster for each attack, when the spell says so.
 */
export interface AllMissOnOne {
  selfDamagePerAttack?: number;
  damageType?: string;
  /** The rule in a line, for the roll prompt. */
  reason: string;
}

/**
 * How many attack rolls one cast of a spell makes, when it is more than one:
 * Scorching Ray's rays, Eldritch Blast's beams from 5th level, Steel Wind
 * Strike's targets.
 */
export interface SpellAttackPlan {
  /** Attack rolls this cast makes, at this slot and character level. */
  count: number;
  /** What each roll is for, singular: `ray`, `beam`, `target`. */
  unit: string;
  /** The count is a most: the player may pick fewer targets. */
  upTo?: true;
  /** Each roll is against another creature, so the hits never add up on one. */
  distinctTargets?: true;
  /** The least d20 face that scores a critical hit (Blade of Disaster's 18). */
  critFrom?: number;
  /** Damage a critical hit rolls in place of doubling the dice (Jim's Magic Missile's `5d4`). */
  critExpr?: string;
  /** Every attack rolls first, and a 1 on any makes them all miss. */
  allMissOnOne?: AllMissOnOne;
  /**
   * Why the rolls must be made one at a time: the text says a 1 or a critical
   * hit changes things, in words the rules above cannot read.
   */
  batchBlocked?: string;
}

function stringsIn(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const child of value) stringsIn(child, out);
  else if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) stringsIn(child, out);
  }
  return out;
}

/**
 * Bounded like the patterns in `spellRolls.ts`: each attempt gives up after
 * this many characters, so a long homebrew string costs time in its length.
 */
const MAX_TAG_PART = 200;

/** `{@damage 2d6}` reads `2d6`, `{@creature goblin|MM|the goblin}` reads `goblin`. */
const TAG = new RegExp(
  `\\{@\\w{1,30} ([^|}]{0,${MAX_TAG_PART}})(?:\\|[^}]{0,${MAX_TAG_PART}})?\\}`,
  'g',
);

/** The spell's text and its higher-level text as plain words, one string. */
function proseOf(entity: Entity): string {
  return stringsIn([entity.entries, entity.entriesHigherLevel]).join('\n').replace(TAG, '$1');
}

const NUMBER_WORDS: Readonly<Record<string, number>> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

const COUNT = '(one|two|three|four|five|six|seven|eight|nine|ten|\\d{1,2})';
/** What a spell's rolls are commonly for, beside the noun its own "for each" names. */
const UNITS = ['ray', 'beam', 'dart', 'bolt', 'missile', 'orb', 'arrow', 'strike'];

function countOf(word: string | undefined): number | undefined {
  if (word === undefined) return undefined;
  const lower = word.toLowerCase();
  if (lower === 'an' || lower === 'a') return 1;
  const n = NUMBER_WORDS[lower] ?? Number.parseInt(lower, 10);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * "Make a ranged spell attack for each ray", "Make a separate attack roll for
 * each beam": the noun is what each roll is for.
 */
const ATTACK_FOR_EACH = /\b(?:spell attack|attack roll) for each ([a-z]{2,20})\b/i;

/** Nouns that name whom a roll is against, not what the spell makes. */
const TARGET_WORDS = new Set(['target', 'creature', 'one']);

/** The prose patterns for one set of nouns (`ray|beam|shard`), each a capture group. */
function patternsFor(nouns: readonly string[]) {
  const unit = `(${nouns.join('|')})s?`;
  return {
    /** "create three rays", "hurl three fiery rays", "three twisting, whistling, ... darts". */
    creates: new RegExp(`\\b${COUNT}\\s+(?:[\\w-]{1,30},?\\s+){0,6}?${unit}\\b`, 'i'),
    /**
     * "one additional ray for each slot level above 2nd", "an additional blast
     * for each spell slot level above 1", "one more dart, and ..., for each slot level above 1st".
     */
    morePerSlot: new RegExp(
      `\\b(an|${COUNT.slice(1)}\\s+(?:additional|more)\\s+${unit}\\b[^.]{0,120}?\\bfor each (?:spell )?slot level above\\b`,
      'i',
    ),
    /** "two beams at 5th level", "two beams at level 5". */
    atLevel: new RegExp(
      `\\b${COUNT}\\s+${unit}\\s+at\\s+(?:(\\d{1,2})(?:st|nd|rd|th)\\s+level|level\\s+(\\d{1,2}))\\b`,
      'gi',
    ),
  };
}

const COMMON = patternsFor(UNITS);

/**
 * "Choose up to five creatures ... Make a melee spell attack against each
 * target", "at up to two targets ... Make a ranged spell attack for each target".
 */
const UP_TO = new RegExp(`\\bup to ${COUNT}\\s+(?:creatures|targets)\\b`, 'i');
const AGAINST_EACH = /\bspell attack (?:against|for) each (?:target|creature|of them)\b/i;

/** "If the attack roll for any missile is a 1, all missiles miss ... in your face." */
const NATURAL_ONE = /\b(?:is a|rolls? a|roll of) 1\b[^.]{0,160}\b(?:all|every|to you)\b/i;

/** "If the attack roll scores a critical hit, the target ... takes 5d4 ... instead". */
const OWN_CRIT = /\bcritical hit\b[^.]{0,160}\binstead\b/i;

/** "you can make up to two melee spell attacks" (Blade of Disaster). */
const MAKE_UP_TO = new RegExp(`\\bmake up to ${COUNT}\\s+(?:melee |ranged )?spell attacks\\b`, 'i');

/**
 * "If the attack roll for any missile is a 1, all missiles miss their targets
 * and blow up in your face, dealing 1 force damage per missile to you": to the
 * end of its sentence, where the damage to the caster is read.
 */
const ALL_MISS_ON_ONE =
  /\bif the attack roll for any [a-z]{2,20} is a 1, (?:all|every) [a-z]{2,20} miss(?:es)?\b[^.]{0,200}/i;

/** "dealing 1 force damage per missile to you", in the sentence above. */
const SELF_DAMAGE = new RegExp(
  `\\b(\\d{1,3}) (${DAMAGE_TYPE_PATTERN}) damage (?:per|for each) [a-z]{2,20} to you\\b`,
  'i',
);

/** A dice expression as a spell's text writes one: `5d4`, `2d6 + 3`. */
const DICE = '(\\d{1,2}d\\d{1,3}(?:\\s*[+-]\\s*\\d{1,3})?)';

/**
 * "If the attack roll scores a critical hit, the target ... takes 5d4 force
 * damage instead", "On a critical hit, the target takes 4d6 instead".
 */
const CRIT_INSTEAD = new RegExp(
  `\\bcritical hit\\b[^.]{0,160}?\\btakes ${DICE}(?![\\dd])[^.]{0,60}?\\binstead\\b`,
  'i',
);

/**
 * "On a critical hit, the blade deals an extra 8d12 force damage (for a total
 * of 12d12 force damage)": the total, never the extra.
 */
const CRIT_TOTAL = new RegExp(
  `\\bcritical hit\\b[^.]{0,200}?\\(for a total of ${DICE}(?![\\dd])`,
  'i',
);

/** "This attack scores a critical hit if the number on the d20 is 18 or higher." */
const CRIT_FROM =
  /\bscores? a critical hit if the (?:number on the d20|d20 roll|d20) is (\d{1,2}) or higher\b/i;

/** "All darts roll first: a 1 on any dart makes every dart miss." */
function allMissReason(unit: string): string {
  return `All ${unit}s roll first: a 1 on any ${unit} makes every ${unit} miss.`;
}

/** The critical hit rules a spell's text gives its attacks, whatever their count. */
function proseCrit(text: string): { critFrom?: number; critExpr?: string } {
  const out: { critFrom?: number; critExpr?: string } = {};
  const from = Number.parseInt(CRIT_FROM.exec(text)?.[1] ?? '', 10);
  if (Number.isInteger(from) && from >= 2 && from <= 20) out.critFrom = from;
  const dice = CRIT_TOTAL.exec(text)?.[1] ?? CRIT_INSTEAD.exec(text)?.[1];
  if (dice !== undefined) out.critExpr = dice.replaceAll(' ', '');
  return out;
}

/** What a spell's text says a 1 on any of its attack rolls does, when this reads its words. */
function proseAllMiss(text: string): Omit<AllMissOnOne, 'reason'> | undefined {
  const sentence = ALL_MISS_ON_ONE.exec(text)?.[0];
  if (sentence === undefined) return undefined;
  const self = SELF_DAMAGE.exec(sentence);
  if (self?.[1] === undefined || self[2] === undefined) return {};
  return { selfDamagePerAttack: Number.parseInt(self[1], 10), damageType: self[2].toLowerCase() };
}

/** Eldritch Blast's beams: the most its tiers give at this character level. */
function levelTiers(
  text: string,
  atLevelPattern: RegExp,
  characterLevel: number,
): { count: number; unit: string } | undefined {
  const atLevel = Math.max(characterLevel, 1);
  let found = false;
  let best = { level: 0, count: 1, unit: '' };
  for (const match of text.matchAll(atLevelPattern)) {
    const count = countOf(match[1]);
    const level = Number.parseInt(match[3] ?? match[4] ?? '', 10);
    const unit = match[2]?.toLowerCase();
    if (count === undefined || !Number.isFinite(level) || unit === undefined) continue;
    found = true;
    if (best.unit === '') best = { ...best, unit };
    if (level <= atLevel && level >= best.level) best = { level, count, unit };
  }
  return found ? { count: best.count, unit: best.unit } : undefined;
}

/** A spell's attack count as its text gives it, before an entry's own rules go over it. */
interface ProseCount {
  /** At the spell's own level; a cantrip's tiers give it at the character's level. */
  base: number;
  /** More for each slot level above the spell's own. */
  perSlot: number;
  unit: string;
  upTo?: true;
  distinctTargets?: true;
}

/** The text's attack count at this character level, read from its shape. */
function proseCount(text: string, characterLevel: number): ProseCount | undefined {
  const each = ATTACK_FOR_EACH.exec(text)?.[1]?.toLowerCase().replace(/s$/, '');
  if (each !== undefined && !TARGET_WORDS.has(each)) {
    // The spell's own noun ("for each shard") is read beside the common ones.
    const p = UNITS.includes(each) ? COMMON : patternsFor([...UNITS, each]);
    const tiers = levelTiers(text, p.atLevel, characterLevel);
    if (tiers !== undefined) return { base: tiers.count, perSlot: 0, unit: tiers.unit };
    const made = p.creates.exec(text);
    const more = p.morePerSlot.exec(text);
    const perSlot = countOf(more?.[1]) ?? 0;
    // A spell that makes one at its own level says so only as "a blast".
    const count = countOf(made?.[1]) ?? (more !== null ? 1 : undefined);
    const unit = (made?.[2] ?? more?.[2])?.toLowerCase();
    if (count !== undefined && unit !== undefined) return { base: count, perSlot, unit };
  }
  if (AGAINST_EACH.test(text)) {
    const most = countOf(UP_TO.exec(text)?.[1]);
    if (most !== undefined) {
      return { base: most, perSlot: 0, unit: 'target', upTo: true, distinctTargets: true };
    }
  }
  // Blade of Disaster's attacks may all strike one creature: not distinct targets.
  const most = countOf(MAKE_UP_TO.exec(text)?.[1]);
  if (most !== undefined) return { base: most, perSlot: 0, unit: 'attack', upTo: true };
  return undefined;
}

/** A stored count at this character level: a table gives its highest row reached, else 1. */
function storedCount(
  count: StoredSpellAttack['count'],
  characterLevel: number,
): number | undefined {
  if (count === undefined || typeof count === 'number') return count;
  const atLevel = Math.max(characterLevel, 1);
  let best: { level: number; n: number } | undefined;
  for (const [key, n] of Object.entries(count.byLevel)) {
    const level = Number(key);
    if (level <= atLevel && (best === undefined || level > best.level)) best = { level, n };
  }
  return best?.n ?? 1;
}

/**
 * The critical hit rules of `entity`'s spell attacks, whatever their count
 * (a homebrew spell of one attack may have its own): an entry's own
 * `castGuidance.spellAttack`, field by field, over what its text says.
 * Undefined when neither changes a critical hit.
 */
export function spellAttackModifiers(
  entity: Entity | undefined,
): { critFrom?: number; critExpr?: string } | undefined {
  if (entity === undefined || !hasSpellAttack(entity)) return undefined;
  const stored = readSpellAttackRules(entity.castGuidance);
  const prose = proseCrit(proseOf(entity));
  const critFrom = stored?.critFrom ?? prose.critFrom;
  const critExpr = stored?.critDice ?? prose.critExpr;
  if (critFrom === undefined && critExpr === undefined) return undefined;
  return {
    ...(critFrom !== undefined ? { critFrom } : {}),
    ...(critExpr !== undefined ? { critExpr } : {}),
  };
}

/**
 * How many attack rolls a cast of `entity` makes, read from its text's shape
 * (never its name, so homebrew written the same way reads the same), with an
 * entry's own `castGuidance.spellAttack` field by field over it. Only a spell
 * with a spell attack has one; undefined when it makes a single roll.
 */
export function spellAttackPlan(
  entity: Entity | undefined,
  options: { characterLevel: number; slotLevel?: number },
): SpellAttackPlan | undefined {
  if (entity === undefined || !hasSpellAttack(entity)) return undefined;
  const text = proseOf(entity);
  const stored = readSpellAttackRules(entity.castGuidance);
  const baseLevel = typeof entity.level === 'number' ? entity.level : 0;
  const slotLevel = Math.max(baseLevel, options.slotLevel ?? baseLevel);
  const prose = proseCount(text, options.characterLevel);

  // A stored count holds alone: the text's rolls per slot add only to the
  // text's own count. A stored `morePerSlot` adds to either.
  const ownCount = storedCount(stored?.count, options.characterLevel);
  const base = ownCount ?? prose?.base;
  if (base === undefined) return undefined;
  const perSlot = stored?.morePerSlot ?? (ownCount !== undefined ? 0 : (prose?.perSlot ?? 0));
  const count = base + perSlot * (slotLevel - baseLevel);
  if (count <= 1) return undefined;
  const unit = stored?.unit?.toLowerCase() ?? prose?.unit ?? 'attack';

  const plan: SpellAttackPlan = { count, unit };
  if (stored?.upTo ?? prose?.upTo === true) plan.upTo = true;
  if (stored?.distinctTargets ?? prose?.distinctTargets === true) {
    plan.distinctTargets = true;
  }
  const crit = spellAttackModifiers(entity);
  if (crit?.critFrom !== undefined) plan.critFrom = crit.critFrom;
  if (crit?.critExpr !== undefined) plan.critExpr = crit.critExpr;
  const miss =
    stored?.allMissOnOne === false ? undefined : (stored?.allMissOnOne ?? proseAllMiss(text));
  if (miss !== undefined) plan.allMissOnOne = { ...miss, reason: allMissReason(unit) };
  // Words about a 1 or a critical hit that the rules above cannot read keep
  // the rolls one at a time, never batched past what the text says. When
  // `allMissOnOne` is active (or explicitly turned off in stored rules), never
  // block batching on unreadable prose rules.
  if (miss === undefined && stored?.allMissOnOne !== false && NATURAL_ONE.test(text)) {
    plan.batchBlocked = `A 1 on one attack roll changes every ${unit}, so roll them one by one.`;
  } else if (miss === undefined && crit?.critExpr === undefined && OWN_CRIT.test(text)) {
    plan.batchBlocked = `A critical hit has its own damage here, so roll each ${unit} one by one.`;
  }
  return plan;
}

/**
 * Whether higher levels of `entity` add more attack rolls (Eldritch Blast's
 * beams by character level, Scorching Ray's rays by slot level) rather than
 * holding a fixed multi-target count (Azure Strike). Used to keep per-attack
 * dice from scaling on top of attack count.
 */
export function spellScalesAttackCount(entity: Entity | undefined): boolean {
  if (entity === undefined) return false;
  const baseLevel = typeof entity.level === 'number' ? entity.level : 0;
  if (baseLevel === 0) {
    const at1 = spellAttackPlan(entity, { characterLevel: 1, slotLevel: 0 })?.count ?? 1;
    const at20 = spellAttackPlan(entity, { characterLevel: 20, slotLevel: 0 })?.count ?? 1;
    return at20 > at1;
  }
  if (baseLevel >= 9) return false;
  const atBase = spellAttackPlan(entity, { characterLevel: 1, slotLevel: baseLevel })?.count ?? 1;
  const at9 = spellAttackPlan(entity, { characterLevel: 1, slotLevel: 9 })?.count ?? 1;
  return at9 > atBase;
}

/**
 * Strikes one Flurry of Blows makes: three for a 2024 Monk of 10th level or
 * more (Heightened Focus), else two.
 */
export function flurryStrikeCount(doc: Pick<CharacterDoc, 'rulesVersion' | 'classes'>): number {
  if (doc.rulesVersion !== '2024') return 2;
  const monk = doc.classes
    .filter((c) => c.ref.name.trim().toLowerCase() === 'monk')
    .reduce((sum, c) => sum + c.levels, 0);
  return monk >= 10 ? 3 : 2;
}

/** "3 rays", "1 target", "up to 5 targets". */
export function formatAttackCount(count: number, unit: string, upTo?: boolean): string {
  return `${upTo === true ? 'up to ' : ''}${String(count)} ${count === 1 ? unit : `${unit}s`}`;
}
