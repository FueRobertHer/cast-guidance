import type { Entity } from '@/data5e/copyMod';
import { namesDice } from '../data5e/entries/rollTags';
import {
  type SetDice,
  setDiceOf,
  setsDice,
  tagLevels,
  textUpcastSteps,
} from '../data5e/entries/upcast';
import { hasSpellAttack } from '../data5e/spellFacts';
import { singleDie } from '../dice/expr';
import { DAMAGE_TYPE_PATTERN } from '../engine/vocabulary';
import { spellAttackModifiers, spellAttackPlan, spellScalesAttackCount } from './spellAttacks';

export interface SpellRollAction {
  expr: string;
  label: string;
  /** `heal` for dice its label calls healing (DS-001), so they show green. */
  variant: 'dice' | 'damage' | 'heal';
  /**
   * The spell's first damage roll only: what a critical hit rolls in place of
   * doubling `expr` (Jim's Magic Missile's `5d4`), with the same modifier and
   * flat bonuses `expr` carries.
   */
  critExpr?: string;
}

export interface SpellRollOptions {
  characterLevel: number;
  /** Slot actually used for this cast; defaults to the spell's base level. */
  slotLevel?: number;
  abilityModifier?: number;
  /**
   * What the character adds to this spell's damage (Agonizing Blast, Potent
   * Spellcasting): to each damage roll, or with `oneRoll` to the first alone.
   * A spell of several attack rolls (`spellAttackPlan`) leaves `oneRoll` ones out.
   */
  damageBonuses?: ReadonlyArray<{ amount: number; oneRoll?: boolean }>;
}

interface TaggedRoll {
  expr: string;
  kind: 'damage' | 'dice';
  source: string;
  after: string;
  /**
   * The sentence the tag sits in, after the name of the nearest named entry
   * around it ("Mishap The spell's unpredictable magic ... takes 3d10 force
   * damage, ..."): what `notRolledAtCast` reads. Empty for a scaling block.
   */
  sentence: string;
  /** Set when the roll came from a scaling block: that block's own label. */
  scalingLabel?: string;
  /** Whether `source` has the words `heals` looks for, read once per string. */
  sourceHeals: boolean;
}

function stringsIn(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const child of value) stringsIn(child, out);
  else if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) stringsIn(child, out);
  }
  return out;
}

/** A string of a spell's text, and the name of the nearest named entry it sits in ('' for none). */
interface NamedString {
  text: string;
  name: string;
}

/**
 * Every string `stringsIn` yields, in the same order, each with the name of
 * its nearest named ancestor: Teleport's "Mishap" and "Off Target" entries,
 * Wish's list items.
 */
function namedStringsIn(value: unknown, name = '', out: NamedString[] = []): NamedString[] {
  if (typeof value === 'string') out.push({ text: value, name });
  else if (Array.isArray(value)) for (const child of value) namedStringsIn(child, name, out);
  else if (value !== null && typeof value === 'object') {
    const own = (value as { name?: unknown }).name;
    const inner = typeof own === 'string' ? own : name;
    for (const child of Object.values(value)) namedStringsIn(child, inner, out);
  }
  return out;
}

/**
 * How far either side of a tag its sentence is looked for. Bounded so a long
 * string with many tags and no full stop costs time in proportion to its
 * length, as `MAX_TAG_PART` keeps the patterns themselves.
 */
const MAX_SENTENCE_SIDE = 400;

/** The text from the last "." before `start` to the first "." from `end`, within the bound. */
function sentenceAround(source: string, start: number, end: number): string {
  const from = Math.max(0, start - MAX_SENTENCE_SIDE);
  const head = source.slice(from, start);
  const tail = source.slice(end, end + MAX_SENTENCE_SIDE);
  const stop = tail.indexOf('.');
  return `${head.slice(head.lastIndexOf('.') + 1)}${source.slice(start, end)}${stop === -1 ? tail : tail.slice(0, stop + 1)}`.trim();
}

/**
 * Longest tag body or argument list the roll patterns will consider. Real
 * dice expressions are a handful of characters. The cap is what keeps these
 * patterns linear: with an unbounded `[^}|]+`, every unclosed `{@damage `
 * in a string made the engine walk the rest of that string again, so a long
 * homebrew entry full of them cost time proportional to its length squared.
 * Bounded, each attempt gives up after this many characters.
 */
const MAX_TAG_PART = 200;

/** `{@damage <roll>|<shown text>|<roll name>}`; the shown text is captured. */
const TAGGED_ROLL = new RegExp(
  `{@(damage|dice) ([^}|]{1,${MAX_TAG_PART}})(?:\\|([^}|]{0,${MAX_TAG_PART}})(?:\\|[^}]{0,${MAX_TAG_PART}})?)?}`,
  'gi',
);

/** `{@scaledamage <base rolls>|<slot levels>|<step>}`, any later arguments aside. */
const SCALE_TAG = new RegExp(
  `{@scale(?:damage|dice) ([^}|]{1,${MAX_TAG_PART}})\\|([^}|]{1,${MAX_TAG_PART}})\\|([^}|]{1,${MAX_TAG_PART}})(?:\\|[^}]{0,${MAX_TAG_PART}})?}`,
  'gi',
);

function taggedRolls(value: unknown): TaggedRoll[] {
  const out: TaggedRoll[] = [];
  for (const { text: source, name } of namedStringsIn(value)) {
    // Read at the string's first roll and shared by the rest: read per roll,
    // a string holding thousands of tags cost time in its length squared.
    let sourceHeals: boolean | undefined;
    // `matchAll` iterates a copy, so the shared pattern's `lastIndex` stays put.
    for (const match of source.matchAll(TAGGED_ROLL)) {
      const kind = match[1]?.toLowerCase();
      // "d4" and "1d4" are the same roll, and only one of them looks like one.
      const expr = match[2]?.replaceAll(' ', '').replace(/^d/i, '1d');
      if ((kind !== 'damage' && kind !== 'dice') || expr === undefined) continue;
      const start = match.index ?? 0;
      const end = start + match[0].length;
      const after = source.slice(end, end + 100);
      if (namesDice(kind, match[3], after)) continue;
      // The name is bounded too: every roll under it carries a copy.
      const heading = name.slice(0, MAX_SENTENCE_SIDE);
      const sentence = `${heading} ${sentenceAround(source, start, end)}`.trim();
      sourceHeals ??= healingWords(source);
      out.push({ expr, kind, source, after, sentence, sourceHeals });
    }
  }
  return out;
}

interface ScalingBlock {
  label?: unknown;
  scaling?: Record<string, unknown>;
}

/**
 * The die a scaling block gives at this character level.
 *
 * A spell with two outcomes carries two blocks (Toll the Dead rolls d8, or d12
 * against a wounded target), so this runs per block and the caller keeps one
 * chip for each.
 */
function levelScaledRoll(
  block: ScalingBlock,
  characterLevel: number,
  abilityModifier: number | undefined,
): TaggedRoll | undefined {
  if (block.scaling === undefined) return undefined;
  // A sheet with no class picked yet is level 0. It rolls what a 1st-level
  // character rolls: Fire Bolt's 1d10, and no on-hit die for Booming or
  // Green-Flame Blade, which only gain one at 5th level. Offering a block's
  // first tier instead handed a classless sheet 5th-level dice.
  const atLevel = Math.max(characterLevel, 1);
  let bestLevel = -1;
  let expr: string | undefined;
  for (const [rawLevel, rawExpr] of Object.entries(block.scaling)) {
    const level = Number.parseInt(rawLevel, 10);
    if (typeof rawExpr !== 'string') continue;
    if (level <= atLevel && level > bestLevel) {
      bestLevel = level;
      expr = rawExpr.replaceAll(' ', '');
    }
  }
  if (expr === undefined) return undefined;
  const filled = fillSpellcastingModifier(expr, abilityModifier);
  if (filled === undefined) return undefined;
  const label = typeof block.label === 'string' ? block.label : '';
  return {
    expr: filled,
    kind: 'damage',
    source: label,
    after: '',
    sentence: '',
    scalingLabel: label,
    sourceHeals: healingWords(label),
  };
}

const SPELLCASTING_MOD = /([+-]?)\{\{spellcasting_mod\}\}/g;

/**
 * Put the caster's modifier where 5etools writes `{{spellcasting_mod}}`
 * (Green-Flame Blade's "1d8 + {{spellcasting_mod}}"), signed so a negative one
 * reads `1d8-1`. Without a known modifier the term is dropped, since a chip
 * cannot roll a number the sheet does not have.
 *
 * Returns undefined when nothing rollable is left: an empty expression, a
 * fixed amount of zero or less, or any other `{{...}}` template this does not
 * know, which the dice parser would refuse.
 */
function fillSpellcastingModifier(expr: string, modifier: number | undefined): string | undefined {
  const filled = expr
    .replace(SPELLCASTING_MOD, (_match, sign: string, offset: number) => {
      if (modifier === undefined) return '';
      const value = sign === '-' ? -modifier : modifier;
      if (value === 0) return '';
      if (sign === '' && offset === 0) return String(value);
      return value > 0 ? `+${value}` : String(value);
    })
    .replace(/^\+/, '');
  if (filled === '' || filled.includes('{{')) return undefined;
  if (/^[+-]?\d+$/.test(filled) && Number(filled) <= 0) return undefined;
  return filled;
}

/** Every scaling block a spell carries, in file order: one on most cantrips,
 *  and an array on the two-outcome ones. A block without a `scaling` table is
 *  skipped, so a malformed one leaves the prose dice in place. */
function scalingBlocks(entity: Entity): ScalingBlock[] {
  const raw: unknown = entity.scalingLevelDice;
  if (raw === undefined || raw === null) return [];
  const blocks: unknown[] = Array.isArray(raw) ? raw : [raw];
  return blocks.filter(
    (block): block is ScalingBlock =>
      block !== null &&
      typeof block === 'object' &&
      typeof (block as ScalingBlock).scaling === 'object' &&
      (block as ScalingBlock).scaling !== null,
  );
}

function levelScaledRolls(
  blocks: ScalingBlock[],
  characterLevel: number,
  abilityModifier: number | undefined,
): TaggedRoll[] {
  const out: TaggedRoll[] = [];
  for (const block of blocks) {
    const roll = levelScaledRoll(block, characterLevel, abilityModifier);
    if (roll !== undefined) out.push(roll);
  }
  return out;
}

/**
 * Whether a tagged roll is part of a sentence about how the spell grows rather
 * than something rolled at the table. Both editions phrase it the same way:
 * "increases by 1d10 when you reach 5th level" / "when you reach levels 5".
 */
function describesScaling(roll: TaggedRoll): boolean {
  return /when you reach/i.test(roll.after);
}

function addRepeated(base: string, increment: string, times: number): string {
  if (times <= 0) return base;
  const a = singleDie(base);
  const b = singleDie(increment);
  if (a !== undefined && b !== undefined && a.sides === b.sides) {
    return `${a.count + b.count * times}d${a.sides}`;
  }
  return [base, ...Array.from({ length: times }, () => increment)].join('+');
}

/** One upcast step: the rolls it grows, the slot levels it lists, and what it adds at each. */
interface UpcastStep {
  bases: string[];
  levels: number[] | undefined;
  step: string;
  /** Grows the first roll of its base alone: "the spell's initial damage increases by". */
  firstOnly: boolean;
}

function stepOf(match: RegExpMatchArray, firstOnly: boolean): UpcastStep | undefined {
  const step = match[3]?.replaceAll(' ', '');
  if (step === undefined) return undefined;
  const bases = (match[1] ?? '').split(';').map((base) => base.replaceAll(' ', ''));
  return { bases, levels: tagLevels(match[2] ?? ''), step, firstOnly };
}

/**
 * The spell's upcast steps: its tags that add dice, and none that set them
 * ("increases to", which `setDiceOf` reads). A spell with no tag at all takes
 * its step from the text ("the damage increases by 1d6 for each slot level
 * above 1st"), as the converter does; that step grows only the first roll of
 * its die when the text says it is the initial damage that grows.
 */
function upcastSteps(entity: Entity, baseLevel: number): UpcastStep[] {
  const higher = stringsIn(entity.entriesHigherLevel).join(' ');
  if (/\{@scale(?:damage|dice) /i.test(higher)) {
    const steps: UpcastStep[] = [];
    for (const match of higher.matchAll(SCALE_TAG)) {
      const end = (match.index ?? 0) + match[0].length;
      if (setsDice(higher.slice(0, match.index), higher.slice(end))) continue;
      const step = stepOf(match, false);
      if (step !== undefined) steps.push(step);
    }
    if (steps.length > 0) return steps;
  }
  return textUpcastSteps(entity.entries, entity.entriesHigherLevel, baseLevel);
}

/**
 * The roll as cast with a higher slot. Dice a sentence sets for this slot
 * replace the roll (Shadow Blade's 3d8 at 3rd and 4th); when several "or
 * higher" tiers match, the highest threshold wins. Otherwise an upcast step
 * grows each of its base rolls, which a semicolon separates ("4d4;2d4": Acid
 * Arrow's initial and later damage), by its step once for each level it lists
 * above its lowest (and above the spell's own), up to the slot used: so
 * "2,4,6,8" adds nothing at 3rd level and one step at 4th. A list of another
 * shape counts every level above the spell's. `grown` holds the first-only
 * steps already used.
 */
function applySlotScaling(
  roll: TaggedRoll,
  steps: readonly UpcastStep[],
  set: readonly SetDice[],
  grown: Set<UpcastStep>,
  baseLevel: number,
  slotLevel: number,
): TaggedRoll {
  let bestSet: { min: number; expr: string } | undefined;
  for (const s of set) {
    if (s.base !== roll.expr || !s.levels.includes(slotLevel)) continue;
    const min = Math.min(...s.levels);
    if (bestSet === undefined || min >= bestSet.min) bestSet = { min, expr: s.expr };
  }
  if (bestSet !== undefined) return { ...roll, expr: bestSet.expr };
  for (const upcast of steps) {
    if (!upcast.bases.includes(roll.expr)) continue;
    if (upcast.firstOnly && grown.has(upcast)) continue;
    grown.add(upcast);
    const { levels } = upcast;
    // The printed roll is the spell's own level's, whatever lower level a tag lists.
    const lowest = levels === undefined ? baseLevel : Math.max(baseLevel, Math.min(...levels));
    const times =
      levels === undefined
        ? slotLevel - baseLevel
        : levels.filter((level) => level > lowest && level <= slotLevel).length;
    return { ...roll, expr: addRepeated(roll.expr, upcast.step, times) };
  }
  return roll;
}

function withAbilityModifier(
  roll: TaggedRoll,
  modifier: number | undefined,
  characterLevel: number,
): TaggedRoll {
  if (/^\s*(?:\+|plus)\s+your\s+proficiency\s+bonus/i.test(roll.after)) {
    const pb = characterLevel > 0 ? 2 + Math.floor((characterLevel - 1) / 4) : 2;
    return plus(roll, pb);
  }
  if (modifier === undefined) return roll;
  if (!/^\s*(?:\+|plus)\s+your\s+spellcasting(?:\s+ability)?\s+modifier/i.test(roll.after)) {
    return roll;
  }
  if (modifier === 0) return roll;
  return plus(roll, modifier);
}

/**
 * A roll with a flat amount added, folded into the number its dice end with
 * (Magic Missile's "1d4+1" and 3 make "1d4+4").
 */
function plus(roll: TaggedRoll, amount: number): TaggedRoll {
  if (amount === 0) return roll;
  const flat = /^(.*d\d+)([+-]\d+)$/i.exec(roll.expr);
  const [dice, total] =
    flat?.[1] !== undefined ? [flat[1], Number(flat[2]) + amount] : [roll.expr, amount];
  if (total === 0) return { ...roll, expr: dice };
  return { ...roll, expr: `${dice}${total > 0 ? '+' : ''}${total}` };
}

/**
 * Whether text speaks of restoring hit points: "regain", "regains", "healing",
 * or "restore(s)" with "hit point(s)" later in its sentence (the owner's call,
 * 2026-12-09), as the 2024 Aura of Vitality says it. The gap leaves room for
 * the tags between ("restore {@dice 1d8} plus your spellcasting ability
 * modifier {@variantrule Hit Points|XPHB}") but is bounded, so a long string
 * costs its length once, not its length squared.
 */
function healingWords(text: string): boolean {
  return /\bregains?\b|\bhealing\b|\brestores?\b[^.]{0,120}?\bhit points?\b/.test(
    text.toLowerCase(),
  );
}

/** Whether a roll restores hit points, by the words of the whole string it came from. */
function heals(roll: TaggedRoll): boolean {
  return roll.sourceHeals;
}

/**
 * Words of a sentence (or of the named entry around it) about dice nobody
 * rolls as the spell is cast: what goes wrong (Teleport's "Mishap" and "Off
 * Target", Dimension Door's "occupied by", Kinetic Jaunt's "shunted"), what
 * the DM rolls on a table, and what Wish costs later ("each time you cast a
 * spell", "your Strength drops"). Read from the text's shape, never the
 * spell's name, so homebrew written the same way reads the same.
 */
const NOT_ROLLED_AT_CAST =
  /\bmishaps?\b|\boff target\b|\bthe dm (?:rolls|rerolls)\b|\boccupied by\b|\bspace occupied\b|\bshunted\b|\beach time you cast a spell\b|\bstrength (?:drops|score becomes)\b/i;

/** Whether a spell makes a spell attack or forces a saving throw: its dice are then what it does. */
function testsATarget(entity: Entity): boolean {
  const listed = (value: unknown) => Array.isArray(value) && value.length > 0;
  return listed(entity.spellAttack) || listed(entity.savingThrow);
}

/**
 * Whether a roll is one of those dice. Healing never is: `heals` reads the
 * roll's whole string, not only its sentence.
 */
function notRolledAtCast(roll: TaggedRoll): boolean {
  return NOT_ROLLED_AT_CAST.test(roll.sentence) && (roll.kind === 'damage' || !heals(roll));
}

/**
 * A sentence about the damage of a critical hit alone: "If the attack roll
 * scores a critical hit, the target ... takes 5d4 force damage instead", "On a
 * critical hit, the blade deals an extra 8d12 force damage (for a total of
 * 12d12 force damage)". Its dice are the spell's `critExpr`, rolled on a
 * critical hit in place of the damage roll, never a chip of their own.
 */
function critOnly(roll: TaggedRoll): boolean {
  return (
    roll.kind === 'damage' &&
    /\bcritical hit\b/i.test(roll.sentence) &&
    /\binstead\b|\bextra\b|\bfor a total of\b/i.test(roll.sentence)
  );
}

/**
 * The damage dice `spellRollActions` leaves off as a critical hit's alone
 * (Jim's Magic Missile's 5d4, Blade of Disaster's 8d12 and 12d12), lowercased
 * as their tags write them without spaces: what the Workshop's Damage cards
 * leave out too. Dice also tagged as a roll of their own are not among them.
 */
export function critOnlyDamageDice(entity: Entity | undefined): Set<string> {
  const out = new Set<string>();
  if (entity === undefined || spellAttackModifiers(entity)?.critExpr === undefined) return out;
  const rolls = taggedRolls(entity.entries).filter((roll) => roll.kind === 'damage');
  const kept = new Set(rolls.filter((roll) => !critOnly(roll)).map((r) => r.expr.toLowerCase()));
  for (const roll of rolls) {
    const expr = roll.expr.toLowerCase();
    if (critOnly(roll) && !kept.has(expr)) out.add(expr);
  }
  return out;
}

/**
 * A d20 a spell attack's text names in saying when it scores a critical hit
 * ("if the number on the d20 is 18 or higher"): the attack roll itself, not
 * a roll of its own. Blink's and Mirror Image's d20s are rolls, and say no such thing.
 */
function describesAttackD20(roll: TaggedRoll): boolean {
  return (
    roll.kind === 'dice' &&
    roll.expr.toLowerCase() === '1d20' &&
    /\bcritical hit\b|\bnumber on the\b[^.]{0,20}\bd20\b/i.test(roll.sentence)
  );
}

/** A damage type and "damage" right after a roll (with an optional modifier between). */
const DAMAGE_TYPE_AFTER = new RegExp(
  `^\\s*(?:(?:\\+|plus)\\s+your\\s+(?:(?:[a-z]+\\s+){1,3}modifier|proficiency\\s+bonus)\\s+)?(${DAMAGE_TYPE_PATTERN})\\s+damage`,
  'i',
);

function rollLabel(name: string, roll: TaggedRoll, scalingLabel?: string): string {
  if (scalingLabel !== undefined && scalingLabel !== '') return `${name} ${scalingLabel}`;
  // Damage first, as the variant is: Vampiric Touch's dice are its damage.
  if (roll.kind === 'damage') {
    const damageType = roll.after.match(DAMAGE_TYPE_AFTER)?.[1];
    return `${name}${damageType !== undefined ? ` ${damageType}` : ''} damage`;
  }
  if (heals(roll)) return `${name} healing`;
  return `${name} roll`;
}

/**
 * Convert 5etools spell dice tags into playable roll actions. Cantrip dice use
 * total character level; `scaledamage`/`scaledice` tags use the selected slot.
 */
export function spellRollActions(
  entity: Entity | undefined,
  options: SpellRollOptions,
): SpellRollAction[] {
  if (entity === undefined) return [];
  const name = typeof entity.name === 'string' ? entity.name : 'Spell';
  const baseLevel = typeof entity.level === 'number' ? entity.level : 0;
  const slotLevel = Math.max(baseLevel, options.slotLevel ?? baseLevel);
  const blocks = scalingBlocks(entity);
  const scaled = levelScaledRolls(blocks, options.characterLevel, options.abilityModifier);
  // A spell that tests nobody (no attack, no save) shows no chip for its
  // mishaps, the DM's table rolls or a cost paid later. Dropped before the
  // rolls below are counted or deduplicated, so a die the spell also states
  // elsewhere keeps its chip. The dice stay in its text (`SpellInfoSheet`).
  // A spell attack's own critical hit dice ride on its damage roll
  // (`critExpr`), and the d20 its text names is the attack roll: neither is a chip.
  const crit = spellAttackModifiers(entity)?.critExpr;
  const attacks = hasSpellAttack(entity);
  const tagged = taggedRolls(entity.entries).filter(
    (roll) => !(attacks && describesAttackD20(roll)) && !(crit !== undefined && critOnly(roll)),
  );
  const primary = testsATarget(entity) ? tagged : tagged.filter((roll) => !notRolledAtCast(roll));
  const scalesAttacks = spellScalesAttackCount(entity);
  // A cantrip that scales by adding attack rolls (Eldritch Blast's beams) keeps
  // its per-attack prose dice: a `scalingLevelDice` block on it (from a Fight
  // Club 5e import's summed `<roll>` tags) would roll the full multi-beam total
  // on every beam.
  const multiAttackCantrip =
    baseLevel === 0 && scalesAttacks && primary.some((roll) => roll.kind === 'damage');
  // A scaling cantrip states its ladder twice: once in the machine-readable
  // block, and again in prose ("increases by 1d10 when you reach 5th level").
  // Only the block knows the character's level, so the sentence beside it is
  // description, not a roll anyone makes, whichever tag it happens to carry.
  // That holds even when no block has a roll at this level (Green-Flame Blade
  // at 1st level with no modifier known): the prose dice are 5th-level dice.
  const rolls =
    blocks.length === 0 || multiAttackCantrip
      ? primary
      : [...scaled, ...primary.filter((roll) => roll.kind !== 'damage' && !describesScaling(roll))];
  // A leveled spell whose higher-level slots add more attack rolls (Scorching
  // Ray's rays) keeps its per-attack dice: a `{@scaledamage}` tag from summed
  // import rolls would scale each ray's dice on top of adding rays. Spells with
  // a fixed multi-target count (Azure Strike) still scale per-target dice.
  const steps = baseLevel > 0 && scalesAttacks ? [] : upcastSteps(entity, baseLevel);
  const set = setDiceOf(entity.entries, entity.entriesHigherLevel);
  const grown = new Set<UpcastStep>();
  const bonuses = options.damageBonuses ?? [];
  const each = bonuses.reduce((sum, b) => sum + (b.oneRoll === true ? 0 : b.amount), 0);
  // A spell of several attack rolls (Scorching Ray's rays) repeats its damage
  // chip once per hit, so a one-roll bonus (Empowered Evocation) folded into it
  // would be added to every ray. It is left out here, offered once per cast.
  const several =
    spellAttackPlan(entity, { characterLevel: options.characterLevel, slotLevel }) !== undefined;
  const once = several
    ? 0
    : bonuses.reduce((sum, b) => sum + (b.oneRoll === true ? b.amount : 0), 0);
  let damageRolls = 0;
  const seen = new Set<string>();
  const out: SpellRollAction[] = [];
  for (const raw of rolls) {
    const plain = withAbilityModifier(
      applySlotScaling(raw, steps, set, grown, baseLevel, slotLevel),
      options.abilityModifier,
      options.characterLevel,
    );
    const label = rollLabel(name, plain, plain.scalingLabel);
    // A roll the spell states twice is one chip. Checked before a bonus is
    // added, since a one-roll bonus would make the second look different.
    const key = `${plain.kind}|${plain.expr}|${label}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const bonus = each + (damageRolls === 0 ? once : 0);
    const roll = plain.kind === 'damage' ? plus(plain, bonus) : plain;
    // Damage first: a spell that hurts and heals (Vampiric Touch) still
    // rolls its damage dice as damage.
    const variant = roll.kind === 'damage' ? 'damage' : heals(roll) ? 'heal' : 'dice';
    // The critical hit's dice take the first damage roll's place, so they
    // carry what it adds: the modifier its text adds, and the flat bonuses.
    const critExpr =
      crit !== undefined && variant === 'damage' && damageRolls === 0
        ? plus(
            withAbilityModifier(
              { ...raw, expr: crit },
              options.abilityModifier,
              options.characterLevel,
            ),
            bonus,
          ).expr
        : undefined;
    if (roll.kind === 'damage') damageRolls++;
    out.push({ expr: roll.expr, label, variant, ...(critExpr !== undefined ? { critExpr } : {}) });
  }
  return out;
}
