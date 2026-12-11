# Data audit and the prose judge

How `bun run data:audit` and `bun run data:judge` work, and what the checks cover. The
README has the commands. The pinned release is `DATA_TAG` in `src/data5e/config.ts`; this
page names no tag, so a bump does not change it.

The data audit downloads the real pinned release, runs it through the app's
own normalization, and fails when a count leaves its budget: entities, parser
warnings, unresolved `_copy` targets, spell rolls the dice engine refuses,
`{@tag}`s the renderer does not draw, or a multi-name `additionalSpells` block
nobody has confirmed is a choice. `--tag <tag|latest>` audits another release,
`--write-budget` writes that release's budget entry, `--json <path>` saves the
report, and `--report-only` never exits 1. `.github/workflows/data-audit.yml`
runs it weekly (pinned tag and newest release) and on PRs that touch the data
pipeline. A `DATA_TAG` bump (`src/data5e/config.ts`) needs a budget entry, or `bun run test` fails.
The job summary also names the newest compatible release and says whether it is
newer than the pin (a report, never a failure), and the audit fails when a
built-in rule row (`src/rules/`) has no key that names an entry of the release,
so a rename in the data is fixed in the rows in the same change that bumps it.

The audit also builds the registry the free rules show (`scope: 'srd'`, what a
fresh install shows) from the same files, and budgets its counts per type
exactly, beside `entities` (`srdEntities`; a tag recorded before them gets a
note), so a change in what the free rules hold, or in how the filter reads the
SRD flags, shows in the diff. They are the registry's counts, after `_copy` and
`_versions`, so there are more species, subraces and subclasses than flagged
rows in the files: a species' versions keep its flag, and so does a 2014
subclass the data copies onto its 2024 class. The audit fails when a class the
free rules show has no subclass they show, since the creator would then have
nothing to offer at that class's subclass step.

The audit also checks the prose scanner, which turns trait and feature text
into sheet mechanics with regexes, against a second reader. `bun run
data:judge` asks Jev (TypeSafe AI's judgment-only model, through Vercel AI
Gateway; it needs `AI_GATEWAY_API_KEY`) yes/no questions about every trait and
feature the scanner reads: bonus action, reaction, limited uses, uses equal to
proficiency bonus, short-rest recovery, healing, and a forced save. It also
asks whether each unworded multi-name `additionalSpells` block is a choice.
The answers, a label and a probability per question with no rules text, go to
`scripts/data-judgments.json`, filed under a hash of the prose, so a rerun
asks only about new or changed text. The audit itself never calls a model: it
compares the scanner with the saved answers, counts each confident answer the
scanner contradicts as a disagreement against the tag's `prose` ceiling in the
budget, and quotes the saved branch answer when a block has no verdict. A
limited-uses answer the scanner missed does not count when the sheet already
holds those uses in a per-rest pool from `additionalSpells`. The audit asks the
engine's own collectors about every owner of the prose, so a block the engine
does not read, or a limit it does not keep, still counts, as does a pool that
refills on a rest the short-rest answer confidently contradicts. Any other
disagreement is settled by fixing the scanner or by a verdict in
`prose.allow`. `--dry-run` shows what would be asked and a sample request,
`--limit <n>` runs a trial, and the on-demand `Data judge` workflow
(`.github/workflows/data-judge.yml`) runs it with the repository secret and
returns the updated file as an artifact. To use a direct TypeSafe key instead
of a gateway key, put it in `AI_GATEWAY_API_KEY` and also set
`JEV_ENDPOINT=https://api.typesafe.ai/v1/systemone` and `JEV_MODEL=jev-latest`,
in `.env.local` or the shell. The workflow only passes the key, so it needs a
gateway key.

The audit also classifies 2014/2024 reprint pairs, as groundwork for edition
compatibility (GAME-003). A pair is one `reprintedAs` link between a 2014-rules
printing and a 2024-rules one, for items, base items, spells, races, optional
features, feats, conditions, backgrounds and classes. Links within one edition
(`MPMM` is a 2014-rules book) and subclasses and subraces are left out. Code
diffs the structured fields, such as a spell's school, casting time, range,
components, duration and concentration, and settles prose that reads the same.
What is left is the `reprint@1` set: `bun run data:judge -- --set reprint` asks
Jev whether the two texts describe the same rules, whether only the wording
differs, whether a number changed, and whether it is a different feature. It
runs only when named, because asking it is costly and no check rests on it;
`--dry-run` prints the pair counts, a token estimate and a sample request. Each
pair gets one label: same, wording only, changed, different, or uncertain when
the answers fall short of the thresholds in `proseChecks.ts`, contradict each
other or are not in yet. A changed field always counts, since Jev never sees
those fields. The report lists the counts, which are not a check and cannot fail
the audit, and nothing reaches the app.

Three one-off scoping sets use the same harness to size up work rather than to
check anything. `bun run data:judge -- --set <name>` asks Jev about a wide net
of prose, and `bun run data:judge -- --report <name>` prints a ranked list from
the saved answers, without a key or a model call. No check reads these answers,
and `--set all` and the workflow never ask them. `bonus` sorts check and
initiative bonuses by type, `featchoice` lists the picks feats ask for that the
app does not offer, and `capability` ranks features always available in combat
that have no reminder yet. The `bonus` report quotes the sentences it matched, to show the
phrasings to teach the scanner, so keep that output out of the repository.

`--set spend` asks which pool each feature spends, one `spend-<pool>` set per pool,
because Jev ignores context and each question has to name its pool. Its answers
fed the spend rows (`src/rules/cast-guidance/spend.json`) once, and a person
read every row, so nothing reads them at runtime. `--report spend` lists what is
still outside those rows, and the data audit prints the count.
