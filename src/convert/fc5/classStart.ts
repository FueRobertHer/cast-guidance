/**
 * A Fight Club class's start notes, the optional features named `Starting
 * Barbarian` and `Multiclass Barbarian` (`Becoming a Barbarian as a Multiclass
 * Character` in a 2024 file). The class's tags already give a first class's
 * proficiencies; these notes give what the tags do not:
 *
 * - a multiclass note's ability score minimum (`Strength 13`, `Strength 13 or
 *   Dexterity 13`, `Charisma 13, and` beside `Strength 13, or Dexterity 13`, or
 *   a sentence: `a Strength score or Dexterity score of 13 and an Intelligence
 *   score of 13`) and the proficiencies a later class gains (`Armor: shields`,
 *   `Armor Training: Shields`), as 5etools' `multiclassing`;
 * - a 2024 note's primary ability, which it needs at 13 (`Primary Ability:
 *   Wisdom`, or a playtest's `a score of at least 13 in the Monk's primary
 *   abilities, Dexterity and Wisdom`), as `primaryAbility`;
 * - a starting note's equipment lines (`(a) a greataxe or (b) any martial
 *   melee weapon`), as `startingEquipment.default`.
 */
import { abilityKey, type Entry } from './text';

/** Whether a start note is a multiclass one, not a first class's: `Multiclassing And The Barbarian` too. */
const MULTICLASS = /^multiclass(?:ing and the)? |multiclass character$/i;

export function isMulticlassNote(name: string): boolean {
  return MULTICLASS.test(name);
}

/** Every line of a note's text, list items included, in order. */
function linesOf(entries: readonly Entry[]): string[] {
  const out: string[] = [];
  const walk = (e: unknown, depth: number): void => {
    if (depth > 6) return;
    if (typeof e === 'string') out.push(e.replace(/\s+/g, ' ').trim());
    else if (Array.isArray(e)) for (const x of e) walk(x, depth + 1);
    else if (e !== null && typeof e === 'object') {
      const o = e as Record<string, unknown>;
      walk(o.items ?? o.entries, depth + 1);
    }
  };
  walk(entries, 0);
  return out.filter((l) => l !== '');
}

/** `Armor:`, `Armor Training:`, `Weapon Proficiencies:` and the like, by what they list. */
const PROFICIENCY_LINE =
  /^(armor(?: training| proficienc(?:y|ies))?|weapons?(?: proficienc(?:y|ies))?|tools?(?: proficienc(?:y|ies))?|skills?(?: proficienc(?:y|ies))?): ?(.{0,400})$/i;

export interface MulticlassNote {
  /** `{ str: 13 }`, `{ or: [{ str: 13 }, { dex: 13 }] }`. */
  requirements?: Record<string, unknown>;
  /** The proficiency lines a later class gains, as written. */
  armor?: string;
  weapons?: string;
  tools?: string;
  skills?: string;
  /** Lines naming abilities the converter could not read as a minimum. */
  unread: string[];
}

/** A word of a minimum: an ability's key, a score, `and`, `or`, or a comma. */
type Token = string;

/**
 * A line of ability scores alone (`Strength 13, and`, `Strength, Dexterity,
 * or Constitution 13`), as words and commas; undefined for any other line.
 */
function abilityWords(line: string): Token[] | undefined {
  const words = line
    .toLowerCase()
    .replace(/,/g, ' , ')
    .split(/[\s.;]+/)
    .filter((w) => w !== '');
  const ok = words.every(
    (w) =>
      abilityKey(w) !== undefined || /^\d{1,2}$/.test(w) || w === 'and' || w === 'or' || w === ',',
  );
  return ok && words.some((w) => abilityKey(w) !== undefined) ? words : undefined;
}

/** An ability's name or a score, where a minimum's first sentence is followed by more of one. */
const MORE_MINIMUM =
  /\b(?:strength|dexterity|constitution|intelligence|wisdom|charisma)\b|\b\d{1,2}\b/i;

/**
 * A line's ability scores, or those of its first sentence when words follow
 * (`Dexterity 13. Rune scribes need agile fingers`). The sentence must name a
 * score, so a line of rules alone is not read as one. `unread` when the words
 * after it name an ability or a score too (`Strength 13. You also need
 * Dexterity 13`), which the first sentence alone would leave out.
 */
function minimumWords(line: string): Token[] | 'unread' | undefined {
  const whole = abilityWords(line);
  if (whole !== undefined) return whole;
  const stop = line.indexOf('. ');
  if (stop <= 0) return undefined;
  const first = abilityWords(line.slice(0, stop));
  if (first?.some((w) => /^\d{1,2}$/.test(w)) !== true) return undefined;
  return MORE_MINIMUM.test(line.slice(stop + 2)) ? 'unread' : first;
}

/** Where one line of a minimum ends and the next begins. */
const LINE = '|';

/** One part of a minimum: scores all needed, or any one of them (`or`). */
interface Part {
  scores: [string, number][];
  any: boolean;
  /** Where its abilities are among the words. */
  abilities: number[];
  /** Where its numbers are: one that only its abilities share binds an `or`. */
  numbers: number[];
}

/**
 * Ability words as a minimum. Each line is needed, and so is each part a
 * comma's `and` splits off (`Charisma 13, and Strength 13, or Dexterity 13`);
 * a part with `or` is any one of its scores. A number names the score of the
 * abilities before it that have none. An `and` with no comma beside an `or`
 * reads two ways (`Strength 13 and Charisma 13 or Wisdom 15`), unless each
 * `or` shares one number (`Strength or Dexterity 13 and Intelligence 13`).
 */
function requirementsOf(words: readonly Token[]): Record<string, unknown> | undefined {
  // Each ability's score, by its place.
  const score = new Map<number, number>();
  // Each number's abilities, by its place.
  const scored = new Map<number, number[]>();
  let waiting: number[] = [];
  words.forEach((w, i) => {
    if (abilityKey(w) !== undefined) waiting.push(i);
    else if (/^\d{1,2}$/.test(w)) {
      for (const at of waiting) score.set(at, Number(w));
      scored.set(i, waiting);
      waiting = [];
    }
  });
  if (waiting.length > 0 || score.size === 0) return undefined;

  const parts: Part[] = [];
  const fresh = (): Part => ({ scores: [], any: false, abilities: [], numbers: [] });
  let part = fresh();
  let loose = false;
  const close = () => {
    if (part.scores.length > 0) parts.push(part);
    part = fresh();
  };
  words.forEach((w, i) => {
    const key = abilityKey(w);
    if (key !== undefined) {
      part.scores.push([key, score.get(i) ?? 0]);
      part.abilities.push(i);
    } else if (/^\d{1,2}$/.test(w)) part.numbers.push(i);
    else if (w === 'or') part.any = true;
    else if (w === LINE) {
      // `Strength 13, or` runs on to the next line, as does a line that opens
      // with `or`; any other line ends a part.
      if (words[i - 1] !== 'or' && words[i + 1] !== 'or') close();
    } else if (w === 'and') {
      const set = words[i - 1] === ',' || words[i - 1] === LINE || words[i + 1] === LINE;
      if (!set) loose = true;
      close();
    }
  });
  close();
  const anyParts = parts.filter((p) => p.any);
  // An `or` with one score is no choice: it was cut from what it chose between.
  if (anyParts.some((p) => p.scores.length < 2)) return undefined;
  // `Strength and Dexterity or Constitution 13`: the 13 is the `and`'s too.
  const bound = (p: Part) => {
    const at = p.numbers.length === 1 ? scored.get(p.numbers[0] ?? -1) : undefined;
    return at?.every((a) => p.abilities.includes(a)) === true;
  };
  if (loose && !anyParts.every(bound)) return undefined;

  const out: Record<string, unknown> = {};
  for (const p of parts.filter((x) => !x.any)) {
    for (const [k, n] of p.scores) {
      if (out[k] !== undefined && out[k] !== n) return undefined;
      out[k] = n;
    }
  }
  const groups = anyParts.map((p) => p.scores);
  if (groups.some((g) => new Set(g.map(([k]) => k)).size !== g.length)) return undefined;
  // One choice is an object a score, as the Workshop writes it; more are an
  // object each, all of its scores the choice, as 5etools writes the 2014 Fighter's.
  if (groups.length === 1) out.or = (groups[0] ?? []).map(([k, n]) => ({ [k]: n }));
  else if (groups.length > 1) out.or = groups.map((g) => Object.fromEntries(g));
  return out;
}

/**
 * A minimum in a sentence (`you must have at least a Strength score or
 * Dexterity score of 13 and an Intelligence score of 13 to take a level`):
 * what it names, or undefined for a line that is no such sentence.
 */
const MINIMUM_SENTENCE =
  /\byou must have (?:at least )?(.{3,200}?),? to take a level in (?:this|the) class\b/i;
/** `a 13 in the spellcasting ability from your bender Spellcasting feature`. */
const SPELLCASTING_MINIMUM = /^an? (\d{1,2}) in (?:the|your) spellcasting ability\b/i;
/** Words a sentence's minimum names abilities among, which a list of them does without. */
const FILLER = new Set(['a', 'an', 'score', 'scores', 'of', 'at', 'least', 'the', 'following']);

function sentenceMinimum(
  line: string,
  spellcastingAbility: string | undefined,
): { words?: Token[]; unread?: string } | undefined {
  // `a Wisdom score of 13 or higher`: a minimum is that already.
  const named = MINIMUM_SENTENCE.exec(line)?.[1]
    ?.replace(/\s+or (?:higher|greater|more)\b/gi, '')
    .trim();
  if (named === undefined) return undefined;
  // `(1 of) the following ability score(s)`: a list follows; `primary ability`: the 2024 rule's.
  if (/\bthe following\b|\bprimary abilit/i.test(named)) return undefined;
  const casting = SPELLCASTING_MINIMUM.exec(named);
  if (casting !== null) {
    const key = abilityKey(spellcastingAbility ?? '');
    return key === undefined ? { unread: named } : { words: [key, casting[1] ?? ''] };
  }
  const words = abilityWords(
    named
      .split(/\s+/)
      .filter((w) => !FILLER.has(w.toLowerCase()))
      .join(' '),
  );
  return words === undefined ? { unread: named } : { words };
}

/**
 * A 2024 note's armor in a sentence (`When you gain your first Druid level,
 * you gain armor training with the following: Light Armor and Shields`).
 */
const ARMOR_SENTENCE = /\byou gain armor training with (?:the following: )?([^.]{2,120})\.?$/i;

/**
 * A multiclass note's minimum and proficiencies; undefined when it names
 * neither. A minimum of the class's spellcasting ability (`a 13 in the
 * spellcasting ability from your Spellcasting feature`) is read as
 * `spellcastingAbility`, when the class has one it does not choose.
 */
export function readMulticlass(
  entries: readonly Entry[],
  spellcastingAbility?: string,
): MulticlassNote | undefined {
  const note: MulticlassNote = { unread: [] };
  const words: Token[] = [];
  let found = false;
  for (const line of linesOf(entries)) {
    const ability = minimumWords(line);
    if (ability === 'unread') {
      note.unread.push(line);
      found = true;
      continue;
    }
    if (ability !== undefined) {
      // One minimum may run over two items (`Strength 13, and`, `Charisma 13`).
      if (words.length > 0) words.push(LINE);
      words.push(...ability);
      continue;
    }
    const sentence = sentenceMinimum(line, spellcastingAbility);
    if (sentence !== undefined) {
      if (sentence.words !== undefined) {
        if (words.length > 0) words.push(LINE);
        words.push(...sentence.words);
      } else if (sentence.unread !== undefined) {
        note.unread.push(sentence.unread);
        found = true;
      }
      continue;
    }
    const armor = ARMOR_SENTENCE.exec(line);
    if (armor !== null) {
      found = true;
      // Up to a clause that takes some back (`, but you do not gain Heavy armor training`).
      note.armor ??= (armor[1] ?? '').split(/,?\s+but\b|;/)[0]?.trim();
      continue;
    }
    const m = PROFICIENCY_LINE.exec(line);
    if (m === null) continue;
    found = true;
    const what = (m[1] ?? '').toLowerCase();
    const list = (m[2] ?? '').trim();
    const field = what.startsWith('armor')
      ? 'armor'
      : what.startsWith('weapon')
        ? 'weapons'
        : what.startsWith('tool')
          ? 'tools'
          : 'skills';
    if (note[field] === undefined) note[field] = list;
  }
  if (words.length > 0) {
    const req = requirementsOf(words);
    if (req === undefined) {
      note.unread.push(words.filter((w) => w !== ',' && w !== LINE).join(' '));
    } else note.requirements = req;
    found = true;
  }
  return found ? note : undefined;
}

/** A 2024 note's `Primary Ability: Strength or Dexterity`. */
const PRIMARY = /^primary abilit(?:y|ies): ?(.{1,120})$/i;
/**
 * A playtest note's sentence: `you must have a score of at least 13 in the
 * Monk's primary abilities, Dexterity and Wisdom, to take a level`.
 */
const PRIMARY_SENTENCE =
  /\bat least 13 in the [^,]{1,60}?primary abilit(?:y|ies),? ([a-z ,]{3,80}?),? to take a level\b/i;

/**
 * A 2024 note's primary ability, as XPHB writes it: one object per ability
 * any one of which will do (`Strength or Dexterity`), or one of them all
 * (`Dexterity and Wisdom`). Undefined when a note names none or both kinds.
 */
export function readPrimaryAbility(
  entries: readonly Entry[],
): Record<string, boolean>[] | undefined {
  for (const line of linesOf(entries)) {
    const m = PRIMARY.exec(line) ?? PRIMARY_SENTENCE.exec(line);
    const words = m === null ? undefined : abilityWords(m[1] ?? '');
    if (words === undefined) continue;
    const keys = words.flatMap((w) => abilityKey(w) ?? []);
    if (words.includes('or') && words.includes('and')) return undefined;
    return words.includes('or')
      ? keys.map((k) => ({ [k]: true }))
      : [Object.fromEntries(keys.map((k) => [k, true]))];
  }
  return undefined;
}

/** `You begin play with the following equipment`, and the 2024 `Starting Equipment:`. */
const EQUIPMENT_LEAD =
  /^you (?:begin play|start) with the following equipment|^starting equipment:?$/i;

/** The equipment lines of a starting note: the list after its lead-in. */
export function readEquipment(entries: readonly Entry[]): string[] | undefined {
  const out: string[] = [];
  let after = false;
  const walk = (e: unknown, depth: number): boolean => {
    if (depth > 6) return false;
    if (typeof e === 'string') {
      if (EQUIPMENT_LEAD.test(e.trim())) after = true;
      return false;
    }
    if (Array.isArray(e)) return e.some((x) => walk(x, depth + 1));
    if (e === null || typeof e !== 'object') return false;
    const o = e as Record<string, unknown>;
    if (after && o.type === 'list' && Array.isArray(o.items)) {
      for (const item of o.items) {
        if (typeof item === 'string' && item.trim() !== '')
          out.push(item.replace(/\s+/g, ' ').trim());
      }
      return true;
    }
    return walk(o.entries, depth + 1);
  };
  walk(entries, 0);
  return out.length > 0 ? out : undefined;
}
