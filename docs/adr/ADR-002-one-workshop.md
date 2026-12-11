# ADR-002: One Workshop, building the redesign

- **Status:** Accepted, 2026-11-18, by the owner. Built in full: 24 phases in six waves, #371 to #404, the last merged 2026-11-21.
- **Supersedes in part** [ADR-001](ADR-001-homebrew-workshop.md): it builds on ADR-001 and replaces three of its choices, the Homebrew page as the way in, the Builder, and table rules in Settings. ADR-001's D1 to D6 still stand.
- **Design history:** the owner's ADR page, <https://claude.ai/artifact/Qj9uPFtr1nDdZJcCyj12wf>, and its mocks on the One Workshop canvas, <https://claude.ai/artifact/1C5EoxPmkG3QDC6UQDTm2T>. Both are archived and private to the owner; this file is the record.

This is the decision record: the context, the decision, the options weighed and the build plan. It defines the ids the code cites: "ADR-002 D7", the phases ("ADR-002 U11", "E4"), the canvas boards ("board 4"), the questions ("question 1") and the bug numbers ("suspected bug 10"). The design page was written from the code on main at 6531429 on 2026-11-18.

`src/features/homebrew/` kept its name after the Homebrew page went: it now holds the Workshop's import layer (import formats, file, link and text import, the import preview, the pack review sheet, the converter hand-off) and three editor helpers (`itemFields.ts`, `spellGrant.ts`, `pickWords.ts`), used by `features/workshop` and `features/characters`.

## Context

The owner asked for one place, the Workshop, for their own content, their changes to the books, and imported collections (Fight Club 5e compendiums, JSON homebrew), with every rule the engine supports writable there. The One Workshop canvas drew it on 13 boards. What the code said at 6531429 shaped the plan more than the boards did:

- **An entry was known by its name and source** (and some types by their parent). Official data won a tie, then the earliest homebrew file. A Workshop copy got the source `MyHomebrew`, so it sat beside the book entry, and characters holding the book entry never saw it.
- **A rule pack's patch changed effects only.** The sheet reads spell text, range and duration straight from the registry, never through `mechanicsOf`, so a patch could not reach them.
- **A file was on or off for the whole device.** A character's own source list filtered pickers only and meant "only these books", so it could not say "everything except this one" without hiding books added later. A pack's Apply to was written into the file's own JSON.
- **A file's id was a hash of its content.** A changed file landed beside the old one, which kept winning ties, and pack settings tied to the old id were lost.
- **Nothing re-pointed a character.** A rename or a move between files cut the entry from every sheet that had it.
- **The engine ignored some things editors would write:** backgrounds' `castGuidance`, moments on homebrew conditions, a stored `spellListAdd`, and an item's attack, damage, spell attack and spell DC bonuses, Strength requirement and Stealth.
- **Every effect card was in one 2,539-line `EffectCards.tsx`** that six editors imported.

On 2026-11-18 the owner picked C on board 6 (Change for your table and Make one like it), B on board 10 (table rules on the Workshop's Rules shelf), The books in Collections, and a Hammer tab.

## Decision

- **D1. One tab, and the old pages go last.** The Homebrew tab became Workshop, with the Hammer icon. Its home has three shelves under one search: Yours, Collections and Rules. A collection page replaced the Builder and the file cards, one Import sheet takes a file, a link or pasted text, table rules moved to the Rules shelf (Settings keeps a row that opens them), and Content sources became The books. The old pages were deleted in the last phase, once every job they did had a new home, so nothing was unreachable along the way. As built, an old `/homebrew/edit/<id>` address opens that collection's page, and anything else under `/homebrew` the Collections shelf (`app/OldAddress.tsx`, which records when to remove it).
- **D2. Change for your table is an entry in the book entry's place.** A change is an entry with the book entry's own identity, stored as changes only (`_copy`, `_mod`, `basedOn` and a fingerprint). The registry puts it in the book entry's place, so every character holding the book entry gets it, with no reference to rewrite. A change to a class feature such as Rage also matches its class and level. Only the Changes to the books collection (a role the app sets on its row, never one a file can claim) and a rule pack's own list of replaced entries may replace a book entry; the import preview names each one before anything lands. An imported file that declares a book cannot rewrite that book's entries. A pack's patch applies on top of a change, as on a book entry. The same layer keeps a fix to an entry from an imported collection: an update replaces what is underneath and the change stays on top, and if both touched one field the entry goes back to Needs a look.
- **D3. Each character has its own collection switches** (`CharacterDoc.sourceSwitches`), over the device's choice and meaning "everything except these", so a book added later still shows. A collection off for a character drops out of that character's pickers; an entry already on the sheet keeps counting. With Changes to the books off for one character, that character's view of the registry (`data5e/registryView`) picks the book's version. A character's old "only these books" list keeps working.
- **D4. A collection keeps its identity through an update.** Each stored file has a key that survives a new content hash (its link, else its first source and file name); importing a file with the same key updates that collection in place, keeping its switch, its place, its pack settings and the changes on top. A pack's Apply to and order live on the stored row, not in the file's JSON, in every place that reads them. A collection made in the app gets its own source, and Saves to never asks for a short code.
- **D5. Moving or renaming an entry keeps it on every sheet.** A move gives the entry its new collection's source, so each collection keeps one source and its per-character switch stays exact. In the same transaction, a walker (`db/repoint`) rewrites every character's references and choice keys from the old identity to the new; a rename uses the same walker. The player's own packs' patch targets follow; imported packs that name the old entry are listed on the move sheet.
- **D6. Effect cards by file.** `EffectCards.tsx` was split into `workshop/cards/`, one file per group of board 4 (abilities, defenses, movement and senses, attacks, spells, rolls, actions, words), found by file name like the editors. `EffectCards.tsx` kept its exports. Each card reads as a sentence with blanks, with the five modifiers (Only while, Grows with level, Rules version, Counts when, Lasts) offered only where the engine reads them.
- **D7. The engine reads what the editors write:** backgrounds' effects through `mechanicsOf`, moments on backgrounds and homebrew conditions, a stored form for `spellListAdd`, and an item's attack, damage, spell attack and spell DC bonuses, Strength requirement and Stealth disadvantage. Weight waits for encumbrance.

## Options weighed

- **D2, a widened patch.** The board 6 note said pick C needed pack patches widened to spells, text and range. Not chosen: the sheet reads those fields from the registry, not through `mechanicsOf`, so a patch cannot get there. An entry in the book entry's place reaches every reader with no change to them.
- **D5, keeping the old source on a moved entry.** No character would need rewriting, but two collections would share a source, and turning one off for a character would turn off part of the other. Not chosen.
- **Question 1, no per-character changes.** Without E4, changes would reach every character while the collection is on, board 11 would lose that one switch, and a rule pack's changed entries would reach every character rather than those it applies to. Not chosen.
- **Question 2, one raise up front.** Raising the CSS and initial JS lines once in E1 was the other way. Not chosen.

## Questions, answered 2026-11-18

- **Question 1:** can Changes to the books be off for one character? Yes, so E4 was built.
- **Question 2:** how do budget raises work? A phase that measured over a bundle budget line raised that one line to about 20% over its measurement, in its own commit, and said so in its PR. (On 2026-11-21 the owner set a new rule for later PRs: measured size plus 10%.)

## Canvas boards

Code cites the canvas by board number: Main (five places become one tab), Fixes (the bugs below), 1 Home, 2 Make, 3 Editor, 4 Effects (every effect kind and its card), 5 Types (fields no editor showed), 6 Change for your table (C picked), 7 Import, 8 Collections, 9 Manage (select, move, export, delete), 10 Rules (B picked), 11 Character (the Build page's Content row).

## Bugs from the Fixes board

"Bug N" and "suspected bug N" in the code are this board's numbers, and the phase that took each. Bugs in pages U12 deleted went with them, except 3 and 6, which lost or misplaced data in the weeks before. Each suspected bug got a test that failed before anything was fixed; one that passed was struck.

| Bug | | Phase |
|---|---|---|
| 1 | The Builder said classes must be imported as JSON | U12 |
| 2 | "Open in the Workshop" landed on the Workshop home | U12, tested in U6 |
| 3 | Cancelling the second question still made the collection | F1 |
| 4 | The Builder's view link looked in the wrong place | U12, tested in U6 |
| 5 | The Library offered Edit on book entries it cannot edit | F1 |
| 6 | The Builder deleted with no confirm and no undo | F1 |
| 7 | No card wrote one bonus for every attack | F2 |
| 8 | Tapping a species size dropped the big ones | F1 |
| 9 | (struck: the Workshop home's add buttons are named) | F1 |
| 10 | The item editor's Name box had no label | F3 |
| 11 | The homebrew file row cut off at phone width | U12, tested in U6 |
| 12 | "source: MyHomebrew" was shown to players | U12 |
| 13 | Turning off "Also does what" kept the old changes | F3 |
| 14 | The Saving throws card could not pick saves | F2 |

| Suspected | | Phase |
|---|---|---|
| 1 | A spell's target effects offered kinds play refuses | U5a |
| 2 | An equipped homebrew potion counted all the time | E6 |
| 3 | Card selects might misread values outside their list | F2 |
| 4 | One bare spell name broke an item's charges | F3 |
| 5 | Yours rows forgot which file an entry is in | F1 |
| 6 | A class's Start from dropped the file | F1 |
| 7 | A broken Workshop link showed a bare Not found | F1 |
| 8 | Two collections named HB were ambiguous | E1 |
| 9 | A changed file landed beside the old one | E1 |
| 10 | Pack review wrote into imported files | E1 |
| 11 | The condition editor offered Hit points | F2 |
| 12 | A line in the future work notes was out of date | F1 |

## Build plan

Within a wave every file belonged to one phase; a file handed on across waves made the later phase need the earlier. A phase started when the phases it needed had merged, not when its whole wave could. Every phase proved itself the same way: `bun run check`, then a build and the bundle budget on a branch synced with main; rules-diff for E3 and E6; screenshots at 375px in both themes for anything visible; and a reviewer on the diff.

| Phase | What it built | PR |
|---|---|---|
| F1 | Fixes in pages that stayed | #371 |
| F2 | Card fixes and the "ability score is at least" card | #373 |
| E1 | Collection rows and file identity (D4) | #381 |
| E2 | Collection switches per character (D3) | #377 |
| U1 | The Workshop tab and its home | #380 |
| U3 | Effect card files and the sentence face (D6) | #384 |
| E3 | Changes to the books (D2) | #389 |
| E5 | Move and rename keep characters (D5) | #388 |
| F3 | Item editor fixes | #386 |
| U2 | The Make sheet and the editor shell | #390 |
| U4a | New cards: abilities, defenses, movement | #387 |
| E4 | Changes per character: each character's view of the registry (D3) | #393 |
| E6 | Engine reach (D7) | #396 |
| U7 | One Import sheet | #392 |
| U4b | New cards: attacks, spells, rolls, actions, words | #401 |
| U5a | Spell fields | #391 |
| U5b | Species, subrace, feat, optional feature and item fields | #395 |
| U5c | Class, subclass and background fields | #400 |
| U6 | The collection page and The books | #399 |
| U8 | Select, move, export and delete on Yours | #398 |
| U10 | Change for your table and Make one like it | #394 |
| U9 | The Rules shelf | #403 |
| U11 | The Build page's Content row and the Changed badge | #402 |
| U12 | The old pages go | #404 |

Each phase's PR body holds its hand-over: what it built, what it left out, and the sizes it measured.

### How the phases stayed apart

- **The busiest files were passed along in order:** `WorkshopPage` from F1 to U1, U2 and U10; `registry` and `normalize` from E1 to E3; `homebrewRepo` and `characterRepo` from E1 to E5; `engine/types` from E2 to E6; `castGuidance` from E3 to E6; `EffectCards` from F2 to U3, whose card group files went to U4a and U4b; `WorkshopHome` from U1 to U7 and U8; `routes` and the E2E baseline from U1 to U12; `rulePack` and `PackReviewSheet` from E1 to U9.
- **Exports stayed put while others still imported them:** U3 kept every `EffectCards` export, U7 kept the import preview's until U12, U9 kept `RuleSheet` and `HouseRulesSection`, and E1 kept `createEditable`'s signature.
- **Pages by stub.** U1 made the collection and rules pages as stubs so the home's links worked; U6 and U9 filled them, so main never had a dead end.
- **Tests followed their file**, and a phase added a new test file rather than edit one another phase owned.
- **Historical:** the file ownership list (`ownership.json`) and its checker (`check_owners.py`) were build-time tooling beside the design page, never in this repository; they checked the plan at 6531429 (24 phases, 207 files, no file shared within a wave) and have no use now the build is done.

## Size

The plan estimated about 110 to 180 KB of precache and total JS for the lazy Workshop pages, less 35 to 45 KB when U12 deleted the old pages, and 7 to 12 KB of new CSS, which was the line most likely to need a raise (question 2). The PR bodies hold what each phase measured.

## Left out of this build

- Creatures and companions, and magic item variants.
- Pack cues at level up, attack, save and check; moments on spells.
- Reading other kinds' mechanics from pasted text: pasted text fills Text, and the spell reader stays the only one that fills fields.
- Weight and encumbrance.
- The release data seam (`DataSource`); The books page is where it would show.
- Screens the canvas did not draw were built to the drawn pattern, with screenshots in their PRs.
