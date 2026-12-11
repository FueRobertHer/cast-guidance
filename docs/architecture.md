# Layers and who may import whom

Every folder under `src/` is a layer, and the layers are in an order. The
table lists them bottom first: a file may import its own layer and the
layers listed before it, never one listed after it. `src/architecture.test.ts`
holds the same table and checks every import in `src/` against it.

| Layer | What it holds | UI packages |
|---|---|---|
| `lib` | Small helpers, and React hooks that hold no app state | yes |
| `dice` | Dice expressions: parse, roll, format | no |
| `engine` | The derivation, `(CharacterDoc, EngineContext) -> DerivedSheet`, and the rules vocabulary | no, nor `dexie`, `minisearch` or `workbox-window` |
| `theme` | The theme vocabulary, the built-in themes, colours, theme files and links | no |
| `styles` | The stylesheets | no |
| `rules` | The built-in rule sets, as JSON | no |
| `db` | Dexie tables behind repositories, and the live-query hooks the screens read them by (`hooks.ts`) | only `hooks.ts` |
| `data5e` | Game data: download and cache, normalizing, the registry, search, entry rendering | only `hooks.ts` and `entries/` |
| `play` | The pure Play rules: spell roll and trim helpers, conditions, exhaustion, HP changes, combat capabilities, effects in play | no, nor `dexie` |
| `audit` | The data audit: what the whole rules stack makes of the pinned data | no, nor `dexie` |
| `convert` | The converters that turn other formats into homebrew | no |
| `workers` | The worker entry points (search, import) | no |
| `stores` | App state: the Zustand stores and the save service | yes |
| `ui` | The shared UI kit | yes |
| `features` | The screens, one folder per feature | yes |
| `app` | The shell and the routes, and `src/main.tsx` | yes |

"UI packages" are React, the router, Zustand, `dexie-react-hooks` and the
widget packages (`UI_PACKAGES` in `tests-fixtures/sourceImports.ts`).

## The rules

- **Order.** An import of a layer listed after the importer's own fails.
  So does a file in a folder the table does not list, or loose in
  `src/features/`, and an import the test cannot place (a computed
  `import(name)`, or a path in no layer). A new layer is a new row, here and
  in the test, in the same change.
- **Type-only imports.** An `import type` counts like any other import: it
  still ties two layers together. It is listed apart, marked `(type)`, so a
  known type-only crossing does not let the same file load the other's code.
- **Features.** A feature may import another feature only through that
  feature's `index.ts`. Only `character` (the building commands the creator
  and the Build page share) has one yet, so every other import between
  features today is a known crossing. `app` may import any feature module:
  the routes load each page on its own.
- **Workers.** A worker is an entry point of its own: any layer may name one
  with `new URL(..., import.meta.url)`, which loads none of its code. A plain
  import of a worker module follows the order.
- **Packages.** A layer marked "no" imports no UI package, type-only imports
  included. In `data5e` only `hooks.ts` and `entries/` may (the React
  boundary, also in `biome.json`), and in `db` only `hooks.ts`.
- **The engine stays pure through what it runs.** Starting from the engine's
  files, the test follows every runtime import through `engine`, `lib`,
  `dice` and `data5e`, and fails on a package the engine may not import or
  any other layer reached on the way. Type-only imports are not followed,
  since they are erased before the code runs.
- **`engine/vocabulary.ts` imports nothing,** so every layer can read it.
- **Registry invalidation is the data layer's.** `db`, `ui` and `features` may
  not import `invalidateRegistry` from `data5e/registry.ts`. Every write to the
  homebrew tables is announced by the repo that made it, once committed
  (`db/changes.ts`), and the registry invalidates itself on that, so no
  screen or repo has to remember to after a write. A release installed needs
  no call either, since the release is part of the registry's signature. A
  repair still calls it, from `data5e`. The test reads which names
  an import takes; a namespace import or an `import()` counts as taking all
  of them.

The test reads imports from each file's syntax tree. It does not see an
inline type reference (`typeof import('x')`) or `import.meta.glob`.

## Known crossings

Code that crossed a line before its rule existed is listed in the test, in
`KNOWN_UPWARD` (by the layer that imports) and `KNOWN_CROSS_FEATURE`, each
import exactly: `file -> target`, as paths under `src/`. The lists only
shrink. A new crossing fails, and so does a listed one the code no longer
has, so fixing one means deleting its line. Do not add to them: move the
code, or change the order here and in the test together.

The largest groups, and where they point:

- `lib` holds character helpers (history lines, choice pruning, removal),
  device preferences and roll state that import the engine, stores and the
  theme. They belong in the engine, a preferences module and a roll module.
- `engine` imports three pure helpers from `data5e` (entry text, editions,
  subraces) in six places. They belong below both layers.
- `db` reads rule packs through `data5e`, and the backup and the lifecycle
  reach into stores.
- `data5e` keeps its load status and registry view context in stores and
  reads the table rules from there, and its entries renderer draws a dice chip from the UI kit.
- `stores` names roll types the UI kit declares, while the UI kit reads
  those stores: a type cycle.
- Between features, the widest are `workshop` into `homebrew`, `library`,
  `settings` and `sheet`, and `creator` and `sheet` into each other.
  `settings/RuleSheet.tsx` is read by `sheet`, `workshop` and `app`.
