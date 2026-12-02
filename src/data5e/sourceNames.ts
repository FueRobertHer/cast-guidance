/**
 * Human-readable names for the game data's source abbreviations.
 *
 * A badge reading "PHB" only helps someone who already reads the data's
 * shorthand, so every surface that shows one can ask here for "Player's
 * Handbook (2014)". This is bibliographic metadata (the titles and categories
 * of published books), not game content, so unlike the compendium it ships
 * with the app: badges have to render before any pack has downloaded, and the
 * app never fetches the files these titles would otherwise come from.
 *
 * Generated from the game data's own source table (its js/parser.js at
 * v2.40.0). A book's group in books.json decides its category, then the
 * parser's adventure set; Unearthed Arcana is "playtest" and anything else is
 * "other". Anything added to the dataset after that falls back to the bare
 * code, which is exactly what the badge showed before this table existed, so a
 * stale table degrades quietly instead of breaking. Regenerate when unknown
 * codes start showing up in the settings source list.
 */

export type SourceGroup =
  | 'core'
  | 'supplement'
  | 'setting'
  | 'adventure'
  | 'partnered'
  | 'playtest'
  | 'other';

/** Broad-to-narrow, which is also the order the settings list uses. */
export const SOURCE_GROUPS: readonly SourceGroup[] = [
  'core',
  'supplement',
  'setting',
  'adventure',
  'partnered',
  'playtest',
  'other',
];

export const SOURCE_GROUP_LABELS: Record<SourceGroup, string> = {
  core: 'Core rulebooks',
  supplement: 'Rules supplements',
  setting: 'Campaign settings',
  adventure: 'Adventures',
  partnered: 'Partnered & third-party',
  playtest: 'Playtest material',
  other: 'Everything else',
};

const SOURCES: Record<string, readonly [name: string, group: SourceGroup]> = {
  // core
  DMG: ["Dungeon Master's Guide (2014)", 'core'],
  MM: ['Monster Manual (2014)', 'core'],
  PHB: ["Player's Handbook (2014)", 'core'],
  XDMG: ["Dungeon Master's Guide (2024)", 'core'],
  XMM: ['Monster Manual (2025)', 'core'],
  XPHB: ["Player's Handbook (2024)", 'core'],

  // supplement
  AATM: ['Adventure Atlas: The Mortuary', 'supplement'],
  ABH: ["Astarion's Book of Hungers", 'supplement'],
  AI: ['Acquisitions Incorporated', 'supplement'],
  AU: ['Arcana Unleashed', 'supplement'],
  AWM: ['Adventure with Muk', 'supplement'],
  BGG: ['Bigby Presents: Glory of the Giants', 'supplement'],
  BMT: ['The Book of Many Things', 'supplement'],
  DMTCRG: ['The Deck of Many Things: Card Reference Guide', 'supplement'],
  DoD: ['Domains of Delight', 'supplement'],
  FTD: ["Fizban's Treasury of Dragons", 'supplement'],
  'HAT-TG': ["Honor Among Thieves: Thieves' Gallery", 'supplement'],
  MaBJoV: ["Minsc and Boo's Journal of Villainy", 'supplement'],
  MCV1SC: ['Monstrous Compendium Volume 1: Spelljammer Creatures', 'supplement'],
  MCV4EC: ['Monstrous Compendium Volume 4: Eldraine Creatures', 'supplement'],
  MGELFT: ["Muk's Guide To Everything He Learned From Tasha", 'supplement'],
  MPMM: ['Mordenkainen Presents: Monsters of the Multiverse', 'supplement'],
  MTF: ["Mordenkainen's Tome of Foes", 'supplement'],
  OGA: ['One Grung Above', 'supplement'],
  // The underscore is how the book is published, not a placeholder.
  PL: ['Project_Lamordia', 'supplement'],
  TCE: ["Tasha's Cauldron of Everything", 'supplement'],
  TD: ['Tarot Deck', 'supplement'],
  VGM: ["Volo's Guide to Monsters", 'supplement'],
  XGE: ["Xanathar's Guide to Everything", 'supplement'],

  // setting
  AAG: ["Astral Adventurer's Guide", 'setting'],
  BAM: ["Boo's Astral Menagerie", 'setting'],
  EFA: ['Eberron: Forge of the Artificer', 'setting'],
  EGW: ["Explorer's Guide to Wildemount", 'setting'],
  ERLW: ['Eberron: Rising from the Last War', 'setting'],
  FRAiF: ['Forgotten Realms: Adventures in Faerûn', 'setting'],
  FRHoF: ['Forgotten Realms: Heroes of Faerûn', 'setting'],
  GGR: ["Guildmasters' Guide to Ravnica", 'setting'],
  LFL: ['Lorwyn: First Light', 'setting'],
  MOT: ['Mythic Odysseys of Theros', 'setting'],
  MPP: ["Morte's Planar Parade", 'setting'],
  NF: ["Netheril's Fall", 'setting'],
  PSA: ['Plane Shift: Amonkhet', 'setting'],
  PSD: ['Plane Shift: Dominaria', 'setting'],
  PSI: ['Plane Shift: Innistrad', 'setting'],
  PSK: ['Plane Shift: Kaladesh', 'setting'],
  PSX: ['Plane Shift: Ixalan', 'setting'],
  PSZ: ['Plane Shift: Zendikar', 'setting'],
  RHW: ['Ravenloft: The Horrors Within', 'setting'],
  SatO: ['Sigil and the Outlands', 'setting'],
  SCAG: ["Sword Coast Adventurer's Guide", 'setting'],
  SCC: ['Strixhaven: A Curriculum of Chaos', 'setting'],
  VRGR: ["Van Richten's Guide to Ravenloft", 'setting'],

  // adventure
  AitFR: ['Adventures in the Forgotten Realms', 'adventure'],
  'AitFR-AVT': ['Adventures in the Forgotten Realms: A Verdant Tomb', 'adventure'],
  'AitFR-DN': ['Adventures in the Forgotten Realms: Deepest Night', 'adventure'],
  'AitFR-FCD': ['Adventures in the Forgotten Realms: From Cyan Depths', 'adventure'],
  'AitFR-ISF': ['Adventures in the Forgotten Realms: In Scarlet Flames', 'adventure'],
  'AitFR-THP': ['Adventures in the Forgotten Realms: The Hidden Page', 'adventure'],
  AUD: ['Arcana Unleashed: Deadfall', 'adventure'],
  AZfyT: ['A Zib for your Thoughts', 'adventure'],
  BGDIA: ["Baldur's Gate: Descent Into Avernus", 'adventure'],
  BQGT: ['Borderlands Quest: Goblin Trouble', 'adventure'],
  CM: ['Candlekeep Mysteries', 'adventure'],
  CoA: ['Chains of Asmodeus', 'adventure'],
  CoS: ['Curse of Strahd', 'adventure'],
  CRCotN: ['Critical Role: Call of the Netherdeep', 'adventure'],
  DC: ['Divine Contention', 'adventure'],
  DD: ['Dangerous Designs', 'adventure'],
  DIP: ['Dragon of Icespire Peak', 'adventure'],
  DitLCoT: ['Descent into the Lost Caverns of Tsojcanth', 'adventure'],
  DoSI: ['Dragons of Stormwreck Isle', 'adventure'],
  DrDe: ['Dragon Delves', 'adventure'],
  'DrDe-ACfaS': ['A Copper for a Song', 'adventure'],
  'DrDe-BD': ["Baker's Doesn't", 'adventure'],
  'DrDe-BtS': ['Before the Storm', 'adventure'],
  'DrDe-DaS': ['Death at Sunset', 'adventure'],
  'DrDe-DotSC': ['Dragons of the Sandstone City', 'adventure'],
  'DrDe-FWtVC': ['For Whom the Void Calls', 'adventure'],
  'DrDe-SD': ['Shivering Death', 'adventure'],
  'DrDe-TDoN': ['The Dragon of Najkir', 'adventure'],
  'DrDe-TFV': ['The Forbidden Vale', 'adventure'],
  'DrDe-TWoO': ['The Will of Orcus', 'adventure'],
  DSotDQ: ['Dragonlance: Shadow of the Dragon Queen', 'adventure'],
  EFR: ['Eberron: Forgotten Relics', 'adventure'],
  FFotR: ['Fated Flight of the Recluse', 'adventure'],
  FS: ['Frozen Sick', 'adventure'],
  GoS: ['Ghosts of Saltmarsh', 'adventure'],
  GotSF: ['Giants of the Star Forge', 'adventure'],
  HBTD: ['Hold Back The Dead', 'adventure'],
  HFStCM: ["Heroes' Feast: Saving the Children's Menu", 'adventure'],
  HoL: ['The House of Lament', 'adventure'],
  HotB: ['Heroes of the Borderlands', 'adventure'],
  HotDQ: ['Hoard of the Dragon Queen', 'adventure'],
  IDRotF: ['Icewind Dale: Rime of the Frostmaiden', 'adventure'],
  IMR: ['Infernal Machine Rebuild', 'adventure'],
  JttRC: ['Journeys through the Radiant Citadel', 'adventure'],
  KftGV: ['Keys from the Golden Vault', 'adventure'],
  KKW: ["Krenko's Way", 'adventure'],
  LK: ['Lightning Keep', 'adventure'],
  LLK: ['Lost Laboratory of Kwalish', 'adventure'],
  LMoP: ['Lost Mine of Phandelver', 'adventure'],
  LoX: ['Light of Xaryxis', 'adventure'],
  LR: ['Locathah Rising', 'adventure'],
  OotA: ['Out of the Abyss', 'adventure'],
  OoW: ['The Orrery of the Wanderer', 'adventure'],
  PaBTSO: ['Phandelver and Below: The Shattered Obelisk', 'adventure'],
  PiP: ['Peril in Pinebrook', 'adventure'],
  PotA: ['Princes of the Apocalypse', 'adventure'],
  RoT: ['The Rise of Tiamat', 'adventure'],
  RoTOS: ['The Rise of Tiamat Online Supplement', 'adventure'],
  RtG: ['Return to Glory', 'adventure'],
  RWG: ["Red Wizards' Gambit", 'adventure'],
  'SCC-ARiR': ['A Reckoning in Ruins', 'adventure'],
  'SCC-CK': ['Campus Kerfuffle', 'adventure'],
  'SCC-HfMT': ['Hunt for Mage Tower', 'adventure'],
  'SCC-TMM': ["The Magister's Masquerade", 'adventure'],
  ScoEE: ['Scions of Elemental Evil', 'adventure'],
  SDW: ["Sleeping Dragon's Wake", 'adventure'],
  SjA: ['Spelljammer Academy', 'adventure'],
  SKT: ["Storm King's Thunder", 'adventure'],
  SLW: ["Storm Lord's Wrath", 'adventure'],
  SoS: ['Shadows of Sithicus', 'adventure'],
  TftYP: ['Tales from the Yawning Portal', 'adventure'],
  'TftYP-AtG': ['Tales from the Yawning Portal: Against the Giants', 'adventure'],
  'TftYP-DiT': ['Tales from the Yawning Portal: Dead in Thay', 'adventure'],
  'TftYP-TFoF': ['Tales from the Yawning Portal: The Forge of Fury', 'adventure'],
  'TftYP-THSoT': ['Tales from the Yawning Portal: The Hidden Shrine of Tamoachan', 'adventure'],
  'TftYP-ToH': ['Tales from the Yawning Portal: Tomb of Horrors', 'adventure'],
  'TftYP-TSC': ['Tales from the Yawning Portal: The Sunless Citadel', 'adventure'],
  'TftYP-WPM': ['Tales from the Yawning Portal: White Plume Mountain', 'adventure'],
  TLK: ['The Lost Kenku', 'adventure'],
  ToA: ['Tomb of Annihilation', 'adventure'],
  ToR: ['Tide of Retribution', 'adventure'],
  TTP: ['The Tortle Package', 'adventure'],
  US: ['Unwelcome Spirits', 'adventure'],
  UtHftLH: ['Uni and the Hunt for the Lost Horn', 'adventure'],
  VNotEE: ['Vecna: Nest of the Eldritch Eye', 'adventure'],
  WBtW: ['The Wild Beyond the Witchlight', 'adventure'],
  WDH: ['Waterdeep: Dragon Heist', 'adventure'],
  WDMM: ['Waterdeep: Dungeon of the Mad Mage', 'adventure'],
  XMtS: ['X Marks the Spot', 'adventure'],

  // partnered
  HftT: ['Hunt for the Thessalhydra', 'partnered'],
  ICC: ['World of Warcraft: Icecrown Citadel', 'partnered'],
  LRDT: ["Red Dragon's Tale: A LEGO Adventure", 'partnered'],
  MCV3MC: ['Monstrous Compendium Volume 3: Minecraft Creatures', 'partnered'],
  NRH: ['NERDS Restoring Harmony', 'partnered'],
  'NRH-ASS': ['NERDS Restoring Harmony: A Sticky Situation', 'partnered'],
  'NRH-AT': ['NERDS Restoring Harmony: Adventure Together', 'partnered'],
  'NRH-AVitW': ['NERDS Restoring Harmony: A Voice in the Wilderness', 'partnered'],
  'NRH-AWoL': ['NERDS Restoring Harmony: A Web of Lies', 'partnered'],
  'NRH-CoI': ['NERDS Restoring Harmony: Circus of Illusions', 'partnered'],
  'NRH-TCMC': ['NERDS Restoring Harmony: The Candy Mountain Caper', 'partnered'],
  'NRH-TLT': ['NERDS Restoring Harmony: The Lost Tomb', 'partnered'],
  RMBRE: ['The Lost Dungeon of Rickedness: Big Rick Energy', 'partnered'],
  RMR: ['Dungeons & Dragons vs. Rick and Morty: Basic Rules', 'partnered'],
  WoW: ['D&D: World of Warcraft', 'partnered'],
  WttHC: ['Stranger Things: Welcome to the Hellfire Club', 'partnered'],

  // playtest
  UATheMysticClass: ['Unearthed Arcana: The Mystic Class', 'playtest'],

  // other
  AL: ["Adventurers' League", 'other'],
  BQDD: ['Borderlands Quest: Dagger Danger!', 'other'],
  CaBoMP: ['Crochet: A Book of Many Patterns', 'other'],
  EEPC: ["Elemental Evil Player's Companion", 'other'],
  EET: ['Elemental Evil: Trinkets', 'other'],
  ESK: ['Essentials Kit', 'other'],
  'HAT-LMI': ['Honor Among Thieves: Legendary Magic Items', 'other'],
  HF: ["Heroes' Feast", 'other'],
  HFDoMM: ["Heroes' Feast: The Deck of Many Morsels", 'other'],
  HFFotM: ["Heroes' Feast: Flavors of the Multiverse", 'other'],
  HFLotT: ["Heroes' Feast: Legends of the Table", 'other'],
  MCV2DC: ['Monstrous Compendium Volume 2: Dragonlance Creatures', 'other'],
  MFF: ["Mordenkainen's Fiendish Folio", 'other'],
  MisMV1: ['Misplaced Monsters: Volume 1', 'other'],
  PaF: ['Puncheons and Flagons', 'other'],
  PAitM: ['Planescape: Adventures in the Multiverse', 'other'],
  QftIS: ['Quests from the Infinite Staircase', 'other'],
  SAC: ['Sage Advice Compendium (5e/2014)', 'other'],
  SADS: ['Sapphire Anniversary Dice Set', 'other'],
  SAiS: ['Spelljammer: Adventures in Space', 'other'],
  Screen: ["Dungeon Master's Screen", 'other'],
  ScreenDungeonKit: ["Dungeon Master's Screen: Dungeon Kit", 'other'],
  ScreenSpelljammer: ["Dungeon Master's Screen: Spelljammer", 'other'],
  ScreenWildernessKit: ["Dungeon Master's Screen: Wilderness Kit", 'other'],
  ToD: ['Tyranny of Dragons', 'other'],
  ToFW: ["Turn of Fortune's Wheel", 'other'],
  VD: ['Vecna Dossier', 'other'],
  VEoR: ['Vecna: Eve of Ruin', 'other'],
  XSAC: ['Sage Advice Compendium (2025)', 'other'],
  XScreen: ["Dungeon Master's Screen (2024)", 'other'],
  XScreenRHW: ["Dungeon Master's Screen; Ravenloft: The Horrors Within", 'other'],
};

/**
 * The books the data's own book list files under an alternate group
 * (`supplement-alt` and `setting-alt` in books.json, at v2.41.0): novelty and
 * tie-in books, and the Plane Shift and other free setting supplements. The
 * table above folds each into its main group, as the settings list wants;
 * pickers shelve them apart from the main books (see `bookShelf.ts`).
 * books.json spells Plane Shift `PS-Z`; the entries say `PSZ`, as here.
 */
const ALTERNATE: ReadonlySet<string> = new Set([
  // supplement-alt
  'AATM',
  'ABH',
  'AWM',
  'DoD',
  'HAT-TG',
  'MaBJoV',
  'MCV1SC',
  'MCV4EC',
  'MGELFT',
  'OGA',
  'PL',
  'RMR',
  'TD',
  // setting-alt
  'LFL',
  'NF',
  'PSA',
  'PSD',
  'PSI',
  'PSK',
  'PSX',
  'PSZ',
]);

/** Whether the data files the book under an alternate group, see {@link ALTERNATE}. */
export function isAlternateBook(source: string): boolean {
  return ALTERNATE.has(source);
}

/**
 * Own-property lookup only. A plain object literal inherits from
 * Object.prototype, so a homebrew source calling itself "constructor" or
 * "toString" would otherwise read as a known book.
 */
function entryFor(source: string): readonly [name: string, group: SourceGroup] | undefined {
  return Object.hasOwn(SOURCES, source) ? SOURCES[source] : undefined;
}

/**
 * Titles for homebrew sources, learned from the files on this device.
 *
 * A brew's code is even more opaque than a published one (a file calling
 * itself "F"), and its title exists nowhere but the file, so it can't live in
 * the table above. The registry refills this whenever it rebuilds, which is
 * also the moment homebrew entities become renderable, so no badge paints
 * before its title is known. Not React state: the map only ever changes
 * alongside the registry, and every screen showing a brew's badge re-renders
 * on that.
 */
let homebrewNames: ReadonlyMap<string, string> = new Map();

/**
 * Replace the known homebrew titles, codes, and short badge abbreviations.
 * Wholesale, so disabling or deleting a file drops its metadata instead of
 * leaving it to haunt a reused code.
 */
export function setHomebrewSourceNames(
  names: ReadonlyMap<string, string>,
  codes: ReadonlySet<string> = new Set(names.keys()),
  abbreviations: ReadonlyMap<string, string> = new Map(),
): void {
  homebrewNames = names;
  homebrewCodes = codes;
  homebrewShort = shownAbbreviations(abbreviations, codes);
}

/**
 * The short names a badge may show for homebrew codes ({@link sourceAbbreviation}
 * never asks for a published book's own): never a published book's code (a
 * brew's `MM` would read as the Monster Manual), and never one two codes share
 * or one that is another code on this device, since the badge would then name
 * two books. In any case, as the badge is set in capitals.
 */
function shownAbbreviations(
  abbreviations: ReadonlyMap<string, string>,
  codes: ReadonlySet<string>,
): ReadonlyMap<string, string> {
  const taken = new Map<string, number>();
  const count = (key: string) => taken.set(key, (taken.get(key) ?? 0) + 1);
  for (const short of abbreviations.values()) {
    const trimmed = short.trim();
    if (trimmed !== '') count(trimmed.toLowerCase());
  }
  const homebrewCode = new Set([...codes, ...abbreviations.keys()].map((c) => c.toLowerCase()));
  const out = new Map<string, string>();
  for (const [code, short] of abbreviations) {
    const trimmed = short.trim();
    if (trimmed === '') continue;
    const key = trimmed.toLowerCase();
    if (CANONICAL.has(key)) continue;
    if ((taken.get(key) ?? 0) > 1 || homebrewCode.has(key)) continue;
    out.set(code, trimmed);
  }
  return out;
}

/** Homebrew code to the short name its badge shows, see {@link shownAbbreviations}. */
let homebrewShort: ReadonlyMap<string, string> = new Map();

/**
 * What a book's badge shows: a published book's code, or a homebrew book's
 * short name from its file (`VSoS` for a converted file's
 * `FCValdasSpireOfSecrets`), or the code itself when it has none to show.
 */
export function sourceAbbreviation(source: string): string {
  return entryFor(source) === undefined ? (homebrewShort.get(source) ?? source) : source;
}

/** Every book code a homebrew file on this device declares, titled or not. */
let homebrewCodes: ReadonlySet<string> = new Set();

/**
 * Whether a file on this device declares the code as its book, and no
 * published book has it: a collection named "Darkwood" keyed "Darkwood" too,
 * which {@link hasHomebrewTitle} leaves out for having no title of its own.
 */
export function isHomebrewSource(source: string): boolean {
  return entryFor(source) === undefined && homebrewCodes.has(source);
}

/**
 * Full title for a source code, or the code itself when it isn't one we know.
 * Published books win over homebrew of the same code: a brew declaring itself
 * "PHB" cannot repaint the Player's Handbook. Anything added to the dataset
 * after this table was generated falls through to the code, which is no worse
 * than what the badge already showed.
 */
export function sourceName(source: string): string {
  return entryFor(source)?.[0] ?? homebrewNames.get(source) ?? source;
}

/** Whether {@link sourceName} answers for this code with a homebrew file's title. */
export function hasHomebrewTitle(source: string): boolean {
  return entryFor(source) === undefined && homebrewNames.has(source);
}

/**
 * Whether the code is a published book this table has a title for. Homebrew is
 * deliberately excluded even once {@link setHomebrewSourceNames} can name it:
 * this answers "is this one of the books the presets can talk about", and a
 * preset built on a code that only exists on one device would be meaningless.
 */
export function isKnownSource(source: string): boolean {
  return entryFor(source) !== undefined;
}

/** Lowercased code to the code as the table spells it. */
const CANONICAL: ReadonlyMap<string, string> = new Map(
  Object.keys(SOURCES).map((s) => [s.toLowerCase(), s]),
);

/**
 * The code as the dataset spells it, for a code typed or stored in some other
 * case ("phb" for "PHB"). Published books first, then homebrew known on this
 * device; anything else comes back exactly as given, so an id for a book this
 * device has never seen is kept rather than mangled.
 */
export function canonicalSource(source: string): string {
  const lower = source.toLowerCase();
  const known = CANONICAL.get(lower);
  if (known !== undefined) return known;
  for (const id of homebrewNames.keys()) if (id.toLowerCase() === lower) return id;
  return source;
}

/**
 * A character's `allowedSources`, cleaned up once as it is read: strings only,
 * trimmed, empties dropped, each id respelled the way the dataset spells it
 * ("phb" reads as "PHB"), and duplicates removed. An id this device does not
 * know is kept as written, so a friend's homebrew book survives the round trip.
 * The guards only check that the field is an array, so this has to tolerate
 * anything inside it.
 */
export function characterSourceList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<string>();
  for (const v of raw) {
    if (typeof v !== 'string') continue;
    const id = v.trim();
    if (id !== '') out.add(canonicalSource(id));
  }
  return [...out];
}

/**
 * A character's `sourceSwitches`, cleaned up the same way as its source list:
 * each of `on` and `off` read by {@link characterSourceList}. A source on both
 * reads as off, matched without case, so the two lists never disagree. Junk
 * (not an object, lists that are not arrays) reads as no switches.
 */
export function characterSourceSwitches(raw: unknown): { on: string[]; off: string[] } {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { on: [], off: [] };
  const o = raw as { on?: unknown; off?: unknown };
  const off = characterSourceList(o.off);
  const offLower = new Set(off.map((s) => s.toLowerCase()));
  const on = characterSourceList(o.on).filter((s) => !offLower.has(s.toLowerCase()));
  return { on, off };
}

/** Category a source belongs to; unrecognized codes are grouped as 'other'. */
export function sourceGroup(source: string): SourceGroup {
  return entryFor(source)?.[1] ?? 'other';
}

/** Every source code in the table, for the presets and for tests. */
export function knownSources(): string[] {
  return Object.keys(SOURCES);
}
