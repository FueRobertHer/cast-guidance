/**
 * Tolerant readers for the recurring 5etools proficiency/choose shapes:
 *   skillProficiencies: [{ athletics: true, choose: { from: [...], count: 2 }, any: 1 }]
 *   ability: [{ str: 2 }, { choose: { from: [...], count: 2, amount: 1 } }]
 *            [{ choose: { weighted: { from: [...], weights: [2, 1] } } }]
 */
import {
  ABILITIES,
  type Ability,
  type ChoiceOption,
  type ChoicePrompt,
  type DataEntity,
  type EffectOrigin,
  type EngineContext,
  SKILLS,
} from '../types';
import { asEntityArray, type Collector, num, str } from './base';

const SKILL_BY_LOWER = new Map(SKILLS.map((s) => [s.name.toLowerCase(), s.name]));
const SKILL_ABILITY = new Map(SKILLS.map((s) => [s.name, s.ability]));

/** One-line "what is this for" per skill: decision support for new players. */
const SKILL_USES: Record<string, string> = {
  Acrobatics: 'balance, tumble, slip free',
  'Animal Handling': 'calm or direct animals',
  Arcana: 'recall magic, spells, planes',
  Athletics: 'climb, jump, swim, grapple',
  Deception: 'lie convincingly',
  History: 'recall lore and past events',
  Insight: 'read intentions, spot lies',
  Intimidation: 'threaten, coerce',
  Investigation: 'search for clues, deduce',
  Medicine: 'stabilize the dying, diagnose',
  Nature: 'recall terrain, plants, beasts',
  Perception: 'spot, hear, notice (most-rolled skill)',
  Performance: 'entertain a crowd',
  Persuasion: 'influence with tact',
  Religion: 'recall deities and rites',
  'Sleight of Hand': 'pick pockets, palm objects',
  Stealth: 'sneak, hide',
  Survival: 'track, forage, navigate',
};

function titleCase(s: string): string {
  // Word starts only after whitespace/start; keeps "smith's tools" from
  // becoming "Smith'S Tools".
  return s.replace(/(^|\s)\w/g, (c) => c.toUpperCase());
}

/** The name a fixed grant's key gives, which can carry a source ("longsword|phb"). */
const grantName = (key: string) => titleCase(key.split('|')[0] ?? key);

export function skillOptions(from?: readonly unknown[]): ChoiceOption[] {
  const names =
    from !== undefined && from.length > 0
      ? from.map((f) => SKILL_BY_LOWER.get(String(f).toLowerCase()) ?? titleCase(String(f)))
      : SKILLS.map((s) => s.name);
  return names.map((n) => {
    const ability = SKILL_ABILITY.get(n);
    const uses = SKILL_USES[n];
    return {
      id: n,
      label: n,
      description:
        ability !== undefined
          ? `${ability.toUpperCase()}${uses !== undefined ? `: ${uses}` : ''}`
          : undefined,
    };
  });
}

/** Options straight from the data's `from` list (tools, weapons, damage types…). */
export function genericOptions(from?: readonly unknown[]): ChoiceOption[] {
  return (from ?? []).map((f) => ({ id: String(f), label: titleCase(String(f)) }));
}

/** One-line "what is it" per tool the choice lists commonly offer. */
const TOOL_USES: Record<string, string> = {
  "thieves' tools": 'pick locks, disarm traps',
  "smith's tools": 'forge and repair metal gear',
  "carpenter's tools": 'build and repair wood',
  "alchemist's supplies": 'craft acids, fire, reagents',
  'herbalism kit': 'make potions of healing, antitoxin',
  "poisoner's kit": 'craft and apply poisons',
  'disguise kit': 'alter your appearance',
  'forgery kit': 'fake documents and seals',
  "navigator's tools": 'chart courses, avoid getting lost',
  "cartographer's tools": 'draw and read maps',
  "cook's utensils": 'prepare food on a rest',
  "tinker's tools": 'repair and improvise devices',
  "brewer's supplies": 'brew drinks; know purified water',
  "mason's tools": 'work stone',
  "painter's supplies": 'create art, spot forgeries',
  "calligrapher's supplies": 'create fine writing, examine scripts',
  "cobbler's tools": 'make and repair footwear',
  "glassblower's tools": 'shape and repair glass',
  "jeweler's tools": 'cut gems, appraise jewelry',
  "leatherworker's tools": 'make and repair leather goods',
  "potter's tools": 'shape and fire clay goods',
  "weaver's tools": 'make and repair cloth',
  "woodcarver's tools": 'carve and repair wooden objects',
};
const TOOL_CATEGORY: Array<[RegExp, string]> = [
  [/ tools$| supplies$| kit$| utensils$/, "artisan's tools"],
  [/ set$/, 'gaming set'],
  [/^dice set$/, 'gaming set'],
  [/instrument|lute|flute|drum|horn|pipes|viol|lyre|harp/, 'musical instrument'],
];

// The pinned dataset uses category tokens as both object keys and members of a
// `choose.from` list. Keep the PHB baseline here so choices also work while only
// essentials are cached; unusual fixed tools (air/space vehicles, etc.) still
// pass through verbatim when a source grants them.
export const ARTISANS_TOOLS = [
  "alchemist's supplies",
  "brewer's supplies",
  "calligrapher's supplies",
  "carpenter's tools",
  "cartographer's tools",
  "cobbler's tools",
  "cook's utensils",
  "glassblower's tools",
  "jeweler's tools",
  "leatherworker's tools",
  "mason's tools",
  "painter's supplies",
  "potter's tools",
  "smith's tools",
  "tinker's tools",
  "weaver's tools",
  "woodcarver's tools",
] as const;

export const MUSICAL_INSTRUMENTS = [
  'bagpipes',
  'drum',
  'dulcimer',
  'flute',
  'horn',
  'lute',
  'lyre',
  'pan flute',
  'shawm',
  'viol',
] as const;

export const GAMING_SETS = [
  'dice set',
  'dragonchess set',
  'playing card set',
  'three-dragon ante set',
] as const;

const OTHER_TOOLS = [
  'disguise kit',
  'forgery kit',
  'herbalism kit',
  "navigator's tools",
  "poisoner's kit",
  "thieves' tools",
  'vehicles (land)',
  'vehicles (water)',
] as const;

const TOOL_GROUPS: Record<string, readonly string[]> = {
  anyartisanstool: ARTISANS_TOOLS,
  "artisan's tools": ARTISANS_TOOLS,
  anymusicalinstrument: MUSICAL_INSTRUMENTS,
  'musical instrument': MUSICAL_INSTRUMENTS,
  anygamingset: GAMING_SETS,
  'gaming set': GAMING_SETS,
};

const ALL_TOOLS = [...ARTISANS_TOOLS, ...MUSICAL_INSTRUMENTS, ...GAMING_SETS, ...OTHER_TOOLS];

/** Tool proficiency options, expanding every category shape in the pinned data. */
export function toolOptions(from?: readonly unknown[]): ChoiceOption[] {
  const rawOptions = (from === undefined || from.length === 0 ? ALL_TOOLS : from).flatMap((f) => {
    const raw = String(f).trim();
    return TOOL_GROUPS[raw.toLowerCase()] ?? [raw];
  });
  const seen = new Set<string>();
  return rawOptions.flatMap((raw) => {
    const lower = raw.toLowerCase();
    if (seen.has(lower)) return [];
    seen.add(lower);
    const use = TOOL_USES[lower] ?? TOOL_CATEGORY.find(([re]) => re.test(lower))?.[1];
    return [{ id: raw, label: titleCase(raw), description: use }];
  });
}

/** Standard + common exotic languages: the fallback for `any`/`anyStandard`. */
export const LANGUAGE_OPTIONS: ChoiceOption[] = [
  'Common',
  'Dwarvish',
  'Elvish',
  'Giant',
  'Gnomish',
  'Goblin',
  'Halfling',
  'Orc',
  'Abyssal',
  'Celestial',
  'Deep Speech',
  'Draconic',
  'Infernal',
  'Primordial',
  'Sylvan',
  'Undercommon',
].map((l) => ({ id: l, label: l }));

/** Language options: explicit `from` list when present, else the standard set. */
export function languageOptions(from?: readonly unknown[]): ChoiceOption[] {
  return from !== undefined && from.length > 0 ? genericOptions(from) : LANGUAGE_OPTIONS;
}

/** What each `type` value of a 5etools item filter asks of a weapon. */
const WEAPON_FILTER_TYPES: Record<string, (category: string, ranged: boolean) => boolean> = {
  'simple weapon': (category) => category === 'simple',
  'martial weapon': (category) => category === 'martial',
  'melee weapon': (_, ranged) => !ranged,
  'ranged weapon': (_, ranged) => ranged,
};

const DAMAGE_TYPES: Record<string, string> = { B: 'bludgeoning', P: 'piercing', S: 'slashing' };

/** One clause of a 5etools item filter, as its lowercased `;`-separated values. */
export function filterValues(filter: string, clause: string): string[] {
  return (
    filter
      .split('|')
      .map((c) => c.split('='))
      .find(([key]) => key?.trim().toLowerCase() === clause)?.[1]
      ?.split(';')
      .map((t) => t.trim().toLowerCase()) ?? []
  );
}

/**
 * Whether a weapon is one of a filter's `type` values, which are alternatives.
 * One the table does not know but that still names a weapon ("mundane weapon")
 * takes any, and so does a filter with no `type` at all.
 */
export function weaponFitsTypes(types: string[], category: string, ranged: boolean): boolean {
  return (
    types.length === 0 ||
    types.some((t) => WEAPON_FILTER_TYPES[t]?.(category, ranged) ?? t.endsWith(' weapon'))
  );
}

/**
 * The base weapons a 5etools item filter names ("type=martial weapon|
 * miscellaneous=mundane"). The DMG's optional firearms (those with an `age`) are
 * left out, and a weapon printed in both editions is offered once.
 */
function weaponFilterOptions(ctx: EngineContext, filter: string): ChoiceOption[] {
  const types = filterValues(filter, 'type');
  const seen = new Set<string>();
  const options: ChoiceOption[] = [];
  for (const e of ctx.byType('baseitem')) {
    const name = str(e.name);
    const category = str(e.weaponCategory)?.toLowerCase();
    if (name === undefined || category === undefined || e.age !== undefined) continue;
    const code = String(e.type ?? '').split('|')[0];
    const ranged = code === 'R' || code === 'AF';
    if (!weaponFitsTypes(types, category, ranged)) continue;
    if (seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    options.push({ id: name, label: name, description: weaponSummary(e, category, ranged) });
  }
  return options.sort((a, b) => a.label.localeCompare(b.label));
}

/** "Martial melee · 1d8 slashing": what kind of weapon, and what it deals. */
function weaponSummary(e: DataEntity, category: string, ranged: boolean): string {
  const kind = `${titleCase(category)} ${ranged ? 'ranged' : 'melee'}`;
  const dice = str(e.dmg1);
  if (dice === undefined) return kind;
  const type = DAMAGE_TYPES[String(e.dmgType ?? '')];
  return `${kind} · ${dice}${type !== undefined ? ` ${type}` : ''}`;
}

/**
 * Weapon proficiency options: a `from` list as the data gives it, or, for a
 * `fromFilter` (Hobgoblin's two martial weapons, Weapon Master's four), the
 * base weapons it names. That filter used to leave the pick with nothing in it.
 */
export function weaponOptions(
  ctx: EngineContext,
): (from?: readonly unknown[], fromFilter?: string) => ChoiceOption[] {
  return (from, fromFilter) =>
    from === undefined && fromFilter !== undefined
      ? weaponFilterOptions(ctx, fromFilter)
      : genericOptions(from);
}

/**
 * A weapon's mastery properties by name. Each is a reference ("Sap|XPHB"), or
 * an object holding one in `uid` when the item adds a note (Psychic Blade's
 * Vex, usable without Weapon Mastery).
 */
export function masteryNames(e: DataEntity): string[] {
  if (!Array.isArray(e.mastery)) return [];
  return e.mastery.flatMap((m: unknown) => {
    const ref =
      typeof m === 'string'
        ? m
        : typeof m === 'object' && m !== null
          ? str((m as DataEntity).uid)
          : undefined;
    const name = ref?.split('|')[0]?.trim();
    return name === undefined || name === '' ? [] : [name];
  });
}

/**
 * The masteries a weapon lets anyone use, Weapon Mastery or not: those written
 * as an object with a note (Psychic Blade's Vex).
 */
export function freeMasteryNames(e: DataEntity): string[] {
  if (!Array.isArray(e.mastery)) return [];
  return e.mastery.flatMap((m: unknown) =>
    typeof m === 'object' && m !== null && (m as DataEntity).note !== undefined
      ? masteryNames({ mastery: [m] })
      : [],
  );
}

/**
 * The kind of weapon an item is, for Weapon Mastery: its base item's name, else a
 * Quarterstaff for a staff or a spellcasting focus wielded as one (Staff of
 * Striking, the druid's Wooden Staff), else its own name.
 */
export function weaponKindName(e: DataEntity): string {
  const base = str(e.baseItem)?.split('|')[0];
  if (base !== undefined) return base.trim().toLowerCase();
  if (e.staff === true || e.scfType !== undefined) return 'quarterstaff';
  return (str(e.name) ?? '').trim().toLowerCase();
}

/**
 * The kinds of weapon with a mastery property: the base weapons, and a weapon no
 * base item names (Poison Soaked Kukri, a homebrew one) as a kind of its own, unless
 * anyone can use its mastery (Psychic Blade's). A staff or focus is a Quarterstaff,
 * not a kind. The DMG's firearms stay out, as in a weapon filter, and a kind
 * printed in more than one book is offered once. `keep` narrows them (a
 * Barbarian's melee kinds, a Rogue's proficient ones).
 */
export function weaponMasteryOptions(
  ctx: EngineContext,
  keep: (e: DataEntity, ranged: boolean) => boolean = () => true,
): ChoiceOption[] {
  const seen = new Set<string>();
  const options: ChoiceOption[] = [];
  const ownKinds = ctx
    .byType('item')
    .filter((e) => e.baseItem === undefined && freeMasteryNames(e).length === 0);
  for (const e of [...ctx.byType('baseitem'), ...ownKinds]) {
    const name = str(e.name);
    const category = str(e.weaponCategory)?.toLowerCase();
    if (name === undefined || category === undefined || e.age !== undefined) continue;
    if (weaponKindName(e) !== name.trim().toLowerCase()) continue;
    const masteries = masteryNames(e);
    if (masteries.length === 0) continue;
    const code = String(e.type ?? '').split('|')[0];
    const ranged = code === 'R' || code === 'AF';
    if (!keep(e, ranged)) continue;
    if (seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    const mastery = masteries.join(', ');
    const summary = weaponSummary(e, category, ranged);
    options.push({ id: name, label: name, description: `${mastery}. ${summary}` });
  }
  return options.sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * Expertise offers skills you're already proficient in (RAW), else all. A skill a
 * feature grants straight at expertise (a Scout's Survivalist pair) is no
 * proficiency to build on, so it alone does not end the fallback; a skill another
 * pick doubled still does.
 */
export function expertiseOptions(col: Collector): ChoiceOption[] {
  const prof = col.proficientSkills();
  const grantedDoubled = new Set(
    col.effects.flatMap((e) =>
      e.kind === 'skillProf' && e.level > 1 && !col.pickOf.has(e) ? [e.skill] : [],
    ),
  );
  return prof.some((s) => !grantedDoubled.has(s))
    ? // A background's fixed skill keeps the id its key gave ("Sleight Of Hand"),
      // which saved picks hold; its label is the skill's own name.
      prof.map((n) => ({ id: n, label: SKILL_BY_LOWER.get(n.toLowerCase()) ?? n }))
    : skillOptions();
}

/**
 * Languages you already speak shouldn't be spent again: disable, don't hide,
 * so the list stays recognizable (Dragonborn + Acolyte can't re-pick Common).
 */
export function markKnownLanguages(col: Collector, options: ChoiceOption[]): ChoiceOption[] {
  const known = new Set(
    col.effects.filter((e) => e.kind === 'language').map((e) => e.name.toLowerCase()),
  );
  return options.map((o) =>
    known.has(o.id.toLowerCase())
      ? { ...o, disabled: { reason: `You already speak ${o.label}` } }
      : o,
  );
}

/**
 * Generic reader for `*Proficiencies`-shaped arrays. Emits fixed grants via
 * `grant`, and prompts for `choose`/`any`/`anyStandard` entries.
 */
export function readProficiencyList(
  col: Collector,
  raw: unknown,
  origin: EffectOrigin,
  promptIdBase: string,
  kind: ChoicePrompt['kind'],
  label: string,
  grant: (name: string) => void,
  optionsFor: (from?: readonly unknown[], fromFilter?: string) => ChoiceOption[],
): void {
  const entries = asEntityArray(raw);
  let chooseIdx = 0;
  const withDupesDisabled = (options: ChoiceOption[]): ChoiceOption[] =>
    kind === 'language' ? markKnownLanguages(col, options) : options;
  for (const entry of entries) {
    for (const [key, value] of Object.entries(entry)) {
      if (key === 'choose') {
        const c = (value ?? {}) as { from?: unknown[]; fromFilter?: unknown; count?: number };
        const id = `${promptIdBase}:${chooseIdx++}`;
        col.choice(
          {
            id,
            origin,
            kind,
            label,
            count: c.count ?? 1,
            options: withDupesDisabled(optionsFor(c.from, str(c.fromFilter))),
          },
          (selected) => {
            for (const s of selected) grant(s);
          },
        );
      } else if (
        key === 'any' ||
        key === 'anyStandard' ||
        key === 'anyLanguage' ||
        key.startsWith('any')
      ) {
        const count = num(value) ?? 1;
        const id = `${promptIdBase}:${chooseIdx++}`;
        const category =
          key === 'any' || key === 'anyStandard' || key === 'anyLanguage' ? undefined : [key];
        col.choice(
          { id, origin, kind, label, count, options: withDupesDisabled(optionsFor(category)) },
          (selected) => {
            for (const s of selected) grant(s);
          },
        );
      } else if (value === true) {
        // A generic "gaming set"/"musical instrument" grant still requires a
        // concrete choice. `toolOptions` expands those category tokens; fixed
        // named proficiencies remain a one-item grant.
        const expanded = kind === 'tool' ? optionsFor([key]) : [];
        if (expanded.length > 1) {
          const id = `${promptIdBase}:${chooseIdx++}`;
          col.choice({ id, origin, kind, label, count: 1, options: expanded }, (selected) => {
            for (const s of selected) grant(s);
          });
        } else {
          grant(grantName(key));
        }
      } else if (typeof value === 'number' && key !== 'count') {
        // e.g. tool proficiencies with counts: treat as a grant
        grant(grantName(key));
      }
    }
  }
}

/**
 * `skillToolLanguageProficiencies: [{ choose: [{ from: ['anySkill', 'anyTool'], count: 3 }] }]`,
 * one list to pick from in any mix. Only those two categories are in the data's
 * choose lists; a choose with neither offers nothing, and the other shapes of this
 * field are not read.
 */
export function readSkillOrToolChoice(
  col: Collector,
  raw: unknown,
  origin: EffectOrigin,
  promptIdBase: string,
): void {
  let chooseIdx = 0;
  for (const entry of asEntityArray(raw)) {
    for (const c of asEntityArray(entry.choose)) {
      const from = Array.isArray(c.from) ? c.from.map(String) : [];
      const options = [
        ...(from.includes('anySkill') ? skillOptions() : []),
        ...(from.includes('anyTool') ? toolOptions() : []),
      ];
      if (options.length === 0) continue;
      col.choice(
        {
          id: `${promptIdBase}:${chooseIdx++}`,
          origin,
          kind: 'skillOrTool',
          label: 'Skill or tool proficiency',
          count: num(c.count) ?? 1,
          options,
        },
        (selected) => {
          for (const s of selected) {
            if (SKILL_ABILITY.has(s)) col.add({ kind: 'skillProf', skill: s, level: 1, origin });
            else col.add({ kind: 'toolProf', name: s, origin });
          }
        },
      );
    }
  }
}

/**
 * Whether `skillToolLanguageProficiencies` is written as alternatives of counts of
 * languages and tools, as Custom Background's
 * `[{ anyLanguage: 2 }, { anyLanguage: 1, anyTool: 1 }, { anyTool: 1 }]` is.
 */
export function isLanguageOrToolMix(raw: unknown): boolean {
  const alternatives = asEntityArray(raw);
  const counted = (key: string) => key === 'anyLanguage' || key === 'anyTool';
  return (
    alternatives.length > 0 &&
    alternatives.every((a) => {
      const keys = Object.keys(a);
      return keys.length > 0 && keys.every((k) => counted(k) && num(a[k]) !== undefined);
    })
  );
}

/**
 * Alternatives of counts (`isLanguageOrToolMix`) read as one pick from every
 * language and tool, in any mix. The rule is "a total of two tool proficiencies or
 * languages", but the data's last alternative has one tool, so the pick takes the
 * largest alternative's count. Returns whether the field had this shape; anything
 * else in it (a `choose`, a skill) is left to the other readers.
 */
export function readLanguageOrToolMix(
  col: Collector,
  raw: unknown,
  origin: EffectOrigin,
  id: string,
): boolean {
  if (!isLanguageOrToolMix(raw)) return false;
  const alternatives = asEntityArray(raw);
  const count = Math.max(
    ...alternatives.map((a) => (num(a.anyLanguage) ?? 0) + (num(a.anyTool) ?? 0)),
  );
  const languages = alternatives.some((a) => a.anyLanguage !== undefined)
    ? markKnownLanguages(col, languageOptions())
    : [];
  const tools = alternatives.some((a) => a.anyTool !== undefined) ? toolOptions() : [];
  const spoken = new Set(languages.map((o) => o.id));
  col.choice(
    {
      id,
      origin,
      kind: languages.length > 0 ? 'language' : 'tool',
      label:
        tools.length === 0
          ? 'Language'
          : languages.length === 0
            ? 'Tool proficiency'
            : 'Language or tool',
      count,
      options: [...languages, ...tools],
    },
    (selected) => {
      for (const s of selected) {
        if (spoken.has(s)) col.add({ kind: 'language', name: s, origin });
        else col.add({ kind: 'toolProf', name: s, origin });
      }
    },
  );
  return true;
}

function weightedOf(
  entry: Record<string, unknown>,
): { from: unknown[]; weights: number[] } | undefined {
  const c = entry.choose as { weighted?: { from?: unknown[]; weights?: number[] } } | undefined;
  if (c?.weighted === undefined) return undefined;
  return {
    from: (c.weighted.from ?? ABILITIES) as unknown[],
    weights: Array.isArray(c.weighted.weights) ? c.weighted.weights : [1],
  };
}

/** Race/feat `ability` blocks (2014 style) and XPHB background `ability`. */
export function readAbilityBlock(
  col: Collector,
  raw: unknown,
  origin: EffectOrigin,
  promptIdBase: string,
): void {
  let entries = asEntityArray(raw);
  let chooseIdx = 0;

  // XPHB style: multiple weighted-choose entries are ALTERNATIVE arrangements
  // ("+2/+1" OR "+1/+1/+1"): ask which arrangement first, then read only it.
  if (entries.length > 1 && entries.every((e) => weightedOf(e) !== undefined)) {
    const arrangements = entries.map(
      (e) => weightedOf(e) as { from: unknown[]; weights: number[] },
    );
    let picked: number | undefined;
    col.choice(
      {
        id: `${promptIdBase}:arrangement`,
        origin,
        kind: 'generic',
        label: 'Ability bonus arrangement',
        count: 1,
        options: arrangements.map((a, i) => ({
          id: String(i),
          label: a.weights.map((w) => `+${w}`).join(' / '),
        })),
      },
      (selected) => {
        const idx = Number.parseInt(selected[0] ?? '', 10);
        if (!Number.isNaN(idx) && idx >= 0 && idx < entries.length) picked = idx;
      },
    );
    if (picked === undefined) return; // arrangement not chosen yet
    const pickedEntry = entries[picked];
    entries = pickedEntry !== undefined ? [pickedEntry] : [];
    chooseIdx = picked; // keep follow-up prompt ids distinct per arrangement
  }

  for (const entry of entries) {
    // A score this block raises can go past 20, up to `max` (an Epic Boon's 30).
    const max = typeof entry.max === 'number' ? { max: entry.max } : {};
    for (const [key, value] of Object.entries(entry)) {
      if (key === 'choose') {
        const c = (value ?? {}) as {
          from?: unknown[];
          count?: number;
          amount?: number;
          weighted?: { from?: unknown[]; weights?: number[] };
        };
        if (c.weighted !== undefined) {
          const weights = Array.isArray(c.weighted.weights) ? c.weighted.weights : [1];
          const from = (c.weighted.from ?? ABILITIES) as unknown[];
          const id = `${promptIdBase}:w${chooseIdx++}`;
          col.choice(
            {
              id,
              origin,
              kind: 'abilityWeighted',
              label: `Ability bonuses (${weights.map((w) => `+${w}`).join(', ')})`,
              count: weights.length,
              weights,
              raise: { amounts: weights, ...max },
              options: from.map((a) => ({ id: String(a), label: String(a).toUpperCase() })),
            },
            (selected) => {
              selected.forEach((abil, i) => {
                const amount = weights[i];
                if (amount !== undefined && (ABILITIES as string[]).includes(abil)) {
                  col.add({
                    kind: 'abilityBonus',
                    ability: abil as Ability,
                    amount,
                    ...max,
                    origin,
                  });
                }
              });
            },
          );
        } else {
          const amount = c.amount ?? 1;
          const from = (c.from ?? ABILITIES) as unknown[];
          const id = `${promptIdBase}:c${chooseIdx++}`;
          col.choice(
            {
              id,
              origin,
              kind: 'ability',
              label: `+${amount} to ${c.count ?? 1} ability score${(c.count ?? 1) > 1 ? 's' : ''}`,
              count: c.count ?? 1,
              raise: { amounts: Array.from({ length: c.count ?? 1 }, () => amount), ...max },
              options: from.map((a) => ({ id: String(a), label: String(a).toUpperCase() })),
            },
            (selected) => {
              for (const abil of selected) {
                if ((ABILITIES as string[]).includes(abil)) {
                  col.add({
                    kind: 'abilityBonus',
                    ability: abil as Ability,
                    amount,
                    ...max,
                    origin,
                  });
                }
              }
            },
          );
        }
      } else if ((ABILITIES as string[]).includes(key) && typeof value === 'number') {
        col.add({ kind: 'abilityBonus', ability: key as Ability, amount: value, ...max, origin });
      }
    }
  }
}

const DAMAGE_LIST_LABEL = {
  resist: 'Damage resistance',
  immune: 'Damage immunity',
  vulnerable: 'Damage vulnerability',
} as const;

/**
 * `resist: ['fire', { choose: { from: [...] } }]` and the same shape under
 * `immune` and `vulnerable`.
 */
export function readDamageList(
  col: Collector,
  kind: keyof typeof DAMAGE_LIST_LABEL,
  raw: unknown,
  origin: EffectOrigin,
  promptIdBase: string,
): void {
  if (!Array.isArray(raw)) return;
  let chooseIdx = 0;
  for (const entry of raw) {
    if (typeof entry === 'string') {
      col.add({ kind, damageType: entry, origin });
    } else if (typeof entry === 'object' && entry !== null && 'choose' in entry) {
      const c = ((entry as { choose?: unknown }).choose ?? {}) as {
        from?: unknown[];
        count?: number;
      };
      const from = (c.from ?? []).map(String);
      const id = `${promptIdBase}:r${chooseIdx++}`;
      col.choice(
        {
          id,
          origin,
          kind: 'generic',
          label: DAMAGE_LIST_LABEL[kind],
          count: c.count ?? 1,
          options: from.map((f) => ({ id: f, label: titleCase(f) })),
        },
        (selected) => {
          for (const s of selected) col.add({ kind, damageType: s, origin });
        },
      );
    }
  }
}

/**
 * A species' or feat's damage resistances, immunities and vulnerabilities and
 * the conditions it cannot have. Condition lists hold plain names only.
 */
export function readDefenses(
  col: Collector,
  e: DataEntity,
  origin: EffectOrigin,
  idBase: string,
): void {
  readDamageList(col, 'resist', e.resist, origin, `${idBase}:resist`);
  readDamageList(col, 'immune', e.immune, origin, `${idBase}:immune`);
  readDamageList(col, 'vulnerable', e.vulnerable, origin, `${idBase}:vulnerable`);
  if (!Array.isArray(e.conditionImmune)) return;
  for (const condition of e.conditionImmune) {
    if (typeof condition === 'string') col.add({ kind: 'conditionImmune', condition, origin });
  }
}
