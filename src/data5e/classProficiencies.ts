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

/** "sleight of hand" -> "Sleight of Hand", "arcana" -> "Arcana". */
const skillName = (s: string) =>
  SKILL_WORDS[s.toLowerCase()] ?? s.replace(/\b\w/g, (c) => c.toUpperCase());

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
  if (text === undefined) return toolObjectText(value);
  return [optional === true ? `${text} (optional rule)` : text];
}

/** A skill list entry: a choice from named skills, any skills, or named skills outright. */
function skillText(value: unknown): string[] {
  if (typeof value !== 'object' || value === null) return [];
  const v = value as { choose?: { from?: unknown; count?: unknown }; any?: unknown };
  if (v.choose !== undefined) {
    const from = Array.isArray(v.choose.from) ? v.choose.from.map(String) : [];
    const count = typeof v.choose.count === 'number' ? v.choose.count : 1;
    if (from.length === 0) return [];
    return [`Choose ${count} from ${from.map(skillName).join(', ')}`];
  }
  if (typeof v.any === 'number') return [`Any ${v.any} skill${v.any === 1 ? '' : 's'}`];
  const named = Object.entries(v)
    .filter(([, on]) => on === true)
    .map(([name]) => skillName(name));
  return named.length > 0 ? [named.join(', ')] : [];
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

/** The same rows with the inline tags read as plain words, for a page that shows text. */
export function classProficienciesPlain(e: Entity): Array<[string, string]> {
  return classProficiencies(e).map(([label, text]) => [label, plainEntryText(text)]);
}
