# Cast Guidance: future work

The open product and engineering work, read top to bottom: the principle, what
is next, and the directions after it. Shipped work is deleted from this file,
not marked done; git history keeps it.

## Where things live

- **[Issues](https://github.com/FueRobertHer/cast-guidance/issues)** hold
  work planned within about two months, and its status, which this file
  never copies.
- **[docs/rules-gaps.md](docs/rules-gaps.md)** lists what the sheet does not
  read from the rules yet, and the known gaps in homebrew, imports and the
  Workshop, each with the signal that closes it.
- **Measured numbers** are not copied here: see the job summaries of the
  [latest CI run on `main`](https://github.com/FueRobertHer/cast-guidance/actions/workflows/ci.yml?query=branch%3Amain).
  `checks` prints the bundle budget table, `unit coverage` the coverage
  table, and each `e2e (...)` job its counts (`e2e (axe)` the axe table too).
  The coverage floors are in `vite.config.ts`; the byte budgets, and the rule
  for raising one, in `scripts/bundle-budget.json` and `CLAUDE.md`.

## Product principle: guidance, not gatekeeping

Cast Guidance should explain normal rules and make unusual choices obvious
without preventing house rules or intentional overrides.

- Keep actions and selections available unless accepting them would cross a
  trust or data-integrity boundary.
- Label recommended, unusual, over-limit, unresolved, and mixed-edition states
  with accessible, color-independent cues.
- Explain the rule and provenance behind a warning. Avoid repeatedly prompting
  after a player has acknowledged an intentional override.
- Treat 2014/2024 compatibility as a spectrum. Older spells and items can be
  valid in a 2024 game; mixing editions is not inherently an error.
- Reject unsafe links, hostile or malformed imports, corrupted identifiers, and
  writes the app cannot represent safely.

## Release quality (P1)

- [#107](https://github.com/FueRobertHer/cast-guidance/issues/107): install and update on real iOS and Android devices
- [#111](https://github.com/FueRobertHer/cast-guidance/issues/111): the content policy has shipped (`docs/content-notice.md`); what remains is the question with counsel, whether offering all game data as an explicit choice is acceptable, and the owner's check of the two SRD statements against the PDFs
- [#114](https://github.com/FueRobertHer/cast-guidance/issues/114): manual assistive-technology passes
- [#600](https://github.com/FueRobertHer/cast-guidance/issues/600): touch targets on the screens not measured yet

## What is next

1. **Owner hands-on:** #107, #114, #111, a phone frame test of the condition
   effects (off-screen loops now hold still; on a real phone, check that a
   sheet wearing several conditions scrolls smoothly), branch protection,
   and one save of the design system page, which regenerates its manifest,
   component cards and icon list.

### Follow-ups found on the way

- Heals: the Rules sheet and the spell editor read them clause by clause
  (`healingRolls`), but Play's `healingWords` (`src/play/spellRolls.ts`)
  and the Workshop text reader's `HEALS` (`src/features/workshop/textReader.ts`)
  test the whole string, so some texts heal on Play and roll plain elsewhere.
- The pack review words five table rule values differently from the Rules
  page (the `inReview` overrides in `src/engine/tableRuleDefs.ts`): the
  owner's wording call.
- Structure left after wave 4, each waiting on a reason to do it:
  - Every registry hook starts at `null` and reads IndexedDB again on mount,
    so Play's spell rows can show as pending on a tab revisit. Count the
    frames `PendingSpellRow` shows in Playwright first; zero or one means
    leave it.
  - The Play rules that call `notify`, `askChoice` or the held roll types
    (`castResources`, `slotCost`, `castPlan`, `namedStarts`, `damageAdds`,
    `actionUse`, `rollPrice`, `hitDieHeal`) stay in `features/sheet` until
    those are passed in rather than imported.
  - Play's per-character view state (filters, folded sections) stays on the
    device; whether filters should persist is a product call.
  - Notes, the bio and the campaign log are in the derive key, so typing on
    those tabs derives the sheet on every keystroke. A list like
    `PLAY_NOT_DERIVED`, with its own tripwire, would take them out.
  - A cold registry rebuild still runs item and subclass copy resolution as
    one stretch of about 110 ms on this container (`bun run bench`).
- The precache line is at 98% of its budget. The next PR that grows it
  either finds bytes to drop or raises the line under the rule in
  `CLAUDE.md`.
- WebKit E2E is green on `main` but not a gate. Once it has stayed green,
  delete `continue-on-error` on its E2E step in `ci.yml`.
- Branch protection on `main` is off, waiting on the owner: require `checks`,
  `unit coverage` and the four Chromium `e2e` jobs, with admin bypass and no
  reviews; add `e2e (webkit)` once it has stayed green.
- On or after 2027-06-01, remove the `/homebrew/*` redirect
  (`src/app/OldAddress.tsx` lists what goes).

## Directions after that (P2)

Not scheduled; each becomes an issue when work on it is planned.

- **Rules automation:** the gaps in `docs/rules-gaps.md`.
- **Guided level-up:** preview hit points, subclass timing, choices, spell
  gains and replacements, and resource changes before commit. Multiclassing
  stays on the Build page unless scope changes.
- **Characters and backup:** a backup reminder, a trash for deleted
  characters, recovery steps for players, a sort choice on the roster, a
  safer way to move a character between devices, and a character's `dataTag`
  and `homebrewDeps` put to use in provenance, exports and warnings (nothing
  fills `homebrewDeps` yet).
- **Sheet and casting:** material reminders, a cast history, a roll log per
  character (`src/stores/rollLog.ts` keeps one for all of them), and a feat
  editor on the sheet for feats gained outside a grant (`doc.feats`).
- **Inventory:** carrying capacity and an encumbrance table rule, currency
  transactions, and every modeled custom-item field editable.
- **Table rules:** a level cap, a point-buy budget and an attunement limit.
- **Data and offline:** report reclaimable space and clean up old indexes,
  metadata and app caches; download policies (Wi-Fi only, essentials only,
  chosen sources) that never compete with play; stronger integrity checks; a
  written service worker policy; save journal entries keyed by tab, if one
  tab is ever seen to replace another's unsaved edits; and measurements on a
  low-end phone before any optimizing.
- **Homebrew:** canonical JSON before hashing, re-import of disabled content,
  validated source ids, abbreviations, file names and reserved ids, and raw
  JSON editing that keeps unsupported fields.
- **Maintainability:** runtime schemas at every owned `unknown` boundary; the
  ratchet lists in `src/architecture.test.ts` worked down to empty; typed
  commands and results for damage, rest, casting, leveling, choices and
  imports; overlapping dialogs queued or cancelled; privacy-preserving
  diagnostics with no character content unless opted in.
- **Usability research:** create, level up, damage and rest, prepare and
  cast, homebrew import, history recovery and offline use, with new and
  experienced players.

### Testing, documentation, and release operations

- Tests that fail only on a loaded machine: `useCharacterSheet.indexeddb`,
  `installRollback.indexeddb`, `registryRefresh.integration`,
  `repair.indexeddb`, `CollectionPage`, `editorBack`,
  `ConditionStrip.homebrew`, and the Workshop's `pickCards` and
  `paidRollCards` (60 s and 20 s timeouts at a load near 26). None has failed in CI since the shards started
  reporting failures (#410), but a local full run fails one to three of them
  while other work shares the machine: their waits give fake-indexeddb and
  registry builds `waitFor`'s default 1 s, and `registryRefresh` sleeps a
  fixed 50 ms where a settle condition would be sturdier. Near the E2E
  timeout: the target-size test "the Workshop home's Library link, a
  collection's link and a missing collection" took 30.3 s once. In CI once:
  the data-install test "an update interrupted by closing the app" waited
  past 10 s for its first install to settle (it passed on the re-run and
  three of three times locally).
- Coverage targets per risk area on top of the global floors; property and
  fuzz tests (dice, choices, entry rendering, copy and mod, migrations,
  hostile imports); golden 2014 and 2024 characters; fixtures for the export
  format's compatibility matrix (`docs/export-format.md`).
- A bundle analysis view (what is in each chunk) to explain a budget failure.
- Docs to write: persistence and migrations, automation limits,
  troubleshooting, and the deployment fallback and cache policy.
- Release operations: versions, a changelog, a release and rollback
  checklist, smoke tests on Android, Firefox and a real Safari, and a
  dependency and security reporting policy.

## Later (P3)

- Library search over descriptions, aliases, tags, sources and types, with
  keyboard navigation, recent searches, and clear no-results states.
- A rules conformance matrix: automated, partly automated, prose only and
  manual mechanics by source and edition.
- Density, dice, units and localization preferences.
- Configurable data endpoints for mirrors and self-hosting.
- Library monsters: stat blocks, and the sheet uses that need them (Wild
  Shape forms, familiars, summons). Deferred by the owner on 2026-12-01; the
  app downloads no bestiary data, so this starts with the data pipeline.

## Release-readiness evidence

Before calling the app broadly release-ready, record evidence for: save
races, write failures, restores and multi-tab conflicts; 2014, 2024 and
mixed-edition characters; the data audit and downloads; offline, install,
update and eviction on target devices; hostile imports, security headers and
license review; automated and manual accessibility results; performance on
low-end hardware; and release notes, runbooks and backup guidance.

An item is done when it is documented and tested, its failure and
accessibility states are handled, existing local data is considered, and the
automated and device checks pass.

## Keeping this file honest

- The PR that ships an item deletes its line here, or its bullet in
  `docs/rules-gaps.md`.
- Planned work becomes an issue; this file links it and says nothing about
  its status.
- No measured numbers: link the CI summary or the file that holds the number.
  Cite tests by title, not by line.
