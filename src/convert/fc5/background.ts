/**
 * A Fight Club 5e `<background>` into a 5etools background. Fight Club writes
 * a 2024 background's rules into its trait names (`Ability Scores: Intelligence,
 * Wisdom, Charisma`, `Feat: Magic Initiate (Cleric)`, `Tool Proficiency: …`),
 * so those are read back into the fields the character builder uses, as are
 * its `<tools>` and `<languages>` and the bullets of a 2014 description
 * (`• Tool Proficiencies: Herbalism kit`). Every trait also stays as a named
 * entry.
 */
import type { RulesVersion } from '../../data5e/rulesVersion';
import { childElements, childText, childTexts, type XmlElement } from '../xml';
import {
  citationEntry,
  type Fc5Context,
  type Fc5Result,
  type FeatRef,
  placeEntity,
} from './context';
import { CATEGORIES } from './feat';
import { applyFeatureModifiers } from './featureModifiers';
import { readSpellGrants, spellsKept } from './spellGrants';
import {
  type AbilityKey,
  abilityKey,
  countWord,
  type Entry,
  entryName,
  own,
  parenthetical,
  plainText,
  readLanguages,
  readProficiencies,
  readText,
  readTools,
  SKILLS,
  splitList,
  withRolls,
} from './text';

/** "Intelligence, Wisdom, Charisma" into the two 2024 arrangements: +2/+1 or +1/+1/+1. */
export function backgroundAbility(list: string): Record<string, unknown>[] | undefined {
  const from = splitList(list.replace(/\bor\b/gi, ','))
    .map((w) => abilityKey(w))
    .filter((k): k is AbilityKey => k !== undefined);
  if (from.length !== 3) return undefined;
  return [
    { choose: { weighted: { from, weights: [2, 1] } } },
    { choose: { weighted: { from, weights: [1, 1, 1] } } },
  ];
}

/**
 * A feat's name without the group Fight Club writes before or after it,
 * lowercased: `Dragonmark, Mark of Making`, `Dark Gift: Mist Walker`, `Mist
 * Walker (Dark Gift)`, `Fey Pact (Planar Pact Feat)`. Undefined when it has
 * none.
 */
export function featAlias(name: string): string | undefined {
  const lower = name.replace(/\s+/g, ' ').trim().toLowerCase();
  const prefixed = /^[a-z' ]{1,24}[,:] (.{1,80})$/.exec(lower);
  if (prefixed !== null) return prefixed[1];
  const suffixed = /^(.{1,80}) \((?:dark gift|[a-z' ]{1,24} feat)\)$/.exec(lower);
  return suffixed?.[1];
}

/** File a converted feat under its name and its {@link featAlias}. */
export function addFeatSource(map: Map<string, FeatRef[]>, name: string, source: string): void {
  const add = (key: string, alias: boolean) => {
    const list = map.get(key);
    if (list === undefined) map.set(key, [{ name, source, alias }]);
    else list.push({ name, source, alias });
  };
  add(name.toLowerCase(), false);
  const alias = featAlias(name);
  if (alias !== undefined) add(alias, true);
}

/**
 * The grant key of a feat this file converts, by its name or the name without
 * its group ({@link featAlias}): a feat named so before one only under another
 * name, then the background's own book before another. A feat converted whole
 * holds its choices, so the grant names it alone: `dragon fear|fcbook`.
 */
function fileFeat(name: string, ctx: Fc5Context, source: string): string | undefined {
  const lower = name.toLowerCase();
  const alias = featAlias(name);
  const candidates = [
    ...(ctx.featSources.get(lower) ?? []),
    ...(alias === undefined ? [] : (ctx.featSources.get(alias) ?? [])),
  ];
  const pick =
    candidates.find((c) => !c.alias && c.source === source) ??
    candidates.find((c) => !c.alias) ??
    candidates.find((c) => c.source === source) ??
    candidates[0];
  return pick === undefined ? undefined : `${pick.name}|${pick.source}`.toLowerCase();
}

/**
 * The grant key of an installed feat: `alert|xphb`, or for a choice the game
 * data keeps inside one feat, `magic initiate; cleric|xphb`.
 */
function officialGrant(name: string, ctx: Fc5Context, edition: RulesVersion): string | undefined {
  const lookup = ctx.officialFeat;
  if (lookup === undefined) return undefined;
  const whole = lookup(name, edition) ?? lookup(featAlias(name) ?? name, edition);
  if (whole !== undefined) return whole;
  const parts = parenthetical(name);
  const base = parts === undefined ? undefined : lookup(parts.base, edition);
  if (parts === undefined || base === undefined) return undefined;
  const bar = base.lastIndexOf('|');
  return `${base.slice(0, bar)}; ${parts.inner.toLowerCase()}${base.slice(bar)}`;
}

/** {@link fileFeat}, then {@link officialGrant}, for the feat named and then its base. */
function resolveFeat(
  name: string,
  ctx: Fc5Context,
  edition: RulesVersion,
  source: string,
): string | undefined {
  const base = parenthetical(name)?.base;
  return (
    fileFeat(name, ctx, source) ??
    (base === undefined ? undefined : fileFeat(base, ctx, source)) ??
    officialGrant(name, ctx, edition)
  );
}

/**
 * A background's `Feat:` line into the grant key the engine reads: a feat
 * this file converts ({@link fileFeat}), else the installed one
 * ({@link officialGrant}). A choice of feat ("Choose one Planar Pact feat")
 * has no key, and "Survivor or a Dark Gift feat of your choice" grants
 * Survivor; either way the reason says what stays as text.
 */
export function featGrant(
  raw: string,
  ctx: Fc5Context,
  edition: RulesVersion,
  source: string,
): { key?: string; choice?: Record<string, unknown>; reason?: string } {
  const value = entryName(raw).name.replace(/\s+/g, ' ').trim();
  // "A Dark Gift feat of your choice (Mist Walker is recommended)": a pick of that category.
  const pick = /^an? ([a-z ]{1,20}) feat of your choice(?: \([^()]{1,60} is recommended\))?$/i.exec(
    value,
  );
  const category = pick === null ? undefined : own(CATEGORIES, (pick[1] ?? '').toLowerCase());
  if (category !== undefined) return { choice: { anyFromCategory: { category: [category] } } };
  const either = /^(.{1,60}?) or (an? [a-z' ]{1,30} feat) of your choice$/i.exec(value);
  if (either !== null) {
    const key = resolveFeat(either[1] ?? '', ctx, edition, source);
    if (key === undefined) return { reason: `its feat choice (${value}) is kept as text` };
    return {
      key,
      reason: `the choice of ${either[2] ?? 'another feat'} in its place is kept as text`,
    };
  }
  if (/\bof your choice\b|^choose\b/i.test(value)) {
    return { reason: `its feat choice (${value}) is kept as text` };
  }
  const key = resolveFeat(value, ctx, edition, source);
  return key === undefined
    ? {
        reason: `its feat (${value}) is in neither this file nor the game data, so it is kept as text`,
      }
    : { key };
}

/** What a background's rules line could not be read into, by field, in words. */
const MISSED: Record<string, string> = {
  ability: 'its ability scores are kept as text',
  toolProficiencies: 'its tool choice is kept as text',
  skillProficiencies: 'its skill choice is kept as text',
  languageProficiencies: 'its language choice is kept as text',
};

/** The spellings of a skill that files get wrong, by what they write. */
const SKILL_SPELLINGS: Record<string, string> = { acrobatic: 'acrobatics' };

/** The skills a list names ("Arcana, History, or Religion"), in order, or undefined when any item is not one. */
function skillsIn(text: string): string[] | undefined {
  const names = text
    .split(/,|;|\bor\b|\band\b/i)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s !== '')
    .map((s) => own(SKILL_SPELLINGS, s) ?? s);
  return names.length > 0 && names.every((n) => (SKILLS as readonly string[]).includes(n))
    ? [...new Set(names)]
    : undefined;
}

/**
 * The words before a list of skills to pick from: "Choose one from", "Choose
 * two from among", "Choose Two Skills of", "Your choice of two of the
 * following:", "Two of the following:", "one other of your choice from the
 * following list:", "your choice of". The count is group 1, one when the words
 * say a choice with no number.
 */
const PICK_HEAD =
  /^(?:(?:your )?choice of |choose )?(?:(one|two|three)(?: other| additional| more)?(?: skills?)?(?: of your choice| choice)?(?: of the following(?: list)?| from(?: among| either| the following(?: list)?)?| of| between)?)?(?: from(?: among)?| of| either)?:?\s*$/i;

/** "Choose two from Arcana, History, or Religion" into how many and which skills, or undefined. */
function pickFrom(text: string): { count: number; from: string[] } | undefined {
  for (let i = 1; i < text.length; i += 1) {
    if (text[i - 1] !== ' ') continue;
    const head = PICK_HEAD.exec(text.slice(0, i));
    const from = head === null ? undefined : skillsIn(text.slice(i));
    if (head === null || from === undefined) continue;
    const count = head[1] === undefined ? undefined : countWord(head[1]);
    const choosing = /\b(?:choice of|either)\b/i.test(head[0]);
    if (count === undefined && !choosing) continue;
    const picks = count ?? 1;
    return from.length > picks ? { count: picks, from } : undefined;
  }
  return undefined;
}

/** What separates the skills a line gives from the pick beside them: ", plus", " and", ",". */
const BESIDE = /,\s*(?:(?:plus|and)\s+)?|\s+(?:plus|and)\s+/gi;

/**
 * A skill line that picks from a list, with skills given beside it or not:
 * "History, plus your choice of one from among Arcana, Nature, and Religion",
 * "Choose two from among Deception, Insight, Persuasion, and Stealth",
 * "Your choice of two of the following: Arcana, History, or Persuasion",
 * "Nature, plus your choice of Arcana or Survival", "Arcana, choose one"
 * (any skill, whatever the line recommends). Undefined for any other line,
 * or a list naming anything but skills.
 */
function pickedSkills(value: string): Record<string, unknown> | undefined {
  if (value.length > 300) return undefined;
  const plain = value.replace(/\s*\([^()]{0,100}\brecommended\)$/i, '');
  const attempts: [string, string][] = [['', plain]];
  for (const m of plain.matchAll(BESIDE)) {
    attempts.push([plain.slice(0, m.index), plain.slice(m.index + m[0].length)]);
  }
  for (const [givenText, rest] of attempts) {
    const given = givenText === '' ? { skills: [], other: [] } : readProficiencies(givenText);
    if (given.other.length > 0 || / or /i.test(givenText)) continue;
    const entry: Record<string, unknown> = Object.fromEntries(given.skills.map((s) => [s, true]));
    // "Arcana, choose one (Cultist Affinity table skill recommended)": one skill of any.
    const free = /^choose (one|two|three)$/i.exec(rest);
    const any = free === null ? undefined : countWord(free[1] ?? '');
    if (any !== undefined && given.skills.length > 0) return { ...entry, any };
    const pick = pickFrom(rest);
    if (pick === undefined) continue;
    entry.choose = pick.count === 1 ? { from: pick.from } : { from: pick.from, count: pick.count };
    return entry;
  }
  return undefined;
}

/**
 * Skill lines that pick one of two, more than once: "Choose one between
 * Arcana or Religion, one between Persuasion or Survival" and "History or
 * Arcana, Persuasion or Intimidation, Athletics or Acrobatics". One entry for
 * each pick. Undefined for a line that is not that, or has fewer than two.
 */
function pairedSkills(value: string): Record<string, unknown>[] | undefined {
  const between = /^choose one between /i.test(value);
  const segments = between
    ? value
        .replace(/^choose /i, '')
        .split(/\s*[,;]\s*(?:and )?(?=one between )/i)
        .map((s) => s.replace(/^one between /i, ''))
    : value.split(/\s*,\s*/);
  if (segments.length < 2) return undefined;
  const entries: Record<string, unknown>[] = [];
  for (const segment of segments) {
    const pair = (between ? /^(.+?) (?:or|and) (.+)$/i : /^(.+?) or (.+)$/i).exec(segment);
    const from = pair === null ? undefined : skillsIn(`${pair[1]},${pair[2]}`);
    if (from === undefined || from.length !== 2) return undefined;
    entries.push({ choose: { from } });
  }
  return entries;
}

/**
 * A skill line into `skillProficiencies` entries and what it could not read:
 * skills by name, "one skill of your choice" as a choice of any, and
 * "Arcana, History, or Religion" as a choice of one of them. The list
 * is read only while it names those, since a later item may belong to a
 * phrase: "Survival, plus one skill the table decides" is Survival and an
 * unread rest, not three skills. A line that picks twice from
 * pairs is `entries`, one for each pick; every other line is one `entry`.
 */
export function readSkills(raw: string): {
  entry?: Record<string, unknown>;
  entries?: Record<string, unknown>[];
  rest: string[];
} {
  const value = raw
    .replace(/\.$/, '')
    .replace(/,? as appropriate (?:for|to) [a-z' ]{1,40}$/i, '')
    .trim();
  if (value.length > 300) return { rest: [value] };
  const paired = pairedSkills(value);
  if (paired !== undefined) return { entries: paired, rest: [] };
  // "Any two skills that are not Arcana, History, or Religion": every other skill.
  const except = /^any (one|two|three) skills? (?:that are )?not (.{1,120})$/i.exec(value);
  const left = except === null ? undefined : skillsIn(except[2] ?? '');
  const exceptCount = except === null ? undefined : countWord(except[1] ?? '');
  if (left !== undefined && exceptCount !== undefined) {
    const from = SKILLS.filter((s) => !left.includes(s));
    return {
      entry: { choose: exceptCount === 1 ? { from } : { from, count: exceptCount } },
      rest: [],
    };
  }
  // "Animal Handling or Nature (choose one), Survival" and "Performance, Athletics or Acrobatics (choose one)".
  const pairFirst = /^([a-z ]{1,30} or [a-z ]{1,30}) \(choose one\),? ([a-z ]{1,30})$/i.exec(value);
  const pairLast = /^([a-z ]{1,30}), ([a-z ]{1,30} or [a-z ]{1,30}) \(choose one\)$/i.exec(value);
  const pair =
    pairFirst !== null
      ? skillsIn(pairFirst[1] ?? '')
      : pairLast !== null
        ? skillsIn(pairLast[2] ?? '')
        : undefined;
  const alone =
    pairFirst !== null
      ? skillsIn(pairFirst[2] ?? '')
      : pairLast !== null
        ? skillsIn(pairLast[1] ?? '')
        : undefined;
  if (pair?.length === 2 && alone?.length === 1) {
    return { entry: { [alone[0] ?? '']: true, choose: { from: pair } }, rest: [] };
  }
  // "Athletics or Acrobatics (choose one)" and "Performance, Athletics, or Acrobatics (choose one)".
  const chooseOne = /^(.{1,120}) \(choose one\)$/i.exec(value);
  const from = chooseOne === null ? undefined : skillsIn(chooseOne[1] ?? '');
  if (from !== undefined && from.length >= 2) return { entry: { choose: { from } }, rest: [] };
  const picked = pickedSkills(value);
  if (picked !== undefined) return { entry: picked, rest: [] };
  const entry: Record<string, unknown> = {};
  const parts = splitList(value);
  // "Arcana, History, or Religion" and "Arcana or Religion": one skill of them all.
  if (/^or /i.test(parts.at(-1) ?? '') || (parts.length === 1 && / or /i.test(value))) {
    const from = parts
      .flatMap((p) => p.replace(/^or /i, '').split(/ or /i))
      .map((p) => readProficiencies(p.trim()).skills);
    return from.every((s) => s.length === 1)
      ? { entry: { choose: { from: from.map((s) => s[0] ?? '') } }, rest: [] }
      : { rest: parts };
  }
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i] ?? '';
    const { skills } = readProficiencies(part);
    const any = /^(one|two|three|four|\d) (?:other |more )?skills? of your choice$/i.exec(part);
    const count = any === null ? undefined : countWord(any[1] ?? '');
    if (skills.length === 1) entry[skills[0] ?? ''] = true;
    else if (count !== undefined) entry.any = Number(entry.any ?? 0) + count;
    else return { ...(Object.keys(entry).length > 0 ? { entry } : {}), rest: parts.slice(i) };
  }
  return Object.keys(entry).length > 0 ? { entry, rest: [] } : { rest: [] };
}

/** A rules line not read in full: the field, why, and what was read of it if anything. */
interface Missed {
  field: string;
  reason: string;
  read?: unknown;
}

/**
 * Two skill lines of one background as one entry, when one gives skills and the
 * other picks: Advanced backgrounds list "Choose one from Arcana, History, …"
 * and "Skill Proficiency: History." as two bullets. Undefined for any other pair.
 */
function joinSkillLines(
  had: Record<string, unknown>[],
  next: Record<string, unknown>[] | undefined,
): Record<string, unknown>[] | undefined {
  const [a] = had;
  const [c] = next ?? [];
  if (a === undefined || c === undefined || had.length !== 1 || next?.length !== 1)
    return undefined;
  const picks = (e: Record<string, unknown>) => 'choose' in e || 'any' in e;
  const fixed = (e: Record<string, unknown>) => Object.values(e).every((v) => v === true);
  if (picks(a) && fixed(c)) return [{ ...c, ...a }];
  if (fixed(a) && picks(c)) return [{ ...a, ...c }];
  return undefined;
}

/**
 * One rules line, by its label (`Tool Proficiencies`) and what follows, into
 * the field it fills. A line read is set in `fields`; what it does not read
 * goes in `missed`, said only if this line's reading is the one kept.
 */
function readRulesLine(
  label: string,
  value: string,
  fields: Record<string, unknown>,
  missed: Missed[],
): void {
  const key = label.trim().toLowerCase();
  let field: string | undefined;
  let read: unknown;
  let rest: string | undefined;
  if (key === 'ability scores' || key === 'ability score') {
    field = 'ability';
    read = backgroundAbility(value);
  } else if (key === 'tool proficiency' || key === 'tool proficiencies') {
    field = 'toolProficiencies';
    const tools = readTools(value);
    read = tools === undefined ? undefined : [tools];
  } else if (key === 'skill proficiencies' || key === 'skill proficiency') {
    field = 'skillProficiencies';
    const skills = readSkills(value);
    read = skills.entries ?? (skills.entry === undefined ? undefined : [skills.entry]);
    if (skills.rest.length > 0)
      rest = `its skill choice (${skills.rest.join(', ')}) is kept as text`;
  } else if (key === 'languages' || key === 'language') {
    field = 'languageProficiencies';
    // "One racial language": a pick, since the line cannot say which of the race's.
    const langs = /^one racial language\.?$/i.test(value.trim())
      ? { anyStandard: 1 }
      : readLanguages(value);
    read = langs === undefined ? undefined : [langs];
  }
  if (field === undefined) return;
  // "Choose one from …" and, in the next bullet, "History.": a skill given and a pick beside it.
  const had = fields[field] as Record<string, unknown>[] | undefined;
  if (field === 'skillProficiencies' && had !== undefined && rest === undefined) {
    const joined = joinSkillLines(had, read as Record<string, unknown>[] | undefined);
    if (joined !== undefined && !missed.some((m) => m.read === had)) fields[field] = joined;
  }
  if (had !== undefined) return;
  if (read !== undefined) fields[field] = read;
  const reason = rest ?? (read === undefined ? own(MISSED, field) : undefined);
  if (reason !== undefined)
    missed.push(read === undefined ? { field, reason } : { field, reason, read });
}

/**
 * Whether a skill line's pick says what the `<proficiency>` tag leaves out:
 * the tag holds the skills the line gives, and Fight Club's pick of the rest
 * if anything ("History, Arcana" beside "History, plus your choice of one from
 * among Arcana, Nature, and Religion"). A tag that names anything else wins.
 */
function pickBesideTag(tag: unknown, line: Record<string, unknown>[] | undefined): boolean {
  const [held] = Array.isArray(tag) ? (tag as Record<string, unknown>[]) : [];
  if (line === undefined || line.length === 0 || held === undefined) return false;
  const lists: string[][] = [];
  const given: string[] = [];
  let any = 0;
  let picks = 0;
  for (const read of line) {
    const choose = read.choose as { from?: string[]; count?: number } | undefined;
    if (choose?.from !== undefined) {
      lists.push(choose.from);
      picks += Number(choose.count ?? 1);
    }
    if (typeof read.any === 'number') any += read.any;
    given.push(...Object.keys(read).filter((k) => k !== 'choose' && k !== 'any'));
  }
  if (lists.length === 0 && any === 0) return false;
  const extra = Object.keys(held).filter((k) => !given.includes(k));
  return (
    given.every((k) => held[k] === true) &&
    (any > 0 || extra.every((k) => lists.some((from) => from.includes(k)))) &&
    extra.length <= any + picks
  );
}

/**
 * Where one rules line runs on into the next when a bullet is missing: "Herbalism
 * Kit Languages: Choose one standard", or a `Source:` line the text ran on to.
 */
const RUN_TOGETHER =
  / (?=(?:skill proficienc(?:y|ies)|tool proficienc(?:y|ies)|languages?|equipment|source)\s*:)/i;

/** The bullets of a 2014 background's description: `• Tool Proficiencies: Herbalism kit`. */
const BULLET =
  /^(skill proficienc(?:y|ies)|tool proficienc(?:y|ies)|languages?)\s*:\s*(.{1,200}?)\s*$/i;

export function convertBackground(el: XmlElement, ctx: Fc5Context): Fc5Result {
  const rawName = childText(el, 'name');
  if (rawName === undefined) return { skip: 'it has no name' };
  const reasons: string[] = [];
  const named = entryName(rawName);

  const entries: Entry[] = [];
  // The format's own elements win over a 2024 trait name, which wins over a
  // bullet in the description.
  const elementFields: Record<string, unknown> = {};
  const traitFields: Record<string, unknown> = {};
  const bulletFields: Record<string, unknown> = {};
  const missed: Missed[] = [];
  let sourceLine: string | undefined;
  let grantedFeat: string | undefined;
  /** Traits with `<modifier>` tags, and whether each is a granted feat's own. */
  const modified: { trait: XmlElement; prose: string; feat: boolean }[] = [];
  const spellTexts: string[] = [];
  for (const trait of childElements(el, 'trait')) {
    const traitName = childText(trait, 'name') ?? '';
    const lines = childTexts(trait, 'text');
    const text = readText(lines);
    sourceLine = text.sourceLine ?? sourceLine;
    const traitEntries = withRolls(text.entries, trait);
    if (traitName === '' || /^description$/i.test(traitName)) entries.push(...traitEntries);
    else entries.push({ type: 'entries', name: traitName, entries: traitEntries });

    for (const line of lines) {
      for (const bullet of line.split('•').slice(1)) {
        for (const piece of bullet.replace(/\s+/g, ' ').trim().split(RUN_TOGETHER)) {
          const m = BULLET.exec(piece.trim());
          if (m !== null) readRulesLine(m[1] ?? '', m[2] ?? '', bulletFields, missed);
        }
      }
    }
    const label = /^([^:]+):\s*(.+)$/.exec(traitName);
    // A granted feat's text is the feat's, whose spells it grants itself.
    if (label?.[1]?.trim().toLowerCase() !== 'feat') {
      spellTexts.push(plainText(traitEntries, { rows: true }));
    }
    if (childElements(trait, 'modifier').length > 0) {
      modified.push({
        trait,
        prose: plainText(traitEntries),
        feat: label?.[1]?.trim().toLowerCase() === 'feat',
      });
    }
    if (label === null) continue;
    if (label[1]?.trim().toLowerCase() === 'feat') grantedFeat = label[2]?.trim();
    else readRulesLine(label[1] ?? '', label[2]?.trim() ?? '', traitFields, missed);
  }
  const loose = readText(childTexts(el, 'text'));
  entries.unshift(...loose.entries);
  sourceLine = loose.sourceLine ?? sourceLine;

  const placement = ctx.place(sourceLine, named.edition);
  const background: Record<string, unknown> = { name: named.name };
  placeEntity(background, placement);
  if (grantedFeat !== undefined) {
    const grant = featGrant(grantedFeat, ctx, placement.edition, placement.source.json);
    if (grant.key !== undefined) traitFields.feats = [{ [grant.key]: true }];
    else if (grant.choice !== undefined) traitFields.feats = [grant.choice];
    if (grant.reason !== undefined) reasons.push(grant.reason);
  }

  // A trait's `<modifier>` tags ("initiative+prof"). A granted feat (whether
  // fixed or chosen, from the game data or converted from this file) brings
  // its own rules, so its trait's tags are left to it to avoid counting twice.
  for (const m of modified) {
    if (m.feat && traitFields.feats !== undefined) continue;
    for (const raw of applyFeatureModifiers(background, m.trait, m.prose)) {
      const reason = `the modifier "${raw}" is kept as text`;
      if (!reasons.includes(reason)) reasons.push(reason);
    }
  }

  // Spells it grants, and the guild and college tables that widen a class's list.
  const spells = readSpellGrants(spellTexts, ctx.spells, { prepares: true, firstLevel: '_' });
  if (spells.blocks !== undefined) background.additionalSpells = spells.blocks;
  if (spells.unread) reasons.push(spellsKept(spells.blocks !== undefined));

  const proficiency = childText(el, 'proficiency');
  if (proficiency !== undefined) {
    const { skills, other } = readProficiencies(proficiency);
    if (skills.length > 0) {
      elementFields.skillProficiencies = [Object.fromEntries(skills.map((s) => [s, true]))];
    }
    if (other.length > 0) reasons.push(`proficiency in ${other.join(', ')} is kept as text`);
  }
  const tools = childText(el, 'tools');
  if (tools !== undefined) readRulesLine('tool proficiencies', tools, elementFields, missed);
  const languages = childText(el, 'languages');
  if (languages !== undefined) readRulesLine('languages', languages, elementFields, missed);

  const line = (traitFields.skillProficiencies ?? bulletFields.skillProficiencies) as
    | Record<string, unknown>[]
    | undefined;
  if (pickBesideTag(elementFields.skillProficiencies, line))
    elementFields.skillProficiencies = line;
  for (const fields of [elementFields, traitFields, bulletFields]) {
    for (const [k, v] of Object.entries(fields)) background[k] ??= v;
  }
  // Said of the reading kept: a line no other line stands in for.
  for (const m of missed) {
    const kept =
      m.read === undefined ? background[m.field] === undefined : background[m.field] === m.read;
    if (kept && !reasons.includes(m.reason)) reasons.push(m.reason);
  }

  background.entries = entries;
  const citation = citationEntry(placement);
  if (citation !== undefined) entries.push(citation);
  return {
    kind: 'background',
    name: named.name,
    edition: placement.edition,
    entity: background,
    placement,
    reasons,
  };
}
