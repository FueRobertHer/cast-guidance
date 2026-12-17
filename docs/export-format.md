# Character export format

A "Download" from the character list writes a single self-contained JSON file.
This documents its shape, versioning, and how import treats it. (Source of
truth: `src/lib/guards.ts`, `src/db/characterRepo.ts`,
`src/features/characters/homebrewExport.ts`.) Settings also writes a second
kind of file, the full-device backup, described under
[Full backup](#full-backup-cast-guidance-backup1).

## Envelope

```jsonc
{
  "$format": "cast-guidance/character@1",
  "character": { /* CharacterDoc, see src/engine/types.ts */ },
  "homebrew": [
    { "fileName": "my-brew.json", "json": { /* a 5etools homebrew file */ } }
  ]
}
```

- **`$format`**: the envelope version. Import rejects anything else.
- **`character`**: the stored `CharacterDoc`: choices + play state, never derived
  results. Carries its own `schemaVersion` (currently `1`). Never the stored
  row's `revision`: that is a per-write token the save check between tabs
  uses (REL-007, #98), stripped from every read, so no export carries it. One
  in an imported file (from a build that leaked it) is dropped, and the import
  gets a revision of its own.
- **`homebrew`**: only the homebrew files the character actually depends on
  (matched by the source ids its refs use), each as a **minimal DTO**:
  `{ fileName, json }`. No local-only fields (`enabled`, `editable`, `addedAt`,
  `rev`, content-hash id) are exported.

## Versioning

- **Envelope (`@1`)**: bump the suffix only for a breaking envelope change.
- **`character.schemaVersion`**: the migration chain in `src/engine/migrate.ts`
  runs step `N → N+1` on load and import. An older version migrates forward; a
  version **newer** than this build supports is rejected with a clear message
  (never silently coerced).

## What import guarantees

Import (`characterRepo.importFromText` → `importExport`) is validated and
transactional:

1. **Size/shape limits** (`assertJsonWithinLimits`, `assertCharacterExport`,
   `assertCharacterDoc`) reject malformed, oversized, deeply-nested, or
   wrong-typed files **before any write**.
2. **Migration** rejects a future `schemaVersion`; older docs migrate.
3. **Embedded homebrew identity + metadata are recomputed from content**
   (`buildHomebrewRow`): a file cannot forge an id to overwrite unrelated local
   homebrew, claim `editable`, or misrepresent its counts. Identical content
   (same hash) already present is skipped.
4. **Transactional commit**: the character and its homebrew are written in one
   Dexie transaction; a failure rolls back every related write.
5. **Id collision**: if the character id already exists locally, a fresh id is
   assigned (the import is a copy, never a silent overwrite).

## The character's source list (`allowedSources`)

`character.allowedSources` is the list of books this character's table allows,
set on its Build page. It travels inside `character`, so the envelope and
`schemaVersion` are unchanged.

- **Empty, missing, or no usable strings** means no restriction. Exports made
  before the list was editable read this way.
- **Entries that are not strings are ignored** (the guards only check that the
  field is an array), as are blank strings. A list with at least one usable
  string still restricts.
- **A non-empty list** narrows this character's pickers (classes, species,
  backgrounds, feats, optional features, spells to learn, item search) to those
  books. It replaces the importing device's own source settings for this
  character rather than combining with them, so an imported character shows its
  own table's options. The library and search keep using the device settings.
- **Ids are 5etools source ids** ("PHB", "XGE"). They are respelled to the
  dataset's casing when read, so `"phb"` works; an id the device does not know
  is kept as written and shown as "Not on this device" instead of being dropped.
- **A list is fixed.** Books added to the dataset later, and homebrew imported
  afterwards, are not on it until someone adds them.
- **It is a permission, not a dependency.** Listing a homebrew source does not
  pull that homebrew into an export; only the homebrew the character's picks
  actually use is embedded.
- **It never removes anything.** Picks already on the character from books
  outside the list stay and derive as before; the Build page names them.
- **Import never touches the importing device's source settings.**

## The character's collection switches (`sourceSwitches`)

`character.sourceSwitches` turns a collection on or off for this character,
over the device's choice. It travels inside `character` beside
`allowedSources`, so the envelope and `schemaVersion` are unchanged.

```jsonc
"sourceSwitches": { "on": ["KIB"], "off": ["MyHomebrew"] }
```

- **Missing, or both lists empty**, switches nothing: the character's pickers
  are exactly what they were without the field. Exports made before it existed
  read this way.
- **Keyed by source id**, like `allowedSources`, and cleaned the same way when
  read: respelled to the dataset's casing, blanks and non-strings ignored, ids
  this device does not know kept. A collection's switch is the switch of the
  sources its file declares (`_meta.sources[].json`), so a file with three
  books is three ids.
- **`off`** drops that source from this character's pickers, even where the
  device shows it. **`on`** shows it, even where the device's source settings
  hide it. A source on both lists reads as off.
- **Everything except these.** A source on neither list follows the device's
  settings, or the character's `allowedSources` when that list is set, so a
  book or file added later shows. The switches go over the list: an `off`
  source is hidden even when listed, an `on` one shown even when not.
- **Pickers, as for the list, and one collection more.** Picks already on the
  character from a source switched off stay and derive as before; the Build
  page names them. The library and search keep using the device settings.
  Changes to the books (`MyChanges`) is the exception: switched off, the
  character gets the book's version of every entry it changes, on the sheet
  as well as in the pickers. A rule pack's changes follow its Apply to, not a
  switch.
- **`on` brings back a file switched off on this device, for this character
  alone.** The device keeps a file it has turned off out of everyone's data;
  a character whose `on` names a source that file declares sees the file in
  its pickers and on its sheet, as if it were on.
- **It is a permission, not a dependency.** Switching a homebrew source on does
  not pull that homebrew into an export.
- **The guards check the shape only**: `sourceSwitches` must be an object and
  `on` and `off`, when present, arrays. Anything inside them is read
  tolerantly, as above.

## Optional character fields

These are optional fields of `character`. A file without them imports as a
character that never used the feature, so none of them changed the envelope or
`schemaVersion`. `assertCharacterDoc` (`src/lib/guards.ts`) checks the shape;
anything it does not check is read tolerantly.

- **`avatar`**: a portrait as a data URL, `data:image/(jpeg|png|webp);base64,...`
  and at most 64,000 characters (`src/lib/avatar.ts`). The app crops and
  compresses a portrait to 128 px square before storing it. An invalid,
  oversized or non-raster value (SVG and external URLs included) is **dropped**
  and the rest of the character still imports. Portraits make a file larger.
- **`campaign`**: a string, the table tag the roster groups by.
- **`pinned`**: a boolean, the character sits at the top of the roster.
- **`bio`**: an object of strings (`appearance`, `personality`, `ideals`,
  `bonds`, `flaws`, `backstory`). A value that is not a string, or an unsafe
  key, rejects the character.
- **`campaignLog`**: an array of `{ id, kind, title, body?, createdAt }` where
  `kind` is `session`, `npc`, `quest` or `location`. Ids must be unique
  non-blank strings, `title` and `createdAt` strings, `body` a string when
  present.
- **`containers`**: an array of `{ id, name, weightless }`, the named bags and
  carts that equipment can sit in. Ids must be unique and not `stored` or
  `__backpack__` (reserved for the built-in places).
- **`allowedSources`** and **`sourceSwitches`**: see the two sections below.
- Per-character play rules, all optional (types in `src/engine/types.ts`):
  `hpMethod`, `oneUseDice`, `tableRules`, `optionalClassFeatures`,
  `keptEffects`, `addedSpells`.

## Full backup (`cast-guidance-backup@1`)

Settings, "Export full backup" writes one file with everything on the device. It is a
different envelope from the character export, with its own version
(`src/db/backup.ts`, offered in `src/features/settings/BackupSection.tsx`):

```jsonc
{
  "$format": "cast-guidance-backup@1",
  "exportedAt": "2026-12-01T10:00:00.000Z",
  "characters": [ /* CharacterDoc, as in the character export */ ],
  "homebrewFiles": [ /* the stored homebrew rows, with their JSON content */ ],
  "settings": [ { "key": "...", "value": "..." } ]
}
```

- **What it holds.** Every character (without its `revision`), every homebrew
  collection, the settings kept in the database, and the preferences kept in
  `localStorage`: the theme choice, the condition-motion switch, the onboarding
  state, Quick Roll, Remember weapon mode, Roll multi-attacks all at once,
  Auto-dismiss roll results, the Play saves strip and each table rule. Only a
  theme choice of `system`, `light` or `dark` is restored; themes people made,
  which Play sections a character has folded, and the mode each weapon was last
  used in stay on their device. Auto-dismiss roll results
  (`cast-guidance:roll-toast-dismiss`) is `off` or whole seconds from `2` to
  `60`, with no key for the default of 6 seconds; any other value in a file
  leaves the choice as it is.
- **What it leaves out.** The device's database id and the cached dataset state
  (`dbInstance`, `dataTag`, `dataTagRollback`, `dataTagRejected`,
  `dataTagList`), the game content the device shows (`contentScope`: the free
  rules or all game data, which each device chooses for itself, so a restore
  never turns all game data on or off), the character history, and any other
  `cast-guidance:` `localStorage` key not named above. Such a key in a file is
  ignored on restore.
- **Limits**, checked before anything is written (`BACKUP_LIMITS`): a file of
  at most 32 MiB, 1,000,000 JSON nodes, 64 levels of nesting, strings of at
  most 200,000 characters, 500 characters, 256 homebrew collections and 256
  settings. A key named `__proto__`, `prototype` or `constructor` anywhere
  rejects the file.
- **Validation.** Each character goes through the same checks as a character
  import (an invalid portrait is dropped, a stored `revision` is dropped, the
  schema migrates forward), and each homebrew collection is validated and has
  its entity counts recomputed.
- **Versioning.** A `$format` that names a later `cast-guidance-backup@N` is
  refused with "from a newer version of Cast Guidance"; anything else that is
  not `@1` is "not a Cast Guidance backup file". The character envelope is
  not accepted here, and the backup is not accepted as a character file.
- **Restore.** One Dexie transaction. The app's "Restore from backup" always uses **merge**; `restoreFullBackup` also has a **replace** mode that nothing in the UI calls today. **Merge** adds or replaces
  characters, homebrew collections and settings by id or key, and leaves the
  rest of the device alone. **Replace** first clears the characters, their
  history, the homebrew and the non-transient settings, and puts back the
  preferences the backup lacks to their defaults. Either way every restored
  character gets a new `revision`, and the data registry is rebuilt so restored
  homebrew applies at once.

## Compatibility policy

- Older exports (same or lower `schemaVersion`, `@1` envelope) import and
  migrate.
- Newer exports (higher `schemaVersion` or a future envelope) are rejected with
  a message telling the user to update the app. Data is never partially
  applied.
- Regression fixtures for the format live alongside the guard/repo unit tests.
