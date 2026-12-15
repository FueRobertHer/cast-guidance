/**
 * A Fight Club 5e `<class>` into a 5etools class and its class features.
 *
 * Fight Club lists a class as a run of `<autolevel level="N">` blocks, each
 * holding features, a spell slot row and counters. A feature without
 * `optional="YES"` is one every member of the class gets at that level; it
 * becomes a `classFeature` of its own, listed on the class by reference, as
 * 5etools has them. The rest are choices. A subclass is picked by a feature
 * named `Label: Name` (`Martial Archetype: Champion`, `Fighter Subclass:
 * Champion`), and its features end in its name (`Improved Critical
 * (Champion)`): each subclass becomes a `subclass` with its `subclassFeature`s,
 * bound to the class it ends up on ({@link SubclassBinder}). Options such as a
 * fighting style, and the starting and multiclass notes, are not converted
 * here.
 *
 * The class's own fields come from its tags: the hit die, the saving throws
 * and skills (`<proficiency>` names the saves first, then the skills to pick
 * `<numSkills>` from), armor, weapons, tools and starting gold. A spellcaster's
 * slot rows give its caster progression, matched against the progressions the
 * engine knows (full, half rounded up or down, third, pact), and its own table
 * besides, so a slot row the match does not explain still reaches the sheet.
 * How many spells it knows or prepares is read from its spellcasting feature:
 * a table column, a formula ("your Wisdom modifier + your cleric level"), or a
 * spellbook. The spells its features give, and its subclasses' (a domain's
 * table, a spell always prepared), are read by {@link readFeatureSpells}.
 *
 * A level with `scoreImprovement="YES"` holds an Ability Score Improvement,
 * which the engine finds by that name, so Fight Club's `Ability Score
 * Improvement (2nd)` loses its count, and a level that has none gets one.
 */

import type { RulesVersion } from '../../data5e/rulesVersion';
import { ownCasterLevel, PACT_SLOTS, STANDARD_SLOTS } from '../../engine/calc/slots';
import { childElements, childText, childTexts, type XmlElement } from '../xml';
import {
  addCounterRow,
  type CounterPools,
  counterPools,
  dropOwnUses,
  type FileCounter,
  isSpellsKnown,
  readCounter,
} from './classCounters';
import { convertOptions, type HostOptions, type OptionPart } from './classOptions';
import { readFeatureSpells } from './classSpells';
import { isMulticlassNote, readEquipment, readMulticlass, readPrimaryAbility } from './classStart';
import {
  type ClassBinding,
  citationEntry,
  type Fc5Context,
  type Fc5Converted,
  type Fc5Part,
  type Fc5Result,
  type Placement,
  placeEntity,
  printingRef,
  type SubclassBinder,
} from './context';
import { applyFeatureModifiers, applyFeatureTags } from './featureModifiers';
import { spellsKept } from './spellGrants';
import {
  abilityKey,
  countWord,
  type Entry,
  entryName,
  lastGroup,
  own,
  plainText,
  readText,
  readTools,
  readWeapons,
  SKILLS,
  splitName,
} from './text';

/** The highest level a class has. */
const MAX_LEVEL = 20;

/** One `<feature>` of a class, at its level. */
interface FileFeature {
  level: number;
  el: XmlElement;
  optional: boolean;
}

/** A spell slot row: cantrips known, then slots by spell level. */
interface SlotRow {
  level: number;
  values: number[];
  optional: boolean;
}

/** What a class's `<autolevel>` blocks hold, in file order. */
interface Levels {
  features: FileFeature[];
  slots: SlotRow[];
  /** Levels marked `scoreImprovement="YES"`. */
  asi: Set<number>;
  /** Blocks whose level is not one a class has. */
  outOfRange: number;
  /**
   * Its counters (`Ki`, `Rage`) by lowercased name, by the subclass a
   * counter's `<subclass>` names (its {@link pickKey}), or '' for the class's own.
   */
  counters: Map<string, Map<string, FileCounter>>;
}

function readLevels(el: XmlElement): Levels {
  const out: Levels = {
    features: [],
    slots: [],
    asi: new Set(),
    outOfRange: 0,
    counters: new Map(),
  };
  for (const block of childElements(el, 'autolevel')) {
    const level = Number(block.attrs.level);
    if (!Number.isInteger(level) || level < 1 || level > MAX_LEVEL) {
      out.outOfRange += 1;
      continue;
    }
    if (/^yes$/i.test(block.attrs.scoreimprovement ?? '')) out.asi.add(level);
    for (const child of childElements(block)) {
      const optional = /^yes$/i.test(child.attrs.optional ?? '');
      if (child.name === 'feature') out.features.push({ level, el: child, optional });
      else if (child.name === 'slots') {
        // A blank value is no number: an empty row is not a row of zeros.
        const values = textOf(child)
          .split(',')
          .map((v) => (v.trim() === '' ? Number.NaN : Number(v.trim())));
        if (values.every((v) => Number.isInteger(v) && v >= 0)) {
          out.slots.push({ level, values, optional });
        }
      } else if (child.name === 'counter') {
        const counter = readCounter(child, level);
        if (counter !== undefined) {
          const of = pickKey(counter.of);
          const named = out.counters.get(of) ?? new Map<string, FileCounter>();
          addCounterRow(named, counter.name, counter.row);
          out.counters.set(of, named);
        }
      }
    }
  }
  return out;
}

/** An element's own text, whitespace kept as the file has it. */
function textOf(el: XmlElement): string {
  return el.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('');
}

// ---------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------

/** `Level 3: Fighter Subclass`: a 2024 feature's level, ahead of its name. */
const LEVEL_PREFIX = /^Level \d{1,2}: /i;

/** `Ability Score Improvement (2nd)`, `Ability Score Improvement [5.5e]`. */
const ASI = /^Ability Score Improvement\b/i;
const ASI_NAME = 'Ability Score Improvement';

/**
 * A name a feature ref can hold: `|` separates a ref's parts, so `Ash|Palm`
 * would read as feature `Ash` of class `Palm`.
 */
function refName(name: string): string {
  return name.replace(/\|/g, '/');
}

/** A feature's name as the class lists it: no level ahead, no count after an ASI. */
export function featureName(raw: string): string {
  const name = refName(splitName(raw).name.replace(LEVEL_PREFIX, '').trim());
  return ASI.test(name) ? ASI_NAME : name;
}

/**
 * Valda's Spire of Secrets' auxiliary levels (`Auxiliary Level: Courier
 * (Valda)`): a class of one level, taken in place of a level in another class
 * by a character who meets its prerequisite, as a multiclass level is. It
 * converts as a class whose features are all at level 1. The sheet has no
 * limit on a class's levels, so it is said.
 */
const AUXILIARY = /^Auxiliary Level: /i;
const AUXILIARY_WHY =
  'it is an auxiliary level, a class taken for one level only: nothing stops a second level, which gives only hit points';

/**
 * The notes a class gives a first or later class (proficiencies, hit points,
 * equipment, multiclass prerequisites), as a choice (`optional="YES"`): they
 * are the class's fields, not features. A fixed feature of such a name (a
 * sidekick's "Starting Warrior Sidekick") is a feature.
 */
const START_NOTE =
  /^(?:Starting|Multiclass|Multiclassing and the) [^:]{1,60}$|^Becoming an? [^:]{1,60} As an? (?:Level 1|Multiclass) Character$/i;

/** Whether a feature's name is one of a start note, for a first or later class. */
export function isStartNote(name: string): boolean {
  return START_NOTE.test(name);
}

// ---------------------------------------------------------------------------
// Proficiencies
// ---------------------------------------------------------------------------

const ARMOR_WORDS: Record<string, string> = {
  light: 'light',
  'light armor': 'light',
  medium: 'medium',
  'medium armor': 'medium',
  heavy: 'heavy',
  'heavy armor': 'heavy',
  shield: 'shield',
  shields: 'shield',
};

/** A list from a tag, `None` and blanks dropped. */
function tagList(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter((p) => p !== '' && !/^none\.?$/i.test(p));
}

/**
 * `<armor>` into the class's `armor` words (`light`, `shield`), as 5etools
 * lists them, and `armorProficiencies` when every part is one. A note in
 * brackets (a druid's metal) stays in the class's text.
 */
function readClassArmor(raw: string | undefined): Record<string, unknown> {
  const armor: string[] = [];
  const flags: Record<string, boolean> = {};
  let all = true;
  for (const part of tagList(raw?.replace(/\band\b/gi, ','))) {
    const bare = part.replace(/\s*\([^()]{0,200}\)$/, '').toLowerCase();
    const key = own(ARMOR_WORDS, bare);
    if (key === undefined) {
      all = false;
      armor.push(part);
    } else if (flags[key] !== true) {
      armor.push(key);
      flags[key] = true;
    }
  }
  const out: Record<string, unknown> = {};
  if (armor.length > 0) out.armor = armor;
  if (all && Object.keys(flags).length > 0) out.armorProficiencies = [flags];
  return out;
}

/** "Martial weapons that have the Finesse or Light property", as the 2024 monk and rogue have them. */
const MARTIAL_WITH =
  /^martial weapons? (?:that have|with) the ([a-z]{3,12}(?:(?:,| or) [a-z]{3,12}){0,3}) propert(?:y|ies)$/i;

/**
 * `<weapons>` into the class's `weapons` list: `simple`, `martial`, named
 * weapons tagged as 5etools tags them, and martial weapons of a property, which
 * the engine reads from `weaponProficiencies` as a filter. A list the weapon
 * reader cannot read whole is kept as written, a part an entry.
 */
function readClassWeapons(raw: string | undefined, edition: RulesVersion): Record<string, unknown> {
  // "Simple Weapons and Martial weapons that have the Light property".
  const parts = tagList(raw).flatMap((p) => p.split(/ and (?=martial weapons? (?:that|with) )/i));
  if (parts.length === 0) return {};
  const filters: string[] = [];
  const filtered: string[] = [];
  const rest = parts.filter((part) => {
    const m = MARTIAL_WITH.exec(part.trim());
    if (m === null) return true;
    const properties = (m[1] ?? '')
      .toLowerCase()
      .split(/,| or /)
      .map((p) => p.trim());
    filters.push(`type=martial weapon|property=${properties.filter((p) => p !== '').join(';')}`);
    filtered.push(part);
    return false;
  });
  const read = rest.length === 0 ? {} : readWeapons(rest.join(', '), edition);
  const out: Record<string, unknown> = {};
  if (read === undefined || 'choose' in read) out.weapons = parts;
  else {
    const weapons = Object.keys(read).map((key) => {
      if (key === 'simple' || key === 'martial') return key;
      const [name, book] = key.split('|');
      return book === undefined ? key : `{@item ${name}|${book}}`;
    });
    out.weapons = [...weapons, ...filtered];
  }
  if (filters.length > 0) {
    out.weaponProficiencies = filters.map((fromFilter) => ({ all: { fromFilter } }));
  }
  return out;
}

/**
 * `<tools>` into the class's `tools`, one proficiency an entry as the sheet
 * reads them, and `toolProficiencies` where the list reads as one.
 */
function readClassTools(raw: string | undefined): Record<string, unknown> {
  const tools = tagList(raw);
  if (tools.length === 0) return {};
  const read = readTools(tools.join(', '));
  return read === undefined ? { tools } : { tools, toolProficiencies: [read] };
}

/**
 * `<proficiency>` and `<numSkills>`: the saving throws, then the skills to
 * pick from. Every skill is "any". A class that names skills but no count
 * gives them all.
 */
function readSavesAndSkills(
  raw: string | undefined,
  numSkills: string | undefined,
): { saves: string[]; skills?: Record<string, unknown>[]; unread: string[] } {
  const saves: string[] = [];
  const skills: string[] = [];
  const unread: string[] = [];
  for (const part of tagList(raw)) {
    const word = part.replace(/^and\s+/i, '').trim();
    const ability = abilityKey(word);
    const skill = word.toLowerCase();
    if (ability !== undefined) {
      if (!saves.includes(ability)) saves.push(ability);
    } else if ((SKILLS as readonly string[]).includes(skill)) {
      if (!skills.includes(skill)) skills.push(skill);
    } else unread.push(part);
  }
  const count = countWord((numSkills ?? '').trim());
  if (skills.length === 0) return { saves, unread };
  if (count === undefined) {
    return { saves, skills: [Object.fromEntries(skills.map((s) => [s, true]))], unread };
  }
  const pick =
    skills.length === SKILLS.length ? { any: count } : { choose: { from: skills, count } };
  return { saves, skills: [pick], unread };
}

/**
 * A multiclass note's skill line (`Choose one skill from the class's skill
 * list`, `Choose 1 from Athletics or Stealth`), as `skills`; undefined when
 * it reads as neither.
 */
function readGainedSkills(
  line: string,
  classSkills: readonly Record<string, unknown>[] | undefined,
): Record<string, unknown>[] | undefined {
  const text = line.toLowerCase().replace(/\s+/g, ' ');
  const named = SKILLS.filter((s) => text.includes(s));
  const count = /\b(one|two|three|four|\d)\b/.exec(text);
  const n = count === null ? undefined : countWord(count[1] ?? '');
  // `Survival`: that skill.
  if (n === undefined) {
    const one = named[0];
    return named.length === 1 && text.replace(/[.\s]/g, '') === one?.replace(/\s/g, '')
      ? [{ [one]: true }]
      : undefined;
  }
  if (named.length > 1) return [{ choose: { from: named, count: n } }];
  const fromList = /\bclass(?:'s)?\b|\bskill list\b/.test(text);
  if (named.length === 0 && !fromList && /\bany\b|\bof your choice\b/.test(text)) {
    return [{ any: n }];
  }
  if (!fromList) return undefined;
  const pick = classSkills?.[0];
  const from = (pick?.choose as { from?: unknown } | undefined)?.from;
  if (Array.isArray(from)) return [{ choose: { from, count: n } }];
  if (pick !== undefined && 'any' in pick) return [{ any: n }];
  return undefined;
}

/**
 * The class's start notes: a multiclass note as `multiclassing`, a starting
 * note's equipment lines as `startingEquipment`, and what of them it cannot read.
 */
function readStartNotes(
  notes: readonly { name: string; entries: Entry[] }[],
  cls: Record<string, unknown>,
  edition: RulesVersion,
  classSkills: readonly Record<string, unknown>[] | undefined,
  spellcastingAbility: string | undefined,
): string[] {
  const reasons: string[] = [];
  const multi = notes
    .filter((n) => isMulticlassNote(n.name))
    .map((n) => readMulticlass(n.entries, spellcastingAbility))
    .find((m) => m !== undefined);
  if (multi !== undefined) {
    const gained: Record<string, unknown> = {
      ...readClassArmor(multi.armor),
      ...readClassWeapons(multi.weapons, edition),
      ...readClassTools(multi.tools),
    };
    if (multi.skills !== undefined && !/^none\.?$/i.test(multi.skills.trim())) {
      const skills = readGainedSkills(multi.skills, classSkills);
      if (skills === undefined) {
        reasons.push(`its multiclass skills ("${multi.skills}") are not read`);
      } else gained.skills = skills;
    }
    const mc: Record<string, unknown> = {};
    if (multi.requirements !== undefined) mc.requirements = multi.requirements;
    if (Object.keys(gained).length > 0) mc.proficienciesGained = gained;
    if (Object.keys(mc).length > 0) cls.multiclassing = mc;
    for (const line of multi.unread) {
      reasons.push(`its multiclass minimum ("${line}") is not read`);
    }
  }
  const primary = notes.map((n) => readPrimaryAbility(n.entries)).find((p) => p !== undefined);
  if (primary !== undefined) cls.primaryAbility = primary;
  const equipment = notes
    .filter((n) => !isMulticlassNote(n.name))
    .map((n) => readEquipment(n.entries))
    .find((e) => e !== undefined);
  if (equipment !== undefined) {
    cls.startingEquipment = {
      additionalFromBackground: true,
      default: equipment,
      ...(cls.startingEquipment as Record<string, unknown> | undefined),
    };
  }
  return reasons;
}

/** `5d4x10`, `2d4 x 10`, `150`: starting gold, as 5etools writes it. */
function readWealth(raw: string | undefined): string | undefined {
  const text = (raw ?? '').replace(/\s+/g, '').toLowerCase();
  const dice = /^(\d{1,2})d(\d{1,2})(?:[x×*](\d{1,4}))?$/.exec(text);
  if (dice !== null) {
    const roll = `${dice[1]}d${dice[2]}${dice[3] === undefined ? '' : ` × ${dice[3]}`}`;
    return `{@dice ${roll}|${roll}|Starting Gold}`;
  }
  return /^\d{1,5}$/.test(text) ? `${text} gp` : undefined;
}

// ---------------------------------------------------------------------------
// Spellcasting
// ---------------------------------------------------------------------------

const NO_SLOTS = [0, 0, 0, 0, 0, 0, 0, 0, 0];

/** Each level's row in effect, 1 to 20: the last row at or below it, all zeros before the first. */
function rowsByLevel(rows: readonly SlotRow[]): number[][] {
  const byLevel = new Map<number, number[]>();
  for (const row of rows) byLevel.set(row.level, row.values);
  const out: number[][] = [];
  let current: number[] = [];
  for (let level = 1; level <= MAX_LEVEL; level += 1) {
    current = byLevel.get(level) ?? current;
    out.push(current);
  }
  return out;
}

/** A row's slots by spell level 1 to 9. */
function slotsOf(row: readonly number[]): number[] {
  return NO_SLOTS.map((_, i) => row[i + 1] ?? 0);
}

/** The slots a progression gives at a class level, by spell level 1 to 9. */
function expectedSlots(progression: string, level: number): number[] {
  if (progression === 'pact') {
    const [count, slotLevel] = PACT_SLOTS[level - 1] ?? [0, 0];
    return NO_SLOTS.map((_, i) => (i === slotLevel - 1 ? count : 0));
  }
  const caster = ownCasterLevel(progression, level);
  return caster > 0 ? [...(STANDARD_SLOTS[caster - 1] ?? NO_SLOTS)] : [...NO_SLOTS];
}

/** The progressions the engine reads, the likelier first. */
const PROGRESSIONS = ['full', 'artificer', '1/2', '1/3', 'pact'] as const;
export type CasterProgression = (typeof PROGRESSIONS)[number];

/**
 * The caster progression a slot table follows, and whether it follows it at
 * every level. A table that matches none is read as the progression it
 * matches at the most levels, pact magic only for a class whose slots come
 * back on a short rest; its own rows still give its slots.
 */
export function matchProgression(
  slots: readonly number[][],
  shortRest: boolean,
): { progression: CasterProgression; exact: boolean } {
  let best: { progression: CasterProgression; matched: number } | undefined;
  for (const progression of PROGRESSIONS) {
    if (progression === 'pact' && !shortRest) continue;
    let matched = 0;
    slots.forEach((row, i) => {
      if (expectedSlots(progression, i + 1).every((n, j) => n === (row[j] ?? 0))) matched += 1;
    });
    if (matched === slots.length) return { progression, exact: true };
    if (best === undefined || matched > best.matched) best = { progression, matched };
  }
  return { progression: best?.progression ?? 'full', exact: false };
}

/** A count by level from a table's rows (`1st | 4`, `10 | 5`), carried to the next row. */
function columnByLevel(rows: readonly unknown[], column: number): number[] | undefined {
  const values = new Map<number, number>();
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const level = Number.parseInt(String(row[0] ?? ''), 10);
    const value = Number.parseInt(String(row[column] ?? '').replace(/^[^\d-]{0,3}/, ''), 10);
    if (Number.isInteger(level) && level >= 1 && level <= MAX_LEVEL && Number.isInteger(value)) {
      values.set(level, value);
    }
  }
  if (values.size < 2) return undefined;
  const out: number[] = [];
  let current = 0;
  for (let level = 1; level <= MAX_LEVEL; level += 1) {
    current = values.get(level) ?? current;
    out.push(current);
  }
  return out;
}

/** Tables anywhere in a feature's entries. */
function tablesIn(entries: readonly unknown[]): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const walk = (e: unknown) => {
    if (Array.isArray(e)) e.forEach(walk);
    else if (e !== null && typeof e === 'object') {
      const o = e as Record<string, unknown>;
      if (o.type === 'table') out.push(o);
      walk(o.entries);
      walk(o.items);
    }
  };
  walk(entries);
  return out;
}

/** The column of a table whose label matches, read by level. */
function tableColumn(entries: readonly unknown[], label: RegExp): number[] | undefined {
  for (const table of tablesIn(entries)) {
    const labels = Array.isArray(table.colLabels) ? table.colLabels.map(String) : [];
    const rows = Array.isArray(table.rows) ? table.rows : [];
    const column = labels.findIndex((l) => label.test(l));
    if (column <= 0) continue;
    const read = columnByLevel(rows, column);
    if (read !== undefined) return read;
  }
  return undefined;
}

const EXPERTISE = 'Expertise';
/** `At 10th level`, `At Bard level 9`: a paragraph of a feature that opens at a later level. */
const AT_LEVEL =
  /^At (?:(\d{1,2})(?:st|nd|rd|th) level|(?:[A-Za-z'-]{1,20} ){1,3}level (\d{1,2}))\b/;
/** `another two`, `two more`: the later level gives two more. */
const TWO_MORE = /\b(?:another two|two more|two additional)\b/i;

/**
 * The later levels an Expertise feature gives two more at, each with its
 * paragraph: "At 10th level, you can choose another two skill proficiencies
 * to gain this benefit."
 */
function laterExpertise(
  name: string,
  level: number,
  entries: readonly Entry[],
): { level: number; text: string }[] {
  if (name.toLowerCase() !== EXPERTISE.toLowerCase()) return [];
  const out: { level: number; text: string }[] = [];
  for (const e of entries) {
    if (typeof e !== 'string') continue;
    const text = e.trim();
    const m = AT_LEVEL.exec(text);
    const at = m === null ? Number.NaN : Number(m[1] ?? m[2]);
    if (at > level && at <= MAX_LEVEL && TWO_MORE.test(text)) out.push({ level: at, text });
  }
  return out;
}

/** `the mastery properties of two kinds of weapons`: how many kinds the feature starts with. */
const MASTERY_KINDS = /\bmastery properties of (one|two|three|four|five|six|\d) kinds\b/i;
/** `(2 at level 2, 3 at level 4, 4 at level 10)`: the counts by level some files give in a line. */
const MASTERY_AT = /\b(\d) at level (\d{1,2})\b/g;
/** The count the sheet assumes when a class's table gives none. */
const MASTERY_DEFAULT = 2;

/**
 * A class's Weapon Mastery column, as the 5etools class table gives one: from
 * the feature's own table (`Fighter Level | Weapon Mastery`), else its words
 * (`three kinds`, `2 at level 2, 3 at level 4, 4 at level 10`). Undefined
 * when it always gives the two the sheet assumes.
 */
function masteryColumn(
  read: readonly { name: string; level: number; entries: Entry[] }[],
): Record<string, unknown> | undefined {
  const feature = read.find((f) => /^weapon mastery$/i.test(f.name));
  if (feature === undefined) return undefined;
  let counts = tableColumn(feature.entries, /^weapon mastery$/i);
  if (counts === undefined) {
    const text = plainText(feature.entries).replace(/\s+/g, ' ');
    const kinds = MASTERY_KINDS.exec(text);
    const first = kinds === null ? undefined : countWord(kinds[1] ?? '');
    if (first === undefined) return undefined;
    const at = new Map<number, number>([[feature.level, first]]);
    for (const m of text.matchAll(MASTERY_AT)) {
      const level = Number(m[2]);
      if (level >= feature.level && level <= MAX_LEVEL) at.set(level, Number(m[1]));
    }
    counts = [];
    let current = 0;
    for (let level = 1; level <= MAX_LEVEL; level += 1) {
      current = at.get(level) ?? current;
      counts.push(current);
    }
  }
  if (counts.every((n) => n === MASTERY_DEFAULT || n === 0)) return undefined;
  return { colLabels: ['Weapon Mastery'], rows: counts.map((n) => [n]) };
}

/**
 * "equal to your Wisdom modifier + your cleric level", "your Charisma
 * modifier + half your paladin level, rounded down", "your rogue level
 * divided by 3": a 2014 prepared caster's formula, as 5etools writes it.
 */
const PREPARED =
  /equal to your (?:[\w']{1,20} )?(strength|dexterity|constitution|intelligence|wisdom|charisma|spellcasting ability) modifier ?\+ ?(half )?your [\w' ()-]{1,40}? level(?:,? divided by (\w{1,5}))?/i;

function preparedFormula(prose: string, own: string | undefined): string | undefined {
  const m = PREPARED.exec(prose);
  const word = m?.[1]?.toLowerCase();
  const ability = word === 'spellcasting ability' ? own : abilityKey(word ?? '');
  if (m === null || ability === undefined) return undefined;
  const divisor = m[2] !== undefined ? 2 : m[3] === undefined ? 1 : spellCount(m[3]);
  if (divisor === undefined) return undefined;
  return divisor === 1
    ? `<$level$> + <$${ability}_mod$>`
    : `<$level$> / ${divisor} + <$${ability}_mod$>`;
}

/**
 * "a spellbook containing six 1st-level wizard spells", "add two wizard spells
 * … to your spellbook"; 2024: "It starts with six level 1 Wizard spells", "add
 * two Wizard spells of your choice to your spell book".
 */
const SPELLBOOK_START = /(?:spellbook containing|it starts with) (\w{1,6}) (?:1st-level|level 1)/i;
const SPELLBOOK_ADD = /add (\w{1,6}) [\w ]{0,30}?spells? [^.]{0,60}?to your spell ?book/i;

function spellbook(prose: string): number[] | undefined {
  const start = SPELLBOOK_START.exec(prose);
  const add = SPELLBOOK_ADD.exec(prose);
  const first = start === null ? undefined : spellCount(start[1] ?? '');
  const each = add === null ? undefined : spellCount(add[1] ?? '');
  if (first === undefined || each === undefined) return undefined;
  return Array.from({ length: MAX_LEVEL }, (_, i) => (i === 0 ? first : each));
}

/**
 * A 2014 known caster's count in words: "You know four 1st-level spells",
 * then one more "at each level except 12th, 16th, 19th, and 20th", "at each
 * odd numbered level thereafter", or "at 2nd through 9th level, and at every
 * odd level thereafter". Counted from the first level with spell slots.
 */
const KNOW_START = /you know (\w{1,6}) 1st-level (?:[\w']{1,20} ){0,2}spells/i;
const EXCEPT = /at each level except ((?:\d{1,2}(?:st|nd|rd|th)(?:,? (?:and )?)?){1,12})/i;
const THROUGH =
  /at (\d{1,2})(?:st|nd|rd|th) through (\d{1,2})(?:st|nd|rd|th) levels?,? and at every odd level thereafter/i;
const ODD = /\b(?:each|every) odd(?:[- ]numbered)? level\b/i;

function knownFromProse(prose: string, first: number): number[] | undefined {
  const start = KNOW_START.exec(prose);
  const count = start === null ? undefined : spellCount(start[1] ?? '');
  if (count === undefined) return undefined;
  const except = EXCEPT.exec(prose);
  const through = THROUGH.exec(prose);
  let gains: (level: number) => boolean;
  if (except !== null) {
    const skipped = new Set([...(except[1] ?? '').matchAll(/\d{1,2}/g)].map((m) => Number(m[0])));
    gains = (level) => !skipped.has(level);
  } else if (through !== null) {
    const [from, to] = [Number(through[1]), Number(through[2])];
    gains = (level) => (level >= from && level <= to) || (level > to && level % 2 === 1);
  } else if (ODD.test(prose)) {
    gains = (level) => level % 2 === 1;
  } else return undefined;
  const out: number[] = [];
  let current = 0;
  for (let level = 1; level <= MAX_LEVEL; level += 1) {
    if (level === first) current = count;
    else if (level > first && gains(level)) current += 1;
    out.push(current);
  }
  return out;
}

/** How a class's spellcasting reads, in 5etools fields, and what stayed as text. */
interface Spellcasting {
  fields: Record<string, unknown>;
  reasons: string[];
}

const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'];

/** A progression in words, for the report: how the slots count with another class. */
const CASTER_WORDS: Record<CasterProgression, string> = {
  full: "a full caster's",
  artificer: "a half caster's, rounded up",
  '1/2': "a half caster's",
  '1/3': "a third caster's",
  pact: "a pact caster's",
};

/**
 * A class's spellcasting feature: `Spellcasting`, `Pact Magic`, and a third
 * party's own (`Apothecary Magic`, `Dimensioncasting`).
 */
const CASTING = /\b(?:spellcasting|pact magic)\b|casting$|\bmagic$/i;
/** "you choose which spellcasting ability you use": the class has no one ability. */
const CHOSEN_ABILITY = /\bchoose (?:which|your|the) spellcasting ability\b/i;

/**
 * Counts a spellcasting feature writes in words: a wizard's spellbook starts
 * with six. The shared {@link countWord} stops at four, which the other
 * readers rely on.
 */
const SPELL_COUNTS: Record<string, number> = {
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

function spellCount(word: string): number | undefined {
  return own(SPELL_COUNTS, word.toLowerCase()) ?? countWord(word);
}

/**
 * A class's or subclass's spellcasting: its slot rows, its ability, and the
 * counts its spellcasting feature gives. A class's rows are the ones every
 * member gets; the optional ones are a subclass's (an Eldritch Knight's), so a
 * class with only those casts nothing of its own. `known` is a `Spells Known`
 * counter's numbers, read where no table gives them.
 */
function readSpellcasting(
  slotRows: readonly SlotRow[],
  spellAbility: string | undefined,
  shortRest: boolean,
  features: readonly { name: string; entries: Entry[] }[],
  described: readonly Entry[],
  knownCounter?: readonly number[],
  preparedCounter?: readonly number[],
): Spellcasting {
  if (slotRows.length === 0) return { fields: {}, reasons: [] };
  const rows = rowsByLevel(slotRows);
  const slots = rows.map(slotsOf);
  const cantrips = rows.map((r) => r[0] ?? 0);
  const fields: Record<string, unknown> = {};
  const reasons: string[] = [];

  const ability = abilityKey(spellAbility ?? '');
  if (ability !== undefined) fields.spellcastingAbility = ability;
  else reasons.push('its spellcasting ability is kept as text');

  const hasSlots = slots.some((r) => r.some((n) => n > 0));
  // Pact magic for slots that come back on a short rest, one slot level at a
  // time (Apothecary, Drakkenheim): the sheet reads a pact caster's own table
  // where it has one, so only a table that is the warlock's goes without.
  const pactShaped = shortRest && slots.every((r) => r.filter((n) => n > 0).length <= 1);
  let ownPact = false;
  if (hasSlots) {
    let match = matchProgression(slots, shortRest);
    if (pactShaped && match.progression !== 'pact') match = { progression: 'pact', exact: false };
    if (match.progression === 'pact' && !match.exact && !pactShaped) {
      match = matchProgression(slots, false);
    }
    fields.casterProgression = match.progression;
    ownPact = match.progression === 'pact' && !match.exact;
    if (!match.exact && match.progression !== 'pact') {
      reasons.push(
        `its spell slots follow no standard table, so with another class they count as ${CASTER_WORDS[match.progression]}`,
      );
    }
    if (shortRest && match.progression !== 'pact') {
      reasons.push('its spell slots come back on a short rest, which is kept as text');
    }
  }
  if (cantrips.some((n) => n > 0)) fields.cantripProgression = cantrips;

  // What the spellcasting feature says of the spells it knows or prepares: its
  // words, and a table column, its own or one elsewhere in the class. Another
  // feature's words are not read: "a number of times equal to your Wisdom
  // modifier + your level" counts uses.
  const castingEntries = features.filter((f) => CASTING.test(f.name)).flatMap((f) => f.entries);
  const tables = [...castingEntries, ...features.flatMap((f) => f.entries), ...described];
  const prose = plainText(castingEntries);
  const first = slots.findIndex((r) => r.some((n) => n > 0)) + 1;
  // A `Spells Prepared` counter where no table gives a column of them.
  const prepared =
    tableColumn(tables, /prepared spells|spells prepared/i) ??
    (preparedCounter?.some((n) => n > 0) === true ? [...preparedCounter] : undefined);
  const known =
    tableColumn(tables, /spells known/i) ??
    (knownCounter?.some((n) => n > 0) === true ? [...knownCounter] : undefined) ??
    (first > 0 ? knownFromProse(prose, first) : undefined);
  const formula = preparedFormula(prose, ability);
  const book = spellbook(prose);
  if (prepared !== undefined) fields.preparedSpellsProgression = prepared;
  else if (formula !== undefined) fields.preparedSpells = formula;
  // A spellbook without a count prepared would read as a known caster whose
  // limit is the spells it adds each level.
  const preparing = prepared !== undefined || formula !== undefined;
  if (book !== undefined && preparing) {
    fields.spellsKnownProgressionFixed = book;
    fields.spellsKnownProgressionFixedAllowLowerLevel = true;
  } else if (known !== undefined && !preparing) {
    fields.spellsKnownProgression = known;
  }
  if (
    fields.preparedSpellsProgression === undefined &&
    fields.preparedSpells === undefined &&
    fields.spellsKnownProgression === undefined
  ) {
    reasons.push(COUNT_KEPT);
  }

  // Its own slot table, as 5etools gives one: the sheet reads its rows, so a
  // table the progression does not explain still gives the right slots. A
  // pact caster with the warlock's table goes without, and keeps the warlock's
  // Mystic Arcanum.
  const top = slots.reduce((max, r) => Math.max(max, r.findLastIndex((n) => n > 0) + 1), 0);
  if (hasSlots && (fields.casterProgression !== 'pact' || ownPact)) {
    fields.classTableGroups = [
      {
        title: 'Spell Slots per Spell Level',
        colLabels: ORDINALS.slice(0, top),
        rowsSpellProgression: slots.map((r) => r.slice(0, top)),
      },
    ];
  }
  return { fields, reasons };
}

// ---------------------------------------------------------------------------
// Subclasses
// ---------------------------------------------------------------------------

/** A choice a feature's name makes: `Martial Archetype: Champion`. */
const PICK = /^([^:]{1,60}): (.{1,120})$/;

/** A feature that is a choice, by its name as the class lists it. */
interface Choice {
  name: string;
  level: number;
  el: XmlElement;
  /** The edition its name marks (`Ember Path: Ash Guard [5.5e]`), which the name drops. */
  edition?: RulesVersion;
  /** What its name says it replaces (`replaces the Favored Enemy feature`), which the name drops. */
  replaces?: string;
}

/**
 * A name's closing "replaces the X feature" clause, which Fight Club writes in
 * the name where 5etools opens the text with it: `Favored Foe (replaces the
 * Favored Enemy feature)`, `Primal Companion (Beast Master, replaces the
 * Ranger's Companion feature)`. The name without it, and the clause.
 */
function liftReplaces(name: string): { name: string; replaces?: string } {
  const g = lastGroup(name);
  if (g === undefined) return { name };
  const lower = g.inner.toLowerCase();
  // Worded as 5etools words it, `Replaces the` or not.
  const clause = (from: number) => REPLACES + g.inner.slice(from + REPLACES.length);
  if (lower.startsWith(REPLACES)) return { name: g.base, replaces: clause(0) };
  const at = lower.indexOf(`, ${REPLACES}`);
  // Where lowercasing moved the letters (`İ`), a place in one is none in the other.
  if (at <= 0 || lower.length !== g.inner.length) return { name };
  return { name: `${g.base} (${g.inner.slice(0, at).trim()})`, replaces: clause(at + 2) };
}

const REPLACES = 'replaces the ';

/** The line a variant opens with, as 5etools has it, from the clause its name held. */
function replacesLine(replaces: string): string {
  return `This feature ${replaces}.`;
}

/** Whether a feature's text opens by naming a feature it replaces, as the engine reads a variant's. */
function opensWithReplaces(entries: readonly Entry[]): boolean {
  const first = entries.find((e): e is string => typeof e === 'string');
  if (first === undefined) return false;
  const lower = first.trimStart().toLowerCase();
  const rest = lower.startsWith('this feature ') ? lower.slice('this feature '.length) : lower;
  if (!rest.startsWith(REPLACES)) return false;
  // One feature, as the engine reads it (`feature\b`): not "X and Y features".
  const word = ' feature';
  for (let at = rest.indexOf(word, REPLACES.length + 1); at >= 0; at = rest.indexOf(word, at + 1)) {
    const next = rest.charAt(at + word.length);
    if (next === '' || !/\w/.test(next)) return true;
  }
  return false;
}

/**
 * A variant's text without the benefits its improvements hold: each block
 * whose name ends in one of their levels (`Roving (6th Level)` of Fight Club's
 * Deft Explorer, which also gives it at the 6th level), with the lines after
 * it up to the next block. 5etools' Deft Explorer holds Canny alone.
 */
function withoutLaterBenefits(entries: readonly Entry[], levels: ReadonlySet<number>): Entry[] {
  const kept: Entry[] = [];
  let dropping = false;
  for (const e of entries) {
    if (typeof e !== 'string' && typeof e.name === 'string') {
      const name = e.name.toLowerCase();
      const open = name.lastIndexOf('(');
      dropping =
        open >= 0 &&
        name.endsWith(' level)') &&
        levels.has(Number.parseInt(name.slice(open + 1), 10));
    }
    if (!dropping) kept.push(e);
  }
  return kept;
}

/** A subclass the file offers: the feature that picks it and the ones that end in its name. */
interface Pick {
  label: string;
  /** Its name as the file writes it, qualifiers and all: `Barrow Guard (TP)`. */
  written: string;
  level: number;
  el: XmlElement;
  edition?: RulesVersion;
  /** The book its `Source:` line cites, when it has one. */
  book?: string;
  features: Choice[];
}

/** A class's choices, sorted: its subclasses, and the others, its options. */
interface Split {
  picks: Pick[];
  /** The label most picks carry (`Martial Archetype`), for `subclassTitle`. */
  label?: string;
  others: Choice[];
}

/**
 * A subclass's name as a key: `Barber (HB)` whether a feature's group writes
 * `(Barber (HB) [5.5e])` or the pick `Barber (HB) [5.5e]`.
 */
function pickKey(name: string): string {
  return splitName(name).name.toLowerCase();
}

/** A subclass key without its book tags: `circle of the hive` of `circle of the hive (hb) (legacy)`. */
function bareKey(key: string): string {
  return entryName(key).name.toLowerCase();
}

/** A subclass key without any bracket it ends in: `the parasite` of `the parasite (grim hollow)`. */
function looseKey(key: string): string {
  let k = key;
  for (let g = lastGroup(k); g !== undefined; g = lastGroup(k)) k = g.base;
  return k.trim().toLowerCase();
}

/**
 * The one subclass key a name answers to once book tags are off both
 * (`Circle of the Hive (Legacy)` for `Circle of the Hive (HB) (Legacy)`), when
 * no other subclass shares its name before any bracket: `The Parasite (Legacy)`
 * is neither `The Parasite (HB)` nor `The Parasite (Grim Hollow)` for sure.
 */
function untaggedMatch(wanted: string, keys: Iterable<string>): string | undefined {
  const bare = bareKey(wanted);
  const loose = looseKey(wanted);
  const all = [...new Set(keys)];
  const same = all.filter((k) => bareKey(k) === bare);
  const near = all.filter((k) => looseKey(k) === loose);
  return same.length === 1 && near.length === 1 ? same[0] : undefined;
}

/** The last one to three words of a subclass's name: `hexblade` of `The Hexblade`. */
function tailsOf(key: string): string[] {
  const words = key.split(' ');
  return Array.from({ length: Math.min(words.length - 1, 3) }, (_, i) =>
    words.slice(-(i + 1)).join(' '),
  );
}

/**
 * A class's choices split into subclasses and options. A `Label: Name` choice
 * picks a subclass when another choice ends in `(Name)`, or in the last words
 * of it where the class has a feature named for the label (`Blood Hunter
 * Order: Order of the Ghostslayer` beside `Rite of the Dawn (Ghostslayer)`),
 * and so does every choice of a label more than half of whose choices do (a
 * subclass whose features name it some other way). Two picks of one name are
 * two subclasses when their `Source:` lines cite two books, and a feature goes
 * to the one whose book it cites. A choice ends in a subclass's name as
 * written, or in the last words of it no other subclass shares. The rest are
 * options: a fighting style, a totem spirit.
 */
function splitChoices(
  choices: readonly Choice[],
  named: ReadonlySet<string>,
  bookOf: (el: XmlElement) => string | undefined,
): Split {
  const groups = new Set<string>();
  for (const c of choices) {
    const g = lastGroup(c.name);
    if (g !== undefined) groups.add(pickKey(g.inner));
  }
  // `Wizard Subclass: (Legacy)` names nothing.
  const candidates = choices.flatMap((c) => {
    const m = PICK.exec(c.name);
    const written = (m?.[2] ?? '').trim();
    return m === null || written.startsWith('(')
      ? []
      : [{ c, label: (m[1] ?? '').trim(), written, key: pickKey(written) }];
  });
  // A label is a subclass's when most of its choices name one: a fighting
  // style may share its name with a subclass (`Melee Marksman (HB)` and
  // `Legendary Marksman (Marksman (HB))`).
  const tally = new Map<string, { all: number; named: number }>();
  for (const p of candidates) {
    const label = p.label.toLowerCase();
    const t = tally.get(label) ?? { all: 0, named: 0 };
    t.all += 1;
    if (
      groups.has(p.key) ||
      (named.has(label) && tailsOf(p.key).some((tail) => groups.has(tail)))
    ) {
      t.named += 1;
    }
    tally.set(label, t);
  }
  const labels = new Set(
    [...tally]
      .filter(([, t]) => t.named * 2 > t.all && t.named >= Math.min(2, t.all))
      .map(([l]) => l),
  );
  // By name, and by book among picks of one name; a pick that cites no book
  // is a repeat of any other of its name.
  const picks = new Map<string, Pick[]>();
  // Each name's picks by the book they cite, null once one cites none.
  const byBook = new Map<string, Map<string, Pick> | null>();
  const pickEls = new Set<XmlElement>();
  for (const p of candidates) {
    if (!labels.has(p.label.toLowerCase())) continue;
    pickEls.add(p.c.el);
    const book = bookOf(p.c.el);
    const books = byBook.get(p.key);
    if (books === null || (books !== undefined && (book === undefined || books.has(book)))) {
      continue;
    }
    const pick: Pick = {
      label: p.label,
      written: p.written,
      level: p.c.level,
      el: p.c.el,
      ...(p.c.edition !== undefined && { edition: p.c.edition }),
      ...(book !== undefined && { book }),
      features: [],
    };
    const same = picks.get(p.key);
    if (same === undefined) picks.set(p.key, [pick]);
    else same.push(pick);
    byBook.set(p.key, book === undefined ? null : (books ?? new Map()).set(book, pick));
  }
  // The last words of a subclass's name, when no other's end so.
  const tails = new Map<string, string | null>();
  for (const key of picks.keys()) {
    for (const tail of tailsOf(key)) {
      if (!picks.has(tail)) tails.set(tail, tails.has(tail) ? null : key);
    }
  }
  const others: Choice[] = [];
  // Those that name a subclass only without its book tags come after its own,
  // so a copy of one of its features (`Oath Spells (Oath of the Yojimbo)`)
  // gives way to the one it has.
  const untagged: { c: Choice; pick: Pick; g: { base: string } }[] = [];
  for (const c of choices) {
    if (pickEls.has(c.el)) continue;
    const g = lastGroup(c.name);
    const key = g === undefined ? undefined : pickKey(g.inner);
    const tagless =
      key === undefined || picks.has(key) || tails.get(key) !== undefined
        ? undefined
        : untaggedMatch(key, picks.keys());
    if (g !== undefined && tagless !== undefined) {
      const pick = picks.get(tagless)?.[0];
      if (pick !== undefined) {
        untagged.push({ c, pick, g });
        continue;
      }
    }
    const found = key === undefined || picks.has(key) ? key : (tails.get(key) ?? undefined);
    const same = found === undefined ? undefined : picks.get(found);
    // Of two of one name, the one whose book the feature cites, else the first.
    const book = same !== undefined && same.length > 1 ? bookOf(c.el) : undefined;
    const pick =
      (book === undefined || found === undefined ? undefined : byBook.get(found)?.get(book)) ??
      same?.[0];
    if (g === undefined || pick === undefined) others.push(c);
    else {
      pick.features.push({
        name: g.base,
        level: c.level,
        el: c.el,
        ...(c.replaces !== undefined && { replaces: c.replaces }),
      });
    }
  }
  for (const { c, pick, g } of untagged) {
    pick.features.push({
      name: g.base,
      level: c.level,
      el: c.el,
      ...(c.replaces !== undefined && { replaces: c.replaces }),
    });
  }
  // A pick of a name another pick shares, whose features all went to the
  // other (they cite its book, or none), is a repeat of it, not a subclass of
  // its own (the Knowledge Domain a second book reprints with only its flavour).
  const kept = [...picks.values()].flatMap((same) =>
    same.length > 1 && same.some((p) => p.features.length > 0)
      ? same.filter((p) => p.features.length > 0)
      : same,
  );
  const labelCounts = new Map<string, number>();
  for (const p of kept) labelCounts.set(p.label, (labelCounts.get(p.label) ?? 0) + 1);
  let label: string | undefined;
  for (const [l, n] of labelCounts) {
    if (label === undefined || n > (labelCounts.get(label) ?? 0)) label = l;
  }
  return { picks: kept, label, others };
}

/**
 * The class's fixed features that are a subclass's: a file may leave
 * `optional="YES"` off one (`Channel Divinity: Fury of the Tides (Oath of the
 * Open Sea)`), which would give it to every member of the class. Only a name
 * that ends in a subclass's own, as written, moves (`Brutal Critical (1 die)`
 * names none); of two subclasses of that name, it goes to the one whose book
 * it cites, else the first. Each is added to its subclass's features, and
 * returned for the class to leave out.
 */
function toSubclasses(
  features: readonly Fc5Part[],
  elOf: ReadonlyMap<Fc5Part, XmlElement>,
  picks: readonly Pick[],
  bookOf: (el: XmlElement) => string | undefined,
): Set<Fc5Part> {
  // Each name's picks, and by the book each cites.
  const byKey = new Map<string, { first: Pick; byBook: Map<string, Pick> }>();
  for (const p of picks) {
    const key = pickKey(p.written);
    const same = byKey.get(key) ?? { first: p, byBook: new Map<string, Pick>() };
    if (p.book !== undefined && !same.byBook.has(p.book)) same.byBook.set(p.book, p);
    byKey.set(key, same);
  }
  // What each pick has, by name and level: one the file also lists as an
  // option of the subclass is not added again (two of a label at a level
  // would read as a list of options).
  const has = new Map<Pick, Set<string>>();
  const hasOf = (pick: Pick) => {
    let keys = has.get(pick);
    if (keys === undefined) {
      keys = new Set(pick.features.map((f) => `${f.name.toLowerCase()}|${f.level}`));
      has.set(pick, keys);
    }
    return keys;
  };
  const moved = new Set<Fc5Part>();
  for (const part of features) {
    const el = elOf.get(part);
    const g = lastGroup(String(part.entity.name));
    const same = g === undefined ? undefined : byKey.get(pickKey(g.inner));
    if (el === undefined || g === undefined || same === undefined) continue;
    const book = same.byBook.size > 1 ? bookOf(el) : undefined;
    const pick = (book === undefined ? undefined : same.byBook.get(book)) ?? same.first;
    const level = Number(part.entity.level);
    const keys = hasOf(pick);
    const key = `${g.base.toLowerCase()}|${level}`;
    if (!keys.has(key)) {
      keys.add(key);
      pick.features.push({ name: g.base, level, el });
    }
    moved.add(part);
  }
  return moved;
}

/** Keep the items `keep` is true of, in place, in one pass. */
function keepOnly<T>(list: T[], keep: (item: T) => boolean): void {
  let at = 0;
  for (const item of list) {
    if (keep(item)) {
      list[at] = item;
      at += 1;
    }
  }
  list.length = at;
}

/** What a subclass is built from, beside its pick: the class's own parts it shares. */
interface SubclassFrom {
  ctx: Fc5Context;
  /** The class's place, for a subclass that cites no book. */
  placement: Placement;
  /** The edition the class's name marks. */
  edition: RulesVersion | undefined;
  /** The class's optional slot rows, a subclass caster's. */
  castingRows: readonly SlotRow[];
  spellAbility: string | undefined;
  /** Whether the class's slots come back on a short rest (`<slotsReset>S`). */
  shortRest: boolean;
  /** Each subclass's counters, by its pick. */
  counters: ReadonlyMap<Pick, readonly FileCounter[]>;
  /**
   * The class's `Spells Known` counter, when the class casts nothing with
   * slots of its own: the Fighter's is the Eldritch Knight's.
   */
  spellsKnown?: number[];
  /** The class's `casterProgression` (`full`, `1/2`, `artificer`...), for spell-level tables. */
  casterProgression?: string;
  /** The class's fixed features: a list they name is the class's, not a subclass's. */
  classFixed?: readonly { name: string; level: number; entries: Entry[] }[];
}

/**
 * A subclass's spellcasting feature: one named for it, or a third party's own
 * (`Heretic Magic`) that says what its spellcasting ability is. One that only
 * ends in `Magic` (`Drain Magic`, `Black Magic`) is not: the class's optional
 * slot rows are another subclass's.
 */
function castsSpells(f: { name: string; entries: Entry[] }): boolean {
  return (
    /\b(?:spellcasting|pact magic)\b/i.test(f.name) ||
    (CASTING.test(f.name) && /\bspellcasting ability\b/i.test(plainText(f.entries)))
  );
}

/**
 * The class's place for a subclass whose name marks the other edition: the
 * same book, but not the book's own entry, which is in the book's edition.
 */
function inEdition(placement: Placement, edition: RulesVersion): Placement {
  const { officialBook: _, ...rest } = placement;
  return { ...rest, edition };
}

/**
 * Choices a subclass gains all of, though they share a label and a level: a
 * subclass grants every Channel Divinity it lists (the Oath of Devotion's
 * Sacred Weapon and Turn the Unholy), as it does a Channel Duplicity or a
 * Channel Arcana.
 */
const GAINED_TOGETHER = /^channel\b/;

/** A subclass feature's ref: `Name|Class|ClassSource|Subclass|SubclassSource|Level`, and its own source when another. */
function subclassFeatureRef(
  name: string,
  bound: ClassBinding,
  shortName: string,
  subclassSource: string,
  level: number,
  source: string,
): string {
  const ref = `${name}|${bound.className}|${bound.classSource}|${shortName}|${subclassSource}|${level}`;
  return source === subclassSource ? ref : `${ref}|${source}`;
}

/** Up to four names, and how many more. */
function listed(names: readonly string[]): string {
  const more = names.length > 4 ? `, and ${names.length - 4} more` : '';
  return `${names.slice(0, 4).join(', ')}${more}`;
}

/** The reason for features' `<modifier>` tags whose meaning is not plain (`Name: tag`). */
function modifiersKept(kept: readonly string[]): string {
  return `its features' modifiers whose meaning is not plain (${listed(kept)}) are kept as text`;
}

function tagsKept(kept: readonly string[]): string {
  return `its features' proficiency tags it cannot read (${listed(kept)}) are kept as text`;
}

const COUNT_KEPT = 'how many spells it knows or prepares is kept as text';

/**
 * A printing of an official class or subclass prepares and knows what the
 * official one does, its own count, so its text keeping the count is no loss.
 */
function withoutPrintingNoise(reasons: readonly string[], printing: boolean): string[] {
  return printing ? reasons.filter((r) => r !== COUNT_KEPT) : [...reasons];
}

/** A class's counters, by whose they are. */
interface CounterOwners {
  /** The class's own. */
  own: FileCounter[];
  /** Each subclass's, by its pick. */
  byPick: Map<Pick, FileCounter[]>;
  /** The names of those for a subclass the class does not have. */
  elsewhere: string[];
}

/**
 * Whose each counter is: the subclass its `<subclass>` names (as written, as
 * converted, or by the last words of its name no other subclass shares, as
 * `Ghostslayer` names the Order of the Ghostslayer), else the class's. A
 * class counter named for no feature of the class's but for one only one
 * subclass has is that subclass's: some files leave `<subclass>` out.
 */
function counterOwners(
  counters: ReadonlyMap<string, ReadonlyMap<string, FileCounter>>,
  picks: readonly Pick[],
  classFeatures: ReadonlySet<string>,
): CounterOwners {
  // Picks by each name they answer to; two picks of one name from two books share it.
  const byKey = new Map<string, Pick[]>();
  for (const p of picks) {
    for (const k of new Set([
      pickKey(p.written),
      refName(entryName(p.written).name).toLowerCase(),
    ])) {
      byKey.set(k, [...(byKey.get(k) ?? []), p]);
    }
  }
  const tails = new Map<string, Pick[] | null>();
  for (const p of picks) {
    const key = pickKey(p.written);
    for (const tail of tailsOf(key)) {
      if (byKey.has(tail)) continue;
      const seen = tails.get(tail);
      tails.set(
        tail,
        seen === undefined ? (byKey.get(key) ?? null) : seen === byKey.get(key) ? seen : null,
      );
    }
  }
  // Each subclass feature's name, by the picks of one name that have it.
  const featureOwners = new Map<string, Pick[] | null>();
  for (const p of picks) {
    const same = byKey.get(pickKey(p.written)) ?? null;
    for (const f of p.features) {
      const n = f.name.toLowerCase();
      const seen = featureOwners.get(n);
      featureOwners.set(n, seen === undefined || seen === same ? same : null);
    }
  }

  const byPick = new Map<Pick, Map<string, FileCounter>>();
  const give = (owners: readonly Pick[], c: FileCounter) => {
    for (const p of owners) {
      const named = byPick.get(p) ?? new Map<string, FileCounter>();
      const had = named.get(c.name.toLowerCase());
      named.set(c.name.toLowerCase(), {
        name: had?.name ?? c.name,
        rows: [...(had?.rows ?? []), ...c.rows],
      });
      byPick.set(p, named);
    }
  };
  const own: FileCounter[] = [];
  const elsewhere: string[] = [];
  for (const [of, named] of counters) {
    if (of === '') {
      for (const c of named.values()) {
        const owners = classFeatures.has(c.name.toLowerCase())
          ? undefined
          : featureOwners.get(c.name.toLowerCase());
        if (owners === undefined || owners === null) own.push(c);
        else give(owners, c);
      }
      continue;
    }
    // A tail two subclasses share (null) is neither's; only a name no tail
    // has may match without its book's tag.
    const tail = byKey.has(of) ? undefined : tails.get(of);
    const untagged =
      byKey.has(of) || tail !== undefined
        ? undefined
        : untaggedMatch(
            of,
            picks.map((p) => pickKey(p.written)),
          );
    const owners =
      byKey.get(of) ??
      (tail !== undefined ? tail : untagged === undefined ? undefined : byKey.get(untagged));
    if (owners === undefined || owners === null) {
      elsewhere.push(...[...named.values()].map((c) => c.name));
    } else for (const c of named.values()) give(owners, c);
  }
  return {
    own,
    byPick: new Map([...byPick].map(([p, named]) => [p, [...named.values()]])),
    elsewhere: [...new Set(elsewhere)],
  };
}

/**
 * Move to a subclass the class-level options whose label names it, or names a
 * feature only it has and the class has not: some files list a subclass's
 * choices without its name (`Totem Spirit: Bear` beside the Totem Warrior's
 * `Totem Spirit (Path of the Totem Warrior)`, `Circle of the Land: Arctic`).
 * The rest are the class's.
 */
function moveToSubclass(
  others: readonly Choice[],
  picks: readonly Pick[],
  classFeatures: ReadonlySet<string>,
): Choice[] {
  // Each name a label could give, by the picks (of one name) it is theirs; null for two.
  const owners = new Map<string, Pick[] | null>();
  const claim = (key: string, same: Pick[]) => {
    const had = owners.get(key);
    owners.set(key, had === undefined || had === same ? same : null);
  };
  const byName = new Map<string, Pick[]>();
  for (const p of picks) {
    const key = pickKey(p.written);
    byName.set(key, [...(byName.get(key) ?? []), p]);
  }
  for (const [key, same] of byName) {
    claim(key, same);
    for (const p of same) for (const f of p.features) claim(f.name.toLowerCase(), same);
  }
  const kept: Choice[] = [];
  for (const c of others) {
    const label = (PICK.exec(c.name)?.[1] ?? '').trim().toLowerCase();
    const same = label === '' || classFeatures.has(label) ? undefined : owners.get(label);
    if (same === undefined || same === null) kept.push(c);
    else for (const p of same) p.features.push({ name: c.name, level: c.level, el: c.el });
  }
  return kept;
}

/**
 * A class's or subclass's counters beside its options: one named for an
 * option counts that option's uses (unless it prints an official entry, whose
 * own count), one a count of picks was read from is not a pool, and one named
 * for an optional feature that is no list's option is not either. The rest are
 * its own.
 */
function optionCounters(
  counters: readonly FileCounter[],
  options: HostOptions,
  printing: boolean,
): { own: FileCounter[]; reasons: string[] } {
  const byName = new Map(options.parts.map((p) => [String(p.entity.name).toLowerCase(), p]));
  const restNames = new Set(
    options.rest.flatMap((c) => [
      c.name.toLowerCase(),
      entryName(PICK.exec(c.name)?.[2] ?? c.name).name.toLowerCase(),
    ]),
  );
  const own: FileCounter[] = [];
  const forOption = new Map<OptionPart, FileCounter[]>();
  const unconverted: string[] = [];
  for (const c of counters) {
    const key = c.name.toLowerCase();
    if (options.countersRead.has(key)) continue;
    const option = byName.get(key);
    if (option !== undefined) forOption.set(option, [...(forOption.get(option) ?? []), c]);
    else if (restNames.has(key)) unconverted.push(c.name);
    else own.push(c);
  }
  const reasons: string[] = [];
  if (!printing) {
    for (const [option, named] of forOption) {
      const pools = counterPools(named);
      if (pools.castGuidance !== undefined) option.entity.castGuidance = pools.castGuidance;
      reasons.push(...pools.reasons);
    }
  }
  if (unconverted.length > 0) {
    reasons.push(
      `its counters for optional features it does not convert (${listed(unconverted)}) are not converted`,
    );
  }
  return { own, reasons };
}

/** What a class's or subclass's options leave out. */
/**
 * "At 6th level, you gain a feature from your Primal Path": a choice that only
 * says the subclass gives a feature at its level (`Path Feature`, `Divine
 * Domain Feature`), which the subclass's own features are.
 */
const PLACEHOLDER =
  /^(?:also )?(?:at|starting at|beginning at|when you reach) (?:\d{1,2}(?:st|nd|rd|th) level|level \d{1,2}),? you gain (?:a|another|an additional) (?:[a-z]+ )?feature (?:granted )?(?:to you )?(?:by|from) your [^.]{1,80}\.?$/i;

/** Whether a choice is only a subclass's feature named for its level ({@link PLACEHOLDER}). */
function isPlaceholder(c: { name: string; el: XmlElement }): boolean {
  if (!/ feature$/i.test(c.name)) return false;
  const lines = readText(childTexts(c.el, 'text'))
    .entries.map((e) => (typeof e === 'string' ? e.trim() : undefined))
    .filter((e) => e !== '');
  return lines.length === 1 && typeof lines[0] === 'string' && PLACEHOLDER.test(lines[0]);
}

function optionsReasons(options: HostOptions): string[] {
  const reasons: string[] = [];
  const rest = options.rest.filter((c) => !isPlaceholder(c));
  if (rest.length > 0) {
    const names = [...new Set(rest.map((c) => c.name))];
    reasons.push(
      `its optional features that are no list's options (${listed(names)}) are not converted`,
    );
  }
  if (options.spellsKept.length > 0) {
    const names = [...new Set(options.spellsKept)];
    reasons.push(`its options' tables of spells (${listed(names)}) are kept as text`);
  }
  if (options.countedFromText.length > 0) {
    const names = [...new Set(options.countedFromText)];
    reasons.push(
      `its picks from ${listed(names)} are counted from its features' text; check them on a sheet`,
    );
  }
  return reasons;
}

/** No pools: what a printing of an official class or subclass has, since its own mechanics count. */
/**
 * A class's or subclass's counters as pools; a printing of an official one
 * takes none, as its own count, but keeps its spells known, which is
 * spellcasting the printing does not bring.
 */
function poolsOf(counters: readonly FileCounter[], printing: boolean): CounterPools {
  const read = counterPools(counters);
  if (!printing) return read;
  return {
    pools: new Set(),
    reasons: [],
    ...(read.spellsKnown !== undefined && { spellsKnown: read.spellsKnown }),
    ...(read.spellsPrepared !== undefined && { spellsPrepared: read.spellsPrepared }),
  };
}

/**
 * One subclass, on the class it is bound to. Its pick's text opens it as a
 * feature of its name at the level it is picked, as 5etools has a subclass's
 * first feature. Its own choices (`Fighting Style: Dueling (College of
 * Swords)` beside `Fighting Style: Two-Weapon Fighting (College of Swords)`,
 * two of one label at one level) are options, not features.
 */
function convertSubclass(pick: Pick, from: SubclassFrom, bound: ClassBinding): Fc5Converted {
  const named = entryName(pick.written);
  const name = refName(named.name);
  const edition = named.edition ?? pick.edition ?? from.edition;
  const pickText = readText(childTexts(pick.el, 'text'));
  const sourceLine =
    pickText.sourceLine ??
    pick.features
      .map((f) => readText(childTexts(f.el, 'text')).sourceLine)
      .find((l) => l !== undefined);
  const placement =
    sourceLine !== undefined
      ? from.ctx.place(sourceLine, edition)
      : edition === undefined
        ? from.placement
        : edition === from.placement.edition
          ? { ...from.placement, editionStated: true }
          : inEdition(from.placement, edition);
  const subclassSource = placement.source.json;
  const reasons: string[] = [];

  const sub: Record<string, unknown> = { name, shortName: name };
  placeEntity(sub, placement);
  sub.className = bound.className;
  sub.classSource = bound.classSource;

  const optionKeys = new Map<string, number>();
  for (const f of pick.features) {
    const m = PICK.exec(f.name);
    if (m !== null) {
      const key = `${(m[1] ?? '').toLowerCase()}|${f.level}`;
      optionKeys.set(key, (optionKeys.get(key) ?? 0) + 1);
    }
  }
  const isOption = (f: Choice) => {
    const m = PICK.exec(f.name);
    const label = (m?.[1] ?? '').toLowerCase();
    // Unless its name still names a group to choose by (Theurgy's `Channel
    // Arcana: Guided Strike (War Domain)`, one per domain).
    const together = GAINED_TOGETHER.test(label) && lastGroup(m?.[2] ?? '') === undefined;
    return m !== null && !together && (optionKeys.get(`${label}|${f.level}`) ?? 0) > 1;
  };

  const parts: Fc5Part[] = [];
  const read: { name: string; entries: Entry[] }[] = [];
  const seen = new Set<string>();
  const keptModifiers: string[] = [];
  const keptTags: string[] = [];
  /**
   * Adds a feature; a variant is no part of the subclass as printed, so nothing
   * reads it. A homebrew subclass's feature takes its `<modifier>` and
   * proficiency tags (`el`).
   */
  const add = (
    fname: string,
    level: number,
    text: { entries: Entry[]; sourceLine?: string },
    variant = false,
    el?: XmlElement,
  ) => {
    const key = `${fname.toLowerCase()}|${level}`;
    if (seen.has(key)) return;
    seen.add(key);
    const where =
      text.sourceLine === undefined ? placement : from.ctx.place(text.sourceLine, edition);
    if (!variant) read.push({ name: fname, entries: text.entries });
    const entity: Record<string, unknown> = { name: fname };
    placeEntity(entity, where);
    entity.className = bound.className;
    entity.classSource = bound.classSource;
    entity.subclassShortName = name;
    entity.subclassSource = subclassSource;
    entity.level = level;
    if (variant) entity.isClassFeatureVariant = true;
    const entries: Entry[] = [...text.entries];
    const citation = citationEntry(where);
    if (citation !== undefined) entries.push(citation);
    entity.entries = entries;
    if (el !== undefined && !variant) {
      const prose = plainText(text.entries);
      for (const raw of applyFeatureModifiers(entity, el, prose)) {
        keptModifiers.push(`${fname}: ${raw}`);
      }
      for (const raw of applyFeatureTags(entity, el, prose)) keptTags.push(`${fname}: ${raw}`);
    }
    parts.push({ kind: 'subclassFeature', entity, placement: where });
  };
  // A printing of an official subclass (the free rules text's too) has its
  // tags from its own data: its curated rows, found by its name, give them.
  const subPrinting = printingRef('subclass', sub, placement);
  const pickEl = subPrinting === undefined ? pick.el : undefined;
  add(name, pick.level, { entries: pickText.entries }, false, pickEl);
  // A printing of an official subclass: a feature another official book gives
  // in place of one of its own (Tasha's Primal Companion for the Beast
  // Master's Ranger's Companion) is a variant, as 5etools has it.
  const subBook = subPrinting?.slice(subPrinting.lastIndexOf('|') + 1);
  const choices: Choice[] = [];
  const fixed: { name: string; level: number; entries: Entry[] }[] = [];
  const features = [...pick.features].sort((a, b) => a.level - b.level);
  for (const f of features) {
    if (isOption(f)) {
      choices.push(f);
      continue;
    }
    // A repeat of one it has at that level (the file's `Oath Spells (Oath of
    // the Yojimbo)` beside the subclass's own) is given once.
    if (seen.has(`${refName(f.name).toLowerCase()}|${f.level}`)) continue;
    const text = readText(childTexts(f.el, 'text'));
    // The clause its name held opens its text, as 5etools has it.
    const opened =
      f.replaces === undefined
        ? text
        : { ...text, entries: [replacesLine(f.replaces), ...text.entries] };
    const book =
      subBook === undefined || text.sourceLine === undefined
        ? undefined
        : from.ctx.place(text.sourceLine, edition).officialBook;
    if (book !== undefined && book !== subBook && opensWithReplaces(opened.entries)) {
      add(refName(f.name), f.level, opened, true);
      continue;
    }
    fixed.push({ name: refName(f.name), level: f.level, entries: text.entries });
    add(refName(f.name), f.level, opened, false, subPrinting === undefined ? f.el : undefined);
  }
  if (keptModifiers.length > 0) reasons.push(modifiersKept(keptModifiers));
  if (keptTags.length > 0) reasons.push(tagsKept(keptTags));
  parts.sort((a, b) => Number(a.entity.level) - Number(b.entity.level));
  // The spells its features give: a domain's, oath's or circle's table, a
  // patron's expanded list, a spell or cantrip one names.
  const spells = readFeatureSpells(
    parts
      .filter((p) => p.entity.isClassFeatureVariant !== true)
      .map((p) => ({ level: Number(p.entity.level), entries: p.entity.entries as Entry[] })),
    { tables: true, index: from.ctx.spells, progression: from.casterProgression },
  );
  if (spells.blocks !== undefined) sub.additionalSpells = spells.blocks;
  if (spells.unread) reasons.push(spellsKept(spells.blocks !== undefined));
  sub.subclassFeatures = parts.map((p) =>
    subclassFeatureRef(
      String(p.entity.name),
      bound,
      name,
      subclassSource,
      Number(p.entity.level),
      String(p.entity.source),
    ),
  );

  // Its options, offered by the subclass.
  const counters = from.counters.get(pick) ?? [];
  const options = convertOptions(choices, {
    owner: `${bound.className} (${name})`,
    className: bound.className,
    ctx: from.ctx,
    placement,
    edition,
    fixed,
    ...(from.classFixed !== undefined && { classFixed: from.classFixed }),
    counters: new Map(counters.map((c) => [c.name.toLowerCase(), c])),
  });
  if (options.progression.length > 0) sub.optionalfeatureProgression = options.progression;

  // Its counters as pools, unless it prints an official subclass, whose own count.
  const printing = subPrinting !== undefined;
  const byOption = optionCounters(counters, options, printing);
  const pools = poolsOf(byOption.own, printing);
  if (pools.castGuidance !== undefined) sub.castGuidance = pools.castGuidance;
  for (const p of parts) {
    if (pools.pools.has(String(p.entity.name).toLowerCase())) dropOwnUses(p.entity);
  }

  // A subclass caster (the Eldritch Knight) casts by the class's optional rows.
  if (from.castingRows.length > 0 && read.some(castsSpells)) {
    const casting = readSpellcasting(
      from.castingRows,
      from.spellAbility,
      from.shortRest,
      read,
      [],
      pools.spellsKnown ?? from.spellsKnown,
      pools.spellsPrepared,
    );
    const { classTableGroups, ...fields } = casting.fields;
    Object.assign(sub, fields);
    if (classTableGroups !== undefined) sub.subclassTableGroups = classTableGroups;
    reasons.push(...withoutPrintingNoise(casting.reasons, printing));
  }
  reasons.push(...optionsReasons(options));
  reasons.push(...pools.reasons, ...byOption.reasons);

  return {
    kind: 'subclass',
    name,
    edition: placement.edition,
    entity: sub,
    placement,
    reasons,
    parts,
    ...(options.parts.length > 0 && { options: options.parts }),
  };
}

/** What a `<class>` with no hit die adds: see {@link convertClassAdditions}. */
export interface ClassAdditions {
  name: string;
  edition: RulesVersion;
  subclasses: SubclassBinder;
  /** What it holds besides its subclasses, which is not converted. */
  reasons: string[];
}

/**
 * A `<class>` with no hit die adds to a class of its name, as a file of
 * subclasses for an official class does: its subclasses, every feature read as
 * a choice. Undefined when it has none.
 */
export function convertClassAdditions(
  el: XmlElement,
  ctx: Fc5Context,
): ClassAdditions | { skip: string } | undefined {
  const identity = classIdentity(el, ctx);
  if (identity === undefined) return { skip: 'it has no name' };
  const levels = readLevels(el);
  const choices: Choice[] = levels.features.flatMap((f) => choiceOf(f.el, f.level));
  const split = splitChoices(choices, new Set(choices.map((c) => c.name.toLowerCase())), (pickEl) =>
    bookOf(pickEl, ctx, identity.edition),
  );
  const { picks } = split;
  if (picks.length === 0) return undefined;
  // Options a label names one subclass for are that subclass's, as on a whole class.
  const others = moveToSubclass(split.others, picks, new Set());
  const reasons: string[] = [];
  const onlySubclasses = 'it adds to a class of that name, and only its subclasses convert';
  if (others.length > 0) {
    const names = [...new Set(others.map((c) => c.name))];
    reasons.push(
      `its features in no subclass (${listed(names)}) are not converted: ${onlySubclasses}`,
    );
  }
  const owners = counterOwners(
    levels.counters,
    picks,
    new Set(others.map((c) => c.name.toLowerCase())),
  );
  // Its `Spells Known` is its subclass casters'; its other counters are not converted.
  const spellsKnown = counterPools(owners.own.filter(isSpellsKnown)).spellsKnown;
  const ownNames = owners.own
    .filter((c) => spellsKnown === undefined || !isSpellsKnown(c))
    .map((c) => c.name);
  if (ownNames.length > 0) {
    reasons.push(`its own counters (${listed(ownNames)}) are not converted: ${onlySubclasses}`);
  }
  if (owners.elsewhere.length > 0) reasons.push(elsewhereReason(owners.elsewhere));
  // Every feature is a choice, so the class cites its book in its first pick.
  const pickLine = picks
    .map((p) => readText(childTexts(p.el, 'text')).sourceLine)
    .find((l) => l !== undefined);
  const placement =
    classSourceLine(el) === undefined && pickLine !== undefined
      ? ctx.place(pickLine, identity.edition)
      : identity.placement;
  const from: SubclassFrom = {
    ctx,
    placement,
    edition: identity.edition,
    castingRows: levels.slots,
    spellAbility: childText(el, 'spellability'),
    shortRest: /^s$/i.test(childText(el, 'slotsreset') ?? ''),
    counters: owners.byPick,
    ...(spellsKnown !== undefined && { spellsKnown }),
  };
  return {
    name: identity.name,
    edition: placement.edition,
    subclasses: (bound) => picks.map((p) => convertSubclass(p, from, bound)),
    reasons,
  };
}

/** A feature as a choice, by the name the class lists it under, with the edition that name marks. */
function choiceOf(el: XmlElement, level: number): Choice[] {
  const raw = childText(el, 'name') ?? '';
  const { name, replaces } = liftReplaces(featureName(raw));
  const edition = splitName(raw).edition;
  return name === ''
    ? []
    : [
        {
          name,
          level,
          el,
          ...(edition !== undefined && { edition }),
          ...(replaces !== undefined && { replaces }),
        },
      ];
}

/** The book a feature's `Source:` line cites, as its homebrew source. */
function bookOf(el: XmlElement, ctx: Fc5Context, edition: RulesVersion | undefined) {
  const line = readText(childTexts(el, 'text')).sourceLine;
  return line === undefined ? undefined : ctx.place(line, edition).source.json;
}

/** The reason for counters named for a subclass the class does not have. */
function elsewhereReason(names: readonly string[]): string {
  return `its counters for a subclass it does not have (${listed(names)}) are not converted`;
}

// ---------------------------------------------------------------------------
// The class
// ---------------------------------------------------------------------------

/**
 * The names of a printing of an official class's fixed features that are
 * another official book's optional features, lowercased. Fight Club lists
 * Tasha's optional class features (`Primal Knowledge`, `Harness Divine Power`)
 * as the class's own, and only their `Source:` line tells them apart, so each
 * becomes a class feature variant, as 5etools has it, which a character takes
 * only under the optional class features rule. A name the class's own book
 * cites too is the class's, and so is an Ability Score Improvement. So is a
 * feature named `Additional ... Spells` (Tasha's `Additional <Class> Spells`):
 * nothing reads its spells, so as a variant it would be a pick that gives
 * nothing, and it stays text. One that ends in a subclass's name (`Aura of
 * Alacrity (Oath of Glory)`) is that subclass's, and neither. None are when as
 * many of the class's names as not would be: the class's book is then the
 * other one (it is read from the first feature where the description names
 * none), and `trusted` is false.
 */
function otherBookNames(
  features: readonly { el: XmlElement; optional: boolean }[],
  classBook: string | undefined,
  ctx: Fc5Context,
  edition: RulesVersion | undefined,
): { names: ReadonlySet<string>; trusted: boolean } {
  const marked = new Set<string>();
  if (classBook === undefined) return { names: marked, trusted: false };
  // The names the choices could pick a subclass by (`Sacred Oath: Oath of Glory`).
  const pickNames = new Set<string>();
  for (const f of features) {
    if (!f.optional) continue;
    const written = PICK.exec(featureName(childText(f.el, 'name') ?? ''))?.[2];
    if (written !== undefined) pickNames.add(pickKey(written.trim()));
  }
  const own = new Set<string>();
  for (const f of features) {
    if (f.optional) continue;
    const raw = featureName(childText(f.el, 'name') ?? '');
    const name = raw.toLowerCase();
    if (name === '' || name === ASI_NAME.toLowerCase()) continue;
    if (name.startsWith('additional ') && name.endsWith(' spells')) continue;
    const group = lastGroup(raw);
    if (group !== undefined && pickNames.has(pickKey(group.inner))) continue;
    const line = readText(childTexts(f.el, 'text')).sourceLine;
    const book = line === undefined ? undefined : ctx.place(line, edition).officialBook;
    (book !== undefined && book !== classBook ? marked : own).add(name);
  }
  for (const name of own) marked.delete(name);
  const trusted = marked.size < own.size;
  return { names: trusted ? marked : new Set(), trusted };
}

/**
 * A printing's optional features that another official book's variants are:
 * the ones Fight Club stores as choices where 5etools has class features
 * (Tasha's `Favored Foe (replaces the Favored Enemy feature)`, the 5e
 * compendium's `Cantrip Versatility`). Each becomes a class feature variant
 * named as 5etools names it, opening with the line its name held, so the
 * engine pairs it with the feature it replaces. A later `X Feature` of a
 * variant `X` is its improvement (`Deft Explorer Improvement`, taken with
 * Deft Explorer), at each level; any other repeat is given once, at its first
 * level (Fight Club's repeats differ by typos). Only when the class's book is
 * sure (`trusted`), and never a choice that names a list (`Label: Name`) or a
 * group, which is an option or a subclass's.
 */
function optionalVariants(
  choices: readonly Choice[],
  classBook: string | undefined,
  trusted: boolean,
  given: { names: Set<string>; seen: Set<string> },
  of: FeatureOf,
  ctx: Fc5Context,
  edition: RulesVersion | undefined,
): { parts: Fc5Part[]; others: Choice[] } {
  if (!trusted || classBook === undefined) return { parts: [], others: [...choices] };
  const parts: Fc5Part[] = [];
  const others: Choice[] = [];
  const taken: { c: Choice; entries: Entry[]; where: Placement }[] = [];
  for (const c of choices) {
    const lower = c.name.toLowerCase();
    const text = readText(childTexts(c.el, 'text'));
    const where =
      text.sourceLine === undefined ? undefined : ctx.place(text.sourceLine, c.edition ?? edition);
    if (
      where?.officialBook === undefined ||
      where.officialBook === classBook ||
      PICK.test(c.name) ||
      lastGroup(c.name) !== undefined ||
      lower === ASI_NAME.toLowerCase() ||
      (lower.startsWith('additional ') && lower.endsWith(' spells'))
    ) {
      others.push(c);
      continue;
    }
    taken.push({ c, entries: text.entries, where });
  }
  // The levels each `X Feature` comes at, whose benefits X's own text drops.
  const later = new Map<string, Set<number>>();
  for (const { c } of taken) {
    const lower = c.name.toLowerCase();
    if (!lower.endsWith(' feature')) continue;
    const base = lower.slice(0, -' feature'.length);
    later.set(base, (later.get(base) ?? new Set<number>()).add(c.level));
  }
  for (const { c, entries: text, where } of taken) {
    const lower = c.name.toLowerCase();
    const base = lower.endsWith(' feature') ? c.name.slice(0, -' feature'.length) : undefined;
    const improves = base !== undefined && given.names.has(base.toLowerCase());
    const name = improves ? `${base} Improvement` : c.name;
    const key = name.toLowerCase();
    const place = `${key}|${c.level}`;
    // The namesake of a feature the class has at that level is left out, as before.
    if (given.seen.has(place) && !given.names.has(key)) {
      others.push(c);
      continue;
    }
    if ((!improves && given.names.has(key)) || given.seen.has(place)) continue;
    given.seen.add(place);
    given.names.add(key);
    const levels = improves ? undefined : later.get(key);
    const body = levels === undefined ? text : withoutLaterBenefits(text, levels);
    const entries =
      improves || c.replaces === undefined ? body : [replacesLine(c.replaces), ...body];
    parts.push({
      kind: 'classFeature',
      entity: featureEntity(name, of, c.level, { entries }, where, true),
      placement: where,
    });
  }
  return { parts, others };
}

/**
 * The choices whose words open by saying they replace a feature the class has
 * (`Improved Extra Attack (HB)`: "This feature replaces the Extra Attack
 * feature"), which
 * {@link optionalVariants} leaves for a book it does not know, or a group it
 * reads as a subclass's: each a class feature variant at its first level, as
 * 5etools has Tasha's, so the engine pairs it with the feature it replaces.
 * Never a choice that names a list (`Label: Name`).
 */
function replacingVariants(
  choices: readonly Choice[],
  fixed: ReadonlySet<string>,
  given: { names: Set<string>; seen: Set<string> },
  of: FeatureOf,
  placement: Placement,
  ctx: Fc5Context,
  edition: RulesVersion | undefined,
): { parts: Fc5Part[]; others: Choice[] } {
  const parts: Fc5Part[] = [];
  const others: Choice[] = [];
  for (const c of choices) {
    const text = readText(childTexts(c.el, 'text'));
    // Its own words, not a clause its name holds: that is how the file writes
    // another official book's variants, which only a printing's sure book marks.
    const entries = text.entries;
    const replaced =
      c.replaces === undefined && opensWithReplaces(entries) ? replacedName(entries) : undefined;
    if (PICK.test(c.name) || replaced === undefined || !fixed.has(replaced)) {
      others.push(c);
      continue;
    }
    const key = c.name.toLowerCase();
    // Once, at its first level: Fight Club repeats one at each level it applies.
    if (given.names.has(key)) continue;
    given.names.add(key);
    given.seen.add(`${key}|${c.level}`);
    const where =
      text.sourceLine === undefined ? placement : ctx.place(text.sourceLine, c.edition ?? edition);
    parts.push({
      kind: 'classFeature',
      entity: featureEntity(c.name, of, c.level, { entries }, where, true),
      placement: where,
    });
  }
  return { parts, others };
}

/** The feature a variant's opening line names (`Extra Attack`), lowercased. */
function replacedName(entries: readonly Entry[]): string | undefined {
  const first = entries.find((e): e is string => typeof e === 'string');
  return /\breplaces the (.{1,80}?) feature\b/i
    .exec(first ?? '')?.[1]
    ?.trim()
    .toLowerCase();
}

/** A class's place, from the first `Source:` line among its description and features. */
function classSourceLine(el: XmlElement): string | undefined {
  for (const trait of childElements(el, 'trait')) {
    const line = readText(childTexts(trait, 'text')).sourceLine;
    if (line !== undefined) return line;
  }
  for (const block of childElements(el, 'autolevel')) {
    for (const feature of childElements(block, 'feature')) {
      if (/^yes$/i.test(feature.attrs.optional ?? '')) continue;
      const line = readText(childTexts(feature, 'text')).sourceLine;
      if (line !== undefined) return line;
    }
  }
  return undefined;
}

/** A class's name, edition and place: all the first pass needs of one. */
export function classIdentity(
  el: XmlElement,
  ctx: Fc5Context,
): { name: string; edition: RulesVersion | undefined; placement: Placement } | undefined {
  const raw = childText(el, 'name');
  if (raw === undefined || raw.trim() === '') return undefined;
  const named = entryName(raw);
  return {
    name: refName(named.name),
    edition: named.edition,
    placement: ctx.place(classSourceLine(el), named.edition),
  };
}

/**
 * A class's hit die, by its faces (`8`, `d8`): undefined when it has no
 * `<hd>`, which makes the entry an addition to a class of its name, and NaN
 * when the tag holds no die.
 */
export function classHitDie(el: XmlElement): number | undefined {
  const raw = childText(el, 'hd');
  if (raw === undefined) return undefined;
  const faces = Number(raw.trim().replace(/^d/i, ''));
  return Number.isInteger(faces) && faces >= 2 && faces <= 20 ? faces : Number.NaN;
}

/** A class feature's ref on its class: `Name|Class|ClassSource|Level`, and the feature's source when another. */
function featureRef(
  name: string,
  className: string,
  classSource: string,
  level: number,
  source: string,
): string {
  const ref = `${name}|${className}|${classSource}|${level}`;
  return source === classSource ? ref : `${ref}|${source}`;
}

export function convertClass(el: XmlElement, ctx: Fc5Context): Fc5Result {
  const identity = classIdentity(el, ctx);
  if (identity === undefined) return { skip: 'it has no name' };
  const { name, placement } = identity;
  const hd = classHitDie(el);
  if (hd === undefined) {
    return { skip: 'it adds to a class of that name, and only its subclasses convert' };
  }
  if (Number.isNaN(hd)) return { skip: 'its hit die is not a die' };
  const edition = placement.edition;
  const reasons: string[] = [];
  const levels = readLevels(el);
  if (levels.outOfRange > 0) reasons.push('levels past 20 are left out');

  const cls: Record<string, unknown> = { name };
  placeEntity(cls, placement);
  const classSource = placement.source.json;
  const of: FeatureOf = { className: name, classSource };
  cls.hd = { number: 1, faces: hd };
  if (AUXILIARY.test(name)) reasons.push(AUXILIARY_WHY);

  const { saves, skills, unread } = readSavesAndSkills(
    childText(el, 'proficiency'),
    childText(el, 'numskills'),
  );
  if (saves.length > 0) cls.proficiency = saves;
  if (unread.length > 0) reasons.push(`its proficiencies (${unread.join(', ')}) are kept as text`);
  const starting: Record<string, unknown> = {
    ...readClassArmor(childText(el, 'armor')),
    ...readClassWeapons(childText(el, 'weapons'), edition),
    ...readClassTools(childText(el, 'tools')),
  };
  if (skills !== undefined) starting.skills = skills;
  if (Object.keys(starting).length > 0) cls.startingProficiencies = starting;
  const gold = readWealth(childText(el, 'wealth'));
  if (gold !== undefined) cls.startingEquipment = { goldAlternative: gold };

  // Fixed features, in level order; a repeat of one at the same level is left out.
  const features: Fc5Part[] = [];
  const read: { name: string; level: number; entries: Entry[] }[] = [];
  const seen = new Set<string>();
  // Each feature's `<modifier>` tags kept as text, for the reason.
  const keptOf = new Map<Fc5Part, string[]>();
  // Each feature's proficiency tags kept as text, for the reason.
  const tagsOf = new Map<Fc5Part, string[]>();
  const choices: Choice[] = [];
  const startNotes: { name: string; entries: Entry[] }[] = [];
  const laterOnes: { level: number; text: string; where: Placement }[] = [];
  const sorted = levels.features
    .map((f, i) => ({ ...f, at: i }))
    .sort((a, b) => a.level - b.level || a.at - b.at);
  const printing = printingRef('class', cls, placement);
  const classBook = printing?.slice(printing.lastIndexOf('|') + 1);
  const otherBook = otherBookNames(sorted, classBook, ctx, identity.edition);
  const variants = otherBook.names;
  // A variant once, at its first level, as 5etools has it: Fight Club repeats
  // Martial Versatility at each level it applies.
  const variantsGiven = new Set<string>();
  // Each fixed feature's element, for one a subclass turns out to own.
  const elOf = new Map<Fc5Part, XmlElement>();
  for (const f of sorted) {
    const featureRaw = childText(f.el, 'name') ?? '';
    const fname = featureName(featureRaw);
    if (fname === '') continue;
    if (f.optional && isStartNote(fname)) {
      startNotes.push({ name: fname, entries: readText(childTexts(f.el, 'text')).entries });
      continue;
    }
    // An Ability Score Improvement offered as a choice, at a level marked for
    // one, is the class's: the choice is the feat it may be taken as.
    if (f.optional && !(fname === ASI_NAME && levels.asi.has(f.level))) {
      choices.push(...choiceOf(f.el, f.level));
      continue;
    }
    const key = `${fname.toLowerCase()}|${f.level}`;
    if (seen.has(key)) continue;
    // A later variant of a name is left out before it holds its level's place.
    const variant = variants.has(fname.toLowerCase());
    if (variant && variantsGiven.has(fname.toLowerCase())) continue;
    seen.add(key);
    const text = readText(childTexts(f.el, 'text'));
    const where =
      text.sourceLine === undefined ? placement : ctx.place(text.sourceLine, identity.edition);
    // A variant is no part of the class as printed, so the class reads nothing of it.
    if (variant) {
      variantsGiven.add(fname.toLowerCase());
      const part: Fc5Part = {
        kind: 'classFeature',
        entity: featureEntity(fname, of, f.level, text, where, true),
        placement: where,
      };
      features.push(part);
      elOf.set(part, f.el);
      continue;
    }
    read.push({ name: fname, level: f.level, entries: text.entries });
    const part: Fc5Part = {
      kind: 'classFeature',
      entity: featureEntity(fname, of, f.level, text, where),
      placement: where,
    };
    // A printing of an official class (the free rules text's too) has its tags
    // from its own data: its curated rows, found by its name, give them, and
    // Fight Club spreads some across other features.
    if (printing === undefined) {
      const prose = plainText(text.entries);
      const kept = applyFeatureModifiers(part.entity, f.el, prose);
      if (kept.length > 0)
        keptOf.set(
          part,
          kept.map((raw) => `${fname}: ${raw}`),
        );
      const tags = applyFeatureTags(part.entity, f.el, prose);
      if (tags.length > 0)
        tagsOf.set(
          part,
          tags.map((raw) => `${fname}: ${raw}`),
        );
    }
    features.push(part);
    elOf.set(part, f.el);
    for (const later of laterExpertise(fname, f.level, text.entries)) {
      laterOnes.push({ ...later, where });
    }
  }
  // Expertise again at the later level its text names, as 5etools gives it,
  // since the sheet asks for two skills at each Expertise feature; unless the
  // file has one of its own there.
  for (const later of laterOnes) {
    const key = `expertise|${later.level}`;
    if (seen.has(key)) continue;
    seen.add(key);
    features.push({
      kind: 'classFeature',
      entity: featureEntity(EXPERTISE, of, later.level, { entries: [later.text] }, later.where),
      placement: later.where,
    });
  }
  // An Ability Score Improvement at each level the file marks for one.
  for (const level of levels.asi) {
    if (seen.has(`${ASI_NAME.toLowerCase()}|${level}`)) continue;
    seen.add(`${ASI_NAME.toLowerCase()}|${level}`);
    features.push({
      kind: 'classFeature',
      entity: featureEntity(
        ASI_NAME,
        of,
        level,
        { entries: [edition === '2024' ? ASI_TEXT_2024 : ASI_TEXT] },
        placement,
      ),
      placement,
    });
  }
  // Its subclasses: the class names what it calls them, and the feature that
  // picks one opens the choice on the sheet. A class that has no such feature
  // gets one where its first subclass is picked.
  const split = splitChoices(choices, new Set(read.map((f) => f.name.toLowerCase())), (pickEl) =>
    bookOf(pickEl, ctx, identity.edition),
  );
  // Before anything else reads the class's features: a subclass's that the
  // file gives as the class's own.
  const moved = toSubclasses(features, elOf, split.picks, (el) =>
    bookOf(el, ctx, identity.edition),
  );
  if (moved.size > 0) {
    const keys = new Set([...moved].map((p) => `${p.entity.name}|${p.entity.level}`));
    keepOnly(features, (p) => !moved.has(p));
    keepOnly(read, (f) => !keys.has(`${f.name}|${f.level}`));
  }
  // A feature moved to its subclass says so there.
  const keptModifiers = features.flatMap((p) => keptOf.get(p) ?? []);
  if (keptModifiers.length > 0) reasons.push(modifiersKept(keptModifiers));
  const keptTags = features.flatMap((p) => tagsOf.get(p) ?? []);
  if (keptTags.length > 0) reasons.push(tagsKept(keptTags));
  // Another book's variants the file stores as choices; the class reads nothing
  // of them. Only a 2014 class's: Tasha's gives no 2024 class any, and there a
  // choice of another book is a subclass's the file left unnamed (Arcana
  // Unleashed's Arcane Archer's Curving Shot).
  const optional = optionalVariants(
    split.others,
    classBook,
    otherBook.trusted && edition !== '2024',
    { names: variantsGiven, seen },
    of,
    ctx,
    identity.edition,
  );
  features.push(...optional.parts);
  // A homebrew choice that says it replaces a feature the class has (`Improved
  // Extra Attack (HB)`: "This feature replaces the Extra Attack feature") is a
  // variant of it, which only those who take optional features pick.
  const replacing = replacingVariants(
    optional.others,
    new Set(read.map((f) => f.name.toLowerCase())),
    { names: variantsGiven, seen },
    of,
    placement,
    ctx,
    identity.edition,
  );
  features.push(...replacing.parts);
  let picksAt: Fc5Part | undefined;
  if (split.label !== undefined) {
    const label = split.label;
    cls.subclassTitle = label;
    picksAt = features.find((p) => String(p.entity.name).toLowerCase() === label.toLowerCase());
    if (picksAt === undefined) {
      // A loop, not a spread: a file's picks could pass an engine's argument limit.
      let level = MAX_LEVEL;
      for (const p of split.picks) level = Math.min(level, p.level);
      picksAt = {
        kind: 'classFeature',
        entity: featureEntity(
          label,
          of,
          level,
          { entries: [`You choose your ${label}.`] },
          placement,
        ),
        placement,
      };
      features.push(picksAt);
    }
  }
  features.sort((a, b) => Number(a.entity.level) - Number(b.entity.level));
  cls.classFeatures = features.map((p) => {
    const ref = featureRef(
      String(p.entity.name),
      name,
      classSource,
      Number(p.entity.level),
      String(p.entity.source),
    );
    return p === picksAt ? { classFeature: ref, gainSubclassFeature: true } : ref;
  });

  // The class's description, which some files give its tables in.
  const fluff: Entry[] = childElements(el, 'trait').flatMap((t) => {
    const text = readText(childTexts(t, 'text')).entries;
    const title = childText(t, 'name');
    return text.length === 0
      ? []
      : title === undefined || title.trim() === '' || title.trim() === name
        ? text
        : [{ type: 'entries', name: title.trim(), entries: text }];
  });
  if (fluff.length > 0) cls.fluff = { entries: fluff };

  // The spells its own features say it always has prepared (a 2024 Ranger's
  // Hunter's Mark). Its tables are its spellcasting's and its options', not
  // spells it is given.
  const spells = readFeatureSpells(read, { tables: false, index: ctx.spells });
  if (spells.blocks !== undefined) cls.additionalSpells = spells.blocks;

  // Its options: each label's list, offered by the class, or by the one
  // subclass the label names.
  const classOptions = moveToSubclass(
    replacing.others,
    split.picks,
    new Set(read.map((f) => f.name.toLowerCase())),
  );
  const options = convertOptions(classOptions, {
    owner: name,
    className: name,
    ctx,
    placement,
    edition: identity.edition,
    fixed: read,
    counters: levels.counters.get('') ?? new Map(),
  });
  if (options.progression.length > 0) cls.optionalfeatureProgression = options.progression;

  // Its counters as pools, unless it prints an official class, whose own count;
  // a feature of a pool's name leaves its own uses out.
  const owners = counterOwners(
    levels.counters,
    split.picks,
    new Set(read.map((f) => f.name.toLowerCase())),
  );
  const byOption = optionCounters(owners.own, options, printing !== undefined);
  const pools = poolsOf(byOption.own, printing !== undefined);
  if (pools.castGuidance !== undefined) cls.castGuidance = pools.castGuidance;
  for (const p of features) {
    if (pools.pools.has(String(p.entity.name).toLowerCase())) dropOwnUses(p.entity);
  }

  const spellAbility = childText(el, 'spellability');
  const casting = readSpellcasting(
    levels.slots.filter((s) => !s.optional),
    spellAbility,
    /^s$/i.test(childText(el, 'slotsreset') ?? ''),
    read,
    fluff,
    pools.spellsKnown,
    pools.spellsPrepared,
  );
  Object.assign(cls, casting.fields);
  // Its Weapon Mastery column, after the slot table, which the line above writes.
  const mastery = masteryColumn(read);
  if (mastery !== undefined) {
    const groups = Array.isArray(cls.classTableGroups) ? cls.classTableGroups : [];
    cls.classTableGroups = [...groups, mastery];
  }
  reasons.push(...withoutPrintingNoise(casting.reasons, printing !== undefined));
  reasons.push(...optionsReasons(options));
  // A minimum of "the spellcasting ability" is the class's, unless a player picks it.
  const chosenAbility = read.some(
    (f) => CASTING.test(f.name) && CHOSEN_ABILITY.test(plainText(f.entries)),
  );
  const castingAbility =
    typeof cls.spellcastingAbility === 'string' && !chosenAbility
      ? cls.spellcastingAbility
      : undefined;
  reasons.push(...readStartNotes(startNotes, cls, edition, skills, castingAbility));
  reasons.push(...pools.reasons, ...byOption.reasons);
  if (owners.elsewhere.length > 0) reasons.push(elsewhereReason(owners.elsewhere));

  const from: SubclassFrom = {
    ctx,
    placement,
    edition: identity.edition,
    castingRows: levels.slots.filter((s) => s.optional),
    spellAbility,
    shortRest: /^s$/i.test(childText(el, 'slotsreset') ?? ''),
    counters: owners.byPick,
    ...(pools.spellsKnown !== undefined &&
      levels.slots.every((s) => s.optional) && { spellsKnown: pools.spellsKnown }),
    ...(typeof cls.casterProgression === 'string' && { casterProgression: cls.casterProgression }),
    classFixed: read,
  };
  return {
    kind: 'class',
    name,
    edition,
    entity: cls,
    placement,
    reasons,
    parts: features,
    ...(options.parts.length > 0 && { options: options.parts }),
    ...(split.picks.length > 0 && {
      subclasses: (bound: ClassBinding) => split.picks.map((p) => convertSubclass(p, from, bound)),
    }),
  };
}

/** The rule an Ability Score Improvement the file marks but does not write out gives, by edition. */
const ASI_TEXT_2024 =
  'You gain the Ability Score Improvement feat or another feat of your choice for which you qualify.';
const ASI_TEXT =
  "You can increase one ability score of your choice by 2, or you can increase two ability scores of your choice by 1. As normal, you can't increase an ability score above 20 using this feature.";

/** The class a feature belongs to, as its `className` and `classSource` name it. */
interface FeatureOf {
  className: string;
  classSource: string;
}

function featureEntity(
  name: string,
  of: FeatureOf,
  level: number,
  text: { entries: Entry[] },
  placement: Placement,
  variant = false,
): Record<string, unknown> {
  const feature: Record<string, unknown> = { name };
  placeEntity(feature, placement);
  feature.className = of.className;
  feature.classSource = of.classSource;
  feature.level = level;
  if (variant) feature.isClassFeatureVariant = true;
  const entries: Entry[] = [...text.entries];
  const citation = citationEntry(placement);
  if (citation !== undefined) entries.push(citation);
  feature.entries = entries;
  return feature;
}
