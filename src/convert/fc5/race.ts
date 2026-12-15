/**
 * A Fight Club 5e `<race>` into a 5etools race (a species, in 2024 words).
 * Size, speed, ability bonuses and skills have fields of their own; traits
 * become named entries, which is where the engine looks for its curated trait
 * mechanics and its prose scan. Darkvision is read from a trait of that name.
 * Fight Club has no subraces: each one is a race of its own here too, and the
 * installed check finds an official subrace under its name (`officialNames`).
 *
 * Its tags for weapons, armor, tools, condition immunities and other speeds
 * have 5etools fields too. A trait's rules are read from its text only where
 * the wording is the book's own and leaves nothing out ({@link traitRules}):
 * "You can speak, read, and write Common and Elvish", "You have proficiency
 * with the longsword, shortsword, shortbow, and longbow", "You have a
 * swimming speed of 30 feet", "Two different ability scores of your choice
 * increase by 1". A tag says the same thing better, so it wins. Resistances
 * and immunities a trait states for good add to the tags' ({@link standingDefenses}).
 *
 * A trait's own tags are read for a race of the player's own, never for a
 * printing of an official one (its curated rows give them): its `<modifier>`
 * tags become effects in the trait entry's `castGuidance`, where the engine
 * reads a trait's ({@link applyFeatureModifiers}); its `<proficiency>` skills
 * join the race's, and a bare ability its words give the saving throws of is
 * a `saveProf`. A race's `<conditionResist>` is advantage on saves against the
 * condition, on the trait that says it.
 */
import type { RulesVersion } from '../../data5e/rulesVersion';
import { ABILITY_BY_NAME, DAMAGE_TYPES } from '../../engine/vocabulary';
import {
  childElements,
  childText,
  childTexts,
  textContent,
  type XmlElement,
  type XmlNode,
} from '../xml';
import {
  citationEntry,
  type Fc5Context,
  type Fc5Result,
  placeEntity,
  printingRef,
} from './context';
import { addGuidance, applyFeatureModifiers } from './featureModifiers';
import { readSpellGrants, spellsKept } from './spellGrants';
import {
  type AbilityKey,
  abilityKey,
  addDefenses,
  addGrant,
  countWord,
  type Defenses,
  dropTagPicks,
  type Entry,
  entryName,
  grantLines,
  NOT_STANDING,
  own,
  type ProficiencyGrant,
  plainText,
  proficiencySentence,
  readArmor,
  readLanguages,
  readProficiencies,
  readText,
  readTools,
  readWeapons,
  resistChoice,
  SKILLS,
  sentences,
  splitList,
  standingDefenses,
  tableDamageTypes,
  withRolls,
} from './text';

/** "Str 2, Con 1" or "Strength +2, Constitution +1". */
export function raceAbility(raw: string): Partial<Record<AbilityKey, number>> | undefined {
  const out: Partial<Record<AbilityKey, number>> = {};
  for (const part of raw.split(',')) {
    const m = /^\s*([A-Za-z]+)\s*([+-]?\d+)\s*$/.exec(part);
    const key = m === null ? undefined : abilityKey(m[1] ?? '');
    if (m === null || key === undefined) return undefined;
    out[key] = (out[key] ?? 0) + Number(m[2]);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * "fire, cold" into damage types, and the words that are none ("disease",
 * "nonmagical bludgeoning"): the types are read, and only the rest stays as text.
 */
function damageList(raw: string): { known: string[]; unknown: string[] } {
  const known: string[] = [];
  const unknown: string[] = [];
  for (const word of splitList(raw)) {
    const lower = word.toLowerCase();
    if (!(DAMAGE_TYPES as readonly string[]).includes(lower)) unknown.push(word);
    else if (!known.includes(lower)) known.push(lower);
  }
  return { known, unknown };
}

/** The conditions 5etools names in `conditionImmune`, by the words Fight Club uses. */
const CONDITIONS: Record<string, string> = {
  blinded: 'blinded',
  charmed: 'charmed',
  deafened: 'deafened',
  disease: 'disease',
  diseases: 'disease',
  exhaustion: 'exhaustion',
  frightened: 'frightened',
  grappled: 'grappled',
  incapacitated: 'incapacitated',
  invisible: 'invisible',
  paralyzed: 'paralyzed',
  petrified: 'petrified',
  poisoned: 'poisoned',
  prone: 'prone',
  restrained: 'restrained',
  stunned: 'stunned',
  unconscious: 'unconscious',
};

/** "poisoned, disease" into 5etools condition names, and the words that are none ("asleep"). */
export function conditionList(raw: string): { known: string[]; other: string[] } {
  const known: string[] = [];
  const other: string[] = [];
  for (const word of splitList(raw)) {
    const name = own(CONDITIONS, word.toLowerCase());
    if (name === undefined) other.push(word);
    else if (!known.includes(name)) known.push(name);
  }
  return { known, other };
}

const MOVES: Record<string, string> = {
  walk: 'walk',
  fly: 'fly',
  flying: 'fly',
  swim: 'swim',
  swimming: 'swim',
  climb: 'climb',
  climbing: 'climb',
  burrow: 'burrow',
  burrowing: 'burrow',
};

/** "swim 30 ft., fly 50 ft." into 5etools speeds; undefined when anything else is said. */
export function otherSpeeds(raw: string): Record<string, number> | undefined {
  const out: Record<string, number> = {};
  for (const part of splitList(raw)) {
    const m = /^([a-z]{1,10}) (\d{1,3}) ?(?:ft\.?|feet)$/i.exec(part);
    const mode = m === null ? undefined : own(MOVES, (m[1] ?? '').toLowerCase());
    if (m === null || mode === undefined) return undefined;
    out[mode] = Number(m[2]);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * "You have a swimming speed of 30 feet", "Because of your wings, you have a
 * flying speed equal to your walking speed". Terms of armor or load (the
 * Kor's "as long as you are not encumbered or wearing heavy armor") are the
 * reader's, as the official data leaves them; any other terms are not read.
 */
const SPEED_CLAUSE =
  /^(?:(?:because of|thanks to) your [a-z' -]{1,30}, |in addition, )?you (?:also )?have an? (flying|swimming|climbing|burrowing|fly|swim|climb|burrow) speed (?:of (\d{1,3}) feet|equal to your (?:walking )?speed)(?: (?:as long as|while|if) you(?: are|'re) not (?:encumbered or )?wearing (?:medium or )?heavy armor)?$/;
/** "Your base walking speed is 30 feet": the `<speed>` tag's to say. */
const WALK_CLAUSE = /^your (?:base )?walking speed is \d{1,3} feet$/;
/** A clause beside a speed that holds for good too: "and you can breathe air and water". */
const STANDING_CLAUSE = /^you can (?:breathe (?:both )?(?:air and water|underwater)|hover)$/;
/** "Because of your beast form, you have": a speed that holds only in a form or state. */
const STATE_LEAD =
  /^(?:because of|thanks to) your [a-z' -]{0,30}\b(?:form|shape|state|rage|transformation)\b/;
/** A sentence that opens on a level, a time or a place: "At 5th level, …", "Underwater, …". */
const OPENS_ON_TERMS =
  /^(?:(?:at|starting|beginning|from|when|whenever|while|if|unless|until|once|after|before|during|underwater)\b|in (?!addition\b))/;
/** "This replaces the Infernal Legacy trait": a trait taken in place of another, not one every member has. */
const OPTION_TERMS = /\b(?:replaces?|in place of)\b/;
/** "You can fly only for 1 minute at a time": a speed that passes. */
const SPEED_WORDS =
  /\b(?:speed|fly|flying|swim|swimming|climb|climbing|burrow|burrowing|benefit)\b/;
const PASSING_TERMS = /\b(?:only|minutes?|hours?|rounds?|bursts?|duration|until)\b/;

/** The speed one clause gives for good, as [mode, feet or `true` for "equal to your walking speed"]. */
function speedOf(clause: string): [string, number | true] | undefined {
  const m = SPEED_CLAUSE.exec(clause);
  const mode = m === null ? undefined : own(MOVES, m[1] ?? '');
  if (m === null || mode === undefined || STATE_LEAD.test(clause)) return undefined;
  return [mode, m[2] === undefined ? true : Number(m[2])];
}

/**
 * The speeds a trait's text gives for good, in any of its sentences: "Your
 * walking speed is 30 feet, and you have a swimming speed equal to your
 * walking speed". A sentence read must hold speeds alone; one that sets terms
 * ("While in beast form, …", "At 5th level, …", "You can't use this flying
 * speed if …") ends the reading, since what follows may hang on it. A trait
 * that is an option ({@link OPTION_TERMS}) or whose speed passes
 * ({@link PASSING_TERMS}), in whichever sentence, gives none.
 */
export function traitSpeeds(text: string): Record<string, number | true> {
  const out: Record<string, number | true> = {};
  const read = sentences(text.replace(/\s+/g, ' ')).map((sentence) => {
    const clauses = sentence.split(/,? and (?=you )/);
    const speeds = clauses.map(speedOf);
    const alone = clauses.every(
      (c, i) => speeds[i] !== undefined || WALK_CLAUSE.test(c) || STANDING_CLAUSE.test(c),
    );
    return { sentence, speeds, alone };
  });
  const withTerms = ({ sentence, alone }: (typeof read)[number]) =>
    OPTION_TERMS.test(sentence) ||
    (!alone && SPEED_WORDS.test(sentence) && PASSING_TERMS.test(sentence));
  if (read.some(withTerms)) return out;
  for (const { sentence, speeds, alone } of read) {
    if (alone) {
      for (const speed of speeds) if (speed !== undefined) out[speed[0]] = speed[1];
    } else if (NOT_STANDING.test(sentence) || OPENS_ON_TERMS.test(sentence)) break;
  }
  return out;
}

/** The first sentence of a trait, lowercased, its full stop dropped; spaces made single. */
function firstSentence(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const stop = flat.search(/\.(?:\s|$)/);
  return (stop === -1 ? flat : flat.slice(0, stop)).toLowerCase();
}

const ALL_ABILITIES: AbilityKey[] = Object.values(ABILITY_BY_NAME);

/**
 * The choices of a race's Ability Score Increase traits (a race and its
 * subrace may each have one): "Two different ability scores of your choice
 * increase by 1", "One ability score of your choice increases by 2, and two
 * other ability scores of your choice increase by 1 each", with the fixed
 * bonuses ("Your Charisma score increases by 2") they say beside them; or
 * one of two scores ("either your Dexterity or Charisma score increases by
 * 1"). Undefined when there is no choice, any sentence that changes a score is
 * not read, or a pick of two scores is beside another pick: one entry holds
 * one pick.
 */
export function abilityChoices(texts: readonly string[]): AbilityChoices | undefined {
  const fixed: Partial<Record<AbilityKey, number>> = {};
  const choices: number[] = [];
  const either: EitherPick[] = [];
  const flat = texts.join(' ').replace(/\s+/g, ' ').trim();
  for (const sentence of flat.split(/(?<=\.) /)) {
    if (!/\b(?:increase|decrease)/i.test(sentence)) continue;
    const body = sentence.replace(/\.$/, '').replace(/^in addition, /i, '');
    for (const clause of body.split(
      /,? and (?=(?:one|two|three|another|your|either|you can)\b)/i,
    )) {
      const pick = eitherPick(clause);
      if (pick !== undefined) {
        either.push(pick);
        continue;
      }
      const own =
        /^your ([a-z]{3,12})(?: and ([a-z]{3,12}))? scores? (?:each )?increases? by (\d)(?: each)?$/i.exec(
          clause,
        );
      if (own !== null) {
        for (const word of [own[1], own[2]]) {
          if (word === undefined) continue;
          const key = abilityKey(word);
          if (key === undefined) return undefined;
          fixed[key] = (fixed[key] ?? 0) + Number(own[3]);
        }
        continue;
      }
      const choice =
        /^(one|two|three|another)(?: different| other)? ability scores? of your choice (?:each )?increases? by ([12])(?: each)?$/i.exec(
          clause,
        );
      if (choice === null) return undefined;
      const word = (choice[1] ?? '').toLowerCase();
      const count = word === 'another' ? 1 : countWord(word);
      if (count === undefined) return undefined;
      for (let i = 0; i < count; i += 1) choices.push(Number(choice[2]));
    }
  }
  if (either.length > 1 || (either.length > 0 && choices.length > 0)) return undefined;
  if (either[0] !== undefined) return { fixed, choices, either: either[0] };
  return choices.length > 0 ? { fixed, choices } : undefined;
}

/** A race's fixed ability bonuses and its pick ({@link abilityChoices}). */
interface AbilityChoices {
  fixed: Partial<Record<AbilityKey, number>>;
  /** The amounts of scores of the player's choice, one per score. */
  choices: number[];
  /** One of two scores, raised by an amount. */
  either?: EitherPick;
}

interface EitherPick {
  from: AbilityKey[];
  amount: number;
}

/** `either your Dexterity or Charisma score increases by 1 (your choice)`. */
const EITHER_RAISES =
  /^(?:and )?either your ([a-z]{3,12})(?: score)? or (?:your )?([a-z]{3,12})(?: score)? increases by ([12])(?: \(your choice\))?$/i;
/** `increase either your Intelligence or Wisdom score by 1`, after `you can choose to`. */
const INCREASE_EITHER =
  /^(?:you can choose to )?increase either your ([a-z]{3,12}) or (?:your )?([a-z]{3,12}) score by ([12])$/i;

/** A clause that raises one of two scores, as a pick. */
function eitherPick(clause: string): EitherPick | undefined {
  const m = EITHER_RAISES.exec(clause) ?? INCREASE_EITHER.exec(clause);
  if (m === null) return undefined;
  const a = abilityKey(m[1] ?? '');
  const b = abilityKey(m[2] ?? '');
  if (a === undefined || b === undefined || a === b) return undefined;
  return { from: [a, b], amount: Number(m[3]) };
}

/** Whether two sets of fixed bonuses are the same. */
function sameBonuses(
  a: Partial<Record<AbilityKey, number>>,
  b: Partial<Record<AbilityKey, number>>,
): boolean {
  return ALL_ABILITIES.every((k) => a[k] === b[k]);
}

/** A 5etools ability entry from fixed bonuses and chosen ones ({@link abilityChoices}). */
function abilityEntry(
  fixed: Partial<Record<AbilityKey, number>>,
  choices: number[],
  either?: EitherPick,
): Record<string, unknown> {
  if (either !== undefined) {
    const amount = either.amount === 1 ? {} : { amount: either.amount };
    return { ...fixed, choose: { from: either.from, count: 1, ...amount } };
  }
  const from = ALL_ABILITIES.filter((k) => fixed[k] === undefined);
  const choose = choices.every((c) => c === 1)
    ? { from, count: choices.length }
    : { weighted: { from, weights: [...choices].sort((a, b) => b - a) } };
  return { ...fixed, choose };
}

/** `You can speak Common and Draconic`, with no word of reading or writing. */
const SPEAKS = /^(?:you|your character) (?:can )?speak (?:both )?(.{1,160})$/;

/** {@link SPEAKS}, unless the rest says what the race reads or writes: `speak but not write`. */
function bareSpeak(sentence: string): RegExpExecArray | null {
  const m = SPEAKS.exec(sentence);
  return m !== null && !/\b(?:read|write)\b/.test(m[1] ?? '') ? m : null;
}

/** What a trait's rules text says, read into 5etools fields ({@link traitRules}). */
interface TraitRules extends ProficiencyGrant {
  languages?: Record<string, unknown>;
  speed?: Record<string, number | true>;
}

/** A trait's tools by any name only in a trait about tools; elsewhere tools of the rules. */
const toolMode = (traitName: string) => (/\btools?\b/i.test(traitName) ? 'any' : 'known');

/**
 * The sentences of a trait that may grant something for good ({@link
 * grantLines}): one that grants a proficiency or a resistance to pick, not
 * an option among others, a table row, or a sentence that hangs on an earlier
 * one. "Natural Affinity. Your fey connection to animals gives you an
 * intuitive bond with them. You therefore have proficiency in one of the
 * following skills of your choice: …" reads its second sentence.
 */
export function traitLines(traitName: string, entries: readonly unknown[]): string[] {
  const tools = toolMode(traitName);
  return grantLines(
    entries,
    // Every damage type stands in for the ancestry table, read once every trait is.
    (line) =>
      proficiencySentence(line, tools) !== undefined ||
      resistChoice(line, DAMAGE_TYPES) !== undefined,
  );
}

/**
 * The rules a race trait states in the book's own words: languages in its
 * first sentence, other speeds in any sentence ({@link traitSpeeds}), and
 * what its `lines` grant ({@link traitLines}): proficiencies, and a language
 * of your choice a later sentence adds. Anything else, or anything not read
 * in full, is left to the text.
 */
export function traitRules(traitName: string, text: string, lines: readonly string[]): TraitRules {
  const sentence = firstSentence(text);
  const out: TraitRules = {};
  // "You can speak Erina and Umbral" says what a race speaks only in its Languages trait.
  const speak =
    /^(?:you|your character) (?:can )?(?:speak, read,? and write|read, speak,? and write) (?:both )?(.{1,160})$/.exec(
      sentence,
    ) ?? (/^languages?$/i.test(traitName) ? bareSpeak(sentence) : null);
  if (speak !== null) {
    const langs = readLanguages(
      (speak[1] ?? '').replace(
        /one extra language of your choosing$/,
        'one extra language of your choice',
      ),
    );
    if (langs !== undefined) out.languages = langs;
  }
  const tools = toolMode(traitName);
  for (const line of lines) addGrant(out, proficiencySentence(line, tools));
  const speed = traitSpeeds(text);
  if (Object.keys(speed).length > 0) out.speed = speed;
  return out;
}

/** A named trait of a race, kept beside its entry for what its own tags say. */
interface RaceTrait {
  name: string;
  /** The entry the trait became: its `castGuidance` goes here, where the engine reads it. */
  entry: Record<string, unknown>;
  el: XmlElement;
  plain: string;
  /** A variant taken in place of another trait: it grants nothing. */
  option: boolean;
}

/** A trait that offers a pick: its tag names Fight Club's pick, which the words ask for. */
const OFFERS_PICK = /\b(?:of your choice|one of the following|your choice)\b/i;

const ABILITY_WORDS: Record<AbilityKey, string> = {
  str: 'strength',
  dex: 'dexterity',
  con: 'constitution',
  int: 'intelligence',
  wis: 'wisdom',
  cha: 'charisma',
};

/** Whether the words give proficiency in the ability's saving throws: "proficiency in Strength saving throws". */
function savesStated(plain: string, ability: AbilityKey): boolean {
  const name = ABILITY_WORDS[ability];
  const found = new RegExp(
    `\\bproficien(?:t|cy)\\b([^.]{0,60}?)\\b${name}\\b[^.]{0,40}?\\bsaving throws?\\b`,
    'i',
  ).exec(plain);
  // "Proficiency in Stealth and advantage on Wisdom saving throws" is not one.
  return found !== null && !/\b(?:advantage|bonus|against)\b/i.test(found[0]);
}

/** A sleep immunity a trait's words state, which the tag's "asleep" says too. */
const SLEEP_IMMUNITY =
  /\b(?:can(?:'|’)?t|cannot|can not)(?: be)? (?:put(?: you)? to sleep|magically put to sleep|forced to sleep)|\bimmun\w* (?:to|against) (?:being put to |the )?sleep/i;

/** `13 + your Dexterity modifier` beside Armor Class: a base the words set, not a bonus. */
const AC_FORMULA =
  /\b(?:armor class|ac)\b[^.]{0,80}?\b(\d{1,2}) ?\+ ?(?:your )?([a-z]+)(?: modifier)?/i;
/** A `<modifier>` of Armor Class, whatever else its words say. */
const AC_TAG = /^(?:unarmored |natural )?(?:ac|armor class)\b/i;

/** What condition a word of `conditionResist` stands for in a trait's words. */
const CONDITION_STEMS: Record<string, RegExp> = {
  blinded: /\bblind/i,
  charmed: /\bcharm/i,
  deafened: /\bdeaf/i,
  disease: /\bdisease/i,
  exhaustion: /\bexhaust/i,
  frightened: /\bfright/i,
  grappled: /\bgrappl/i,
  incapacitated: /\bincapacitat/i,
  invisible: /\binvisib/i,
  paralyzed: /\bparaly/i,
  petrified: /\bpetrif/i,
  poisoned: /\bpoison/i,
  prone: /\bprone/i,
  restrained: /\brestrain/i,
  stunned: /\bstun/i,
  unconscious: /\bunconscious/i,
};

/** The wording of a roll advantage a player claims "against being charmed". */
function againstCondition(condition: string): string {
  const name = `${condition.slice(0, 1).toUpperCase()}${condition.slice(1)}`;
  return condition === 'disease' ? 'Only against disease' : `Only against being ${name}`;
}

/** A copy of an element without the children `drop` names. */
function withoutChildren(el: XmlElement, drop: (child: XmlNode) => boolean): XmlElement {
  return { ...el, children: el.children.filter((child) => !drop(child)) };
}

/**
 * The effect of a trait whose words set a base Armor Class from a score
 * ("While you aren't wearing armor, your base Armor Class is 13 + your
 * Dexterity modifier"), which an `ac +3` tag stands for and no bonus holds.
 */
function acFormulaOf(name: string, plain: string): Record<string, unknown> | undefined {
  const found = AC_FORMULA.exec(plain);
  const ability = found === null ? undefined : abilityKey(found[2] ?? '');
  if (found === null || ability === undefined) return undefined;
  return { kind: 'acFormula', label: name, base: Number(found[1]), addAbilities: [ability] };
}

/** One weapon of a Fight Club weapon list, as a 5etools pick's name: `Longsword`. */
function weaponLabel(key: string): string {
  const name = key.slice(0, key.indexOf('|') === -1 ? undefined : key.indexOf('|'));
  return name.replace(/(^|\s)\w/g, (c) => c.toUpperCase());
}

/**
 * A weapon list the whole of which no reader takes ("longswords or
 * greatswords", "cleavers, tridents, firearms") by its parts: the weapons it
 * names as one entry, a pick between weapons or of a kind as another, and the
 * words that are none of these.
 */
function raceWeapons(
  raw: string,
  edition: RulesVersion,
): { entries: Record<string, unknown>[]; other: string[] } {
  const fixed: Record<string, unknown> = {};
  const picks: Record<string, unknown>[] = [];
  const other: string[] = [];
  const text = raw.replace(/\s+/g, ' ').trim().replace(/\.$/, '');
  for (const part of text.split(/,|;/).map((p) => p.trim())) {
    if (part === '') continue;
    const read = readWeapons(part, edition);
    if (read !== undefined) {
      if ('choose' in read) picks.push(read);
      else Object.assign(fixed, read);
      continue;
    }
    // "longswords or greatswords": one of them.
    const options = part.split(/ or /i).map((p) => readWeapons(p.trim(), edition));
    const names = options.flatMap((o) => {
      const keys = o === undefined || 'choose' in o ? [] : Object.keys(o);
      return keys.length === 1 && keys[0] !== undefined && keys[0].includes('|') ? [keys[0]] : [];
    });
    if (options.length > 1 && names.length === options.length) {
      picks.push({ choose: { from: names.map(weaponLabel), count: 1 } });
    } else other.push(part);
  }
  const entries = Object.keys(fixed).length > 0 ? [fixed, ...picks] : picks;
  return { entries, other };
}

/** A Fight Club `<special>` that names a 5etools trait tag. */
const TRAIT_TAGS: Record<string, string> = {
  'powerful build': 'Powerful Build',
  'natural armor': 'Natural Armor',
};

const SIZES = new Set(['T', 'S', 'M', 'L', 'H', 'G']);

export function convertRace(el: XmlElement, ctx: Fc5Context): Fc5Result {
  const rawName = childText(el, 'name');
  if (rawName === undefined) return { skip: 'it has no name' };
  const reasons: string[] = [];
  const named = entryName(rawName);

  const entries: Entry[] = [];
  let sourceLine: string | undefined;
  let darkvision: number | undefined;
  const prose: TraitRules[] = [];
  const traitTags = new Set<string>();
  const abilityTexts: string[] = [];
  const grantedLines: string[] = [];
  const spellTexts: string[] = [];
  const traits: RaceTrait[] = [];
  /** A skipped variant's words speak of spells or cantrips. */
  let variantSpells = false;
  let defenses: Defenses = {};
  for (const trait of childElements(el, 'trait')) {
    const traitName = childText(trait, 'name') ?? '';
    const text = readText(childTexts(trait, 'text'));
    sourceLine = text.sourceLine ?? sourceLine;
    for (const special of childTexts(trait, 'special')) {
      const tag = own(TRAIT_TAGS, special.split(':')[0]?.trim().toLowerCase() ?? '');
      if (tag !== undefined) traitTags.add(tag);
    }
    if (traitName === '' || /^description$/i.test(traitName)) {
      entries.push(...withRolls(text.entries, trait));
      continue;
    }
    const entry: Record<string, unknown> = {
      type: 'entries',
      name: traitName,
      entries: withRolls(text.entries, trait),
    };
    entries.push(entry);
    const plain = plainText(text.entries);
    // `Variant: Winged`, "This replaces the Infernal Legacy trait": one option
    // among a race's variants, taken in place of a trait, so it grants nothing.
    const option = /^variant:/i.test(traitName) && OPTION_TERMS.test(plain);
    traits.push({ name: traitName, entry, el: trait, plain, option });
    if (option) {
      variantSpells ||= /\b(?:spells?|cantrips?)\b/i.test(plain);
      continue;
    }
    if (/^(?:superior )?darkvision$/i.test(traitName)) {
      const range = /\b(\d+)\s*(?:feet|ft)/i.exec(plain);
      if (range !== null) darkvision = Number(range[1]);
    }
    if (/^ability score increases?$/i.test(traitName)) abilityTexts.push(plain);
    const lines = traitLines(traitName, text.entries);
    prose.push(traitRules(traitName, plain, lines));
    grantedLines.push(...lines);
    spellTexts.push(plainText(text.entries, { rows: true }));
    defenses = addDefenses(defenses, standingDefenses(text.entries));
  }

  const loose = readText(childTexts(el, 'text'));
  sourceLine = loose.sourceLine ?? sourceLine;
  const placement = ctx.place(sourceLine, named.edition);
  const race: Record<string, unknown> = { name: named.name };
  placeEntity(race, placement);
  // An official printing has its mechanics from its curated rows, found by its
  // name: what a trait's tags say would count twice beside them.
  const official = printingRef('race', { name: named.name }, placement) !== undefined;
  const live = traits.filter((t) => !t.option);

  // A saving throw a trait's words give proficiency in, once, on that trait.
  const saves = new Set<AbilityKey>();
  const grantSave = (ability: AbilityKey): boolean => {
    const trait = live.find((t) => savesStated(t.plain, ability));
    if (trait === undefined) return false;
    if (!official && !saves.has(ability)) {
      saves.add(ability);
      addGuidance(trait.entry, { effects: [{ kind: 'saveProf', ability }] });
    }
    return true;
  };

  // A trait's `<proficiency>`: a skill its words name outright, or a saving
  // throw they give. A pick of skills is the words' to ask for.
  const traitSkills = new Set<string>();
  const traitOther: string[] = [];
  for (const trait of live) {
    for (const raw of childTexts(trait.el, 'proficiency')) {
      for (const part of splitList(raw)) {
        const lower = part.toLowerCase();
        const ability = abilityKey(part.replace(/\s*saving throws?$/i, ''));
        if ((SKILLS as readonly string[]).includes(lower)) {
          // A pick among skills (of your choice) is asked for from the words.
          const said = sentences(trait.plain.replace(/\s+/g, ' ')).filter(
            (s) => s.includes('skill') || s.includes(lower),
          );
          if (said.some((s) => OFFERS_PICK.test(s))) continue;
          if (new RegExp(`\\b${lower}\\b`, 'i').test(trait.plain)) traitSkills.add(lower);
          else traitOther.push(part);
        } else if (ability === undefined || !grantSave(ability)) traitOther.push(part);
      }
    }
  }
  if (traitOther.length > 0) {
    reasons.push(`proficiency in ${[...new Set(traitOther)].join(', ')} is kept as text`);
  }

  // A trait's `<modifier>` tags, as the engine's effects on that trait, for a
  // race that is not a printing of an official one.
  if (!official) {
    for (const trait of live) {
      const mods = childElements(trait.el, 'modifier');
      if (mods.length === 0) continue;
      // An Armor Class tag beside a base the words set ("13 + your Dexterity
      // modifier") is that base, not a bonus.
      const formula = AC_FORMULA.test(trait.plain);
      const acTag = (child: XmlNode) =>
        typeof child !== 'string' &&
        child.name === 'modifier' &&
        AC_TAG.test(textContent(child).trim());
      const bases = formula && mods.some(acTag);
      const read = bases ? withoutChildren(trait.el, acTag) : trait.el;
      for (const raw of applyFeatureModifiers(trait.entry, read, trait.plain)) {
        reasons.push(`the modifier "${raw}" is kept as text`);
      }
      if (!bases) continue;
      // A trait named Natural Armor has its base read from its words already.
      const base = acFormulaOf(trait.name, trait.plain);
      if (base === undefined) {
        for (const child of mods.filter(acTag)) {
          const raw = textContent(child).replace(/\s+/g, ' ').trim();
          reasons.push(`the modifier "${raw}" is kept as text`);
        }
      } else if (!/natural armor/i.test(trait.name)) addGuidance(trait.entry, { effects: [base] });
    }
  }

  const size = (childText(el, 'size') ?? '').toUpperCase();
  if (SIZES.has(size)) race.size = [size];
  const speed = Number(childText(el, 'speed'));
  const walk = Number.isInteger(speed) && speed > 0 ? speed : undefined;
  const moves: Record<string, number | true> = {};
  for (const rules of prose) Object.assign(moves, rules.speed);
  const rawSpeeds = childText(el, 'speedother');
  if (rawSpeeds !== undefined) {
    const speeds = otherSpeeds(rawSpeeds);
    if (speeds !== undefined) Object.assign(moves, speeds);
    else reasons.push(`its speeds "${rawSpeeds}" are kept as text`);
  }
  delete moves.walk;
  if (Object.keys(moves).length > 0) race.speed = walk === undefined ? moves : { walk, ...moves };
  else if (walk !== undefined) race.speed = walk;

  const abilityProse = abilityChoices(abilityTexts);
  const rawAbility = childText(el, 'ability');
  if (rawAbility !== undefined) {
    const ability = raceAbility(rawAbility);
    if (ability === undefined) reasons.push(`its ability scores "${rawAbility}" are kept as text`);
    // The choices only where the text's fixed bonuses are the tag's: a file
    // whose two disagree says nothing reliable about the rest.
    else if (abilityProse === undefined || !sameBonuses(ability, abilityProse.fixed)) {
      race.ability = [ability];
    } else race.ability = [abilityEntry(ability, abilityProse.choices, abilityProse.either)];
  } else if (abilityProse !== undefined) {
    race.ability = [abilityEntry(abilityProse.fixed, abilityProse.choices, abilityProse.either)];
  }

  // The skill tag, with what the traits add: a skill of your choice is in no tag.
  const skillEntry: Record<string, unknown> = {};
  const proficiency = childText(el, 'proficiency');
  if (proficiency !== undefined) {
    const { skills, other } = readProficiencies(proficiency);
    for (const s of skills) skillEntry[s] = true;
    // A bare ability is a saving throw, where a trait's words give it.
    const unplaced = other.filter((word) => {
      const ability = abilityKey(word.replace(/\s*saving throws?$/i, ''));
      return ability === undefined || !grantSave(ability);
    });
    if (unplaced.length > 0) reasons.push(`proficiency in ${unplaced.join(', ')} is kept as text`);
  }
  const skillLists: Record<string, unknown>[] = [];
  const tagSkills = Object.keys(skillEntry);
  const chosen = new Set<string>();
  const namedSkills = new Set<string>();
  for (const s of traitSkills) {
    skillEntry[s] = true;
    namedSkills.add(s);
  }
  for (const rules of prose) {
    const { skills } = rules;
    if (skills === undefined) continue;
    if ('choose' in skills) {
      skillLists.push(skills);
      for (const f of (skills.choose as { from?: string[] }).from ?? []) chosen.add(f);
      continue;
    }
    for (const [k, v] of Object.entries(skills)) {
      if (k === 'any') skillEntry.any = Number(skillEntry.any ?? 0) + Number(v);
      else {
        skillEntry[k] = v;
        namedSkills.add(k);
      }
    }
  }
  dropTagPicks(skillEntry, tagSkills, chosen, namedSkills);
  if (Object.keys(skillEntry).length > 0) skillLists.unshift(skillEntry);
  if (skillLists.length > 0) race.skillProficiencies = skillLists;

  // A tag first; a trait's words where there is none.
  const proseWeapons = prose.find((r) => r.weapons !== undefined)?.weapons;
  const readers = {
    weapons: (raw: string) => readWeapons(raw, placement.edition),
    armor: readArmor,
    tools: (raw: string) => readTools(raw.replace(/^you gain proficiency with /i, '')),
  };
  // Armor and tools from every trait join; a weapon list is the first trait's.
  const joined: ProficiencyGrant = {};
  for (const { armor, tools } of prose) addGrant(joined, { armor, tools });
  const fromProse = {
    weapons: proseWeapons === undefined ? undefined : readWeapons(proseWeapons, placement.edition),
    armor: joined.armor,
    tools: joined.tools,
  };
  for (const [tag, field] of [
    ['weapons', 'weaponProficiencies'],
    ['armor', 'armorProficiencies'],
    ['tools', 'toolProficiencies'],
  ] as const) {
    const raw = childText(el, tag);
    const whole = raw === undefined ? undefined : readers[tag](raw);
    let fromTag: Record<string, unknown>[] | undefined = whole === undefined ? undefined : [whole];
    if (raw !== undefined && whole === undefined) {
      // A weapon list by its parts: what it names is read, the rest stays as text.
      const parts = tag === 'weapons' ? raceWeapons(raw, placement.edition) : undefined;
      if (parts !== undefined && parts.entries.length > 0) fromTag = parts.entries;
      const left = parts === undefined || parts.entries.length === 0 ? raw : parts.other.join(', ');
      if (left !== '') reasons.push(`its ${tag} "${left}" are kept as text`);
    }
    const prosed = fromProse[tag];
    const found = fromTag ?? (prosed === undefined ? undefined : [prosed]);
    if (found !== undefined) race[field] = found;
  }

  if (darkvision !== undefined) race.darkvision = darkvision;
  // A resistance picked from a list, or from the race's own ancestry table.
  const ancestry = tableDamageTypes(entries);
  const resistPicks: Record<string, unknown>[] = [];
  const seenPicks = new Set<string>();
  for (const line of grantedLines) {
    const pick = resistChoice(line, ancestry);
    const key = JSON.stringify(pick);
    if (pick === undefined || seenPicks.has(key)) continue;
    seenPicks.add(key);
    resistPicks.push(pick);
  }
  for (const [field, key] of [
    ['resist', 'resist'],
    ['immune', 'immune'],
    ['vulnerable', 'vulnerable'],
  ] as const) {
    const raw = childText(el, field);
    const listed = raw === undefined ? undefined : damageList(raw);
    const fromTag = listed?.known;
    if (listed !== undefined && listed.unknown.length > 0)
      reasons.push(`its ${field} "${listed.unknown.join(', ')}" is kept as text`);
    // A type a trait offers as a pick is Fight Club's pick when the tag holds
    // it too, and no more of them than the pick allows; a tag that holds more
    // states them itself, and the pick gives way to it.
    const picked = new Set<string>();
    const picks: Record<string, unknown>[] = [];
    for (const pick of key === 'resist' ? resistPicks : []) {
      const choose = pick.choose as { from?: string[]; count?: number } | undefined;
      // A type a trait already gives outright is not the pick's.
      const inTag = (fromTag ?? []).filter(
        (t) => choose?.from?.includes(t) === true && defenses[key]?.includes(t) !== true,
      );
      if (inTag.length > (choose?.count ?? 1)) continue;
      for (const t of inTag) picked.add(t);
      picks.push(pick);
    }
    const list: unknown[] = [
      ...new Set([...(fromTag ?? []).filter((t) => !picked.has(t)), ...(defenses[key] ?? [])]),
      ...picks,
    ];
    if (list.length > 0) race[key] = list;
  }
  const rawLanguages = childText(el, 'languages');
  const tagLanguages = rawLanguages === undefined ? undefined : readLanguages(rawLanguages);
  // Traits' words where the tag says nothing usable: "Common and Elvish" and an
  // Extra Language trait's "one extra language of your choice" together.
  const proseLanguages: Record<string, unknown> = {};
  for (const rules of prose) {
    for (const [k, v] of Object.entries(rules.languages ?? {})) {
      proseLanguages[k] = k === 'anyStandard' ? Number(own(proseLanguages, k) ?? 0) + Number(v) : v;
    }
  }
  // A trait that names the tag's languages and a pick besides ("Common, Elvish,
  // and one extra language of your choice") says what the tag leaves out.
  const addsPick =
    tagLanguages !== undefined &&
    Object.keys(tagLanguages).every((k) => own(proseLanguages, k) !== undefined) &&
    Object.keys(proseLanguages).every(
      (k) => own(tagLanguages, k) !== undefined || k === 'anyStandard' || k === 'choose',
    ) &&
    Object.keys(proseLanguages).length > Object.keys(tagLanguages).length;
  if (tagLanguages !== undefined)
    race.languageProficiencies = [addsPick ? proseLanguages : tagLanguages];
  else if (Object.keys(proseLanguages).length > 0) race.languageProficiencies = [proseLanguages];
  else if (rawLanguages !== undefined) reasons.push('its languages are kept as text');
  // Innate spells from the traits' words, the tag's ability for a trait that names none.
  const spellAbility = abilityKey(childText(el, 'spellability') ?? '');
  const spells = readSpellGrants(spellTexts, ctx.spells, {
    prepares: false,
    firstLevel: '1',
    ...(spellAbility === undefined ? {} : { ability: spellAbility }),
  });
  // A spellcasting tag says the race has spells, read or not.
  const tagged = spellAbility !== undefined || childText(el, 'spells') !== undefined;
  if (spells.blocks !== undefined) race.additionalSpells = spells.blocks;
  // A spell tag that is there for a variant taken in place of a trait, with no
  // other trait that speaks of spells, says nothing the race has.
  const variantOnly =
    variantSpells && !spellTexts.some((t) => /\b(?:spells?|cantrips?)\b/i.test(t));
  if (spells.unread || (tagged && spells.blocks === undefined && !variantOnly)) {
    reasons.push(spellsKept(spells.blocks !== undefined));
  }
  const rawConditions = childText(el, 'conditionimmune');
  const conditions = new Set(defenses.conditionImmune);
  if (rawConditions !== undefined) {
    const { known, other } = conditionList(rawConditions);
    for (const c of known) conditions.add(c);
    // "asleep" is no condition 5etools names; a trait that says no magic puts
    // you to sleep says it as the text it is.
    const sleeps = live.some((t) => SLEEP_IMMUNITY.test(t.plain));
    const unread = other.filter((word) => !(sleeps && /^(?:asleep|sleep)$/i.test(word)));
    if (unread.length > 0)
      reasons.push(`its condition immunity to ${unread.join(', ')} is kept as text`);
  }
  if (conditions.size > 0) race.conditionImmune = [...conditions];
  // Advantage on saves against a condition, on the trait that says it (or the
  // species' first), for a race of the player's own.
  const rawResist = childText(el, 'conditionresist');
  if (rawResist !== undefined && !official) {
    const { known, other } = conditionList(rawResist);
    const unplaced = [...other];
    const added = new Set<string>();
    for (const condition of known) {
      const stem = own(CONDITION_STEMS, condition);
      const says = (t: RaceTrait) =>
        /\badvantage on (?:the )?(?:saving throws?|saves?)\b/i.test(t.plain) &&
        stem?.test(t.plain) === true;
      const species = (t: RaceTrait) => /^(?:sub)?species$/i.test(t.el.attrs.category ?? '');
      const trait =
        live.find(says) ??
        live.find((t) => stem?.test(t.plain) === true && species(t)) ??
        live.find(species);
      if (trait === undefined) {
        unplaced.push(condition);
        continue;
      }
      const key = `${trait.name}|${condition}`;
      if (added.has(key)) continue;
      added.add(key);
      addGuidance(trait.entry, {
        effects: [
          {
            kind: 'rollAdvantage',
            mode: 'adv',
            on: { rolls: ['save'] },
            when: againstCondition(condition),
          },
        ],
      });
    }
    if (unplaced.length > 0)
      reasons.push(`its resistance to ${unplaced.join(', ')} is kept as text`);
  }
  if (traitTags.size > 0) race.traitTags = [...traitTags];
  if (childElements(el, 'modifier').length > 0) reasons.push('its modifiers are kept as text');

  entries.unshift(...loose.entries);
  race.entries = entries;
  const citation = citationEntry(placement);
  if (citation !== undefined) entries.push(citation);
  return {
    kind: 'race',
    name: named.name,
    edition: placement.edition,
    entity: race,
    placement,
    reasons: [...new Set(reasons)],
  };
}
