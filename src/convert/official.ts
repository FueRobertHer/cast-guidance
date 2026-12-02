// Where a converted entry's official counterpart lives. The import leaves out
// an entry the installed game data already has, and the converter check
// (`compareOfficial.ts`) sets one beside it. Relative imports only: scripts
// load this under plain Bun.
import type { Entity } from '../data5e/copyMod';
import { ENTITY_TYPES, type EntityRegistry, type EntityType } from '../data5e/normalize';
import { editionOf, type RulesVersion } from '../data5e/rulesVersion';
import {
  type ConvertedKind,
  type ConvertOptions,
  type InstalledCheck,
  type InstalledSpellId,
  type OfficialClass,
  type OfficialFeat,
  subclassKey,
} from './types';

/**
 * The registry types an entry of each converted kind could already be. Other
 * apps have no subraces, so a race could be an official subrace too.
 */
export const OFFICIAL_TYPES: Record<ConvertedKind, readonly EntityType[]> = {
  spell: ['spell'],
  item: ['item', 'baseitem', 'itemGroup'],
  feat: ['feat'],
  background: ['background'],
  race: ['race', 'subrace'],
  optionalfeature: ['optionalfeature'],
  class: ['class'],
  classFeature: ['classFeature'],
  subclass: ['subclass'],
  subclassFeature: ['subclassFeature'],
};

/**
 * The names, lowercased, that a converted entry could carry for an official
 * one. Most answer to their own name only. A 2014 subrace is an entry of its
 * own in 5etools (`Hill`, of `Dwarf|PHB`) and a 2024 lineage is a version of
 * its species (`Elf; Drow Lineage`), but other apps name either as a race:
 * `Dwarf, Hill`, `Dwarf (Hill)` (as 5etools shows it), `Hill Dwarf`, and
 * `Elf, Drow` or `Drow Elf` for the lineage. A subrace never answers to its
 * own name alone, and a nameless one is its race's own base entry, so it
 * answers to nothing.
 */
export function officialNames(type: EntityType, e: Entity): string[] {
  if (typeof e.name !== 'string') return [];
  const own = e.name.toLowerCase();
  if (type === 'background') return backgroundNames(own);
  const raceName =
    type === 'subrace'
      ? e.raceName
      : type === 'race' && typeof e._versionOf === 'string'
        ? e._versionOf.split('|')[0]
        : undefined;
  if (typeof raceName !== 'string' || raceName === '') {
    return type === 'race' ? bracketedRaceNames(own) : [own];
  }
  const race = raceName.toLowerCase();
  const qualifier = qualifierOf(own, race) ?? (type === 'subrace' ? own : undefined);
  if (qualifier === undefined) return [own];
  // A subrace's own name (`Hill`) is no race's name.
  const names = new Set(type === 'subrace' ? [] : [own]);
  for (const q of qualifierVariants(qualifier, race)) addRaceVariants(names, race, q);
  return [...names];
}

/**
 * A 2014 background variant answers to the name other apps give it alone:
 * `Variant Noble (Knight)` is `Knight`, `Variant Sailor (Pirate)` is `Pirate`.
 */
function backgroundNames(own: string): string[] {
  const m = /^variant [^()]+ \(([^()]+)\)$/.exec(own);
  return m?.[1] === undefined ? [own] : [own, m[1].trim()];
}

/**
 * A race whose name brackets its kind, with no race it is a version of:
 * `Dragonborn (Chromatic)` is `Dragonborn, Chromatic` and `Chromatic
 * Dragonborn` too.
 */
function bracketedRaceNames(own: string): string[] {
  const m = /^([^()]+) \(([^();]+)\)$/.exec(own);
  const race = m?.[1]?.trim();
  const q = m?.[2]?.trim();
  if (race === undefined || q === undefined || race === '' || q === '') return [own];
  const names = new Set([own]);
  for (const variant of qualifierVariants(q, race)) addRaceVariants(names, race, variant);
  return [...names];
}

/** Add `race, q`, `race (q)` (5etools shown form) and `q race` when plain words. */
function addRaceVariants(names: Set<string>, race: string, q: string): void {
  names.add(`${race}, ${q}`);
  names.add(shownName(race, q));
  // `Hill Dwarf`, but not `Variant; Hellfire Tiefling` or `Joraga Elf (Zendikar)`.
  if (/^[\p{L}' -]+$/u.test(`${q} ${race}`)) names.add(`${q} ${race}`);
}

/**
 * Alternate subrace names printed in official books (PHB's "Dark Elf (Drow)",
 * SCAG's "Moon Elf or Sun Elf" high-elf descent, MTF's gray dwarf and deep
 * gnome) that Fight Club uses while 5etools picks the other spelling.
 */
const SUBRACE_ALIASES: Readonly<Record<string, readonly string[]>> = {
  'elf|drow': ['dark'],
  'elf|dark': ['drow'],
  'half-elf|drow': ['dark', 'dark elf', 'drow elf'],
  'half-elf|moon elf or sun elf': ['high elf', 'high'],
  'dwarf|duergar': ['gray', 'grey'],
  'gnome|deep': ['svirfneblin'],
};

/**
 * Qualifiers an official subrace or lineage answers to: its own, its
 * shortened form (`shortQualifier`), slash- or parenthetical-separated aliases
 * (`Deep/Svirfneblin`, `Dark (Drow)`), and official book aliases.
 */
function qualifierVariants(qualifier: string, race: string): string[] {
  const out = new Set<string>();
  const add = (q: string) => {
    const trimmed = q.trim();
    if (trimmed === '') return;
    out.add(trimmed);
    const short = shortQualifier(trimmed, race);
    out.add(short);
    for (const alias of SUBRACE_ALIASES[`${race}|${short}`] ?? []) out.add(alias);
  };
  add(qualifier);
  for (const q of [...out]) {
    if (q.includes(';')) continue;
    if (q.includes('/')) {
      for (const part of q.split('/')) add(part);
    }
    const paren = /^([^()]+?) \(([^();]+)\)$/.exec(q);
    if (paren?.[1] !== undefined && paren[2] !== undefined) {
      add(paren[1]);
      add(paren[2]);
    }
  }
  return [...out];
}

/**
 * Registry types whose entries count only within a book: Fight Club files
 * the fighting styles with the feats (`Archery`, cited to the Player's
 * Handbook), where 5etools has them as optional features.
 */
const BOOK_ONLY_TYPES: Partial<Record<ConvertedKind, readonly EntityType[]>> = {
  feat: ['optionalfeature'],
};

/**
 * Names an official entry answers to only within its book, where other apps
 * drop the bracket 5etools adds: `Arrows (20)` is `Arrows`, `Cobalt Scholar
 * (Sage)` is `Cobalt Scholar`, and `Initiate (Dissenter)` is `Dissenter
 * (Initiate)`.
 */
function bookNames(type: EntityType, e: Entity): string[] {
  if (typeof e.name !== 'string' || !['item', 'baseitem', 'background'].includes(type)) return [];
  const own = e.name.toLowerCase();
  const open = own.lastIndexOf(' (');
  if (!own.endsWith(')') || open <= 0) return [];
  const base = own.slice(0, open).trim();
  const inner = own.slice(open + 2, -1).trim();
  if (base === '' || inner === '' || inner.includes('(')) return [];
  return type === 'background' ? [base, `${inner} (${base})`] : [base];
}

/**
 * A name with only its letters and digits, for a match within one book that
 * spelling cannot break: `Greenflame Blade` is `Green-Flame Blade`, `Summon
 * Shadow Spawn` is `Summon Shadowspawn`.
 */
function compact(name: string): string {
  return name.replace(/[^\p{L}\p{N}]+/gu, '');
}

/** The books an official entry is printed in, lowercased: its source and its other sources. */
function entityBooks(e: Entity): string[] {
  const books = typeof e.source === 'string' ? [e.source.toLowerCase()] : [];
  if (Array.isArray(e.otherSources)) {
    for (const o of e.otherSources) {
      if (o !== null && typeof o === 'object' && typeof (o as Entity).source === 'string') {
        books.push(String((o as Entity).source).toLowerCase());
      }
    }
  }
  return books;
}

/**
 * Whether the official part of a registry has an entry, built per kind on
 * first ask: by name and rules edition, or by name in a book (the entry's
 * source or one of its other sources, so `Absorb Elements` is in Xanathar's
 * and in the Elemental Evil Player's Companion). A subrace or lineage is under
 * the names other apps give it (`Dwarf, Hill`); in a book, an entry is under
 * the looser names of {@link bookNames} too, and a feat may be a fighting
 * style.
 */
export function installedCheck(reg: EntityRegistry): InstalledCheck {
  const byKind = new Map<ConvertedKind, KindKeys>();
  return (kind, name, edition, book) => {
    let keys = byKind.get(kind);
    if (keys === undefined) {
      keys = kindKeys(reg, kind);
      byKind.set(kind, keys);
    }
    return hasKey(keys, kind, name, edition, book);
  };
}

/** The keys {@link installedCheck} asks about one kind. */
interface KindKeys {
  /** `name|edition` of every official entry, under each name it answers to. */
  byEdition: Set<string>;
  /** `name|book`, and `~compact|book`, under its looser names too. */
  byBook: Set<string>;
}

/**
 * The keys of one kind. With `ids`, each key also names the entry it is
 * under, as its registry id (`fireball|phb`), the first in the data winning.
 */
function kindKeys(reg: EntityRegistry, kind: ConvertedKind, ids?: Map<string, string>): KindKeys {
  const built: KindKeys = { byEdition: new Set<string>(), byBook: new Set<string>() };
  const add = (type: EntityType, anyBook: boolean) => {
    for (const e of reg.byType(type).slice(0, reg.officialCount(type))) {
      const id =
        ids !== undefined && typeof e.name === 'string' && typeof e.source === 'string'
          ? `${e.name}|${e.source}`.toLowerCase()
          : undefined;
      const put = (set: Set<string>, key: string) => {
        set.add(key);
        if (id !== undefined && !ids?.has(key)) ids?.set(key, id);
      };
      const ed = editionOf(e);
      const books = entityBooks(e);
      // A subclass is its class's (`subclassKey`).
      const of =
        kind === 'subclass' && typeof e.className === 'string'
          ? (n: string) => subclassKey(n, String(e.className).toLowerCase())
          : (n: string) => n;
      const names = officialNames(type, e).map(of);
      if (anyBook) for (const n of names) put(built.byEdition, `${n}|${ed}`);
      for (const n of [...names, ...bookNames(type, e).map(of)]) {
        for (const b of books) {
          put(built.byBook, `${n}|${b}`);
          put(built.byBook, `~${compact(n)}|${b}`);
        }
      }
    }
  };
  for (const type of OFFICIAL_TYPES[kind]) add(type, true);
  for (const type of BOOK_ONLY_TYPES[kind] ?? []) add(type, false);
  return built;
}

const MAX_RACE_LOOKUP = 200;

/** Strip trailing Fight Club lineage/ancestry suffixes from a race qualifier. */
function trimRaceQualifier(q: string, base: string): string[] {
  const out = new Set<string>([q]);
  let trimmed = q;
  for (const suffix of [' lineage', ' legacy', ' ancestry', ' descent']) {
    if (trimmed.endsWith(suffix)) {
      trimmed = trimmed.slice(0, -suffix.length).trim();
      if (trimmed !== '') out.add(trimmed);
    }
  }
  if (trimmed.endsWith(` ${base}`)) {
    const bare = trimmed.slice(0, -base.length - 1).trim();
    if (bare !== '') out.add(bare);
  }
  return [...out];
}

function addLookupForms(out: Set<string>, base: string, qualifier: string): void {
  for (const q of trimRaceQualifier(qualifier, base)) {
    out.add(`${base}, ${q}`);
    out.add(`${q} ${base}`);
    out.add(`${base} (${q})`);
  }
}

function slashAliases(text: string): string[] {
  if (!text.includes('/')) return [text];
  return [
    text,
    ...text
      .split('/')
      .map((p) => p.trim())
      .filter((p) => p !== ''),
  ];
}

/**
 * Normalized names to check when asking whether a Fight Club race is already
 * installed. Expands `"Base, Variant"`, `"Base (Variant)"`, `"Base of Variant"`,
 * and slash aliases (`"Elf, Drow / Dark"`) into equivalent forms without ever
 * dropping a variant down to the bare base race, so homebrew subraces like
 * `"Elf, Obojima"` never match official `"Elf"`.
 */
function raceLookupNames(name: string): string[] {
  const raw = name.trim().toLowerCase();
  if (raw === '' || raw.length > MAX_RACE_LOOKUP) return [raw];
  const out = new Set<string>([raw]);

  if (raw.endsWith(')')) {
    const open = raw.lastIndexOf('(');
    const before = open > 0 ? raw.slice(0, open).trim() : '';
    const inner = open > 0 ? raw.slice(open + 1, -1).trim() : '';
    if (before !== '' && inner !== '' && !inner.includes('(')) {
      const comma = before.indexOf(', ');
      if (comma > 0) {
        // `Merfolk, Cosi Creed (Zendikar)` -> `merfolk (zendikar; cosi creed)`.
        const head = before.slice(0, comma).trim();
        const rest = before.slice(comma + 2).trim();
        if (head !== '' && rest !== '' && !rest.includes(', ')) {
          out.add(`${head} (${inner}; ${rest})`);
          out.add(`${head}, ${inner}; ${rest}`);
        }
      } else if (inner.includes(', ')) {
        // `Elf (Zendikar, Joraga Nation)` -> `elf (zendikar; joraga nation)`.
        const semi = inner.replace(', ', '; ');
        out.add(`${before} (${semi})`);
        out.add(`${before}, ${semi}`);
      } else {
        for (const part of slashAliases(inner)) addLookupForms(out, before, part);
      }
      return [...out];
    }
  }

  const comma = raw.indexOf(', ');
  if (comma > 0 && !raw.includes('(')) {
    const head = raw.slice(0, comma).trim();
    const rest = raw.slice(comma + 2).trim();
    if (head !== '' && rest !== '' && !rest.includes(', ')) {
      for (const part of slashAliases(rest)) addLookupForms(out, head, part);
    }
  }

  // `Tiefling of Asmodeus` -> `tiefling, asmodeus`, `asmodeus tiefling`, `tiefling (asmodeus)`.
  const of = raw.indexOf(' of ');
  if (of > 0 && !raw.slice(0, of).includes(' ') && !raw.includes(',') && !raw.includes('(')) {
    const head = raw.slice(0, of);
    const rest = raw.slice(of + 4).trim();
    if (rest !== '') {
      for (const part of slashAliases(rest)) addLookupForms(out, head, part);
    }
  }

  // `Drow / Dark Elf` (slash without comma or brackets).
  if (raw.includes('/') && !raw.includes(',') && !raw.includes('(')) {
    const slash = raw.indexOf('/');
    const left = raw.slice(0, slash).trim();
    const right = raw.slice(slash + 1).trim();
    if (left !== '' && right !== '') {
      out.add(left);
      out.add(right);
      const tailSpace = right.indexOf(' ');
      if (!left.includes(' ') && tailSpace > 0) out.add(`${left}${right.slice(tailSpace)}`);
    }
  }

  return [...out];
}

/** The keys {@link hasKey} asks under, in the order it asks them. */
function keysFor(name: string, edition: string, book: string | undefined): string[] {
  const n = name.toLowerCase();
  if (book === undefined) return [`${n}|${edition}`];
  const b = book.toLowerCase();
  return [`${n}|${b}`, `~${compact(n)}|${b}`];
}

function hasKey(
  keys: KindKeys,
  kind: ConvertedKind,
  name: string,
  edition: string,
  book: string | undefined,
): boolean {
  const set = book === undefined ? keys.byEdition : keys.byBook;
  const names = kind === 'race' ? raceLookupNames(name) : [name];
  return names.some((n) => keysFor(n, edition, book).some((k) => set.has(k)));
}

/**
 * The official spells by every key {@link installedCheck} finds one under,
 * each as its registry id: what a spell left out as installed is, for the
 * class lists its entry names.
 */
function spellIds(reg: EntityRegistry): [string, string][] {
  const ids = new Map<string, string>();
  kindKeys(reg, 'spell', ids);
  return [...ids];
}

/** {@link InstalledSpellId} over a set of {@link spellIds}. */
function spellIdLookup(ids: Iterable<[string, string]>): InstalledSpellId {
  const byKey = new Map(ids);
  return (name, edition, book) => {
    for (const k of keysFor(name, edition, book)) {
      const id = byKey.get(k);
      if (id !== undefined) return id;
    }
    return undefined;
  };
}

/** Whether the official part of a registry holds anything from a book, by code. */
export function heldBooks(reg: EntityRegistry): (code: string) => boolean {
  let books: Set<string> | undefined;
  return (code) => {
    books ??= bookCodes(reg);
    return books.has(code.toLowerCase());
  };
}

function bookCodes(reg: EntityRegistry): Set<string> {
  const books = new Set<string>();
  for (const type of ENTITY_TYPES) {
    for (const e of reg.byType(type).slice(0, reg.officialCount(type))) {
      for (const b of entityBooks(e)) books.add(b);
    }
  }
  return books;
}

/** The core rules book of each edition, whose printing of a feat a grant prefers. */
const CORE_BOOK: Record<RulesVersion, string> = { '2014': 'phb', '2024': 'xphb' };

/**
 * The official feats by `name|edition`, lowercased, each as its registry id
 * (`alert|xphb`): the core rules book's printing when it has one, else the
 * first in the data.
 */
function featIds(reg: EntityRegistry): [string, string][] {
  const ids = new Map<string, string>();
  for (const e of reg.byType('feat').slice(0, reg.officialCount('feat'))) {
    if (typeof e.name !== 'string' || typeof e.source !== 'string') continue;
    const edition = editionOf(e);
    const key = `${e.name.toLowerCase()}|${edition}`;
    const core = e.source.toLowerCase() === CORE_BOOK[edition];
    if (!ids.has(key) || core) ids.set(key, `${e.name}|${e.source}`.toLowerCase());
  }
  return [...ids];
}

/** {@link OfficialFeat} over a set of {@link featIds}. */
function featLookup(ids: Iterable<[string, string]>): OfficialFeat {
  const byKey = new Map(ids);
  return (name, edition) => byKey.get(`${name.toLowerCase()}|${edition}`);
}

/** The installed feat a background's grant names, from the registry. */
export function officialFeatLookup(reg: EntityRegistry): OfficialFeat {
  return featLookup(featIds(reg));
}

/**
 * The official classes by `name|edition`, lowercased, each as `Name|Source`
 * as the data writes them: the core rules book's when it has one, else the
 * first in the data. A class's own book, never one it was also printed in
 * (`otherSources`), since a subclass names its class by that book.
 */
function classIds(reg: EntityRegistry): [string, string][] {
  const ids = new Map<string, string>();
  for (const e of reg.byType('class').slice(0, reg.officialCount('class'))) {
    if (typeof e.name !== 'string' || typeof e.source !== 'string') continue;
    const edition = editionOf(e);
    const key = `${e.name.toLowerCase()}|${edition}`;
    const core = e.source.toLowerCase() === CORE_BOOK[edition];
    if (!ids.has(key) || core) ids.set(key, `${e.name}|${e.source}`);
  }
  return [...ids];
}

/** {@link OfficialClass} over a set of {@link classIds}. */
function classLookup(ids: Iterable<[string, string]>): OfficialClass {
  const byKey = new Map(ids);
  return (name, edition) => {
    const id = byKey.get(`${name.toLowerCase()}|${edition}`);
    const bar = id?.indexOf('|') ?? -1;
    return id === undefined || bar < 0
      ? undefined
      : { name: id.slice(0, bar), source: id.slice(bar + 1) };
  };
}

/** The installed class a converted subclass goes on, from the registry. */
export function officialClassLookup(reg: EntityRegistry): OfficialClass {
  return classLookup(classIds(reg));
}

/**
 * What the converter asks of the game data ({@link installedCheck},
 * {@link heldBooks}, the books of the 2024 rules, {@link featIds} and
 * {@link classIds}), as
 * plain data: built where the registry is, and sent to a worker that
 * converts without it.
 */
export interface OfficialKeys {
  kinds: Record<ConvertedKind, { byEdition: string[]; byBook: string[] }>;
  books: string[];
  rulesBooks: string[];
  feats: [string, string][];
  classes: [string, string][];
  /** {@link spellIds}. */
  spells: [string, string][];
}

export function officialKeys(reg: EntityRegistry): OfficialKeys {
  const kinds = {} as OfficialKeys['kinds'];
  for (const kind of Object.keys(OFFICIAL_TYPES) as ConvertedKind[]) {
    const keys = kindKeys(reg, kind);
    kinds[kind] = { byEdition: [...keys.byEdition], byBook: [...keys.byBook] };
  }
  return {
    kinds,
    books: [...bookCodes(reg)],
    rulesBooks: [...reg.rulesBooks],
    feats: featIds(reg),
    classes: classIds(reg),
    spells: spellIds(reg),
  };
}

/** The converter's checks from {@link officialKeys}: the same answers the registry gives. */
export function officialChecks(
  keys: OfficialKeys,
): Required<
  Pick<
    ConvertOptions,
    'isInstalled' | 'hasBook' | 'rulesBooks' | 'officialFeat' | 'officialClass' | 'installedSpellId'
  >
> {
  const byKind = new Map<ConvertedKind, KindKeys>();
  for (const kind of Object.keys(OFFICIAL_TYPES) as ConvertedKind[]) {
    const k = keys.kinds[kind];
    byKind.set(kind, { byEdition: new Set(k?.byEdition), byBook: new Set(k?.byBook) });
  }
  const books = new Set(keys.books);
  return {
    isInstalled: (kind, name, edition, book) => {
      const k = byKind.get(kind);
      return k !== undefined && hasKey(k, kind, name, edition, book);
    },
    hasBook: (code) => books.has(code.toLowerCase()),
    rulesBooks: new Set(keys.rulesBooks),
    officialFeat: featLookup(keys.feats),
    officialClass: classLookup(keys.classes),
    installedSpellId: spellIdLookup(keys.spells),
  };
}

/**
 * As the 5etools site names a subrace (`Renderer.race.getSubraceName`):
 * `Dwarf (Hill)`, and `Elf (Zendikar; Joraga Nation)` for a race whose name
 * already ends in brackets.
 */
function shownName(race: string, qualifier: string): string {
  const open = race.indexOf('(');
  if (open === -1 || !race.endsWith(')')) return `${race} (${qualifier})`;
  return `${race.slice(0, open)}(${race.slice(open + 1, -1)}; ${qualifier})`;
}

/** `Drow Lineage` of `elf; drow lineage`, `Black` of `dragonborn (black)`. */
function qualifierOf(name: string, race: string): string | undefined {
  if (name.startsWith(`${race}; `)) return name.slice(race.length + 2).trim() || undefined;
  if (name.startsWith(`${race} (`) && name.endsWith(')')) {
    return name.slice(race.length + 2, -1).trim() || undefined;
  }
  return undefined;
}

/**
 * `High Elf Lineage` as `high`, `Abyssal Legacy` as `abyssal`, `Cloud Giant
 * Ancestry` as `cloud giant`, `Variant; Mark of Detection` as `mark of
 * detection`.
 */
function shortQualifier(qualifier: string, race: string): string {
  // `Variant; Drow Descent`, a Sword Coast half-elf, is the drow one.
  let q = qualifier.startsWith('variant; ') ? qualifier.slice('variant; '.length) : qualifier;
  for (const suffix of [' lineage', ' legacy', ' ancestry', ' descent']) {
    if (q.endsWith(suffix)) q = q.slice(0, -suffix.length);
  }
  if (q.endsWith(` ${race}`)) q = q.slice(0, -race.length - 1);
  return q.trim() || qualifier;
}
