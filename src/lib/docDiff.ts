/**
 * What differs between two versions of a character, as short human lines
 * (UX-005). History restore previews these before applying a snapshot, and the
 * session uses their kinds to decide which rapid edits belong to one entry.
 *
 * Lines read "from → to", neutral about direction, so the same helper serves a
 * restore preview (current → snapshot) and an undo (now → before).
 */
import { characterSourceList, characterSourceSwitches, sourceName } from '@/data5e/sourceNames';
import type { TableRuleChoices, TableRuleId } from '@/engine/castGuidance';
import { addedSpellsOf } from '@/engine/effects/addedSpells';
import {
  ABILITIES,
  type ActiveEffect,
  type CampaignLogEntry,
  type CharacterBio,
  type CharacterDoc,
  type EntityRef,
  type InventoryContainer,
  type KeptEffect,
  type PlayState,
} from '@/engine/types';

export type ChangeKind =
  | 'name'
  | 'campaign'
  | 'pinned'
  | 'rules'
  | 'sources'
  | 'dataTag'
  | 'class'
  | 'species'
  | 'background'
  | 'hpRule'
  | 'diceRule'
  | 'tableRule'
  | 'variantRule'
  | 'feats'
  | 'abilities'
  | 'choices'
  | 'equipment'
  | 'containers'
  | 'spells'
  | 'modifiers'
  | 'overrides'
  | 'notes'
  | 'bio'
  | 'campaignLog'
  | 'hp'
  | 'tempHp'
  | 'conditions'
  | 'effects'
  | 'slots'
  | 'hitDice'
  | 'resources'
  | 'deathSaves'
  | 'concentration'
  | 'inspiration'
  | 'currency'
  | 'xp'
  | 'turn'
  | 'other';

export interface DocChange {
  kind: ChangeKind;
  /** "HP 12 → 20", "Gear: +Shield, −Longsword". */
  line: string;
  /** A change that reshapes the character; never merged with other edits. */
  structural: boolean;
}

/**
 * Which edits count as "the same thing" for merging. Damage with temp HP up
 * moves hp and tempHp, without it only hp, and dropping to 0 can touch death
 * saves or concentration; all of that is one run of taking hits, so they share
 * a family rather than each kind keying its own burst.
 */
const FAMILY: Record<ChangeKind, string | undefined> = {
  name: 'text',
  campaign: 'text',
  notes: 'text',
  bio: 'text',
  pinned: 'pinned',
  campaignLog: 'campaignLog',
  abilities: 'abilities',
  choices: 'choices',
  equipment: 'gear',
  containers: 'gear',
  currency: 'gear',
  spells: 'spells',
  modifiers: 'tuning',
  overrides: 'tuning',
  sources: 'sources',
  hp: 'vitals',
  tempHp: 'vitals',
  deathSaves: 'vitals',
  concentration: 'vitals',
  conditions: 'conditions',
  effects: 'effects',
  slots: 'spend',
  hitDice: 'spend',
  resources: 'spend',
  inspiration: 'inspiration',
  xp: 'xp',
  turn: 'turn',
  // Structural: no family, so they never merge.
  rules: undefined,
  dataTag: undefined,
  class: undefined,
  species: undefined,
  background: undefined,
  hpRule: undefined,
  diceRule: undefined,
  tableRule: undefined,
  variantRule: undefined,
  feats: undefined,
  other: undefined,
};

/** Multiset difference of two display-name lists. */
export function nameDiff(prev: string[], next: string[]): { added: string[]; removed: string[] } {
  const count = (list: string[]): Map<string, number> => {
    const m = new Map<string, number>();
    for (const n of list) m.set(n, (m.get(n) ?? 0) + 1);
    return m;
  };
  const p = count(prev);
  const n = count(next);
  const added: string[] = [];
  const removed: string[] = [];
  for (const [name, c] of n) for (let i = 0; i < c - (p.get(name) ?? 0); i++) added.push(name);
  for (const [name, c] of p) for (let i = 0; i < c - (n.get(name) ?? 0); i++) removed.push(name);
  return { added, removed };
}

/** "Bless +2 more" style summary for a list of changed names. */
export function firstWithMore(names: string[]): string {
  const first = names[0] ?? '';
  return names.length > 1 ? `${first} +${names.length - 1} more` : first;
}

export function spellNames(doc: CharacterDoc): { known: string[]; prepared: string[] } {
  const known: string[] = [];
  const prepared: string[] = [];
  for (const block of Object.values(doc.spellcasting)) {
    for (const s of block.known) known.push(s.name);
    for (const s of block.prepared) prepared.push(s.name);
  }
  return { known, prepared };
}

/** 'relentless-endurance' -> 'relentless endurance'. Resource keys are kebab-case. */
export function humanKey(key: string): string {
  return key.replace(/-/g, ' ');
}

/**
 * Bookkeeping that says nothing about the character itself. `revision` is the
 * stored row's write token (see `CharacterRow` in src/db/db.ts). The
 * repository strips it from every read, but a history row, journal entry or
 * export written by an older build can still carry it.
 */
const IGNORED_TOP = [
  'id',
  'createdAt',
  'updatedAt',
  'schemaVersion',
  'homebrewDeps',
  'revision',
] as const;

function sortedJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v !== null && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : v,
  );
}

/**
 * A comparison key for a document's content. Key order, the bookkeeping fields,
 * and zero-valued entries the sheet treats as absent are ignored: the session's
 * copy keeps the `updatedAt` it loaded while the stored row gets a fresh stamp,
 * and ticking a resource pip then unticking it leaves `{used: 0}` where there
 * was no entry, so raw JSON calls two identical characters different.
 *
 * `hpInitialized` stays in: it decides whether current HP keeps following the
 * maximum, so a snapshot that differs there is not the same character.
 *
 * The save journal hashes this to recognise the stored row a snapshot was
 * built on (see `contentHash` in src/stores/saveJournal.ts). Hashes written by
 * the previous app are compared by the next one, so changing what this key
 * includes makes an edit cut off by the update reload drop instead of replay.
 */
export function contentKey(doc: CharacterDoc, revision?: string): string {
  const clone: Record<string, unknown> = { ...doc };
  for (const k of IGNORED_TOP) delete clone[k];
  // The key a build from before `revision` was ignored computed for a row
  // that held one; only the journal asks for it (see `contentHash`).
  if (revision !== undefined) clone.revision = revision;
  const p = doc.play;
  const slots = [...p.slotsSpent];
  while (slots.length > 0 && slots[slots.length - 1] === 0) slots.pop();
  clone.play = {
    ...p,
    slotsSpent: slots,
    hitDiceSpent: Object.fromEntries(Object.entries(p.hitDiceSpent).filter(([, n]) => n !== 0)),
    resources: p.resources
      .filter((r) => r.used !== 0)
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)),
    conditions: p.conditions
      .map((c) => ({ id: c.id, level: c.level ?? 0 }))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    // Older documents predate the turn tracker; absent means nothing used, and
    // no extra box used reads as none listed.
    turn: turnKey(p.turn),
    // Absent on older documents, which are left exactly as saved: settled.
    hpInitialized: p.hpInitialized !== false,
  };
  // None in play reads as absent, so a document from before effects keeps its key.
  if (effectsInPlay(doc).length === 0) delete (clone.play as Record<string, unknown>).activeEffects;
  // None kept reads as absent too.
  if (keptOf(doc).length === 0) delete clone.keptEffects;
  // No spells added reads as absent, as a character from before them.
  if (addedSpellsOf(doc).length === 0) delete clone.addedSpells;
  // Optional class features off reads as absent, as a character from before them.
  if (doc.optionalClassFeatures !== true) delete clone.optionalClassFeatures;
  // No HP rule of its own keys as "average", as it always has, so the save
  // journal still knows rows from before; one chosen keys apart, an average
  // too, since the app's rule may say otherwise.
  clone.hpMethod =
    doc.hpMethod === undefined
      ? 'average'
      : doc.hpMethod === 'average'
        ? 'own average'
        : doc.hpMethod;
  // No rules of its own reads as absent, as a character from before them.
  // Only an empty set, as taking back the last own rule leaves none; an
  // unreadable value (null from an import) hashes as it is, never throws.
  if (
    doc.tableRules === undefined ||
    (typeof doc.tableRules === 'object' &&
      doc.tableRules !== null &&
      Object.keys(doc.tableRules).length === 0)
  ) {
    delete clone.tableRules;
  }
  // Unpinned, blank campaign, empty containers/log, and blank bio all read as
  // absent so equivalent docs match and older documents keep their exact key.
  if (doc.pinned !== true) delete clone.pinned;
  if (
    doc.campaign === undefined ||
    (typeof doc.campaign === 'string' && doc.campaign.trim() === '')
  ) {
    delete clone.campaign;
  }
  if (
    doc.containers === undefined ||
    (Array.isArray(doc.containers) && doc.containers.length === 0)
  ) {
    delete clone.containers;
  }
  if (
    doc.campaignLog === undefined ||
    (Array.isArray(doc.campaignLog) && doc.campaignLog.length === 0)
  ) {
    delete clone.campaignLog;
  }
  if (doc.bio === undefined) {
    delete clone.bio;
  } else if (typeof doc.bio === 'object' && doc.bio !== null && !Array.isArray(doc.bio)) {
    const kept = Object.entries(doc.bio as Record<string, unknown>).filter(
      ([, v]) => v !== undefined && !(typeof v === 'string' && v.trim() === ''),
    );
    if (kept.length === 0) delete clone.bio;
    else clone.bio = Object.fromEntries(kept);
  }
  return sortedJson(clone);
}

/** The turn as the key reads it: an empty `extra` is none, in any order. */
function turnKey(turn: PlayState['turn']) {
  const { extra, ...slices } = turn ?? { action: false, bonus: false, reaction: false };
  return extra === undefined || extra.length === 0
    ? slices
    : { ...slices, extra: [...extra].sort() };
}

export function sameContent(a: CharacterDoc, b: CharacterDoc): boolean {
  return contentKey(a) === contentKey(b);
}

function same(a: unknown, b: unknown): boolean {
  return sortedJson(a) === sortedJson(b);
}

function refName(ref: EntityRef | undefined): string {
  return ref?.name ?? 'none';
}

/** The effects in play, none when absent; a stored entry with no name reads as "effect". */
export function effectsInPlay(doc: CharacterDoc): ActiveEffect[] {
  const list: unknown = doc.play.activeEffects;
  // An imported document is only checked when derived, so take what is an object.
  return Array.isArray(list)
    ? list.filter((e): e is ActiveEffect => e !== null && typeof e === 'object')
    : [];
}

const effectName = (e: ActiveEffect) => (typeof e.name === 'string' ? e.name : 'effect');

/** The effects described and kept, none when absent; taken as stored, as effects in play are. */
function keptOf(doc: CharacterDoc): KeptEffect[] {
  const list: unknown = doc.keptEffects;
  return Array.isArray(list)
    ? list.filter((e): e is KeptEffect => e !== null && typeof e === 'object')
    : [];
}

/**
 * What changed among the effects kept for next time, by name, since keeping
 * one again under its name replaces it: kept, forgotten, and kept again.
 */
export function keptChanges(
  from: CharacterDoc,
  to: CharacterDoc,
): { kept: string[]; forgot: string[]; again: string[] } {
  const byName = (doc: CharacterDoc) =>
    new Map(keptOf(doc).map((k) => [effectName(k as ActiveEffect).toLowerCase(), k]));
  const was = byName(from);
  const now = byName(to);
  const out = { kept: [] as string[], forgot: [] as string[], again: [] as string[] };
  for (const [key, k] of now) {
    const before = was.get(key);
    if (before === undefined) out.kept.push(effectName(k as ActiveEffect));
    else if (!same(before, k)) out.again.push(effectName(k as ActiveEffect));
  }
  for (const [key, k] of was) if (!now.has(key)) out.forgot.push(effectName(k as ActiveEffect));
  return out;
}

/**
 * What changed among the effects in play, by id: added and ended by name, then
 * one switched off or on, or edited in place.
 */
export function effectChanges(
  from: CharacterDoc,
  to: CharacterDoc,
): { added: string[]; ended: string[]; toggled: string[]; edited: string[] } {
  const was = new Map(effectsInPlay(from).map((e) => [e.id, e]));
  const now = new Map(effectsInPlay(to).map((e) => [e.id, e]));
  const out = {
    added: [] as string[],
    ended: [] as string[],
    toggled: [] as string[],
    edited: [] as string[],
  };
  for (const [id, e] of now) {
    const before = was.get(id);
    if (before === undefined) out.added.push(effectName(e));
    else if ((before.off === true) !== (e.off === true))
      out.toggled.push(`${effectName(e)} ${e.off === true ? 'off' : 'on'}`);
    else if (!same(before, e)) out.edited.push(effectName(e));
  }
  for (const [id, e] of was) if (!now.has(id)) out.ended.push(effectName(e));
  return out;
}

/** Each table rule's name, as history and the rule screens say it. */
export const RULE_NAMES: Readonly<Record<TableRuleId, string>> = {
  critDamage: 'Critical hits',
  restLength: 'Rest length',
  hpEachLevel: 'HP each level',
  hpOnLongRest: 'HP on a long rest',
  flanking: 'Flanking',
  oneUseDice: 'One-use dice',
  armorTraining: 'Armor training',
};

/** Each value of each table rule in a few words, lower case. */
export const RULE_WORDS: {
  readonly [K in TableRuleId]: Readonly<Record<TableRuleChoices[K], string>>;
} = {
  critDamage: {
    doubleDice: 'double the dice',
    maxPlusRoll: 'max the dice, then roll',
    doubleTotal: 'double the total',
  },
  restLength: { standard: 'standard', gritty: 'gritty', heroic: 'heroic' },
  hpEachLevel: {
    average: 'the fixed amount',
    rolled: 'rolled',
    max: 'the maximum',
    rolledAtLeastAverage: 'rolled, at least the fixed amount',
  },
  hpOnLongRest: { all: 'all of it', half: 'half the maximum', hitDice: 'none, hit dice heal' },
  flanking: { off: 'off', advantage: 'advantage', plusTwo: '+2 to hit' },
  oneUseDice: { after: 'after the roll', before: 'before the roll' },
  armorTraining: { applied: 'untrained armor has a cost', off: 'wear any armor freely' },
};

/** A character's own choice of a rule in words, or that the app's holds (absent). */
export function ruleWords(id: TableRuleId, value: unknown): string {
  if (value === undefined) return 'as in Settings';
  const words: Readonly<Record<string, string>> = RULE_WORDS[id];
  return typeof value === 'string' && Object.hasOwn(words, value)
    ? (words[value] as string)
    : String(value);
}

/** When a character's one-use dice are offered, in words: its own rule, or the app's. */
export function diceRuleWords(rule: CharacterDoc['oneUseDice']): string {
  return ruleWords('oneUseDice', rule);
}

/** A character's own rules, as stored: HP each level and one-use dice have fields of their own. */
function ownRules(doc: CharacterDoc): Partial<Record<TableRuleId, unknown>> {
  const rules: Record<string, unknown> =
    typeof doc.tableRules === 'object' && doc.tableRules !== null ? { ...doc.tableRules } : {};
  rules.hpEachLevel = doc.hpMethod;
  rules.oneUseDice = doc.oneUseDice;
  return rules;
}

/** Each of the character's own rules that changed: its name and its new words. */
export function ownRuleChanges(
  from: CharacterDoc,
  to: CharacterDoc,
): Array<{ id: TableRuleId; from: string; to: string }> {
  const a = ownRules(from);
  const b = ownRules(to);
  return (Object.keys(RULE_NAMES) as TableRuleId[])
    .filter((id) => a[id] !== b[id])
    .map((id) => ({ id, from: ruleWords(id, a[id]), to: ruleWords(id, b[id]) }));
}

/** Whether a character uses optional class features, in words. Absent is off. */
export function variantRuleWords(doc: CharacterDoc): 'on' | 'off' {
  return doc.optionalClassFeatures === true ? 'on' : 'off';
}

/** "+Shield, +Rope, −Longsword", at most three names then a count. */
function signedNames(added: string[], removed: string[]): string {
  const all = [...added.map((n) => `+${n}`), ...removed.map((n) => `−${n}`)];
  return all.length > 3 ? `${all.slice(0, 3).join(', ')} +${all.length - 3} more` : all.join(', ');
}

/**
 * The character's own book list. An empty list means no restriction, so going
 * to or from one is a change of kind, not a diff of names: turning a list on
 * writes every allowed book at once, and "+PHB +81 more" says nothing useful.
 */
function sourcesLine(from: unknown, to: unknown): string {
  // Read the way the pickers read it, so junk entries count for nothing and
  // a respelling ("phb" to "PHB") is not reported as a swap.
  const prev = characterSourceList(from);
  const next = characterSourceList(to);
  if (prev.length === 0 && next.length > 0)
    return `Sources: limited to ${next.length} book${next.length === 1 ? '' : 's'}`;
  if (prev.length > 0 && next.length === 0) return 'Sources: book restriction removed';
  const { added, removed } = nameDiff(prev, next);
  return added.length > 0 || removed.length > 0
    ? `Sources: ${signedNames(added, removed)}`
    : 'Source order';
}

/** How a character's switches set one source, as its pickers read them (off wins). */
function switchState(raw: unknown): (source: string) => 'on' | 'off' | 'as this device' {
  const { on, off } = characterSourceSwitches(raw);
  return (s) => (off.includes(s) ? 'off' : on.includes(s) ? 'on' : 'as this device');
}

/**
 * The character's collection switches (ADR-002, D3): each source whose state
 * moved, named as the Content row names it ("Collections: Changes to the
 * books off"). Read as the pickers read them, so junk or a respelling the
 * reader canonicalizes is no change; `undefined` when nothing moved.
 */
export function switchesLine(from: unknown, to: unknown): string | undefined {
  const before = switchState(from);
  const after = switchState(to);
  const a = characterSourceSwitches(from);
  const b = characterSourceSwitches(to);
  const moved = [...new Set([...a.on, ...a.off, ...b.on, ...b.off])]
    .filter((s) => before(s) !== after(s))
    .map((s) => `${sourceName(s)} ${after(s)}`);
  if (moved.length === 0) return undefined;
  const shown =
    moved.length > 3
      ? `${moved.slice(0, 3).join(', ')} +${moved.length - 3} more`
      : moved.join(', ');
  return `Collections: ${shown}`;
}

function refChange(
  out: DocChange[],
  kind: ChangeKind,
  title: string,
  from: EntityRef | undefined,
  to: EntityRef | undefined,
): void {
  if (from?.name === to?.name && from?.source === to?.source) return;
  const show = (r: EntityRef | undefined) =>
    r !== undefined && from?.name === to?.name ? `${r.name} (${r.source})` : refName(r);
  out.push({ kind, line: `${title}: ${show(from)} → ${show(to)}`, structural: true });
}

function classChanges(out: DocChange[], from: CharacterDoc, to: CharacterDoc): void {
  const before = out.length;
  const uid = (c: CharacterDoc['classes'][number]) => `${c.ref.name}|${c.ref.source}`;
  const prev = new Map(from.classes.map((c) => [uid(c), c]));
  const push = (line: string) => out.push({ kind: 'class', line, structural: true });
  for (const c of to.classes) {
    const p = prev.get(uid(c));
    prev.delete(uid(c));
    if (p === undefined) {
      push(`Adds ${c.ref.name} ${c.levels}`);
      continue;
    }
    if (p.levels !== c.levels) push(`${c.ref.name} ${p.levels} → ${c.levels}`);
    if (p.subclass?.name !== c.subclass?.name)
      push(`${c.ref.name} subclass: ${refName(p.subclass)} → ${refName(c.subclass)}`);
    else if (p.levels === c.levels && !same(p.hp, c.hp)) push(`${c.ref.name} hit points per level`);
  }
  for (const p of prev.values()) push(`Removes ${p.ref.name} ${p.levels}`);
  // Same classes, same levels, something else moved (order: which one is primary).
  if (out.length === before && !same(from.classes, to.classes)) push('Class details');
}

/** The character's campaign tag, or '' when absent or blank. */
export function campaignText(doc: CharacterDoc): string {
  return typeof doc.campaign === 'string' && doc.campaign.trim() !== '' ? doc.campaign : '';
}

const BIO_FIELDS: ReadonlyArray<{ key: keyof CharacterBio; label: string }> = [
  { key: 'appearance', label: 'Appearance' },
  { key: 'personality', label: 'Personality traits' },
  { key: 'ideals', label: 'Ideals' },
  { key: 'bonds', label: 'Bonds' },
  { key: 'flaws', label: 'Flaws' },
  { key: 'backstory', label: 'Backstory' },
];
const BIO_KEY_SET = new Set<string>(BIO_FIELDS.map((f) => f.key));

function normalizedBio(raw: unknown): Record<string, string> {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string' && v.trim() !== '') out[k] = v;
  }
  return out;
}

/** Which roleplay bio fields changed between `from` and `to`. */
export function bioFieldChanges(
  from: CharacterDoc,
  to: CharacterDoc,
): { fields: Array<{ label: string; cleared: boolean }>; other: boolean } {
  const a = normalizedBio(from.bio);
  const b = normalizedBio(to.bio);
  const fields: Array<{ label: string; cleared: boolean }> = [];
  for (const { key, label } of BIO_FIELDS) {
    const prev = a[key] ?? '';
    const next = b[key] ?? '';
    if (prev !== next) fields.push({ label, cleared: next === '' });
  }
  const extraKeys = new Set(
    [...Object.keys(a), ...Object.keys(b)].filter((k) => !BIO_KEY_SET.has(k)),
  );
  const other = [...extraKeys].some((k) => a[k] !== b[k]);
  return { fields, other };
}

function containersOf(doc: CharacterDoc): InventoryContainer[] {
  const list: unknown = doc.containers;
  return Array.isArray(list)
    ? list.filter((c): c is InventoryContainer => c !== null && typeof c === 'object')
    : [];
}

const containerName = (c: InventoryContainer) =>
  typeof c.name === 'string' && c.name.trim() !== '' ? c.name.trim() : 'container';

/** Added, removed, renamed, weightless-toggled, or reordered containers. */
export function containerChanges(
  from: CharacterDoc,
  to: CharacterDoc,
): {
  added: string[];
  removed: string[];
  renamed: Array<{ from: string; to: string }>;
  toggled: Array<{ name: string; weightless: boolean }>;
  other: string[];
  reordered: boolean;
} {
  const prevList = containersOf(from);
  const nextList = containersOf(to);
  const prev = new Map(prevList.map((c) => [c.id, c]));
  const next = new Map(nextList.map((c) => [c.id, c]));
  const added: string[] = [];
  const removed: string[] = [];
  const renamed: Array<{ from: string; to: string }> = [];
  const toggled: Array<{ name: string; weightless: boolean }> = [];
  const other: string[] = [];
  for (const c of nextList) {
    const before = prev.get(c.id);
    if (before === undefined) {
      added.push(containerName(c));
      continue;
    }
    if (same(before, c)) continue;
    const prevName = containerName(before);
    const nextName = containerName(c);
    const didRename = before.name !== c.name;
    const didToggle = (before.weightless === true) !== (c.weightless === true);
    if (didRename) renamed.push({ from: prevName, to: nextName });
    if (didToggle) toggled.push({ name: nextName, weightless: c.weightless === true });
    if (!didRename && !didToggle) other.push(nextName);
  }
  for (const c of prevList) {
    if (!next.has(c.id)) removed.push(containerName(c));
  }
  const reordered =
    added.length === 0 &&
    removed.length === 0 &&
    renamed.length === 0 &&
    toggled.length === 0 &&
    other.length === 0 &&
    !same(prevList, nextList);
  return { added, removed, renamed, toggled, other, reordered };
}

function containerNames(doc: CharacterDoc): Map<string, string> {
  const map = new Map<string, string>();
  for (const c of containersOf(doc)) {
    if (typeof c.id === 'string' && typeof c.name === 'string' && c.name.trim() !== '') {
      map.set(c.id, c.name);
    }
  }
  return map;
}

function locationLabel(
  location: string | undefined,
  primary: ReadonlyMap<string, string>,
  fallback: ReadonlyMap<string, string>,
): string {
  if (location === undefined) return 'Backpack';
  if (location === 'stored') return 'Stored';
  return primary.get(location) ?? fallback.get(location) ?? location;
}

function emitContainerChanges(out: DocChange[], from: CharacterDoc, to: CharacterDoc): void {
  const c = containerChanges(from, to);
  const push = (line: string) => out.push({ kind: 'containers', line, structural: false });
  for (const name of c.added) push(`Added container "${name}"`);
  for (const name of c.removed) push(`Removed container "${name}"`);
  for (const r of c.renamed) push(`Container renamed: "${r.from}" → "${r.to}"`);
  for (const t of c.toggled)
    push(
      `Container "${t.name}": ${t.weightless ? 'carried → weightless' : 'weightless → carried'}`,
    );
  for (const name of c.other) push(`Container "${name}" details`);
  if (c.reordered) push('Container order');
}

function campaignLogOf(doc: CharacterDoc): CampaignLogEntry[] {
  const list: unknown = doc.campaignLog;
  return Array.isArray(list)
    ? list.filter((e): e is CampaignLogEntry => e !== null && typeof e === 'object')
    : [];
}

const logTitle = (e: CampaignLogEntry) =>
  typeof e.title === 'string' && e.title.trim() !== '' ? e.title.trim() : 'untitled';

/** Added, removed, updated, or reordered campaign log entries. */
export function campaignLogChanges(
  from: CharacterDoc,
  to: CharacterDoc,
): { added: string[]; removed: string[]; updated: string[]; reordered: boolean } {
  const prevList = campaignLogOf(from);
  const nextList = campaignLogOf(to);
  const prev = new Map(prevList.map((e) => [e.id, e]));
  const next = new Map(nextList.map((e) => [e.id, e]));
  const added: string[] = [];
  const removed: string[] = [];
  const updated: string[] = [];
  for (const e of nextList) {
    const before = prev.get(e.id);
    if (before === undefined) added.push(logTitle(e));
    else if (!same(before, e)) updated.push(logTitle(e));
  }
  for (const e of prevList) {
    if (!next.has(e.id)) removed.push(logTitle(e));
  }
  const reordered =
    added.length === 0 && removed.length === 0 && updated.length === 0 && !same(prevList, nextList);
  return { added, removed, updated, reordered };
}

function emitCampaignLogChanges(out: DocChange[], from: CharacterDoc, to: CharacterDoc): void {
  const log = campaignLogChanges(from, to);
  const push = (line: string) => out.push({ kind: 'campaignLog', line, structural: false });
  for (const title of log.added) push(`Added log entry "${title}"`);
  for (const title of log.removed) push(`Removed log entry "${title}"`);
  for (const title of log.updated) push(`Updated log entry "${title}"`);
  if (log.reordered) push('Campaign log order');
}

function equipmentChanges(out: DocChange[], from: CharacterDoc, to: CharacterDoc): void {
  if (same(from.equipment, to.equipment)) return;
  const before = out.length;
  const nameOf = (e: CharacterDoc['equipment'][number]) => e.ref?.name ?? e.custom?.name ?? 'item';
  const fromContainers = containerNames(from);
  const toContainers = containerNames(to);
  const prev = new Map(from.equipment.map((e) => [e.id, e]));
  const added: string[] = [];
  const details: string[] = [];
  for (const e of to.equipment) {
    const p = prev.get(e.id);
    prev.delete(e.id);
    if (p === undefined) {
      added.push(nameOf(e));
      continue;
    }
    if (same(p, e)) continue;
    const name = nameOf(e);
    if (p.qty !== e.qty) details.push(`${name} ×${p.qty} → ×${e.qty}`);
    if (p.equipped !== e.equipped)
      details.push(`${name} ${e.equipped ? 'equipped' : 'unequipped'}`);
    if (p.attuned !== e.attuned) details.push(`${name} ${e.attuned ? 'attuned' : 'unattuned'}`);
    if (p.location !== e.location)
      details.push(
        `${name} location: ${locationLabel(p.location, fromContainers, toContainers)} → ${locationLabel(e.location, toContainers, fromContainers)}`,
      );
    if (
      p.qty === e.qty &&
      p.equipped === e.equipped &&
      p.attuned === e.attuned &&
      p.location === e.location
    )
      details.push(`${name} details`);
  }
  const removed = [...prev.values()].map(nameOf);
  if (added.length > 0 || removed.length > 0)
    out.push({
      kind: 'equipment',
      line: `Gear: ${signedNames(added, removed)}`,
      structural: false,
    });
  for (const line of details) out.push({ kind: 'equipment', line, structural: false });
  // Only the order moved.
  if (out.length === before) out.push({ kind: 'equipment', line: 'Gear order', structural: false });
}

function spellChanges(out: DocChange[], from: CharacterDoc, to: CharacterDoc): void {
  if (same(from.spellcasting, to.spellcasting)) return;
  const before = out.length;
  const p = spellNames(from);
  const n = spellNames(to);
  const prep = nameDiff(p.prepared, n.prepared);
  if (prep.added.length > 0 || prep.removed.length > 0)
    out.push({
      kind: 'spells',
      line: `Prepared: ${signedNames(prep.added, prep.removed)}`,
      structural: false,
    });
  const known = nameDiff(p.known, n.known);
  if (known.added.length > 0 || known.removed.length > 0)
    out.push({
      kind: 'spells',
      line: `Known: ${signedNames(known.added, known.removed)}`,
      structural: false,
    });
  if (out.length === before) out.push({ kind: 'spells', line: 'Spell details', structural: false });
}

/** The names of the spells added outside the build, before and after. */
export function addedSpellNames(
  from: CharacterDoc,
  to: CharacterDoc,
): { added: string[]; removed: string[] } {
  const names = (doc: CharacterDoc) => addedSpellsOf(doc).map((a) => a.spell.name);
  return nameDiff(names(from), names(to));
}

function addedSpellChanges(out: DocChange[], from: CharacterDoc, to: CharacterDoc): void {
  if (same(addedSpellsOf(from), addedSpellsOf(to))) return;
  const { added, removed } = addedSpellNames(from, to);
  out.push({
    kind: 'spells',
    line:
      added.length > 0 || removed.length > 0
        ? `Added spells: ${signedNames(added, removed)}`
        : 'Added spell details',
    structural: false,
  });
}

function abilityChanges(out: DocChange[], from: CharacterDoc, to: CharacterDoc): void {
  if (same(from.abilities, to.abilities)) return;
  const push = (line: string) => out.push({ kind: 'abilities', line, structural: false });
  if (from.abilities.method !== to.abilities.method)
    push(`Ability method: ${from.abilities.method} → ${to.abilities.method}`);
  for (const a of ABILITIES) {
    const was = from.abilities.base[a];
    const now = to.abilities.base[a];
    if (was !== now) push(`${a.toUpperCase()} ${was} → ${now}`);
  }
}

function playChanges(out: DocChange[], from: CharacterDoc, to: CharacterDoc): void {
  const p = from.play;
  const n = to.play;
  const push = (kind: ChangeKind, line: string) => out.push({ kind, line, structural: false });

  if (p.currentHp !== n.currentHp) push('hp', `HP ${p.currentHp} → ${n.currentHp}`);
  if (p.tempHp !== n.tempHp) push('tempHp', `Temp HP ${p.tempHp} → ${n.tempHp}`);

  const ids = (doc: CharacterDoc) => doc.play.conditions.map((c) => c.id);
  const cond = nameDiff(ids(from), ids(to));
  if (cond.added.length > 0 || cond.removed.length > 0)
    push('conditions', `Conditions: ${signedNames(cond.added, cond.removed)}`);
  const prevLevel = new Map(p.conditions.map((c) => [c.id, c.level]));
  for (const c of n.conditions) {
    const was = prevLevel.get(c.id) ?? 0;
    if (prevLevel.has(c.id) && was !== (c.level ?? 0))
      push('conditions', `${c.id} ${was} → ${c.level ?? 0}`);
  }
  const prevIgnored = new Map(p.conditions.map((c) => [c.id, c.ignored === true]));
  for (const c of n.conditions) {
    const was = prevIgnored.get(c.id);
    if (was !== undefined && was !== (c.ignored === true))
      push('conditions', `${c.id} effects ${c.ignored === true ? 'off' : 'on'}`);
  }

  const fx = effectChanges(from, to);
  if (fx.added.length > 0 || fx.ended.length > 0)
    push('effects', `Effects: ${signedNames(fx.added, fx.ended)}`);
  for (const line of fx.toggled) push('effects', line);
  for (const name of fx.edited) push('effects', `${name} edited`);
  const kept = keptChanges(from, to);
  if (kept.kept.length > 0 || kept.forgot.length > 0)
    push('effects', `Kept: ${signedNames(kept.kept, kept.forgot)}`);
  for (const name of kept.again) push('effects', `${name} kept again`);

  for (let i = 0; i < Math.max(p.slotsSpent.length, n.slotsSpent.length); i++) {
    const was = p.slotsSpent[i] ?? 0;
    const now = n.slotsSpent[i] ?? 0;
    if (was !== now) push('slots', `Level ${i + 1} slots spent ${was} → ${now}`);
  }
  if (p.pactSlotsSpent !== n.pactSlotsSpent)
    push('slots', `Pact slots spent ${p.pactSlotsSpent} → ${n.pactSlotsSpent}`);
  const wasArcanum = p.arcanumUsed ?? [];
  const nowArcanum = n.arcanumUsed ?? [];
  for (const level of [...new Set([...wasArcanum, ...nowArcanum])].sort((a, b) => a - b)) {
    if (wasArcanum.includes(level) !== nowArcanum.includes(level))
      push('slots', `Level ${level} arcanum ${nowArcanum.includes(level) ? 'used' : 'regained'}`);
  }

  for (const die of new Set([...Object.keys(p.hitDiceSpent), ...Object.keys(n.hitDiceSpent)])) {
    const was = p.hitDiceSpent[die] ?? 0;
    const now = n.hitDiceSpent[die] ?? 0;
    if (was !== now) push('hitDice', `Hit dice (${die}) spent ${was} → ${now}`);
  }

  const used = (doc: CharacterDoc) => new Map(doc.play.resources.map((r) => [r.key, r.used]));
  const pr = used(from);
  const nr = used(to);
  for (const key of new Set([...pr.keys(), ...nr.keys()])) {
    const was = pr.get(key) ?? 0;
    const now = nr.get(key) ?? 0;
    if (was !== now) push('resources', `${humanKey(key)} used ${was} → ${now}`);
  }
  // A foretelling pool's numbers (Portent): "Portent foretold 17, 4 → 4".
  const toldWas = from.play.foretold ?? {};
  const toldNow = to.play.foretold ?? {};
  for (const key of new Set([...Object.keys(toldWas), ...Object.keys(toldNow)])) {
    const was = (toldWas[key] ?? []).join(', ') || 'none';
    const now = (toldNow[key] ?? []).join(', ') || 'none';
    if (was !== now) push('resources', `${humanKey(key)} foretold ${was} → ${now}`);
  }

  const saves = (d: CharacterDoc['play']['deathSaves']) =>
    d.success === 0 && d.fail === 0
      ? 'none'
      : `${d.success} ${d.success === 1 ? 'success' : 'successes'}, ${d.fail} ${d.fail === 1 ? 'failure' : 'failures'}`;
  if (p.deathSaves.success !== n.deathSaves.success || p.deathSaves.fail !== n.deathSaves.fail)
    push('deathSaves', `Death saves ${saves(p.deathSaves)} → ${saves(n.deathSaves)}`);

  if (p.concentratingOn?.label !== n.concentratingOn?.label)
    push(
      'concentration',
      `Concentrating: ${p.concentratingOn?.label ?? 'none'} → ${n.concentratingOn?.label ?? 'none'}`,
    );

  if (p.inspiration !== n.inspiration)
    push(
      'inspiration',
      `Inspiration ${p.inspiration ? 'yes' : 'no'} → ${n.inspiration ? 'yes' : 'no'}`,
    );

  for (const coin of ['pp', 'gp', 'ep', 'sp', 'cp'] as const) {
    if (p.currency[coin] !== n.currency[coin])
      push('currency', `${coin.toUpperCase()} ${p.currency[coin]} → ${n.currency[coin]}`);
  }
  if (p.xp !== n.xp) push('xp', `XP ${p.xp} → ${n.xp}`);

  const turn = (t: CharacterDoc['play']['turn']) => {
    const spent = (['action', 'bonus', 'reaction'] as const).filter((k) => t?.[k] === true);
    return spent.length === 0 ? 'fresh' : `${spent.join(' + ')} used`;
  };
  if (turn(p.turn) !== turn(n.turn)) push('turn', `Turn: ${turn(p.turn)} → ${turn(n.turn)}`);
}

/** Every difference from `from` to `to`, most identity-shaping first. */
export function diffDocs(from: CharacterDoc, to: CharacterDoc): DocChange[] {
  const out: DocChange[] = [];

  if (from.rulesVersion !== to.rulesVersion)
    out.push({
      kind: 'rules',
      line: `Rules ${from.rulesVersion} → ${to.rulesVersion}`,
      structural: true,
    });
  classChanges(out, from, to);
  refChange(out, 'species', 'Species', from.race, to.race);
  refChange(out, 'species', 'Subrace', from.subrace, to.subrace);
  refChange(out, 'background', 'Background', from.background, to.background);
  for (const c of ownRuleChanges(from, to))
    out.push({
      kind: c.id === 'hpEachLevel' ? 'hpRule' : c.id === 'oneUseDice' ? 'diceRule' : 'tableRule',
      line: `${RULE_NAMES[c.id]}: ${c.from} → ${c.to}`,
      structural: true,
    });
  if (variantRuleWords(from) !== variantRuleWords(to))
    out.push({
      kind: 'variantRule',
      line: `Optional class features: ${variantRuleWords(from)} → ${variantRuleWords(to)}`,
      structural: true,
    });
  if (!same(from.feats, to.feats)) {
    const names = (d: CharacterDoc) => d.feats.map((f) => f.ref.name);
    const { added, removed } = nameDiff(names(from), names(to));
    out.push({
      kind: 'feats',
      line:
        added.length > 0 || removed.length > 0
          ? `Feats: ${signedNames(added, removed)}`
          : 'Feat details',
      structural: true,
    });
  }
  if (from.dataTag !== to.dataTag)
    out.push({
      kind: 'dataTag',
      line: `Data version ${from.dataTag} → ${to.dataTag}`,
      structural: true,
    });

  if (from.name !== to.name)
    out.push({ kind: 'name', line: `Name: "${from.name}" → "${to.name}"`, structural: false });
  const fromCampaign = campaignText(from);
  const toCampaign = campaignText(to);
  if (fromCampaign !== toCampaign) {
    const show = (c: string) => (c === '' ? 'none' : `"${c}"`);
    out.push({
      kind: 'campaign',
      line: `Campaign: ${show(fromCampaign)} → ${show(toCampaign)}`,
      structural: false,
    });
  }
  if ((from.pinned === true) !== (to.pinned === true))
    out.push({
      kind: 'pinned',
      line: `Pinned ${from.pinned === true ? 'yes' : 'no'} → ${to.pinned === true ? 'yes' : 'no'}`,
      structural: false,
    });
  if (!same(from.allowedSources, to.allowedSources)) {
    out.push({
      kind: 'sources',
      line: sourcesLine(from.allowedSources, to.allowedSources),
      structural: false,
    });
  }
  const switches = switchesLine(from.sourceSwitches, to.sourceSwitches);
  if (switches !== undefined) out.push({ kind: 'sources', line: switches, structural: false });
  abilityChanges(out, from, to);
  const keys = new Set([...Object.keys(from.choices), ...Object.keys(to.choices)]);
  const differing = [...keys].filter((k) => !same(from.choices[k], to.choices[k])).length;
  if (differing > 0)
    out.push({
      kind: 'choices',
      line: differing === 1 ? '1 choice differs' : `${differing} choices differ`,
      structural: false,
    });
  equipmentChanges(out, from, to);
  emitContainerChanges(out, from, to);
  spellChanges(out, from, to);
  addedSpellChanges(out, from, to);
  if (!same(from.customEffects, to.customEffects))
    out.push({
      kind: 'modifiers',
      line:
        from.customEffects.length !== to.customEffects.length
          ? `Modifiers ${from.customEffects.length} → ${to.customEffects.length}`
          : 'Modifiers edited',
      structural: false,
    });
  const paths = new Set([...Object.keys(from.overrides), ...Object.keys(to.overrides)]);
  for (const path of [...paths].sort()) {
    const a = from.overrides[path as keyof CharacterDoc['overrides']];
    const b = to.overrides[path as keyof CharacterDoc['overrides']];
    if (same(a, b)) continue;
    out.push({
      kind: 'overrides',
      line:
        a?.value !== b?.value
          ? `${path} override ${a?.value ?? 'none'} → ${b?.value ?? 'none'}`
          : `${path} override note`,
      structural: false,
    });
  }
  if (from.notes !== to.notes) out.push({ kind: 'notes', line: 'Notes edited', structural: false });
  const bioDiff = bioFieldChanges(from, to);
  for (const f of bioDiff.fields)
    out.push({
      kind: 'bio',
      line: f.cleared ? `${f.label} cleared` : `${f.label} edited`,
      structural: false,
    });
  if (bioDiff.other) out.push({ kind: 'bio', line: 'Bio edited', structural: false });
  emitCampaignLogChanges(out, from, to);

  playChanges(out, from, to);

  // Nothing above could name it, but the content still differs: say so rather
  // than report "no differences" for a snapshot that would change something.
  if (out.length === 0 && !sameContent(from, to))
    out.push({ kind: 'other', line: 'Other details differ', structural: true });
  return out;
}

/**
 * Which rapid edits a step can merge with: the sorted families it touched, or
 * undefined when it cannot merge at all (nothing changed, or it reshaped the
 * character).
 */
export function burstKey(changes: DocChange[]): string | undefined {
  if (changes.length === 0) return undefined;
  const families = new Set<string>();
  for (const c of changes) {
    const family = FAMILY[c.kind];
    if (c.structural || family === undefined) return undefined;
    families.add(family);
  }
  return [...families].sort().join('+');
}

/** The first `max` lines, then "…and N more". */
export function summarizeChanges(changes: DocChange[], max = 12): string[] {
  const lines = changes.map((c) => c.line);
  return lines.length > max ? [...lines.slice(0, max), `…and ${lines.length - max} more`] : lines;
}
