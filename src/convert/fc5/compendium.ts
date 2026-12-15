/**
 * A Fight Club 5e compendium (`<compendium>`, the format Game Master 5e and
 * Encounter+ read too) into one 5etools homebrew file.
 *
 * Every entry goes to its kind's converter, which places it in the book its
 * `Source:` line names (`books.ts`). What comes back is checked before it is
 * kept, because a compendium is mostly copies of official entries, and the
 * app never makes a copy of one:
 *
 * - An entry the installed game data has in its book is left out; the
 *   installed one is the better copy. So is one from a book the data holds
 *   that the data has under the same name in that edition, since Fight Club
 *   sometimes cites another book than the data does. Text that differs is not
 *   a reason to keep a copy: every difference seen so far was a slip in the
 *   file (a flail listed as simple, Divine Smite as transmutation).
 * - An entry from a book the data does not hold is kept, under a source named
 *   after its book, as another printing of anything official of that name.
 * - Fight Club splits some feats per choice (`Resilient (Strength)`). Copies
 *   of an official feat are left out; a homebrew feat's copies become one feat
 *   with the choice in it.
 * - A starred spell (`Hold Person*`) repeats a spell to add subclass lists,
 *   which go to that spell; a `(Ritual Only)` spell repeats one for ritual
 *   casters. Both are left out.
 * - Class options stored as spells become optional features (`classOption.ts`).
 * - A class's subclasses are checked one by one, on the class they belong to:
 *   the kept class, or the installed one when the class is left out, so a
 *   file of official classes still adds its homebrew subclasses. A `<class>`
 *   with no hit die adds its subclasses to the class of its name.
 * - A second copy of the same entry in the same book is left out.
 *
 * Every entry left out, and every one that lost something on the way, is
 * reported, so the import preview can say exactly what the file brings. The
 * file's `_meta.sources` has one source per book its kept entries come from,
 * and `_meta.convertedFrom` records the format and converter version. Nothing
 * depends on the time or the device, so the same file converts to the same
 * JSON and a second import is caught as a duplicate.
 */
import type { RulesVersion } from '../../data5e/rulesVersion';
import { CAST_GUIDANCE_VERSION } from '../../engine/castGuidance';
import {
  type ConversionReport,
  type ConversionResult,
  type ConvertedKind,
  type ConvertOptions,
  type EntryNote,
  type OfficialFeat,
  subclassKey,
} from '../types';
import { childElements, childText, type XmlElement } from '../xml';
import { addFeatSource, convertBackground } from './background';
import {
  bookSource,
  codeEdition,
  editionKnown,
  editionSure,
  type HomebrewSource,
  initials,
  readSourceLine,
} from './books';
import {
  type ClassAdditions,
  classHitDie,
  classIdentity,
  convertClass,
  convertClassAdditions,
} from './class';
import {
  BASE_CLASSES,
  convertClassOption,
  homebrewOptionLists,
  isClassOption,
  isOnOfficialList,
  optionListPrefix,
} from './classOption';
import { foldOwner, normalizeOwnerKey, ownerKeys, SUBCLASS_PREFIX, stem } from './classOptions';
import { giveNamedClassLists } from './classSpells';
import {
  type ClassBinding,
  extraClassKey,
  type Fc5Context,
  type Fc5Part,
  type Fc5Result,
  type FeatRef,
  type FileClass,
  type Placement,
  printingRef,
  type SubclassBinder,
} from './context';
import { beforeVariant, convertFeat } from './feat';
import { convertItem } from './item';
import { convertRace } from './race';
import { nameVariants } from './renames';
import { classListsField, convertSpell, readClasses } from './spell';
import { readSpellGrants, type SpellBlock, spellsKept } from './spellGrants';
import {
  type AbilityKey,
  abilityKey,
  type Entry,
  entryName,
  lastGroup,
  ownerKey,
  plainText,
  sourceLineEdition,
  splitName,
} from './text';

/**
 * The books the pinned game data prints spells in. Without all of them, a
 * name neither the file nor the data has may still be a spell.
 */
const SPELL_BOOKS = [
  'aag',
  'ai',
  'aitfr-avt',
  'aitfr-fcd',
  'au',
  'bmt',
  'eepc',
  'efa',
  'egw',
  'erlw',
  'frhof',
  'ftd',
  'ggr',
  'idrotf',
  'llk',
  'mot',
  'phb',
  'rmr',
  'sato',
  'scag',
  'scc',
  'tce',
  'vgm',
  'wow',
  'xge',
  'xphb',
];

/** A spell's name as the index keys it: lowercased, curly quotes straight. */
const spellKey = (name: string) => name.toLowerCase().replace(/[‘’]/g, "'");

export const FC5_FORMAT = 'fc5-compendium';
export const FC5_FORMAT_NAME = 'Fight Club 5e';
/** Bump when the same file would convert differently, so old imports can be told apart. */
export const FC5_CONVERTER_VERSION = 29;

const CONVERTERS: Record<string, (el: XmlElement, ctx: Fc5Context) => Fc5Result> = {
  spell: convertSpell,
  item: convertItem,
  feat: convertFeat,
  background: convertBackground,
  race: convertRace,
  class: convertClass,
};

/**
 * Whether the converter reads an entry of this kind. One it does not is only
 * counted, so a reader that goes entry by entry need not build it.
 */
export function fc5Converts(name: string): boolean {
  return Object.hasOwn(CONVERTERS, name);
}

/** Kinds the format has that are left out on purpose, and why, in words. */
const LEFT_OUT: Record<string, { plural: string; why: string }> = {
  monster: { plural: 'creatures', why: 'this app does not use creatures' },
};

const KIND_ORDER: readonly ConvertedKind[] = [
  'spell',
  'item',
  'feat',
  'optionalfeature',
  'background',
  'race',
  'class',
  'classFeature',
  'subclass',
  'subclassFeature',
];

/** Why an entry was left out, in words for the player. */
const WHY = {
  installed: 'your game data already has it',
  choiceOfficial: 'a copy per choice of a feat your game data already has, choices included',
  starredOfficial: 'a copy that adds subclass lists to a spell your game data already has',
  ritualOfficial: 'a ritual-only copy of a spell your game data already has',
  repeated: 'the file has it more than once, and the first one is kept',
  starred: 'a copy that adds subclass lists to a spell in the file, which gets them',
  ritual: 'a ritual-only copy of a spell in the file',
  choice: 'a copy per choice of a feat, and the copies are one feat with the choice here',
  choiceWhole: 'a copy per choice of a feat the file has whole',
  choiceProficient:
    'a copy per choice of a feat for a character already proficient, which the feat with the choice covers in its text',
  unbound: 'its class is in your game data, but the converter cannot tell which class it is',
  noClass:
    'it adds to a class this file does not have and your game data has no class of that name',
  noSubclasses: 'it adds to a class of that name, and only its subclasses convert: it has none',
  optionsUnoffered: (names: readonly string[]) => {
    const more = names.length > 4 ? `, and ${names.length - 4} more` : '';
    return `its options (${names.slice(0, 4).join(', ')}${more}) are left out: your game data's class has no list of their kind to offer them on`;
  },
} as const;

/** The homebrew source of entries that cite no book, named after the file. */
export function sourceFor(fileName: string): HomebrewSource {
  const base =
    fileName
      .replace(/^.*[\\/]/, '')
      .replace(/\.[a-z0-9]{1,5}$/i, '')
      .trim() || 'Compendium';
  const camel = base
    .split(/[^A-Za-z0-9]+/)
    .filter((w) => w !== '')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join('')
    .slice(0, 28);
  const json = `FC${camel || 'Compendium'}`;
  // A badge shows the abbreviation, so it is short like a book's: the file's
  // initials, after FC so they are not a book's in the same file (a file
  // named for its one book), which would leave neither badge short.
  return {
    json,
    abbreviation: camel === '' ? 'FC' : `FC${initials(base)}`,
    full: `${base} (Fight Club 5e)`,
  };
}

/** A spell entry that only adds class lists to a spell defined elsewhere. */
export function isSpellStub(el: XmlElement): boolean {
  return (
    el.name === 'spell' && childElements(el).every((c) => c.name === 'name' || c.name === 'classes')
  );
}

/** `Hold Person*`: a subclass-list copy of a spell. */
function isStarred(el: XmlElement): boolean {
  return splitName(childText(el, 'name') ?? '').name.endsWith('*');
}

/** The spell a `(Ritual Only)` copy repeats, or undefined for any other name. */
function ritualBase(name: string): string | undefined {
  const group = lastGroup(name);
  return group !== undefined && /^ritual only$/i.test(group.inner) ? group.base : undefined;
}

/** `spells_5.5e.xml` says 2024; most names say nothing. Only for entries that cite no book. */
function fileEdition(fileName: string): RulesVersion | undefined {
  return /5\.5e|2024|xphb/i.test(fileName) ? '2024' : undefined;
}

/**
 * Where an entry belongs, from its `Source:` line and what its name says of
 * its edition (see {@link Fc5Context.place}).
 */
function placer(
  fileSource: HomebrewSource,
  fileEd: RulesVersion | undefined,
  rulesBooks: ReadonlySet<string> | undefined,
  hasBook: ((code: string) => boolean) | undefined,
): Fc5Context['place'] {
  return (line, own) => {
    const books = line === undefined ? [] : readSourceLine(line);
    const first = books[0];
    if (first === undefined) {
      const stated = own ?? (line === undefined ? undefined : sourceLineEdition(line)) ?? fileEd;
      const edition = stated ?? '2014';
      const placement: Placement = { source: fileSource, edition, books, fields: {} };
      if (stated !== undefined) placement.editionStated = true;
      if (line !== undefined && line.trim() !== '') placement.citation = line;
      return placement;
    }
    // A book the app knows has its edition; another may say it in its title.
    const bookEdition =
      first.code !== undefined
        ? codeEdition(first.code, rulesBooks)
        : sourceLineEdition(first.title);
    // A free rules text that names no version is the file's. A known book's
    // edition is stated only where it is sure, not guessed (`editionSure`).
    const bookStated =
      first.code === undefined || editionSure(first.code, rulesBooks, hasBook)
        ? bookEdition
        : undefined;
    const stated = own ?? bookStated ?? (first.reference === true ? fileEd : undefined);
    const edition = own ?? bookEdition ?? (first.reference === true ? fileEd : undefined) ?? '2014';
    const split = first.code === undefined && edition === '2024' && bookEdition !== '2024';
    const placement: Placement = {
      source: bookSource(first.title, split),
      edition,
      book: first,
      books,
      fields: first.page === undefined ? {} : { page: first.page },
    };
    if (stated === edition) placement.editionStated = true;
    // A name that marks the other edition than its book's is not the book's entry,
    // where the book's edition is known and not guessed.
    if (
      first.code !== undefined &&
      (edition === bookEdition || !editionKnown(first.code, rulesBooks))
    ) {
      placement.officialBook = first.code;
    }
    if (books.length > 1) placement.citation = line;
    return placement;
  };
}

/** A kept entry with the official entry it prints, if any (see {@link printingRef}). */
function withPrinting(
  kind: ConvertedKind,
  entity: Record<string, unknown>,
  placement: Placement,
): Record<string, unknown> {
  const ref = printingRef(kind, entity, placement);
  if (ref !== undefined) entity.printingOf = [ref];
  return entity;
}

/** Generic words ignored when matching an option list's label to a rank-table column header. */
const RANK_LABEL_STOP = new Set([
  'level',
  'spell',
  'slot',
  'option',
  'power',
  'class',
  'point',
  'points',
  'die',
  'dice',
]);

/** Normalize a word from an option label or rank-table column header (`Theories` -> `theory`, `Hexes` -> `hex`, `Arts` -> `art`). */
function rankLabelRoot(word: string): string {
  const w = word.toLowerCase();
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.length > 4 && /(?:x|ch|sh|ss)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

/**
 * A plus or minus sign before a number: `+`, the hyphen, the minus sign
 * (U+2212) or the en dash (U+2013), built from code points so the source
 * holds no dash character a formatter could rewrite.
 */
const SIGN_BEFORE_NUMBER = new RegExp(
  `([+${String.fromCharCode(0x2212, 0x2013)}-])\\s*(?=\\d)`,
  'g',
);

/**
 * What an option says, to compare two classes' copies of it: its text
 * without the source line, lowercased, its letters and digits alone, but for
 * the sign before a number and what keeps two numbers apart. `+1` and `+ 1`
 * say the same, `-1` and `−1` too, but not `+1` and `-1`, or `1, 2` and `12`;
 * `two-weapon` and `two weapon` say the same.
 */
function sameText(entries: unknown): string {
  const said = Array.isArray(entries)
    ? entries.filter((e) => !(typeof e === 'string' && e.startsWith('{@i Source: ')))
    : [];
  return JSON.stringify(said)
    .toLowerCase()
    .replace(SIGN_BEFORE_NUMBER, (_, sign: string) => (sign === '+' ? '_p' : '_m'))
    .replace(/(\d)[^\p{L}\p{N}_]+(?=\d)/gu, '$1_')
    .replace(/[^\p{L}\p{N}_]+/gu, '');
}

/** One converted entry, before the checks decide whether it is kept. */
interface Converted {
  /** The element's name, for the report. */
  tag: string;
  result: Extract<Fc5Result, { kind: ConvertedKind }>;
}

/** The abilities' names, in the order a sentence lists them. */
const ABILITY_NAMES: readonly (readonly [AbilityKey, string])[] = [
  ['str', 'Strength'],
  ['dex', 'Dexterity'],
  ['con', 'Constitution'],
  ['int', 'Intelligence'],
  ['wis', 'Wisdom'],
  ['cha', 'Charisma'],
];

/** "Strength or Dexterity", "Strength, Dexterity, or Constitution". */
function abilityList(keys: readonly string[]): string {
  const names = ABILITY_NAMES.filter(([k]) => keys.includes(k)).map(([, n]) => n);
  if (names.length <= 2) return names.join(' or ');
  return `${names.slice(0, -1).join(', ')}, or ${names.at(-1) ?? ''}`;
}

/**
 * The text of copies per choice that differ only where each names its own
 * ability (`Increase your Strength score by 1`, `... your Dexterity score`),
 * as one text naming the choice: the first such place lists the abilities
 * ("Increase your Strength or Dexterity score by 1"), a later one after
 * "with" or "in" says "the chosen ability" ("saving throw proficiency with
 * the chosen ability"), any other lists them again ("your Strength or
 * Dexterity modifier"). Undefined where the copies differ in anything else.
 */
function abilityText(entities: readonly Record<string, unknown>[], keys: readonly string[]) {
  const split = (e: Record<string, unknown>) => JSON.stringify(e.entries ?? null).split(/(\W+)/);
  const tokens = entities.map(split);
  const first = tokens[0];
  if (first === undefined || tokens.some((t) => t.length !== first.length)) return undefined;
  const nameOf = (key: string | undefined) => ABILITY_NAMES.find(([k]) => k === key)?.[1];
  const list = abilityList(keys);
  const out = [...first];
  let found = 0;
  for (let i = 0; i < first.length; i++) {
    const word = first[i];
    if (tokens.every((t) => t[i] === word)) continue;
    // Each copy names its own ability here, all capitalized or all not.
    const upper = tokens.every((t, j) => t[i] === nameOf(keys[j]));
    const lower = tokens.every((t, j) => t[i] === nameOf(keys[j])?.toLowerCase());
    if (!upper && !lower) return undefined;
    // "with Strength." ends its phrase; "in Strength saving throws" does not.
    const before = (first[i - 2] ?? '').toLowerCase();
    // Words split on non-words: a space alone before the next token is a word following.
    const ends = !/^\s+$/.test(first[i + 1] ?? '');
    const text =
      found > 0 && ends && (before === 'with' || before === 'in') ? 'the chosen ability' : list;
    out[i] = lower ? text.toLowerCase() : text;
    found += 1;
  }
  return found === 0 ? undefined : (JSON.parse(out.join('')) as unknown);
}

/**
 * The copies of a feat for a character already proficient (`Squat Nimbleness
 * (Dexterity + Acrobatics (Proficient))`), each beside a copy of the same
 * choice without the mark, which they repeat for one who has the skill: the
 * feat's text gives the expertise. None when fewer than two copies are left.
 */
function proficientCopies<T>(group: readonly T[], choice: (c: T) => string): Set<T> {
  const marked = /\s*\((?:proficient|expertise)\)$/i;
  const plain = new Set(group.map(choice).filter((c) => !marked.test(c)));
  const out = new Set(
    group.filter((c) => marked.test(choice(c)) && plain.has(choice(c).replace(marked, ''))),
  );
  return group.length - out.size >= 2 ? out : new Set();
}

type Effect = Record<string, unknown>;

/**
 * The copies' `castGuidance` as one: the effects every copy has, and where
 * each copy gives a saving throw proficiency in its own ability (`Resilient
 * (Strength)`), a pick of the save from the abilities the choice offers.
 * What any copy has beyond that is lost, and said (`lost`).
 */
function mergeGuidance(
  entities: readonly Record<string, unknown>[],
  keys: readonly string[] | undefined,
): { guidance?: Record<string, unknown>; lost: boolean } {
  const read = entities.map((e) => {
    const cg = (e.castGuidance ?? {}) as { effects?: Effect[]; drop?: { kind: string }[] };
    return { effects: cg.effects ?? [], drop: (cg.drop ?? []).map((d) => d.kind) };
  });
  // Each copy's save in its own ability, taken out of what it gives.
  const saves =
    keys !== undefined &&
    read.every(({ effects }, i) =>
      effects.some((x) => x.kind === 'saveProf' && x.ability === keys[i]),
    );
  const rest = read.map(({ effects }, i) =>
    saves ? effects.filter((x) => !(x.kind === 'saveProf' && x.ability === keys?.[i])) : effects,
  );
  const json = rest.map((effects) => new Set(effects.map((x) => JSON.stringify(x))));
  const common = (rest[0] ?? []).filter((x) => json.every((set) => set.has(JSON.stringify(x))));
  const lost = rest.some((effects) => effects.length !== common.length);
  const effects: Effect[] = [...common];
  if (saves && keys !== undefined) {
    effects.push({
      kind: 'pick',
      id: 'save',
      ask: 'save',
      from: [...new Set(keys)],
      gives: [{ kind: 'saveProf', ability: '{pick}' }],
    });
  }
  // A kind left out of what the feat inherits only where its effects are kept.
  const lostKinds = new Set(
    rest
      .flat()
      .filter((x) => !json.every((set) => set.has(JSON.stringify(x))))
      .map((x) => String(x.kind)),
  );
  const drop = (read[0]?.drop ?? []).filter(
    (k) => !lostKinds.has(k) && read.every((r) => r.drop.includes(k)),
  );
  if (effects.length === 0 && drop.length === 0) return { lost };
  return {
    guidance: {
      v: CAST_GUIDANCE_VERSION,
      ...(effects.length > 0 && { effects }),
      ...(drop.length > 0 && { drop: drop.map((kind) => ({ kind })) }),
    },
    lost,
  };
}

/** One skill a copy gives outright (`[{ deception: true }]`), or undefined. */
function oneSkill(e: Record<string, unknown>): string | undefined {
  const lists = e.skillProficiencies;
  if (!Array.isArray(lists) || lists.length !== 1) return undefined;
  const only = lists[0] as Record<string, unknown>;
  const keys = Object.keys(only);
  return keys.length === 1 && only[keys[0] ?? ''] === true ? keys[0] : undefined;
}

/**
 * Feats the file splits per choice, for the homebrew ones: `Dragon Fear
 * (Charisma)`, `Dragon Fear (Strength)` from one book are one feat, `Dragon
 * Fear`, with an ability choice built from all of them; a skill per copy is
 * a choice of skill, a saving throw in each copy's ability a pick of one,
 * and text that names each copy's ability names the choice. What else
 * differs between the copies is kept from the first, and said.
 */
function mergeChoices(group: readonly Converted[], base: string): Converted {
  const first = group[0] as Converted;
  const entities = group.map((c) => c.result.entity);
  const choices = group.map((c) => lastGroup(c.result.name)?.inner ?? c.result.name);
  const merged: Record<string, unknown> = { ...first.result.entity, name: base };
  const reasons = [...first.result.reasons];

  // An ability per copy, by the same amount, is a choice between them.
  const fixed = entities.map((e) => {
    const ability = Array.isArray(e.ability) ? e.ability : [];
    const only = ability.length === 1 ? (ability[0] as Record<string, unknown>) : undefined;
    const keys = only === undefined ? [] : Object.keys(only);
    const key = keys[0];
    return keys.length === 1 && key !== undefined && typeof only?.[key] === 'number'
      ? { key, amount: only[key] as number }
      : undefined;
  });
  const sameJson = (key: string) =>
    entities.every((e) => JSON.stringify(e[key]) === JSON.stringify(entities[0]?.[key]));
  const from = [...new Set(fixed.map((f) => f?.key))];
  // Each copy's ability, where the copies are a choice between them.
  let abilityKeys: string[] | undefined;
  if (
    from.length > 1 &&
    fixed.every((f) => f !== undefined) &&
    new Set(fixed.map((f) => f?.amount)).size === 1
  ) {
    const amount = fixed[0]?.amount ?? 1;
    merged.ability = [{ choose: amount === 1 ? { from } : { from, amount } }];
    abilityKeys = fixed.map((f) => f?.key ?? '');
  } else if (!sameJson('ability')) {
    delete merged.ability;
    reasons.push('its ability choice is kept as text');
  } else {
    // Every copy offers the same choice, and each is named for one of its
    // abilities (`Gift of the Gem Dragon (Wisdom)`): that is the copy's.
    const choose = (merged.ability as { choose?: { from?: unknown } }[] | undefined)?.[0]?.choose;
    const offered = Array.isArray(choose?.from) ? (choose.from as string[]) : [];
    const named = choices.map((c) => abilityKey(c));
    if (
      named.every((k) => k !== undefined && offered.includes(k)) &&
      new Set(named).size === named.length
    ) {
      abilityKeys = named as string[];
    }
  }

  // A block of spells per copy is a choice between them, named as the copy's
  // choice is: `Magic Initiate (Bard)` gives "Bard Spells", as the data names them.
  const blocks = entities.map((e) =>
    Array.isArray(e.additionalSpells) && e.additionalSpells.length === 1
      ? (e.additionalSpells[0] as SpellBlock)
      : undefined,
  );
  const spellsPerChoice =
    !sameJson('additionalSpells') && blocks.every((b) => b !== undefined && b.name === undefined)
      ? blocks.map((b, i) => ({ name: `${choices[i]} Spells`, ...b }))
      : undefined;

  // A skill per copy is a choice between them (`Boon of the Jorogumo (Deception)`).
  const skills = entities.map(oneSkill);
  const skillChoice =
    !sameJson('skillProficiencies') && skills.every((k) => k !== undefined)
      ? [{ choose: { from: [...new Set(skills)] } }]
      : undefined;

  const differs: string[] = [];
  const keys = new Set(entities.flatMap((e) => Object.keys(e)));
  for (const key of keys) {
    if (key === 'name' || key === 'ability' || key === 'entries' || key === 'page') continue;
    if (key === 'additionalSpells' && spellsPerChoice !== undefined) continue;
    if (key === 'skillProficiencies' && skillChoice !== undefined) {
      merged.skillProficiencies = skillChoice;
      continue;
    }
    if (key === 'castGuidance' && !sameJson(key)) {
      const { guidance, lost } = mergeGuidance(entities, abilityKeys);
      if (guidance === undefined) delete merged.castGuidance;
      else merged.castGuidance = guidance;
      if (lost) differs.push(key);
      continue;
    }
    if (!sameJson(key)) {
      delete merged[key];
      differs.push(key);
    }
  }
  if (differs.length > 0) {
    reasons.push(`what differs per choice (${choices.join(', ')}) is kept as text`);
  }
  if (!sameJson('entries')) {
    const text = abilityKeys === undefined ? undefined : abilityText(entities, abilityKeys);
    if (text === undefined) reasons.push('the copies per choice differ in text; the first is kept');
    else merged.entries = text;
  }
  if (spellsPerChoice !== undefined) merged.additionalSpells = spellsPerChoice;
  // Spells any copy left as text, said once of the merged feat.
  const kept = [spellsKept(true), spellsKept(false)];
  const ownReasons = reasons.filter((r) => !kept.includes(r));
  if (group.some((c) => c.result.reasons.some((r) => kept.includes(r)))) {
    ownReasons.push(spellsKept(merged.additionalSpells !== undefined));
  }
  return {
    ...first,
    result: { ...first.result, name: base, entity: merged, reasons: ownReasons },
  };
}

/** A context for converting entries one at a time, as the compendium does. */
export function fc5Context(
  fileName: string,
  more: {
    rulesBooks?: ReadonlySet<string>;
    hasBook?: (code: string) => boolean;
    featSources?: ReadonlyMap<string, readonly FeatRef[]>;
    extraClasses?: ReadonlyMap<string, readonly string[]>;
    officialFeat?: OfficialFeat;
  } = {},
): Fc5Context {
  const ctx: Fc5Context = {
    place: placer(sourceFor(fileName), fileEdition(fileName), more.rulesBooks, more.hasBook),
    featSources: more.featSources ?? new Map(),
  };
  if (more.extraClasses !== undefined) ctx.extraClasses = more.extraClasses;
  if (more.officialFeat !== undefined) ctx.officialFeat = more.officialFeat;
  return ctx;
}

/** Whether the first pass reads an entry of this kind: spells, feats and classes. */
export function fc5Indexes(name: string): boolean {
  return name === 'spell' || name === 'feat' || name === 'class';
}

/**
 * A compendium converted in two passes over its entries, in file order both
 * times. The first ({@link Fc5Converter.index}) reads what converting any
 * entry depends on from the rest of the file: the spells it defines in full,
 * the class lists stubs and starred copies add to them, and its feats,
 * converted and decided. The second ({@link Fc5Converter.convert}) converts
 * each entry, so a reader that goes entry by entry can let each go once
 * converted. Every entry of the first pass comes before any of the second.
 */
export interface Fc5Converter {
  /** First pass. Reads spells, feats and classes ({@link fc5Indexes}); other entries may come as stubs. */
  index(el: XmlElement): void;
  /** Second pass: every entry, whole. */
  convert(el: XmlElement): void;
  /** The file and its report. */
  finish(): ConversionResult;
}

/** A starred copy or a stub, for the class lists it adds to a spell. */
interface SpellCopy {
  name: string;
  edition: RulesVersion | undefined;
  classes: string | undefined;
  stub: boolean;
}

export function fc5Converter(opts: ConvertOptions): Fc5Converter {
  const fileSource = sourceFor(opts.fileName);
  // The class lists that stubs and starred copies add to spells, filled in
  // between the passes; the context hands them to the spells it converts.
  const extra = new Map<string, string[]>();
  const featSources = new Map<string, FeatRef[]>();
  const ctx = fc5Context(opts.fileName, {
    featSources,
    extraClasses: extra,
    ...(opts.rulesBooks === undefined ? {} : { rulesBooks: opts.rulesBooks }),
    ...(opts.hasBook === undefined ? {} : { hasBook: opts.hasBook }),
    ...(opts.officialFeat === undefined ? {} : { officialFeat: opts.officialFeat }),
  });
  // The spells the file defines in full, by lowercased name, with their level
  // (null when the file gives none), filled in the first pass; then the
  // installed data's, of a level the converter does not know.
  const spellLevels = new Map<string, number | null>();
  const installedSpell = (name: string) =>
    opts.isInstalled !== undefined &&
    (opts.isInstalled('spell', name, '2014') || opts.isInstalled('spell', name, '2024'));
  ctx.spells = {
    level: (name) => {
      const key = spellKey(name);
      return spellLevels.has(key) ? spellLevels.get(key) : installedSpell(name) ? null : undefined;
    },
    // Every spell once the first pass is done, when the installed data is
    // asked and holds every book that prints spells.
    vouches: () =>
      prepared &&
      opts.isInstalled !== undefined &&
      SPELL_BOOKS.every((code) => opts.hasBook?.(code) !== false),
  };
  // The classes the file defines whole, for the spell lists that name them;
  // one the rules have by that name keeps the rules' (`Wizard|PHB`).
  const fileClasses = new Map<string, FileClass>();
  ctx.classes = fileClasses;
  // The option lists of the file's class options, for the classes they are.
  // For colon-less lists (`Monk (Way of the Four Elements Remastered)`), also
  // record the common name prefix of their options (`Elemental Discipline`).
  const optionLists = new Set<string>();
  const listTotals = new Map<string, number>();
  const listPrefixes = new Map<string, Map<string, { display: string; count: number }>>();
  const optionListLabels = new Map<string, string>();
  const classSubclasses = new Map<string, Set<string>>();
  ctx.optionLists = optionLists;
  ctx.optionListLabels = optionListLabels;
  ctx.classSubclasses = classSubclasses;

  // Whether the game data has an entry, when the data holds its book: in its
  // edition anywhere, for a book cited wrongly, or in any book it cites, under
  // its name or one Fight Club words differently. An entry from a book the
  // data does not hold is a printing of its own.
  // What `ask` says of the first way the data could have the entry that it
  // answers: undefined when none.
  const findInstalled = <T>(
    ask: (name: string, edition: RulesVersion, book?: string) => T | undefined,
    kind: ConvertedKind,
    name: string,
    placement: Placement,
    className?: string,
  ): T | undefined => {
    // A subclass is the installed one only on the same class.
    const asked = (n: string) => (className === undefined ? n : subclassKey(n, className));
    const book = placement.book;
    if (book === undefined) return ask(asked(name), placement.edition);
    const held = (code: string | undefined): code is string =>
      code !== undefined && opts.hasBook?.(code) !== false;
    // A free rules text has its entries in the books the data has them under.
    if (!held(book.code)) {
      return book.reference === true ? ask(asked(name), placement.edition) : undefined;
    }
    const own = ask(asked(name), placement.edition);
    if (own !== undefined) return own;
    // In the books it cites, under any name Fight Club gives it (`renames.ts`).
    const codes = [...new Set(placement.books.flatMap((b) => (held(b.code) ? [b.code] : [])))];
    const titles = placement.books.map((b) => b.title);
    for (const n of nameVariants(kind, name, titles)) {
      for (const code of codes) {
        const found = ask(asked(n), placement.edition, code);
        if (found !== undefined) return found;
      }
    }
    // `Changeling, Eberron` citing `Eberron: Forge of the Artificer`: a race
    // qualified only by a word from its cited book's title is that book's race.
    if (kind === 'race' && !name.includes('(')) {
      const comma = name.indexOf(', ');
      const head = comma > 0 ? name.slice(0, comma).trim() : '';
      const qual =
        comma > 0
          ? name
              .slice(comma + 2)
              .trim()
              .toLowerCase()
          : '';
      if (head !== '' && qual !== '' && !qual.includes(' ') && !qual.includes(',')) {
        for (const b of placement.books) {
          if (!held(b.code)) continue;
          const words = b.title.toLowerCase().split(/[^a-z0-9']+/);
          if (words.includes(qual)) {
            const found = ask(asked(head), placement.edition, b.code);
            if (found !== undefined) return found;
          }
        }
      }
    }
    return undefined;
  };
  const installed = (
    kind: ConvertedKind,
    name: string,
    placement: Placement,
    className?: string,
  ): boolean => {
    const check = opts.isInstalled;
    if (check === undefined) return false;
    // Asked with the arguments as given: no book is none, not an undefined one.
    const ask = (...args: [string, RulesVersion, string?]) =>
      check(kind, ...args) ? true : undefined;
    return findInstalled(ask, kind, name, placement, className) === true;
  };

  // The installed spells the file's spells left out as installed put on a
  // class's or subclass's list, by `name|source` of the class and by
  // `class|subclass` of the subclass, lowercased. The kept homebrew ones list
  // them as their own (`classSpells`, `subclassSpells`) at the end, since a
  // spell the converted file lacks cannot carry them.
  const installedOnClass = new Map<string, Set<string>>();
  const installedOnSubclass = new Map<string, Set<string>>();
  const listInstalled = (
    name: string,
    placement: Placement,
    spell: Record<string, unknown>,
  ): boolean => {
    const ask = opts.installedSpellId;
    if (ask === undefined) return false;
    const lists = spell.classes as
      | {
          fromClassList?: { name?: unknown; source?: unknown }[];
          fromSubclass?: { class?: { name?: unknown }; subclass?: { name?: unknown } }[];
        }
      | undefined;
    if (lists === undefined) return false;
    const id = findInstalled(ask, 'spell', name, placement);
    if (id === undefined) return false;
    const add = (on: Map<string, Set<string>>, key: string) => {
      const ids = on.get(key);
      if (ids === undefined) on.set(key, new Set([id]));
      else ids.add(id);
    };
    for (const c of lists.fromClassList ?? []) {
      add(installedOnClass, `${String(c.name)}|${String(c.source)}`.toLowerCase());
    }
    for (const s of lists.fromSubclass ?? []) {
      add(
        installedOnSubclass,
        `${String(s.class?.name)}|${String(s.subclass?.name)}`.toLowerCase(),
      );
    }
    return true;
  };

  const notes: EntryNote[] = [];
  const leave = (c: Converted, status: EntryNote['status'], why: string) =>
    notes.push({ kind: c.tag, name: c.result.name, status, reasons: [why] });

  // A stub whose spell the file lacks, on the installed spell's list when the
  // data has it: whether it was.
  const listStub = (copy: SpellCopy): boolean => {
    if (copy.classes === undefined) return false;
    const lists = readClasses(copy.classes, fileClasses);
    const placement = ctx.place(undefined, copy.edition ?? lists.edition);
    const spell = classListsField(lists, placement.edition);
    return spell !== undefined && listInstalled(copy.name, placement, { classes: spell });
  };

  // First pass. The editions each full spell's name marks (undefined for
  // none), by name, and the copies that add lists to them.
  const isFull = (el: XmlElement) =>
    !isSpellStub(el) &&
    !isStarred(el) &&
    !isClassOption(el) &&
    ritualBase(entryName(childText(el, 'name') ?? '').name) === undefined;
  const fullEditions = new Map<string, Set<RulesVersion | undefined>>();
  const spellCopies: SpellCopy[] = [];
  // Feats before the rest: a background's feat grant names this file's source
  // only for a feat the converted file will hold. Each by its place among the
  // file's feats, which both passes count alike.
  const allFeats: (Converted & { at: number })[] = [];
  let featsIndexed = 0;

  const index = (el: XmlElement): void => {
    if (el.name === 'spell') {
      if (isClassOption(el)) {
        const prefix = optionListPrefix(el);
        for (const list of homebrewOptionLists(el)) {
          optionLists.add(list);
          if (!list.includes(': ')) {
            listTotals.set(list, (listTotals.get(list) ?? 0) + 1);
            if (prefix !== undefined) {
              const counts =
                listPrefixes.get(list) ?? new Map<string, { display: string; count: number }>();
              const key = prefix.toLowerCase();
              const prev = counts.get(key);
              if (prev === undefined) counts.set(key, { display: prefix, count: 1 });
              else prev.count += 1;
              listPrefixes.set(list, counts);
            }
          }
        }
      }
      const named = entryName(childText(el, 'name') ?? '');
      if (isFull(el)) {
        const key = named.name.toLowerCase();
        const level = Number(childText(el, 'level'));
        const levelKey = spellKey(key);
        if (!spellLevels.has(levelKey)) {
          spellLevels.set(levelKey, Number.isInteger(level) ? level : null);
        }
        const editions = fullEditions.get(key);
        if (editions === undefined) fullEditions.set(key, new Set([named.edition]));
        else editions.add(named.edition);
        return;
      }
      const stub = isSpellStub(el);
      if (stub || isStarred(el)) {
        spellCopies.push({
          name: named.name,
          edition: named.edition,
          classes: childText(el, 'classes'),
          stub,
        });
      }
    } else if (el.name === 'class') {
      // Only a class the second pass converts: one with a hit die.
      const hd = classHitDie(el);
      const identity = hd === undefined || Number.isNaN(hd) ? undefined : classIdentity(el, ctx);
      const key = identity?.name.toLowerCase();
      if (identity !== undefined && key !== undefined && !BASE_CLASSES.has(key)) {
        if (!fileClasses.has(key)) {
          fileClasses.set(key, { name: identity.name, source: identity.placement.source.json });
        }
      }
      const rawClassName = identity?.name ?? entryName(childText(el, 'name') ?? '').name;
      if (rawClassName !== '') {
        const classOwner = foldOwner(ownerKey(rawClassName).key);
        const groups = new Set<string>();
        const picks: string[] = [];
        for (const block of childElements(el, 'autolevel')) {
          for (const feat of childElements(block, 'feature')) {
            const raw = childText(feat, 'name');
            if (raw === undefined) continue;
            const fname = splitName(raw)
              .name.replace(/^Level \d{1,2}: /i, '')
              .trim();
            const g = lastGroup(fname);
            if (g !== undefined && g.inner.length <= 120) {
              groups.add(foldOwner(ownerKey(g.inner).key));
            }
            if (hd === undefined || /^yes$/i.test(feat.attrs.optional ?? '')) {
              const colon = fname.indexOf(': ');
              if (colon > 0 && colon <= 60) {
                const sub = fname.slice(colon + 2).trim();
                if (sub !== '' && sub.length <= 120 && !sub.startsWith('(')) picks.push(sub);
              }
            }
          }
        }
        if (picks.length > 0 && groups.size > 0) {
          let subs = classSubclasses.get(classOwner);
          for (const sub of picks) {
            const subKey = foldOwner(ownerKey(sub).key);
            const stripped = subKey.replace(SUBCLASS_PREFIX, '').trim();
            if (groups.has(subKey) || (stripped !== '' && groups.has(stripped))) {
              if (subs === undefined) {
                subs = new Set<string>();
                classSubclasses.set(classOwner, subs);
              }
              subs.add(subKey);
              if (stripped !== '') subs.add(stripped);
            }
          }
        }
      }
    } else if (el.name === 'feat') {
      const at = featsIndexed;
      featsIndexed += 1;
      const result = convertFeat(el, ctx);
      if (!('skip' in result)) allFeats.push({ tag: el.name, result, at });
    }
  };

  // Between the passes.
  let fullSpells = new Set<string>();
  let unmatchedStubs = 0;
  const decided = new Map<number, Converted | undefined>();
  const featNotes = new Map<number, () => void>();
  let prepared = false;

  const prepare = (): void => {
    prepared = true;
    for (const [list, counts] of listPrefixes) {
      const total = listTotals.get(list) ?? 0;
      let best: string | undefined;
      let top = 0;
      for (const { display, count } of counts.values()) {
        if (count > top) {
          top = count;
          best = display;
        }
      }
      if (best !== undefined && total > 0 && top * 2 >= total) optionListLabels.set(list, best);
    }
    listPrefixes.clear();
    listTotals.clear();
    fullSpells = new Set(fullEditions.keys());
    // A feat's spells once every spell is known, before its copies per choice merge.
    for (const { result } of allFeats) {
      // Not from an optional rule at its end, the GM's to allow.
      const text = plainText(beforeVariant(result.entity.entries as Entry[]), { rows: true });
      const spells = readSpellGrants([text], ctx.spells, { prepares: true, firstLevel: '_' });
      if (spells.blocks !== undefined) result.entity.additionalSpells = spells.blocks;
      if (spells.unread) result.reasons.push(spellsKept(spells.blocks !== undefined));
    }
    for (const copy of spellCopies) {
      const editions = fullEditions.get(copy.name.toLowerCase());
      if (editions === undefined) {
        // A stub of an installed spell puts the file's classes on its list
        // (a file holding a class and the lists it adds to the rules' spells).
        if (copy.stub && !listStub(copy)) unmatchedStubs += 1;
        continue;
      }
      const { classes } = copy;
      if (classes === undefined) continue;
      // To the spell of the edition its name or class list marks; else to the
      // spell whose name marks none, as the other editions are marked; else,
      // when it cannot be told, to every one.
      const own = copy.edition ?? readClasses(classes).edition;
      const targets = editions.has(own)
        ? [own]
        : editions.has(undefined)
          ? [undefined]
          : [...editions];
      for (const target of targets) {
        const key = extraClassKey(copy.name, target);
        const list = extra.get(key);
        if (list === undefined) extra.set(key, [classes]);
        else list.push(classes);
      }
    }

    const featKey = (name: string, c: Converted) =>
      `${name.toLowerCase()}|${c.result.placement.source.json}|${c.result.edition}`;
    // A bracket is a choice when it names an ability, or when the book has the
    // feat with more than one: `Ember Fear (Strength)`, but not a lone
    // `Grappler (Revised)`, however often the file repeats it.
    const bracketed = new Map<string, Set<string>>();
    for (const c of allFeats) {
      const group = lastGroup(c.result.name);
      if (group !== undefined) {
        const key = featKey(group.base, c);
        const inners = bracketed.get(key);
        const inner = group.inner.toLowerCase();
        if (inners === undefined) bracketed.set(key, new Set([inner]));
        else inners.add(inner);
      }
    }
    const choiceOf = (c: Converted) => {
      const group = lastGroup(c.result.name);
      if (group === undefined) return undefined;
      const isChoice =
        abilityKey(group.inner) !== undefined ||
        (bracketed.get(featKey(group.base, c))?.size ?? 0) > 1;
      return isChoice ? group : undefined;
    };

    const feats: (Converted & { at: number })[] = [];
    const seenFeat = new Set<string>();
    for (const c of allFeats) {
      const key = featKey(c.result.name, c);
      if (seenFeat.has(key)) {
        featNotes.set(c.at, () => leave(c, 'duplicate', WHY.repeated));
        decided.set(c.at, undefined);
        continue;
      }
      seenFeat.add(key);
      if (installed('feat', c.result.name, c.result.placement)) {
        featNotes.set(c.at, () => leave(c, 'installed', WHY.installed));
        decided.set(c.at, undefined);
        continue;
      }
      const choice = choiceOf(c);
      if (choice !== undefined && installed('feat', choice.base, c.result.placement)) {
        featNotes.set(c.at, () => leave(c, 'installed', WHY.choiceOfficial));
        decided.set(c.at, undefined);
        continue;
      }
      feats.push(c);
    }
    // Homebrew copies per choice, grouped by the feat they split and its book.
    // Where the book has the feat whole too, the copies are left out for it.
    const groups = new Map<string, Converted[]>();
    for (const c of feats) {
      const choice = choiceOf(c);
      if (choice === undefined) continue;
      const key = featKey(choice.base, c);
      const group = groups.get(key);
      if (group === undefined) groups.set(key, [c]);
      else group.push(c);
    }
    // A copy for one already proficient is left out where its plain copy is there.
    const proficient = new Set<Converted>();
    for (const [key, group] of groups) {
      const marked = proficientCopies(group, (c) => choiceOf(c)?.inner ?? '');
      if (marked.size === 0) continue;
      for (const c of marked) proficient.add(c);
      groups.set(
        key,
        group.filter((c) => !marked.has(c)),
      );
    }
    for (const c of feats) {
      const choice = choiceOf(c);
      const key = choice === undefined ? undefined : featKey(choice.base, c);
      const group = key === undefined ? undefined : groups.get(key);
      if (key !== undefined && seenFeat.has(key)) {
        featNotes.set(c.at, () => leave(c, 'duplicate', WHY.choiceWhole));
        decided.set(c.at, undefined);
      } else if (choice === undefined || group === undefined || group.length < 2) {
        decided.set(c.at, c);
        addFeatSource(featSources, c.result.name, c.result.placement.source.json);
      } else if (group[0] === c) {
        decided.set(c.at, mergeChoices(group, choice.base));
        addFeatSource(featSources, choice.base, c.result.placement.source.json);
      } else if (proficient.has(c)) {
        featNotes.set(c.at, () => leave(c, 'duplicate', WHY.choiceProficient));
        decided.set(c.at, undefined);
      } else {
        featNotes.set(c.at, () => leave(c, 'duplicate', WHY.choice));
        decided.set(c.at, undefined);
      }
    }
    // Decided: nothing more is read from them.
    allFeats.length = 0;
    spellCopies.length = 0;
  };

  // Second pass.
  const out: Record<ConvertedKind, Record<string, unknown>[]> = {
    spell: [],
    item: [],
    feat: [],
    optionalfeature: [],
    background: [],
    race: [],
    class: [],
    classFeature: [],
    subclass: [],
    subclassFeature: [],
  };
  const sources = new Map<string, HomebrewSource>();
  const seen = new Set<string>();
  const leftOut = new Map<string, number>();
  const unknown = new Map<string, number>();
  // Each kept class option the file stores as a spell: those on no official
  // list, and no list a kept class or subclass offers, are reported.
  const storedOptions: Record<string, unknown>[] = [];
  const storedOptionNotes = new WeakMap<Record<string, unknown>, EntryNote>();
  let featsConverted = 0;

  // The class each class entry's subclasses go on, by its key in `seen`, and
  // by name and edition for a `<class>` that only adds subclasses. Those wait
  // for the end of the file, so the class they add to can come after them.
  // Each is found when first asked for: a class with no subclasses asks the
  // installed data nothing more.
  type Binding = () => ClassBinding | undefined;
  const bindings = new Map<string, Binding>();
  const bindingsByName = new Map<string, Binding>();
  const once = (find: Binding): Binding => {
    let found: { bound: ClassBinding | undefined } | undefined;
    return () => {
      found ??= { bound: find() };
      return found.bound;
    };
  };
  const additions: ClassAdditions[] = [];

  /**
   * The installed class of a name in an edition, as its subclasses name it:
   * by its own book, which the game data says. With no game data, a rules
   * class is its core book's. A caller that checks entries but cannot look a
   * class up gets the core book's, when the data has the class there.
   */
  const officialClass = (name: string, edition: RulesVersion): ClassBinding | undefined => {
    const core = edition === '2024' ? 'XPHB' : 'PHB';
    if (opts.officialClass !== undefined) {
      const found = opts.officialClass(name, edition);
      return found === undefined ? undefined : { className: found.name, classSource: found.source };
    }
    const check = opts.isInstalled;
    const known =
      check === undefined
        ? BASE_CLASSES.has(name.toLowerCase())
        : check('class', name, edition, core);
    return known ? { className: name, classSource: core } : undefined;
  };

  // Optional features kept, by name, book and edition: one of each, offered
  // on every list that has it.
  const optionsKept = new Map<string, Record<string, unknown>>();
  const optionKey = (name: string, placement: Placement, edition: RulesVersion) =>
    `${name.toLowerCase()}|${placement.source.json}|${edition}`;
  // Every option kept of a name, book and edition (by `optionKey`): the one
  // under that name, and those named for their label.
  const namesakes = new Map<string, Record<string, unknown>[]>();
  // Options kept from a class's own list, whose prerequisite (or none) is the
  // level the class lists it at, not a rule of the option's.
  const byListing = new WeakSet<Record<string, unknown>>();
  // What the classes' copies of a kept option say, as `sameText` reads it:
  // none yet for one only the file stores.
  const said = new WeakMap<Record<string, unknown>, string>();

  /**
   * Add an option's lists to the one of its name and book kept already;
   * false for none. `listed` is true for a class's own option, whose
   * prerequisite is the level the class lists it at, and which joins only a
   * kept one that says the same (`keepListed` finds it); a stored option's
   * prerequisite is its rule.
   */
  const mergeOption = (
    entity: Record<string, unknown>,
    placement: Placement,
    edition: RulesVersion,
    listed: boolean,
  ): boolean => {
    const had = optionsKept.get(optionKey(String(entity.name), placement, edition));
    if (had === undefined) return false;
    if (listed) said.set(had, sameText(entity.entries));
    // A copy the file stores as a spell, kept first, takes the spells a
    // class's copy reads from its text.
    if (listed && had.additionalSpells === undefined && entity.additionalSpells !== undefined) {
      had.additionalSpells = entity.additionalSpells;
    }
    const types = [...(had.featureType as string[]), ...((entity.featureType ?? []) as string[])];
    had.featureType = [...new Set(types)];
    const was = had.prerequisite;
    const now = entity.prerequisite;
    if (!byListing.has(had)) return true;
    if (!listed) {
      // The option's own rule stands over the levels classes list it at.
      if (now === undefined) delete had.prerequisite;
      else had.prerequisite = now;
      byListing.delete(had);
    } else if (was !== undefined && now === undefined) {
      // A class offers it from its list's start.
      delete had.prerequisite;
    } else if (was !== undefined && now !== undefined) {
      // A level each class first offers it at: any of them will do, as a
      // list of prerequisites reads.
      const all = [...(was as unknown[]), ...(now as unknown[])];
      had.prerequisite = [...new Map(all.map((p) => [JSON.stringify(p), p])).values()];
    }
    return true;
  };

  /** Keep an option under its name, one of the namesakes of that name. */
  const keepNamed = (entity: Record<string, unknown>, key: string, placement: Placement): void => {
    optionsKept.set(optionKey(String(entity.name), placement, placement.edition), entity);
    namesakes.set(key, [...(namesakes.get(key) ?? []), entity]);
  };

  /**
   * Keep a class's option, or add it to the one kept of its name that it is:
   * one whose classes' copies say the same, else one only the file stores,
   * which any class's copy is. Two classes' options of one name are one only
   * when they say the same; a totem warrior's `Totem Spirit: Bear` and
   * `Aspect of the Beast: Bear` are two. A new one takes its own name when
   * free, else its label's (`Bear (Aspect of the Beast)`), then that
   * numbered. False when it joined one kept already.
   */
  const keepListed = (o: Fc5Part & { label: string }): boolean => {
    const { entity, placement } = o;
    const name = String(entity.name);
    const key = optionKey(name, placement, placement.edition);
    const kin = namesakes.get(key) ?? [];
    const text = sameText(entity.entries);
    const same =
      kin.find((k) => said.get(k) === text) ?? kin.find((k) => said.get(k) === undefined);
    if (same !== undefined) {
      entity.name = same.name;
      mergeOption(entity, placement, placement.edition, true);
      return false;
    }
    let free = name;
    for (let n = 1; optionsKept.has(optionKey(free, placement, placement.edition)); n++) {
      free = `${name} (${o.label}${n === 1 ? '' : ` ${n}`})`;
    }
    entity.name = free;
    keepNamed(entity, key, placement);
    byListing.add(entity);
    said.set(entity, text);
    return true;
  };

  /**
   * A class's or subclass's options, each once per book and never one the
   * installed data has on its label's official list, which offers that one. Those of
   * a class left out as installed go on its official list of their label;
   * the names of those whose label has none, which nothing offers.
   */
  const keepOptions = (
    options: readonly (Fc5Part & { label: string; official?: string })[],
    ownerKept: boolean,
  ): string[] => {
    const unoffered: string[] = [];
    for (const o of options) {
      const name = String(o.entity.name);
      // Only an official list offers the installed one of its name: a homebrew
      // label's `Defense` is its own, whatever the data's fighting style.
      if (o.official !== undefined && installed('optionalfeature', name, o.placement)) continue;
      if (!ownerKept) {
        if (o.official === undefined) {
          unoffered.push(name);
          continue;
        }
        o.entity.featureType = [o.official];
      }
      // It prints the official one of the name the file gives it, whatever
      // name it is kept under.
      const printed = printingRef('optionalfeature', { name }, o.placement);
      if (!keepListed(o)) continue;
      if (printed !== undefined) o.entity.printingOf = [printed];
      out.optionalfeature.push(o.entity);
      sources.set(o.placement.source.json, o.placement.source);
    }
    return unoffered;
  };

  /**
   * Check a converted entry and keep it, with its parts, or leave it out:
   * once in a book, and never what the installed data has.
   */
  const keep = (c: Converted): 'kept' | 'installed' | 'duplicate' => {
    const { kind, name, placement, entity: e } = c.result;
    // A subclass is its class's: a book may offer one to two classes (Mage of
    // Lorehold, for the bard and the warlock).
    const of = kind === 'subclass' ? `|${String(e.className)}|${String(e.classSource)}` : '';
    const key = `${kind}|${name.toLowerCase()}|${placement.source.json}|${c.result.edition}${of}`;
    if (seen.has(key)) {
      leave(c, 'duplicate', WHY.repeated);
      return 'duplicate';
    }
    seen.add(key);
    const className = kind === 'subclass' ? String(e.className) : undefined;
    if (installed(kind, name, placement, className)) {
      if (kind === 'spell') listInstalled(name, placement, e);
      // Its options go on the installed class's list of their label.
      const unoffered = keepOptions(c.result.options ?? [], false);
      notes.push({
        kind: c.tag,
        name,
        status: 'installed',
        reasons: [
          WHY.installed,
          ...(unoffered.length > 0 ? [WHY.optionsUnoffered(unoffered)] : []),
        ],
      });
      return 'installed';
    }
    if (
      kind === 'optionalfeature' &&
      mergeOption(c.result.entity, placement, c.result.edition, false)
    ) {
      return 'duplicate';
    }
    const entity = withPrinting(kind, c.result.entity, placement);
    out[kind].push(entity);
    if (kind === 'optionalfeature') {
      keepNamed(entity, optionKey(name, placement, c.result.edition), placement);
    }
    sources.set(placement.source.json, placement.source);
    // A class's features come with it, each a printing of the official
    // class's feature when the class is one.
    for (const part of c.result.parts ?? []) {
      if (entity.printingOf !== undefined) withPrinting(part.kind, part.entity, part.placement);
      out[part.kind].push(part.entity);
      sources.set(part.placement.source.json, part.placement.source);
    }
    keepOptions(c.result.options ?? [], true);
    // Its lists are read at the end: a class's list of its name may join them.
    if (kind === 'optionalfeature') storedOptions.push(entity);
    const reasons = [...new Set(c.result.reasons)];
    if (reasons.length > 0) {
      const note: EntryNote = { kind: c.tag, name, status: 'partial', reasons };
      notes.push(note);
      if (kind === 'optionalfeature') storedOptionNotes.set(entity, note);
    }
    return 'kept';
  };

  /** A class's subclasses, each checked on its own, on the class they belong to. */
  const keepSubclasses = (subclasses: SubclassBinder, bound: ClassBinding): void => {
    for (const result of subclasses(bound)) keep({ tag: 'subclass', result });
  };

  /** A class entry's subclasses, on itself when kept, else on the class it stands for. */
  const bindClass = (c: Converted, status: ReturnType<typeof keep>): void => {
    const { name, placement, edition } = c.result;
    const key = `class|${name.toLowerCase()}|${placement.source.json}|${edition}`;
    const binding =
      status === 'kept'
        ? () => ({ className: name, classSource: placement.source.json })
        : status === 'installed'
          ? once(() => officialClass(name, edition))
          : (bindings.get(key) ?? (() => undefined));
    if (!bindings.has(key)) bindings.set(key, binding);
    const byName = `${name.toLowerCase()}|${edition}`;
    if (!bindingsByName.has(byName)) bindingsByName.set(byName, binding);
    const subclasses = c.result.subclasses;
    if (subclasses === undefined) return;
    const bound = binding();
    if (bound === undefined) {
      // Named only for the report: they are not kept.
      const named = subclasses({ className: name, classSource: placement.source.json });
      for (const r of named) {
        notes.push({ kind: 'subclass', name: r.name, status: 'skipped', reasons: [WHY.unbound] });
      }
      return;
    }
    // Fight Club merges entries of one name, so a repeat's subclasses count too.
    keepSubclasses(subclasses, bound);
  };

  const convert = (el: XmlElement): void => {
    if (!prepared) prepare();
    if (el.name === 'feat') {
      const at = featsConverted;
      featsConverted += 1;
      if (decided.has(at)) {
        featNotes.get(at)?.();
        const c = decided.get(at);
        if (c === undefined) return;
        out.feat.push(withPrinting('feat', c.result.entity, c.result.placement));
        sources.set(c.result.placement.source.json, c.result.placement.source);
        const reasons = [...new Set(c.result.reasons)];
        if (reasons.length > 0) {
          notes.push({ kind: 'feat', name: c.result.name, status: 'partial', reasons });
        }
        return;
      }
    }
    if (isSpellStub(el)) return;
    if (el.name === 'class' && classHitDie(el) === undefined) {
      const added = convertClassAdditions(el, ctx);
      if (added === undefined || 'skip' in added) {
        const name = childText(el, 'name') ?? '(no name)';
        const why = added?.skip ?? WHY.noSubclasses;
        notes.push({ kind: 'class', name, status: 'skipped', reasons: [why] });
      } else additions.push(added);
      return;
    }
    const option = isClassOption(el);
    // Element names come from the file, so `constructor` is not a converter.
    const converter = option
      ? convertClassOption
      : Object.hasOwn(CONVERTERS, el.name)
        ? CONVERTERS[el.name]
        : undefined;
    if (converter === undefined) {
      const counts = Object.hasOwn(LEFT_OUT, el.name) ? leftOut : unknown;
      counts.set(el.name, (counts.get(el.name) ?? 0) + 1);
      return;
    }
    const result = converter(el, ctx);
    if ('skip' in result) {
      const name = childText(el, 'name') ?? '(no name)';
      notes.push({ kind: el.name, name, status: 'skipped', reasons: [result.skip] });
      return;
    }
    const c: Converted = { tag: el.name, result };
    const { kind, name, placement } = result;

    if (kind === 'spell' && isStarred(el)) {
      if (fullSpells.has(name.toLowerCase())) {
        leave(c, 'duplicate', WHY.starred);
        return;
      }
      if (installed('spell', name, placement)) {
        listInstalled(name, placement, result.entity);
        leave(c, 'installed', WHY.starredOfficial);
        return;
      }
    }
    const ritual = kind === 'spell' ? ritualBase(name) : undefined;
    if (ritual !== undefined) {
      if (fullSpells.has(ritual.toLowerCase())) {
        leave(c, 'duplicate', WHY.ritual);
        return;
      }
      if (installed('spell', ritual, placement)) {
        listInstalled(ritual, placement, result.entity);
        leave(c, 'installed', WHY.ritualOfficial);
        return;
      }
    }

    const status = keep(c);
    if (kind === 'class') bindClass(c, status);
  };

  /**
   * The subclasses a `<class>` with no hit die adds: to a class of its name
   * the file has, else to the rules' class of that name.
   */
  const keepAdditions = (): void => {
    for (const added of additions) {
      const key = `${added.name.toLowerCase()}|${added.edition}`;
      const other = added.edition === '2024' ? '2014' : '2024';
      const bound =
        bindingsByName.get(key)?.() ??
        officialClass(added.name, added.edition) ??
        bindingsByName.get(`${added.name.toLowerCase()}|${other}`)?.();
      // What it holds besides its subclasses.
      if (added.reasons.length > 0) {
        const status = bound === undefined ? 'skipped' : 'partial';
        notes.push({ kind: 'class', name: added.name, status, reasons: added.reasons });
      }
      if (bound !== undefined) {
        keepSubclasses(added.subclasses, bound);
        continue;
      }
      const named = added.subclasses({ className: added.name, classSource: fileSource.json });
      for (const r of named) {
        notes.push({ kind: 'subclass', name: r.name, status: 'skipped', reasons: [WHY.noClass] });
      }
    }
    additions.length = 0;
  };

  const finish = (): ConversionResult => {
    if (!prepared) prepare();
    keepAdditions();
    const warnings: string[] = [];
    if (unmatchedStubs > 0) {
      warnings.push(
        `${unmatchedStubs} spell ${unmatchedStubs === 1 ? 'entry' : 'entries'} left out: ${unmatchedStubs === 1 ? 'it only adds' : 'they only add'} class lists to spells this file does not include.`,
      );
    }
    const offered = new Set<string>();
    for (const e of [...out.class, ...out.subclass]) {
      const progression = Array.isArray(e.optionalfeatureProgression)
        ? (e.optionalfeatureProgression as { featureType?: unknown }[])
        : [];
      for (const p of progression) {
        for (const t of Array.isArray(p.featureType) ? p.featureType : []) offered.add(String(t));
      }
    }
    // A list's owner as its name gives it, tags and standard subclass prefixes normalized.
    const ownerOf = (name: string) => normalizeOwnerKey(ownerKey(name).key);
    const hosts = new Set<string>();
    const classHosts = new Set(
      out.class.flatMap((c) =>
        ownerKeys(String(c.name), String(c.name), fileClasses).flatMap((k) => [
          foldOwner(k),
          normalizeOwnerKey(k),
        ]),
      ),
    );
    for (const c of classHosts) hosts.add(c);
    for (const s of out.subclass) {
      const className = String(s.className);
      for (const key of ownerKeys(`${className} (${String(s.name)})`, className, fileClasses)) {
        hosts.add(foldOwner(key));
        hosts.add(normalizeOwnerKey(key));
      }
    }

    // Ranked options (`{@b Level:} N` with N >= 2) whose offering class or
    // subclass prints a rank-to-class-level table (`Level | Mutation Level`):
    // upgrade the rank into a real class-level prerequisite and clear its
    // text-only note on that exact option.
    const rankedNote = /^its level \((\d+)\) is kept as text; nothing stops an earlier pick$/;
    const rankTables = new Map<string, Map<number, number> | undefined>();
    const hostEntries = new Map<string, unknown[]>();
    const addHostEntries = (key: string, entries: unknown) => {
      if (entries === undefined) return;
      const arr = hostEntries.get(key);
      if (arr === undefined) hostEntries.set(key, [entries]);
      else arr.push(entries);
    };
    interface RankHost {
      tableKey: string;
      className: string;
      label: string;
    }
    const offeredBy = new Map<string, RankHost[]>();
    const addOfferedBy = (entity: Record<string, unknown>, tableKey: string, className: string) => {
      const progs = Array.isArray(entity.optionalfeatureProgression)
        ? (entity.optionalfeatureProgression as { name?: unknown; featureType?: unknown }[])
        : [];
      for (const p of progs) {
        const label = typeof p.name === 'string' ? p.name : '';
        for (const t of Array.isArray(p.featureType) ? p.featureType : []) {
          const ft = String(t);
          const arr = offeredBy.get(ft);
          const info: RankHost = { tableKey, className, label };
          if (arr === undefined) offeredBy.set(ft, [info]);
          else arr.push(info);
        }
      }
    };
    for (const c of out.class) {
      const key = `class|${String(c.name)}|${String(c.source)}`.toLowerCase();
      addHostEntries(key, (c.fluff as { entries?: unknown } | undefined)?.entries);
      addOfferedBy(c, key, String(c.name));
    }
    for (const f of out.classFeature) {
      const key = `class|${String(f.className)}|${String(f.classSource)}`.toLowerCase();
      addHostEntries(key, f.entries);
    }
    for (const s of out.subclass) {
      const shortName = String(s.shortName ?? s.name);
      const key =
        `subclass|${String(s.className)}|${String(s.classSource)}|${shortName}|${String(s.source)}`.toLowerCase();
      addHostEntries(key, (s.fluff as { entries?: unknown } | undefined)?.entries);
      addOfferedBy(s, key, String(s.className));
    }
    for (const f of out.subclassFeature) {
      const key =
        `subclass|${String(f.className)}|${String(f.classSource)}|${String(f.subclassShortName)}|${String(f.subclassSource)}`.toLowerCase();
      addHostEntries(key, f.entries);
    }
    const findRankTable = (tableKey: string, label: string): Map<number, number> | undefined => {
      const cacheKey = `${tableKey}|${label.toLowerCase()}`;
      if (rankTables.has(cacheKey)) return rankTables.get(cacheKey);
      const labelWords = label
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .map(rankLabelRoot)
        .filter((w) => w.length >= 3 && !RANK_LABEL_STOP.has(w));
      if (labelWords.length === 0) {
        rankTables.set(cacheKey, undefined);
        return undefined;
      }
      const entryLists = hostEntries.get(tableKey) ?? [];
      const tables: Record<string, unknown>[] = [];
      const walk = (v: unknown) => {
        if (Array.isArray(v)) v.forEach(walk);
        else if (v !== null && typeof v === 'object') {
          const o = v as Record<string, unknown>;
          if (o.type === 'table') tables.push(o);
          walk(o.entries);
          walk(o.items);
        }
      };
      for (const list of entryLists) walk(list);
      for (const table of tables) {
        const cols = Array.isArray(table.colLabels) ? table.colLabels.map(String) : [];
        if (cols.length < 2 || !/\blevel\b/i.test(cols[0] ?? '')) continue;
        const colIdx = cols.findIndex((col, i) => {
          if (i === 0 || !/\blevel\b/i.test(col)) return false;
          const colWords = col
            .toLowerCase()
            .split(/[^a-z0-9]+/)
            .filter((cw) => cw !== '');
          return labelWords.some((w) =>
            colWords.some((cw) => cw.startsWith(w) || rankLabelRoot(cw) === w),
          );
        });
        if (colIdx < 0) continue;
        const map = new Map<number, number>();
        for (const row of Array.isArray(table.rows) ? table.rows : []) {
          if (!Array.isArray(row)) continue;
          const clsLv = Number.parseInt(String(row[0] ?? ''), 10);
          const rank = Number.parseInt(String(row[colIdx] ?? ''), 10);
          if (
            Number.isInteger(clsLv) &&
            clsLv >= 1 &&
            clsLv <= 20 &&
            Number.isInteger(rank) &&
            rank >= 1 &&
            rank <= 9
          ) {
            const prev = map.get(rank);
            if (prev === undefined || clsLv < prev) map.set(rank, clsLv);
          }
        }
        if (map.size >= 2) {
          rankTables.set(cacheKey, map);
          return map;
        }
      }
      rankTables.set(cacheKey, undefined);
      return undefined;
    };
    const resolvedNotes = new Set<EntryNote>();
    for (const option of storedOptions) {
      const firstEntry = Array.isArray(option.entries) ? option.entries[0] : undefined;
      if (typeof firstEntry !== 'string' || !/^\{@b Level:\} \d+$/.test(firstEntry)) continue;
      const rank = Number.parseInt(firstEntry.slice('{@b Level:} '.length), 10);
      if (!Number.isInteger(rank) || rank < 2) continue;
      const existingPrereqs = Array.isArray(option.prerequisite)
        ? (option.prerequisite as Record<string, unknown>[])
        : [];
      if (existingPrereqs.some((p) => p.level !== undefined)) continue;
      const types = (option.featureType ?? []) as string[];
      const matched: { unlock: number; className: string }[] = [];
      for (const t of types) {
        for (const hostInfo of offeredBy.get(t) ?? []) {
          const table = findRankTable(hostInfo.tableKey, hostInfo.label);
          const unlock = table?.get(rank);
          if (unlock !== undefined) matched.push({ unlock, className: hostInfo.className });
        }
      }
      if (matched.length === 0) continue;
      const unlocks = new Set(matched.map((m) => m.unlock));
      if (unlocks.size !== 1) continue;
      const [unlock] = unlocks;
      if (unlock === undefined) continue;
      const classNames = [...new Set(matched.map((m) => m.className))];
      const levelReq =
        classNames.length === 1
          ? { level: unlock, class: { name: classNames[0], visible: true } }
          : unlock;
      if (existingPrereqs.length === 0) {
        option.prerequisite = [{ level: levelReq }];
      } else {
        option.prerequisite = existingPrereqs.map((p) => ({ level: levelReq, ...p }));
      }
      const note = storedOptionNotes.get(option);
      if (note !== undefined) resolvedNotes.add(note);
    }
    if (resolvedNotes.size > 0) {
      for (let i = notes.length - 1; i >= 0; i -= 1) {
        const n = notes[i];
        if (n === undefined || !resolvedNotes.has(n)) continue;
        const kept = n.reasons.filter((r) => !rankedNote.test(r));
        if (kept.length === 0) notes.splice(i, 1);
        else n.reasons = kept;
      }
    }
    // Of a class or subclass the file converts, or stored with no class's
    // name: nothing says how many to pick. Else its class is not converted.
    const uncounted = { total: 0, lists: new Set<string>() };
    const hostless = { total: 0, lists: new Set<string>() };
    for (const option of storedOptions) {
      const types = (option.featureType ?? []) as string[];
      if (isOnOfficialList(option) || types.some((t) => offered.has(t))) continue;
      // A list stored as a subclass's (`Fighter (Gunslinger)`) is that
      // subclass's; one with an author's tag (`Combo Actions (Ryoko)`) is bare;
      // colon-less `Class (Label)` for a converted class is uncounted unless
      // its options carry a different prefix marking an unconverted subclass.
      const counted = types.some((t) => {
        const colon = t.indexOf(': ');
        if (colon > 0) return hosts.has(ownerOf(t.slice(0, colon)));
        const full = ownerOf(t);
        if (hosts.has(full)) return true;
        const head = ownerOf(t.slice(0, Math.max(0, t.indexOf(' ('))));
        const ofClass = BASE_CLASSES.has(head) || classHosts.has(head);
        if (!ofClass) return true;
        const group = lastGroup(full);
        if (group !== undefined && classHosts.has(group.base)) {
          const prefix = optionListLabels.get(t);
          const isSubclassList =
            prefix !== undefined &&
            stem(prefix) !== stem(group.inner) &&
            stem(prefix) !== stem(group.inner.replace(/ options?$/i, ''));
          if (!isSubclassList) return true;
        }
        return false;
      });
      const into = counted ? uncounted : hostless;
      into.total += 1;
      for (const t of types) into.lists.add(t);
    }
    const listed3 = (lists: string[]) =>
      `${lists.slice(0, 3).join('; ')}${lists.length > 3 ? `, and ${lists.length - 3} more lists` : ''}`;
    const library = (total: number) =>
      `${total === 1 ? 'It is' : 'They are'} in the Library under Optional features, but no character can pick ${total === 1 ? 'it' : 'them'} yet.`;
    if (uncounted.total > 0) {
      const { total } = uncounted;
      const lists = [...uncounted.lists];
      warnings.push(
        `${total} class ${total === 1 ? 'option is' : 'options are'} on ${lists.length === 1 ? 'a list' : 'lists'} no class in this file says how many to pick from (${listed3(lists)}). ${library(total)}`,
      );
    }
    if (hostless.total > 0) {
      const { total } = hostless;
      const lists = [...hostless.lists];
      warnings.push(
        `${total} class ${total === 1 ? 'option is' : 'options are'} for ${lists.length === 1 ? 'a class' : 'classes'} this app cannot convert yet (${listed3(lists)}). ${library(total)}`,
      );
    }
    for (const [name, count] of leftOut) {
      const what = LEFT_OUT[name];
      if (what !== undefined) {
        warnings.push(`${count} ${count === 1 ? name : what.plural} left out: ${what.why}.`);
      }
    }
    for (const [name, count] of unknown) {
      warnings.push(
        `${count} <${name}> ${count === 1 ? 'element' : 'elements'} left out: not part of this format.`,
      );
    }

    // A kept class or homebrew subclass lists the installed spells the file
    // puts on it. A printing of an official subclass is left as the official
    // one: its spells come with that one (a domain's, say).
    for (const e of out.class) {
      const ids = installedOnClass.get(`${String(e.name)}|${String(e.source)}`.toLowerCase());
      if (ids !== undefined) e.classSpells = [...ids];
    }
    for (const e of out.subclass) {
      if (e.printingOf !== undefined) continue;
      const ids = installedOnSubclass.get(`${String(e.className)}|${String(e.name)}`.toLowerCase());
      if (ids !== undefined) e.subclassSpells = [...ids];
    }
    giveNamedClassLists(out, (name) => {
      const key = name.trim();
      if (BASE_CLASSES.has(key)) return key.replace(/\b[a-z]/g, (c) => c.toUpperCase());
      return fileClasses.get(key)?.name;
    });

    const converted: Partial<Record<ConvertedKind, number>> = {};
    const json: Record<string, unknown> = {
      _meta: {
        // A homebrew file needs a source even when nothing in it is kept.
        sources: sources.size > 0 ? [...sources.values()] : [fileSource],
        convertedFrom: {
          format: FC5_FORMAT,
          converterVersion: FC5_CONVERTER_VERSION,
          fileName: opts.fileName,
        },
      },
    };
    for (const kind of KIND_ORDER) {
      if (out[kind].length === 0) continue;
      json[kind] = out[kind];
      converted[kind] = out[kind].length;
    }

    const report: ConversionReport = {
      format: FC5_FORMAT,
      formatName: FC5_FORMAT_NAME,
      converterVersion: FC5_CONVERTER_VERSION,
      converted,
      notes,
      warnings,
    };
    return { json, report };
  };

  return { index, convert, finish };
}

export function convertFc5Compendium(root: XmlElement, opts: ConvertOptions): ConversionResult {
  const elements = childElements(root);
  const converter = fc5Converter(opts);
  for (const el of elements) converter.index(el);
  for (const el of elements) converter.convert(el);
  return converter.finish();
}
