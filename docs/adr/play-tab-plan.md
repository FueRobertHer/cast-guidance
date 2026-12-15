# Play tab redesign plan

- **Status:** Finished. Round 1 (plan PRs 1 to 11b, decided 2026-12-02) and round 2 (plan PRs 12a to 21, confirmed by the owner 2026-12-06) are merged, the fixes from round 2's final gate followed (#566, #567), and the owner has confirmed the redesign complete.
- **Built:** 2026-12-02 to 2026-12-09, #529 to #568, to the design system's sections ([DS-001](DS-001-design-system.md)).
- **Design history:** the plans were working files named in the PR bodies, `docs/play-tab-redesign-plan.md` (round 1, "the revised plan") and `docs/play-tab-r2-plan.md` (round 2); neither was committed. The mocks are the owner's. This file is the record.

The code cites this plan three ways: a decision as "Play D3", a plan PR as "plan PR 9b" or "Play tab round 2, PR 15", and the design system's text as "Pips README" or "DS seq 81". The PR bodies hold each step's detail, measurements and screenshots.

## Decisions

Round 1's decisions are numbered, and the PR bodies cite D1 to D8. The code cites Play D1, D3 and D5. Round 2 added no numbered decisions: its PRs cite the owner's answers by date.

- **Play D1. Turn-economy marks.** Each turn economy gets a mark: a hexagon for an action, Triangle for a bonus action, Diamond for a reaction, and ChevronsRight for something free or on a hit. This turn shows the three above its tiles, so the card is the key; each action on the Actions card carries its mark, and past four actions a group of casting-time chips narrows the list. Built in #533 (plan PR 4). Two changes from the plan there: the row marks have accessible names ("Action", "Bonus action") rather than being hidden, and the action's hexagon is drawn flat-top (the owner, 2026-12-03), since point up it is the d20's outline. Round 2's PR 15 (#561) made the marks fill while the slot is there to spend and go hollow once used, in place of the words Ready and Used, and put the mark in a rail leading each Play spell row. In the app: `src/ui/EconomyIcon.tsx`, `src/features/sheet/tabs/play/TurnCard.tsx`, `ActionsCard.tsx`.
- **Play D2. Concentration on a spell row.** The plan marked a concentration spell with a square C on both the Play and Spells tabs, with the Brain as the alternative. On 2026-12-05 the owner chose the mocks' Brain (Lucide's, the Concentration toggle's own icon), on both tabs. While concentrating, the row tints, its Brain fills and Cast becomes End. Built in #544 (plan PR 9b).
- **Play D3. The ritual mark.** The plan marked a ritual spell with the word "Ritual" as a tag. On 2026-12-05 the owner chose the mocks' fading cylinder instead: a column rising from a ground circle and fading as it rises, in `arcane`, named "Ritual" for assistive tech (`src/ui/RitualIcon.tsx`). Built in #544. A spell the character can cast only as a ritual reads "Ritual only" (#556) and leaves the row's turn-economy rail empty (#568), since a ritual takes 10 minutes longer.
- **Play D4. Edit in the sheet header.** Below 640px the header's Edit link drops its word and keeps its Pencil and the count of pending choices, so a long name and class line keep their room; its accessible name still says Edit and the count. Built in #530 (plan PR 2).
- **Play D5. One spell card on Play.** Every casting class's spells sit in one Spellcasting card: the slots once at the top (the shared slots, with the other classes' pact slots and Mystic Arcanum in the same grid), the save DC and attack as one badge pair or one line per class, and a search field and filter chips past six spells. The plan made a spell two classes both have one row when both had the same DC and attack. On 2026-12-05 the owner replaced that with the covers rule: one row when one class's cast covers the other's (the same save DC, attack bonus, ability modifier and rolls, and every way the other pays for it), cast as the class that covers; otherwise a row per class, tagged with its class (`castCovers` in `src/features/sheet/tabs/play/spellRows.ts`). Built in #544 (plan PR 9b); the filter bar's two rows, its panel and the class filter in #557 (round 2, PR 14).

The other round 1 decisions, which no code cites by number:

- **D6.** Play's second column folds card by card (`PlaySection`), and the plan stopped there: no jump bar and no reorder. Built in #531 and #545 (plan PR 10). Round 2 reversed both cuts, as the owner confirmed on 2026-12-06: a jump strip on a phone (#562, PR 18b) and reorder mode (#565, PR 17).
- **D7.** Concerns the Unarmed Strike row on Play. Round 2 planned to tuck a bare Unarmed Strike behind a toggle (#548 was its engine prerequisite); the owner dropped the tuck on 2026-12-06, so D7 stands (#565). The PR bodies do not quote D7's own words.
- **D8.** The saving throws strip on Play is off by default and turned on from the sheet menu (or from Stats). Built in #531 and #538 (plan PR 6); round 2's PR 13 (#555) put the six in one row where they fit.

## Pips README and DS seq 81

- **"Pips README"** is the README of the Pips component in the design system. Its paragraph on Play reads "On Play, spell slots sit in a compact grid" (an owner decision, 2026-12-02): cells side by side as the card's width allows, each the level and its count beside 32 by 44 pips, never smaller dots, and a level with more than three pips on a full row. Built in #543 (plan PR 9a) as `src/features/sheet/SpellSlots.tsx`; `e2e/a11y/layout.spec.ts` checks it under that name.
- **"DS seq 81"** is revision 81 of the design system. Its revisions are numbered in sequence, and PR bodies cite the revision a change was built to ("seq 83", "seq 107 to 111"). Revision 81 is the one that wrote the compact grid into the Pips README.

## PRs

Round 1, the plan's PRs 1 to 11b:

| Plan PR | PR | What it built |
|---|---|---|
| 1 | #529 | Condition ids repaired at the source, with one built-in name lookup |
| 2 | #530 | Edit drops its word below 640px (Play D4) |
| 3 | #531 | A checkbox item in the sheet menu, and Play's per-device prefs (groundwork for D6 and D8) |
| 4 | #533 | Turn-economy marks and casting-time chips (Play D1) |
| 5 | #535 | From `lg`, the first column stays in sight, the rests at its foot |
| 6 | #538 | Saving throws on Play, off until turned on (D8) |
| 7 | #539 | The HP card and rests: a +15 key, a named defense, each rest's rules in its own sheet |
| 8 | #540 | Spell dice: tags that name dice are not rolls; long casting times in words |
| 9a | #543 | Spell slots on Play in a compact grid (Pips README, DS seq 81) |
| 9b | #544 | One spell card on Play (Play D2, D3, D5) |
| 10 | #545 | Play's second column folds card by card (D6) |
| 11a | #547 | Granted spells spend and restore their own pool on their row |
| 11b | #546 | Combat options: Extra Attack once at its last step, and the crit range |

Round 2, the plan's PRs 12a to 21:

| Plan PR | PR | What it built |
|---|---|---|
| 12a | #556 | The sheet menu's order, the condition strip's end, "Always on" and "Ritual only" |
| 13 | #555 | Saves take one row on Play, read as dice, and show the dice they roll in |
| 14 | #557 | The spell filters take two rows, keep their panel per character, and filter by class |
| 15 | #561 | Turn marks fill when ready and go hollow when used; spell rows lead with their mark |
| 16 | #549 | Spell rows drop mishap and DM-table dice; Absorb Elements casts now, its 1d6 later |
| 17 | #565 | Reorder mode for Play's cards, kept per character |
| 18a | #554 | Three-digit HP keeps its max on one line on a phone |
| 18b | #562 | A jump strip tops Play on a phone |
| 19 | #553 | Action Surge and Giant Ancestry get their chips; a pool's amount wears a ring |
| 20 | #560 | An HP button while the HP card is out of view |
| 21 | #563 | A leveled attack spell's chip says Cast, and a row nothing can pay for reads muted |

Alongside, outside the numbered plan:

| PR | What it did |
|---|---|
| #532 | Quick Roll stored under a `cast-guidance:` key, found while building plan PR 3 |
| #536 | The sticky header's controls no longer scroll the page when focused |
| #548 | A Monk's Unarmed Strike takes Martial Arts (the prerequisite for the dropped tuck, D7) |
| #550, #551 | Spell roll scans in linear time, found during plan PR 16 |
| #559 | Play's "Always on" card becomes "Keep in mind" |
| #564 | The roll prompt's top row fits a phone at 150% and 200% text, found while measuring plan PR 21 |
| #566 | Granted spells cast as their own class, and pact slots pay any class's spells (round 2's final gate) |
| #567 | A granted spell's always-prepared badge reads "Always" on Play (round 2's final gate) |
| #568 | Ritual-only rows leave the rail empty, class badges break at 320px and 200% text, "restore ... hit points" heals (the owner's answers of 2026-12-09) |
| #636 | Each card's heading stays under the sheet header while its card is in view, so a card folds without scrolling back to its top |
