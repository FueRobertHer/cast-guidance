/**
 * Class options Fight Club stores as spells: Eldritch Invocations, Battle
 * Master maneuvers, Metamagic options, and the options of third-party classes
 * (a Blood Hunter's mutagens, a Warmage's tricks). They have no school of
 * magic, and their `<classes>` names an option list rather than a spell list:
 * `Eldritch Invocations`, `Maneuver Options [5.5e]`, `Blood Hunter (Order of
 * the Mutant): Mutagens`.
 *
 * They become 5etools optional features. One on an official list gets that
 * list's 5etools feature type (`EI`, `MV:B`, `MM`…) and loses the list's name
 * prefix (`Invocation: Agonizing Blast` is `Agonizing Blast`), so the class
 * option pickers offer it beside the official options. One on any other list
 * keeps its full name and takes the list's name as its feature type: no class
 * the app has reads it yet, but it is in the Library and ready for one.
 */

import type { RulesVersion } from '../../data5e/rulesVersion';
import { childText, childTexts, type XmlElement } from '../xml';
import {
  citationEntry,
  type Fc5Context,
  type Fc5Result,
  placeEntity,
  placeMarked,
} from './context';
import { type Entry, entryName, inlineText, markerEdition, own, readText, splitName } from './text';

/** The classes a plain spell list names. */
export const BASE_CLASSES: ReadonlySet<string> = new Set([
  'artificer',
  'barbarian',
  'bard',
  'cleric',
  'druid',
  'fighter',
  'monk',
  'paladin',
  'ranger',
  'rogue',
  'sorcerer',
  'warlock',
  'wizard',
]);

interface OfficialList {
  featureType: string;
  className: string;
}

/** Fight Club's names for the official option lists, lowercased, markers off. */
const OFFICIAL_LISTS: Record<string, OfficialList> = {
  'eldritch invocations': { featureType: 'EI', className: 'Warlock' },
  'maneuver options': { featureType: 'MV:B', className: 'Fighter' },
  maneuvers: { featureType: 'MV:B', className: 'Fighter' },
  'metamagic options': { featureType: 'MM', className: 'Sorcerer' },
  'fighter (arcane archer)': { featureType: 'AS', className: 'Fighter' },
  'fighter (arcane archer): arcane shot': { featureType: 'AS', className: 'Fighter' },
  'fighter (arcane archer): arcane shot options': { featureType: 'AS', className: 'Fighter' },
  'artificer infusions': { featureType: 'AI', className: 'Artificer' },
  'monk (way of the four elements)': { featureType: 'ED', className: 'Monk' },
  'fighter (rune knight)': { featureType: 'RN', className: 'Fighter' },
};

/**
 * The official lists an option's name prefix names, for an option whose
 * `<classes>` names none (`Invocation: Cloak of the Raven (HB)` with no
 * classes): the prefix is the list's, as Fight Club names its official options.
 */
const OFFICIAL_PREFIXES: Record<string, OfficialList> = {
  invocation: { featureType: 'EI', className: 'Warlock' },
  'eldritch invocation': { featureType: 'EI', className: 'Warlock' },
  metamagic: { featureType: 'MM', className: 'Sorcerer' },
  maneuver: { featureType: 'MV:B', className: 'Fighter' },
  infusion: { featureType: 'AI', className: 'Artificer' },
  'arcane shot': { featureType: 'AS', className: 'Fighter' },
};

/** The official list a classless option's name prefix names, or undefined. */
function prefixList(name: string): OfficialList | undefined {
  const prefix = /^([^:]{1,40}): \S/.exec(name)?.[1];
  return prefix === undefined ? undefined : own(OFFICIAL_PREFIXES, prefix.trim().toLowerCase());
}

/**
 * Whether an entry is an option that names no list: no `<classes>` (or an
 * empty one), level 0 or 1, no school of magic, and a name an official list's
 * prefix opens. A spell that lost its school keeps its lists, or no prefix.
 */
function isClasslessOption(el: XmlElement, name: string): boolean {
  if ((childText(el, 'classes') ?? '').trim() !== '') return false;
  if ((childText(el, 'school') ?? '').trim() !== '') return false;
  const level = Number(childText(el, 'level') ?? 0);
  return (level === 0 || level === 1) && prefixList(name) !== undefined;
}

/** Split at commas outside brackets: `A (x, y), B` is `A (x, y)` and `B`. */
function topLevelParts(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of text) {
    if (ch === '(') depth += 1;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
    } else current += ch;
  }
  parts.push(current.trim());
  return parts.filter((p) => p !== '');
}

/** A list name without its edition markers, wherever they sit: `Fighter [5.5e] (Rune Knight)`. */
function withoutMarkers(text: string): string {
  return text
    .replace(/\[[^[\]]{1,12}\]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/ (?=[),:])/g, '')
    .trim();
}

/** A `<classes>` part as a lookup key: `Fighter [5.5e] (Arcane Archer)` as `fighter (arcane archer)`. */
function listKey(part: string): string {
  return withoutMarkers(part)
    .replace(/\s*\(UA\)$/i, '')
    .toLowerCase();
}

/** Fight Club's spell lists that are not a class's: `School: Evocation`, `Ritual Caster`. */
function isSpellList(key: string): boolean {
  return (
    BASE_CLASSES.has(key) ||
    key.startsWith('school:') ||
    key === 'ritual caster' ||
    key === 'touch spells'
  );
}

/** `cleric (forge)`: a subclass's spell list, not an option list. */
const SUBCLASS_LIST = /^([a-z]+) \([^():]*\)$/;

/**
 * Whether a `<classes>` part names an option list rather than a spell list. A
 * subclass's list can be either (`Cleric (Forge)` spells, `Fighter
 * (Gunslinger)` trick shots), so it counts as one for an entry named for its
 * list.
 */
function isOptionList(key: string, listNamed: boolean): boolean {
  if (own(OFFICIAL_LISTS, key) !== undefined) return true;
  if (isSpellList(key)) return false;
  const sub = SUBCLASS_LIST.exec(key);
  return listNamed || !(sub !== null && BASE_CLASSES.has(sub[1] ?? ''));
}

/**
 * Whether a `<spell>` is a class option: a level 0 or 1 entry whose
 * `<classes>` names option lists only. Most have no school of magic; a spell
 * that only lost its school keeps being a spell, as its lists are spell lists
 * (`Wizard`, `Cleric (Forge)`). Some that work like spells keep their school:
 * an option on an official list (`Arcane Shot: Banishing Arrow`, `Infusion:
 * Enhanced Defense`, `Elemental Discipline: Breath of Winter`), and one named
 * for its list (`Splicer Augment: Amphibious`). One at a higher level is an
 * option only as {@link isRankedOption} has it. A starred copy of a spell
 * (`Burning Hands*`) is never one. Nor is one with no `<classes>`, unless its
 * name's prefix names an official list ({@link isClasslessOption}).
 */
export function isClassOption(el: XmlElement): boolean {
  if (el.name !== 'spell') return false;
  const name = splitName(childText(el, 'name') ?? '').name;
  if (name.endsWith('*')) return false;
  if (isClasslessOption(el, name)) return true;
  const classes = childText(el, 'classes');
  if (classes === undefined) return false;
  const level = Number(childText(el, 'level') ?? 0);
  const listNamed = /^[^:]{1,40}: \S/.test(name);
  const keys = topLevelParts(classes).map(listKey);
  if (keys.length === 0 || !keys.every((key) => isOptionList(key, listNamed))) return false;
  const school = (childText(el, 'school') ?? '') !== '';
  if (!(level === 0 || level === 1)) {
    return Number.isInteger(level) && level >= 2 && !school && isRankedOption(name, keys);
  }
  if (!school) return true;
  return listNamed || keys.every((key) => own(OFFICIAL_LISTS, key) !== undefined);
}

/** A label's singular, lowercased: `draconic powers` and `Draconic Power` alike. */
function labelKey(label: string): string {
  return label
    .trim()
    .toLowerCase()
    .replace(/(?<=x|ch|sh|ss)es$/, '')
    .replace(/ies$/, 'y')
    .replace(/(?<=[^s])s$/, '');
}

/**
 * Whether an entry at level 2 or more is still a class option: one named for
 * its list, on lists of a class's own that the name's prefix is the label of
 * (`Draconic Power: Wings of Wind` on `Dragonblade (Tanares): Draconic
 * Powers`), its level a rank of power rather than a spell's.
 */
function isRankedOption(name: string, keys: readonly string[]): boolean {
  const prefix = /^([^:]{1,40}): \S/.exec(name)?.[1];
  if (prefix === undefined) return false;
  return keys.every((key) => {
    const label = /^[^:]{1,60}: (.{1,120})$/.exec(key)?.[1];
    return label !== undefined && labelKey(label) === labelKey(prefix);
  });
}

/** `Invocation: Agonizing Blast` as `Agonizing Blast`; a name with no such prefix as it is. */
function withoutPrefix(name: string): string {
  const colon = name.indexOf(': ');
  if (colon <= 0 || colon > 40) return name;
  const rest = name.slice(colon + 2).trim();
  return rest === '' ? name : rest;
}

const PREREQUISITE = /^\s*Prerequisites?:\s*(\S.*)$/i;
const BARE_LEVEL =
  /^(?:level (\d{1,2})\+?|(\d{1,2})(?:st|nd|rd|th)[- ]level)(?:\s+(?:or higher|required))?$/i;
const PACT_CLAUSE = /^(?:the\s+)?Pact of the (Blade|Chain|Tome|Talisman)(?: feature| boon)?$/i;
const AUXILIARY_PREFIX = /^Auxiliary Level:\s*/i;
const BOOK_EDITION_TAG = /^(?:ua|tp|hb|legacy|2014|2024)$/i;
const INLINE_BOOK_TAG = /\s*\((?:ua|tp|hb|legacy|2014|2024)\)/gi;
/** "Level 5+ Warlock", "5th-level Blood Hunter", "7th Level Warmage (Valda)", "5th level (Warmage)". */
const LEVEL_THEN_CLASS =
  /^(?:level (\d{1,2})\+?|(\d{1,2})(?:st|nd|rd|th)[- ]level) (?:\(([a-z][a-z' -]{1,30})\)|([a-z][a-z' -]{1,30}?)(?: \(([^()]{1,60}(?:\([^()]{1,20}\))?)\))?)(?:\s+(?:or higher|required))?$/i;
/** "Warlock Level 5+", "Warmage (Valda) Level 9+", "Warlock level 5 or higher". */
const CLASS_THEN_LEVEL =
  /^([a-z][a-z' -]{1,30}?)(?: \(([^()]{1,60}(?:\([^()]{1,20}\))?)\))? level (\d{1,2})\+?(?:\s+(?:or higher|required))?$/i;
const CLASSES = [
  'Artificer',
  'Barbarian',
  'Bard',
  'Cleric',
  'Druid',
  'Fighter',
  'Monk',
  'Paladin',
  'Ranger',
  'Rogue',
  'Sorcerer',
  'Warlock',
  'Wizard',
];

/**
 * A class level clause's level, class, and any non-book parenthesized
 * qualifier (subclass, Pact Boon, etc.), for a class of the rules, the list's
 * own, or any extra known class names from the option's lists / file.
 */
function classLevel(
  text: string,
  className: string | undefined,
  extraClasses: readonly string[] = [],
): { level: number; className: string; qualifier?: string } | undefined {
  const first = LEVEL_THEN_CLASS.exec(text);
  const second = first === null ? CLASS_THEN_LEVEL.exec(text) : null;
  const level = Number(first?.[1] ?? first?.[2] ?? second?.[3]);
  const word = (first?.[3] ?? first?.[4] ?? second?.[1] ?? '').trim().toLowerCase();
  const rawQual = (first?.[5] ?? second?.[2])?.trim();
  if (word === '' || !Number.isInteger(level) || level < 1 || level > 20) return undefined;
  const pool = [...CLASSES, ...(className === undefined ? [] : [className]), ...extraClasses];
  let name = pool.find((c) => c.toLowerCase() === word);
  if (name === undefined) {
    const qualified = pool.find((c) => {
      const idx = c.indexOf(' (');
      return idx > 0 && c.slice(0, idx).toLowerCase() === word;
    });
    if (qualified !== undefined) name = qualified.slice(0, qualified.indexOf(' ('));
  }
  if (name === undefined) return undefined;
  if (rawQual === undefined || rawQual === '' || BOOK_EDITION_TAG.test(rawQual)) {
    return { level, className: name };
  }
  const strippedQual = rawQual.replace(INLINE_BOOK_TAG, '').trim();
  const fullCandidates = new Set([
    `${word} (${rawQual.toLowerCase()})`,
    ...(strippedQual !== '' ? [`${word} (${strippedQual.toLowerCase()})`] : []),
  ]);
  const isQualifiedClass = pool.some((c) => {
    const lower = c.toLowerCase();
    const cleaned = lower.replace(INLINE_BOOK_TAG, '').trim();
    return fullCandidates.has(lower) || fullCandidates.has(cleaned);
  });
  return isQualifiedClass
    ? { level, className: name }
    : { level, className: name, qualifier: rawQual };
}

/** Extract the base class name from an option list string (e.g. `Blood Hunter (Alt): Mutagens` -> `Blood Hunter`). */
function listOwnerClassName(list: string): string | undefined {
  const bare = withoutMarkers(list).replace(AUXILIARY_PREFIX, '').trim();
  const beforeColon = bare.includes(': ') ? bare.slice(0, bare.indexOf(': ')) : bare;
  const beforeParen = beforeColon.includes(' (')
    ? beforeColon.slice(0, beforeColon.indexOf(' ('))
    : beforeColon;
  const name = beforeParen.trim();
  return /^[A-Za-z][A-Za-z' -]{1,30}$/.test(name) ? name : undefined;
}

/**
 * `Prerequisite:` lines into 5etools' shape: a level (of the list's class,
 * when the list is official or names one class, or of a class the line names),
 * a warlock pact, and anything else as `other` text. The engine enforces the
 * level and shows the rest.
 */
export function readOptionPrerequisite(
  lines: readonly string[],
  className: string | undefined,
  extraClasses: readonly string[] = [],
): Record<string, unknown>[] | undefined {
  if (lines.length === 0) return undefined;
  const out: Record<string, unknown> = {};
  const other: string[] = [];
  for (const line of lines) {
    for (const clause of line.split(/[,;]/)) {
      const text = clause.trim().replace(/\.$/, '');
      if (text === '') continue;
      const bare = BARE_LEVEL.exec(text);
      const pact = PACT_CLAUSE.exec(text);
      const classed = classLevel(text, className, extraClasses);
      if (classed !== undefined) {
        out.level = { level: classed.level, class: { name: classed.className, visible: true } };
        if (classed.qualifier !== undefined) {
          const qualPact = PACT_CLAUSE.exec(classed.qualifier);
          if (qualPact !== null) {
            const p = qualPact[1] ?? '';
            out.pact = p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();
          } else {
            other.push(classed.qualifier);
          }
        }
      } else if (bare !== null) {
        const n = Number(bare[1] ?? bare[2]);
        if (Number.isInteger(n) && n >= 1 && n <= 20) {
          out.level =
            className === undefined ? n : { level: n, class: { name: className, visible: true } };
        } else other.push(text);
      } else if (pact !== null) {
        const p = pact[1] ?? '';
        out.pact = p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();
      } else other.push(text);
    }
  }
  if (other.length > 0) out.other = other.join(', ');
  return [out];
}

/** The fields the file gives a class option that a 5etools optional feature has no field for. */
const SPELL_FIELDS: readonly [string, string][] = [
  ['time', 'Casting Time'],
  ['range', 'Range'],
  ['components', 'Components'],
  ['duration', 'Duration'],
];

export function convertClassOption(el: XmlElement, ctx: Fc5Context): Fc5Result {
  const rawName = childText(el, 'name');
  if (rawName === undefined) return { skip: 'it has no name' };
  const lists = topLevelParts(childText(el, 'classes') ?? '');
  const official: OfficialList[] = [];
  const types = new Set<string>();
  const marks: { edition?: RulesVersion; mixed?: boolean } = {};
  for (const list of lists) {
    for (const marker of list.matchAll(/\[([^[\]]{1,12})\]/g)) {
      const edition = markerEdition(marker[1] ?? '');
      if (edition === undefined) continue;
      if (marks.edition === undefined) marks.edition = edition;
      else if (marks.edition !== edition) marks.mixed = true;
    }
    const bare = withoutMarkers(list);
    const known = own(OFFICIAL_LISTS, listKey(list));
    if (known !== undefined) official.push(known);
    types.add(known?.featureType ?? bare);
  }

  const named = entryName(rawName);
  // An option on no list: the list its name's prefix names.
  if (lists.length === 0 && isClasslessOption(el, splitName(rawName).name)) {
    const known = prefixList(splitName(rawName).name);
    if (known !== undefined) {
      official.push(known);
      types.add(known.featureType);
    }
  }
  const name = official.length > 0 ? withoutPrefix(named.name) : named.name;

  // Prerequisites have a field of their own, as on an official option.
  const prerequisites: string[] = [];
  const blocks = childTexts(el, 'text').map((block) =>
    block
      .split(/\r?\n/)
      .filter((line) => {
        const m = PREREQUISITE.exec(line);
        if (m !== null) prerequisites.push(m[1] ?? '');
        return m === null;
      })
      .join('\n'),
  );
  const text = readText(blocks);
  const placement = placeMarked(
    ctx,
    childText(el, 'source') ?? text.sourceLine,
    named.edition,
    marks,
  );

  const feature: Record<string, unknown> = { name };
  placeEntity(feature, placement);
  feature.featureType = [...types];
  // Candidate class names for level prerequisites: homebrew classes converted by
  // this file (both bare and qualified names, with `Auxiliary Level:` stripped),
  // the official list's class, and the option's own `<classes>` list owners.
  const fileClassMap = new Map<string, string>();
  const fileQualifiedClasses: string[] = [];
  for (const fc of ctx.classes?.values() ?? []) {
    const full = withoutMarkers(fc.name).replace(AUXILIARY_PREFIX, '').trim();
    if (full === '') continue;
    const bareIdx = full.indexOf(' (');
    const bare = (bareIdx > 0 ? full.slice(0, bareIdx) : full).trim();
    if (!/^[A-Za-z][A-Za-z' -]{1,30}$/.test(bare)) continue;
    const key = bare.toLowerCase();
    if (!fileClassMap.has(key)) fileClassMap.set(key, bare);
    fileQualifiedClasses.push(full);
  }
  const listClassMap = new Map<string, string>();
  for (const list of lists) {
    const bare = withoutMarkers(list).replace(AUXILIARY_PREFIX, '').trim();
    const hasColon = bare.includes(': ');
    const hasParen = bare.includes(' (');
    if (!hasColon && !hasParen) continue;
    const owner = listOwnerClassName(list);
    if (owner === undefined) continue;
    const key = owner.toLowerCase();
    // For colon-less `Foo (Bar)`, only treat `Foo` as a class name if it is a
    // rules class or a class converted by this file (not `Vestige (TP)` or `Combo Actions (Ryoko)`).
    if (!hasColon && !BASE_CLASSES.has(key) && !fileClassMap.has(key)) continue;
    if (!listClassMap.has(key)) listClassMap.set(key, fileClassMap.get(key) ?? owner);
  }
  const listClasses = [...listClassMap.values()];
  const ownerClass =
    official[0]?.className ?? (listClasses.length === 1 ? listClasses[0] : undefined);
  const prerequisite = readOptionPrerequisite(prerequisites, ownerClass, [
    ...listClasses,
    ...fileClassMap.values(),
    ...fileQualifiedClasses,
  ]);
  if (prerequisite !== undefined) feature.prerequisite = prerequisite;

  const lead: Entry[] = [];
  // A rank of power (`Draconic Power` at level 3): kept to read, as nothing gates it.
  const level = Number(childText(el, 'level') ?? 0);
  const ranked = Number.isInteger(level) && level >= 2;
  if (ranked) lead.push(`{@b Level:} ${level}`);
  for (const [field, label] of SPELL_FIELDS) {
    const value = childText(el, field)?.trim();
    if (value !== undefined && value !== '') lead.push(`{@b ${label}:} ${inlineText(value)}`);
  }
  const entries: Entry[] = [...lead, ...text.entries];
  const citation = citationEntry(placement);
  if (citation !== undefined) entries.push(citation);
  feature.entries = entries;

  return {
    kind: 'optionalfeature',
    name,
    edition: placement.edition,
    entity: feature,
    placement,
    reasons: ranked ? [`its level (${level}) is kept as text; nothing stops an earlier pick`] : [],
  };
}

/**
 * The lists a class option names that are not official ones, as its feature
 * types are written (`Warmage (Valda): Tricks`), so the class they are for can
 * offer them.
 */
export function homebrewOptionLists(el: XmlElement): string[] {
  return topLevelParts(childText(el, 'classes') ?? '')
    .filter((list) => own(OFFICIAL_LISTS, listKey(list)) === undefined)
    .map(withoutMarkers);
}

/** Whether a converted option is on an official list, so a class the app has offers it. */
export function isOnOfficialList(entity: Record<string, unknown>): boolean {
  const types = Array.isArray(entity.featureType) ? entity.featureType : [];
  return types.some((t) => Object.values(OFFICIAL_LISTS).some((list) => list.featureType === t));
}

/** The `Label` prefix of a class option's name (`Elemental Discipline: Fangs` -> `Elemental Discipline`). */
export function optionListPrefix(el: XmlElement): string | undefined {
  const raw = childText(el, 'name');
  if (raw === undefined) return undefined;
  const name = splitName(raw).name;
  const m = /^([^:]{1,40}): \S/.exec(name);
  const cleaned = m?.[1]?.replace(/\s+v\d+(?:\.\d+){0,3}$/i, '').trim();
  return cleaned === '' ? undefined : cleaned;
}
