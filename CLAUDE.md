# Cast Guidance: notes for coding agents

A local-first PWA character sheet for fifth edition. [README.md](README.md) has the stack,
every script and the architecture; [FUTURE_WORK.md](FUTURE_WORK.md) has the open work, and
[docs/rules-gaps.md](docs/rules-gaps.md) the known rules gaps. This file holds the house
rules those do not spell out. `AGENTS.md` is a symlink to it.

## Commands

- `bun run check`: lint, typecheck, knip and unit tests. The fast offline gate; run it before
  every commit.
- `bun run ci`: what the CI `checks` job runs (adds the coverage floors, the build, the
  bundle budget and the third-party notices check).
- E2E runs against `dist/`, so build first: `bun run e2e:ci`, or `bun run build` then
  `bun run e2e`. Projects, harness and debugging: [e2e/README.md](e2e/README.md).
- `bun run data:audit` downloads the pinned data release, so it needs the network. It is
  in neither `check` nor `ci`; `.github/workflows/data-audit.yml` runs it.

## Commits and pull requests

- The commit subject is the PR title, written as a plain sentence (see `git log`);
  squash merge appends `(#n)`.
- PR bodies follow [.github/PULL_REQUEST_TEMPLATE.md](.github/PULL_REQUEST_TEMPLATE.md).
  Tick only what you ran.
- No attribution trailers in commits or PR text.

## Prose in code comments, docs, commits and PR text

- Never use em dashes or en dashes. Use a comma, a colon, parentheses or a separate
  sentence.
- Plain words. Sentence case for headings and titles.
- Never name the upstream game-data project in user-facing UI text
  ([ADR-001](docs/adr/ADR-001-homebrew-workshop.md) D6: "no screen names the upstream
  data project").

## Gates you do not loosen

- Bundle budgets (`scripts/bundle-budget.json`): a gated line that goes over may be
  raised to its measured size plus 10% (the owner's rule of 2026-11-21, confirmed
  2026-12-11). A PR that raises a line says which, by how much, and why. Total JS is
  report-only; entry, initial JS and precache are the lines that matter.
- Coverage floors live in `vite.config.ts` (`coverage.thresholds`). Raise them when
  coverage improves; never lower them to pass.
- Never skip a test, leave a `.only`, or weaken an assertion to get green. A flaky test
  is a bug to fix (`test.fixme` with a reason is only for a genuine product gap; see
  e2e/README.md).
- The axe baseline (`e2e/a11y/axe-baseline.json`) only shrinks. An axe upgrade that
  finds something new fixes it, or keeps it with a `note` saying why.
- Keep Dexie upgrade bodies (`src/db/db.ts`) and read-time repairs of stored documents
  for at least 12 months after they ship.

## Exact pins

- `@playwright/test`: pins the Chromium and WebKit builds; `.github/workflows/ci.yml`
  keys the browser cache on its version.
- `@axe-core/playwright`: the axe baseline is written for one rule set.
- `vitest` and `@vitest/coverage-v8`: the two must be the same version.
- Dependabot bumps the exact pins in their own groups (`.github/dependabot.yml`), so a
  bump that needs work cannot hold the rest back.
- Bun is pinned in `.bun-version`, which CI installs and Dependabot does not read: bump
  it by hand, and run `bun install --frozen-lockfile` on the new version.
- `typescript-api` is TypeScript 6, kept only for its JS compiler API
  (`scripts/dataAuditInputs.ts`, `tests-fixtures/sourceImports.ts`), because
  TypeScript 7 ships none. Do not upgrade it to 7.

## Which doc a change touches

- A new E2E spec: a row in the Specs table of `e2e/README.md`.
- A new rule-set part: `docs/rule-sets.md`.
- A change to the export or backup format: `docs/export-format.md`.
- A header or CSP change: `docs/security-headers.md`, and both `vercel.json` and
  `public/_headers` (`src/app/securityHeaders.test.ts` fails when they differ).
- Shipped work is removed from `FUTURE_WORK.md`, not marked done.
- Design records: `docs/adr/` holds the records the code cites: ADR-001, ADR-002,
  DS-001 (the design system) and the Play tab plan. The owner's claude.ai artifacts
  are private: the ADR pages and canvases are archived design history, and the design
  system is the owner's living reference, which DS-001 indexes.

## Local quirks

- The layout E2E spec (`e2e/a11y/layout.spec.ts`) needs DejaVu Sans and DejaVu Sans Mono.
- The dev server runs on port 5199 (`.claude/launch.json`).
- The `webkit` E2E project is not a gate yet (`continue-on-error` in ci.yml), so its job
  stays green: a failure shows as a "WebKit E2E" warning on the PR's checks.
- Seven unit test files, and one E2E check near its timeout, can fail on a loaded
  machine; FUTURE_WORK.md lists them under "Testing, documentation, and release
  operations".
