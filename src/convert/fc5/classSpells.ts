/**
 * The spells a class's, a subclass's or a class option's features give, as
 * 5etools `additionalSpells`. Fight Club has no field for them, so the text
 * says them, in two ways this reads:
 *
 * - A table of spells by level, on a subclass or an option: a domain's,
 *   oath's or circle's spells, always prepared from the class level of each
 *   row (`1st`, a dash, `bless, cure wounds`, or a `Cleric Level | Prepared
 *   Spells` table); a ranger's or a sorcerer's, learned at those levels; a patron's
 *   expanded list, by spell level ("The following spells are added to the
 *   warlock spell list for you"). Which it is comes from the feature's words,
 *   not the table's header, which the files get wrong (The Undead's spell
 *   levels under `Warlock Level`). Two or more captioned tables in one
 *   feature are a choice, a named block each (the 2024 Circle of the Land's
 *   lands); one missing a table it cannot read, or a second choice, stays as
 *   text. A table with a column of spells for each pick (a harvest's
 *   seasons, a nightstalker's forms) is the same choice when the words
 *   before it pick one, its first column every pick's when they say "along
 *   with the spells". A cantrip row (`Cantrip: light`) goes at `s0` of an expanded list.
 *   A caster's own table of counts and slots is no table of spells.
 *   A table headed `Spell Level` that is learned or always prepared (a
 *   Strixhaven mage's) is by class level when its rows are the odd ones past
 *   5th; by spell level only when the caller says the class's progression,
 *   which opens each spell level where its slots do. A cell may offer a pick
 *   of spells (`sanctuary or deathwatch`) on an always prepared list, and a
 *   table whose columns are phases the words say are all learned (a lunar
 *   sorcerer's) is one learned list. A subclass's table told nothing but its
 *   class's levels, its caption and its first row at the feature's level is
 *   always prepared.
 * - A sentence naming a spell the feature always gives: "You always have
 *   the Hunter's Mark spell prepared", "you learn the light cantrip".
 *
 * The rest (a pick, a cast that spends ki or a slot, a table this cannot
 * place) stays in the text, which every feature keeps; the report says when
 * a table of spells was not read. The text is untrusted: every pattern here
 * is linear, with bounded runs.
 */
import { knownSpellName, type SpellBlock, type SpellIndex } from './spellGrants';
import { type Entry, plainText } from './text';

/** A feature as the class lists it: the level it is gained at, and its entries. */
export interface FeatureText {
  level: number;
  entries: readonly Entry[];
}

/** Where a table's spells go: always prepared and learned by class level, expanded by spell level. */
type Section = 'prepared' | 'known' | 'expanded';

/** One table of spells by level, from a table entry or a run of lines. */
interface SpellTable {
  caption?: string;
  /** The first column's header, when the table has one: `Cleric Level`, `Spell Level`. */
  head?: string;
  rows: { level: string; cell: string }[];
}

/**
 * A table of spells with a column each for what the character picks: a
 * harvest's seasons (`Cleric Level | Sowing | Growing | Reaping`), a patron's
 * elements after the spells every one of them gives.
 */
interface WideTable {
  caption?: string;
  head: string;
  /** The headers after the level's. */
  columns: string[];
  rows: { level: string; cells: string[] }[];
  /** How many of the feature's lines of words come before it. */
  at: number;
  /** Whether a header after the level's says spells: `Air Spells`. */
  spellHeads: boolean;
}

const MAX_TEXT = 6000;
const MAX_ROWS = 40;
const MAX_WORDS = 7;
/** Columns of spells a table may have after its level's. */
const MAX_COLUMNS = 8;

/** A dash between a level and its spells: em and en dashes, or a spaced hyphen. */
const DASHES = String.fromCharCode(0x2014, 0x2013);

/** `1st`, a dash, `bless, cure wounds`; `3rd Level: aid`; `Cantrip - light`. */
const LINE = new RegExp(
  `^(cantrips?|\\d{1,2}(?:st|nd|rd|th))(?: level)? ?(?:[${DASHES}:]| - ) ?(.{1,300})$`,
  'i',
);

/** A table of spells by level is headed by a level: `Cleric Level`, `Level`, `Spell Level`. */
const LEVEL_HEAD = /^(?:[a-z' ]{1,30} )?levels?$/i;
const SPELL_HEAD = /\bspells?\b/i;
const SLOT_HEAD = /\bslots?\b/i;
/** A lead-in that is a table's cantrip row. */
const CANTRIP_ROW = /^cantrips?$/i;

/** The words, or a table's caption, that say its spells are always prepared: `Mental Domain Spells`. */
const PREPARED =
  /\b(?:you (?:thereafter )?(?:always )?have\b[^.]{0,80}?\bprepared|always prepared|spells prepared|prepared spells|(?:domain|oath|circle)(?: of [a-z' ]{1,30})? spells)\b/;
/** The words that say a table widens a class's list. */
const EXPANDED =
  /\b(?:added to (?:the|your) [a-z]{1,20} spell list|expanded (?:spell )?list|expands? (?:the|your) [a-z]{1,20} spell list|in addition to (?:the|your) [a-z]{1,20} spell list)\b/;
/**
 * The words that say a table's spells are the class's, to pick from, when
 * nothing says they are learned or prepared: "the spells in the Biomancy
 * Spells table count as wizard spells for you".
 */
const COUNTS_AS = /\bcount as (?:an? )?[a-z]{1,20} spells? for you\b/;
/** The words that say spells given are extra: "doesn't count against the number of spells you know". */
const COUNTS_AGAINST = /\b(?:doesn't|don't|do not|does not) count against\b/;
/** The words that say a table's spells are learned. */
const LEARNED = /\byou (?:(?:also|thereafter) )?(?:learn|know|gain)\b[^.]{0,80}?\bspells?\b/;

/** Words a spell's name does not start with: what a sentence names when it names none. */
const NOT_FIRST = new Set([
  'a',
  'additional',
  'all',
  'an',
  'any',
  'bonus',
  'both',
  'certain',
  'chosen',
  'each',
  'essential',
  'extra',
  'following',
  'its',
  'listed',
  'new',
  // `even when you have no spells prepared`.
  'no',
  'one',
  'other',
  'same',
  'selected',
  // `the special cantrip elemental surge`: the name follows.
  'special',
  'that',
  'the',
  'these',
  'this',
  'those',
  'three',
  'two',
  'your',
]);

/** Words no spell's name holds: a line of prose, not a name (`3rd: you gain proficiency`). */
const NOT_IN = new Set([
  'can',
  // `you gain the ability to cast the light cantrip`.
  'cast',
  'cantrip',
  'cantrips',
  'feature',
  'gain',
  'level',
  'spell',
  'spells',
  'you',
  'your',
]);

/** A subclass's word alone, not a spell: `you always have the domain spells prepared`. */
const GROUP_WORDS = new Set(['circle', 'domain', 'oath', 'patron']);

/**
 * `You always have the Hunter's Mark spell prepared`, `you therefore always
 * have the power word heal and power word kill spells prepared`, a star map's
 * `You have the guiding bolt spell prepared`.
 */
const ALWAYS_PREPARED =
  /\byou (?:(?:also|thereafter|therefore|now|then) )?(always )?have (?:the )?([a-z][a-z' /,-]{0,100}?) (spells?) prepared\b/g;
/** `you learn the light cantrip`, `you know the sacred flame and light cantrips`. */
const LEARNS_CANTRIP =
  /\byou (?:(?:also|thereafter|therefore|now|then) )?(?:learn|know|gain) the ([a-z][a-z' /,-]{0,80}?) (cantrips?)\b/g;
/** A sentence about having a spell, not one giving it: `If you have the hex spell prepared`. */
const CONDITION = /^(?:if|when|whenever|unless|while|once)\b/;
/** The same said just before the words: `you can cast it if you have the hex spell prepared`. */
const CONDITION_BEFORE = /\b(?:if|when|whenever|unless|while|once|as long as|so long as) ?$/;

/** `{@spell Hex|FCBook}` as its text, and typographic quotes as plain ones. */
function untag(text: string): string {
  return text
    .replace(/\{@\w{1,20} ([^{}|]{0,200})(?:\|[^{}]{0,200})?\}/g, '$1')
    .replace(/[‘’]/g, "'");
}

/**
 * A note on a spell, not its name: `summon aberration (a spell in chapter 3)`.
 * The spaces before it are bounded, as an unbounded run is rescanned at
 * every space.
 */
const NOTE = /\s{0,8}\([^()]{0,80}\)/g;

/** A cell's part as a spell's name, lowercased, or undefined when it cannot be one. */
function spellName(raw: string): string | undefined {
  const name = untag(raw)
    .toLowerCase()
    .replace(NOTE, '')
    .replace(/[*†‡]+/g, '')
    // `create food & water`: the spell's name says `and`.
    .replace(/\s*&\s*/g, ' and ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:and|or) /, '')
    .replace(/\.$/, '');
  // Letters of any script: `bakuryō's blessèd blizzard`.
  if (name === '' || name.length > 60 || !/^\p{L}[\p{L}' /-]*\p{L}$/u.test(name)) return undefined;
  const words = name.split(' ');
  if (words.length > MAX_WORDS || NOT_FIRST.has(words[0] ?? '')) return undefined;
  if (words.length === 1 && GROUP_WORDS.has(name)) return undefined;
  return words.some((w) => NOT_IN.has(w)) ? undefined : name;
}

/** Whether two short words differ by at most one letter added, dropped or changed. */
function withinOne(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return short.slice(i) === long.slice(i + 1);
}

/** A row's label that says cantrips, or is one letter off it (a file's `Canrip`). */
const isCantripLabel = (t: string): boolean =>
  /^cantrips?$/.test(t) || (t.length >= 5 && (withinOne(t, 'cantrip') || withinOne(t, 'cantrips')));

/** A row's level as a number: `3rd` and `3` are 3, a cantrip row 0. */
function rowLevel(raw: string): number | undefined {
  const t = raw.trim().toLowerCase();
  if (isCantripLabel(t)) return 0;
  const m = /^(\d{1,2})(?:st|nd|rd|th)?(?: level)?$/.exec(t);
  return m === null ? undefined : Number(m[1]);
}

/** A cell that only counts (`4`, `-`): a spellcasting table's, not a table of spells. */
const COUNT_CELL = new RegExp(`^[\\d\\s+${DASHES}-]*$`);

/** A cell that holds something more than a count or a dash. */
const filled = (cell: string): boolean => !COUNT_CELL.test(cell.replace(NOTE, '').trim());

/** A cell that holds only spells' names. */
const namesOnly = (cell: string): boolean =>
  cell
    .replace(NOTE, '')
    .split(',')
    .every((part) => spellName(part) !== undefined);

/**
 * A table's columns past the level's as a table of picks, when there are
 * two to eight and every one holds names and only names: not a companion's
 * challenge ratings, a die's size, or a caster's counts.
 */
function wideTable(
  labels: readonly string[],
  rows: readonly unknown[][],
): WideTable['rows'] | undefined {
  const columns = labels.length - 1;
  if (columns < 2 || columns > MAX_COLUMNS) return undefined;
  const out = rows.slice(0, MAX_ROWS).map((r) => ({
    level: String(r[0] ?? ''),
    cells: Array.from({ length: columns }, (_, i) => String(r[i + 1] ?? '')),
  }));
  for (let i = 0; i < columns; i += 1)
    if (!out.some((r) => filled(r.cells[i] ?? ''))) return undefined;
  return out.every((r) => r.cells.every((c) => !filled(c) || namesOnly(c))) ? out : undefined;
}

/** The feature's tables of spells by level, and its words around them, lowercased. */
function readEntries(entries: readonly Entry[]): {
  tables: SpellTable[];
  wide: WideTable[];
  words: string[];
  /** Tables of spells this cannot read: more than one column of spells. */
  odd: number;
} {
  const tables: SpellTable[] = [];
  const wide: WideTable[] = [];
  const words: string[] = [];
  let odd = 0;
  let size = 0;
  let run: SpellTable | undefined;
  let lastLine = '';
  const walk = (e: unknown): void => {
    if (typeof e === 'string') {
      const line = e.trim();
      const m = LINE.exec(line);
      if (m !== null) {
        if (run === undefined) {
          run = { rows: [] };
          if (lastLine.endsWith(':') && lastLine.length < 60) run.caption = lastLine.slice(0, -1);
          tables.push(run);
        }
        if (run.rows.length < MAX_ROWS) run.rows.push({ level: m[1] ?? '', cell: m[2] ?? '' });
        return;
      }
      run = undefined;
      lastLine = line;
      // Prose past the first few thousand characters says nothing more of
      // the tables; lines and tables after it are still read.
      if (line !== '' && size <= MAX_TEXT) {
        size += line.length;
        words.push(untag(line).toLowerCase());
      }
      return;
    }
    if (Array.isArray(e)) {
      e.forEach(walk);
      return;
    }
    if (e === null || typeof e !== 'object') return;
    const o = e as Record<string, unknown>;
    // `Cantrip: light`, which the text reader takes for a lead-in; not
    // `Cantrips. You learn two cantrips`, which is prose.
    const lead = typeof o.name === 'string' ? o.name.trim() : '';
    const inner = Array.isArray(o.entries) ? o.entries : [];
    const cell = inner.length === 1 && typeof inner[0] === 'string' ? inner[0] : undefined;
    if (
      o.type === 'entries' &&
      CANTRIP_ROW.test(lead) &&
      cell !== undefined &&
      cell.length <= 300 &&
      cell.split(',').every((part) => spellName(part) !== undefined)
    ) {
      walk(`${lead}: ${cell}`);
      return;
    }
    run = undefined;
    if (o.type === 'table') {
      const labels = Array.isArray(o.colLabels) ? o.colLabels.map(String) : [];
      const rows = (Array.isArray(o.rows) ? o.rows : []).filter(Array.isArray) as unknown[][];
      const head = labels[0] ?? '';
      const caption = typeof o.caption === 'string' ? o.caption.trim().replace(/:$/, '') : '';
      const picks = LEVEL_HEAD.test(head) ? wideTable(labels, rows) : undefined;
      if (picks !== undefined) {
        wide.push({
          ...(caption !== '' && { caption }),
          head,
          columns: labels.slice(1).map((l) => l.trim()),
          rows: picks,
          at: words.length,
          spellHeads: labels.some((l, i) => i > 0 && SPELL_HEAD.test(l) && !SLOT_HEAD.test(l)),
        });
        return;
      }
      // Columns of spells, not a caster's counts (`Spell Slots`, `Spells Known` of numbers).
      const spellCol = labels.map((l, i) => i > 0 && SPELL_HEAD.test(l) && !SLOT_HEAD.test(l));
      const named = rows.some((r) => r.some((c, i) => spellCol[i] && !COUNT_CELL.test(String(c))));
      if (LEVEL_HEAD.test(head) && named) {
        if (labels.length > 2) odd += 1;
        else {
          tables.push({
            ...(caption !== '' && { caption }),
            head,
            rows: rows
              .slice(0, MAX_ROWS)
              .map((r) => ({ level: String(r[0] ?? ''), cell: String(r[1] ?? '') })),
          });
        }
      }
      return;
    }
    walk(o.entries);
    walk(o.items);
  };
  walk(entries);
  return { tables, wide, words, odd };
}

/** Whether a table has a row for cantrips. */
const hasCantripRow = (t: SpellTable): boolean => t.rows.some((r) => rowLevel(r.level) === 0);

/** What a feature's words say its tables hold. */
function sectionOf(words: string): Section | undefined {
  if (PREPARED.test(words)) return 'prepared';
  if (EXPANDED.test(words)) return 'expanded';
  // Before the words that say learned, which a time clause meets ("each time
  // you gain a wizard level, the spells you add"); not a list that is learned
  // and "doesn't count against the number of spells you know".
  if (COUNTS_AS.test(words) && !COUNTS_AGAINST.test(words)) return 'expanded';
  if (LEARNED.test(words)) return 'known';
  return undefined;
}

/** A table headed by a class's level: `Ranger Level`, not `Spell Level` or a bare `Level`. */
const CLASS_LEVEL_HEAD = /^(?!spell )[a-z' ]{1,30} levels?$/i;
/** Words that offer a pick, which a table with no words of its own does not give. */
const OFFERS_PICK = /\b(?:choose|chosen|choice|pick|select|one of)\b/;

/**
 * What a table says on its own when the feature's words say nothing of it: a
 * subclass's table of spells (`Mistveil Conclave Spells`) by the class's level,
 * its first row at the level the feature is gained. Such a subclass's spells
 * are always prepared, as the official ones of its kind are.
 */
function untoldSection(
  tables: readonly SpellTable[],
  words: string,
  level: number,
  index: SpellIndex | undefined,
): Section | undefined {
  if (OFFERS_PICK.test(words)) return undefined;
  const ok = tables.every((t) => {
    const first = rowLevel(t.rows[0]?.level ?? '');
    return (
      t.head !== undefined &&
      CLASS_LEVEL_HEAD.test(t.head) &&
      /\bspells?\b/i.test(t.caption ?? '') &&
      first === level &&
      mostlyKnown(t, index)
    );
  });
  return ok && tables.length > 0 ? 'prepared' : undefined;
}

/** A spell a table gives: its name, or a pick of one of several. */
type Ref = string | { choose: { from: string[] } };
type Gated = Record<string, Ref[]>;

/** What makes a ref the same as another: a spell's name without `#c`, or the names a pick is from. */
const refKey = (r: Ref): string =>
  typeof r === 'string' ? r.replace(/#c$/, '') : `choose:${r.choose.from.join('|')}`;

/** The refs at each gate's list, so a file of many names adds each in constant time. */
const namesAt = new WeakMap<Ref[], Set<string>>();

/** Add a spell at a gate, once: `mage hand#c` from a sentence is the table's `mage hand`. */
function add(to: Gated, gate: string, ref: Ref): void {
  const list = (to[gate] ??= []);
  let names = namesAt.get(list);
  if (names === undefined) {
    names = new Set(list.map(refKey));
    namesAt.set(list, names);
  }
  const key = refKey(ref);
  if (names.has(key)) return;
  names.add(key);
  list.push(ref);
}

/** The rules' one spell named with `or`, which a file without spells still names. */
const OR_NAMES = new Set(['create or destroy water']);

/** The most spells a cell's `or` may offer between. */
const MAX_ALTERNATIVES = 4;

/**
 * A cell's part as a spell's name. One that offers two (`sanctuary or
 * deathwatch`) is a pick, unless it is a spell the rules, the file or the
 * installed data has (`create or destroy water`).
 */
function cellName(raw: string, index: SpellIndex | undefined): string | undefined {
  const name = spellName(raw);
  if (name === undefined) return undefined;
  // As the index has it (`acid arrow` is Melf's), else as the cell says: a
  // table's spell may be from a book neither the file nor the data holds.
  const known = index === undefined ? undefined : knownSpellName(name, index);
  if (known !== undefined) return known;
  if (!/ or /.test(name) || OR_NAMES.has(name)) return name;
  return undefined;
}

/**
 * A cell's part as what it gives: a spell, or, when `picks`, one of two to
 * four spells it offers (`sanctuary or deathwatch`). A pick needs the data to
 * have one of them when there is data, so a line of prose is not read as one.
 */
function cellRef(raw: string, index: SpellIndex | undefined, picks: boolean): Ref | undefined {
  const name = cellName(raw, index);
  if (name !== undefined || !picks) return name;
  const whole = spellName(raw);
  if (whole === undefined) return undefined;
  const from = whole.split(' or ').map((alt) => alt.trim());
  if (from.length < 2 || from.length > MAX_ALTERNATIVES) return undefined;
  const names = from.map((alt) => cellName(alt, index));
  if (names.some((n) => n === undefined || / or /.test(n))) return undefined;
  if (index !== undefined && !names.some((n) => index.level(n as string) !== undefined)) {
    return undefined;
  }
  return { choose: { from: names as string[] } };
}

/**
 * The class level each spell level opens at, on a class's spell slots table
 * (a `casterProgression` of the data): 1st to 5th. A table by spell level that
 * a class learns from as it rises can only be placed when the class is known.
 */
const SPELL_LEVEL_GATES: Record<string, readonly number[]> = {
  full: [1, 3, 5, 7, 9],
  pact: [1, 3, 5, 7, 9],
  artificer: [1, 5, 9, 13, 17],
  '1/2': [2, 5, 9, 13, 17],
  '1/3': [3, 7, 13, 19],
};

/** What a table's rows are read with, past the section. */
interface TableOpts {
  /** Whether an expanded list's rows are class levels, when a wider table than this one decides. */
  classLevels?: boolean;
  /** The level the feature is gained at: a cantrip row opens there. */
  featureLevel?: number;
  /** The `casterProgression` of the class, for a table by spell level. */
  progression?: string | undefined;
  /** Whether a cell may offer a pick between spells (`a or b`). */
  picks?: boolean;
}

/** A table's spells by gate, undefined when a row cannot be placed. */
function readTable(
  table: SpellTable,
  section: Section,
  index: SpellIndex | undefined,
  opts: TableOpts = {},
): Gated | undefined {
  const byLevel = table.head !== undefined && /\bspell level\b/i.test(table.head);
  const picks = opts.picks === true && section === 'prepared';
  const rows: { level: number; refs: Ref[] }[] = [];
  for (const row of table.rows) {
    const level = rowLevel(row.level);
    // Notes first, which may hold commas: `conjure animals (bats, rats, or wolves only)`.
    const cell = row.cell.replace(NOTE, '').trim();
    if (COUNT_CELL.test(cell)) continue;
    if (level === undefined || level > 20) return undefined;
    const refs = cell.split(',').map((part) => cellRef(part, index, picks));
    if (refs.some((n) => n === undefined)) return undefined;
    rows.push({ level, refs: refs as Ref[] });
  }
  // An expanded list's rows are spell levels (1st to 5th, The Undead's even
  // under `Warlock Level`), unless they are the odd class levels a patron's
  // spells come at: `1st, 3rd ... 9th`, `3, 5, 7, 9`.
  const byClassLevel =
    section === 'expanded' && !byLevel && (opts.classLevels ?? oddClassLevels(rows));
  // A table headed `Spell Level` that the class learns from or has prepared as
  // it rises: its rows are the class levels when they are the odd ones past
  // 5th (a Strixhaven mage's `1st, 3rd ... 9th`), else spell levels, which
  // open at the levels the class's slots say, when they are known.
  const ownByLevel = byLevel && section !== 'expanded';
  const asClassLevels = ownByLevel && oddClassLevels(rows);
  const out: Gated = {};
  // A cantrip row only on an expanded list, or a learned one (it opens with the feature).
  const min = section === 'expanded' ? 0 : 1;
  const max = section === 'expanded' && !byClassLevel ? 9 : 20;
  for (const { level, refs } of rows) {
    let gate: string;
    let named = refs;
    if (ownByLevel) {
      if (level === 0) {
        if (section !== 'known' || opts.featureLevel === undefined) return undefined;
        // A pick has no cantrip mark to carry.
        if (refs.some((r) => typeof r !== 'string')) return undefined;
        gate = String(opts.featureLevel);
        named = refs.map((r) => `${r as string}#c`);
      } else if (asClassLevels) {
        gate = String(level);
      } else {
        const at = SPELL_LEVEL_GATES[opts.progression ?? '']?.[level - 1];
        if (at === undefined) return undefined;
        gate = String(at);
      }
    } else {
      if (level < min || level > max) return undefined;
      gate = section !== 'expanded' || (byClassLevel && level > 0) ? String(level) : `s${level}`;
    }
    for (const n of named) add(out, gate, n);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Whether a table's levels past its cantrip row are all odd and reach past 5th: class levels, not spell levels. */
function oddClassLevels(rows: readonly { level: number }[]): boolean {
  const levels = rows.map((r) => r.level).filter((l) => l > 0);
  return levels.every((l) => l % 2 === 1) && levels.some((l) => l > 5);
}

/** Whether a table names a spell the file or the installed data has. */
function namesKnown(table: SpellTable, index: SpellIndex | undefined): boolean {
  if (index === undefined) return false;
  return table.rows.some((row) =>
    row.cell
      .replace(NOTE, '')
      .split(',')
      .some((part) => {
        const name = spellName(part);
        return name !== undefined && index.level(name) !== undefined;
      }),
  );
}

/**
 * Whether most of the names a table holds are spells the file or the
 * installed data has: not a Channel Divinity's list of potions with one name
 * that is also a spell.
 */
function mostlyKnown(table: SpellTable, index: SpellIndex | undefined): boolean {
  if (index === undefined) return false;
  let total = 0;
  let known = 0;
  for (const row of table.rows) {
    for (const part of row.cell.replace(NOTE, '').split(',')) {
      const name = spellName(part);
      if (name === undefined) continue;
      total += 1;
      if (knownSpellName(name, index) !== undefined) known += 1;
    }
  }
  return total > 0 && known * 2 >= total;
}

/**
 * The words before a table of columns that say a column is picked: "choose
 * an aspect of the harvest cycle", "based on the form you chose", "the
 * corresponding spells". Said only after it (a lunar sorcerer's phase, which
 * picks a free cast), they pick nothing the table gives.
 */
const PICKED = /\b(?:choose|chose|chosen|choosing|corresponding|associated with)\b/;
/** The words that say a table's first column is everyone's: "along with the spells associated with your patron's affinity". */
const ALONG_WITH = /\balong with the spells\b/;
/**
 * The words that say every spell of a table is learned, whatever its column:
 * "you learn additional spells ... as shown on the Lunar Spells table". A
 * column then is a phase that picks a free cast, not a spell list to pick.
 */
const LEARNS_TABLE =
  /\byou (?:(?:also|thereafter) )?learn (?:the |these |additional )?(?:additional )?spells\b[^.]{0,120}?\bas (?:shown|noted|listed) (?:in|on) the\b/;

/**
 * A feature's tables of columns as one choice, a named block a column, and
 * a first column every pick has when the words say so. Undefined when one
 * cannot be read whole: words that pick no column, a column that names no
 * spell the data has, a row this cannot place, two columns of one name.
 */
/** A table of columns as a table of spells a column. */
function columnsOf(t: WideTable): SpellTable[] {
  return t.columns.map((_, i) => ({
    ...(t.caption !== undefined && { caption: t.caption }),
    head: t.head,
    rows: t.rows.map((r) => ({ level: r.level, cell: r.cells[i] ?? '' })),
  }));
}

/** Whether a table of columns is one of spells: its headers say so, or it names a spell the data has. */
const ofSpells = (t: WideTable, index: SpellIndex | undefined): boolean =>
  t.spellHeads || columnsOf(t).some((c) => namesKnown(c, index));

function readWide(
  wide: readonly WideTable[],
  words: readonly string[],
  section: Section,
  index: SpellIndex | undefined,
): { common?: Gated; branches: SpellBlock[]; all: boolean } | undefined {
  let common: Gated | undefined;
  const branches: SpellBlock[] = [];
  let all: boolean | undefined;
  const names = new Set<string>();
  // The first line that says so, once, so many tables cost no more than one.
  const first = (re: RegExp) => {
    const at = words.findIndex((w) => re.test(w));
    return at < 0 ? Number.POSITIVE_INFINITY : at;
  };
  const picked = first(PICKED);
  const along = first(ALONG_WITH);
  const learns = first(LEARNS_TABLE);
  for (const t of wide) {
    // Words before the table pick a column, or say every one is learned.
    const together = picked >= t.at && section === 'known' && learns < t.at;
    if (picked >= t.at && !together) return undefined;
    // Every table is a pick, or none is.
    if (all !== undefined && all !== together) return undefined;
    all = together;
    const shared = along < t.at;
    // Class levels or spell levels by the whole table's rows, not a column's
    // own: a column blank at 7th and 9th still opens at the same levels.
    const levels = t.rows.flatMap((r) => {
      const level = rowLevel(r.level);
      return level === undefined || !r.cells.some(filled) ? [] : [{ level }];
    });
    const classLevels = oddClassLevels(levels);
    for (const [i, column] of columnsOf(t).entries()) {
      const spells = namesKnown(column, index)
        ? readTable(column, section, index, { classLevels })
        : undefined;
      if (spells === undefined) return undefined;
      if (together || (shared && i === 0)) {
        common ??= {};
        for (const [gate, names] of Object.entries(spells))
          for (const n of names) add(common, gate, n);
        continue;
      }
      // `Air Spells` is the Air pick.
      const name = (t.columns[i] ?? '').replace(/\s+spells$/i, '').trim();
      if (name === '' || names.has(name.toLowerCase())) return undefined;
      names.add(name.toLowerCase());
      branches.push({ name, [section]: spells });
    }
  }
  return { ...(common !== undefined && { common }), branches, all: all === true };
}

/**
 * A frame's catch as names: `power word heal and power word kill` when
 * plural, else whole. One of two (`the druidcraft or thaumaturgy cantrip`) is
 * a pick, which this does not read.
 */
function namesIn(raw: string, plural: boolean): string[] {
  if (!plural && / or /.test(raw)) return [];
  const parts = plural ? raw.split(/,? (?:and|or) |, /) : [raw];
  const names = parts.map(spellName);
  return names.every((n) => n !== undefined) ? (names as string[]) : [];
}

/** The sentences of a feature's words. */
function sentencesOf(words: readonly string[]): string[] {
  return words.flatMap((w) => w.split(/(?<=[.;!?]) /));
}

/**
 * The `additionalSpells` a class's, subclass's or option's features give,
 * undefined for none, and whether a table of spells was left as text.
 * `tables` reads tables of spells: a subclass's or an option's, not a class's
 * own, whose tables are its spellcasting or optional lists. `index` is the
 * spells the file and the installed data have.
 */
export function readFeatureSpells(
  features: readonly FeatureText[],
  opts: {
    tables: boolean;
    index?: SpellIndex | undefined;
    /**
     * The `casterProgression` of the class the features are the class's or a
     * subclass's of (`full`, `1/2`, `artificer`...). A table of spells by spell
     * level that is learned or always prepared opens each level where the
     * class's slots do, so without it such a table stays as text.
     */
    progression?: string | undefined;
  },
): { blocks?: SpellBlock[]; unread: boolean } {
  const common: Partial<Record<Section, Gated>> = {};
  const branches: SpellBlock[] = [];
  let unread = false;
  for (const f of features) {
    const read = readEntries(f.entries);
    if (opts.tables && read.odd > 0) unread = true;
    const feature = String(f.level);
    // A sentence's name as the spell the index has; none for one it vouches is no spell.
    const spell = (raw: string): string | undefined => {
      const index = opts.index;
      if (index === undefined) return raw;
      const known = knownSpellName(raw, index);
      if (known !== undefined) return known;
      if (index.vouches?.() !== true) return raw;
      unread = true;
      return undefined;
    };
    for (const s of sentencesOf(read.words)) {
      for (const m of s.matchAll(ALWAYS_PREPARED)) {
        const before = s.slice(Math.max(0, m.index - 20), m.index);
        if (m[1] === undefined && (CONDITION.test(s) || CONDITION_BEFORE.test(before))) continue;
        for (const n of namesIn(m[2] ?? '', m[3] === 'spells').flatMap((r) => spell(r) ?? []))
          add((common.prepared ??= {}), feature, n);
      }
      for (const m of s.matchAll(LEARNS_CANTRIP)) {
        for (const n of namesIn(m[1] ?? '', m[2] === 'cantrips').flatMap((r) => spell(r) ?? []))
          add((common.known ??= {}), feature, `${n}#c`);
      }
    }
    // A table of columns of names that are not spells (a beast's forms) is no table of spells.
    const wide = read.wide.filter((t) => ofSpells(t, opts.index));
    if (!opts.tables || read.tables.length + wide.length === 0) continue;
    const captions = [...read.tables, ...wide].map((t) => t.caption?.toLowerCase() ?? '');
    const said = [...read.words, ...captions].join(' ');
    let section =
      sectionOf(said) ??
      (wide.length === 0 ? untoldSection(read.tables, said, f.level, opts.index) : undefined);
    // A cantrip is learned, never prepared: a feature that has a druid's
    // spells prepared and teaches a cantrip too (Witherbloom's) is learned.
    if (section === 'prepared' && LEARNED.test(said) && read.tables.some(hasCantripRow)) {
      section = 'known';
    }
    if (section === undefined) {
      // Untold, it is a table of spells only if most of its names are spells
      // the data has, not a Channel Divinity's challenge ratings by level.
      if (wide.length > 0 || read.tables.some((t) => mostlyKnown(t, opts.index))) unread = true;
      continue;
    }
    if (wide.length > 0) {
      // One choice, as with captioned tables: a second would join the first as one pick.
      const got = readWide(wide, read.words, section, opts.index);
      if (got === undefined || (!got.all && (got.branches.length < 2 || branches.length > 0))) {
        unread = true;
      } else {
        for (const [gate, names] of Object.entries(got.common ?? {}))
          for (const n of names) add((common[section] ??= {}), gate, n);
        branches.push(...got.branches);
      }
    }
    if (read.tables.length === 0) continue;
    const readOnes = read.tables.map((t) => ({
      table: t,
      spells: readTable(t, section, opts.index, {
        featureLevel: f.level,
        progression: opts.progression,
        picks: true,
      }),
    }));
    const failed = readOnes.some((r) => r.spells === undefined);
    if (failed) unread = true;
    const named = new Set(read.tables.map((t) => t.caption?.toLowerCase()));
    // Two or more tables, each captioned: a choice among them. One the
    // engine can offer only whole and only once (a second would join the
    // first as one pick), so a choice missing a table, or after another, is
    // left as text.
    const choice =
      read.tables.length > 1 && !named.has(undefined) && named.size === read.tables.length;
    if (choice && (failed || branches.length > 0)) {
      unread = true;
      continue;
    }
    const got = readOnes.flatMap(({ table, spells }) =>
      spells === undefined ? [] : [{ table, spells }],
    );
    for (const { table, spells } of got) {
      if (choice) {
        branches.push({ name: table.caption ?? '', [section]: spells });
        continue;
      }
      const into = (common[section] ??= {});
      for (const [gate, names] of Object.entries(spells)) for (const n of names) add(into, gate, n);
    }
  }
  const blocks: SpellBlock[] = [];
  if (Object.keys(common).length > 0) blocks.push(common);
  blocks.push(...branches);
  return blocks.length > 0 ? { blocks, unread } : { unread };
}

/**
 * The words just before a `spell list`, up to two: `from the warlock spell
 * list`, `the blood hunter spell list`. Each word is bounded, so a start is
 * looked past at most that far.
 */
const CLASS_LIST = /([a-z']{1,20}(?: [a-z']{1,20})?) spell list\b/g;
/** The end of the words before a class's name that join it to another. */
const JOINED = /(?:\b(?:or|and) |, ?)$/;

/**
 * The one class whose spell list a subclass caster's features name, as
 * `classNamed` names it (`Warlock`), or undefined when they name none or two.
 */
export function namedClassList(
  texts: readonly string[],
  classNamed: (name: string) => string | undefined,
): string | undefined {
  const named = new Set<string>();
  for (const text of texts) {
    const lower = text.toLowerCase();
    for (const m of lower.matchAll(CLASS_LIST)) {
      // The longest class name the last words make: `the blood hunter` is the Blood Hunter's.
      const words = (m[1] ?? '').split(' ');
      for (let n = words.length; n > 0; n -= 1) {
        const name = classNamed(words.slice(-n).join(' '));
        if (name === undefined) continue;
        // `the wizard or sorcerer spell list`, `the cleric, druid, or wizard
        // spell list`: one of several, which names no one list.
        const before =
          n < words.length
            ? `${words.slice(0, -n).join(' ')} `
            : lower.slice(Math.max(0, m.index - 5), m.index);
        if (JOINED.test(before)) return undefined;
        named.add(name);
        break;
      }
    }
  }
  const [only] = named;
  return named.size === 1 ? only : undefined;
}

type Row = Record<string, unknown>;

/**
 * A subclass caster with no list of its own (none it lists, no spell of the
 * file naming it) casts from the class list its features name: a Profane
 * Soul's warlock list, a Wildkeeper's druid one. That class's list is added to
 * every block of its `additionalSpells`, as a block more would be a choice.
 * A printing of an official subclass keeps the official one's list.
 */
export function giveNamedClassLists(
  out: { spell: Row[]; subclass: Row[]; subclassFeature: Row[] },
  classNamed: (name: string) => string | undefined,
): void {
  const key = (...parts: unknown[]) => parts.map((p) => String(p).toLowerCase()).join('|');
  const listed = new Set<string>();
  for (const spell of out.spell) {
    const lists = (spell.classes as { fromSubclass?: unknown } | undefined)?.fromSubclass;
    for (const s of Array.isArray(lists) ? (lists as Row[]) : []) {
      const cls = (s.class as Row | undefined)?.name;
      const sub = s.subclass as Row | undefined;
      listed.add(key(cls, sub?.name));
    }
  }
  const texts = new Map<string, string[]>();
  for (const f of out.subclassFeature) {
    const at = key(f.className, f.subclassShortName, f.subclassSource);
    let list = texts.get(at);
    if (list === undefined) texts.set(at, (list = []));
    list.push(plainText(Array.isArray(f.entries) ? (f.entries as Entry[]) : []));
  }
  for (const e of out.subclass) {
    if (e.casterProgression === undefined || e.printingOf !== undefined) continue;
    if (Array.isArray(e.subclassSpells) && e.subclassSpells.length > 0) continue;
    if (listed.has(key(e.className, e.name))) continue;
    const named = namedClassList(
      texts.get(key(e.className, e.shortName, e.source)) ?? [],
      classNamed,
    );
    if (named === undefined) continue;
    const filter = { all: `class=${named}` };
    const blocks = Array.isArray(e.additionalSpells) ? (e.additionalSpells as Row[]) : [];
    e.additionalSpells = (blocks.length > 0 ? blocks : [{}]).map((b) => {
      const expanded = { ...((b.expanded as Row | undefined) ?? {}) };
      expanded._ = [...(Array.isArray(expanded._) ? expanded._ : []), filter];
      return { ...b, expanded };
    });
  }
}
