/**
 * The proficiencies a class starts with, as [label, text] rows, for every page
 * that describes a class: the Library's class page (which renders the data's
 * inline tags, `{@item ...}`, as links) and the creator's class info sheet
 * (which reads them as plain words). One builder, so both say the same thing.
 */
import type { Entity } from './copyMod';
import { plainEntryText } from './entries/plainText';

const ARMOR: Readonly<Record<string, string>> = {
  light: 'Light armor',
  medium: 'Medium armor',
  heavy: 'Heavy armor',
  shield: 'Shields',
};

const WEAPONS: Readonly<Record<string, string>> = {
  simple: 'Simple weapons',
  martial: 'Martial weapons',
  firearms: 'Firearms',
};

/** Skills whose names keep a lowercase word ("Sleight of Hand"). */
const SKILL_WORDS: Readonly<Record<string, string>> = {
  'animal handling': 'Animal Handling',
  'sleight of hand': 'Sleight of Hand',
};

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * "sleight of hand" -> "Sleight of Hand", "arcana" -> "Arcana". A tagged name
 * is left as written, so the page can still render it as a link.
 */
const skillName = (s: string) =>
  s.includes('{@')
    ? s
    : (SKILL_WORDS[s.toLowerCase()] ?? s.replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase()));

/** Keys a proficiency object uses for itself, never names of what it grants. */
const RESERVED = new Set(['proficiency', 'full', 'optional']);

/** A tool object: `{ "thieves' tools": true }`, or the 2024 `{ anyMusicalInstrument: 3 }`. */
function toolObjectText(value: object): string[] {
  return Object.entries(value).flatMap(([name, on]) => {
    if (on === true) return [capitalized(name)];
    if (typeof on === 'number') {
      const what = name
        .replace(/^any/, '')
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .toLowerCase();
      return [`Any ${on} ${what}${on === 1 ? '' : 's'}`];
    }
    return [];
  });
}

/** One proficiency as the data writes it: a word, a tagged name, `{ proficiency, full }` or a tool object. */
function proficiencyText(value: unknown, words: Readonly<Record<string, string>>): string[] {
  if (typeof value === 'string') {
    const word = words[value.toLowerCase()];
    return [word ?? capitalized(value)];
  }
  if (typeof value !== 'object' || value === null) return [];
  const { proficiency, full, optional } = value as {
    proficiency?: unknown;
    full?: unknown;
    optional?: unknown;
  };
  const text =
    typeof full === 'string'
      ? capitalized(full)
      : typeof proficiency === 'string'
        ? (words[proficiency.toLowerCase()] ?? capitalized(proficiency))
        : undefined;
  const mark = (t: string) => (optional === true ? `${t} (optional rule)` : t);
  if (text !== undefined) return [mark(text)];
  // `{ "thieves' tools": true }`: each name it switches on.
  return Object.entries(value)
    .filter(([name, on]) => on === true && !RESERVED.has(name))
    .map(([name]) => mark(words[name.toLowerCase()] ?? capitalized(name)));
}

/**
 * A skill list entry: named skills outright, then a choice from named skills
 * or any skills. Named ones go first whatever the key order, so one written
 * after a choice never reads as another option.
 */
function skillText(value: unknown): string[] {
  if (typeof value !== 'object' || value === null) return [];
  const entries = Object.entries(value);
  const named = entries.filter(([key, v]) => key !== 'choose' && key !== 'any' && v === true);
  const rest = entries.filter(([key]) => key === 'choose' || key === 'any');
  return [...named, ...rest].flatMap(([key, v]): string[] => {
    if (key === 'choose') {
      if (typeof v !== 'object' || v === null) return [];
      const choose = v as { from?: unknown; count?: unknown };
      const from = Array.isArray(choose.from) ? choose.from.map(String) : [];
      const count = typeof choose.count === 'number' ? choose.count : 1;
      return from.length > 0 ? [`Choose ${count} from ${from.map(skillName).join(', ')}`] : [];
    }
    if (key === 'any') return typeof v === 'number' ? [`Any ${v} skill${v === 1 ? '' : 's'}`] : [];
    return v === true ? [skillName(key)] : [];
  });
}

/**
 * Armor, Weapons, Tools and Skills, each present only when the class grants
 * some. The text keeps the data's inline tags, for a page that renders them.
 */
export function classProficiencies(e: Entity): Array<[string, string]> {
  const start = e.startingProficiencies;
  if (typeof start !== 'object' || start === null) return [];
  const p = start as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  const rows: Array<[string, string[]]> = [
    ['Armor', list(p.armor).flatMap((v) => proficiencyText(v, ARMOR))],
    ['Weapons', list(p.weapons).flatMap((v) => proficiencyText(v, WEAPONS))],
    [
      'Tools',
      list(p.tools).length > 0
        ? list(p.tools).flatMap((v) => proficiencyText(v, {}))
        : list(p.toolProficiencies).flatMap((v) =>
            typeof v === 'object' && v !== null ? toolObjectText(v) : [],
          ),
    ],
    ['Skills', list(p.skills).flatMap(skillText)],
  ];
  return rows
    .filter(([, parts]) => parts.length > 0)
    .map(([label, parts]) => [label, parts.join(', ')]);
}

/**
 * The same rows with the inline tags read as plain words, for a page that
 * shows text. A row that starts with a tag still starts with a capital.
 */
export function classProficienciesPlain(e: Entity): Array<[string, string]> {
  return classProficiencies(e).map(([label, text]) => [label, capitalized(plainEntryText(text))]);
}
