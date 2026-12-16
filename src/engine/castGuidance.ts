/**
 * The `castGuidance` field (ADR-001): the one key a homebrew file adds for
 * mechanics no standard field can hold. Other tools ignore it. It is a format
 * of its own, versioned from the first file, that `readMechanics` maps onto
 * the engine's effects; the engine can change without breaking shared files.
 *
 * This module declares every part of that format and the contracts later
 * phases plug into (moments, table rules, rule packs), so they add files
 * rather than edit this one. It holds types, limits and two small readers;
 * the effect reader is `effects/mechanics.ts`, the formula parser `formula.ts`.
 *
 * Every reader of this format reads known keys only, never spreads the raw
 * object, and keeps to the limits below: an imported file is hostile until
 * read.
 */
// Relative, as every import here: the data audit reads this file under plain Bun.
import { parseDice } from '../dice/parse';
import { TABLE_RULES, type TableRuleChoices, type TableRuleId } from './tableRuleDefs';
import type {
  Ability,
  ActionBuyBack,
  ActionCost,
  ActionEconomy,
  EffectDuration,
  EffectInput,
  RollFilter,
} from './types';
import { ABILITIES, DAMAGE_TYPES } from './vocabulary';

/** The version this build writes. It reads every version it ever shipped. */
export const CAST_GUIDANCE_VERSION = 1;

/**
 * What a reader accepts; past these, the rest is a problem, never a crash. A
 * rule pack past any of them is refused when it is added (`data5e/rulePack.ts`),
 * so a pack that is applied counts in full.
 */
export const CAST_GUIDANCE_LIMITS = {
  /** Effects one entry, one patch or one moment's `addEffect` may carry. */
  effectsPerEntry: 64,
  /** Drops one entry may carry. */
  dropsPerEntry: 64,
  /** Prices one entry or one patch may put on what it inherits (`amend`). */
  amendsPerEntry: 64,
  /** What one moment does (`do`). */
  outcomesPerMoment: 64,
  patchesPerPack: 500,
  /** Entries a pack's `replaces` may name; past it, the rest replace nothing. */
  replacesPerPack: 500,
  /** Fields a change's `basedOnFields` may mark; past it, the rest are not checked. */
  fieldsPerChange: 64,
  momentsPerPack: 200,
  cuesPerPack: 200,
  /** Characters in a patch's `target` (`feature|class` names two things). */
  targetLength: 200,
  /** Characters a pack's Apply to may name. */
  charactersPerPack: 1_000,
  /** States one effect may hold `while`; every one must hold. */
  statesPerEffect: 8,
  /** Characters in one formula. */
  formulaLength: 200,
  /** Levels of one formula's tree. */
  formulaDepth: 32,
  /** Rows in one `byLevel` table. */
  byLevelRows: 30,
  /** Rows in one table of words by an answer or a spell granted (`byAnswer`, `byGrant`). */
  answerRows: 30,
  /** Formula steps worked out in one derive; past it, the rest count as 0. */
  formulaStepsPerDerive: 20_000,
  /** The largest number, either way, a stored amount or a formula's result may be. */
  amountLimit: 999_999,
  /** Characters in a label, a name or a key. */
  labelLength: 100,
  /** Characters in a cue's or a note's text. */
  textLength: 500,
} as const;

// ---------------------------------------------------------------------------
// Formulas
// ---------------------------------------------------------------------------

/** The names a formula may read (see `formula.ts`). */
export type FormulaName =
  | 'level'
  | 'classLevel'
  | 'prof'
  | 'hp'
  | 'maxHp'
  | `mod.${Ability}`
  | `score.${Ability}`;

/**
 * A number in a stored effect: a plain number, a formula (`{ "f": "max(1, mod.cha)" }`)
 * or a table by class level (`{ "byLevel": { "1": 2, "9": 3 } }`, the value at the
 * highest level reached, 0 below the first).
 */
export type StoredAmount = number | { f: string } | { byLevel: Record<string, number> };

const ALL_NAMES: readonly FormulaName[] = [
  'level',
  'classLevel',
  'prof',
  'hp',
  'maxHp',
  ...ABILITIES.map((a) => `mod.${a}` as const),
  ...ABILITIES.map((a) => `score.${a}` as const),
];
const NO_HP: readonly FormulaName[] = ALL_NAMES.filter((n) => n !== 'hp' && n !== 'maxHp');

/**
 * The names each kind's formulas may read, so nothing loops: a number the scores
 * fold in cannot read a score, and one the hit point maximum folds in cannot read
 * hit points. `why` is the problem's wording when a formula reaches past them.
 */
export function formulaNamesFor(kind: EffectInput['kind']): {
  names: ReadonlySet<FormulaName>;
  why?: string;
} {
  if (kind === 'abilityBonus' || kind === 'abilityMin') {
    return {
      names: new Set<FormulaName>(['level', 'classLevel', 'prof']),
      why: 'it changes the ability scores, so it can read only level, classLevel and prof',
    };
  }
  if (kind === 'hpPerLevel' || kind === 'maxHpBonus') {
    return {
      names: new Set(NO_HP),
      why: 'it changes the hit point maximum, so it cannot read hp or maxHp',
    };
  }
  return { names: new Set(ALL_NAMES) };
}

/**
 * The kinds whose numbers fold before the hit point maximum is known: the scores,
 * then the maximum itself. Formulas for these are worked out first (`derive.ts`),
 * and none of them may hold `while` bloodied.
 */
export const EARLY_KINDS: ReadonlySet<EffectInput['kind']> = new Set([
  'abilityBonus',
  'abilityMin',
  'hpPerLevel',
  'maxHpBonus',
]);

// ---------------------------------------------------------------------------
// States (H10)
// ---------------------------------------------------------------------------

/**
 * A state the app can see, stored as a word or a one-key object:
 * `"bloodied"` (at or under half its hit points), `"zeroHp"`, `"concentrating"`,
 * `"noArmor"` (wearing none), `"shield"` (holding one), `{ "effect": "Rage" }`
 * (an effect of that name in play), `{ "condition": "Prone" }`.
 */
export type StoredState =
  | 'bloodied'
  | 'zeroHp'
  | 'concentrating'
  | 'noArmor'
  | 'shield'
  | { effect: string }
  | { condition: string };

// ---------------------------------------------------------------------------
// Effects
// ---------------------------------------------------------------------------

/**
 * One stored effect, version 1. Its kinds and fields are the engine's
 * `EffectInput` as it was when version 1 shipped, without `origin`, except:
 * numbers may be `StoredAmount`s (see `FORMULA_FIELDS`), a resource's `resetOn`
 * is stored as `reset`, an initiative bonus of the proficiency bonus counted
 * once (`amount: 'profBonus'`) is stored as `profBonus: true`, an AC formula's
 * `label` may be left out (it is then named for what gives it), any effect
 * that reaches only numbers and rolls may hold only `while` the states listed
 * (all of them), and any effect may count under one rules version alone
 * (`edition`).
 *
 * The reader (`readMechanics`) checks each kind's fields one by one; an unknown
 * kind or a bad value is a problem, and that effect does not count.
 */
export interface StoredEffect {
  kind: string;
  while?: StoredState | StoredState[];
  /** The rules version it counts under (the character's `rulesVersion`); absent, both. */
  edition?: (typeof EFFECT_EDITIONS)[number];
  [field: string]: unknown;
}

/** The rules versions one stored effect may count under alone (`StoredEffect.edition`). */
export const EFFECT_EDITIONS = ['2014', '2024'] as const;

/** Stored effect fields that may be a `StoredAmount`, by kind. Others are plain values. */
export const FORMULA_FIELDS: Readonly<Partial<Record<EffectInput['kind'], readonly string[]>>> = {
  abilityBonus: ['amount'],
  abilityMin: ['min'],
  acBonus: ['amount'],
  acMin: ['min'],
  acFormula: ['base'],
  hpPerLevel: ['amount'],
  maxHpBonus: ['amount'],
  initiativeBonus: ['amount'],
  speedBonus: ['amount'],
  moveSpeed: ['speed'],
  attackBonus: ['amount'],
  damageBonus: ['amount'],
  spellDcBonus: ['amount'],
  spellDamageBonus: ['amount'],
  saveBonus: ['amount'],
  checkBonus: ['amount'],
  passivePerceptionBonus: ['amount'],
  sense: ['range'],
  tempHpEachTurn: ['amount'],
  critRange: ['min'],
  hitDieRoll: ['atLeast', 'bonus'],
  restHeal: ['amount'],
  rollPaid: ['bonus'],
  rollReroll: ['bonus'],
  resource: ['max', 'min', 'regainOnShort', 'recoversSlots'],
  resourceRegain: ['amount'],
};

/**
 * A new price for an action an entry inherits (rule pack port 3g), never for one
 * its author wrote: its first inherited action, or with `label` each inherited
 * action of exactly that name, as the sheet names it. `cost` replaces what using
 * it spends; a `cost` with no `resource` changes only how many it spends of what
 * it spends now (Flurry of Blows at 2, ki or Focus). `buyBack` replaces what buys
 * a use back.
 */
export interface StoredAmend {
  label?: string;
  cost?: ActionCost | AmendedAmount;
  buyBack?: ActionBuyBack;
}

/** A `cost` that keeps what the action spends and changes how many. */
export interface AmendedAmount {
  amount: number | 'varies';
}

// ---------------------------------------------------------------------------
// Moments (H9)
// ---------------------------------------------------------------------------

/** Moments the app already sees, where a pack or an entry may act. */
export const MOMENTS = [
  'zeroHp',
  'natural20',
  'natural1',
  'castAtLevel',
  'shortRest',
  'longRest',
  'turnStart',
  'conditionAdded',
  'conditionEnded',
] as const;

export type MomentId = (typeof MOMENTS)[number];

/** What a moment does. Amounts may be formulas, worked out when it happens. */
export type MomentOutcome =
  | { kind: 'addCondition'; condition: string; level?: number }
  | { kind: 'addEffect'; name: string; effects: StoredEffect[]; lasts?: EffectDuration }
  | { kind: 'regain'; resource: string; amount: StoredAmount }
  | { kind: 'spend'; resource: string; amount: StoredAmount }
  | { kind: 'tempHp'; amount: StoredAmount }
  | { kind: 'cue'; text: string; tone?: CueTone }
  | { kind: 'offer'; label: string; dice?: string };

/**
 * "Dropping to 0 HP gives a level of exhaustion" is
 * `{ "at": "zeroHp", "do": [{ "kind": "addCondition", "condition": "Exhaustion" }] }`.
 */
export interface StoredMoment {
  at: MomentId;
  /** `natural20` and `natural1`: the rolls it holds for; every d20 roll when absent. */
  rolls?: RollFilter['rolls'];
  /** `castAtLevel`: the least slot level it holds for. */
  level?: number;
  /** `conditionAdded` and `conditionEnded`: the condition. */
  condition?: string;
  do: MomentOutcome[];
}

export type CueTone = 'help' | 'ward' | 'warn' | 'info';

/**
 * A rule the app cannot count, said where it matters: at a moment, at levelling
 * up, or on a kind of roll. "Gritty: a long rest needs a safe haven."
 */
export interface StoredCue {
  at: MomentId | 'levelUp' | 'attack' | 'save' | 'check';
  text: string;
  tone?: CueTone;
}

// ---------------------------------------------------------------------------
// Table rules (D4)
// ---------------------------------------------------------------------------

// The rules, their values and the one as written are defined in
// `tableRuleDefs.ts`, with each rule's storage key and words; readers of the
// stored format import them from here.
export { AS_WRITTEN, TABLE_RULES, type TableRuleChoices, type TableRuleId } from './tableRuleDefs';

/** Table rules from a stored object: known ids with known values, the rest problems. */
export function readTableRules(raw: unknown): {
  rules: Partial<TableRuleChoices>;
  problems: string[];
} {
  const rules: Record<string, string> = {};
  const problems: string[] = [];
  const read = () => ({ rules: rules as Partial<TableRuleChoices>, problems });
  if (raw === undefined) return read();
  if (!isRecord(raw)) {
    problems.push('table rules: not a list of rules');
    return read();
  }
  for (const [id, value] of Object.entries(raw)) {
    if (!Object.hasOwn(TABLE_RULES, id)) {
      problems.push(`table rules: unknown rule "${clip(id)}"`);
      continue;
    }
    const values: readonly string[] = TABLE_RULES[id as TableRuleId];
    if (typeof value === 'string' && values.includes(value)) rules[id] = value;
    else problems.push(`table rules: ${id} is one of ${values.join(', ')}`);
  }
  return read();
}

// ---------------------------------------------------------------------------
// Rule packs (D5)
// ---------------------------------------------------------------------------

/**
 * The registry type rule packs reach the engine as, one entry per pack, in the
 * player's order. A pack is a homebrew file whose `_meta.castGuidance` is a
 * `StoredPackGuidance`; `data5e/rulePack.ts` reads it into a `RulePackEntry`.
 */
export const RULE_PACK_TYPE = 'rulePack';

/**
 * A change to an existing entry's mechanics, by key: `name|source` for most
 * entries, `feature|class` or `feature|subclass` for a class or subclass
 * feature (`Rage|Barbarian`), `trait|species` for a species trait. `effects`
 * replaces the entry's mechanics; `add` adds to them; `amend` prices the actions
 * it inherits, after the entry's own `amend`. Two adds both count; of two
 * replacements, or two prices on one action, the pack later in the player's
 * order wins.
 */
export interface StoredPatch {
  target: string;
  effects?: StoredEffect[];
  add?: StoredEffect[];
  amend?: StoredAmend[];
}

/**
 * The fields beside `name` and `source` that make an entry of these types the
 * one it is, as the registry and the sheet find them: a subrace by its race, a
 * subclass by its class, a class or subclass feature by its class (and
 * subclass) and level. Any other type is known by `name|source` alone.
 */
export const ENTRY_PARENT_KEYS: Readonly<Record<string, readonly string[]>> = {
  subrace: ['raceName', 'raceSource'],
  subclass: ['className', 'classSource'],
  classFeature: ['className', 'classSource', 'level'],
  subclassFeature: ['className', 'classSource', 'subclassShortName', 'subclassSource', 'level'],
};

/**
 * An entry of a pack's own content that takes the place of the entry with its
 * identity (ADR-002, D2): its type, `name` and `source`, and for the types in
 * `ENTRY_PARENT_KEYS` those fields too (`Rage`, `XPHB`, `Barbarian`, `XPHB`,
 * level 1). The pack's content must hold an entry of exactly that identity; it
 * may be written whole, or as changes with a `_copy` of itself, which is read
 * against the entry below. It reaches the characters the pack applies to.
 */
export interface StoredReplacedEntry {
  type: string;
  name: string;
  source: string;
  [parentKey: string]: unknown;
}

/**
 * A rule pack file's `_meta.castGuidance`. Data only: nothing in it is run, and a
 * formula is read by the app's own small grammar (`formula.ts`). A cue at a moment
 * shows when that moment happens, as a moment's `cue` outcome does. `replaces`
 * names the entries of its content that take a book entry's place for the
 * characters the pack applies to (the import preview names each one, with what
 * it lands over); an entry of its content it does not name merges as any
 * homebrew file's does, and never takes a book entry's place.
 */
export interface StoredPackGuidance {
  v: number;
  tableRules?: Partial<TableRuleChoices>;
  patches?: StoredPatch[];
  replaces?: StoredReplacedEntry[];
  moments?: StoredMoment[];
  cues?: StoredCue[];
}

/** The parts a pack's `castGuidance` may hold; any other key is not read. */
export const PACK_PARTS = ['v', 'tableRules', 'patches', 'replaces', 'moments', 'cues'] as const;

/**
 * Who a pack reaches. Kept on the stored pack, dropped when it is shared: nothing
 * from a pack applies to a character the player did not apply it to.
 */
export interface PackAppliesTo {
  /** Characters, by id. Everything in the pack reaches these, its table rules over the app's. */
  characters: string[];
  /**
   * Every character ("Every character" on the review sheet): its patches,
   * moments and cues reach every one, and its table rules are the app's default,
   * under a choice made in Settings and under each character's own.
   */
  appDefault?: boolean;
}

/** A rule pack as the registry lists it (`RULE_PACK_TYPE`), in the player's order. */
export interface RulePackEntry {
  /** Shown on what it changes, so nobody wonders why a feature reads differently. */
  name: string;
  source: string;
  castGuidance: StoredPackGuidance;
  appliesTo?: PackAppliesTo;
}

// ---------------------------------------------------------------------------
// Built-in rule sets
// ---------------------------------------------------------------------------

/**
 * The registry type the app's own rule sets reach the engine as (`src/rules/`,
 * loaded by `data5e/builtInRules.ts`). Their rows sit at layer 3 of the seam,
 * what an entry inherits, so a player's pack and an entry's own mechanics
 * still come first. See
 * `docs/rule-sets.md`.
 */
export const RULE_SET_TYPE = 'ruleSet';

/**
 * The part each row belongs to. `curated` is the entry's curated row, found
 * under its curated keys (`docs/rule-sets.md`): a feat or optional feature by
 * `name|source`, a class feature by `name|class`, a subclass feature by
 * `name|subclass full name`, a species trait by `trait:<name>`, a class by
 * `class:<name|source>`. `standing` is defenses, senses and speeds a class or
 * subclass feature or an optional feature adds beside what its prose scan or
 * curated row reads, found under its curated keys. `rollAdvantage` and
 * `rollExtra` are what a
 * feature adds to the character's own d20 tests (the tables that were
 * `ROLL_ADVANTAGES` and `ROLL_EXTRAS`), found under the roll keys, which name
 * the book: `brave|phb`, `feral instinct|barbarian|phb`. `spend` is what a
 * feature's action costs or buys a use back with (the link tables that were
 * `SPEND_LINKS` and `SLOT_LINKS`), found under the roll keys: a row's `links`
 * price the action the feature emitted, or add one. `wornTags` is what wearing
 * an item gives where its data's tags say otherwise (the table that was
 * `ITEM_TAG_FIXES`), found under the item's own `name|source`: the kinds of
 * tag it `replaces`, and its effects in their place. `charges` is the charges a
 * carried item casts spells with (the table that was `ITEM_CHARGES`), found
 * under the item's `name|source` as the equipment entry names it: how many it
 * holds, the dice that come back at dawn, and what each spell costs.
 * `spellRest` is the spell pools an origin grants that come back on a short
 * rest where its data says a long one (the table that was `SHORT_REST_SPELLS`),
 * found under the granting origin's `type:uid`: the spells, or `every` pool.
 * `itemDc` is the save DC and spell attack bonus an item's text fixes for the
 * spells it casts, found under the item's `name|source` as the equipment entry
 * names it: every spell the item grants casts with them. `itemSpells` is what
 * an item casts without its charges where its data's lists misstate it, found
 * there too: its `will`, `daily` and `rest` lists in the data's own shape.
 */
export const RULE_SET_PARTS = [
  'curated',
  'standing',
  'rollAdvantage',
  'rollExtra',
  'spend',
  'wornTags',
  'charges',
  'spellRest',
  'itemDc',
  'itemSpells',
] as const;

/**
 * The kinds of what an item's data tags and bonus fields give while it is worn,
 * in the order the item call site reads them, which a `wornTags` row
 * `replaces`: its defenses (`resist`, `immune`, `vulnerable`,
 * `conditionImmune`), its save bonus, and its bonuses to attacks, damage and
 * the spell save DC (`bonusWeaponAttack` and `bonusSpellAttack`,
 * `bonusWeaponDamage`, `bonusSpellSaveDc`). Last, `hitDieRoll`, which no tag
 * gives: a row that replaces it adds what the item does to Hit Point Dice
 * (Periapt of Wound Closure), read while its magic works as the tags are.
 */
export const WORN_TAG_KINDS = [
  'resist',
  'immune',
  'vulnerable',
  'conditionImmune',
  'saveBonus',
  'attackBonus',
  'damageBonus',
  'spellDcBonus',
  'hitDieRoll',
] as const;

/** Whether a built-in row turns the prose scan off for its entry, or runs beside it. */
export const RULE_SET_SCANS = ['replace', 'keep'] as const;

/** The editions a rule set says it is written for. A label, not a filter: rows match by printing. */
export const RULE_SET_EDITIONS = ['2014', '2024', 'both'] as const;

/** What the rule set reader accepts. Its own limits: these files ship with the app. */
export const RULE_SET_LIMITS = {
  rowsPerSet: 5_000,
  keysPerRow: 16,
  /** The highest feature level a row may name. */
  level: 20,
  /** The most charges a `charges` row's item holds. */
  charges: 99,
  /** The most spells a `charges` row's item casts. */
  chargeSpells: 20,
  /** The most spells a `spellRest` row lists. */
  restSpells: 20,
  /** The highest save DC an item's spells cast with (`itemDc` rows, a `charges` effect's `dc`). */
  dc: 30,
  /** The highest spell attack bonus an item's spells cast with (`itemDc` rows, a `charges` effect's `attack`). */
  attack: 20,
} as const;

/**
 * One row of a built-in rule set.
 * @public Documents the stored shape; nothing imports it by name.
 */
export interface StoredRuleRow {
  part: (typeof RULE_SET_PARTS)[number];
  /** Lowercased keys, as the part's call sites look rows up: `stunning strike|monk`. */
  keys: string[];
  /** `curated` rows only. Absent: `replace`, as a curated row does. */
  scan?: (typeof RULE_SET_SCANS)[number];
  /**
   * Every part but `curated`: the row counts only for the feature gained at
   * this level, which tells apart features of one name (Storm Herald's Desert
   * at 3, 6 and 14). Absent: at every level.
   */
  level?: number;
  /** Every part but `spend`, `charges` and `spellRest`. */
  effects?: StoredEffect[];
  /** `spend` rows only: the prices it puts on the feature's actions, in order. */
  links?: StoredSpendLink[];
  /**
   * `wornTags` rows only: the kinds of the item's data tags it stands in for
   * (`WORN_TAG_KINDS`). Its `effects` are what the item gives of those kinds
   * instead, often none; the kinds it leaves out are read from the data.
   */
  replaces?: Array<(typeof WORN_TAG_KINDS)[number]>;
  /** `charges` rows only: how many charges the item holds. */
  charges?: number;
  /** `charges` rows only: what comes back at dawn (the effect's `regain`). */
  regain?: string | number;
  /**
   * `charges` rows: the spells its charges cast, and what each costs (none,
   * for an item whose charges cast no spell of the holder's choosing).
   * `spellRest` rows: the spells, by name in any case, whose pool from the
   * origin comes back on a short rest, or `every` pool the origin grants.
   * `itemSpells` rows: what the item casts without its charges, in place of
   * its data's `attachedSpells` lists and its charge spells costing none.
   */
  spells?: StoredChargeSpell[] | string[] | 'every' | StoredItemSpellLists;
  /** `itemDc` rows: the save DC the item's spells cast with, 1 to `RULE_SET_LIMITS.dc`. */
  dc?: number;
  /** `itemDc` rows: the spell attack bonus the item's spells cast with, 0 to `RULE_SET_LIMITS.attack`. */
  attack?: number;
}

/**
 * What an item casts without its charges, as its data's `attachedSpells`
 * writes it (an `itemSpells` row's): spells at will; and spells a number of
 * times a day or a short rest, under that number ("1", one cast between them)
 * or that number of each ("1e"). Empty: none.
 */
export interface StoredItemSpellLists {
  will?: string[];
  daily?: Record<string, string[]>;
  rest?: Record<string, string[]>;
}

/** One spell an item casts with its charges (a `charges` row's, a `charges` effect's). */
export interface StoredChargeSpell {
  /**
   * A row's: the spell by name, in any case. An effect's: by name and book
   * (`name|source`), since the item grants it. Either way, any printing of it
   * casts from the item.
   */
  spell: string;
  /** Charges it costs at its own level. */
  cost: number;
  /** One more charge for each level above its own, up to this spell level. Absent: its own level only. */
  upTo?: number;
  /**
   * The one spell level it casts at, for its `cost` (a Staff of Power's level 5
   * Fireball), in place of its own; never beside `upTo`. Absent: its own level.
   */
  at?: number;
}

/**
 * One price a `spend` row puts on a feature's action (`linkPrice` in
 * `spendLinks.ts`). What it does turns on how the price is paid: a pool's price
 * replaces the one the action has, while a spell slot's or a Hit Point Die's
 * fills only an empty one, as it runs after a pool's under one key.
 */
export type StoredSpendLink =
  | {
      /** What using it spends, on the first action of the feature, or a new one. */
      cost: ActionCost;
      /** The slice of the turn it takes: given when the action is new, or the scan says another. */
      economy?: ActionEconomy;
      /** Its own new action, by this name, rather than the feature's (Combat Wild Shape's healing). */
      label?: string;
      /** The action's note, when it has none. */
      note?: string;
    }
  | {
      /** What buys a use back once none are left. */
      buyBack: ActionBuyBack;
      /** The action it shows on, by name, when that is another feature's (Totems). */
      onAction?: string;
      /**
       * The use it gives back: a spell the feature's class or subclass grants,
       * by name ("Telekinesis" or "telekinesis", as its pool is keyed either way).
       */
      ownSpell?: string;
      /** Its uses, when the feature has no pool counting them: named for the feature. */
      uses?: { key: string; max: number; resetOn: 'short' | 'long' };
    };

// ---------------------------------------------------------------------------
// Shared reading helpers
// ---------------------------------------------------------------------------

/** A JSON object (not an array, not null). */
export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** A key's own value: never one an object inherits (`constructor`, `__proto__`). */
export function own(o: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(o, key) ? o[key] : undefined;
}

/** A value cut short for a problem's wording. Never throws, whatever a file holds. */
export function clip(v: unknown): string {
  const s =
    typeof v === 'object' && v !== null ? (Array.isArray(v) ? 'a list' : 'an object') : String(v);
  return s.length > 40 ? `${s.slice(0, 40)}...` : s;
}

/** Which version a stored `castGuidance` is, or why it cannot be read. */
export function guidanceVersion(raw: Record<string, unknown>): { v: number } | { problem: string } {
  const v = own(raw, 'v');
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) {
    return { problem: 'its mechanics have no version, so they do not count' };
  }
  if (v > CAST_GUIDANCE_VERSION) {
    return { problem: 'made with a newer Cast Guidance: update to use its mechanics' };
  }
  return { v };
}

// ---------------------------------------------------------------------------
// Spell attack rules
// ---------------------------------------------------------------------------

/**
 * How a spell's attack rolls work, where its prose says it otherwise or not at
 * all (an entry's `castGuidance.spellAttack`): how many attack rolls one cast
 * makes, what each is for, its own critical hit range and dice, and whether a
 * 1 on any of them makes every one miss. Each field given here wins over what
 * the spell's text reads as; the rest still come from the text.
 */
export interface StoredSpellAttack {
  /** Attack rolls per cast (1 to 20), or a table by character level for a cantrip. */
  count?: number | { byLevel: Record<string, number> };
  /** More attack rolls for each slot level above the spell's own (0 to 10). */
  morePerSlot?: number;
  /** What each roll is for, singular: `ray`, `dart`, `beam`, `target` (letters, at most 20). */
  unit?: string;
  /** The count is a most: the player may pick fewer (false overrides prose). */
  upTo?: boolean;
  /** Each roll is against another creature, so hits never add up on one (false overrides prose). */
  distinctTargets?: boolean;
  /** The least d20 face that scores a critical hit with its attacks (2 to 20). */
  critFrom?: number;
  /** Damage a critical hit rolls in place of doubling the dice (`5d4`). */
  critDice?: string;
  /**
   * Every attack rolls first, and a 1 on any makes them all miss: with
   * `selfDamagePerAttack` of `damageType` to the caster for each attack, or
   * `false` to override prose on a copy.
   */
  allMissOnOne?: false | { selfDamagePerAttack?: number; damageType?: string };
}

/** The bounds `readSpellAttackRules` keeps to. */
const SPELL_ATTACK_LIMITS = {
  count: 20,
  morePerSlot: 10,
  unitLength: 20,
  selfDamage: 100,
  /** Characters in `critDice`, checked before it is parsed. */
  diceLength: 40,
} as const;

const intIn = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/** A dice expression that rolls at least one die and is not a bare minus. */
function readDice(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const expr = v.trim();
  if (expr === '' || expr.length > SPELL_ATTACK_LIMITS.diceLength) return undefined;
  try {
    const ast = parseDice(expr);
    if (ast.multiplier !== undefined) return undefined;
    return ast.terms.some((t) => t.kind === 'dice' && t.sign === 1) ? expr : undefined;
  } catch {
    return undefined;
  }
}

function readAttackCount(v: unknown): StoredSpellAttack['count'] {
  if (intIn(v, 1, SPELL_ATTACK_LIMITS.count)) return v;
  const table = isRecord(v) ? own(v, 'byLevel') : undefined;
  if (!isRecord(table)) return undefined;
  const byLevel: Record<string, number> = {};
  let rows = 0;
  for (const [key, n] of Object.entries(table)) {
    if (rows >= CAST_GUIDANCE_LIMITS.byLevelRows) break;
    rows++;
    if (!/^\d{1,2}$/.test(key) || !intIn(Number(key), 1, 20)) continue;
    if (!intIn(n, 1, SPELL_ATTACK_LIMITS.count)) continue;
    byLevel[String(Number(key))] = n;
  }
  return Object.keys(byLevel).length > 0 ? { byLevel } : undefined;
}

function readAllMissOnOne(v: unknown): StoredSpellAttack['allMissOnOne'] {
  if (v === false) return false;
  if (!isRecord(v)) return undefined;
  const out: { selfDamagePerAttack?: number; damageType?: string } = {};
  const self = own(v, 'selfDamagePerAttack');
  if (intIn(self, 0, SPELL_ATTACK_LIMITS.selfDamage)) out.selfDamagePerAttack = self;
  const type = own(v, 'damageType');
  const lower = typeof type === 'string' ? type.trim().toLowerCase() : undefined;
  if (lower !== undefined && (DAMAGE_TYPES as readonly string[]).includes(lower)) {
    out.damageType = lower;
  }
  return out;
}

/**
 * An entry's `castGuidance.spellAttack`, its known fields alone, each within
 * its bounds; a field out of them is left out, never a crash. Undefined when
 * the guidance is of a version this build cannot read, or nothing in it holds.
 */
export function readSpellAttackRules(raw: unknown): StoredSpellAttack | undefined {
  if (!isRecord(raw) || 'problem' in guidanceVersion(raw)) return undefined;
  const block = own(raw, 'spellAttack');
  if (!isRecord(block)) return undefined;
  const out: StoredSpellAttack = {};
  const count = readAttackCount(own(block, 'count'));
  if (count !== undefined) out.count = count;
  const more = own(block, 'morePerSlot');
  if (intIn(more, 0, SPELL_ATTACK_LIMITS.morePerSlot)) out.morePerSlot = more;
  const unit = own(block, 'unit');
  const trimmed = typeof unit === 'string' ? unit.trim() : '';
  if (
    trimmed !== '' &&
    trimmed.length <= SPELL_ATTACK_LIMITS.unitLength &&
    /^[A-Za-z ]+$/.test(trimmed)
  ) {
    out.unit = trimmed;
  }
  const upTo = own(block, 'upTo');
  if (typeof upTo === 'boolean') out.upTo = upTo;
  const distinctTargets = own(block, 'distinctTargets');
  if (typeof distinctTargets === 'boolean') out.distinctTargets = distinctTargets;
  const critFrom = own(block, 'critFrom');
  if (intIn(critFrom, 2, 20)) out.critFrom = critFrom;
  const critDice = readDice(own(block, 'critDice'));
  if (critDice !== undefined) out.critDice = critDice;
  const misfire = readAllMissOnOne(own(block, 'allMissOnOne'));
  if (misfire !== undefined) out.allMissOnOne = misfire;
  return Object.keys(out).length > 0 ? out : undefined;
}
