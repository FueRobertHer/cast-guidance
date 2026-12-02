/**
 * What importing a homebrew file would do, shown before anything is written
 * (IMP-002). It explains and never refuses: Import is always offered, because
 * a file the old flow imported straight away must still import. The words
 * come from the pure preview (`previewHomebrewImport`, its `notes` and
 * `describeCollision`), so what this says about a clash is what the registry
 * does with it.
 *
 * The Workshop's Import sheet loads this module once an import starts, so the
 * preview, its gathering and its commit stay out of the Workshop's first load
 * and out of the entry chunk.
 */
import { type ReactNode, useId, useRef, useState } from 'react';
import { type ConversionReport, convertedTotal, type EntryNote, notesWith } from '@/convert/types';
import { invalidateRegistry } from '@/data5e/registry';
import { packGuidance, packName, packRefusals } from '@/data5e/rulePack';
import { ensureSourcesVisible } from '@/data5e/sourceFilter';
import { characterRepo } from '@/db/characterRepo';
import type { HomebrewFileRow } from '@/db/db';
import { sameCollection } from '@/db/homebrewOrder';
import { homebrewRepo } from '@/db/homebrewRepo';
import type { PackAppliesTo } from '@/engine/castGuidance';
import { jsonByteSize } from '@/lib/byteSize';
import type { SkippedEntry } from '@/lib/guards';
import { kindName } from '@/lib/kindLabels';
import { QUOTA_GUIDANCE, storageErrorText } from '@/lib/storageErrors';
import { freeStorage } from '@/lib/storageRoom';
import { notifyFailure } from '@/stores/notices';
import { useAppTableRules } from '@/stores/tableRules';
import {
  countsText,
  formatBytes,
  ImportPreviewDialog,
  PreviewFacts,
  PreviewList,
  PreviewSection,
  StatusItem,
  sizeText,
  type Tone,
} from '@/ui/ImportPreview';
import {
  type BookChoice,
  type Dependency,
  describeCollision,
  type HomebrewPreview,
  type OfficialCoverage,
  PACK_WINNER_POLICY,
  previewHomebrewImport,
  WINNER_POLICY,
  whereIn,
} from './importPreview';
import { loadOfficialIndex } from './loadOfficialIndex';
import {
  ApplyTo,
  appliesToAnyone,
  clashLines,
  PACK_SAFE_LINE,
  PackDetails,
} from './PackReviewSheet';

/**
 * Everything a preview reads, for a prepared file: the files here, the
 * official data and the roster. The registry can take a while during a first
 * download (the page shows a Checking line meanwhile); one that cannot be read
 * at all gives a note in the preview, not a failure.
 */
export async function buildHomebrewPreview(
  prepared: PreparedImport,
  bytes: number,
  limitBytes?: number,
): Promise<HomebrewPreview> {
  const [here, official, roster] = await Promise.all([
    homebrewRepo.listSafe(),
    loadOfficialIndex(),
    characterRepo.listSafe().catch(() => ({ characters: [] })),
  ]);
  return previewHomebrewImport({
    row: prepared.row,
    ...(prepared.books === undefined ? {} : { books: prepared.books }),
    bytes,
    ...(limitBytes === undefined ? {} : { limitBytes }),
    existing: here.files,
    official,
    characters: roster.characters,
    skipped: prepared.skipped,
  });
}

/**
 * What an import would store: a file whole, or (a converted compendium) a
 * book at a time, `row` then being the whole file for the preview alone.
 */
export interface PreparedImport {
  row: HomebrewFileRow;
  books?: HomebrewFileRow[];
  /** Entries nothing could read, left out of what is stored. */
  skipped?: SkippedEntry[];
}

/**
 * What an import would store, writing nothing, the same whichever way the
 * file came in (a file, a link or pasted text). A file converted from another
 * app is a compendium of books, so it is stored a book at a time; a homebrew
 * JSON file is stored whole, as its author made it.
 */
export async function prepareHomebrewImport(
  raw: unknown,
  fileName: string,
  conversion: ConversionReport | undefined,
  url?: string,
): Promise<PreparedImport> {
  if (conversion === undefined) return homebrewRepo.prepareFile(raw, fileName, url);
  const { whole, books, skipped } = await homebrewRepo.prepareBooks(raw, fileName, url);
  return { row: whole, books, skipped };
}

/** A count of books, in words. */
const booksText = (n: number) => `${n} ${n === 1 ? 'book' : 'books'}`;

/** Every count in `rows`, added up. */
function totalCounts(rows: readonly HomebrewFileRow[]): Record<string, number> {
  const total: Record<string, number> = {};
  for (const r of rows)
    for (const [k, n] of Object.entries(r.counts)) total[k] = (total[k] ?? 0) + n;
  return total;
}

/**
 * Why the browser clearly has no room for `rows`, or undefined. Asked before
 * writing a byte: a compendium runs to tens of megabytes, and a write that
 * fails part way costs the wait for nothing. "Clearly": only what comes in
 * new is counted, not a file already here or one that takes the place of an
 * older copy of its collection (a book's included), and a browser that cannot
 * say how much room it has is never refused.
 */
async function roomProblem(rows: readonly HomebrewFileRow[]): Promise<string | undefined> {
  const free = await freeStorage();
  if (free === undefined) return undefined;
  const stored = (await homebrewRepo.listMetaSafe()).files;
  const ids = new Set(stored.map((r) => r.id));
  let need = 0;
  for (const r of rows) {
    if (ids.has(r.id) || stored.some((s) => sameCollection(s, r))) continue;
    need += jsonByteSize(r.json);
  }
  if (need <= free) return undefined;
  return `It needs about ${formatBytes(need)}, and the browser has ${formatBytes(free)} left for the app. ${QUOTA_GUIDANCE}`;
}

/**
 * Store the books the player chose, and say what happened. A file of one
 * book is named as a file is; of several, by how many books came in.
 */
async function commitBooks(
  prepared: PreparedImport & { books: HomebrewFileRow[] },
  chosen: ReadonlySet<string> | undefined,
): Promise<{ ok: boolean; message: string }> {
  const books = prepared.books.filter((b) => chosen?.has(b.id) ?? true);
  const { fileName } = prepared.row;
  let committed: Awaited<ReturnType<typeof homebrewRepo.commitBooks>>;
  try {
    const noRoom = await roomProblem(books);
    if (noRoom !== undefined) return { ok: false, message: `Import failed: ${noRoom}` };
    committed = await homebrewRepo.commitBooks(books);
  } catch (err) {
    return { ok: false, message: `Import failed: ${storageErrorText(err)}` };
  }
  const { added, replaced } = committed;
  if (added.length > 0) invalidateRegistry();
  await ensureSourcesVisible(books.flatMap((b) => b.sourceIds)).catch((err: unknown) =>
    notifyFailure('Show sources', err),
  );
  if (added.length === 0) {
    return {
      ok: true,
      message:
        prepared.books.length === 1
          ? `"${fileName}" was already on this device, so nothing was added.`
          : `Those books from "${fileName}" were already on this device, so nothing was added.`,
    };
  }
  const what =
    prepared.books.length === 1 ? `"${fileName}"` : `${booksText(added.length)} from "${fileName}"`;
  const replacing = replaced > 0 ? `, replacing ${booksText(replaced)} imported before` : '';
  return { ok: true, message: `Imported ${what} (${countsText(totalCounts(added))})${replacing}` };
}

/**
 * Import pressed: store the file the preview described, and say what
 * happened. The commit decides again inside its transaction, so a copy another
 * tab imported meanwhile is reported rather than written twice, and a file of
 * a collection here updates it. For a file stored a book at a time, `chosen`
 * holds the books ticked; left out, all.
 */
export async function commitHomebrewImport(
  prepared: PreparedImport,
  chosen?: ReadonlySet<string>,
  applyTo?: PackAppliesTo,
): Promise<{ ok: boolean; message: string }> {
  if (prepared.books !== undefined)
    return commitBooks({ ...prepared, books: prepared.books }, chosen);
  const pack = packGuidance(prepared.row.json);
  const refusals = pack === undefined ? [] : packRefusals(pack);
  if (refusals.length > 0) {
    return {
      ok: false,
      message: `"${packName(prepared.row.json)}" was not added: ${refusals.join('; ')}.`,
    };
  }
  // The file is stored as it came; who a pack applies to here is on its row.
  // An update keeps the Apply to of the pack it updates over this one.
  const toStore: HomebrewFileRow =
    pack === undefined
      ? prepared.row
      : { ...prepared.row, pack: { appliesTo: applyTo ?? { characters: [] } } };
  let committed: Awaited<ReturnType<typeof homebrewRepo.commit>>;
  try {
    const noRoom = await roomProblem([toStore]);
    if (noRoom !== undefined) return { ok: false, message: `Import failed: ${noRoom}` };
    committed = await homebrewRepo.commit(toStore);
  } catch (err) {
    return { ok: false, message: `Import failed: ${storageErrorText(err)}` };
  }
  const { row, duplicate, replaced } = committed;
  // The row is stored, so the registry must see it even if showing its
  // sources fails below.
  if (!duplicate) invalidateRegistry();
  // Imported content the player cannot see is worse than useless, and a
  // preset (allow list) would hide it by default. A file already here gets
  // the same, as the old flow gave it. A failure here does not undo the
  // import, so it is reported on its own.
  await ensureSourcesVisible(row.sourceIds).catch((err: unknown) =>
    notifyFailure('Show sources', err),
  );
  if (duplicate) {
    return {
      ok: true,
      message: `"${row.fileName}" was already on this device, so nothing was added.`,
    };
  }
  const updated = replaced.length > 0;
  if (updated && pack === undefined) {
    return { ok: true, message: `Updated "${row.fileName}" (${countsText(row.counts)})` };
  }
  if (pack !== undefined) {
    const name = packName(row.json);
    // An update keeps the switch of the pack it updates.
    const off = row.enabled ? '' : ' It stays off, as it was: turn it on to use it.';
    if (replaced.some((r) => r.pack !== undefined)) {
      return {
        ok: true,
        message: `Updated "${name}". It applies to whoever it did before.${off}`,
      };
    }
    if (off !== '') return { ok: true, message: `Updated "${name}".${off}` };
    return {
      ok: true,
      message: appliesToAnyone(row.pack?.appliesTo ?? { characters: [] })
        ? `${updated ? 'Updated' : 'Added'} "${name}" and turned it on.`
        : `${updated ? 'Updated' : 'Added'} "${name}". It applies to nobody until you choose who, from Review.`,
    };
  }
  return { ok: true, message: `Imported "${row.fileName}" (${countsText(row.counts)})` };
}

const DEPENDENCY: Record<
  Exclude<Dependency['status'], 'not-downloaded'>,
  { tone: Tone; text: string }
> = {
  official: { tone: 'good', text: 'is official content, available on this device.' },
  homebrew: { tone: 'good', text: 'is in your homebrew, available on this device.' },
  disabled: {
    tone: 'warn',
    text: 'is in a homebrew file that is turned off. Turn that file on to use the entries that need it.',
  },
  missing: {
    tone: 'warn',
    text: 'is not on this device. Entries that need it may be incomplete until you import it.',
  },
};

/**
 * A source not found while some official data was not checked. True whether
 * the download is running, stopped or not started: it says only what is
 * known. With no game data read at all, it matches the preview's note.
 */
function dependencyLine(status: Dependency['status'], coverage: OfficialCoverage) {
  if (status !== 'not-downloaded') return DEPENDENCY[status];
  return {
    tone: 'info' as const,
    text:
      coverage === 'unavailable'
        ? 'could not be checked against official content, because game data could not be read.'
        : 'is not found yet. Not all game data is on this device yet, so it may arrive with the rest.',
  };
}

/** How many converted entries the preview names one by one, per list. */
const MAX_LISTED_NOTES = 10;

const entries = (n: number) => `${n} ${n === 1 ? 'entry' : 'entries'}`;

/** Notes keyed by kind and name, counted, since a name can repeat across editions. */
function keyedNotes(notes: EntryNote[]): { key: string; note: EntryNote }[] {
  const seen = new Map<string, number>();
  return notes.map((note) => {
    const base = `${note.kind}:${note.name}`;
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return { key: `${base}#${count}`, note };
  });
}

/** How many more a list's Show more adds: a compendium can name thousands. */
const MORE_NOTES = 50;

/** One list of converted entries with what each lost, ten at first, then more on asking. */
function NoteList({ notes, intro }: { notes: EntryNote[]; intro: string }) {
  const [shown, setShown] = useState(MAX_LISTED_NOTES);
  const list = useRef<HTMLDivElement>(null);
  if (notes.length === 0) return null;
  const left = notes.length - shown;
  const showMore = () => {
    setShown((n) => n + MORE_NOTES);
    // The last press takes its button away: focus goes to the list it filled, not the dialog.
    if (left <= MORE_NOTES) list.current?.focus();
  };
  return (
    <>
      <p className="text-ink-muted">{intro}</p>
      <div ref={list} tabIndex={-1} className="outline-none">
        <PreviewList>
          {keyedNotes(notes.slice(0, shown)).map(({ key, note }) => (
            <StatusItem key={key} tone="info" status={`${note.name}:`}>
              {note.reasons.join('; ')}.
            </StatusItem>
          ))}
        </PreviewList>
      </div>
      {left > 0 && (
        <button
          type="button"
          onClick={showMore}
          className="inline-flex min-h-tap items-center self-start text-ink-muted underline underline-offset-3 hover:text-ink"
        >
          {left > MORE_NOTES ? `Show ${MORE_NOTES} more (${left} left)` : `Show ${left} more`}
        </button>
      )}
    </>
  );
}

/** Entries left out as copies, counted by why, the most common first. */
function leftOut(report: ConversionReport): [why: string, count: number][] {
  const counts = new Map<string, number>();
  for (const note of report.notes) {
    if (note.status !== 'installed' && note.status !== 'duplicate') continue;
    const why =
      note.reasons[0] ??
      (note.status === 'installed'
        ? 'your game data already has it'
        : 'the file has it more than once');
    counts.set(why, (counts.get(why) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]);
}

/**
 * What carried over from another app's file. Every entry keeps its full
 * text; the lists say what the sheet will not apply for the player, so a
 * partial conversion is never silent, and what was left out is counted by
 * why.
 */
function ConversionSection({ report }: { report: ConversionReport }) {
  return (
    <PreviewSection heading={`Converted from ${report.formatName}`}>
      <PreviewList>
        <StatusItem tone="good" status="Converted:">
          {entries(convertedTotal(report))}, each with its full text.
        </StatusItem>
        {leftOut(report).map(([why, count]) => (
          <StatusItem key={why} tone="info" status="Left out:">
            {entries(count)}: {why}.
          </StatusItem>
        ))}
        {report.warnings.map((w) => (
          <StatusItem key={w} tone="warn">
            {w}
          </StatusItem>
        ))}
      </PreviewList>
      <NoteList
        notes={notesWith(report, 'partial')}
        intro="Parts of these entries are kept as text only, so the sheet will not apply them for you:"
      />
      <NoteList notes={notesWith(report, 'skipped')} intro="These entries were left out:" />
    </PreviewSection>
  );
}

/** "the 3rd", for an entry known only by its place in its list. */
function ordinal(n: number): string {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${suffix}`;
}

/** One entry left out, said so a person can find it in the file. */
function skippedText(s: SkippedEntry): string {
  const kind = kindName(s.type).toLowerCase();
  const which =
    s.name === undefined ? `The ${ordinal(s.index + 1)} ${kind}` : `${s.name} (${kind})`;
  return `${which}: ${s.why}.`;
}

/**
 * Entries the file holds that nothing could read, named so the author can
 * fix the file. The rest of it imports, so this never blocks Import.
 */
function SkippedSection({
  skipped,
  rest,
}: {
  skipped: readonly SkippedEntry[];
  /** Whether anything readable is left to import. */
  rest: boolean;
}) {
  const [all, setAll] = useState(false);
  if (skipped.length === 0) return null;
  const shown = all ? skipped : skipped.slice(0, MAX_LISTED_NOTES);
  const lead =
    skipped.length === 1
      ? 'One entry in this file cannot be read, so it is left out.'
      : `${skipped.length} entries in this file cannot be read, so they are left out.`;
  return (
    <PreviewSection heading="Left out">
      <p className="text-ink-muted">
        {`${lead} ${rest ? 'The rest imports as usual.' : 'Nothing else in it can be read, so importing it adds an empty collection.'}`}
      </p>
      <PreviewList>
        {shown.map((s) => (
          <StatusItem key={`${s.type}:${s.index}`} tone="warn">
            {skippedText(s)}
          </StatusItem>
        ))}
      </PreviewList>
      {skipped.length > shown.length && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="inline-flex min-h-tap items-center self-start text-ink-muted underline underline-offset-3 hover:text-ink"
        >
          Show {skipped.length - shown.length} more
        </button>
      )}
    </PreviewSection>
  );
}

/** "And 3 more", for a list the preview capped. */
function more(total: number, shown: number, what: string): ReactNode {
  return total > shown ? (
    <p className="text-ink-muted">
      And {total - shown} more {what}, settled the same way.
    </p>
  ) : null;
}

/** What a book would do, under its name in the picker. */
function bookStatus(b: BookChoice): string {
  const counts = countsText(b.counts);
  const also =
    b.alsoIn === undefined
      ? ''
      : ` Also in ${b.alsoIn.map((f) => `"${f}"`).join(', ')}: an entry both have shows once.`;
  if (b.status === 'same') return `${counts}. Already on this device.${also}`;
  if (b.status === 'replaces')
    return `${counts}. Replaces the copy from "${b.replacesFrom}".${also}`;
  return also === '' ? counts : `${counts}.${also}`;
}

/** The most books the picker lists open; past it the list starts folded, so the report shows. */
const BOOKS_OPEN = 8;

/**
 * A book new from this file that another file here has a copy of. Its
 * entries would show once, from the copy imported first, so importing it
 * again mostly adds a second switch. A book that replaces this file's own
 * older copy is not one: leaving it out would keep the old copy.
 */
function inAnotherFile(b: BookChoice): boolean {
  return b.status === 'new' && b.alsoIn !== undefined;
}

/** The books ticked to begin with: every one, but those {@link inAnotherFile}. */
function booksTicked(books: readonly BookChoice[] | undefined): Set<string> {
  return new Set((books ?? []).filter((b) => !inAnotherFile(b)).map((b) => b.id));
}

/** The Books lead: what the switches are, and why some start unticked. */
function booksLead(books: readonly BookChoice[]): string {
  const lead = 'Each book is kept on its own, with its own switch.';
  const shared = books.filter(inAnotherFile).length;
  if (shared === 0) return `${lead} Untick the ones you do not want.`;
  if (shared === books.length) {
    return `${lead} Another file here has every one of them already, so none starts ticked: tick the ones you want from this file too.`;
  }
  const which = shared === 1 ? 'One is' : `${shared} are`;
  const start = shared === 1 ? 'it starts' : 'they start';
  return `${lead} Untick the ones you do not want. ${which} in another file here already, so ${start} unticked.`;
}

/**
 * The books of a file stored a book at a time, each ticked to come in, but
 * those another file here has already (`booksTicked`). A book left out can
 * be imported later by importing the file again. A long list starts folded,
 * with its count and Select all in view.
 */
function BookPicker({
  books,
  chosen,
  onChange,
}: {
  books: BookChoice[];
  chosen: ReadonlySet<string>;
  onChange: (next: Set<string>) => void;
}) {
  const folds = books.length > BOOKS_OPEN;
  const [open, setOpen] = useState(!folds);
  const listId = useId();
  const toggle = (id: string, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(id);
    else next.delete(id);
    onChange(next);
  };
  return (
    <PreviewSection heading="Books">
      <p className="text-ink-muted">{booksLead(books)}</p>
      <div className="flex flex-col overflow-hidden rounded-control bg-surface ring ring-line ring-inset">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-line border-b px-3 py-1 text-caption">
          <button
            type="button"
            onClick={() => onChange(new Set(books.map((b) => b.id)))}
            className="inline-flex min-h-tap items-center whitespace-nowrap text-ink-muted underline underline-offset-3 hover:text-ink"
          >
            Select all
          </button>
          <button
            type="button"
            onClick={() => onChange(new Set())}
            className="inline-flex min-h-tap items-center whitespace-nowrap text-ink-muted underline underline-offset-3 hover:text-ink"
          >
            Select none
          </button>
          {folds && (
            <button
              type="button"
              aria-expanded={open}
              aria-controls={listId}
              onClick={() => setOpen((o) => !o)}
              className="inline-flex min-h-tap items-center whitespace-nowrap text-ink-muted underline underline-offset-3 hover:text-ink"
            >
              {open ? 'Hide the books' : `Show the ${books.length} books`}
            </button>
          )}
          <span className="ml-auto inline-flex items-center whitespace-nowrap text-ink-muted tabular-nums">
            {chosen.size} of {books.length}
          </span>
        </div>
        <div id={listId} hidden={!open} className="flex flex-col">
          {(open ? books : []).map((b) => (
            <label
              key={b.id}
              className="flex min-h-tap items-start gap-2.5 px-3 py-2 hover:bg-surface-raised"
            >
              <input
                type="checkbox"
                checked={chosen.has(b.id)}
                onChange={(e) => toggle(b.id, e.target.checked)}
                className="mt-1 size-4 shrink-0 accent-ink"
              />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className={`break-words ${chosen.has(b.id) ? '' : 'text-ink-muted'}`}>
                  {b.full}
                </span>
                <span className="text-caption text-ink-muted">{bookStatus(b)}</span>
              </span>
            </label>
          ))}
        </div>
      </div>
    </PreviewSection>
  );
}

export default function HomebrewImportPreview({
  preview,
  conversion,
  onImport,
  onCancel,
  onKeepExisting,
}: {
  preview: HomebrewPreview;
  /** Set for a file converted from another app: what carried over. */
  conversion?: ConversionReport;
  /**
   * Import pressed. For a file stored a book at a time, with the books ticked;
   * for a rule pack, with who it applies to.
   */
  onImport: (chosen?: ReadonlySet<string>, applyTo?: PackAppliesTo) => void;
  onCancel: () => void;
  /** For an exact duplicate: close and leave the file already here as it is. */
  onKeepExisting: () => void;
}) {
  const p = preview;
  const dup = p.duplicateOf;
  const hasClashes = p.entityCollisions.length > 0 || p.sourceCollisions.length > 0;
  const books = p.books;
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => booksTicked(books));
  const pack = dup === undefined ? p.pack : undefined;
  const [applyTo, setApplyTo] = useState<PackAppliesTo>({ characters: [], appDefault: true });
  // A file of a collection here updates it, keeping who its pack applies to.
  const update = dup === undefined ? p.updates : undefined;
  const kept = update?.appliesTo;
  // What Import would store: ticked books not already here.
  const storing = books?.filter((b) => chosen.has(b.id) && b.status !== 'same').length;
  const picking = books !== undefined && books.length > 1;
  const importAction =
    books === undefined || !picking
      ? {
          label: update === undefined ? 'Import' : 'Update',
          onClick: () => onImport(),
          primary: true,
        }
      : {
          label: storing === 0 ? 'Import' : `Import ${booksText(storing ?? 0)}`,
          onClick: () => onImport(chosen),
          primary: true,
          disabled: storing === 0,
        };

  const refused = pack !== undefined && pack.refusals.length > 0;
  // An update keeps the Apply to it had, so only a new pack asks.
  const asks = !refused && kept === undefined;
  const actions =
    dup !== undefined
      ? [{ label: 'Keep the existing file', onClick: onKeepExisting, primary: true }]
      : pack === undefined
        ? [{ label: 'Cancel', onClick: onCancel }, importAction]
        : refused
          ? [{ label: 'Cancel', onClick: onCancel, primary: true }]
          : [
              { label: 'Cancel', onClick: onCancel },
              {
                label: update === undefined ? 'Add and turn on' : 'Update',
                // Only an Apply to the player chose: one never shown must not
                // land if the pack it updates is gone by the time this commits.
                onClick: () => onImport(undefined, asks ? applyTo : undefined),
                primary: true,
                disabled: asks && !appliesToAnyone(applyTo),
              },
            ];
  const packIn = p.packIn;
  const appRules = useAppTableRules();
  const packsThen =
    packIn === undefined
      ? []
      : p.packsAfter === undefined
        ? [...(p.packsOn ?? []), { ...packIn, appliesTo: applyTo }]
        : kept === undefined
          ? p.packsAfter.map((x) => (x.id === packIn.id ? { ...x, appliesTo: applyTo } : x))
          : p.packsAfter;
  const clashes =
    packIn === undefined || refused
      ? []
      : clashLines(packsThen, packIn.id, true, appRules, update !== undefined);

  // The order board 7 reads in: what it is and adds, what shares a name with
  // the books, what needs a look, who it touches, then the rest.
  return (
    <ImportPreviewDialog
      title={
        dup !== undefined
          ? `"${p.fileName}" is already here`
          : update !== undefined
            ? `Update ${pack !== undefined ? pack.name : `"${p.fileName}"`}?`
            : pack !== undefined
              ? `Add ${pack.name}?`
              : `Import "${p.fileName}"?`
      }
      description={
        dup !== undefined
          ? 'Nothing new would be added.'
          : pack !== undefined
            ? PACK_SAFE_LINE
            : update !== undefined
              ? 'Nothing changes until you choose Update.'
              : 'Nothing is added until you choose Import.'
      }
      onDismiss={dup !== undefined ? onKeepExisting : onCancel}
      actions={actions}
    >
      {dup !== undefined && (
        <PreviewSection heading="Already on this device">
          <PreviewList>
            <StatusItem tone="good" status="Already imported">
              on {new Date(dup.addedAt).toLocaleDateString()}. This is the same file, so importing
              it again would add nothing.
            </StatusItem>
            {!dup.enabled &&
              (books !== undefined && dup.booksOff !== undefined && dup.booksOff < books.length ? (
                <StatusItem
                  tone="warn"
                  status={`${dup.booksOff} of ${booksText(books.length)} turned off.`}
                >
                  They are under Collections. Turn them on there to use them.
                </StatusItem>
              ) : (
                <StatusItem tone="warn" status="Turned off.">
                  It is under Collections. Turn it on there to use it.
                </StatusItem>
              ))}
          </PreviewList>
        </PreviewSection>
      )}

      {update !== undefined && (
        <PreviewSection heading="Updates a collection here">
          <PreviewList>
            <StatusItem tone="good" status={`"${update.fileName}"`}>
              {`imported on ${new Date(update.addedAt).toLocaleDateString()}. This copy is different, so it takes its place and keeps its switch, its place in the order${
                kept === undefined ? '' : ' and who it applies to'
              }.`}
            </StatusItem>
            {update.copies > 1 && (
              <StatusItem tone="info">
                {`It also replaces ${update.copies - 1} older ${
                  update.copies === 2 ? 'copy' : 'copies'
                } of it imported beside it.`}
              </StatusItem>
            )}
            {!update.enabled && (
              <StatusItem tone="warn" status="Turned off.">
                It stays off. Turn it on under Collections to use it.
              </StatusItem>
            )}
          </PreviewList>
        </PreviewSection>
      )}
      <PreviewFacts
        facts={[
          [
            'Contents',
            pack !== undefined && Object.keys(p.counts).length === 0
              ? pack.holds
              : countsText(p.counts),
          ],
          ['Size', sizeText(p.bytes, p.limitBytes)],
          picking
            ? ['Books', `${books.length}, each kept on its own`]
            : [
                p.sources.length === 1 ? 'Source' : 'Sources',
                p.sources.length === 0
                  ? 'None declared'
                  : p.sources
                      .map((s) => (s.full === s.id ? s.id : `${s.full} (${s.id})`))
                      .join(', '),
              ],
        ]}
      />

      {picking && dup === undefined && (
        <>
          <BookPicker books={books} chosen={chosen} onChange={setChosen} />
          {/* Only when a book here would come in: one another file has, the lead speaks for. */}
          {storing === 0 && books.some((b) => b.status !== 'same' && !inAnotherFile(b)) && (
            <p className="text-ink-muted">
              Tick a book that is not already on this device to import it.
            </p>
          )}
        </>
      )}

      {/* A pack's rules and changes are what it adds, each entry it replaces
          named one by one (ADR-002, D2) before anything lands. */}
      {pack !== undefined && (
        <>
          {clashes.length > 0 && (
            <PreviewList>
              {clashes.map((c) => (
                <StatusItem key={c} tone="warn">
                  {c}
                </StatusItem>
              ))}
            </PreviewList>
          )}
          <PackDetails review={pack} />
        </>
      )}

      {hasClashes && (
        <PreviewSection heading="Clashes">
          <PreviewList>
            {p.sourceCollisions.flatMap((c) =>
              c.files.map((f) => (
                <StatusItem key={`${c.sourceId}:${f.id}`} tone="info">
                  "{f.fileName}"{f.enabled ? '' : ', which is turned off,'} also declares the source{' '}
                  {c.sourceId}.
                </StatusItem>
              )),
            )}
            {p.entityCollisions.map((c) => (
              <StatusItem
                key={`${c.type}:${c.name}|${c.source}:${c.against === 'official' ? '' : c.against.id}`}
                tone="warn"
              >
                {describeCollision(c)}
              </StatusItem>
            ))}
          </PreviewList>
          {more(p.collisionTotal, p.entityCollisions.length, 'clashes')}
        </PreviewSection>
      )}

      {/* Needs a look: what will not count in full once it is in. */}
      {dup === undefined && (
        <SkippedSection
          skipped={p.skipped}
          rest={Object.keys(p.counts).length > 0 || pack !== undefined}
        />
      )}
      {conversion !== undefined && dup === undefined && <ConversionSection report={conversion} />}

      {p.copyIssues.length > 0 && (
        <PreviewSection heading="Copies that will not load in full">
          <PreviewList>
            {p.copyIssues.map((c) => (
              <StatusItem key={`${c.type}:${c.name}:${c.target}`} tone="warn">
                {c.disabledIn === undefined
                  ? `${c.name} copies ${c.target}, which is not on this device, so it will be missing what it copies.`
                  : `${c.name} copies ${c.target}, which is only in ${whereIn(c.disabledIn)}, a file that is turned off. Until that file is turned on, ${c.name} will be missing what it copies.`}
              </StatusItem>
            ))}
          </PreviewList>
        </PreviewSection>
      )}

      {p.dependencies.length > 0 && (
        <PreviewSection heading="Depends on">
          <PreviewList>
            {p.dependencies.map((d) => (
              <StatusItem
                key={d.sourceId}
                tone={dependencyLine(d.status, p.officialCoverage).tone}
                status={d.sourceId}
              >
                {dependencyLine(d.status, p.officialCoverage).text}
                {d.via === 'copy' && ' Entries in this file copy from it.'}
              </StatusItem>
            ))}
          </PreviewList>
        </PreviewSection>
      )}

      {/* Who it touches. */}
      {p.affectedCharacters.length > 0 && (
        <PreviewSection heading="Characters that use its sources">
          <p className="text-ink-muted">What these sheets show can change after the import.</p>
          <PreviewList>
            {p.affectedCharacters.map((c) => (
              <StatusItem key={c.id} tone="info">
                {c.name}
              </StatusItem>
            ))}
          </PreviewList>
        </PreviewSection>
      )}

      {p.replacesOldImport !== undefined && dup === undefined && (
        <PreviewSection heading="Replaces an earlier import">
          <PreviewList>
            {p.replacesOldImport.map((f) => (
              <StatusItem key={f.id} tone="info" status={`"${f.fileName}"`}>
                {`Imported before as one file${
                  f.sourceIds.length === 1
                    ? `, under the source ${f.sourceIds[0]}`
                    : ` of ${booksText(f.sourceIds.length)}`
                }. Importing replaces it, so each entry shows once, under its book.`}
              </StatusItem>
            ))}
            {(p.oldImportCharacters ?? []).map((c) => (
              <StatusItem key={c.id} tone="warn" status={c.name}>
                Uses entries from that earlier import. They show as missing until picked again from
                their books.
              </StatusItem>
            ))}
          </PreviewList>
        </PreviewSection>
      )}

      {pack !== undefined && asks && <ApplyTo value={applyTo} onChange={setApplyTo} />}
      {pack !== undefined && asks && !appliesToAnyone(applyTo) && (
        <p className="text-ink-muted">Choose a character, or Every character, to add it.</p>
      )}

      {p.disabledClashes.length > 0 && (
        <PreviewSection heading="Clashes with turned-off files">
          <PreviewList>
            {p.disabledClashes.map((c) => (
              <StatusItem key={`${c.type}:${c.name}|${c.source}:${c.against.id}`} tone="info">
                {`${c.name} (${c.source}) is also in ${whereIn(c.against)}, which is turned off.`}
              </StatusItem>
            ))}
          </PreviewList>
          {more(p.disabledClashTotal, p.disabledClashes.length, 'clashes')}
        </PreviewSection>
      )}

      {p.satisfiesCopies.length > 0 && (
        <PreviewSection heading="Copies this file completes">
          <PreviewList>
            {p.satisfiesCopies.map((s) => (
              <StatusItem key={s.file.id} tone="good">
                In "{s.file.fileName}": {s.entries.map((e) => e.name).join(', ')}{' '}
                {s.entries.length === 1 ? 'copies' : 'copy'} from this file and will load in full
                after the import.
              </StatusItem>
            ))}
          </PreviewList>
        </PreviewSection>
      )}

      {p.notes.length > 0 && (
        <PreviewSection heading="Notes">
          <PreviewList>
            {p.notes.map((n) => (
              <StatusItem key={n} tone="info">
                {n}
              </StatusItem>
            ))}
          </PreviewList>
        </PreviewSection>
      )}

      {/* A pack of rules alone has no entries to win or lose. */}
      {(pack === undefined || Object.keys(p.counts).length > 0) && (
        <PreviewSection heading="Which version wins">
          {/* A pack's replaces take the book's place; the rest of it keeps the usual rule. */}
          <p className="text-ink-muted">
            {pack?.replaces?.entries.some((r) => r.inPack) === true
              ? PACK_WINNER_POLICY
              : WINNER_POLICY}
          </p>
        </PreviewSection>
      )}
    </ImportPreviewDialog>
  );
}
