import type { Entity } from '@/data5e/copyMod';
import { hasSpellAttack } from '../data5e/spellFacts';
import type { CharacterDoc } from '../engine/types';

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
  /** Why the rolls must be made one at a time (a 1 on one changes them all). */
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

function batchBlock(text: string, unit: string): string | undefined {
  if (NATURAL_ONE.test(text)) {
    return `A 1 on one attack roll changes every ${unit}, so roll them one by one.`;
  }
  if (OWN_CRIT.test(text)) {
    return `A critical hit has its own damage here, so roll each ${unit} one by one.`;
  }
  return undefined;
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

/**
 * How many attack rolls a cast of `entity` makes, read from its text's shape
 * (never its name, so homebrew written the same way reads the same). Only a
 * spell with a spell attack has one; undefined when it makes a single roll.
 */
export function spellAttackPlan(
  entity: Entity | undefined,
  options: { characterLevel: number; slotLevel?: number },
): SpellAttackPlan | undefined {
  if (entity === undefined || !hasSpellAttack(entity)) return undefined;
  const text = proseOf(entity);
  const baseLevel = typeof entity.level === 'number' ? entity.level : 0;
  const slotLevel = Math.max(baseLevel, options.slotLevel ?? baseLevel);
  const plan = (count: number, unit: string, extra: Partial<SpellAttackPlan> = {}) => {
    if (count <= 1) return undefined;
    const blocked = batchBlock(text, unit);
    return {
      count,
      unit,
      ...extra,
      ...(blocked !== undefined ? { batchBlocked: blocked } : {}),
    } satisfies SpellAttackPlan;
  };

  const each = ATTACK_FOR_EACH.exec(text)?.[1]?.toLowerCase().replace(/s$/, '');
  if (each !== undefined && !TARGET_WORDS.has(each)) {
    // The spell's own noun ("for each shard") is read beside the common ones.
    const p = UNITS.includes(each) ? COMMON : patternsFor([...UNITS, each]);
    const tiers = levelTiers(text, p.atLevel, options.characterLevel);
    if (tiers !== undefined) return plan(tiers.count, tiers.unit);
    const made = p.creates.exec(text);
    const more = p.morePerSlot.exec(text);
    const perSlot = countOf(more?.[1]) ?? 0;
    // A spell that makes one at its own level says so only as "a blast".
    const count = countOf(made?.[1]) ?? (more !== null ? 1 : undefined);
    const unit = (made?.[2] ?? more?.[2])?.toLowerCase();
    if (count !== undefined && unit !== undefined) {
      return plan(count + perSlot * (slotLevel - baseLevel), unit);
    }
  }
  if (AGAINST_EACH.test(text)) {
    const most = countOf(UP_TO.exec(text)?.[1]);
    if (most !== undefined) return plan(most, 'target', { upTo: true, distinctTargets: true });
  }
  return undefined;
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
