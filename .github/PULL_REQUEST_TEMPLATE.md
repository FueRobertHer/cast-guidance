<!-- Keep this short. Delete sections that don't apply. The PR title is the commit subject: a plain sentence, no attribution. -->

## What & why

<!-- One or two sentences. Say `Closes #N` for the issue this finishes. -->

Closes #

## How it was verified

<!-- Tick what you actually ran. CI runs all of these on push. -->

- [ ] `bun run check` (lint, typecheck, knip and unit tests). Result:
- [ ] `bun run ci` (adds coverage floors, build, bundle budget and notices), for a change that touches the build or the bundle
- [ ] `bun run e2e:ci`, for a change to routes, the service worker or the sheet
- [ ] Manual/browser check (describe below)
- [ ] DATA_TAG bump or parser change: the `Data audit` workflow is green, and `scripts/data-audit-budget.json` has the new or updated entry (`bun run data:audit -- --write-budget`)

## Bundle budget

<!-- Only if this PR raises a line in `scripts/bundle-budget.json`: which line, by how much (old to new) and why. A gated line may go to its measured size plus 10%. Otherwise write "none". -->

## Docs touched

<!-- The `FUTURE_WORK.md` or `docs/rules-gaps.md` entry this ships (remove it), the E2E README spec row for a new spec, `docs/rule-sets.md` for a new rule-set part, `docs/export-format.md` for an export or backup change, `docs/security-headers.md` for a header change. Otherwise write "none". -->

## Notes for the reviewer

<!-- Trade-offs, follow-ups, anything intentionally out of scope. -->
