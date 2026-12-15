/**
 * A homebrew class or subclass feature's `<modifier>` tags as the engine's
 * effects, in the feature's own `castGuidance`: `bonus` `speed +10` is a
 * walking speed bonus, `ability score` `strength +2` a score bonus, and so on.
 * An official feature's are left alone: its curated row or its text gives what
 * the tags would, and Fight Club spreads some across other features (the 2024
 * Monk's speed +5 on Empowered Strikes), which would count twice.
 *
 * Only the tags whose meaning is plain become effects. Fight Club's `+%0` (the
 * proficiency bonus) means proficiency on one feature and expertise on the next,
 * its `hp +1` once in all and once a level, so the feature's words decide: a
 * skill's `+%0` is proficiency where they say "proficient", expertise where
 * they say "expertise" or that the bonus is doubled (not only "if you already
 * have it"); `hp +1` is a level's where they say "whenever you gain a level".
 * Where the words say neither, the tag stays as text with a reason.
 *
 * A feature's `<proficiency>`, `<armor>`, `<weapons>` and `<tools>` tags are
 * read the same way ({@link readFeatureTags}): each grant its words name.
 */
import { CAST_GUIDANCE_LIMITS, CAST_GUIDANCE_VERSION } from '../../engine/castGuidance';
import { SKILLS as ENGINE_SKILLS } from '../../engine/types';
import { childElements, textContent, type XmlElement } from '../xml';
import { abilityKey, readWeapons, SKILLS } from './text';

type Effect = Record<string, unknown>;

/** What a feature's tags give: its effects, and the tags kept as text. */
export interface FeatureModifiers {
  effects: Effect[];
  kept: string[];
}

/** An amount: a number, or the proficiency bonus (`+%0`, `+ proficiency bonus`). */
type Amount = number | 'prof';

/** `speed +10`, `initiative + proficiency bonus`: what it changes and by how much. */
function parse(raw: string): { what: string; amount: Amount } | undefined {
  const at = Math.max(raw.lastIndexOf('+'), raw.lastIndexOf('-'));
  if (at <= 0) return undefined;
  const what = raw.slice(0, at).trim().toLowerCase();
  const tail = raw
    .slice(at + 1)
    .replace(/ /g, '')
    .toLowerCase();
  if (what === '') return undefined;
  if (tail === '%0' || tail === 'proficiencybonus' || tail === 'prof') {
    return raw[at] === '+' ? { what, amount: 'prof' } : undefined;
  }
  if (tail.length === 0 || tail.length > 3) return undefined;
  for (const c of tail) if (c < '0' || c > '9') return undefined;
  const n = Number(tail);
  return { what, amount: raw[at] === '-' ? -n : n };
}

/**
 * The highest a score may go, when the feature's words raise it: "to a maximum
 * of 22", "Your maximum for those scores is now 24". A hit point maximum is
 * no score's.
 */
function statedMaximum(prose: string): number | undefined {
  for (let at = prose.indexOf('maximum'); at >= 0; at = prose.indexOf('maximum', at + 1)) {
    if (prose.slice(Math.max(0, at - 10), at) === 'hit point ') continue;
    let digits = '';
    for (let i = at + 'maximum'.length; i < prose.length && i < at + 60; i++) {
      const c = prose[i] ?? '';
      if (c >= '0' && c <= '9') digits += c;
      else if (digits !== '' || c === '.') break;
    }
    const n = Number(digits);
    if (digits !== '' && n > 20 && n <= 30) return n;
  }
  return undefined;
}

/** The words before "wearing" that hold a bonus back while one wears it. */
const NOT_WEARING = ["n't ", 'n’t ', 'not ', 'unless you are ', "unless you're ", 'unless you’re '];

/**
 * Whether the words hold a bonus back while one wears what `phrase` names
 * ("while you aren't wearing heavy armor"): `no` when they never name it, `yes`
 * when each time they do it is held back, `unclear` otherwise ("your speed is
 * not reduced by wearing heavy armor").
 */
function heldBack(prose: string, phrase: string): 'yes' | 'no' | 'unclear' {
  let found = false;
  for (let at = prose.indexOf(phrase); at >= 0; at = prose.indexOf(phrase, at + 1)) {
    found = true;
    const before = prose.slice(Math.max(0, at - 16), at);
    if (!NOT_WEARING.some((w) => before.endsWith(w))) return 'unclear';
  }
  return found ? 'yes' : 'no';
}

const ABILITY_NAMES = [
  'strength',
  'dexterity',
  'constitution',
  'intelligence',
  'wisdom',
  'charisma',
];
const ABILITY_KEYS = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;

/**
 * Whether the words offer a choice of scores ("Strength or Dexterity"), whose
 * tag is Fight Club's pick of it, as on a feat.
 */
function choosesAbility(prose: string): boolean {
  return ABILITY_NAMES.some((name) => prose.includes(` or ${name}`));
}

/** What a feature's words say that its tags' meaning turns on, read once for all its tags. */
interface Words {
  heavyArmor: 'yes' | 'no' | 'unclear';
  armorOrShield: 'yes' | 'no' | 'unclear';
  /** "heavy armor or wielding a shield": a condition no field holds. */
  heavyArmorOrShield: boolean;
  wearing: boolean;
  maximum: number | undefined;
  choosesAbility: boolean;
  /** The words themselves, lowercased, for the tags whose meaning they decide. */
  prose: string;
  /** The level the feature comes at: what "whenever you gain a level" counts from. */
  level: number;
}

function wordsOf(prose: string, level: number): Words {
  return {
    prose,
    level,
    heavyArmor: heldBack(prose, 'wearing heavy armor'),
    armorOrShield: heldBack(prose, 'wearing armor or wielding a shield'),
    heavyArmorOrShield: prose.includes('heavy armor or'),
    wearing: prose.includes('wearing'),
    maximum: statedMaximum(prose),
    choosesAbility: choosesAbility(prose),
  };
}

/** A walking speed bonus, held back as its words say, or none when they say what no field holds. */
function speedBonus(amount: number, words: Words): Effect | undefined {
  if (words.heavyArmorOrShield) return undefined;
  if (words.heavyArmor === 'yes' && words.armorOrShield === 'no') {
    return { kind: 'speedBonus', amount, unless: 'heavyArmor' };
  }
  if (words.armorOrShield === 'yes' && words.heavyArmor === 'no') {
    return { kind: 'speedBonus', amount, unless: 'armorOrShield' };
  }
  // Light armor or none, or armor that does not hold it back: a condition no field holds.
  if (words.wearing) return undefined;
  return { kind: 'speedBonus', amount };
}

const ATTACKS: Record<string, Effect> = {
  'weapon attack': { attack: 'weapon' },
  'weapon attacks': { attack: 'weapon' },
  'melee attack': { attack: 'weapon', scope: 'melee' },
  'melee attacks': { attack: 'weapon', scope: 'melee' },
  'ranged attack': { attack: 'weapon', scope: 'ranged' },
  'ranged attacks': { attack: 'weapon', scope: 'ranged' },
  'spell attack': { attack: 'spell' },
  'spell attacks': { attack: 'spell' },
};

/** A skill's name as the engine writes it (`Animal Handling`), from any casing. */
function skillName(name: string): string | undefined {
  const lower = name.trim().toLowerCase();
  if (!(SKILLS as readonly string[]).includes(lower)) return undefined;
  return ENGINE_SKILLS.find((s) => s.name.toLowerCase() === lower)?.name;
}

/** The sentences of a feature's words, lowercased. */
function sentencesOf(prose: string): string[] {
  return prose
    .split(/\n|(?<=[.!?])\s+/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

/** "Your proficiency bonus is doubled", "Expertise in", "twice your proficiency bonus". */
const EXPERTISE =
  /\bexpertise\b|\bproficiency bonus is doubled\b|\b(?:twice|double) your proficiency bonus\b/;
/** A sentence that gives expertise only to one who has the proficiency already. */
const ONLY_IF = /\balready\b|\binstead\b|\bif you\b/;
/** A sentence that names the skills before it: "this skill", "either of those proficiencies". */
const BACK_REFERENCE =
  /\b(?:this|that|these|those|both) (?:skills?|proficienc)|\beither of (?:those|these|them)\b/;

/**
 * The level of a skill a feature's words give: 2 where a sentence that names it
 * (or the skills before it) gives expertise outright, 1 where they say it is a
 * proficiency, undefined where they name it as neither.
 */
function skillLevel(prose: string, skill: string): 1 | 2 | undefined {
  const name = skill.toLowerCase();
  if (!prose.includes(name)) return undefined;
  // "Choose one of your skill proficiencies ... that skill": the choice, not this skill.
  // A skill chosen, not the subclass ("when you choose this archetype") or a language.
  const chosen =
    /\b(?:choose|pick) (?:one|two|three|a|an)\b[^.]{0,40}?\b(?:skill|proficienc)|\b(?:skill|proficienc)[a-z]* of your choice\b/.test(
      prose,
    );
  const expert = sentencesOf(prose).some(
    (s) =>
      EXPERTISE.test(s) &&
      !ONLY_IF.test(s) &&
      (s.includes(name) || (!chosen && BACK_REFERENCE.test(s))),
  );
  if (expert) return 2;
  return /\bproficien/.test(prose) ? 1 : undefined;
}

/**
 * The saving throws a feature's words give proficiency in, of `ability`: its
 * own ("proficiency in Wisdom saving throws", "Intelligence and Wisdom saving
 * throws"), or all of them.
 */
function savesProficient(prose: string, ability: string): boolean {
  if (!/\bproficien/.test(prose)) return false;
  if (/\ball saving throws\b/.test(prose)) return true;
  return sentencesOf(prose).some(
    (s) => /\bproficien/.test(s) && s.includes(ability) && /\bsaving throws?\b/.test(s),
  );
}

/** `wisdom save`, `wisdom saving throw`, `wisdom`: its ability; `saving throw` alone: none. */
function saveAbility(what: string): { ability?: string } | undefined {
  const bare = what.replace(/\s*\b(?:sav(?:e|es|ing throws?))$/, '').trim();
  if (bare === '') return {};
  const ability = abilityKey(bare);
  return ability === undefined ? undefined : { ability };
}

/** "every time you gain a level", "whenever you gain another sorcerer level", "for every ember knight level", "per level". */
const PER_LEVEL =
  /\b(?:every time|each time|whenever|when) you gain (?:a|another) (?:([a-z]+(?: [a-z]+){0,2}) )?level( in this class)?\b|\bfor (?:every|each) (?:([a-z]+(?: [a-z]+){0,2}) )?level\b|\bper level\b/;
/** "increases by 1", "increases by an additional 2", and whether more is added to it. */
const INCREASE = /\bincreases? by (?:an additional |an extra )?(\d{1,3})\b(\s*(?:\+|plus\b))?/g;

/** "At 3rd level", "level 6": when a feature comes, which says nothing of a level's hit points. */
const NAMED_LEVEL = /\b\d{1,2}(?:st|nd|rd|th) level\b|\blevel \d{1,2}\b/g;

/**
 * A hit point tag's effect, as the feature's words say: a level's (`hpPerLevel`,
 * or a class level's as a formula where they say "in this class"), or the
 * maximum raised once (`maxHpBonus`). None when their numbers are not all the
 * tag's, something is added to one, or they speak of levels in words no
 * pattern here reads ("for every two levels", "per sorcerer level"). "Whenever
 * you gain a level" counts from the feature's own level, so it is read only
 * for a feature that comes at level 1.
 */
function hitPoints(amount: number, prose: string, level: number): Effect | undefined {
  if (amount <= 0 || !prose.includes('hit point maximum') || prose.includes('equal to')) {
    return undefined;
  }
  const numbers = [...prose.matchAll(INCREASE)];
  if (numbers.length === 0) return undefined;
  if (numbers.some((m) => m[2] !== undefined || Number(m[1]) !== amount)) return undefined;
  const per = PER_LEVEL.exec(prose);
  const levels = /\blevels?\b/.test(prose.replace(NAMED_LEVEL, ''));
  if (per === null) return levels ? undefined : { kind: 'maxHpBonus', amount };
  if (/\byou gain\b/.test(per[0]) && level > 1) return undefined;
  const of = per[1] ?? per[3];
  // "for every level you have in this class" names the class after the level.
  const after = prose.slice(per.index + per[0].length);
  const inClass =
    per[2] !== undefined ||
    /^ (?:you have )?(?:in|of) this class\b/.test(after) ||
    (of !== undefined && of !== 'character');
  // "in the fighter class": a class no pattern here names.
  if (!inClass && /\bclass\b/.test(prose)) return undefined;
  if (!inClass) return { kind: 'hpPerLevel', amount };
  return {
    kind: 'maxHpBonus',
    amount: { f: amount === 1 ? 'classLevel' : `${amount} * classLevel` },
  };
}

/** `passive wisdom`, `passive perception`: Fight Club's names for the passive Perception score. */
const PASSIVE = new Set(['passive wisdom', 'passive perception', 'passive wisdom (perception)']);

/** One tag's effects, or none when its meaning is not plain. */
function effectsOf(
  category: string,
  what: string,
  amount: Amount,
  words: Words,
): Effect[] | undefined {
  if (category === 'skill' || category === 'skills') {
    const skill = skillName(what);
    if (skill === undefined || amount !== 'prof') return undefined;
    const level = skillLevel(words.prose, skill);
    return level === undefined ? undefined : [{ kind: 'skillProf', skill, level }];
  }
  if (category === 'saving throw' || category === 'saving throws') {
    const save = saveAbility(what);
    if (save === undefined || amount !== 'prof') return undefined;
    if (save.ability === undefined) {
      // `saving throw +%0`: every one, where the words say so.
      if (!/\bproficien[a-z]* in all saving throws\b/.test(words.prose)) return undefined;
      return ABILITY_KEYS.map((ability) => ({ kind: 'saveProf', ability }));
    }
    const name = ABILITY_NAMES[ABILITY_KEYS.indexOf(save.ability as (typeof ABILITY_KEYS)[number])];
    return name !== undefined && savesProficient(words.prose, name)
      ? [{ kind: 'saveProf', ability: save.ability }]
      : undefined;
  }
  const one = effectOf(category, what, amount, words);
  return one === undefined ? undefined : [one];
}

/** One tag's effect, or none when its meaning is not plain. */
function effectOf(
  category: string,
  what: string,
  amount: Amount,
  words: Words,
): Effect | undefined {
  if (category === 'ability score') {
    const ability = abilityKey(what.endsWith(' score') ? what.slice(0, -' score'.length) : what);
    if (ability === undefined || amount === 'prof' || words.choosesAbility) return undefined;
    const max = words.maximum;
    return { kind: 'abilityBonus', ability, amount, ...(max !== undefined && { max }) };
  }
  if (category !== 'bonus') return undefined;
  if (what === 'initiative') {
    return amount === 'prof'
      ? { kind: 'initiativeBonus', profBonus: true }
      : { kind: 'initiativeBonus', amount };
  }
  if (amount === 'prof') return undefined;
  if (what === 'speed') return speedBonus(amount, words);
  if (what === 'ac' || what === 'armor class') {
    // While wearing armor, or none: a condition no field holds.
    return words.wearing ? undefined : { kind: 'acBonus', amount };
  }
  if (what === 'spell dc' || what === 'spell save dc') return { kind: 'spellDcBonus', amount };
  const attack = Object.hasOwn(ATTACKS, what) ? ATTACKS[what] : undefined;
  if (attack !== undefined) return { kind: 'attackBonus', ...attack, amount };
  if (PASSIVE.has(what)) {
    // Its words name the passive score and the amount, so the bonus is not a condition's.
    const said =
      words.prose.includes('passive') &&
      new RegExp(`(?<!\\d)${Math.abs(amount)}(?!\\d)`).test(words.prose);
    return said ? { kind: 'passivePerceptionBonus', amount } : undefined;
  }
  if (what === 'hp' || what === 'hit points' || what === 'hit point maximum') {
    return hitPoints(amount, words.prose, words.level);
  }
  return undefined;
}

/** A feature's `<modifier>` tags as effects, read beside its words (`prose`). */
export function readFeatureModifiers(el: XmlElement, prose: string, level = 1): FeatureModifiers {
  const effects: Effect[] = [];
  const kept: string[] = [];
  const mods = childElements(el, 'modifier');
  // Once for every tag, so a feature's cost stays its words' length plus its tags'.
  const words = mods.length === 0 ? undefined : wordsOf(prose.toLowerCase(), level);
  for (const mod of mods) {
    // One space between words, as the item reader keeps them.
    const raw = textContent(mod).replace(/\s+/g, ' ').trim();
    if (raw === '') continue;
    const category = (mod.attrs.category ?? 'bonus').trim().toLowerCase();
    const parsed = parse(raw);
    const got =
      parsed === undefined || words === undefined
        ? undefined
        : effectsOf(category, parsed.what, parsed.amount, words);
    if (got === undefined || effects.length + got.length > CAST_GUIDANCE_LIMITS.effectsPerEntry) {
      kept.push(raw);
    } else effects.push(...got);
  }
  return { effects, kept };
}

// ---------------------------------------------------------------------------
// Proficiency tags
// ---------------------------------------------------------------------------

/** `<armor>` words as the engine matches armor: by its category's word. */
const ARMOR_NAMES: Record<string, string> = {
  light: 'light armor',
  'light armor': 'light armor',
  medium: 'medium armor',
  'medium armor': 'medium armor',
  heavy: 'heavy armor',
  'heavy armor': 'heavy armor',
  shield: 'shields',
  shields: 'shields',
  'all armor': 'all armor',
};

/** A tool tag that is a pick of one kind (`Artisan's Tools`), whose words name the choice. */
const TOOL_PICK = /^(?:artisan'?s? tools?|gaming sets?|musical instruments?|(?:any )?tools?)$/;

/** A tag's parts: `Medium Armor, Shields` and `Medium and Heavy Armor` alike. */
function tagParts(raw: string): string[] {
  return raw
    .replace(/’/g, "'")
    .split(/,|\band\b/i)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter((p) => p !== '' && !/^none\.?$/i.test(p));
}

/** One `<proficiency>` part's effect, or why it is kept: `skip` where its words do not give it. */
function proficiencyEffect(part: string, prose: string): Effect | 'skip' | undefined {
  const lower = part.toLowerCase();
  const ability = abilityKey(lower.replace(/\s*saving throws?$/, '').trim());
  if (ability !== undefined) {
    const name = ABILITY_NAMES[ABILITY_KEYS.indexOf(ability as (typeof ABILITY_KEYS)[number])];
    return name !== undefined && savesProficient(prose, name)
      ? { kind: 'saveProf', ability }
      : 'skip';
  }
  const skill = skillName(lower);
  if (skill === undefined) return undefined;
  const level = skillLevel(prose, skill);
  return level === undefined ? 'skip' : { kind: 'skillProf', skill, level };
}

/** One `<armor>`, `<weapons>` or `<tools>` part's effect, or why it is kept. */
function equipmentEffect(tag: string, part: string, prose: string): Effect | 'skip' | undefined {
  const lower = part.toLowerCase();
  const granted = /\bproficien|\btraining\b/.test(prose);
  if (tag === 'armor') {
    const name = Object.hasOwn(ARMOR_NAMES, lower) ? ARMOR_NAMES[lower] : undefined;
    if (name === undefined) return undefined;
    // `light`, `shields`, and `all armor` whole, not the `all` of "all creatures".
    const word =
      name === 'all armor' ? 'all armor' : (name.replace(/s$/, '').split(' ')[0] ?? name);
    return granted && new RegExp(`\\b${word}s?\\b`).test(prose)
      ? { kind: 'armorProf', name }
      : 'skip';
  }
  if (tag === 'weapons') {
    const category = /^(simple|martial) weapons?$/.exec(lower)?.[1];
    if (category !== undefined) {
      // Not the `martial` of "martial arts".
      return granted && new RegExp(`\\b${category}\\b(?! arts)`).test(prose)
        ? { kind: 'weaponProf', name: `${category} weapons` }
        : 'skip';
    }
    // A weapon by its name (`Hand Crossbows`), as the weapon reader knows it.
    const read = readWeapons(part, '2014');
    const keys = read === undefined || 'choose' in read ? [] : Object.keys(read);
    const key = keys.length === 1 ? keys[0] : undefined;
    if (key === undefined || !key.includes('|')) return undefined;
    const name = key.slice(0, key.indexOf('|'));
    return granted && prose.includes(name) ? { kind: 'weaponProf', name } : 'skip';
  }
  // A tool to pick is the words' choice, which the sheet asks for from them.
  if (TOOL_PICK.test(lower)) return 'skip';
  return granted && prose.includes(lower) ? { kind: 'toolProf', name: lower } : 'skip';
}

/** The proficiency tags a feature may hold, as Fight Club names them. */
const PROFICIENCY_TAGS = ['proficiency', 'armor', 'weapons', 'tools'] as const;

/**
 * A homebrew feature's proficiency tags (`<proficiency>Wisdom Saving
 * Throws</proficiency>`, `<armor>Heavy Armor</armor>`) as the effects its words
 * name: a skill as `skillProf` at the level they give, a saving throw (`Wisdom`,
 * `Wisdom Saving Throws`) as `saveProf`, armor, weapons and tools by name. A
 * tag its words do not name is not read (Fight Club copies some from another
 * feature), nor is a pick of one kind of tool; the parts no effect reads stay
 * as text, by tag (`weapons: Thrown Weapons`).
 */
export function readFeatureTags(el: XmlElement, prose: string): FeatureModifiers {
  const effects: Effect[] = [];
  const kept: string[] = [];
  const seen = new Set<string>();
  let lower: string | undefined;
  for (const tag of PROFICIENCY_TAGS) {
    for (const child of childElements(el, tag)) {
      // Its words' apostrophes as the tag's parts write them (`smith’s tools`).
      lower ??= prose.toLowerCase().replace(/’/g, "'");
      for (const part of tagParts(textContent(child))) {
        const got =
          tag === 'proficiency'
            ? proficiencyEffect(part, lower)
            : equipmentEffect(tag, part, lower);
        if (got === 'skip') continue;
        const key = got === undefined ? '' : JSON.stringify(got);
        if (got !== undefined && seen.has(key)) continue;
        if (got === undefined || effects.length >= CAST_GUIDANCE_LIMITS.effectsPerEntry) {
          kept.push(`${tag}: ${part}`);
          continue;
        }
        seen.add(key);
        effects.push(got);
      }
    }
  }
  return { effects, kept };
}

/**
 * Add to an entry's `castGuidance`, keeping its effects of its own and the
 * kinds it leaves out of what it inherits (`drop`), each kind once. The
 * converter writes no other part of it.
 */
export function addGuidance(
  entity: Record<string, unknown>,
  add: { effects?: readonly Effect[]; drop?: readonly string[] },
): void {
  const had = entity.castGuidance as { effects?: Effect[]; drop?: { kind: string }[] } | undefined;
  const effects = [...(had?.effects ?? []), ...(add.effects ?? [])];
  const kinds = new Set((had?.drop ?? []).map((d) => d.kind));
  for (const k of add.drop ?? []) kinds.add(k);
  const drop = [...kinds].slice(0, CAST_GUIDANCE_LIMITS.dropsPerEntry).map((kind) => ({ kind }));
  entity.castGuidance = {
    v: CAST_GUIDANCE_VERSION,
    ...(effects.length > 0 && { effects }),
    ...(drop.length > 0 && { drop }),
  };
}

/**
 * Kinds that count once however many give them: a proficiency. Their tags add
 * to what the feature inherits and leave none of it out, so a skill its words
 * give beside the tag's ("and two other skills of your choice") stays.
 */
const ONCE = new Set(['skillProf', 'saveProf', 'toolProf', 'armorProf', 'weaponProf']);
/** Hit point kinds, which a feature's words give as one another (`hpPerLevel`). */
const HIT_POINTS = new Set(['hpPerLevel', 'maxHpBonus']);

/**
 * A feature's tags into its `castGuidance`, each kind given also left out of
 * what the feature inherits, so its prose scan (a "+1 bonus to initiative" in
 * its words) does not count it twice. A proficiency counts once, so nothing
 * of it is left out. The tags it keeps as text, for the reason.
 */
export function applyFeatureModifiers(
  entity: Record<string, unknown>,
  el: XmlElement,
  prose: string,
): string[] {
  const level = typeof entity.level === 'number' ? entity.level : 1;
  const read = readFeatureModifiers(el, prose, level);
  if (read.effects.length > 0) {
    const kinds = new Set(read.effects.map((e) => String(e.kind)).filter((k) => !ONCE.has(k)));
    if ([...kinds].some((k) => HIT_POINTS.has(k))) for (const k of HIT_POINTS) kinds.add(k);
    addGuidance(entity, { effects: read.effects, drop: [...kinds] });
  }
  return read.kept;
}

/**
 * A feature's proficiency tags into its `castGuidance` ({@link readFeatureTags}),
 * each grant once beside what its modifiers gave. Nothing it inherits is left
 * out: a proficiency counts once. The parts it keeps as text, for the reason.
 */
export function applyFeatureTags(
  entity: Record<string, unknown>,
  el: XmlElement,
  prose: string,
): string[] {
  const read = readFeatureTags(el, prose);
  const had = (entity.castGuidance as { effects?: Effect[] } | undefined)?.effects ?? [];
  const have = new Set(had.map((e) => JSON.stringify(e)));
  const room = CAST_GUIDANCE_LIMITS.effectsPerEntry - had.length;
  const fresh = read.effects.filter((e) => !have.has(JSON.stringify(e)));
  const added = fresh.slice(0, Math.max(0, room));
  if (added.length > 0) addGuidance(entity, { effects: added });
  const named = (e: Effect) => String(e.skill ?? e.ability ?? e.name ?? e.kind);
  return [...read.kept, ...fresh.slice(added.length).map(named)];
}
