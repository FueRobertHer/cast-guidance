# Content and attribution notice

> **DRAFT, not legal advice.** This page describes what the app does with game
> content, as far as the code shows, sets out the options, and records the
> owner's decisions so far (the checklist at the end). It stays a draft until
> the SRD default ships and one question has been to counsel. Tracked in
> [#111](https://github.com/FueRobertHer/cast-guidance/issues/111) (LEGAL-001).

## Scope of the code license

Cast Guidance's original source code is released under the [MIT License](../LICENSE).
That license covers the code the owner wrote and nothing else. It does not grant
any right in:

- the book titles in `src/data5e/sourceNames.ts`;
- the names, terms and rules text in `src/rules/cast-guidance/`;
- any game content the app downloads at runtime;
- any trademark, including "Dungeons & Dragons" and "D&D".

Bundled open source code keeps its own licenses, listed in
[`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md), which is generated from the
production build (`bun run notices`).

## Where the game data comes from

The repository and the built app contain no compendium. The game data is
downloaded at runtime, on the user's device:

- **Source.** The 5etools dataset, from the community mirror
  [`5etools-mirror-3/5etools-src`](https://github.com/5etools-mirror-3/5etools-src).
- **Which release.** On a fresh install the app asks GitHub's API
  (`api.github.com/repos/5etools-mirror-3/5etools-src/tags`) for the mirror's
  release tags and installs the newest one compatible with this build (same major
  version as the build's `DATA_TAG`, see `isCompatibleTag` in
  `src/data5e/config.ts`). If the list does not arrive within
  `BOOT_TAG_RESOLVE_TIMEOUT_MS` (3 seconds), it installs `DATA_TAG` itself
  (`v2.42.0` today), which is the fallback, not a fixed pin. Later
  releases are offered as updates the user can accept or decline.
- **How.** Files come through jsDelivr
  (`cdn.jsdelivr.net/gh/5etools-mirror-3/5etools-src@<tag>/data/`), with
  `raw.githubusercontent.com` as the fallback. An update first asks GitHub's API
  (`api.github.com/repos/5etools-mirror-3/5etools-src/compare/<from>...<to>`)
  which files the new release changed, downloads those, and copies the rest from
  the release already on the device. If GitHub does not say, it downloads them all.
- **Where it is kept.** Only in the browser's IndexedDB on that device. The app
  has no server of its own that stores or serves the data.

**What the mirror contains.** The mirror republishes the text of published
books, including content that is not part of any System Reference Document
(SRD). The app fetches the whole installed release, and by default shows only
the SRD content in it (see below). Whether an app that fetches this material, as
opposed to hosting it, falls within the Wizards of the Coast Fan Content Policy,
or any other permission, is not settled by this draft and should be reviewed by
counsel.

## What does ship with the app

These are in the repository and in the built JavaScript, so they need a
decision even though the compendium does not ship:

- **Book titles.** `src/data5e/sourceNames.ts` maps about 190 5etools source codes
  to full book titles and a category (for example "Player's Handbook (2014)"), so
  source badges can render before any data has downloaded. Its header says it was
  generated from the data's own source table (`js/parser.js` at v2.40.0). That is
  not a mismatch with `DATA_TAG`: the app installs the newest compatible release,
  and an unknown code falls back to the bare abbreviation. Owner's decision
  (2026-11-08): keep the table, with comments that do not name the dataset.
  Taking titles from the data the user loads, and shipping no table, is a
  possible later change.
- **Curated mechanics.** `src/rules/cast-guidance/` (which replaced
  `src/engine/curated/curatedEffects.ts` and the engine's other hard-coded
  tables; see `docs/rule-sets.md`) holds seven JSON rule-set files, 788 rows in
  all. The rows hand-code mechanics that the game data gives only in prose, or
  whose structured fields disagree with its text (for example Alert's +5
  initiative, Lay on Hands as 5 times paladin level, Rage uses by level). Each
  row's `keys` name, in lowercase, the features, feats, species traits or items
  it covers: 1,261 keys, 1,172 of them distinct. 940 of the distinct keys end
  in a source code, naming 60 books; some refer to non-SRD books (for example
  TCE and XPHB). The comment that opened `curatedEffects.ts` called these
  "facts of the game rules", as `src/engine/curated/spendLinks.ts` still says
  of the spend prices; that is the author's view, to be confirmed in review.
  Owner's decision (2026-11-08): keep them as they are for now. Shipping only
  the SRD ones, with the rest in a separate rules file loaded beside the user's
  own data, is a possible later change; it waits until the app can load data
  the user brings, since until then it would only switch those mechanics off.
  When that decision was recorded, this page said the file hand-coded "the
  numbers of 46 common features"; the counts here are from this revision.
  Apart from keys, the files carry this text:
  - `curated.json`, 240 rows: numbers and small formulas (uses, bonuses, armor
    class, hit points), proficiencies and choices by name, 156 labels (feature
    names, some with a few words on what they give, at most 10 words) and 26
    short notes, sentences or conditions (at most 14 words) that paraphrase
    what a feature grants or when it applies.
  - `roll-advantages.json`, 181 rows: which d20 tests have advantage, and 159
    conditions on it (at most 16 words, for example "Only against effects you
    can see").
  - `spend.json`, 115 rows: which pool, spell slot or Hit Point Die a feature
    spends, how much, and the action it takes; 9 short notes (at most 11
    words), 7 labels, and 5 other names or phrases (at most 3 words).
  - `items.json`, 106 rows (47 `wornTags`, 24 `charges`, 22 `itemDc`, 13
    `itemSpells`): numbers (charges and their costs, regain dice, bonuses,
    attack bonuses, save DCs), spell and class names, and the kinds of data tag
    a row overrides. No notes or labels.
  - `standing.json`, 80 rows: resistances, immunities, senses, speeds and a few
    proficiencies and choices by name, 25 short notes (at most 6 words, for
    example "nonmagical"), one sentence (9 words) and 11 labels.
  - `roll-extras.json`, 68 rows: dice, bonuses and rerolls added to d20 tests,
    and 17 conditions on them (at most 14 words).
  - `spell-rests.json`, 3 rows: the spells a rest gives back, by name.
  - Review (2026-12-11): all 488 notes, conditions, labels and short names were
    compared with the text of the entries they describe. The 20 that shared a
    run of six or more words with it were reworded in the app's own words; none
    shares such a run now.
- **Descriptions.** The web app manifest and the README describe the app as a
  "character creator and play sheet, compatible with fifth edition", the usual
  wording for products that are not official. The trademarks are named only in
  the disclaimer below (owner's decision, 2026-11-08).
- **Test fixtures** in `tests-fixtures/` are synthetic entities that only mimic
  the JSON schema; they contain no book text.

## User homebrew

Users can import 5etools-format homebrew from a file or from a URL they supply.
URL imports are limited to `raw.githubusercontent.com`,
`gist.githubusercontent.com` and `cdn.jsdelivr.net` (see
`src/features/homebrew/homebrewUrl.ts` and the CSP in `vercel.json`). The app
stores imported homebrew only on the device and does not publish it. The user who
imports a file is responsible for having the right to use it; a line saying so
could be added near the import controls.

## Trademark disclaimer (draft wording)

> Cast Guidance is unofficial fan software. It is not affiliated with, endorsed,
> sponsored or approved by Wizards of the Coast LLC. Dungeons & Dragons and D&D
> are trademarks of Wizards of the Coast LLC. Game data is downloaded at runtime
> from a third-party community mirror and is not part of this software or its
> license.

Where it could appear: the README, this page, and the About section in Settings.
If the owner adopts the Fan Content Policy, that policy prescribes its own notice
text, which would replace or extend this one.

## Options for the owner

1. **Rely on the Fan Content Policy.** Keep fetching the mirror and present the
   app as free, unofficial fan content with the policy's required notice. Open
   questions for counsel: whether the policy covers software that fetches
   republished book text, and whether the shipped titles and curated mechanics
   are fine under it.
2. **Restrict to an SRD.** Limit the data to SRD 5.1 or SRD 5.2, both released
   under CC-BY-4.0, which permits reuse with attribution. That needs a data
   source (or a filter) that contains only SRD content, the CC-BY-4.0
   attribution statement that each SRD specifies, and a review of the shipped
   titles and curated mechanics against the SRD.
3. **Keep the mirror as it is.** Change nothing in how data is fetched, add the
   trademark disclaimer, and accept the remaining risk knowingly.

These can be combined, for example an SRD-only default with the full mirror as
an explicit user choice; that is a product decision as much as a legal one.

**Chosen 2026-12-11:** that combination. SRD content is the default, and the
full data is a choice each user makes in Settings. The free rules are now the
default: a fresh install shows only SRD content, and a device that already held
the game data keeps it until its player answers a one-time question. This page
will describe it in full, with the SRD attribution, once that ships.

## Owner checklist

Open on #111 until the owner signs off:

- [ ] Legal review of this notice and of the trademark disclaimer wording. Narrowed
      2026-12-11 to one question for counsel: whether offering the full data as
      a choice the user makes is acceptable.
- [x] Approve the short trademark line in the README ("Game data & copyright").
      Approved 2026-12-11; the README no longer marks it as draft.
- [x] Choose the content approach: Fan Content Policy, SRD only, or the mirror as
      it is (or a combination). Chosen 2026-12-11: SRD by default, the full
      data as an explicit choice (see "Options for the owner").
- [x] Decide whether the shipped book titles (`sourceNames.ts`) and curated
      mechanics (`curatedEffects.ts`, now `src/rules/cast-guidance/`) are acceptable. Both kept for now
      (2026-11-08); see "What does ship with the app". Decided again on
      2026-12-11 against the counts above: kept, and the short notes and
      conditions get one review for wording that follows the books closely.
- [x] Settings said "Nothing ships with the app itself" under the game data
      section, but the book titles and curated mechanics do ship. Reworded
      2026-12-11: "The app itself carries only book titles and the rules it
      needs to work out your sheet." The same change took the data project's
      name off that paragraph and off the spell editor's search tags
      (`src/app/upstreamName.test.ts` now holds every screen to that).
- [x] Settings says "None of it is sent to a server", but `<Analytics />` from
      `@vercel/analytics` was always mounted and sent page views to Vercel with
      the page path, which held the character id (`/c/<id>/...`). Decided
      2026-11-21 (#413): analytics is opt-in per build. Only a build with
      `VITE_ANALYTICS=vercel` contains the package (`src/features/settings/analytics.tsx`),
      and its `beforeSend` (`analyticsUrl.ts`) replaces every id and name in the
      path with a placeholder and sends nothing for an address no route claims.
      The default build has no analytics, and production has none until the
      owner sets the variable in the Vercel project. The data, release list and
      homebrew fetches still reach jsDelivr and GitHub. Turning analytics on
      also needs `THIRD_PARTY_NOTICES.md` to list `@vercel/analytics`, which
      only the flagged build ships; `notices:check` compares the file with the
      default build, so the notices script has to learn the flagged build first.
- [x] Confirm the copyright holder in `LICENSE`: "Fue Her" (commits also come
      from the GitHub account FueRobertHer). Confirmed 2026-12-11.
- [x] Confirm the repository is public: the About links in Settings point at
      GitHub blob URLs, which only open for a public repository. Confirmed
      2026-12-11: it is public and stays public.
- [x] Decide whether `THIRD_PARTY_NOTICES.md` should also carry esbuild's MIT
      license text (Copyright (c) 2020 Evan Wallace) for Rolldown's runtime
      helpers. Rolldown's own THIRD-PARTY-LICENSE credits esbuild and Rollup,
      and its LICENSE points there. Yes (2026-12-11): Rolldown's entry now
      reproduces the opening of that file, Rollup's and esbuild's licenses
      (`thirdPartyCutBefore` in `scripts/third-party-notices.overrides.json`).
- [ ] Approve the final wording of this page, then drop the DRAFT banner.
