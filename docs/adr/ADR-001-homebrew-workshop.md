# ADR-001: A workshop for homebrew content, table rules and rule packs

- **Status:** Accepted, 2026-11-09, by the owner. Built in full: phases 1 to 10, merged 2026-11-09 to 2026-11-10 (#286 to #301).
- **Superseded in part by** [ADR-002](ADR-002-one-workshop.md) (accepted 2026-11-18, built by 2026-11-21): the Homebrew page as the way in, the Builder, and table rules in Settings. D1 to D6 below still describe the code.
- **Design history:** the owner's ADR page, <https://claude.ai/artifact/9f7dAks3Re8bbNmexTrzqp>, and its mocks on the Homebrew Workshop canvas, <https://claude.ai/artifact/QJzgKc9zqA8LGtXRgrjSNP>. Both are archived and private to the owner; this file is the record.

This is the decision record: the context, the decision, the options weighed and the build plan. It defines the ids the code cites: "ADR-001 D3", "hook H9", "option C", "Phase 4", the canvas boards ("the Spell board's B") and the section "How the phases stay apart". The design page was written from the code on main at c3b7a5c, and its build plan checked against main at eef52c7; paths below are where the code has them today.

## Context

Before this decision the Builder made only items, feats and spells, with a name, a description and a few fields each; species, backgrounds, subclasses and classes had to be imported as JSON. Only files built in the app could be edited, and nothing could be copied from an official entry. All homebrew, whether built, imported or converted from Fight Club 5e XML, was already one format in one table, merged into the registry with `_copy` and `_mod` resolved.

Mechanics came from three places, chosen at five call sites as "a curated row, or else the prose scan": structured fields read for some types only, curated rows keyed by the official name and book, and a prose scan that reads a few kinds from text worded like the books. So homebrew worked only as far as it imitated official wording, and a copy under another name lost its curated row. House rules were four separate per-character or app-wide fields, and no table setting reached the engine.

The forces:

- **Safety.** The CSP allows `script-src 'self'` and `worker-src 'self'` only: no `eval`, no `new Function`, no `blob:` workers. Imported content is hostile until proven otherwise; every reader is linear and refuses `__proto__` (`src/convert/hostile.test.ts`).
- **Speed and purity.** `deriveSheet` is pure and synchronous, and runs on every change on a phone at the table.
- **Size.** Every JS file is precached, and the precache budget had about 9 KB left.
- **Release.** No new user-visible string names the upstream data project.
- **Principle.** Guidance, not gatekeeping: a rule the app cannot count is said where it matters, never silently dropped and never blocked.

## Decision

- **D1. One format.** Everything authored is a homebrew file in the format the app already stores, imports and converts. The Workshop's editors write standard fields wherever they exist, so a file still opens in other tools, and one namespaced, versioned field, `castGuidance`, holds the mechanics no standard field can. `castGuidance` is its own schema (`src/engine/castGuidance.ts`), mapped onto the engine's effect type by one reader (`readMechanics`) that builds each effect from its known keys only, so the engine can change without breaking shared files. A file from a newer version says so rather than quietly counting less.
- **D2. One place decides an entry's mechanics.** `mechanicsOf` (`src/engine/effects/mechanics.ts`) replaced the five "curated row, else prose scan" call sites. Its order: a rule pack's patch for the entry, the entry's own `castGuidance.effects`, the curated row for its key or for the official entry it was copied from (`basedOn`), then the prose scan. An editor starts from what the prose scan found, so a player confirms rather than types.
- **D3. A copy saves only its changes** by default: `_copy` with `_mod` and `basedOn`, so it keeps the original's curated mechanics and carries no book text when shared. A copy's own effects add to what it inherits; dropping an inherited effect is stored as a `drop`, and "start from nothing" as an explicit `replace`. Copies use name-matched `_mod` operations only and keep a fingerprint of the original, so the Workshop can say the original changed. A full copy is on request, for sharing with someone whose data lacks the original.
- **D4. Table rules are a closed, typed list.** Each rule point has named values, an as-written default per edition, and one engine function that reads it. It is set app-wide, per character, or by a rule pack applied to the character, through one resolver (`rulesFor`, `src/engine/rules.ts`): the character's choice, else a pack's, else the app's, else as written. Absent means as written, so sheets made before derive the same. A rule the app cannot count becomes a cue at the moment it matters. The rules are defined in one place, `src/engine/tableRuleDefs.ts`.
- **D5. Plugins are rule packs, with small formulas, and no user code.** A pack is a homebrew file that may also carry table rules, patches to existing entries, reactions at moments the app sees, and cues, all as data. Numbers may be formulas in a strict subset of JavaScript expressions that the app parses itself (`src/engine/formula.ts`; this was option C, with option A, data packs). Running user code (options B, D and E) is not chosen and needs its own ADR.
- **D6. Built in lazy chunks, named for players.** Every editor is its own chunk; no screen names the upstream data project. A file is a "homebrew file", a pack a "rule pack", the place "the Workshop".

## Options weighed

### Table rules: typed values, not scripts

Each rule a table changes touches a different engine function with its own order of operations (half before resistance, crit dice before modifiers). A typed value per rule keeps that order in tested code; a script would have to reproduce it and could get it wrong silently.

Phase 4 built the six rule points on the canvas: critical hits, rest length, HP each level, HP on a long rest, flanking (an offer on melee attacks, since the app cannot see the map), and one-use dice (Guidance and Bardic Inspiration, taking over the existing setting). The others weighed were left out of this build: exhaustion, potions as a bonus action, point buy and a level cap, encumbrance (which waits for carried weight), spell points and proficiency dice. Armor training was added later (#489). The rules, their values and the one as written are in `src/engine/tableRuleDefs.ts`.

### Plugins and scripts: options A to E

Ways to let players change the rules beyond the table-rules list, weighed on what the app cannot give up:

| Option | What it is | Weighed |
|---|---|---|
| **A** | Rule packs: JSON over hooks | Data only, validated like any import; derive stays pure and synchronous; says only what the hooks, kinds, moments and states express. **Chosen.** |
| **B** | User JavaScript in a worker or a sandboxed iframe | Says anything, and a sandbox page with its own CSP avoids app-wide `'unsafe-eval'`, but every change costs a message round trip and derive turns asynchronous. Not chosen. |
| **C** | A small formula language | Parsed by the app's own code, no eval, linear and bounded, a few KB; numbers and simple conditions only. **Chosen with A.** |
| **D** | QuickJS in WebAssembly | Strong isolation, but needs `'wasm-unsafe-eval'` and a WebAssembly file of unmeasured size. Not chosen yet. |
| **E** | An interpreter for a subset of JavaScript, written in the app | No CSP change and a step budget, but 10 to 20 KB written by us. Not chosen yet. |

A with C now: rule packs carry content, table rules, patches, moments and cues, and any number in them may be a formula. D and E were not chosen yet because every hook they would call is the A work anyway, and the gaps a script fills first (triggers and states) became hooks H9 and H10. C's grammar is a subset of JavaScript's expressions, so if packs keep hitting walls it grows into E without a second language, and D stays the path if E is not enough. Revisit when three or more real packs need something no hook can say, a pack format from another app needs code to import, or the CSP and precache budget are being changed for another reason anyway.

### The case against

A second model was asked to argue against A with C as hard as the facts allowed, and picked D or E. What it changed here: moments (H9) and `while` states (H10) were added; spell points and proficiency dice joined the rule list; B's and D's costs were corrected (a sandbox page avoids app-wide `'unsafe-eval'`; D need not be precached up front); E was added to the table; formulas run at fold time, since abilities do not exist while effects are collected; patches reach only the characters a pack is applied to, and say so on the sheet; a copy's effects add to what it inherits; the stored format became its own versioned schema; the player orders packs, the later winning, for rules and patches; and `readActiveEffects`, which spread the raw part and recursed without a depth limit, was fixed at the start of phase 7. Where the two still differed: now or later (the hooks come first either way), and the inner-platform risk, answered by keeping C a strict subset of JavaScript expressions with level tables as data.

### Canvas boards and picks

The Homebrew Workshop canvas drew five boards three ways each (A, B, C): Subclass (the canvas's Main board), Spell, Class, Rules and Packs. The owner picked A on every board, with three parts mixed in: the Spell board's B (reading the text as a head start), the Class board's C (starting from an existing class), and the Rules board's C (a chip on the roll toast and the rest card). Packs C (tables) is not part of this build.

### Questions, answered 2026-11-09

- **Question 1:** no user code for now. Settled by Packs A.
- **Question 2:** copies save changes only by default. Settled by Subclass A.
- **Question 3:** table rules are app-wide, with a character able to differ. Settled by Rules A and Packs A.
- **Question 4:** one budget raise up front. Phase 1 raised each budget line the plan's upper estimates would pass; a later phase that would still pass a line stopped and asked.

## Rule packs, moments, states and formulas

- **Nothing from a pack applies silently.** A pack's rules and patches reach only the characters it is applied to (Apply to), and a patched feature shows the pack's name on the sheet. The import preview lists every entry a pack changes (H8).
- **Patches** replace (`effects`) or add to (`add`) an entry's mechanics by key; `mechanicsOf` applies them first. Two `add` patches both count; two replacements clash, and the player's order of packs decides. Content keeps the no-duplicates rule.
- **Moments** (H9): at a moment the app already sees (0 HP, a natural 20 or 1, casting at a level, a rest, the start of a turn, a condition added or ended), a pack or an entry can add a condition or an effect, regain or spend uses, give temporary hit points by formula, or show a cue.
- **States** (H10): an effect may hold only `while` a state the app knows (bloodied, at 0 HP, concentrating, an effect of a given name in play, no armor, holding a shield, under a condition). A state the app cannot see stays an "Only when" line.
- **Formulas** (option C): numbers, `+ - * /` (dividing rounds down), `min max floor ceil`, comparisons, `&& || !`, `? :`, and read-only names such as `level`, `classLevel`, `prof`, `mod.cha` and `score.str`. Level tables are data (`byLevel`), not nested conditions. Each kind lists the names it may read, so nothing loops. Formulas are worked out at fold time and parsed once per registry build.
- **Limits** are checked at import: `CAST_GUIDANCE_LIMITS` in `src/engine/castGuidance.ts` (effects per entry, patches, moments and cues per pack, formula length and depth).

## Hook points

| Hook | What it is | Where |
|---|---|---|
| H1 | Mechanics of an entry | `engine/effects/mechanics.ts` |
| H2 | Table rules into derive | `EngineContext.rules`, resolved by `rulesFor` (`engine/rules.ts`, whose header lists each rule's reader): `calc/hp.ts`, `engine/rest.ts`, `effectLife.endsAtRest`, `playRules.rollEffects`, `dice/roll.ts`, `features/sheet/rollOfferSpending.ts` |
| H3 | Table-wide riders and cues | `derive.ts`, `playRules.rollEffects` |
| H4 | Rolling (critical damage) | `dice/roll.ts` |
| H5 | Homebrew conditions | `conditions.ts` through `countingEffects` in `activeEffects.ts` |
| H6 | + Effect's search over homebrew | `curated/effectCatalog.ts` |
| H7 | Spending a feature's own cost | `curated/spendLinks.ts` |
| H8 | Import preview of a pack | the import preview |
| H9 | Moments (0 HP, a condition added or ended, turn start, casting at a level, a rest) | `engine/moments.ts` and where each moment happens |
| H10 | `while` states (bloodied, raging, no armor) | `derive.ts` filters effects before folding |

Every hook takes and returns data the engine already knows (effects, rule values, moments, cues). A later runtime (option E or D) would be one more producer of those, never a second way into the engine.

## Build plan

Every file belonged to exactly one phase, so phases whose needs were met ran in parallel. The order was phase 1 alone; then 2 and 3; then 4, 5, 6 and 7; then 8, 9 and 10.

| Phase | What it built | PR |
|---|---|---|
| 1 | Mechanics seam, formulas, `while` states, the `castGuidance` contracts | #286 |
| 2 | Moments (H9) | #289 |
| 3 | Workshop shell, Edit a copy, the feat, background, species and optional feature editors | #290 |
| 4 | Table rules engine: the resolver, rest maths in the engine | #295 |
| 5 | Spell and item editors | #296 |
| 6 | Subclass editor | #297 |
| 7 | Homebrew conditions on the sheet, homebrew spells in + Effect | #294 |
| 8 | Table rules screens | #299 |
| 9 | Class editor | #300 |
| 10 | Rule packs: review, Apply to, clashes and order | #301 |

### How the phases stay apart

- **Contracts first.** Phase 1 declared every type later phases plug into (moments, rules, the pack shape). One gap showed in building: moments had no path from data to where they fire, so phase 2 also took `types.ts`, `derive.ts` and `mechanics.ts` once phase 1 had merged.
- **Editors by file name.** The shell loads `workshop/editors/*Editor.tsx` through Vite's lazy glob, one chunk each, so phases 5, 6, 7 and 9 added files and never edited the shell or the routes.
- **House rules as a Settings group**, so a group needed no route. (ADR-002 later moved them to the Workshop's Rules shelf.)
- **Packs through the registry.** Phase 4 read packs as a registry type that stayed empty until phase 10 added it, so phase 10 never edited the resolver. A pack's Apply to was kept on the stored pack and dropped when shared (ADR-002 D4 later moved it onto the stored row).
- **Moments where their files are.** Phase 2 wired the moments in its own files; the rest moment went in with phase 4's rest maths, and the natural 20 and 1 with phase 8's roll toast.

### Left out of this build

Tables (Packs C), table-wide riders, the rule points beyond the six on the canvas, and states the app cannot see.
