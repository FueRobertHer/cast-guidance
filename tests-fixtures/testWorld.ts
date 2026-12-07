/**
 * SYNTHETIC test world — hand-written entities that mimic the 5etools schema.
 * No real game data lives in this repo (curated-table keys reuse real feature
 * NAMES like "Alert", which are rule facts, not book text).
 */
import { RULE_SET_TYPE } from '@/engine/castGuidance';
import type { DataEntity, EngineContext } from '@/engine/types';
import curatedRules from '@/rules/cast-guidance/curated.json';
import itemRules from '@/rules/cast-guidance/items.json';
import rollAdvantageRules from '@/rules/cast-guidance/roll-advantages.json';
import rollExtraRules from '@/rules/cast-guidance/roll-extras.json';
import spellRestRules from '@/rules/cast-guidance/spell-rests.json';
import spendRules from '@/rules/cast-guidance/spend.json';
import standingRules from '@/rules/cast-guidance/standing.json';

/**
 * The rule sets the app ships (`src/data5e/builtInRules.ts`), as every registry
 * holds them: the built-in rows reach tests as they reach the app.
 */
export const BUILT_IN_RULE_SETS: DataEntity[] = [
  curatedRules as DataEntity,
  standingRules as DataEntity,
  rollAdvantageRules as DataEntity,
  rollExtraRules as DataEntity,
  spendRules as DataEntity,
  itemRules as DataEntity,
  spellRestRules as DataEntity,
];

const race: DataEntity[] = [
  {
    name: 'Testfolk',
    source: 'TST',
    ability: [{ dex: 2, wis: 1 }],
    speed: 30,
    darkvision: 60,
    skillProficiencies: [{ perception: true }],
    languageProficiencies: [{ common: true, anyStandard: 1 }],
    // Innate spells: guidance always, aid from level 3 (both apply at level 5).
    additionalSpells: [
      {
        ability: 'wis',
        known: { _: ['guidance|tst'], '3': ['aid|tst'], '9': ['flame strike|tst'] },
      },
    ],
    entries: [
      { name: 'Keen Senses', type: 'entries', entries: ['You see well.'] },
      // Curated-trait hook: real races carry this mechanic in prose only.
      {
        name: 'Relentless Endurance',
        type: 'entries',
        entries: ['Drop to 1 HP instead of 0 once per long rest.'],
      },
    ],
  },
  {
    // PHB-shaped Dragonborn: the racial resistance is a `choose` the subrace's
    // own `resist` replaces, and the Breath Weapon mechanics live in prose (the typed
    // damage/area/save comes from the curated ancestry table in race.ts).
    name: 'Dragonborn',
    source: 'TST',
    ability: [{ str: 2, cha: 1 }],
    speed: 30,
    resist: [{ choose: { from: ['acid', 'cold', 'fire', 'lightning', 'poison'] } }],
    languageProficiencies: [{ common: true, draconic: true }],
    entries: [
      {
        name: 'Breath Weapon',
        type: 'entries',
        entries: [
          'You can use your action to exhale destructive energy. Each creature in the area of the exhalation must make a saving throw. The DC for this saving throw equals 8 + your Constitution modifier + your proficiency bonus. A creature takes 2d6 damage on a failed save. The damage increases to 3d6 at 6th level, 4d6 at 11th level, and 5d6 at 16th level. After you use your breath weapon, you can’t use it again until you complete a short or long rest.',
        ],
      },
    ],
  },
  {
    // 2024-style versioned Dragonborn: the ancestry color is baked into the
    // race NAME (no subrace), the breath weapon "replaces an attack", scales in
    // "levels 5 (2d10)" form, and states the DC as "8 plus … and …".
    name: 'Dragonborn (Blue)',
    source: 'XTST',
    ability: [{ str: 2, cha: 1 }],
    speed: 30,
    resist: ['lightning'],
    entries: [
      {
        name: 'Breath Weapon',
        type: 'entries',
        entries: [
          'When you take the Attack action on your turn, you can replace one of your attacks with an exhalation of magical energy in either a 15-foot cone or a 30-foot line that is 5 feet wide. Each creature in that area must make a Dexterity saving throw (8 plus your Constitution modifier and proficiency bonus). On a failed save, a creature takes 1d10 damage. This damage increases by 1d10 when you reach character levels 5 (2d10), 11 (3d10), and 17 (4d10). You can use this Breath Weapon a number of times equal to your proficiency bonus, and you regain all expended uses when you finish a long rest.',
        ],
      },
    ],
  },
  {
    // FTD Chromatic Green: the breath weapon states a 30-foot LINE and a DEX
    // save inline. The curated ancestry table lists "green" as a 15-ft cone with
    // a CON save — the linkage must NOT clobber the (authoritative) prose.
    name: 'Dragonborn (Chromatic; Green)',
    source: 'FTST',
    ability: [{ str: 2, cha: 1 }],
    speed: 30,
    resist: ['poison'],
    entries: [
      {
        name: 'Breath Weapon',
        type: 'entries',
        entries: [
          'When you take the Attack action on your turn, you can replace one of your attacks with an exhalation of magical energy in a 30-foot line that is 5 feet wide. Each creature in that area must make a Dexterity saving throw (DC = 8 + your Constitution modifier + your proficiency bonus). On a failed save, the creature takes 1d10 poison damage. This damage increases by 1d10 when you reach 5th level (2d10), 11th level (3d10), and 17th level (4d10). You can use your Breath Weapon a number of times equal to your proficiency bonus, and you regain all expended uses when you finish a long rest.',
        ],
      },
    ],
  },
  {
    // FTD Gem Emerald: a 15-ft cone dealing psychic — a colour/type absent from
    // the curated table, so the prose scanner must type it with no curated help.
    name: 'Dragonborn (Gem; Emerald)',
    source: 'FTST',
    ability: [{ str: 2, cha: 1 }],
    speed: 30,
    resist: ['psychic'],
    entries: [
      {
        name: 'Breath Weapon',
        type: 'entries',
        entries: [
          'When you take the Attack action on your turn, you can replace one of your attacks with an exhalation of magical energy in a 15-foot cone. Each creature in that area must make a Dexterity saving throw (DC = 8 + your Constitution modifier + your proficiency bonus). On a failed save, the creature takes 1d10 psychic damage. This damage increases by 1d10 when you reach 5th level (2d10), 11th level (3d10), and 17th level (4d10). You can use your Breath Weapon a number of times equal to your proficiency bonus, and you regain all expended uses when you finish a long rest.',
        ],
      },
    ],
  },
  {
    // Exercises the generic prose scanner (no curated entries match these).
    name: 'Prosefolk',
    source: 'TST',
    speed: 30,
    entries: [
      {
        name: 'Test Surge',
        type: 'entries',
        entries: [
          'As a bonus action, you surge. You can use this trait a number of times equal to your proficiency bonus, and you regain all expended uses when you finish a long rest.',
        ],
      },
      {
        name: 'Once Guard',
        type: 'entries',
        entries: [
          'As a reaction, you guard an ally. Once you use this trait, you can’t do so again until you finish a short or long rest.',
        ],
      },
      {
        name: 'Test Toughness',
        type: 'entries',
        entries: [
          'Your hit point maximum increases by 1, and it increases by 1 every time you gain a level.',
        ],
      },
      {
        name: 'Plain Lore',
        type: 'entries',
        entries: ['You know things. This trait has no usage limits at all.'],
      },
      {
        name: 'Test Hound',
        type: 'entries',
        entries: [
          'As an action, you call up a spectral hound. It only dodges unless you take a bonus action to command it. Once you call it, you can’t do so again until you finish a long rest.',
        ],
      },
    ],
  },
  {
    // Natural Armor (flat base 17, no Dex) + a 2024 "Magic action" trait —
    // exercises the prose scanner's AC extraction and Magic-action economy.
    name: 'Turtlefolk',
    source: 'TST',
    speed: 30,
    entries: [
      {
        name: 'Natural Armor',
        type: 'entries',
        entries: [
          "Your shell provides you a base AC of 17 (your Dexterity modifier doesn't affect this number). You can't wear armor, but you can use a shield.",
        ],
      },
      {
        name: 'Healing Touch',
        type: 'entries',
        entries: [
          "As a Magic action, you touch a creature and it regains hit points equal to your level. Once you use this trait, you can't use it again until you finish a long rest.",
        ],
      },
    ],
  },
  {
    // Natural Armor stated as "13 + Dexterity modifier" (no "your", MPMM style).
    name: 'Scalefolk',
    source: 'TST',
    speed: 30,
    entries: [
      {
        name: 'Natural Armor',
        type: 'entries',
        entries: ["When you aren't wearing armor, your base AC is 13 + Dexterity modifier."],
      },
    ],
  },
];

const spell: DataEntity[] = [
  { name: 'Guidance', source: 'TST', level: 0, school: 'D', entries: ['+1d4 to a check.'] },
  { name: 'Aid', source: 'TST', level: 2, school: 'A', entries: ['Boost max HP.'] },
  { name: 'Flame Strike', source: 'TST', level: 5, school: 'V', entries: ['Fire from the sky.'] },
  // Carries a damage tag, so the sheet renders it as a roll chip rather than a
  // plain Cast button: that is the path a limited grant is usually cast from.
  {
    name: 'Searing Bolt',
    source: 'TST',
    level: 1,
    school: 'V',
    time: [{ number: 1, unit: 'action' }],
    // Verbal, so a character who cannot speak gets the Play tab's warning.
    components: { v: true, s: true },
    entries: ['A bolt deals {@damage 2d6} fire damage.'],
    // Scales with the slot, so an upcast choice visibly changes the dice a roll
    // chip offers, which is what choose-then-roll has to get right.
    entriesHigherLevel: [
      { entries: ['The damage increases by {@scaledamage 2d6|1-9|1d6} per slot above 1st.'] },
    ],
  },
  {
    // Searing Bolt cast as a Bonus Action: converting points into a slot wants
    // the same Bonus Action, which the turn tracker cannot hold twice.
    name: 'Quick Bolt',
    source: 'TST',
    level: 1,
    school: 'V',
    time: [{ number: 1, unit: 'bonus' }],
    entries: ['A quick bolt deals {@damage 2d6} fire damage.'],
    entriesHigherLevel: [
      { entries: ['The damage increases by {@scaledamage 2d6|1-9|1d6} per slot above 1st.'] },
    ],
  },
  {
    // Has no dice and a save, so its row shows a DC and casts from the button.
    name: 'Daze Mote',
    source: 'TST',
    level: 1,
    school: 'E',
    time: [{ number: 1, unit: 'action' }],
    savingThrow: ['wisdom'],
    entries: ['A mote drifts at a creature.'],
  },
];

const background: DataEntity[] = [
  {
    name: 'Scholar',
    source: 'TST',
    skillProficiencies: [{ choose: { from: ['arcana', 'history'], count: 2 } }],
    entries: ['You studied.'],
  },
  {
    // Open language picks — exercises the "already known" dedup.
    name: 'Linguist',
    source: 'TST',
    languageProficiencies: [{ anyStandard: 2 }],
    entries: ['You collect tongues.'],
  },
  {
    name: 'Modern Scholar',
    source: 'TS2',
    ability: [{ choose: { weighted: { from: ['int', 'wis', 'cha'], weights: [2, 1] } } }],
    feats: [{ 'alert|phb': true }],
    skillProficiencies: [{ history: true }],
    entries: ['2024-style background.'],
  },
  {
    name: 'Flexible Scholar',
    source: 'TS2',
    // XPHB pattern: two ALTERNATIVE weighted arrangements
    ability: [
      { choose: { weighted: { from: ['int', 'wis', 'cha'], weights: [2, 1] } } },
      { choose: { weighted: { from: ['int', 'wis', 'cha'], weights: [1, 1, 1] } } },
    ],
    entries: ['Pick +2/+1 or +1/+1/+1.'],
  },
];

// Sources 'PHB' here exist only so uids line up with curated-table keys;
// the entity content is synthetic.
const feat: DataEntity[] = [
  {
    // A free daily cast beside slot casting, for each way the sheet casts it.
    name: 'Mote Sigil',
    source: 'TST',
    additionalSpells: [{ ability: 'int', prepared: { _: { daily: { '1': ['daze mote|tst'] } } } }],
    entries: ['A mote circles your hand.'],
  },
  {
    // Casts with the ability it raises, which its spell list does not name.
    name: 'Mote Gift',
    source: 'TST',
    ability: [{ cha: 1 }],
    additionalSpells: [
      { ability: 'inherit', innate: { _: { daily: { '1': ['daze mote|tst'] } } } },
    ],
    entries: ['A mote settles on your shoulder.'],
  },
  {
    // Grants the same spell a wand does, on its own daily pool: the two must
    // not collapse into one row that can only spend one of them.
    name: 'Spark Touched',
    source: 'TST',
    additionalSpells: [{ ability: 'wis', innate: { _: { daily: { '2': ['searing bolt|tst'] } } } }],
    entries: ['You carry a spark.'],
  },
  {
    name: 'Alert',
    source: 'PHB',
    entries: ['+5 initiative (prose only in real data).'],
  },
  {
    name: 'Tough',
    source: 'PHB',
    entries: ['+2 hp per level.'],
  },
  {
    name: 'Skilled',
    source: 'TST',
    skillProficiencies: [{ any: 3 }],
    entries: ['Pick three skills.'],
  },
  {
    name: 'Lucky',
    source: 'PHB',
    entries: ['3 luck points (prose only in real data).'],
  },
  {
    // Prereq feats for the advisory cue (GAME-005): a caster-only feat and an
    // ability-gated feat. Names chosen to avoid curated-table hooks.
    name: 'Elemental Adept',
    source: 'TST',
    prerequisite: [{ spellcasting: true }],
    entries: ['Your spells ignore resistance to a chosen damage type.'],
  },
  {
    name: 'Grappler',
    source: 'TST',
    prerequisite: [{ ability: [{ str: 13 }] }],
    entries: ['Advantage against a creature you have grappled.'],
  },
];

const cls: DataEntity[] = [
  {
    name: 'Warrior',
    source: 'TST',
    hd: { number: 1, faces: 10 },
    proficiency: ['str', 'con'],
    startingProficiencies: {
      armor: ['light', 'medium', 'heavy', { proficiency: 'shield' }],
      weapons: ['simple', 'martial'],
      skills: [{ choose: { from: ['athletics', 'intimidation', 'survival'], count: 2 } }],
    },
    classFeatures: [
      'Grit|Warrior|TST|1',
      { classFeature: 'Warrior Path|Warrior|TST|3', gainSubclassFeature: true },
      'Ability Score Improvement|Warrior|TST|4',
      'Extra Attack|Warrior|TST|5',
    ],
    optionalfeatureProgression: [
      { name: 'Combat Stance', featureType: ['FS:T'], progression: { '1': 1 } },
    ],
  },
  {
    name: 'Pactcaster',
    source: 'TST',
    hd: { number: 1, faces: 8 },
    proficiency: ['wis', 'cha'],
    casterProgression: 'pact',
    spellcastingAbility: 'cha',
    // Warlock-style: knows a fixed number of leveled spells by class level.
    spellsKnownProgression: [
      2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15,
    ],
    multiclassing: {
      requirements: { cha: 13 },
      proficienciesGained: { armor: ['light'], weapons: ['simple'] },
    },
    classFeatures: [],
  },
  {
    name: 'Sneak',
    source: 'TST',
    hd: { number: 1, faces: 8 },
    proficiency: ['dex', 'int'],
    startingProficiencies: {
      skills: [{ choose: { from: ['stealth', 'acrobatics', 'perception'], count: 2 } }],
    },
    // Expertise is prose-only in real data — the engine emits the choice.
    classFeatures: ['Expertise|Sneak|TST|1'],
  },
  {
    name: 'Monk',
    source: 'TST',
    hd: { number: 1, faces: 8 },
    proficiency: ['str', 'dex'],
    startingProficiencies: {
      weapons: ['simple'],
      skills: [{ choose: { from: ['acrobatics', 'athletics'], count: 1 } }],
    },
    // Martial Arts' die, Ki resource and Stunning Strike are curated (rows in
    // src/rules/cast-guidance/curated.json).
    classFeatures: ['Martial Arts|Monk|TST|1', 'Ki|Monk|TST|2', 'Stunning Strike|Monk|TST|5'],
  },
  {
    name: 'Mage',
    source: 'TST',
    hd: { number: 1, faces: 6 },
    proficiency: ['int', 'wis'],
    startingProficiencies: { skills: [{ choose: { from: ['arcana'], count: 1 } }] },
    multiclassing: {
      requirements: { int: 13 },
      proficienciesGained: {},
    },
    casterProgression: 'full',
    spellcastingAbility: 'int',
    cantripProgression: [3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
    preparedSpells: '<$level$> + <$int_mod$>',
    classFeatures: ['Spellcasting|Mage|TST|1'],
  },
  {
    // Sorcerer-shaped: a full caster whose Font of Magic gives a point pool that
    // converts into spell slots, which is the one shipped non-slot cast source.
    name: 'Sorcerer',
    source: 'TST',
    hd: { number: 1, faces: 6 },
    proficiency: ['con', 'cha'],
    casterProgression: 'full',
    spellcastingAbility: 'cha',
    cantripProgression: [4, 4, 4, 5, 5, 5, 5, 5, 5, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6],
    spellsKnownProgression: [
      2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 12, 13, 13, 14, 14, 15, 15, 15, 15,
    ],
    classFeatures: ['Font of Magic|Sorcerer|TST|2'],
  },
  {
    // Paladin-shaped: the once-per-rest "Vow Power" is NOT in classFeatures.
    // It's a refClassFeature nested inside Sacred Vow, exactly how the real
    // 2014 paladin routes Channel Divinity through Sacred Oath.
    name: 'Oathkeeper',
    source: 'TST',
    hd: { number: 1, faces: 10 },
    proficiency: ['wis', 'cha'],
    classFeatures: [{ classFeature: 'Sacred Vow|Oathkeeper|TST|3', gainSubclassFeature: true }],
  },
];

const classFeature: DataEntity[] = [
  {
    name: 'Grit',
    source: 'TST',
    className: 'Warrior',
    classSource: 'TST',
    level: 1,
    entries: ['You are gritty.'],
  },
  {
    name: 'Expertise',
    source: 'TST',
    className: 'Sneak',
    classSource: 'TST',
    level: 1,
    entries: ['Choose two of your skill proficiencies to gain Expertise.'],
  },
  {
    name: 'Warrior Path',
    source: 'TST',
    className: 'Warrior',
    classSource: 'TST',
    level: 3,
    entries: ['Choose a path.'],
  },
  {
    name: 'Ability Score Improvement',
    source: 'TST',
    className: 'Warrior',
    classSource: 'TST',
    level: 4,
    entries: ['ASI or feat.'],
  },
  {
    name: 'Extra Attack',
    source: 'TST',
    className: 'Warrior',
    classSource: 'TST',
    level: 5,
    entries: ['Attack twice.'],
  },
  {
    name: 'Spellcasting',
    source: 'TST',
    className: 'Mage',
    classSource: 'TST',
    level: 1,
    entries: ['You cast spells.'],
  },
  {
    name: 'Font of Magic',
    source: 'TST',
    className: 'Sorcerer',
    classSource: 'TST',
    level: 2,
    entries: ['You have a pool of sorcery points you can convert into spell slots.'],
  },
  {
    name: 'Martial Arts',
    source: 'TST',
    className: 'Monk',
    classSource: 'TST',
    level: 1,
    entries: [
      'Out of armor and without a shield, your unarmed strikes may use Dexterity and roll a bigger die.',
      'When you take the Attack action on your turn, you can make one unarmed strike as a bonus action.',
    ],
  },
  {
    name: 'Ki',
    source: 'TST',
    className: 'Monk',
    classSource: 'TST',
    level: 2,
    entries: ['Your ki save DC = 8 + your proficiency bonus + your Wisdom modifier.'],
  },
  {
    name: 'Stunning Strike',
    source: 'TST',
    className: 'Monk',
    classSource: 'TST',
    level: 5,
    entries: ['Spend 1 ki; the target must make a Constitution saving throw or be stunned.'],
  },
  {
    name: 'Sacred Vow',
    source: 'TST',
    className: 'Oathkeeper',
    classSource: 'TST',
    level: 3,
    entries: [
      'You swear a sacred vow.',
      { type: 'refClassFeature', classFeature: 'Vow Power|Oathkeeper|TST|3' },
      // Above the test character's level 5, so it must not be collected.
      { type: 'refClassFeature', classFeature: 'Vow Mastery|Oathkeeper|TST|7' },
      // A pick-one list, the shape 5etools uses for Hunter's Prey and Totem
      // Spirit. Granting every branch would put unchosen abilities on the sheet.
      {
        type: 'options',
        count: 1,
        entries: [
          { type: 'refClassFeature', classFeature: 'Vow Option A|Oathkeeper|TST|3' },
          { type: 'refClassFeature', classFeature: 'Vow Option B|Oathkeeper|TST|3' },
        ],
      },
    ],
  },
  {
    name: 'Vow Option A',
    source: 'TST',
    className: 'Oathkeeper',
    classSource: 'TST',
    level: 3,
    entries: ['As a bonus action, you take option A.'],
  },
  {
    name: 'Vow Option B',
    source: 'TST',
    className: 'Oathkeeper',
    classSource: 'TST',
    level: 3,
    entries: ['As a bonus action, you take option B.'],
  },
  {
    name: 'Vow Power',
    source: 'TST',
    className: 'Oathkeeper',
    classSource: 'TST',
    level: 3,
    entries: [
      'When you use your Vow Power, you choose which option to use. You must then finish a short or long rest to use your Vow Power again.',
    ],
  },
  {
    name: 'Vow Mastery',
    source: 'TST',
    className: 'Oathkeeper',
    classSource: 'TST',
    level: 7,
    entries: ['Mastery of the vow.'],
  },
];

const subclass: DataEntity[] = [
  {
    name: 'Path of Tests',
    shortName: 'Tests',
    source: 'TST',
    className: 'Warrior',
    classSource: 'TST',
    subclassFeatures: ['Path of Tests|Warrior|TST|Tests|TST|3'],
    // Domain-style always-prepared spells + a warlock-style expanded list. Both
    // live on the subclass entity itself, not its features.
    additionalSpells: [
      {
        prepared: { '1': ['bless|tst'], '3': ['cure wounds|tst'], '9': ['flame strike|tst'] },
        expanded: { '1': ['shield|tst'] },
      },
    ],
  },
  {
    // Eldritch-Knight-style third caster: spellcasting comes from the SUBCLASS,
    // so the base Warrior is martial but the character still "has spellcasting".
    name: 'Spell Knight',
    shortName: 'SpellKnight',
    source: 'TST',
    className: 'Warrior',
    classSource: 'TST',
    casterProgression: '1/3',
    spellcastingAbility: 'int',
    spellsKnownProgressionFixed: [
      0, 0, 3, 4, 4, 4, 5, 6, 6, 7, 8, 8, 9, 10, 10, 11, 11, 11, 12, 13,
    ],
    subclassFeatures: [],
  },
  {
    name: 'Vow of Testing',
    shortName: 'Testing',
    source: 'TST',
    className: 'Oathkeeper',
    classSource: 'TST',
    subclassFeatures: ['Vow of Testing|Oathkeeper|TST|Testing|TST|3'],
  },
];

const subclassFeature: DataEntity[] = [
  {
    name: 'Path of Tests',
    source: 'TST',
    className: 'Warrior',
    classSource: 'TST',
    subclassShortName: 'Tests',
    subclassSource: 'TST',
    level: 3,
    entries: ['Subclass feature text.'],
  },
  {
    name: 'Vow of Testing',
    source: 'TST',
    className: 'Oathkeeper',
    classSource: 'TST',
    subclassShortName: 'Testing',
    subclassSource: 'TST',
    level: 3,
    entries: [
      'Your vow grants the following Vow Power option.',
      {
        type: 'refSubclassFeature',
        subclassFeature: 'Vow Power: Test Strike|Oathkeeper|TST|Testing|TST|3',
      },
      // Points back at the class feature already collected via Sacred Vow;
      // the seen set must keep it from collecting twice.
      { type: 'refClassFeature', classFeature: 'Vow Power|Oathkeeper|TST|3' },
    ],
  },
  {
    name: 'Vow Power: Test Strike',
    source: 'TST',
    className: 'Oathkeeper',
    classSource: 'TST',
    subclassShortName: 'Testing',
    subclassSource: 'TST',
    level: 3,
    entries: ['As a bonus action, you strike with your vow, using your Vow Power.'],
  },
];

const optionalfeature: DataEntity[] = [
  {
    name: 'Defense',
    source: 'PHB',
    featureType: ['FS:T'],
    entries: ['+1 AC while armored (prose).'],
  },
  {
    name: 'Archery',
    source: 'PHB',
    featureType: ['FS:T'],
    // Synthetic pact gate: prereq text is shown but not enforced (depends on
    // other picks the collector doesn't resolve).
    prerequisite: [{ pact: 'Blade' }],
    entries: ['+2 ranged attack (prose).'],
  },
  {
    name: 'Precision',
    source: 'PHB',
    featureType: ['FS:T'],
    // Level gate: deterministic from the class entry, so it's enforced.
    prerequisite: [{ level: 10 }],
    entries: ['+2 to a weapon attack (prose).'],
  },
];

const baseitem: DataEntity[] = [
  {
    name: 'Longsword',
    source: 'TST',
    type: 'M',
    weaponCategory: 'martial',
    weapon: true,
    dmg1: '1d8',
    dmgType: 'S',
    dmg2: '1d10',
    property: ['V'],
  },
  {
    name: 'Dagger',
    source: 'TST',
    type: 'M',
    weaponCategory: 'simple',
    weapon: true,
    dmg1: '1d4',
    dmgType: 'P',
    property: ['F', 'L', 'T'],
    range: '20/60',
  },
  {
    name: 'Shortbow',
    source: 'TST',
    type: 'R',
    weaponCategory: 'simple',
    weapon: true,
    dmg1: '1d6',
    dmgType: 'P',
    property: ['A', '2H'],
    range: '80/320',
  },
  { name: 'Chain Mail', source: 'TST', type: 'HA', ac: 16, strength: '13' },
  { name: 'Leather Armor', source: 'TST', type: 'LA', ac: 11 },
  { name: 'Scale Mail', source: 'TST', type: 'MA', ac: 14 },
  { name: 'Shield', source: 'TST', type: 'S', ac: 2 },
];

const item: DataEntity[] = [
  {
    name: 'Wand of Searing',
    source: 'TST',
    type: 'WD',
    rarity: 'rare',
    additionalSpells: [{ ability: 'cha', innate: { _: { daily: { '1': ['searing bolt|tst'] } } } }],
    entries: ['Casts searing bolt once a day.'],
  },
  {
    name: 'Ring of Shielding',
    source: 'TST',
    type: 'RG',
    bonusAc: '+1',
    entries: ['+1 AC.'],
  },
];

const WORLD: Record<string, DataEntity[]> = {
  race,
  subrace: [
    {
      name: 'Dragonborn (Blue)',
      source: 'TST',
      raceName: 'Dragonborn',
      raceSource: 'TST',
      resist: ['lightning'],
    },
  ],
  background,
  feat,
  class: cls,
  classFeature,
  subclass,
  subclassFeature,
  optionalfeature,
  baseitem,
  item,
  itemGroup: [],
  spell,
  // Rules text the Play tab offers for an active condition.
  condition: [{ name: 'Stunned', source: 'TST', entries: ['You are stunned.'] }],
  [RULE_SET_TYPE]: BUILT_IN_RULE_SETS,
};

/**
 * Lookups holding these rule sets and nothing else, for what reads an item's
 * charges outside a derive (`itemChargesOf`).
 */
export function ruleSetLookup(
  sets: DataEntity[] = BUILT_IN_RULE_SETS,
): Pick<EngineContext, 'get' | 'byType'> {
  return { get: () => undefined, byType: (type) => (type === RULE_SET_TYPE ? sets : []) };
}

export function makeTestContext(): EngineContext {
  return {
    get(type, name, source) {
      const list = WORLD[type] ?? [];
      return list.find(
        (e) =>
          String(e.name).toLowerCase() === name.toLowerCase() &&
          (source === undefined || String(e.source).toLowerCase() === source.toLowerCase()),
      );
    },
    byType(type) {
      return WORLD[type] ?? [];
    },
  };
}
