import { describe, expect, it } from 'vitest';
import {
  type Import,
  importsOf,
  isTestFile,
  matchesPackage,
  resolveIn,
  srcKeyed,
  targetOf,
  layerOf as topFolder,
  UI_PACKAGES,
} from '../tests-fixtures/sourceImports';

/**
 * The architecture rules for all of `src/`, as docs/architecture.md writes
 * them down: the layer matrix (which layer may import which), imports between
 * features, the packages each layer may use, and the engine's purity through
 * everything it runs.
 *
 * Imports are read from each file's syntax tree: static and lazy imports,
 * re-exports and `new URL(..., import.meta.url)`. A type-only import counts
 * like any other, since it still ties two layers together, but it is listed
 * apart, marked `(type)`, so a known type-only crossing does not let the same
 * file load the other's code. An inline type reference (`typeof import('x')`)
 * and `import.meta.glob` are not seen.
 *
 * Code that crossed a line before its rule existed is in a known list, each
 * import exactly (`file -> target`, as paths under `src/`). The lists may
 * only shrink: a new crossing fails, and so does an entry the code no longer
 * has, so fixing one means deleting its line.
 */

interface Layer {
  /** Its folder under `src/`. */
  name: string;
  /** Whether a file may import UI packages (React, the router, Zustand, the widgets). */
  ui: boolean | ((file: string) => boolean);
  /** Further packages the layer must not import. */
  bans?: readonly string[];
}

/** Packages the engine must not import, on top of the UI packages. */
const ENGINE_BANS = ['dexie', 'minisearch', 'workbox-window'];

/**
 * The layer matrix, bottom first. A file may import its own layer and the
 * layers before it, never one after it.
 */
const LAYERS: readonly Layer[] = [
  { name: 'lib', ui: true },
  { name: 'dice', ui: false },
  { name: 'engine', ui: false, bans: ENGINE_BANS },
  { name: 'theme', ui: false },
  { name: 'styles', ui: false },
  { name: 'rules', ui: false },
  // React only in the live-query hooks: the repositories stay plain promises.
  { name: 'db', ui: (f) => f === 'db/hooks.ts' },
  // React only at the data layer's edge: its hooks and the entries renderer
  // (the React boundary, also in biome.json).
  { name: 'data5e', ui: (f) => f === 'data5e/hooks.ts' || f.startsWith('data5e/entries/') },
  { name: 'convert', ui: false },
  { name: 'workers', ui: false },
  { name: 'stores', ui: true },
  { name: 'ui', ui: true },
  { name: 'features', ui: true },
  { name: 'app', ui: true },
];

/** Files directly in `src/`, and the layer each counts as. */
const ROOT_FILES: ReadonlyMap<string, string> = new Map([
  ['main.tsx', 'app'],
  ['vite-env.d.ts', 'app'],
  ['architecture.test.ts', 'app'],
]);

/**
 * Imports up the layer order on main when the matrix was added (2026-12-11),
 * by the layer that imports.
 */
const KNOWN_UPWARD: Readonly<Record<string, readonly string[]>> = {
  // Character helpers (history lines, choice pruning, removal), device
  // preferences and roll state that live in lib; they belong in the engine, a
  // preferences module and a roll module.
  lib: [
    'lib/contentKey.ts -> engine/effects/addedSpells.ts',
    'lib/contentKey.ts -> engine/types.ts (type)',
    'lib/describeRemoval.ts -> engine/derive.ts',
    'lib/describeRemoval.ts -> engine/types.ts',
    'lib/describeRemoval.ts -> engine/types.ts (type)',
    'lib/docDiff.ts -> data5e/sourceNames.ts',
    'lib/docDiff.ts -> engine/effects/addedSpells.ts',
    'lib/docDiff.ts -> engine/tableRuleDefs.ts',
    'lib/docDiff.ts -> engine/types.ts',
    'lib/guards.ts -> db/db.ts (type)',
    'lib/historyLabel.ts -> engine/types.ts (type)',
    'lib/oneUseDice.ts -> engine/tableRuleDefs.ts',
    'lib/oneUseDice.ts -> stores/tableRules.ts',
    'lib/pruneChoices.ts -> engine/effects/asiFeatInstance.ts',
    'lib/pruneChoices.ts -> engine/types.ts',
    'lib/pruneChoices.ts -> engine/types.ts (type)',
    'lib/quickRoll.ts -> dice/types.ts (type)',
    'lib/quickRoll.ts -> stores/heldRoll.ts',
    'lib/quickRoll.ts -> stores/rollLog.ts',
    'lib/quickRoll.ts -> stores/rollOffers.ts',
    'lib/quickRoll.ts -> ui/d20Tests.ts (type)',
    'lib/theme.ts -> theme/builtins.ts',
    'lib/theme.ts -> theme/file.ts',
    'lib/theme.ts -> theme/libraryFonts.ts',
    'lib/useClassLookup.ts -> data5e/hooks.ts (type)',
    'lib/useClassLookup.ts -> data5e/spellLookup.ts',
    'lib/usePickSourcePolicy.ts -> data5e/sourceFilter.ts',
    'lib/usePickSourcePolicy.ts -> stores/sourcePolicy.ts',
    'lib/useThemeFonts.ts -> theme/libraryFonts.ts',
    'lib/useUndoOffer.ts -> engine/types.ts (type)',
  ],
  // data5e's normalizer, rule packs and registry view import the engine, so
  // each of these is a layer cycle. They are pure helpers, and the purity
  // walk below still checks what they run. Fixing them means moving the
  // helpers below both layers: the entry text reader (`entries/plainText`
  // with `tags` and `inlineTags`), `editionOf` with `pickForVersion` and the
  // source edition table (split from `rulesVersion`, which imports
  // `normalize`), and `subraceBelongsTo`.
  engine: [
    'engine/conditions.ts -> data5e/rulesVersion.ts',
    'engine/effects/class.ts -> data5e/entries/plainText.ts',
    'engine/effects/classVariants.ts -> data5e/entries/plainText.ts',
    'engine/effects/proseScan.ts -> data5e/entries/plainText.ts',
    'engine/effects/race.ts -> data5e/subraceOptions.ts',
    'engine/summarize.ts -> data5e/entries/plainText.ts',
  ],
  // Storage reads rule packs through the data layer, and the backup and the
  // lifecycle reach into app state.
  db: [
    'db/backup.ts -> data5e/rulePack.ts',
    'db/backup.ts -> stores/onboarding.ts',
    'db/backup.ts -> stores/tableRules.ts',
    'db/characterRepo.ts -> data5e/rulePack.ts',
    'db/db.ts -> data5e/rulePack.ts (type)',
    'db/homebrewRepo.ts -> data5e/rulePack.ts',
    'db/lifecycle.ts -> stores/dbLifecycle.ts',
    'db/repoint.ts -> data5e/rulePack.ts',
  ],
  // The audit reads two sheet helpers that belong below the UI, the entries
  // renderer draws a dice chip from the UI kit, and the data status, the
  // registry view context and the table rules are kept in stores.
  data5e: [
    'data5e/audit/analyze.ts -> features/sheet/spellRolls.ts',
    'data5e/audit/capabilityScope.ts -> features/sheet/combatCapabilities.ts',
    'data5e/engineAdapter.ts -> stores/tableRules.ts',
    'data5e/entries/renderEntries.tsx -> ui/RollChip.tsx',
    'data5e/hooks.ts -> stores/dataStatus.ts',
    'data5e/hooks.ts -> stores/registryViewContext.ts',
    'data5e/loader.ts -> stores/dataStatus.ts',
  ],
  // Held rolls and the dice tray name roll types the UI kit declares, while
  // the UI kit reads those stores: a type cycle.
  stores: [
    'stores/diceTray.ts -> ui/d20Tests.ts (type)',
    'stores/heldRoll.ts -> ui/ChipFace.tsx (type)',
    'stores/heldRoll.ts -> ui/d20Tests.ts (type)',
  ],
};

/**
 * Imports from one feature into another, past its `index.ts`, on main when
 * the rule was added (2026-12-11), when no feature had an `index.ts`.
 */
const KNOWN_CROSS_FEATURE: readonly string[] = [
  'features/characters/CharacterImportPreview.tsx -> features/homebrew/importPreview.ts',
  'features/characters/CharacterImportPreview.tsx -> features/homebrew/loadOfficialIndex.ts',
  'features/characters/CharacterListPage.tsx -> features/creator/draft.ts',
  'features/characters/CharacterListPage.tsx -> features/onboarding/GettingStarted.tsx',
  'features/characters/importPreview.ts -> features/homebrew/importPreview.ts',
  'features/creator/CreatorPage.tsx -> features/sheet/CharacterSourcesSection.tsx',
  'features/creator/CreatorPage.tsx -> features/sheet/SpellManager.tsx',
  'features/creator/OriginChoices.tsx -> features/sheet/SpellInfoSheet.tsx',
  'features/creator/shortfalls.ts -> features/sheet/SpellManager.tsx',
  'features/creator/shortfalls.ts -> features/sheet/spellTrim.ts',
  'features/creator/spellPrompt.ts -> features/sheet/spellData.ts',
  'features/creator/spellPrompt.ts -> features/sheet/spellMeta.ts',
  'features/homebrew/importPreview.ts -> features/characters/homebrewExport.ts',
  'features/library/LibraryPage.tsx -> features/workshop/editorTypes.ts',
  'features/settings/SettingsPage.tsx -> features/onboarding/Status.tsx',
  'features/settings/SettingsPage.tsx -> features/onboarding/useOfflineReadiness.ts',
  'features/settings/SettingsPage.tsx -> features/workshop/collections.ts',
  'features/sheet/BuildPage.tsx -> features/creator/OriginChoices.tsx',
  'features/sheet/BuildPage.tsx -> features/creator/pickerHints.ts',
  'features/sheet/BuildPage.tsx -> features/settings/HouseRulesSection.tsx',
  'features/sheet/BuildPage.tsx -> features/settings/RuleSheet.tsx',
  'features/sheet/ContentSection.tsx -> features/workshop/collectionSwitches.ts',
  'features/sheet/ContentSection.tsx -> features/workshop/collections.ts',
  'features/sheet/RestSheet.tsx -> features/settings/RuleSheet.tsx',
  'features/sheet/SheetLayout.tsx -> features/characters/characterActions.ts',
  'features/sheet/SheetLayout.tsx -> features/dice/DiceTray.tsx',
  'features/sheet/tabs/PlayTab.tsx -> features/settings/RuleSheet.tsx',
  'features/workshop/BooksPage.tsx -> features/settings/SourcesSection.tsx',
  'features/workshop/ChangeSheet.tsx -> features/library/findEntity.ts',
  'features/workshop/CollectionPage.tsx -> features/homebrew/PackReviewSheet.tsx',
  'features/workshop/CollectionPage.tsx -> features/library/browseTypes.ts',
  'features/workshop/ImportSheet.tsx -> features/homebrew/HomebrewImportPreview.tsx',
  'features/workshop/ImportSheet.tsx -> features/homebrew/homebrewUrl.ts',
  'features/workshop/ImportSheet.tsx -> features/homebrew/importPreview.ts (type)',
  'features/workshop/ImportSheet.tsx -> features/homebrew/importText.ts',
  'features/workshop/ImportSheet.tsx -> features/homebrew/importUrl.ts',
  'features/workshop/MakeSheet.tsx -> features/library/findEntity.ts',
  'features/workshop/PickFields.tsx -> features/homebrew/pickWords.ts',
  'features/workshop/RulesPage.tsx -> features/homebrew/PackReviewSheet.tsx',
  'features/workshop/RulesPage.tsx -> features/settings/HouseRulesSection.tsx',
  'features/workshop/WorkshopHome.tsx -> features/homebrew/PackReviewSheet.tsx',
  'features/workshop/WorkshopHome.tsx -> features/settings/RuleSheet.tsx',
  'features/workshop/WorkshopPage.tsx -> features/library/findEntity.ts',
  'features/workshop/WritePackSheet.tsx -> features/homebrew/PackReviewSheet.tsx',
  'features/workshop/WritePackSheet.tsx -> features/homebrew/importPreview.ts',
  'features/workshop/WritePackSheet.tsx -> features/settings/HouseRulesSection.tsx',
  'features/workshop/WritePackSheet.tsx -> features/settings/RuleSheet.tsx',
  'features/workshop/cards/actions.tsx -> features/homebrew/pickWords.ts',
  'features/workshop/cards/actions.tsx -> features/sheet/slotCost.ts',
  'features/workshop/cards/rolls.tsx -> features/sheet/effectsInPlay.ts',
  'features/workshop/editors/ItemEditor.tsx -> features/homebrew/itemFields.ts',
  'features/workshop/editors/ItemEditor.tsx -> features/homebrew/spellGrant.ts',
  'features/workshop/editors/SpellEditor.tsx -> features/sheet/spellMeta.ts',
  'features/workshop/editors/SpellEditor.tsx -> features/sheet/spellRolls.ts',
  'features/workshop/editors/SpellEditor.tsx -> features/sheet/spellcastingMarks.tsx',
  'features/workshop/yours.ts -> features/library/browseTypes.ts',
];

/**
 * Names some layers may not import from a module they may otherwise use, each
 * as `module` (a path under `src/`), the export, and the layers barred from it.
 */
const BARRED_NAMES: ReadonlyArray<{ module: string; name: string; layers: readonly string[] }> = [
  // A homebrew write is announced by the repo that made it, once committed
  // (`db/changes.ts`), and the registry invalidates itself on that. A screen
  // or a repo that calls it after a write is covering for a write the repos
  // failed to announce. A repair and a release installed still call it, from
  // the data layer and the UI kit.
  { module: 'data5e/registry.ts', name: 'invalidateRegistry', layers: ['db', 'features'] },
];

/**
 * What the engine's code may run, followed through each runtime import: an
 * engine file that imports a data5e module which imports React is as impure
 * as one that imports React itself. data5e is here only for the known engine
 * crossings above.
 */
const ENGINE_REACH = ['engine', 'lib', 'dice', 'data5e'];

// The text of every production source by its path under `src/`
// (`engine/derive.ts`), and the path of every file there, whatever its kind.
const sources = srcKeyed(
  import.meta.glob(['./**/*.{ts,tsx}', '!./**/*.test.{ts,tsx}'], {
    query: '?raw',
    import: 'default',
    eager: true,
  }) as Record<string, string>,
  '.',
);
const files = new Set(Object.keys(import.meta.glob('./**/*')).map((key) => key.slice(2)));

const byName = new Map(LAYERS.map((layer, rank) => [layer.name, { layer, rank }]));

/** The matrix layer of a path under `src/`, or undefined outside the matrix. */
function layerOf(path: string): string | undefined {
  const [top = '', ...rest] = path.split('/');
  if (rest.length === 0) return ROOT_FILES.get(top);
  // A feature lives in its own folder, never loose in `features/`.
  if (top === 'features' && rest.length < 2) return undefined;
  return byName.has(top) ? top : undefined;
}

const rankOf = (name: string) => byName.get(name)?.rank ?? -1;
const featureOf = (path: string) => path.split('/')[1];
const isFeatureIndex = (path: string) => /^features\/[^/]+\/index\.tsx?$/.test(path);

const parsed = new Map<string, Import[]>();
function importsIn(file: string): Import[] {
  let found = parsed.get(file);
  if (found === undefined) {
    found = importsOf(sources.get(file) ?? '', file);
    parsed.set(file, found);
  }
  return found;
}

function bannedIn(layer: Layer, file: string): readonly string[] {
  const ui = typeof layer.ui === 'function' ? layer.ui(file) : layer.ui;
  return [...(ui ? [] : UI_PACKAGES), ...(layer.bans ?? [])];
}

interface Found {
  /** Imports of a layer after the importer's own. */
  upward: string[];
  /** Imports from one feature into another, past its `index.ts`. */
  crossFeature: string[];
  /** Packages the importer's layer must not use. */
  packages: string[];
  /** Imports the rules cannot place: computed, or naming no layer. */
  unplaced: string[];
}

function scan(): Found {
  const found: Found = { upward: [], crossFeature: [], packages: [], unplaced: [] };
  for (const file of sources.keys()) {
    const layer = byName.get(layerOf(file) ?? '')?.layer;
    // A file outside the matrix fails the first test.
    if (layer === undefined) continue;
    const from = layer.name;
    for (const imp of importsIn(file)) {
      const kind = imp.typeOnly ? ' (type)' : '';
      if (imp.computed) {
        found.unplaced.push(`${file} -> import(${imp.spec}) (computed: cannot be checked)`);
        continue;
      }
      const target = targetOf(imp.spec, file);
      if (target === undefined) {
        if (bannedIn(layer, file).some((pkg) => matchesPackage(imp.spec, pkg))) {
          found.packages.push(`${file} -> ${imp.spec}${kind}`);
        }
        continue;
      }
      const to = resolveIn(target.replace(/\?.*$/, ''), files) ?? target;
      const toLayer = layerOf(to);
      if (toLayer === undefined) {
        found.unplaced.push(`${file} -> ${to} (in no layer)`);
        continue;
      }
      // A worker is an entry point of its own: naming it by URL loads none of its code.
      if (imp.url && toLayer === 'workers') continue;
      const entry = `${file} -> ${to}${kind}`;
      if (rankOf(toLayer) > rankOf(from)) found.upward.push(entry);
      else if (
        from === 'features' &&
        toLayer === 'features' &&
        featureOf(file) !== featureOf(to) &&
        !isFeatureIndex(to)
      ) {
        found.crossFeature.push(entry);
      }
    }
  }
  for (const list of Object.values(found)) list.sort();
  return found;
}

let scanned: Found | undefined;
const found = () => (scanned ??= scan());

/**
 * What `file` takes from `module` (a path under `src/`), as the import reader
 * names it: each export by its name, `*` for anything there.
 */
function namesFrom(file: string, module: string): string[] {
  return importsIn(file).flatMap((imp) => {
    const target = targetOf(imp.spec, file);
    if (target === undefined || resolveIn(target, files) !== module) return [];
    return [...(imp.names ?? ['*'])];
  });
}

/**
 * Every file the engine's code runs, from its production files through the
 * layers it may reach, with each step that leaves them: `file -> specifier`.
 * Type-only imports are erased before the code runs, so they are not
 * followed.
 */
function engineReach(): { reached: Set<string>; leaks: string[] } {
  const banned = [...UI_PACKAGES, ...ENGINE_BANS];
  const known = new Set(sources.keys());
  const reached = new Set<string>();
  const leaks: string[] = [];
  const queue = [...known].filter((f) => f.startsWith('engine/'));
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (reached.has(file)) continue;
    reached.add(file);
    for (const { spec, typeOnly, computed } of importsIn(file)) {
      if (typeOnly) continue;
      if (computed) {
        leaks.push(`${file} -> import(${spec}) (computed: the walk cannot follow it)`);
        continue;
      }
      const target = targetOf(spec, file);
      if (target === undefined) {
        if (banned.some((pkg) => matchesPackage(spec, pkg))) leaks.push(`${file} -> ${spec}`);
        continue;
      }
      if (target.endsWith('.json')) continue;
      if (!ENGINE_REACH.includes(topFolder(target))) {
        leaks.push(`${file} -> ${spec} (layer: ${topFolder(target)})`);
        continue;
      }
      const resolved = resolveIn(target, known);
      if (resolved === undefined) leaks.push(`${file} -> ${spec} (not found)`);
      else queue.push(resolved);
    }
  }
  return { reached, leaks };
}

describe('architecture', () => {
  it('places every file under src in a layer of the matrix', () => {
    expect(
      [...files].filter((f) => layerOf(f) === undefined),
      'Files outside the layer matrix: add their folder to LAYERS and to docs/architecture.md',
    ).toEqual([]);
  });

  it('finds files in every layer', () => {
    // Guards against a glob or path bug making the other tests pass on nothing.
    expect([...sources.keys()].filter(isTestFile)).toEqual([]);
    expect(sources.size).toBeGreaterThan(400);
    for (const { name } of LAYERS) {
      expect(
        [...files].some((f) => layerOf(f) === name),
        `no file in ${name}`,
      ).toBe(true);
    }
  });

  it('places every import in a layer', () => {
    expect(found().unplaced).toEqual([]);
  });

  it('imports no layer above its own, past the known list', () => {
    const known = new Set(Object.values(KNOWN_UPWARD).flat());
    expect(
      found().upward.filter((c) => !known.has(c)),
      'Imports up the layer order (docs/architecture.md). Move the code, or change the matrix in the doc and here; do not add to KNOWN_UPWARD',
    ).toEqual([]);
  });

  it('imports another feature only through its index.ts, past the known list', () => {
    const known = new Set(KNOWN_CROSS_FEATURE);
    expect(
      found().crossFeature.filter((c) => !known.has(c)),
      'Imports into another feature (docs/architecture.md). Import its index.ts, or move the shared code down a layer; do not add to KNOWN_CROSS_FEATURE',
    ).toEqual([]);
  });

  it('lists no known crossing the code no longer has', () => {
    const upward = new Set(found().upward);
    const crossFeature = new Set(found().crossFeature);
    const stale = [
      ...Object.values(KNOWN_UPWARD)
        .flat()
        .filter((c) => !upward.has(c)),
      ...KNOWN_CROSS_FEATURE.filter((c) => !crossFeature.has(c)),
    ];
    expect(stale, 'Known crossings the code no longer has: delete their lines').toEqual([]);
    const misfiled = Object.entries(KNOWN_UPWARD).flatMap(([layer, list]) =>
      list.filter((c) => layerOf(c.split(' -> ')[0] ?? '') !== layer),
    );
    expect(misfiled, 'Known crossings filed under another layer').toEqual([]);
  });

  it('imports no name barred from its layer', () => {
    const barred: string[] = [];
    for (const { module, name, layers } of BARRED_NAMES) {
      const takers = [...sources.keys()].filter((f) => namesFrom(f, module).includes(name));
      // Read where it may still be imported, so a broken name reader cannot
      // pass by finding nothing.
      expect(
        takers.some((f) => !layers.includes(layerOf(f) ?? '')),
        `nothing imports ${name}`,
      ).toBe(true);
      for (const file of sources.keys()) {
        if (!layers.includes(layerOf(file) ?? '')) continue;
        const taken = namesFrom(file, module).filter((n) => n === name || n === '*');
        for (const n of taken) barred.push(`${file} -> ${module} (${n})`);
      }
    }
    expect(
      barred.sort(),
      'Names barred from these layers (docs/architecture.md). A homebrew write is announced by its repo, so nothing calls invalidateRegistry after one',
    ).toEqual([]);
  });

  it('imports no package its layer may not use', () => {
    expect(found().packages, 'Packages outside their layers (docs/architecture.md)').toEqual([]);
  });

  it('keeps engine/vocabulary.ts free of imports, so every layer can read it', () => {
    expect(sources.has('engine/vocabulary.ts')).toBe(true);
    expect(importsIn('engine/vocabulary.ts').map(({ spec }) => spec)).toEqual([]);
  });

  it('keeps the engine pure through what it runs from data5e, lib and dice', () => {
    const { reached, leaks } = engineReach();
    // The walk leaves the engine (data5e's plain text and normalize today), so
    // a broken glob or resolver cannot pass by finding nothing.
    expect([...reached].some((f) => f.startsWith('data5e/'))).toBe(true);
    expect(leaks).toEqual([]);
  });
});
