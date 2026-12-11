# Rules gaps

What the sheet does not yet read, count or offer from the rules text, and the
known gaps in homebrew, imports and the Workshop. Each section lists the gaps
still open and, under "Done when", the signal that closes it.

This is a reference, not a plan: nothing here is scheduled
([FUTURE_WORK.md](../FUTURE_WORK.md) has the order of work). How to keep it:

- When a gap ships, delete its bullet, and the section once it is empty. Git
  history keeps the record. Where the code disagrees with a bullet, the code
  wins: fix or delete the bullet.
- When work on a gap is planned within about two months, open an issue and
  link it from the section. The issue holds the status; this file never copies
  it.
- `bun run data:judge -- --report <set>` lists the candidates for a section
  where one is named (`spend`, `featchoice`, `bonus`).

## Rules automation

### Warlock invocations

- Pact Boon, patron, spellcasting and known-spell prerequisites are not
  checked once the character is resolved. Level prerequisites are.

Done when: every prerequisite is evaluated, or labeled advisory.

### Which pool a feature spends

The spend rows (`src/rules/cast-guidance/spend.json`) price what the Play tab
spends; `bun run data:judge -- --report spend` lists the rest, and
`SPEND_SKIPPED` gives the reason for each one read and left out.

- Not priced: Hit Point Dice or a slot added to a spell's roll or a save (the
  Adept feats, Crown of Spellfire, Aberrant Dragonmark), a race trait's cost
  (Healing Machine), Magic Item Tinker, Wild Companion's slot option, Death's
  Master, and a second Fortified Position cannon.
- Font of Inspiration and Wild Resurgence offer the slot only once no uses are
  left.
- Combat Wild Shape's slot heal is rolled but not applied to Hit Points.
- A waiting slot prompt is not rebuilt when a slot is spent behind it (paying
  checks the slot is still there).
- Pools a trigger refills (Persistent Rage on Initiative, Absorb Spells on a
  failed save) and the 2024 Sorcerous Restoration (a level-scaled choice once
  per long rest) stay a pip tap for the player.
- Repricing an inherited action with `amend` (a copy or a pack patch, see
  `docs/rule-sets.md`) cannot take a price away or change the action's
  economy. The Workshop's card cannot list the original's actions or pools
  ("Same pool" stands in). The pack clash check does not flag two packs
  pricing one action (the later wins). A feature whose price sits on another
  feature's action (Font of Inspiration on Bardic Inspiration's chip) is
  amended on that feature.

Done when: each counted spender spends from the sheet, and a report row
explains the rest.

### Hit Point Dice heals and a short rest's extras

`hitDieRoll` rules (`src/features/sheet/hitDieHeal.ts`) shape each Hit Point
Die heal, and `restHeal` rows add a short rest's extra heals.

- Not read: Fragment of Pity (a reward the sheet does not take), a Potion of
  Vitality's 24 hours of maximum dice, the 2024 Healer's Battle Medic (another
  creature's die), and Bloodwell Vial's sorcery points and Bauble of True
  Blood's charges, which follow from spending dice.
- The Effects catalog has no entry for an ally's song or meal, so a heal from
  one outside the short rest sheet is the player's to add.
- Neither kind has a Workshop card, so a homebrew file's shows as the card for
  a kind no card is for.
- A die spent on the HP card is not the rest's, so it checks no extra.

Done when: each feature that changes a Hit Point Die heal or a short rest's
heal applies it, or a bullet here says why not.

### Battle Master maneuvers

- A player who wants the lower of Strength and Dexterity for the maneuver DC
  cannot choose it.
- Homebrew mechanics cannot name `dcAbility: 'strOrDex'` yet.

Done when: a homebrew maneuver can state the maneuver DC, and a player can
choose the ability.

### Uses, dice and DCs only class prose states

- The Signature Spells pick lists every level 3 Wizard spell, not only the
  spellbook's.
- Improved Warding Flare's temporary hit points and the Bardic Inspiration die
  are notes, not rolls.

Done when: each remaining number is on a chip or a roll.

### Dragonborn, Aasimar and Genasi utilities

- Metallic secondary breath, Gem flight and telepathy, Aasimar Celestial
  Revelation forms, and Genasi elemental utilities are not chips or notes yet.

Done when: each trait is discoverable without inventing incorrect action
economy or resource use.

### Draconic ancestry

- Elemental Affinity's Charisma modifier on a spell of the type is in the 2014
  chip's note and the 2024 card's text: `spellDamageBonus` has no damage type
  filter.
- The Dragon Ancestor's doubled proficiency for Charisma checks with dragons
  stays in the card.

Done when: the Charisma rider reaches the cast chips of spells of the type.

### Feat sub-choices

Feat picks go through `src/engine/effects/featPicks.ts`, and a chosen spell
through the shared spell picker (`src/engine/spellQuery.ts`).
`bun run data:judge -- --report featchoice` lists the feats still to cover.

- Rune Shaper is unsupported: it grants every rune spell at 1/day and offers no
  pick, since the runes number half the proficiency bonus and can be swapped.
- The 2024 Wizard savants' `known` spell ("see the trait text") stays outside
  the picker: it is written in the spellbook, so it does not fit a granted
  spell.
- Book of Ancient Secrets' ritual pick is a note when a Warlock picks it. Through
  Eldritch Adept it is offered, and its rituals cast with the invocation's own
  Charisma rather than the feat's pick.
- Options that duplicate a proficiency the origin already fixes are not
  disabled.
- A background's `feats` entries are each granted, so "Survivor or a Dark Gift
  feat" grants both.
- An `anyFromCategory` category written as a list (as the data writes it)
  offers every feat.

Done when: each feat's embedded skill, tool, spell, class or damage type choice
is selectable, or shows an honest note when unsupported.

### Condition effects

Conditions change the character's own rolls and speed (`src/engine/conditions.ts`,
`src/features/sheet/conditionEffects.ts`).

- Effects that depend on the attacker or the target are information only:
  attacks against the character with advantage, Paralyzed and Unconscious
  critical hits within 5 ft, the 2024 Grappled's disadvantage against anyone
  but the grappler, Frightened only while the source is in sight, Charmed's
  ban on attacking the charmer.
- Checks that need sight or hearing are noted, not failed.
- Only walking speed is shown.

Done when: attacker- and target-dependent effects can be applied to a single
roll, or are deliberately kept as notes.

### Downed and death state

- Dropping to 0 HP ends concentration and Rage but never applies the
  Unconscious condition.
- Overkill and instant death (damage taken at least the HP maximum) are
  discarded.
- Three successes or failures fill the pips without reaching a stable or dead
  state.

Done when: the downed sequence and instant death are represented as guidance,
and the player can override them.

### Background equipment slots

- A background's own name for an item ("prayer book") shows in the creator,
  but the inventory names the item it stands for (Book).
- An item group a kit names outright (a holy symbol) is granted as the group,
  with no pick of which one.

Done when: each kit item reaches the inventory under the background's name for
it.

### Spell guidance

- The cantrip and level 1 starter tips do not extend to level-up and
  replacement guidance.

Done when: each casting model gets useful, non-prescriptive guidance beyond
level 1.

### Granted and innate spells

- A subclass's `resource` bucket (spells bought with Ki or another pool: Way
  of Shadow, Sun Soul, Warrior of Shadow) is granted with no cost. An optional
  feature's is left off, and its action spends the points.
- The 2024 Druid's Find Familiar is read as always prepared, as the data
  writes it, though Wild Companion casts it by spending Wild Shape.
- An optional feature's spells name no class (`className`), so a bonus kept
  to one class's spells (Innate Sorcery's) misses them.
- The 2014 Chains of Carceri is written as Hold Monster once a day while its
  prose says at will, once per creature a long rest, so it shows both pools.
- A `pb` count (`daily: { pb: [...] }`, as the 2024 Forest Gnome writes it)
  reads as unlimited casts: `src/engine/effects/additionalSpells.ts` parses
  the count as a number.

Done when: charges, slot use, concentration and no-slot cases are represented
correctly.

### Equipment and combat audit

- Not verified as a whole: attunement, armor requirements, shields and hands,
  ammunition, weapon properties and mastery, critical damage, riders,
  improvised attacks and encumbrance.
- The DMG's firearms are not offered as weapon kinds, so their masteries show
  for no one.
- Tactical Master's swap and the features that ride on a mastery in use
  (Battering Roots, Spiritual Protectors, Rot and Violence, Shalamayne) are
  not modeled.
- An item's defense picked when attuning, at dawn or at a long rest gives
  none, where its data tags every option (its `wornTags` row takes them
  away): Nightbringer's immunity, and the resistance of Wyrmreaver Gauntlets
  and the Staff of Light and Shadow. A pick would give the one chosen.

Done when: edition-specific golden characters cover each automated rule.

### Class and rest audit

- Not verified as a whole: subclass lists, replacements, Magical Secrets style
  picks, feature gating and replacement, multiclass rounding and
  proficiencies, and each edition's rest policies beyond the tested rest
  module (`src/features/sheet/rest.ts`).

Done when: representative 2014 and 2024 single-class and multiclass fixtures
pass expert-reviewed expectations.

### Prose automation

The data audit counts the prose scanner's confident disagreements with the
saved judgments (`scripts/data-judgments.json`) against a per-tag ceiling in
`scripts/data-audit-budget.json`.

- The disagreements are not yet worked down to zero.
- Curated entries get no such comparison.
- The sheet shows no confidence or provenance for what prose gave it, and
  offers no way to correct it there.

Done when: curated entries are measured the same way, and the sheet says where
a number read from prose came from.

### Check and initiative bonuses in prose

`proseScanFeature` reads the standing bonuses prose states (half proficiency,
initiative, named checks, passive Perception); the curated rows override it.
`bun run data:judge -- --report bonus` lists the cases by type.

- Bonuses that need a trigger stay out until rolls can take a toggled bonus:
  Frost Rune, Emissary of Peace, Mantle of Whispers, Hide in Plain Sight,
  Hearth of Moonlight and Shadow, Armor of Magical Strength, Improved
  Abjuration, Spell Breaker.

Done when: rolls take a toggled bonus for the triggered features.

### Advantage on the character's own rolls

The `rollAdvantage` rows (`src/rules/cast-guidance/roll-advantages.json`) set
it or offer it in the roll prompt.

- Extended Spell (concentration saves) and Tokens of the Departed
  (Constitution saves) have no row.
- The 2024 Danger Sense still holds while Incapacitated.
- The Workshop's Advantage and Added die cards name one kind of roll and one
  ability, and keep a filter they cannot show (skills, a range, several kinds)
  as written until the player picks a kind.
- WoW class reskins read no row.
- Cloak of Flies (advantage beside disadvantage) and the Dhampir's bite are
  left out.
- Tool checks (the Fisher's tackle) name no roll on the sheet.
- Save advantages show only in the HP chip's Defenses sheet, so a character
  with no damage defense (a Halfling's Brave alone) sees them nowhere outside
  the roll.

Done when: a concentration save offers every advantage that may hold, and save
advantages show without a damage defense.

### Dice, bonuses and rerolls the character's features add to their own rolls

The `rollExtra` rows (`src/rules/cast-guidance/roll-extras.json`) add free
dice, paid extras, rerolls and sets (`src/features/sheet/rollPrice.ts`,
`src/dice/reroll.ts`). Death and concentration saves are settled as they land,
so nothing is offered after them (Luck still rolls on them).

- Left to the player: Portent's once a turn; what grants Heroic Inspiration
  (Human Resourceful, Heroic Warrior, Musician); the free rerolls' limits (once
  a Rage, once a turn); Draconic Disciple's use, spent only once it turns a
  failure into a success; Tides of Chaos's refill on casting a spell (a pip
  tap).
- Heroic Inspiration on damage and other dice, and on death and concentration
  saves.
- 2014 Stroke of Luck's miss turned into a hit, and Starry Form Dragon on
  concentration saves.
- Reliable Talent on tool checks, and the 2014 one on other checks that add
  the proficiency bonus (no roll on the sheet says so).
- Sets from spells and items: Glibness, Moment of Prescience, Zone of
  Amicability, Harp of Gilded Plenty, Scholar's Anchoring Bangle.
- A d20 set or rerolled after the roll landed sets off no natural 20 or 1
  moment. A natural 1 set or rerolled into a hit offers no damage, which its
  chip still rolls, nor the dice its natural 1 took off (Bardic Inspiration).
- A reroll rerolls the d20 alone, never an effect's die (Bless) with it, and
  one that lands an attack on a natural 1, 20 or crit takes off what is not
  added yet, as the roll itself would.
- Rerolls of damage and healing dice (Great Weapon Fighting, Savage Attacker,
  Piercer, Empowered Spell) and of other creatures' rolls (Bountiful Luck,
  Chronal Shift, Bend Luck); Curving Shot, which rerolls against another
  target.
- No price or moment the sheet can count yet: Focused Aim's 1 to 3 points,
  Saving Face's count of allies, Fighting Spirit and Feinting Attack (they last
  the turn or add damage), Grappling Strike (needs a hit first), Symbiotic
  Being (Hit Point Dice) and Zhentarim Ruffian (Heroic Inspiration), which no
  pool counts, and Vedalken Tireless Precision, whose die goes with
  proficiencies it picks.
- A use kept on a failure (Tactical Mind, Psi-Bolstered Knack) comes back only
  when the player takes the die off.
- Taking off a reaction-paid extra after a New turn and another reaction gives
  that newer reaction back too, since the turn keeps no count.
- Arcane Deflection's AC part and its cantrip-only turn after; 2024 Lucky's
  disadvantage on attacks against the character; the dragonmark intuitions'
  tool checks.
- The Workshop's Paid extra and Reroll cards name one kind of roll and one
  ability, never a death or concentration save alone, and keep a filter they
  cannot show and a pool's die (`poolDie`) as written. Neither is offered on a
  condition's or a spell's card.
- An entry's second paid extra on a roll is never offered beside its first,
  nor a second reroll of the same die (one per source, `src/engine/playRules.ts`),
  and no card says so. Nor does a card say when nothing pays for an extra paid
  with its use, which the prompt then never offers.

Done when: each extra and reroll left out has a price and a moment the sheet
can count.

### Skills granted only in prose

Curated rows (`src/rules/cast-guidance/curated.json`) give every class and
subclass skill granted in prose alone, as rebuilt on 2026-11-07; grants that
last only until a rest or for one use are left out on purpose.

- Four race traits grant a lasting skill only in prose and show nothing:
  Ancestral Legacy (the Dhampir and the Reborn), the Khoravar's Skill
  Versatility and the half-elf's Aquatic Elf Descent variant.
- A class's Expertise still offers a skill another feature already doubles (a
  Scout's Survivalist skills, another Expertise's picks) with no cue.
- A feat's Expertise taken at an ability score improvement is asked before
  the subclass.
- Deft Explorer and Scholar (2024 Wizard) give expertise in prose and show no
  pick.
- A pick that replaces a skill already held (Royal Envoy, Arcane Archer Lore
  AU) reads only what is collected before it: a later class's pick of that
  skill shows the "already proficient" cue, a later fixed grant shows
  nothing, and neither opens the replacing pick.
- The languages and cantrips beside these grants stay in the card's prose, as
  do the 2014 Blessings of Knowledge's languages.

Done when: the four race traits show their skills, or this section says why
each is left out.

### Armor, weapons and tools granted only in prose

Curated rows give the class and subclass armor, weapon and tool proficiencies
and the five unarmored AC formulas granted in prose alone, as rebuilt on
2026-11-07.

- The Kensei's weapons, which grow in number at Monk 6, 11 and 17 and become
  monk weapons that attack math would have to follow.
- The sidekicks' simple and martial weapons, shields and the Expert's two
  tools, which depend on the creature's stat block.
- The languages in the same sentences (the Rune Knight's Giant, the
  Mastermind's two), the hit points of the 2024 Draconic Resilience and of
  Immortal Durability, and the College of Spirits' Guidance cantrip.
- An unarmored AC is offered whatever is worn, and a shield adds to it, so
  College of Dance and Immortal Durability, which allow no shield, read high
  with one.
- The TCE Bladesinging pick offers a weapon already held with no cue, and its
  list includes Staff and Wooden Staff, arcane foci that carry a weapon
  category.
- The artificer class's own "one type of artisan's tools of your choice" is
  words in the class data, so it never counts.

Done when: the Kensei's weapons show as picks by Monk level, and an unarmored
AC drops out while armor or a disallowed shield is worn.

### Speeds, saves, scores and defenses granted only in prose

Curated rows and standing rows (`src/rules/cast-guidance/standing.json`) give
the standing numbers class and subclass prose states.

- Forms, reactions and features for a minute or an hour: Starry Form, Umbral
  Form, Form of Dread, Swarming Dispersal, Invincible Conqueror and the like.
- The 2024 Wild Heart's Rage of the Wilds and Power of the Wilds, chosen each
  Rage.
- Drakewarden's resistance while the drake is summoned.
- Soul of the Forge's +1 AC in heavy armor and Stormborn's flight outdoors (no
  state for either).
- The 2014 Second-Story Work.
- The 2014 Nature's Ward's charm and fright immunity against elementals and
  fey alone is a cue (an immunity would hold off every charm and fright).
- Lunar Empowerment's Crescent Moon resistances (no lunar phase state).
- Superior Mobility's +10 on a climb or swim speed of its own number.
- The WoW Shaman's Rage action starts no Rage effect, so its Rage-held rows
  (Mindless Rage, Primordial Bond) never switch on.
- Devil's Sight shows as a sense of its own.
- An ally's Aura of Protection in play adds to the paladin's own instead of
  the higher counting.
- The 2014 Monk's level 9 Unarmored Movement and the 2014 Feral Senses stay
  prose.

Done when: every standing speed, save proficiency, score, sense and defense in
official class and subclass prose reaches the sheet, and same-named auras do
not stack.

### Damage riders granted only in prose

- The 2024 Agonizing Blast is repeatable, but the invocation picker takes an
  option once, so one cantrip gets it; its pick lists every Warlock cantrip,
  since a spell query cannot ask for one that deals damage.
- Empowered Evocation always takes the first damage roll (Ice Storm's
  bludgeoning, not its cold).
- Brutal Critical and Savage Attacks skip an unarmed strike's die (a monk's,
  Tavern Brawler's) and a natural weapon's (Horns, Claws).
- A cantrip a feat gives (Magic Initiate's) is no class's, so Potent
  Spellcasting skips it.
- A spell chip shows the bonus in its dice but not what adds it.
- Once-a-turn riders (Divine Strike, Primal Strike, Tasha's Blessed Strikes,
  Divine Fury) wait for roll offers.

Done when: every always-on damage rider in official class and subclass prose
reaches the attack and spell chips, and the once-a-turn ones are offered at
the roll.

### Upcast dice in higher-level text

A spell's rolls grow with the slot by its upcast tags, or by the step its text
states (`src/data5e/entries/upcast.ts`).

- Eleven levelled spells still roll their printed dice at every slot: two
  rolls of the step's die (Enervation, Festering Blast and Negative Energy
  Flood in AU, Emberstorm and Rune Strike in WoW), two steps (Leeching
  Strike, Moonfire, Sigil of Flame), a cap (Throw Glaive), extra healing a
  target regains (Tranquility), or a step per size (Animate Objects, 2024).
- Holy Nova grows its damage but not its healing.

Done when: every levelled spell whose text grows its dice rolls the grown dice
at each slot.

## Homebrew, imports and the Workshop

### Origin fields

`src/features/workshop/originFields.tsx` and
`src/features/workshop/editors/SubraceEditor.tsx`.

- A species' senses beyond darkvision and blindsight are not edited (the
  engine does not read them).
- A copy of an official item with a built-in spell row still casts the row's
  spells, not the edited list.
- No box writes a speed "as fast as walking" (one read is kept).
- A subrace trait cannot be marked to replace its species' trait of that name
  (`data.overwrite`, kept when read).
- A copy of a subrace cannot hand a field it replaces back to its species
  (emptied, it is none).
- The subrace links leave the species editor without the unsaved-changes
  question, as the subclass links do.
- Two subraces of one name in one collection clash, whatever species each
  names.

### Class, subclass and background fields

`src/features/workshop/classFields.tsx` and the class, subclass and background
editors.

- The optional features' column sits beside the book's own (a Warlock's
  Invocations Known does not follow it).
- A subclass's own number columns other than its spells show, but are not
  edited.
- A background's spells added to a list by spell level are kept as written.
- Starting gear in words alone (`default`) gives way to the item list once
  edited, and the book's words for a kit go once its gear changes, and do not
  come back if it is changed back.
- The multiclass fields read only `requirements`: a 2024 class shows no scores
  there while the Build tab shows its primary ability, scores typed there take
  its place on the sheet, and a copy of a 2024 class cannot say it needs none
  (cleared, it falls back to the primary ability).
- Homebrew with both `requirements` and `primaryAbility` is read by its
  requirements.

### Editor speed

- A change to any box re-renders the whole editor: `WorkshopPage`'s `change`
  is a new function on every render, and `FeatBody` and the species editor's
  `OriginParts` hand each field a new closure. A stable `change` and memoized
  sections would skip that work.

### Fight Club 5e imports

- Spell captions (mostly Fight Club's own omissions) and language oddities.
- A trait offered in place of another ("Variant: Aquatic", "in place of Skill
  Versatility") gives no speed, since the race lists both.
- `printingOf` does not reach the `spellRest` rows (keyed by the granting
  origin) or the `wornTags` rows.
- A name Fight Club words its own way beyond what `officialName` undoes names
  no official entry; about 45% of marked items resolve, mostly missing magic
  variants such as `Battleaxe +1`.
- Granted spells left as text: picks a table decides (Strixhaven Initiate, the
  Adept feats' slot-level tables), a count that grows with the proficiency
  bonus (Ritual Caster), a list another feat chose, and a spell cast without
  "can cast".
- Choices read from prose leave out a grant a condition or a table decides
  (Githyanki's pick each long rest, the lineages' "if you don't keep" skills,
  Crafter's Fast Crafting table, House Agent's house table), a race that
  splits Draconic Ancestry into one race per colour with its own `<resist>`,
  and a second trait's weapons when an earlier trait grants some.
- Items leave out a bonus a `<modifier>` understates (Sunsword), a 2024
  weapon's mastery when its text has no Mastery line (Thunderous Greatclub),
  firearms' Reload (read as Loading), and a bonus or defense in a list that a
  state or a choice heads (a vestige's Dormant State).

### Moving or renaming an entry

`src/db/repoint.ts` (ADR-002 E5).

- Saved history snapshots, the save journal and creator drafts keep the old
  identity.
- References inside the player's own entries (`_copy`, `basedOn`, a
  background's `feats`, `additionalSpells`, `{@spell}` and `{@classFeature}`
  tags), and imported files' subclasses and subraces of a moved or renamed
  class or race, are not followed or listed.
- On a rename, picks keyed by a name alone (`:feature:` segments, an optional
  feature's label) and one turn's marks are lost, while a pack change naming a
  feature by its class's name alone (`Second Wind|Fighter`) and names in play
  (a condition, a concentration) follow it even when they meant another
  book's entry of that name.
- Picks under a prefix two entries of one name and book share (an optional
  feature's under its host feat's `feat:`, a subrace's under `race:`) stay
  with the entry the prefix is named for, so when only one of the two moves
  the other's picks can be lost.
- An open tab with unsaved edits that keeps its own copy after the save
  conflict brings the old identity back.

### Changes to the books, and each character's view

ADR-002 E3, E4 and U10.

- Official entries that copy a changed one, and the expanded versions of a
  changed race or subrace, still read the book's.
- Aid's + Effect amount is the catalog's, not the spell's.
- A file switched off on the device but on for a character merges after the
  files switched on, so it loses a name tie with them, and an entry it shares
  with one is listed twice in that character's pickers. Its rule pack lists
  after the device's packs, and its subraces' versions read the race without
  the player's change to it.
- Copies of a changed entry keep the version they were copied from, whatever
  the character's switch.
- A class or subclass is changed feature by feature, not whole, and a
  subclass's features have no Library page to change them from.
- The book's own mechanics are one Keep or Remove (the "Also does what" box),
  not a row each with what the sheet counts.
- No character count ("Hild has Aid prepared") and no Try it on for a change.
- A condition the app counts by its own rules (Poisoned) cannot be changed.
- The Workshop's list of your entries shows only kinds with an editor, so a
  change to a class feature is found again from its Library page alone.

### Collections and select mode

ADR-002 U6, U8 and U12.

- No single Everyone, Some or Off control (a device switch and a chip per
  character instead), no queue of entries kept as text, no update delta ("2
  added, 1 changed"), no Undo after Keep yours or a delete, no check of a link
  for a newer copy, and no renaming a collection.
- Needs a look cannot give back the player's words when an update rewords the
  very text a change's `_mod` step replaced, so the page offers Use the
  collection's and Change it in the Library.
- A move has no Undo, and a move from several collections is one write per
  collection, so one refused leaves the others moved.
- An export from select mode leaves out changes to the books.
- Undo after a delete puts whole files back, so any later change to one of
  them ends the offer.
- The who-uses list shares a move's blind spots (history snapshots, creator
  drafts), and names every character with a subrace or subclass of that name
  and book, whatever its parent.
- Where a collection holds two entries of one name and book (only a
  hand-edited import does), a delete takes the first.
- No long press to start selecting, no sort, and Collections has no select
  mode.
- A collection of your own with a name and source id of your choosing is made
  only by Move's "Start a new collection".
- A stored row with no id is named on the shelf, but nothing can delete it.
- A damaged or nameless entry in a collection of your own is not listed, so it
  cannot be deleted alone.
- A book in more than one file has no "also in" caption.

### Rule packs and the Rules shelf

ADR-002 U9 and U11.

- No links to one rule or one pack (`?rule=`, `?pack=`).
- A pack's review lists its replaced entries without what is below each.
- A pack's source is unique only on the device that wrote it, so two players'
  packs can share a code.
- A pack's row says only whether it came from a link, since a written pack
  keeps its key through export.
- A screen other than the rules that holds the registry misses a pack change
  until it remounts: `invalidateRegistry` tells no mounted reader.
- A pack clash shows only in the Rules page's Order sheet and a pack's review,
  with no banner on a page.
- No Changed mark on list rows (the spell list, the Library). A feature card
  the sheet builds anew (a race's traits, a feature whose text a card writes)
  gets no mark, and a trait a change adds shows the book's whole text. A
  subclass's sheet has the mark but no book's version.
- The Library and search read the device's data, not a character's view.
- House rules stay under Identity on the Build page.
- A picker's offer names the device's settings and the character's switches
  together when both hide books, with one count for both.
