# Cast Guidance

Mobile-first character creator and play sheet, compatible with fifth edition. Local-first
PWA: pick race, class, background, feats, and equipment, and the sheet derives everything
(proficiencies, AC, HP, initiative, attacks, spell slots) with manual overrides on top.
Tracks a live session (HP, conditions, slots, resources), rolls dice, and supports
5etools-format homebrew (import, share, and a Workshop for table rules and rule packs).

## Stack

Vite · React 19 · TypeScript (strict) · Tailwind CSS 4 · react-router · Zustand · Dexie
(IndexedDB) · MiniSearch · vite-plugin-pwa · Vitest · Playwright · Biome · Bun (package manager)

## Development

Requires Bun; CI uses the version in `.bun-version`, and a newer one usually works.

```bash
bun install
bun run dev            # dev server
bun run test:watch     # unit tests in watch mode
bun run test           # unit + integration tests (engine, dice, data, repos, components)
bun run test:coverage  # tests with a V8 coverage report
bun run bench          # vitest bench: deriveSheet, one Play tap and a registry rebuild on the pinned data (scripts/play.bench.ts; not in check or CI)
bun run lint           # biome check (src, scripts, tests-fixtures, e2e)
bun run typecheck      # tsc -b
bun run build          # production / PWA build
bun run knip           # unused files, exports and dependencies (knip.jsonc)
bun run check          # lint + typecheck + knip + test (the fast offline gate)
bun run ci             # what CI runs: lint, typecheck, knip, coverage gate, build, bundle budget, notices check
bun run bundle:budget  # check dist/ against scripts/bundle-budget.json (after a build)
bun run notices        # regenerate THIRD_PARTY_NOTICES.md from dist/ (after a build)
bun run notices:check  # fail when THIRD_PARTY_NOTICES.md is out of date (after a build)
bun run data:audit     # audit the pinned dataset against scripts/data-audit-budget.json (network-gated)
bun run data:judge     # ask a judgment-only model about scanned prose and save the answers (needs AI_GATEWAY_API_KEY; docs/data-audit.md)
bun run e2e            # browser E2E against dist/ (build first)
bun run e2e:ci         # build, then browser E2E
bun run e2e:a11y       # only the accessibility specs
bun run e2e:a11y:update  # rewrite the axe baseline (e2e/a11y/axe-baseline.json; it only shrinks)
bun run icons:generate # render public/icons/*.png from public/favicon.svg (commit the output)
```

Manual tools, run by hand and never by CI. Each prints a usage line when run with no
arguments; the header of each script has the full options.

```bash
bun run convert:fc5 <file.xml>...     # convert Fight Club 5e XML and report what was kept, lost or skipped (docs/import-formats.md)
bun run rules:diff snapshot ...       # hash every field of every sheet on the pinned release; `compare <a> <b>` diffs two snapshots (docs/rule-sets.md)
bun run rules:price-census snapshot ...  # the same for roll prices; `compare <a> <b>` diffs two censuses (docs/rule-sets.md)
```

The data audit downloads the pinned release (`DATA_TAG` in `src/data5e/config.ts`), runs it through the app's own
normalization, and fails when a count leaves its budget. `bun run data:judge` asks a
judgment-only model about prose the scanner reads and saves the answers for the audit.
[`docs/data-audit.md`](docs/data-audit.md) has the checks, flags, budgets and workflows.

Tests run on Vitest with `fake-indexeddb` (persistence) and jsdom +
`@testing-library/react` (components). CI (`.github/workflows/ci.yml`) runs the
frozen install, lint, typecheck, knip, tests with coverage floors, the build, a bundle
budget, and the third-party notices check on every push and PR, and fails
when coverage drops below the floors in `vite.config.ts`, the build outgrows
`scripts/bundle-budget.json`, or `THIRD_PARTY_NOTICES.md` no longer matches
what the build ships.

### Browser E2E

`e2e/` holds Playwright specs that run the production build as a
phone, with the service worker on and every network host mocked: first load,
offline reload and cold offline restart, service-worker updates (apply, defer,
failed install), the character lifecycle and its save flushes, import and
export, and data installs (failed, interrupted and retried, updates and their
rollback). The server copies `vercel.json`'s headers and rewrites, so the suite
runs under the enforced CSP, and any console error or CSP violation fails a
test. CI runs it as separate `e2e` jobs, one per Playwright project. The Chromium projects
(`axe`, `a11y`, `flows`, `offline-routes`) gate a merge; the `webkit` project runs the
flows in Safari's engine without gating (a failure shows as a warning). Install the
pinned browsers once with `bunx playwright install chromium webkit`; see [`e2e/README.md`](e2e/README.md)
for how the harness works, debugging, and writing specs.

## Game data & copyright

**This repository contains no compendium.** On a fresh install the app downloads a
release of the 5etools dataset at runtime (via CDN; the content notice says from where):
the newest release compatible with the build, with the build's `DATA_TAG` as the
fallback. It caches the data in the browser's IndexedDB, entirely on the user's device,
and by default shows only the free rules: the SRD 5.1 and SRD 5.2 content in it. All
game data, from many published books, shows only once a user turns it on in Settings and
confirms; the choice stays on that device and no backup carries it. Test fixtures are
synthetic entities that only mimic the JSON schema. Homebrew files use the standard
5etools homebrew format.

Two pieces of game-related material do ship with the app: the book titles behind
the source badges (`src/data5e/sourceNames.ts`) and 788 rows of hand-coded feature and
item mechanics (`src/rules/cast-guidance/`, counted file by file in the content notice).
[`docs/content-notice.md`](docs/content-notice.md) is the content policy and the record
of the owner's decisions; one question is still with counsel.

The free rules are credited as each SRD asks (`src/features/settings/attribution.ts`;
Settings' About shows the same):

> This work includes material taken from the System Reference Document 5.1 (“SRD 5.1”)
> by Wizards of the Coast LLC and available at
> https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed
> under the Creative Commons Attribution 4.0 International License available at
> https://creativecommons.org/licenses/by/4.0/legalcode.

> This work includes material from the System Reference Document 5.2.1 (“SRD 5.2.1”) by
> Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is
> licensed under the Creative Commons Attribution 4.0 International License, available
> at https://creativecommons.org/licenses/by/4.0/legalcode.

With all game data on, About adds: "With all game data on, this device also shows
content from other published books. That content is not under this license and belongs
to its publishers."

Cast Guidance is unofficial and is not affiliated with or endorsed by Wizards of the
Coast. Dungeons & Dragons and D&D are trademarks of Wizards of the Coast LLC.

## License

Cast Guidance's own code is released under the [MIT License](LICENSE). The license
covers the original code only: not the book titles, names, terms or rules text in
`sourceNames.ts` and `src/rules/cast-guidance/`, not the game data the app downloads, and not
any trademark.

The production build bundles open source packages under their own licenses, listed with
their full texts in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md). That file is
generated from what the default build and the `VITE_ANALYTICS=vercel` build actually ship
(app bundle, search worker, service worker and stylesheet), with packages that ship only
when analytics is on in their own section. After a dependency change, regenerate it with
`bun run build && bun run notices`; `bun run notices:check` (part of `bun run ci` and
CI) checks both builds and fails when the file is out of date, when a shipped package has
no license text, or when a license is outside the allowlist in `scripts/thirdPartyNotices.ts`.

## Architecture (short version)

Every folder under `src/` is a layer. [`docs/architecture.md`](docs/architecture.md) lists
them in order and says who may import whom; `src/architecture.test.ts` checks it. In one line each:

- `src/lib/`: small helpers and React hooks that hold no app state (the theme choice is in `src/lib/theme.ts`).
- `src/dice/`: pure dice expression parser and roller.
- `src/engine/`: pure derivation, `(CharacterDoc, EngineContext) -> DerivedSheet`. No React.
- `src/theme/`: the theme vocabulary, the built-in themes, colours, and theme files and links.
- `src/styles/`: `themes.css` (each built-in theme sets every value in the vocabulary), `app.css`
  (maps them to utilities and holds what no theme changes) and `decor.css`.
- `src/rules/`: the built-in rule sets, as JSON (`src/rules/cast-guidance/`).
- `src/db/`: Dexie tables behind repo interfaces (cloud sync can slot in later). The repos
  announce every homebrew write once committed (`src/db/changes.ts`), and the registry rebuilds on it.
- `src/data5e/`: data download and cache, `_copy`/`_mod` resolution, entity registry,
  rules-version (2014/2024) filtering, search and `{@tag}` entry rendering.
- `src/play/`: the pure Play rules (spell rolls, conditions, exhaustion, HP changes, combat capabilities, effects in play).
- `src/audit/`: the data audit and its checks, over the whole rules stack (`docs/data-audit.md`).
- `src/convert/`: converters that turn other formats (Fight Club 5e XML, official data) into homebrew.
- `src/workers/`: the search and import worker entry points.
- `src/stores/`: app state: the Zustand stores and the save service.
- `src/ui/`: the shared controls (Button, Chip, Badge, TextField, SegmentedControl, ToggleChip,
  Banner, Snackbar, sheet).
- `src/features/`: the screens, one folder each: characters, creator, dice, homebrew (import
  and share), library, onboarding, settings, sheet, workshop. `character` holds no screen: it is
  the character-building commands the creator and the sheet's Build page share.
- `src/app/`: the shell and the routes, with `src/main.tsx`.

Characters store **choices + play state, never derived results**; every derived number is
recomputed on read and individually overridable.

## Docs

- [`docs/architecture.md`](docs/architecture.md): the layers and who may import whom.
- [`docs/export-format.md`](docs/export-format.md): the character export envelope, homebrew DTO, and import/migration guarantees.
- [`docs/import-formats.md`](docs/import-formats.md): the formats the importer reads, how each converts, and the manual converter tools.
- [`docs/rule-sets.md`](docs/rule-sets.md): the built-in rule sets and the rule-set parts, row by row.
- [`docs/rules-gaps.md`](docs/rules-gaps.md): the open gaps in the rules the sheet derives.
- [`docs/theme-format.md`](docs/theme-format.md): theme files and links: the format, every token, and the ways back to a built-in theme.
- [`docs/theming-plan.md`](docs/theming-plan.md): a short note on how theming is built.
- [`docs/security-headers.md`](docs/security-headers.md): deployment security headers, the enforced CSP, and how to add a host.
- [`docs/a11y-audit.md`](docs/a11y-audit.md): the accessibility audit and its findings.
- [`docs/pwa-device-validation.md`](docs/pwa-device-validation.md): the checklist for validating the installed PWA on real devices.
- [`docs/data-audit.md`](docs/data-audit.md): the data audit, the prose judge and the reprint classification.
- [`docs/content-notice.md`](docs/content-notice.md): the content policy and SRD attribution: where game data comes from, what ships, what the free rules are, how all game data is offered, and the owner's checklist (one question still with counsel).
- [`docs/adr/`](docs/adr): design records, with the decision, the options weighed and the build status: [ADR-001](docs/adr/ADR-001-homebrew-workshop.md) (the homebrew Workshop, table rules and rule packs), [ADR-002](docs/adr/ADR-002-one-workshop.md) (One Workshop), [DS-001](docs/adr/DS-001-design-system.md) (the design system) and the [Play tab plan](docs/adr/play-tab-plan.md).
- [`e2e/README.md`](e2e/README.md): the E2E harness, projects, debugging, and the spec table.
- [`FUTURE_WORK.md`](FUTURE_WORK.md): the product principle, what is next, and
  the directions after that. Release-quality (P1) work is tracked as
  [GitHub issues](https://github.com/FueRobertHer/cast-guidance/issues?q=is%3Aissue+is%3Aopen+label%3AP1);
  the doc links them.
