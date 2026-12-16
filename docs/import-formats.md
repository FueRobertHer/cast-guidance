# Import formats

The Workshop's Import sheet imports 5etools homebrew JSON,
and convert files from other apps into that same JSON as they come in. The app
stores and reads only the 5etools shape, so a converted file is homebrew like
any other: it can be turned off, deleted and downloaded. (Source of truth:
`src/convert/`, `src/features/homebrew/importText.ts`,
`src/features/homebrew/convertImport.ts`, `src/features/workshop/ImportSheet.tsx`.)

## Three ways in, one collection

The Workshop's Import sheet (ADR-002 U7) takes a file, a link or pasted text,
reads each into the same preview, and lands it through the same path
(`homebrewRepo.commit`). What it lands is a collection, shown under
Collections.

- **A file** is read as below. A compendium may be far larger than a JSON file,
  since the converter reads it as it streams.
- **A link** is fetched over https from the hosts the app may read
  (`HOMEBREW_FETCH_ORIGINS`, checked by `checkHomebrewUrl` in
  `homebrewUrl.ts`; a GitHub file page is read as its raw file). Any other
  link is refused before a request is made, with "Bring it in as a file" to
  save it and pick it.
- **Pasted text** that starts with `{`, or reads as XML, is a file, held to
  the JSON file limit. It is stored under a name made from what it is: its
  first source's title (`Tidewater Grimoire.json`), else that source's id,
  else `Pasted homebrew.json`, and a compendium as `Pasted compendium.xml`. The
  name never holds the time, so pasting a file again names it the same.
  Any other text is one entry's words: it opens the Workshop's editor for the
  kind picked ("These words are"), seeded with the text, and saves nothing on
  its own.

### When an import updates a collection

The same content is the same file whichever way it comes: the stored row's
id is a hash of the content alone, so the preview says it is already here. A
changed copy updates the collection it is a copy of, in place, keeping its
switch, its place in the merge order and its pack settings, when it has that
collection's key (`collectionKey`, `src/db/homebrewOrder.ts`; ADR-002 D4):

| The file | Its key |
| --- | --- |
| Made in the app, stamped with `_meta.castGuidanceCollection` | `made:<that id>` |
| One book of a compendium stored a book at a time | `book:<source>\|<file name>` |
| Brought in by a link | `url:<the link>` |
| Any other file | `file:<first source>\|<file name>` |

So a changed copy updates when it comes the way the first one did: by the same
link, or as a file (or pasted text) with the same first source and file name.
A changed copy brought in another way lands beside the first one, since a link
and a file are keyed apart.

`_meta.castGuidanceCollection` is a string (a uuid) the app writes into the
`_meta` of a collection it makes, and keeps through every save, Download and
character export. A file made anywhere else need not have one. Only a short
(at most 64 characters), non-blank string is read.

## What a rule pack replaces

A rule pack (`_meta.castGuidance`, see `docs/rule-sets.md`) may list entries
its own versions take the place of, in `replaces` (ADR-002 D2):

```json
"_meta": {
  "sources": [{ "json": "TBL", "full": "Our Table" }],
  "castGuidance": {
    "v": 1,
    "replaces": [
      { "type": "spell", "name": "Aid", "source": "XPHB" },
      { "type": "classFeature", "name": "Rage", "source": "XPHB",
        "className": "Barbarian", "classSource": "XPHB", "level": 1 }
    ]
  }
},
"spell": [{ "name": "Aid", "source": "XPHB",
            "_copy": { "name": "Aid", "source": "XPHB", "_mod": { "…": "…" } } }]
```

- Each entry gives a type a homebrew file holds, a `name` and a `source`, and
  for a subrace, subclass or feature its parent's fields
  (`ENTRY_PARENT_KEYS`). One without them replaces nothing. At most 500 are
  read.
- The pack's content must hold an entry of exactly that identity, written whole
  or as changes with a `_copy` of itself. That entry is no content of its own:
  it is laid over the entry below it, the book's, else the first collection's
  that is on, for the characters the pack applies to.
- The import preview names each one before anything lands, with what it takes
  the place of here, and says when it is not in the pack, or nothing here has
  it yet.

A change also carries `castGuidance.basedOnFields`: for each field it changes,
a fingerprint of that field as the entry below had it when the change was made
(at most 64 are read). When the entry below moves (a new release, an updated
collection), a field whose fingerprint no longer matches is marked Needs a
look, and the change stays on top.

## How a file is recognized

By its text, not its name or content type. Each format the import reads is one
entry in `IMPORT_FORMATS` (`src/features/homebrew/importFormats.ts`): a test
of the file's start (`src/convert/sniff.ts`), the largest file it reads, how it
is read, and what the player calls it. Text whose first character after any
space is `<` is XML, `{` is homebrew JSON; anything else is in no format, and
the import says it cannot read it. Adding a format is adding an entry. XML is
dispatched on its root element (`convertXmlText` in `src/convert/index.ts`):

| Root | What it is | Result |
| --- | --- | --- |
| `<compendium>` | Fight Club 5e compendium (also Game Master 5e, Encounter+) | Converted |
| `<source>`, `<collection>` | Fight Club collection list (names other files) | Refused, with advice |
| `<elements>` | Aurora Builder content | Refused: not yet |
| `<pc>`, `<character>`, `<characters>` | Another app's character | Refused: not yet |
| anything else | Unknown | Refused |

The XML reader (`src/convert/xml.ts`) refuses any DOCTYPE or entity
declaration, and caps size, element count and depth with the same limits as a
JSON import. It recovers from a file that is cut off or has mismatched tags,
and says so in the report, since entries near a break can be missing. A web
page (an HTML listing or a page that links to the file) is named as one.

## Fight Club 5e compendiums

| Element | Converted to | Notes |
| --- | --- | --- |
| `<spell>` | `spell` | Time, range (a 2024 cone or emanation as 5etools writes it), components, duration, classes, saves, attacks, damage dice (including a modifier before the damage type or `"damage equal to / is / increases to / becomes"` before the dice), cantrip ladders (including two-outcome cantrips) and upcast dice (from `<roll>`s, run to 9th level unless the text names a cap such as "maximum 6d10", or from text such as "increases by 1d6 for each slot level above 1st" or "for every two slot levels") |
| `<item>` | `item` | Type, weapon and armor fields (every staff a quarterstaff, as both Dungeon Master's Guides say), rarity, attunement, value, bonuses (and a bonus to AC or to attack and damage rolls its text states for good, when no `<modifier>` gives one), speed, the resistances and immunities its text states while you wear or are attuned to it |
| `<feat>` | `feat` | Category, prerequisite, ability increases, proficiencies and the picks its text offers (skills, tools, languages, weapons, Skilled's skills or tools, expertise), resistances its text states or offers, spells it grants |
| `<background>` | `background` | `<tools>` and `<languages>`; 2024 trait names (`Ability Scores:`, `Feat:`, `Tool Proficiency:`) become fields; skill and tool lines that pick from a list; a feat of a category picked (`A Dark Gift feat of your choice`); spells it grants, and a guild or college table of spells added to a class's list |
| `<race>` | `race` | Size, speed (the tags, and a trait's "you have a swimming speed of 30 feet" in any sentence, unless the trait sets terms on it, passes or is an option), ability, darkvision, resistances and condition immunities (tags and text), a resistance picked from a list or the ancestry table, languages, proficiencies and the picks any trait sentence offers, spells it grants |
| `<class>` | `class`, `classFeature`, `subclass`, `subclassFeature` | Hit die, saving throws, skills to pick, armor, weapons (martial ones of a property as a filter), tools, starting gold, every fixed feature by level as a `classFeature` with an Ability Score Improvement at each `scoreImprovement` level, spellcasting, subclasses, options and the official option lists its features count, Weapon Mastery counts, Expertise at each level it comes, counters, multiclass requirements and proficiencies, starting equipment (see below), and the spells its features, its subclasses' and its options' give; a `<class>` with no `<hd>` adds its subclasses to a class of that name |
| `<monster>` | (left out) | The app does not use creatures |

On items, feats, race traits and background traits, a labeled `<roll>` the
text never shows as dice becomes a line of roll tags at the end, so the sheet
can roll it.

Fight Club has no field for the spells a race, feat or background grants, so
they are read from its text into 5etools `additionalSpells`
(`src/convert/fc5/spellGrants.ts`): a named spell or cantrip (`You know the
thaumaturgy cantrip`, or `can cast jump` when the file or the installed data
has a spell of that name), one of a list, the level a trait gates it at, how
often it is cast without a slot (at will, per short or long rest, a number of
times equal to the proficiency bonus), a pick by level, class list, school or
ritual tag, the spellcasting ability, a lineage's table of spells by
character level (`Level 3 | Command`), and a table of spells by spell level
added to a class's list. A table of options (the 2024 Elf's lineages) grants
nothing on its own. "Always prepared" is `prepared` on a feat or background and
`innate` on a race, as the data writes each. Magic Initiate's "the same list"
becomes a block per class. A pick a table decides (Strixhaven Initiate), a
list another feat chose (Magic Connoisseur), a swap or a fallback is not read,
and the report says so. A background's `Feat:` trait is the feat's text, so its
spells come from the feat.

A class's spellcasting comes from its own `<slots>` rows (not the optional
ones, which are a subclass's): the caster progression they follow (full, half
rounding up or down, third, or pact magic for the warlock's own table when
slots reset on a short rest), its cantrips by level, and the rows themselves
as a spell slot table, so a table no progression explains still gives the
sheet its slots; the report says how it counts with another class, and that
other slots coming back on a short rest are kept as text. How many spells it knows or prepares
is read from its spellcasting feature: a `Spells Known` or `Spells Prepared`
column in a table anywhere in the class, a formula ("your Wisdom modifier +
your cleric level"), a spellbook ("a spellbook containing six 1st-level
wizard spells", two more each level), or a 2014 count in words ("You know
four 1st-level spells", one more "at each level except 12th, 16th"). A spell
whose `<classes>` names a class the file converts (`Witch (Valda)`, by its
whole name) is on that class's list; one the rules have by that name
(`Wizard`) stays the rules' class. Valda's auxiliary levels, one-level
classes taken in place of a class level, convert as classes, and the report
says nothing stops a second level.

A class's subclasses are its choices (`optional="YES"`) named `Label: Name`
(`Martial Archetype: Champion`, `Fighter Subclass: Champion`) where more
than half the choices of that label have features ending in the name
(`Improved Critical (Champion)`, `Level 3: Protector (Bogatyr (HB) [5.5e])`),
or in its last words where the class has a feature named for the label
(`(Ghostslayer)` for `Blood Hunter Order: Order of the Ghostslayer`). Each
becomes a `subclass` whose first feature, at the level it is picked, is the
pick's own text, then one `subclassFeature` per feature. Two picks of one
name whose `Source:` lines cite two books are two subclasses, each with the
features that cite its book; one left with no features of its own is a repeat
of the other. The label is the class's `subclassTitle`, and
the class's feature of that name (or one added where no such feature exists)
opens the choice on the sheet. A subclass is placed by its own `Source:`
line, else by the first of its features that has one, else by the class's
place, in the edition its pick's name marks. Two choices of one label at one
level within a subclass (`Fighting Style: Dueling (College of Swords)`) are
options, except a Channel Divinity (or another `Channel` label), which a
subclass gains all of unless its name still names a group to choose by
(`Channel Arcana: Guided Strike (War Domain)`). A subclass with a spellcasting feature (named for
spellcasting or pact magic, or one ending in `Magic` or `casting` that names
a spellcasting ability) casts by the class's optional slot rows, as the
Eldritch Knight does, and they come back on a short rest when the class's
do. A subclass goes on its class when the class is kept, and on the
installed class when the class is left out as installed (the game data's
own book for that class), so a file of official classes still adds its
homebrew subclasses to them; a subclass the installed data has on that
class is left out like any entry. A `<class>` with no `<hd>` adds its
subclasses to the class of its name in the file, wherever that is, else to
the installed or rules class of that name; what else it holds is listed in
the report.

The spells a subclass's or an option's features give become its
`additionalSpells` (`src/convert/fc5/classSpells.ts`): a table of spells by
class level, as lines (`1st`, a dash, `bless, cure wounds`) or a table
(`Cleric Level | Spells`), and the sentence naming a spell the feature always gives. The
feature's words, not the table's header, say what the table holds: always
prepared (a domain's, an oath's, a circle's, a 2024 patron's), learned (a
ranger's or a sorcerer's), or added to the class's list by spell level (a
2014 patron's expanded list, under whatever header the file gives it). Two or
more captioned tables in one feature are a choice, a named block each (the
2024 Circle of the Land's lands); a choice missing a table it cannot read, or
a second choice in a later feature, stays as text, since the sheet offers one
choice and only whole. A cantrip row (`Cantrip: light`) is a cantrip on an
expanded list. A caster's own table of counts and slots (`Spells Known`,
`Spell Slots`) is no table of spells. A class's own features give only the
sentences (`You always have the Hunter's Mark spell prepared`, `you learn the
light cantrip`), since its tables are its spellcasting and its options. A
note in a cell (`summon aberration (a spell in chapter 3)`) is no part of the
name. A table this cannot place (a pick of two in a cell, a Strixhaven mage's
table by spell level, a table of several columns of spells) stays in the
text, and the report says so. A cast that spends a use, a ritual or ki, a
pick from a list, an invocation's spell and Tasha's "Additional <Class>
Spells" are not read.

A class's or subclass's other choices named `Label: Name`, two or more of a
label, are its options (`Fighting Style: Archery`, `Metamagic: Careful
Spell`): each becomes an `optionalfeature` whose feature type names its
owner and label (`Ember Knight: Fighting Style`), and the owner gets an
`optionalfeatureProgression` for the label. The count by level comes from a
counter of the label (`Fighting Styles Known`), else from the label's feature
("you gain two of the following"; one where it names none) plus each later
feature of the label (`Metamagic (2nd)`). A list the file repeats at a later
level (the Champion's styles at 10th level) adds no picks, and an option
first listed later than the rest needs that level. A label of an official list
(fighting styles but in a 2024 class, Metamagic, invocations, pact boons,
maneuvers) offers that list too, so an installed option left out as a
duplicate is still offered. Options a label names one subclass for
(`Totem Spirit: Bear` beside the Totem Warrior) go on that subclass. An option
two classes list is kept once, on both lists, when both say the same (apart
from the source line, case, spacing, hyphens and punctuation; a sign before a
number counts, and `1, 2` is not `12`), and
needs a level only where each class lists it late (either level, when both
do). Options of one name that say different things are each kept, the later
named for its label (`Aspect of the Beast: Bear` as `Bear (Aspect of the
Beast)`, then numbered: `Archery (Fighting Style 2)`), and a later copy joins
whichever says the same; each prints the official one of the file's name. One
the file also stores as a spell is the first class's copy of its name,
whatever the text and whichever comes first, and keeps that one's
prerequisite, its rule. An option on the file's
own list is kept even when the installed data has one of its name. An
installed class's options go on its official list, and those whose label has
none are named in the report.
Lists the file stores as spells (`Warmage (Valda): Tricks`, `Mystic (UA):
Psionic Disciplines`) go on their class or subclass when a counter counts
them (`Tricks Known`; `Hexes Known` counts `Hexes`, not `Grand Hexes`), and
an official list a counter names (`Eldritch Invocations Known`) is offered
the same way. A choice that is no label's option is listed in the report.

An official list a class's or subclass's features count, where the file
gives no options or counter for it, is offered at the count they state
(`src/convert/fc5/classLists.ts`): a warlock's Eldritch Invocations, a 2024
sorcerer's Metamagic, the Battle Master's maneuvers, the Arcane Archer's
Arcane Shots, the Rune Knight's runes, the Way of the Four Elements'
disciplines, and a homebrew subclass that picks from one of them ("three
Maneuvers of your choice from those available to the Battle Master"). The
count comes from one place: a table column named for the list (`Level |
Invocations Known`), else the feature that first counts them (`you learn
three maneuvers`) plus either the later features that add more (`Additional
Maneuvers`) or, where there are none, that feature's own words for later
levels (`two additional maneuvers of your choice at 7th, 10th, and 15th
level`, `two more at Sorcerer level 10`). Only a bare count names the list:
`two burst maneuvers` and `five master runes` are a homebrew class's own.

A Weapon Mastery feature's table (`Fighter Level | Weapon Mastery`), or the
counts some files give in a line (`2 at level 2, 3 at level 4, 4 at level
10`), become a `Weapon Mastery` column of `classTableGroups`, which the sheet
reads for how many kinds to pick; none is written for the two it assumes. An
Expertise feature whose text gives two more at a later level (`At 10th level,
you can choose another two skill proficiencies`, `At Bard level 9`) gets a
second Expertise at that level, as 5etools gives it, since the sheet asks for
two skills at each; a later Expertise the file gives itself is kept instead.

Fight Club lists Tasha's optional class features (`Primal Knowledge`,
`Harness Divine Power`, `Steady Aim`) among a 2014 class's own, and only
their `Source:` line tells them apart. On a printing of an official class, a
fixed feature whose `Source:` line names another official book is marked
`isClassFeatureVariant`, as 5etools has it, so a character has it only under
the optional class features rule, and then as a pick. It is listed once, at
its first level (Fight Club repeats Martial Versatility at each), and the
class reads nothing from it: no spells, options, counts or Expertise. A name
the class's own book cites too stays the class's, as do an Ability Score
Improvement and a feature named `Additional ... Spells` (Tasha's
`Additional <Class> Spells`: nothing reads its spells, so as a pick it would
give nothing, and it stays text). None are marked when as many of the
class's names as not would be (the class's book, read from its first
feature where its description names none, being the other one). A homebrew
class that borrows an official feature keeps it. A fixed feature whose name
ends in the name of a subclass the class offers (one its choices pick and
name, as above: `Channel Divinity: Fury of the Tides (Oath of the Open Sea)`,
where the file left `optional="YES"` off) goes to that subclass, at each
level it is given, not to every member of the class; one the file also lists
as the subclass's choice is kept once.

Other Tasha's optional features are choices (`optional="YES"`) that are no
list's options: `Favored Foe (replaces the Favored Enemy feature)`, the 5e
compendium's `Cantrip Versatility`. On a printing of an official 2014 class
whose book is sure (as above), one whose `Source:` line names another
official book is a variant too, named as 5etools names it: the closing
"replaces the X feature" clause leaves the name and opens the text, as
5etools has it, so the sheet offers it in place of the feature it replaces. A
later `Deft Explorer Feature` is `Deft Explorer Improvement`, at each level,
taken with Deft Explorer, and Deft Explorer's own text drops each benefit an
improvement holds (`Roving (6th Level)`, with the lines after it), as 5etools'
holds Canny alone; any other repeat is given once, at its first level. A
choice that names a list (`Label: Name`) or a group stays as it was, and so
does a 2024 class's, whose other books' choices are a subclass's the file left
unnamed (Arcana Unleashed's `Curving Shot`). On a printing of an official
subclass, a feature of another official book that names a feature it
replaces, in its name (`Primal Companion (Beast Master, replaces the Ranger's
Companion feature)`) or its text's first line, is the subclass's variant.

A class's `<counter>`s become its resources (a subclass's, those that name
it), keyed as the prose scan keys the feature of that name, so the use count
shows once: a number by level, `%0` as the proficiency bonus and `%1` to `%6`
as an ability modifier (at least one), back on a long or short rest, or on a
long rest and whole on a short rest from the level its rest turns short. A
counter named for an option goes on that option. A printing of an official
class or subclass gets none, its own counting. A counter with no rest is a
number the class tracks: `Spells Known` gives its spells known (a printing's
too, and its subclass casters' when the class casts nothing itself, as the
Fighter's is the Eldritch Knight's), one that counts an option list is read as
above, and any other is reported.

A feature of a homebrew class or subclass (one no official book or free rules
text prints, as a homebrew college of the Player's Handbook's Bard) has its
`<modifier>` tags as effects in its `castGuidance` (the subclass's pick is its
first feature): `speed` a walking speed bonus (out of heavy armor, or of armor
and shields, when its text says "not wearing" them), `ac`, `spell attack`,
`spell dc`, weapon, melee and ranged `attacks`, `initiative` (`+%0` as the
proficiency bonus), and an `ability score` (past 20 as far as its text's
"maximum" says, a hit point maximum aside). Each kind it gives is dropped from
what the feature inherits, so its text's own reading (a "+1 bonus to
initiative" in its words) does not count twice. Tags whose meaning is not
plain are kept as text with a reason: skills and saves at `+%0` (which Fight
Club writes for proficiency and for expertise alike), `hp`, passive scores, a
score its text offers as a choice (the tag is Fight Club's pick), and a speed
or AC whose text names armor no field holds. An official
class's or subclass's features (the free rules text's too) are left alone,
their curated rows or text giving what the tags would; class options are not
read yet.

The class's start notes (`Starting Barbarian`, `Multiclass Barbarian`,
`Becoming a Barbarian as a Multiclass Character`) give 5etools
`multiclassing`: the ability score minimum (`Strength 13 or Dexterity 13` as
any one, `and` as all) and the armor, weapons, tools and skills a later class
gains; a 2024 note with no minimum gives `primaryAbility` instead. The
starting note's equipment lines become `startingEquipment.default`. A minimum
that mixes `and` with `or`, and a skill line the converter cannot read, are
reported.

Every converted entry keeps its full text. What the converter could not read
as rules stays in that text and is listed in the report, so the sheet never
silently drops it.

A choice the text states becomes the pick the official data writes: a skill,
tool, language or weapon "of your choice" or from "the following", in any
sentence of a race trait or a feat ("You therefore have proficiency in one of
the following skills of your choice: …") but an option among others, a table
row, or one after a sentence that sets terms ("Choose one of the following
legacy options"), a resistance from a list or from a
Dragonborn's ancestry table, Skilled's "any combination of three skills or
tools", expertise in a skill already proficient, and a background's
"History, plus your choice of one from among …" line. Where a tag holds
Fight Club's own pick beside such a choice (`<proficiency>History,
Arcana</proficiency>`, a `<resist>` type, a race's `<languages>` without the
trait's "one extra language of your choice"), the choice is read instead; a
skill only the tag names is Fight Club's pick of "one skill of your choice"
when there are no more of them than the text lets you pick. A grant that
hangs on a condition or a time ("Whenever you finish a long rest, you gain
proficiency …", "As a bonus action, you gain") stays text: only the books'
own lead-ins ("Thanks to your memory, you have", "As a forest gnome, you
have") are read past.

Entries the installed game data already has (same kind, name and rules
edition) are left out: the installed copy carries the app's curated mechanics.
Other apps have no subraces, so a race also matches an official subrace or
2024 lineage under the names they give it: `Dwarf, Hill`, `Dwarf (Hill)` or
`Hill Dwarf` for the Hill subrace of the Dwarf, `Elf, Drow` for the 2024 Elf's
Drow Lineage (`src/convert/official.ts`).
Spell entries that only add class lists merge into a spell the same file
defines; ones for spells elsewhere are counted in a warning.

An entry kept from a book the app knows names the official entry it prints
in `printingOf` (`["Lucky|PHB"]`), the way a 5etools class names the class it
reskins in `reskinOf`. When the installed data lacks that book, or the app
has no official data at all, the curated mechanics, spend links and prose
picks written for the official entry reach the copy through it
(`tableUids` in `src/engine/effects/reskin.ts`). An entry from a free rules
text names the book that text takes it from, by the edition its name marks,
else the text's: `PHB` or `XPHB`, `DMG` or `XDMG` for a magic item. An entry
whose name marks another edition than its book's (`Lucky [5.5e]` from the
2014 Player's Handbook) names none, where the book's edition is known: a core
book's always is, a later book's (Heroes of Faerûn) only once official data
is installed, so without it the book is named whatever the mark.
The name is Fight Club's, except where `officialName` (`renames.ts`) undoes
a known rewording: `Fist of Unbroken Air` is `Unbroken Air`, and an
infusion's `(Level 10)` is Fight Club's addition. When a kept class names
an official one, each of its features names the official feature of its
name too (`["Second Wind|PHB"]`); an installed class is left out with its
features.

The converted file declares one source named after the file
(`spells.xml` becomes `FCSpells`, "spells (Fight Club 5e)") and records where
it came from:

```jsonc
{
  "_meta": {
    "sources": [{ "json": "FCSpells", "abbreviation": "FCSpells", "full": "spells (Fight Club 5e)" }],
    "convertedFrom": { "format": "fc5-compendium", "converterVersion": 18, "fileName": "spells.xml" }
  },
  "spell": [ /* … */ ]
}
```

Conversion is deterministic (no timestamps), so importing the same file twice
is caught as a duplicate.

## The report

`convertXmlText` returns `{ json, report }`. The preview shows the report in a
"Converted from Fight Club 5e" section: entries converted, entries left out
(already installed, or twice in the file), file warnings, and up to ten
entries that converted only in part, with why. A file with nothing to add is
refused before the preview, with the reason.

## Checking a converter against real files

```bash
bun scripts/convert-fc5.ts path/to/file.xml --notes
```

It prints the counts, the grouped reasons and the warnings; `--out dir` writes
the converted JSON. Real files stay outside the repo.

The script reads each file as it streams, through the same path as the
import worker (`convertXmlChunks`), so the app's limits apply
(`XML_FILE_LIMITS`, up to 64 MiB) and a community compendium of 50 MB
converts here as it does in the app.

```bash
bun scripts/convert-fc5.ts path/to/compendium.xml --installed
```

By default nothing is left out as already installed, so every entry
converts and the counts are the whole file's. `--installed` fetches a 5etools
release (the pinned one, or `--tag`) and gives the converter the checks an
import in the app gets (`officialChecks`): entries the game data already has
are left out, and a background's feat or a subclass's class points at the
official one. The output is then what an import would add, with one
difference: the app checks against the books the player installed, and the
script against every book in the release. With `--compare` as well, only the
entries left after that are compared, so the answer key shrinks to what has
no official copy in its edition, and a match it does report may be the same
name in the other edition.

```bash
bun scripts/convert-fc5.ts path/to/srd/*.xml --compare
```

`--compare` fetches a 5etools release (the pinned one, or `--tag`) and sets
each converted entry beside the official entry of the same kind, name and
edition, matched as the import's installed check matches them
(`src/convert/compareOfficial.ts`). A subrace is set beside it merged into
its race, as the 5etools site shows "Dwarf (Hill)". Fight Club's SRD files hold
entries 5etools has too, so this is an answer key for the converter, free and
exact. Per field it counts entries that agree, differ, are missing the field
(the official entry has it, the converted one does not: a rule left as text)
or have it extra. A list that differs is also counted by value, so one class
missing from 70 spells reads as one line.

Read alike before comparing: key order and the order of plain lists do not
count, nor does case in text with a space in it; a code or a single word keeps
its case (`V` is not `v`). A value that would agree but for the book a
reference names, or for naming none (`M` against `M|XPHB`), counts as
`source`, apart from both agreeing and differing, since the engine reads some
references with their book. Higher-level text is compared by presence only.

Not compared: fields about the printing or the 5etools site (pages, sources,
loot tables, sound, cross-links, display flags), the text itself (`entries`,
`additionalEntries`, `sizeEntry`), and a race's lore (`age`,
`heightAndWeight`). 5etools' search tags (`miscTags`, a spell's
`damageInflict` and so on) are tallied apart, since the app reads none of
them.

A difference is not always the converter's: the Fight Club SRD files have
their own errors (Flail marked simple, Divine Smite as transmutation), so check
the raw entry before changing a reader. 5etools builds specific magic items
(`Battleaxe +1`) from generic variants, which the app does not expand, so
those find no match.

```bash
bun --tsconfig-override=tsconfig.app.json scripts/fc5-sheet-compare.ts --set srd=path/to/srd/a.xml,path/to/srd/b.xml --out dir
```

`fc5-sheet-compare.ts` checks the sheet rather than the JSON. It converts each
set, gives every converted entry a source of its own so it sits beside the
official one, then swaps it into an otherwise official character at levels 1,
5, 11 and 20 and derives both characters through the engine the sheet uses. A
race, background, feat or equipped item goes on a Fighter; a class option goes
on the class or subclass whose data offers it, compared only at the levels
where either side was offered it. A class is the character's class, and a
subclass goes on the official class from the level it is chosen; both sides
answer their prompts alike, the converted side taking the options of the names
the official side took. It tallies, field by field, where the two
sheets part: scores, saves, skills, AC, HP, speed, senses, defenses, languages,
proficiencies, attacks, spellcasting, resources, actions, features, choices and
warnings. Spells are compared as the Spells tab reads them (caption, save,
attack, rolls at each slot, class lists). Races, backgrounds, feats, items,
spells, classes (at level 5) and subclasses (at level 20) with no official
counterpart are read alone, to show they work at all; class options without
one are not. The header lists the options; `--release`
and `--lookup` name files that cache the fetched data, so later runs stay
offline.
