/**
 * A Fight Club 5e `<spell>` into a 5etools spell. Spells carry most of their
 * rules as short strings ("Self (15-foot cone)", "Concentration, up to 1
 * minute"), so nearly everything maps; what does not parse stays readable as
 * a line of text and is reported.
 */
import { onlyRoll, textUpcastTag } from '../../data5e/entries/upcast';
import type { RulesVersion } from '../../data5e/rulesVersion';
import { DAMAGE_TYPES } from '../../engine/vocabulary';
import { spellScalesAttackCount } from '../../play/spellAttacks';
import { childElements, childText, childTexts, textContent, type XmlElement } from '../xml';
import { BASE_CLASSES } from './classOption';
import {
  citationEntry,
  extraClassKey,
  type Fc5Context,
  type Fc5Result,
  type FileClass,
  type FileClasses,
  placeEntity,
  placeMarked,
} from './context';
import {
  dropMarkers,
  type Entry,
  entryName,
  inlineText,
  own,
  parenthetical,
  plainText,
  readText,
  splitName,
} from './text';

const SCHOOLS: Record<string, string> = {
  a: 'A',
  abjuration: 'A',
  c: 'C',
  conjuration: 'C',
  d: 'D',
  divination: 'D',
  en: 'E',
  e: 'E',
  enchantment: 'E',
  ev: 'V',
  v: 'V',
  evocation: 'V',
  i: 'I',
  illusion: 'I',
  n: 'N',
  necromancy: 'N',
  t: 'T',
  transmutation: 'T',
  p: 'P',
  psionic: 'P',
};

const UNITS: Record<string, string> = {
  action: 'action',
  actions: 'action',
  'bonus action': 'bonus',
  'bonus actions': 'bonus',
  // Fight Club files write "1 bonus" for a bonus action.
  bonus: 'bonus',
  reaction: 'reaction',
  reactions: 'reaction',
  minute: 'minute',
  minutes: 'minute',
  hour: 'hour',
  hours: 'hour',
  round: 'round',
  rounds: 'round',
};

/** "1 action", "Bonus Action", "1 reaction, which you take when…", "10 minutes". */
export function parseTime(raw: string): Record<string, unknown>[] | undefined {
  const out: Record<string, unknown>[] = [];
  // "1 action or 8 hours" is two times; "…when you or a creature…" is one condition.
  const alternatives = raw.split(
    /\s+or\s+(?=(?:\d+\s+)?(?:bonus action|bonus|action|reaction|minute|hour|round)s?\b)/i,
  );
  for (const part of alternatives) {
    const m =
      /^(\d+)?\s*(bonus actions?|bonus|actions?|reactions?|minutes?|hours?|rounds?)\b\s*,?\s*(.*)$/i.exec(
        part.trim(),
      );
    if (m === null) return undefined;
    const unit = UNITS[(m[2] ?? '').toLowerCase()];
    if (unit === undefined) return undefined;
    const time: Record<string, unknown> = { number: Number(m[1] ?? 1), unit };
    const condition = (m[3] ?? '').trim();
    if (condition !== '') time.condition = condition;
    out.push(time);
  }
  return out.length > 0 ? out : undefined;
}

const SHAPES = ['cone', 'cube', 'cylinder', 'emanation', 'hemisphere', 'line', 'radius', 'sphere'];

/** "Varies", "Special, see text", "same plane of existence as caster": a range the spell's text decides. */
const SPECIAL_RANGE =
  /^(?:special|varies)\b|^same (?:place|plane) of existence as (?:the )?caster$|^self \(varies\)$/;

/**
 * The area a "Self" range names, written many ways: "15-foot cone",
 * "10-foot-radius sphere", "15-foot radius, 15 feet high", "5-foot-radius,
 * 10-foot-high cylinder", "10-foot-radius, 5-foot-wide ring". The first
 * distance is the reach; the shape is the last shape word, a radius when it
 * has no words. Undefined when it does not open on a distance, or names a
 * shape this does not know.
 */
function selfArea(inner: string): Record<string, unknown> | undefined {
  const m = /^(\d+)[- ](foot|feet|ft\.?|miles?)\b(.*)$/.exec(inner.trim());
  if (m === null) return undefined;
  const words = (m[3] ?? '').match(/[a-z]+/g) ?? [];
  const shapes = words.filter((w) => SHAPES.includes(w));
  // "Self (10 feet)" is a radius; "Self (5-foot blob)" is a shape this does not know.
  if (words.length > 0 && shapes.length === 0) return undefined;
  const shape = shapes[shapes.length - 1] ?? 'radius';
  const unit = (m[2] ?? '').startsWith('mile') ? 'miles' : 'feet';
  return { type: shape, distance: { type: unit, amount: Number(m[1]) } };
}

/**
 * "90 feet", "Self", "Touch", "Self (15-foot cone)", "Self (10-foot-radius
 * sphere)", "1 mile", "90 feet (20-foot-radius sphere)" (the reach, the area
 * in the text), "Self (15-foot radius, 15 feet high)", "Varies".
 */
export function parseRange(raw: string): Record<string, unknown> | undefined {
  const text = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  for (const kind of ['self', 'touch', 'sight', 'unlimited']) {
    if (text === kind) return { type: 'point', distance: { type: kind } };
  }
  if (SPECIAL_RANGE.test(text)) return { type: 'special' };
  if (/^(?:half|1\/2)(?: a)? mile$/.test(text)) {
    return { type: 'point', distance: { type: 'feet', amount: 2640 } };
  }
  // Any area after the reach is in the spell's text, not the range: "90 feet (20-foot-radius sphere)".
  const point = /^(\d+)\s*(feet|foot|ft\.?|miles?)(?: \(.*\))?$/.exec(text);
  if (point !== null) {
    const miles = (point[2] ?? '').startsWith('mile');
    return {
      type: 'point',
      distance: { type: miles ? 'miles' : 'feet', amount: Number(point[1]) },
    };
  }
  // "Self (15-foot cone)", also unclosed ("Self (15-foot cone") as a file may write it.
  const self = /^self\s*\((.*?)\)?$/.exec(text);
  if (self !== null) return selfArea(self[1] ?? '');
  // "15-foot cone": the area alone, which a spell of no reach has.
  if (/^\d+[- ](?:foot|feet|ft\.?)[- ][a-z]+$/.test(text)) return selfArea(text);
  return undefined;
}

/**
 * "V, S, M (a pinch of salt, which the spell consumes)". A comma a file leaves
 * out ("V, S M (...)") and a line break inside the material text are read as
 * they were meant.
 */
export function parseComponents(raw: string): Record<string, unknown> | undefined {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  const text = raw.replace(/\s+/g, ' ');
  for (let at = 0; at < text.length; at += 1) {
    const ch = text.charAt(at);
    if (ch === '(') depth += 1;
    if (ch === ')') depth = Math.max(0, depth - 1);
    // "V, S M (...)": a bare letter, then another component's letter.
    const missing =
      ch === ' ' &&
      depth === 0 &&
      current.length <= 2 &&
      /^[VSM]$/i.test(current.trim()) &&
      /^[VSM]$/i.test(text.charAt(at + 1)) &&
      !/[a-z]/i.test(text.charAt(at + 2));
    if ((ch === ',' && depth === 0) || missing) {
      parts.push(current.trim());
      current = '';
    } else current += ch;
  }
  parts.push(current.trim());
  const out: Record<string, unknown> = {};
  for (const part of parts) {
    const m = /^([VSMR])\b\s*(?:\((.*)\))?$/i.exec(part);
    if (m === null) {
      if (part !== '') return undefined;
      continue;
    }
    const key = (m[1] ?? '').toLowerCase();
    out[key] = key === 'm' && m[2] !== undefined ? m[2].trim() : true;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

const DURATION_UNITS: Record<string, string> = {
  round: 'round',
  minute: 'minute',
  hour: 'hour',
  day: 'day',
  week: 'week',
  year: 'year',
};

/**
 * The typos Fight Club files carry in a duration: "Instantenous", "up to l
 * minute" (a lowercase L for the 1), "I hour" (a capital I), "up 1 hour".
 */
function tidyDuration(raw: string): string {
  return (
    raw
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .replace(/\.$/, '')
      .replace(/\binstantenous\b/, 'instantaneous')
      .replace(/\b[li](?= (?:round|minute|hour|day|week|year)s?\b)/, '1')
      .replace(/\bup (?=\d)/, 'up to ')
      // "(see below)", ", see text": the spell's text says more, which stays there.
      .replace(/[,;]? ?\(?see (?:text|below|above|description)\)?$/, '')
      .trim()
  );
}

/** One duration as the data writes it, and whether the words say more than it does. */
interface OneDuration {
  duration: Record<string, unknown>;
  /** The words carry something the duration cannot ("until cured"), so they stay in the text. */
  lossy: boolean;
}

function oneDuration(text: string): OneDuration | undefined {
  const exact = (duration: Record<string, unknown>): OneDuration => ({ duration, lossy: false });
  if (text === 'instantaneous' || text === 'instant') return exact({ type: 'instant' });
  if (text === 'special' || text === 'varies') return exact({ type: 'special' });
  if (text === 'permanent') return exact({ type: 'permanent' });
  // "Concentration" alone has no limit to read, but the spell is a concentration one.
  if (/^concentration(?:, (?:special|varies))?$/.test(text)) {
    return exact({ type: 'special', concentration: true });
  }
  const until =
    /^(concentration, )?until (dispelled|triggered)(?: or (dispelled|triggered))?$/.exec(text);
  if (until !== null) {
    const ends = [until[2], until[3]]
      .filter((e): e is string => e !== undefined)
      .map((e) => (e === 'dispelled' ? 'dispel' : 'trigger'));
    return exact({
      type: 'permanent',
      ends,
      ...(until[1] === undefined ? {} : { concentration: true }),
    });
  }
  // Ends the way the data can say (dispel), and a second way it cannot.
  if (text === 'until dispelled or destroyed') {
    return { duration: { type: 'permanent', ends: ['dispel'] }, lossy: true };
  }
  if (text === 'until cured') return { duration: { type: 'permanent' }, lossy: true };
  const timed =
    /^(concentration,?\s*)?(?:up to\s+)?(\d+)\s+(round|minute|hour|day|week|year)s?$/.exec(text);
  if (timed !== null) {
    const unit = DURATION_UNITS[timed[3] ?? ''];
    if (unit === undefined) return undefined;
    const duration: Record<string, unknown> = {
      type: 'timed',
      duration: { type: unit, amount: Number(timed[2]) },
    };
    if (timed[1] !== undefined) duration.concentration = true;
    return exact(duration);
  }
  return undefined;
}

/**
 * "Instantaneous", "Concentration, up to 1 minute", "8 hours", "Until dispelled
 * or triggered", and the two durations of "Instantaneous, 1 hour" and
 * "Instantaneous or 1 hour (see below)". Undefined for a duration this does not
 * read ("1 turn": the data has no such unit).
 */
function readDuration(
  raw: string,
): { duration: Record<string, unknown>[]; lossy: boolean } | undefined {
  const text = tidyDuration(raw);
  const both = /^(instantaneous|instant)(?:, | or |; )(.+)$/.exec(text);
  if (both !== null) {
    const later = oneDuration(both[2] ?? '');
    if (later === undefined) return undefined;
    return { duration: [{ type: 'instant' }, later.duration], lossy: later.lossy };
  }
  const one = oneDuration(text);
  return one === undefined ? undefined : { duration: [one.duration], lossy: one.lossy };
}

export function parseDuration(raw: string): Record<string, unknown>[] | undefined {
  return readDuration(raw)?.duration;
}

interface ClassLists {
  classes: string[];
  subclasses: { className: string; subclassName: string }[];
  /** Classes the file converts, by the name and source they convert to. */
  fileClasses: FileClass[];
  edition?: RulesVersion;
  /** Whether the list marks both editions (`Paladin [5.5e], Tamer [Legacy]`). */
  mixed?: boolean;
}

/** How many brackets deep {@link subclassOf} unwraps a subclass's name. */
const MAX_WRAPS = 4;

/**
 * A subclass's name from what follows its class in a class list, as the
 * converted subclass is named (`entryName` of the pick): `(Origami Mage)`,
 * `((Origami Mage) (TP))` and `(Origami Mage) (TP)` are all `Origami Mage`;
 * `(Hunt Domain (Tome of Heroes) (HB))` is `Hunt Domain (Tome of Heroes)`.
 */
function subclassName(rest: string): string {
  let name = entryName(rest).name;
  for (let n = 0; n < MAX_WRAPS && name.startsWith('('); n += 1) {
    const close = closingBracket(name);
    if (close < 0) break;
    name = entryName(`${name.slice(1, close)} ${name.slice(close + 1)}`).name;
  }
  return name;
}

/** Where the bracket that opens a text closes, or -1. */
function closingBracket(text: string): number {
  let depth = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '(') depth += 1;
    else if (text[i] === ')') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * A class list's entry as a class and a subclass, when it leads with a class
 * the rules or the file have: the longest such lead, so `Tamer (Heliana)
 * (Splicer)` is the Tamer (Heliana)'s Splicer. Edition markers and book tags
 * anywhere are not part of either name. Undefined when no lead is a class,
 * or nothing follows it.
 */
function subclassOf(
  entry: string,
  fileClasses: FileClasses | undefined,
): { base: string; inner: string } | undefined {
  const name = dropMarkers(entry).replace(/\s+/g, ' ').trim();
  // Where each of the first few top-level brackets opens: no class's name holds
  // more (`Blood Hunter (Alt. LaserLlama)`), and each lead tried costs its length.
  const cuts: number[] = [];
  let depth = 0;
  for (let i = 0; i < name.length && cuts.length < MAX_WRAPS; i += 1) {
    if (name[i] === '(') {
      if (depth === 0 && i > 0) cuts.push(i);
      depth += 1;
    } else if (name[i] === ')') depth = Math.max(0, depth - 1);
  }
  for (let k = cuts.length - 1; k >= 0; k -= 1) {
    const lead = name.slice(0, cuts[k]).trim();
    const file = fileClasses?.get(entryName(lead).name.toLowerCase());
    if (file === undefined && !BASE_CLASSES.has(lead.toLowerCase())) continue;
    const inner = subclassName(name.slice(cuts[k]));
    return inner === '' ? undefined : { base: file?.name ?? lead, inner };
  }
  return undefined;
}

/**
 * "Wizard, Sorcerer", "School: Evocation, Wizard", "Wizard [5.5e]",
 * "Fighter (Eldritch Knight)", "Artificer (UA)". A class the file converts is
 * found by its whole name first, so `Witch (Valda)` is that class and not a
 * Witch's subclass.
 */
export function readClasses(raw: string, fileClasses?: FileClasses): ClassLists {
  const out: ClassLists = { classes: [], subclasses: [], fileClasses: [] };
  const seen = new Set<string>();
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    // Filter tags some files mix in: "School: Evocation", "Ritual Caster", "Touch Spells".
    if (trimmed === '' || /^school:|^ritual caster$|\bspells$/i.test(trimmed)) continue;
    const { name, edition } = splitName(trimmed);
    if (edition !== undefined) {
      if (out.edition !== undefined && out.edition !== edition) out.mixed = true;
      out.edition = edition;
    }
    const fileClass = fileClasses?.get(entryName(trimmed).name.toLowerCase());
    if (fileClass !== undefined) {
      if (!seen.has(fileClass.name.toLowerCase())) {
        seen.add(fileClass.name.toLowerCase());
        out.fileClasses.push(fileClass);
      }
      continue;
    }
    const sub = subclassOf(trimmed, fileClasses) ?? parenthetical(name);
    if (sub !== undefined && !/^UA$/i.test(sub.inner)) {
      out.subclasses.push({ className: sub.base, subclassName: sub.inner });
      continue;
    }
    const base = name.replace(/\s*\(UA\)$/i, '').trim();
    if (base !== '' && !seen.has(base.toLowerCase())) {
      seen.add(base.toLowerCase());
      out.classes.push(base);
    }
  }
  return out;
}

/**
 * A spell's `classes` field from the lists its entry names, or undefined for
 * none: a class of the rules by its edition's core book, one the file
 * converts by the source it converts to.
 */
export function classListsField(
  classes: ClassLists,
  edition: RulesVersion,
): Record<string, unknown> | undefined {
  if (
    classes.classes.length === 0 &&
    classes.subclasses.length === 0 &&
    classes.fileClasses.length === 0
  ) {
    return undefined;
  }
  const classSource = edition === '2024' ? 'XPHB' : 'PHB';
  const lists: Record<string, unknown> = {};
  const fromClassList = [
    ...classes.classes.map((name) => ({ name, source: classSource })),
    ...classes.fileClasses,
  ];
  if (fromClassList.length > 0) lists.fromClassList = fromClassList;
  if (classes.subclasses.length > 0) {
    lists.fromSubclass = classes.subclasses.map((s) => ({
      class: { name: s.className, source: classSource },
      subclass: { name: s.subclassName, shortName: s.subclassName, source: classSource },
    }));
  }
  return lists;
}

/** Lead-ins 5etools keeps in `entriesHigherLevel`, a cantrip's upgrade included. */
const HIGHER_LEVEL_NAMES =
  /^(?:at higher levels|using a higher-level spell slot|higher levels?|cantrip upgrade)$/i;

interface DiceRoll {
  level: number;
  count: number;
  sides: number;
  /** A flat bonus written with the dice ("+40"), or ''. */
  bonus: string;
}

/**
 * `<roll level="3">5d4</roll>` grouped by description. A flat bonus stays
 * with the dice (`10d6+40`), as the roll chip in the text has it; a bonus
 * named by placeholder (`3d12+%0`, the spellcasting modifier) is not part of
 * the chip's dice, so it is dropped.
 */
function levelRolls(el: XmlElement): { label: string; rolls: DiceRoll[] } {
  const groups = new Map<string, DiceRoll[]>();
  for (const roll of childElements(el, 'roll')) {
    const level = Number(roll.attrs.level);
    const m = /^(\d+)d(\d+)(?:\s*([+-])\s*(?:(\d+)|%\d|SPELL|PROF|LVL))?$/i.exec(
      textContent(roll).trim(),
    );
    if (!Number.isInteger(level) || m === null) continue;
    const key = (roll.attrs.description ?? '').toLowerCase();
    const list = groups.get(key) ?? [];
    const bonus = m[4] === undefined ? '' : `${m[3] ?? '+'}${m[4]}`;
    list.push({ level, count: Number(m[1]), sides: Number(m[2]), bonus });
    groups.set(key, list);
  }
  // The first description with rolls at two or more levels; its words label
  // the scaling, so the label and the dice come from the same rolls.
  for (const [description, list] of groups) {
    if (list.length >= 2) {
      return { label: description || 'damage', rolls: list.sort((a, b) => a.level - b.level) };
    }
  }
  return { label: 'damage', rolls: [] };
}

/** A cantrip's damage by character level: `{"1": "1d6", "5": "2d6", …}`. */
function cantripScaling(el: XmlElement): Record<string, unknown> | undefined {
  const { label, rolls } = levelRolls(el);
  if (rolls.length < 2) return undefined;
  const scaling: Record<string, string> = {};
  for (const r of rolls) scaling[String(Math.max(1, r.level))] = `${r.count}d${r.sides}`;
  return { label, scaling };
}

/** Higher-level text that caps the dice: "(maximum 6d10)", "up to 3d10", its dice tagged or not. */
const UPCAST_CAP = /\bmaximum\b|\b(?:up to|no more than) (?:\{@dice )?\d{1,2}d\d{1,3}\b/i;

/**
 * The upcast tag the sheet reads (`{@scaledamage 4d4|2-9|1d4}`), when the
 * rolls grow by the same dice every slot level. The file's rolls often stop
 * short of 9th level (Color Spray's at 8th), so the tag runs to 9th, as the
 * official data writes it, unless the text names a cap (`capped`: Hail of
 * Thorns' "maximum 6d10", {@link UPCAST_CAP}), where it stops at the file's last roll.
 */
function upcastTag(el: XmlElement, spellLevel: number, capped: boolean): string | undefined {
  const { rolls } = levelRolls(el);
  const first = rolls[0];
  const second = rolls[1];
  if (first === undefined || second === undefined || first.level !== spellLevel) return undefined;
  const step = second.count - first.count;
  if (step <= 0) return undefined;
  for (let k = 1; k < rolls.length; k += 1) {
    const prev = rolls[k - 1];
    const cur = rolls[k];
    if (prev === undefined || cur === undefined) return undefined;
    if (cur.sides !== first.sides || cur.bonus !== first.bonus) return undefined;
    if (cur.count - prev.count !== step * (cur.level - prev.level)) return undefined;
  }
  const last = capped ? (rolls[rolls.length - 1]?.level ?? 9) : 9;
  const base = `${first.count}d${first.sides}${first.bonus}`;
  return `{@scaledamage ${base}|${spellLevel}-${last}|${step}d${first.sides}}`;
}

const ROLL = '\\{@(?:dice|damage) (\\d{1,3})d(\\d{1,3})\\}';
/**
 * "increases by 1d10 when you reach 5th level (2d10), 11th level (3d10), and
 * 17th level (4d10)", "when you reach certain levels: 5th level (2d6), ...",
 * and the 2024 "when you reach levels 5 (2d10), 11 (3d10), and 17 (4d10)".
 */
const CANTRIP_STEPS = new RegExp(
  `increases by ${ROLL} when you reach (?:certain levels:\\s*)?(?:5(?:th)? level|levels? 5) \\(${ROLL}\\), (?:11(?:th)? level|11) \\(${ROLL}\\),? and (?:17(?:th)? level|17) \\(${ROLL}\\)`,
  'i',
);
/**
 * Two-outcome cantrip ladder (Toll the Dead): "increases by one die when you
 * reach 5th level (2d8 or 2d12), 11th level (3d8 or 3d12), and 17th level (4d8 or 4d12)".
 */
const CANTRIP_TWO_OUTCOMES = new RegExp(
  `increases by one die when you reach (?:certain levels:\\s*)?(?:5(?:th)? level|levels? 5) \\(${ROLL} or ${ROLL}\\), (?:11(?:th)? level|11) \\(${ROLL} or ${ROLL}\\),? and (?:17(?:th)? level|17) \\(${ROLL} or ${ROLL}\\)`,
  'i',
);

/**
 * A cantrip's damage by character level from its text alone, for a file
 * without a roll per level ({@link cantripScaling}). The 1st-level dice must
 * be the text's one damage roll of that die, so the ladder is this spell's.
 */
export function textCantripScaling(
  entries: Entry[],
  higher: Entry[],
): Record<string, unknown> | Record<string, unknown>[] | undefined {
  const all = plainText([...entries, ...higher]);
  const main = plainText(entries);
  const two = CANTRIP_TWO_OUTCOMES.exec(all);
  if (two !== null) {
    const s1 = two[2];
    const s2 = two[4];
    if (
      s1 !== undefined &&
      s2 !== undefined &&
      [two[6], two[10]].every((s) => s === s1) &&
      [two[8], two[12]].every((s) => s === s2)
    ) {
      const c1 = [Number(two[1]) - 1, Number(two[1]), Number(two[5]), Number(two[9])];
      const c2 = [Number(two[3]) - 1, Number(two[3]), Number(two[7]), Number(two[11])];
      if (
        c1[0] === 1 &&
        c1[1] === 2 &&
        c1[2] === 3 &&
        c1[3] === 4 &&
        c2[0] === 1 &&
        c2[1] === 2 &&
        c2[2] === 3 &&
        c2[3] === 4 &&
        onlyRoll(main, 'damage', s1) === `1d${s1}` &&
        onlyRoll(main, 'damage', s2) === `1d${s2}`
      ) {
        const typeOf = (base: string) =>
          new RegExp(`\\{@damage ${base}\\} (${DAMAGE_TYPES.join('|')}) damage`, 'i')
            .exec(main)?.[1]
            ?.toLowerCase();
        const t1 = typeOf(`1d${s1}`);
        const t2 = typeOf(`1d${s2}`);
        return [
          {
            label: t1 === undefined ? 'damage' : `${t1} damage`,
            scaling: { '1': `1d${s1}`, '5': `2d${s1}`, '11': `3d${s1}`, '17': `4d${s1}` },
          },
          {
            label: t2 === undefined ? 'damage (alternate)' : `${t2} damage (alternate)`,
            scaling: { '1': `1d${s2}`, '5': `2d${s2}`, '11': `3d${s2}`, '17': `4d${s2}` },
          },
        ];
      }
    }
  }
  const m = CANTRIP_STEPS.exec(all);
  if (m === null) return undefined;
  const sides = m[2];
  if ([m[4], m[6], m[8]].some((s) => s !== sides)) return undefined;
  const step = Number(m[1]);
  const at5 = Number(m[3]);
  const at11 = Number(m[5]);
  const at17 = Number(m[7]);
  const counts = [at5 - step, at5, at11, at17];
  if (at5 - step !== step || at11 !== at5 + step || at17 !== at11 + step) return undefined;
  const base = `${counts[0]}d${sides}`;
  if (onlyRoll(main, 'damage', sides ?? '') !== base) return undefined;
  const type = new RegExp(`\\{@damage ${base}\\} (${DAMAGE_TYPES.join('|')}) damage`, 'i')
    .exec(main)?.[1]
    ?.toLowerCase();
  const label = type === undefined ? 'damage' : `${type} damage`;
  const scaling: Record<string, string> = {};
  for (const [i, level] of ['1', '5', '11', '17'].entries())
    scaling[level] = `${counts[i]}d${sides}`;
  return { label, scaling };
}

/** "a 15-foot Cone", "a 10-foot Emanation": the 2024 book's area, in its text. */
const AREA = /\b(\d{1,3})-foot (cone|emanation)\b/gi;

/**
 * A 2024 spell's area as its range, where Fight Club gives the reach alone:
 * Burning Hands' range is "15 feet" and its text says "a 15-foot Cone", and
 * Spirit Guardians' is "Self" with "a 15-foot Emanation"; the 2024 book writes
 * Self (15-foot Cone) and Self (15-foot Emanation). Read only where every such
 * area in the text is the same and fits the range given. A cone in a spell of
 * range Self may be one the spell lets you make later (Draconic
 * Transformation's breath), so that stays Self.
 */
function areaRange(
  range: Record<string, unknown>,
  prose: string,
): Record<string, unknown> | undefined {
  const areas = new Set(
    [...prose.matchAll(AREA)].map((m) => `${m[1]} ${(m[2] ?? '').toLowerCase()}`),
  );
  if (areas.size !== 1) return undefined;
  const [size, shape] = ([...areas][0] ?? '').split(' ');
  const distance = range.distance as { type?: string; amount?: number } | undefined;
  if (range.type !== 'point' || distance === undefined) return undefined;
  const fits =
    (shape === 'emanation' && distance.type === 'self') ||
    (shape === 'cone' && distance.type === 'feet' && distance.amount === Number(size));
  return fits ? { type: shape, distance: { type: 'feet', amount: Number(size) } } : undefined;
}

/** Put the upcast tag where the higher-level text names the step dice. */
function withUpcastTag(higher: Entry[], tag: string): Entry[] | undefined {
  const step = /\|([^|}]+)\}$/.exec(tag)?.[1];
  if (step === undefined) return undefined;
  const pattern = new RegExp(`\\{@(?:dice|damage) ${step.replace(/[+]/g, '\\+')}\\}`);
  let placed = false;
  const place = (e: Entry): Entry => {
    if (placed) return e;
    if (typeof e === 'string') {
      if (!pattern.test(e)) return e;
      placed = true;
      return e.replace(pattern, tag);
    }
    const inner = e.entries;
    return Array.isArray(inner) ? { ...e, entries: (inner as Entry[]).map(place) } : e;
  };
  const out = higher.map(place);
  return placed ? out : undefined;
}

/**
 * A save the spell forces: "makes a Dexterity saving throw", "succeed on a
 * Wisdom saving throw". Not "Advantage on Wisdom saving throws", which is a
 * benefit the spell gives, and which 5etools does not list either.
 */
export const SAVE =
  /\b(?:an?|one|another|makes?|succeeds? on|fails?)\s+(?:DC \d+\s+)?(strength|dexterity|constitution|intelligence|wisdom|charisma) saving throws?\b/gi;
export const ATTACK = /\b(melee|ranged) spell attack/gi;

export function convertSpell(el: XmlElement, ctx: Fc5Context): Fc5Result {
  const rawName = childText(el, 'name');
  if (rawName === undefined) return { skip: 'it has no name' };
  const reasons: string[] = [];
  const named = entryName(rawName);
  const text = readText(childTexts(el, 'text'));
  const sourceLine = childText(el, 'source') ?? text.sourceLine;
  const classes = readClasses(
    [
      childText(el, 'classes'),
      ...(ctx.extraClasses?.get(extraClassKey(named.name, named.edition)) ?? []),
    ]
      .filter((c): c is string => c !== undefined)
      .join(', '),
    ctx.classes,
  );
  const placement = placeMarked(ctx, sourceLine, named.edition, classes);
  const edition = placement.edition;

  const spell: Record<string, unknown> = { name: named.name };
  placeEntity(spell, placement);

  const level = Number(childText(el, 'level'));
  if (Number.isInteger(level) && level >= 0 && level <= 9) spell.level = level;
  else {
    spell.level = 0;
    reasons.push('its level was missing, so it reads as a cantrip');
  }

  const school = own(SCHOOLS, (childText(el, 'school') ?? '').toLowerCase());
  if (school !== undefined) spell.school = school;
  else reasons.push('no school of magic');

  // A field the sheet needs: parsed, or kept as a line of text, or missing.
  const lead: Entry[] = [];
  const unread = (label: string, raw: string | undefined) => {
    if (raw === undefined) reasons.push(`the file gives no ${label.toLowerCase()}`);
    else {
      lead.push(`{@b ${label}:} ${inlineText(raw)}`);
      reasons.push(`${label.toLowerCase()} kept as text`);
    }
  };

  const rawTime = childText(el, 'time');
  const ritualInTime = /\s+or\s+ritual$/i.test(rawTime ?? '');
  const time = parseTime((rawTime ?? '').replace(/\s+or\s+ritual$/i, ''));
  if (time !== undefined) spell.time = time;
  else {
    spell.time = [{ number: 1, unit: 'action' }];
    unread('Casting Time', rawTime);
  }

  const rawRange = childText(el, 'range');
  const range = parseRange(rawRange ?? '');
  if (range !== undefined) spell.range = range;
  else {
    spell.range = { type: 'special' };
    unread('Range', rawRange);
  }

  const rawComponents = childText(el, 'components');
  const components = rawComponents === undefined ? undefined : parseComponents(rawComponents);
  if (components !== undefined) spell.components = components;
  // "None" says the spell has no components, as a missing field does.
  else if (rawComponents !== undefined && !/^none\.?$/i.test(rawComponents.trim())) {
    unread('Components', rawComponents);
  }

  const rawDuration = childText(el, 'duration');
  const duration = readDuration(rawDuration ?? '');
  if (duration !== undefined) {
    spell.duration = duration.duration;
    // "Until cured" is permanent here; the words stay where the sheet shows them.
    if (duration.lossy && rawDuration !== undefined) {
      lead.push(`{@b Duration:} ${inlineText(rawDuration)}`);
    }
  } else {
    spell.duration = [{ type: 'special' }];
    unread('Duration', rawDuration);
  }

  const ritual = (childText(el, 'ritual') ?? '').toUpperCase();
  if (ritual === 'YES' || ritual === '1' || ritualInTime) spell.meta = { ritual: true };

  const lists = classListsField(classes, edition);
  if (lists !== undefined) spell.classes = lists;

  // Higher-level text moves to its own field, where the sheet reads upcasting.
  const entries: Entry[] = [];
  let higher: Entry[] = [];
  for (const e of text.entries) {
    if (typeof e !== 'string' && typeof e.name === 'string' && HIGHER_LEVEL_NAMES.test(e.name)) {
      higher.push(e);
    } else entries.push(e);
  }
  spell.entries = [...lead, ...entries];
  const citation = citationEntry(placement);
  if (citation !== undefined) (spell.entries as Entry[]).push(citation);

  const prose = plainText(text.entries);
  if (range !== undefined) {
    // The spell's own paragraphs: a named part ("Elemental Flux") is an effect of its own.
    const paragraphs = plainText(text.entries.filter((e) => typeof e === 'string'));
    const area = areaRange(range, paragraphs);
    if (area !== undefined) spell.range = area;
  }
  const saves = [...new Set([...prose.matchAll(SAVE)].map((m) => (m[1] ?? '').toLowerCase()))];
  if (saves.length > 0) spell.savingThrow = saves;
  const attacks = [
    ...new Set(
      [...prose.matchAll(ATTACK)].map((m) => ((m[1] ?? '').toLowerCase() === 'melee' ? 'M' : 'R')),
    ),
  ];
  if (attacks.length > 0) spell.spellAttack = attacks;

  // The file's rolls per level first; its text where it gives no such rolls.
  // Skip scaling when higher levels add attack rolls instead of dice per roll
  // (Eldritch Blast's beams, Scorching Ray's rays), since Fight Club files
  // often store the summed total across all beams or rays in `<roll>`.
  const perLevel = levelRolls(el).rolls.length >= 2;
  // The level as read, never the file's out-of-range number.
  const spellLevel = spell.level as number;
  const probe = higher.length > 0 ? { ...spell, entriesHigherLevel: higher } : spell;
  const scalesAttacks = spellScalesAttackCount(probe);
  if (spellLevel === 0) {
    if (!scalesAttacks) {
      const scaling = perLevel ? cantripScaling(el) : textCantripScaling(entries, higher);
      if (scaling !== undefined) spell.scalingLevelDice = scaling;
    }
  } else if (higher.length > 0 && !scalesAttacks) {
    const tag = perLevel
      ? upcastTag(el, spellLevel, UPCAST_CAP.test(plainText(higher)))
      : textUpcastTag(entries, higher, spellLevel);
    const tagged = tag === undefined ? undefined : withUpcastTag(higher, tag);
    if (tagged !== undefined) higher = tagged;
  }
  if (higher.length > 0) spell.entriesHigherLevel = higher;

  return { kind: 'spell', name: named.name, edition, entity: spell, placement, reasons };
}
