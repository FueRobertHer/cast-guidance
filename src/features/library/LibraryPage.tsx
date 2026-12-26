import { ArrowLeft, ChevronRight, GitFork, Hammer, Pencil, Plus, Search, X } from 'lucide-react';
import {
  createContext,
  Fragment,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { bookShelf, entityShelf, MORE_BOOKS, MORE_BOOKS_DETAIL } from '@/data5e/bookShelf';
import { classProficiencies } from '@/data5e/classProficiencies';
import type { Entity } from '@/data5e/copyMod';
import { EntriesView, InlineText } from '@/data5e/entries/renderEntries';
import { headerFacts, type PropertyNamer } from '@/data5e/fmt';
import {
  type RegistryState,
  type TypePacksState,
  useRegistryRefreshing,
  useRegistryState,
  useSearchState,
  useTypePacks,
} from '@/data5e/hooks';
import {
  type EntityRegistry,
  type EntityType,
  identityKey,
  isEntityType,
} from '@/data5e/normalize';
import { editionOf, sourceEdition } from '@/data5e/rulesVersion';
import { type SearchResult, searchAll } from '@/data5e/search/client';
import { DEFAULT_QUERY_LIMIT } from '@/data5e/search/protocol';
import { applySourcePolicy, policyForSearch, type SourcePolicy } from '@/data5e/sourceFilter';
import { isHomebrewSource, sourceAbbreviation, sourceName } from '@/data5e/sourceNames';
import { classListCheck, type SpellClassLookup } from '@/data5e/spellLookup';
import { compareMergeOrder } from '@/db/homebrewOrder';
import { useOwnedEntries } from '@/db/hooks';
import { isBuiltInCondition } from '@/engine/conditions';
import { changePath, hasEditor } from '@/features/workshop/editorTypes';
import { signed } from '@/lib/signed';
import { useBack } from '@/lib/useBack';
import { useClassLookup } from '@/lib/useClassLookup';
import { useOnReconnect } from '@/lib/useOnline';
import { usePageTitle } from '@/lib/usePageTitle';
import { announce, cancelAnnouncement } from '@/stores/announcer';
import { useDbLifecycle } from '@/stores/dbLifecycle';
import { useSourcePolicy } from '@/stores/sourcePolicy';
import { badgeClass } from '@/ui/Badge';
import { Button, buttonClass } from '@/ui/Button';
import { Chip } from '@/ui/Chip';
import { ChangedBadge, ChangedVersions, changeIn, sameWords } from '@/ui/EntityInfoSheet';
import { useFailureAlert } from '@/ui/failureAlert';
import { FreeRulesNote, useFreeRulesOnly } from '@/ui/gameContent';
import { Select } from '@/ui/Select';
import { printingName, srdBadgeOf } from '@/ui/SourceBadge';
import { cardClass, listClass } from '@/ui/surfaces';
import { fieldClass } from '@/ui/TextField';
import { VirtualList } from '@/ui/VirtualList';
import { bookContents, bookIndex } from './books';
import { BROWSE_TYPES, TYPE_LABELS } from './browseTypes';
import { type ClassTable, classTable, proficiencyBonus } from './classInfo';
import { findEntity } from './findEntity';
import {
  filterKeys,
  filtersFor,
  type ListFilter,
  optionsOf,
  passes,
  rowFacts,
  type SelectFilter,
} from './listFilters';
import {
  countTitles,
  groupHits,
  groupTitles,
  type Hit,
  nameOf,
  sourceOf,
  type Title,
  titleKey,
  uidOf,
} from './printings';
import { type ListedSubclass, spellClasses, spellSubclasses } from './spellLists';

/**
 * Features, known by their class (and subclass) and level as well as their name
 * and book (ADR-002, D2): their pages are found by that identity, since each
 * class has its own Ability Score Improvement, and have no printings to flip.
 */
const FEATURE_TYPES: ReadonlyMap<string, string> = new Map([
  ['classFeature', 'Class features'],
  ['subclassFeature', 'Subclass features'],
]);

/** Labels for searchable entity types that do not have their own home-grid tile. */
const EXTRA_TYPE_LABELS: ReadonlyMap<string, string> = new Map([
  ['subrace', 'Subrace'],
  ['status', 'Status'],
]);

const typeLabelOf = (type: string): string =>
  TYPE_LABELS.get(type) ?? FEATURE_TYPES.get(type) ?? EXTRA_TYPE_LABELS.get(type) ?? type;

/** A feature's page: its identity in the address. */
const featurePath = (type: string, e: Entity) =>
  `/library/${type}/${encodeURIComponent(identityKey(type, e))}`;

/** What one of a kind is called in a sentence, for Make one like it. */
const NOUNS: Readonly<Record<string, string>> = {
  race: 'species',
  optionalfeature: 'optional feature',
};

/**
 * Whether Change for your table is offered, as the Change sheet's `canChange`
 * decides (that module is the Workshop's own chunk): a type with an editor, or
 * a class or subclass feature; not a class or subclass whole, whose features
 * are entries of their own. Nor a condition the app counts by its own rules
 * (Poisoned), which no change would reach on a sheet: `MakeItYours` asks that.
 */
const canChange = (type: string) =>
  FEATURE_TYPES.has(type) || (hasEditor(type) && type !== 'class' && type !== 'subclass');

/** Source codes compare case-insensitively; only their display keeps the case. */
function sourceKey(e: Entity): string {
  return sourceOf(e).toLowerCase();
}

/**
 * The page's text styles that are not a control (DS-001): a link in a line of
 * text, as the design's `cg-link`, and a status line in place of a list.
 */
const LINK =
  'inline-flex items-center text-caption font-semibold text-ink-muted underline decoration-line-strong underline-offset-3 hover:text-ink';
const NOTE = 'text-body text-ink-muted';
/** An icon-only way back, as the sheet header's. */
const BACK_ICON = 'tap rounded-control text-ink-muted hover:bg-surface-raised hover:text-ink';
/** A tile on the library home and a book's index: a card that is a link. */
const TILE =
  'cg-card flex flex-col gap-1 rounded-card bg-surface p-3 shadow-card ring ring-line ring-inset transition-colors duration-120 hover:bg-surface-raised';
/** A search or filter box: the design's search field, a leading Search icon. */
const SEARCH_ICON = 'pointer-events-none absolute top-3.5 left-3.5 text-ink-muted';
// Room on the right for the clear button.
const SEARCH_FIELD = `${fieldClass} pl-10.5 pr-12`;

/**
 * A search box with a clear button (Gemini 44): the button shows once there
 * is text to clear, and puts focus back in the box, so the next search starts
 * where the cursor is.
 */
function SearchField({
  value,
  onChange,
  label,
  placeholder,
  disabled,
}: {
  value: string;
  onChange: (next: string) => void;
  label: string;
  placeholder: string;
  disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="relative">
      <Search size={20} aria-hidden="true" className={SEARCH_ICON} />
      <input
        ref={input}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        placeholder={placeholder}
        disabled={disabled}
        className={SEARCH_FIELD}
      />
      {value !== '' && !disabled && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            onChange('');
            input.current?.focus();
          }}
          className="absolute top-1/2 right-0.5 inline-flex min-h-tap min-w-tap -translate-y-1/2 items-center justify-center rounded-control text-ink-muted transition-colors duration-120 hover:text-ink"
        >
          <X size={18} aria-hidden />
        </button>
      )}
    </div>
  );
}

/**
 * How a list's search and filters are written to the URL. Replace: refining a
 * list is one screen, not a trail of screens to walk back through, and being
 * in the URL is what has Back from an entry return to the list as it was
 * left. No scroll reset, as the page has not changed. The state marks the
 * write as the page's own, for {@link useParam}.
 */
const REFINE = { replace: true, preventScrollReset: true, state: { refine: true } } as const;

/** Whether a location came from {@link REFINE}, not a link or Back. */
const isRefine = (state: unknown) =>
  typeof state === 'object' && state !== null && (state as { refine?: unknown }).refine === true;

/**
 * One search parameter as a text box's state, written to the URL as {@link REFINE}.
 * `resets` names a parameter dropped when the box goes from empty to filled or
 * back, as a search starting or ending decides it anew.
 */
function useParam(key: string, resets?: string): [string, (next: string) => void] {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  // The box reads its own state, seeded from the URL: read from the URL, keys
  // typed faster than the URL updates are lost (each change writes over the
  // one before it lands). A location the page did not write (the Library tab
  // tapped while a search is up) is taken up instead.
  const [value, setValue] = useState(() => params.get(key) ?? '');
  const [seenKey, setSeenKey] = useState(location.key);
  if (seenKey !== location.key) {
    setSeenKey(location.key);
    if (!isRefine(location.state)) setValue(params.get(key) ?? '');
  }
  const set = (next: string) => {
    setValue(next);
    setParams((prev) => {
      const out = new URLSearchParams(prev);
      const was = (prev.get(key) ?? '').trim() !== '';
      if (resets !== undefined && was !== (next.trim() !== '')) out.delete(resets);
      if (next === '') out.delete(key);
      else out.set(key, next);
      return out;
    }, REFINE);
  };
  return [value, set];
}

/** A failure panel: the design's `danger` hint, with its one action. */
const PROBLEM = 'flex flex-wrap items-center gap-2 rounded-control bg-danger-soft px-3 py-2';

/**
 * The list's rows sit in one card, divided by `line` hairlines. Each row draws
 * the line above it, and the first one drawn makes its own transparent: the
 * card's edge is already there, and a transparent line keeps every row the
 * same height, which the estimate below relies on.
 */
const ROWS = `${listClass} [&_li:first-child>a]:border-t-transparent`;

/** The most books a row names; past it, the last badge counts the rest ("+2"). */
const ROW_BADGES = 3;

/**
 * Whether only the free rules show, read once for the page (`Component`), so
 * each badge names the SRD that puts its entry on the screen (`srdBadgeOf`)
 * without a read of its own.
 */
const FreeRulesOnly = createContext(false);

/** How the page names a printing: its book, or under the free rules its SRD (`printingName`). */
function usePrintingName(printing: Entity) {
  return printingName(sourceOf(printing), srdBadgeOf(printing, useContext(FreeRulesOnly)));
}

/**
 * A book's code as a badge, as `SourceBadge` draws one, cut short with an
 * ellipsis past 6rem: a converted file's source id can run to forty letters
 * (`FCLASERLLAMASALTERNATEBLOODHUNTER...`), which crushed the title beside it
 * even at 1440px. The full title is still its hover text and what a screen
 * reader hears, unless `quiet` because the page shows it in words nearby.
 */
function BookBadge({ printing, quiet = false }: { printing: Entity; quiet?: boolean }) {
  const { short, title: label } = usePrintingName(printing);
  const className = `${badgeClass()} max-w-24 uppercase`;
  const code = (
    <span aria-hidden="true" className="min-w-0 truncate">
      {short}
    </span>
  );
  if (quiet) return <span className={className}>{code}</span>;
  return (
    <span title={label} className={className}>
      {code}
      <span className="sr-only">{label}</span>
    </span>
  );
}

/**
 * Every book a title is printed in, as badges on one line. A row has room for
 * three beside its facts at 320px, so a title in more than that names two and
 * counts the others, which its page lists in full.
 */
function SourceBadges({ printings }: { printings: readonly Entity[] }) {
  const shown = printings.length > ROW_BADGES ? printings.slice(0, ROW_BADGES - 1) : printings;
  const more = printings.length - shown.length;
  return (
    <span className="flex shrink-0 items-center gap-1">
      {shown.map((p) => (
        <BookBadge key={sourceOf(p)} printing={p} />
      ))}
      {more > 0 && (
        <span className={badgeClass()}>
          <span aria-hidden="true">+{more}</span>
          <span className="sr-only">and {more} more books</span>
        </span>
      )}
    </span>
  );
}

/** Stable, so the virtual list does not re-key its rows on every render. */
const keyOfTitle = (t: Title) => t.key;

/**
 * A title in a section's list: its name on a line of its own, so no book code
 * crowds it, and under it a line of facts (a spell's level and school, an
 * item's rarity), the book in words, and the books' badges (Gemini 44, 48).
 * The book in words is for sight: the badges already say it to a screen reader.
 */
function TitleRow({ type, title }: { type: EntityType; title: Title }) {
  const facts = rowFacts(type, title.preferred).join(' · ');
  const book = usePrintingName(title.preferred).name;
  return (
    <Link
      to={`/library/${type}/${encodeURIComponent(uidOf(title.preferred))}`}
      className="flex flex-col gap-0.5 border-t border-line px-4 py-3 transition-colors duration-120 hover:bg-surface-raised"
    >
      <span className="truncate">{title.name}</span>
      <span className="flex items-center gap-2 text-caption text-ink-muted">
        <span className="min-w-0 flex-1 truncate">
          {facts}
          <span aria-hidden="true">
            {facts === '' ? '' : ' · '}
            {book}
          </span>
        </span>
        <SourceBadges printings={title.printings} />
      </span>
    </Link>
  );
}

/**
 * A {@link TitleRow}'s height in px at the current root font size: its
 * `py-3` (1.5rem), the name's line of body text (1.375rem, DS-001), the
 * `gap-0.5` (0.125rem), the facts line, as tall as its badges (1.375rem), and
 * the 1 px line above it, rounded as a measured height is. Neither line wraps.
 * The list's restored scroll offset depends on this being exact (see
 * `VirtualList`), so a class change to the row has to change this too;
 * `library-scale.spec.ts` compares it to the rendered row.
 * jsdom reports the root font as "medium", hence the fallback.
 */
export function entityRowHeight(): number {
  const px = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  return Math.round(4.375 * (Number.isNaN(px) ? 16 : px) + 1);
}

// ---------------------------------------------------------------------------

/** How long the query has to stay put before its result count is said (A11Y-002). */
export const SEARCH_SETTLE_MS = 750;

/** "30 or more" for a count of a page the search cut short, since it stops at its limit. */
function countSpeech(n: number, cut: boolean): string {
  return cut ? `${n} or more` : String(n);
}

/**
 * A search's outcome as a screen reader hears it, matching what the page
 * lists. `rows` is how many titles the hits make, since a spell in two books
 * is one row; it is one per hit when not given.
 */
export function searchSpeech(
  query: string,
  result: SearchResult,
  rows: number = result.hits.length,
): string {
  const { hits, hiddenCount } = result;
  const hidden =
    hiddenCount > 0
      ? `${countSpeech(hiddenCount, hiddenCount >= DEFAULT_QUERY_LIMIT)} more in sources you have hidden`
      : '';
  if (hits.length === 0)
    return hidden === '' ? `No matches for "${query}"` : `No matches. ${hidden}`;
  const shown = `${countSpeech(rows, hits.length >= DEFAULT_QUERY_LIMIT)} result${rows === 1 ? '' : 's'}`;
  return hidden === '' ? shown : `${shown}, and ${hidden}`;
}

/** Finds a search hit's entity, which is what says which title it is. */
function hitResolver(registry: EntityRegistry | null): (hit: Hit) => Entity | undefined {
  return (hit) =>
    registry !== null && isEntityType(hit.type)
      ? registry.get(hit.type, hit.name, hit.source)
      : undefined;
}

function GlobalSearch() {
  const { registry, status: regStatus, error: regError, retry: retryRegistry } = useRegistryState();
  const { status: searchStatus, retry: retrySearch, indexVersion } = useSearchState(registry);
  const ready = searchStatus === 'ready';
  // In the URL, so Back from a result returns to the search as it was left.
  const [q, setQ] = useParam('q');
  const [result, setResult] = useState<SearchResult>({ hits: [], hiddenCount: 0 });
  const [showHidden, setShowHidden] = useState(false);
  const policy = useSourcePolicy();
  const trimmed = q.trim();

  // The filter goes to the worker, which applies it before truncating to a
  // page. Filtering the returned page here instead would make search emptier
  // the more books you hide: the top 30 overall can be entirely hidden while
  // good matches sit at rank 31.
  const sources = showHidden ? undefined : policyForSearch(policy);
  const sourcesKey = sources === undefined ? '' : JSON.stringify(sources);
  // Key of the search request this view wants answered. Comparing against
  // `settledKey` keeps "No matches" from flashing on cold reload or while a
  // newly typed query is still debouncing / in flight.
  const requestKey = `${trimmed}\n${sourcesKey}\n${indexVersion}`;
  const [settledKey, setSettledKey] = useState<string | null>(null);
  const settled = ready && settledKey === requestKey;
  // The query whose count was last said. A rebuild of the index asks the same
  // query again as files land, and that is not news: only a query or source
  // change the person made is.
  const spokenFor = useRef<string | null>(null);
  // Leaving the library drops a count still settling: it is about a page
  // nobody is on any more.
  useEffect(() => () => cancelAnnouncement('search'), []);

  // The hits as the page lists them: one row per title, a spell in two books
  // being one spell.
  const rows = useMemo(() => groupHits(result.hits, hitResolver(registry)), [result, registry]);
  // A row's printing in one book, for its badge: the entry where the registry
  // has it (whose flags say its SRD), else the book alone.
  const printingOf = (h: { type: string; name: string }, source: string): Entity =>
    (registry !== null && isEntityType(h.type)
      ? registry.get(h.type, h.name, source)
      : undefined) ?? { source };

  // The index rebuilds behind a `ready` status as a download lands files, so
  // `indexVersion` asks the query again whenever one of those finishes:
  // otherwise the results on screen stay those of the index that was current
  // when the query was typed, missing everything that has arrived since. The
  // registry is what groups the hits for the count that is said.
  // biome-ignore lint/correctness/useExhaustiveDependencies: sourcesKey stands in for the sources object; indexVersion re-asks after a rebuild
  useEffect(() => {
    if (!ready || trimmed.length < 2) {
      setResult({ hits: [], hiddenCount: 0 });
      setSettledKey(null);
      // A count still waiting to be said is for a query that is gone.
      cancelAnnouncement('search');
      spokenFor.current = null;
      return;
    }
    let alive = true;
    const t = setTimeout(() => {
      void searchAll(trimmed, { sources }).then((res) => {
        if (!alive) return;
        setResult(res);
        setSettledKey(requestKey);
        const asked = `${trimmed}\n${sourcesKey}`;
        if (spokenFor.current === asked) return;
        spokenFor.current = asked;
        // Settled, so typing a word is one count, for the word, not one per
        // letter. A repeat, because a new query with the same count ("30 or
        // more results" twice) is a new answer; `spokenFor` already keeps a
        // rebuild behind the same query quiet.
        const titles = groupHits(res.hits, hitResolver(registry)).length;
        announce(searchSpeech(trimmed, res, titles), {
          key: 'search',
          settleMs: SEARCH_SETTLE_MS,
          repeat: true,
        });
      });
    }, 150);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [trimmed, ready, sourcesKey, indexVersion, registry, requestKey]);

  // A new query starts back inside the player's chosen sources.
  // biome-ignore lint/correctness/useExhaustiveDependencies: resetting on query change is the point
  useEffect(() => {
    setShowHidden(false);
  }, [trimmed]);

  // A closed database (TEST-002) gets no raw error and no dead Retry; the
  // shell's banner explains it.
  const dbOpen = useDbLifecycle((s) => s.state === 'open');
  // Distinguish error / preparing / ready so a failure isn't an endless spinner.
  const failed = regStatus === 'error' || searchStatus === 'error';
  const placeholder = failed
    ? 'Search unavailable'
    : ready
      ? 'Search everything…'
      : 'Preparing search…';

  return (
    <div className="flex flex-col gap-2">
      <SearchField
        value={q}
        onChange={setQ}
        label="Search everything"
        placeholder={placeholder}
        disabled={failed}
      />
      {failed && !dbOpen && <p className={DB_CLOSED_NOTE}>Reload this tab to search.</p>}
      {failed && dbOpen && (
        <div className={PROBLEM} role="alert">
          <span className="min-w-0 flex-1 truncate text-caption">
            Couldn&rsquo;t prepare search
            {regStatus === 'error' && regError !== null ? `: ${regError}` : ''}
          </span>
          <Button
            variant="outline"
            size="sm"
            className="shrink-0"
            onClick={() => {
              if (regStatus === 'error') retryRegistry();
              else retrySearch();
            }}
          >
            Retry
          </Button>
        </div>
      )}
      {!failed &&
        trimmed.length >= 2 &&
        !settled &&
        rows.length === 0 &&
        result.hiddenCount === 0 && (
          <p className="px-1 text-caption text-ink-muted">
            {ready ? 'Searching…' : 'Preparing search…'}
          </p>
        )}
      {settled && trimmed.length >= 2 && result.hits.length === 0 && result.hiddenCount === 0 && (
        <p className="px-1 text-caption text-ink-muted">No matches for “{trimmed}”.</p>
      )}
      {result.hiddenCount > 0 && (
        <button
          type="button"
          onClick={() => setShowHidden(true)}
          className={`min-h-6 px-1 text-left ${LINK}`}
        >
          {result.hiddenCount === 30 ? '30+' : result.hiddenCount} more in sources you&rsquo;ve
          hidden. Show them
        </button>
      )}
      {rows.length > 0 && (
        <div className={listClass}>
          {rows.map((h) => (
            <Link
              key={h.key}
              to={`/library/${h.type}/${encodeURIComponent(h.uid)}`}
              // One line while the name keeps 6rem beside the section and its
              // books, as the longest section and two books do at 375px; past
              // that (three books, 200% text) they wrap under the name rather
              // than run off the screen.
              className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-4 py-2.5 transition-colors duration-120 hover:bg-surface-raised"
            >
              <span className="min-w-0 flex-1 basis-24 truncate">{h.name}</span>
              <span className="ml-auto flex flex-wrap items-center justify-end gap-1.5 text-caption text-ink-muted">
                {typeLabelOf(h.type)}
                <SourceBadges printings={h.sources.map((source) => printingOf(h, source))} />
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function LibraryHome({ registry }: { registry: EntityRegistry | null }) {
  usePageTitle('Library');
  const policy = useSourcePolicy();
  // The titles in the player's sources, which is the list each tile opens to.
  // Counting every printing promised a list nearly twice the length of the one
  // it opened, since most of the 2014 core is reprinted in 2024.
  const counts = useMemo(() => {
    const out: Partial<Record<EntityType, number>> = {};
    if (registry === null) return out;
    // A type with no files yet stays "…" rather than reading as an empty 0.
    const present = registry.counts();
    for (const { type } of BROWSE_TYPES) {
      if (present[type] === undefined) continue;
      out[type] = countTitles(type, applySourcePolicy(registry.byType(type), policy, sourceOf));
    }
    return out;
  }, [registry, policy]);
  return (
    <main className="flex flex-1 flex-col gap-4 p-4">
      <header className="flex items-center justify-between gap-2">
        <h1 className="font-display text-title-page">Library</h1>
        <Link to="/workshop" className={buttonClass({ variant: 'outline', size: 'sm' })}>
          <Hammer size={16} aria-hidden />
          Workshop
        </Link>
      </header>
      <FreeRulesNote />
      <GlobalSearch />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {BROWSE_TYPES.map(({ type, label }) => (
          <Link key={type} to={`/library/${type}`} className={TILE}>
            {/* Breaks a long word (Backgrounds) rather than run off the card
                and the screen when the text is set large (A11Y-003). */}
            <span className="text-body-strong break-words">{label}</span>
            <span className="text-caption text-ink-muted tabular-nums">{counts[type] ?? '…'}</span>
          </Link>
        ))}
      </div>
    </main>
  );
}

function BackLink({ onClick }: { onClick: () => void }) {
  return (
    // Ghost, as navigation is; pulled into the gutter so the arrow lines up
    // with the title under it.
    <Button variant="ghost" size="sm" className="-ml-3 self-start" onClick={onClick}>
      <ArrowLeft size={16} aria-hidden /> Back
    </Button>
  );
}

/**
 * What a library panel says in place of its failure once the database is
 * closed: the design's neutral hint, something to know.
 */
const DB_CLOSED_NOTE = 'rounded-control bg-surface-raised px-3 py-2 text-caption text-ink-muted';

/**
 * Why this section has nothing to show, and what to press about it.
 *
 * One panel for both the list and the detail view, because both fail for the
 * same three reasons and the answer is the same in each: the compendium could
 * not be built, this type's files could not be downloaded, or the download
 * cannot even start because the device is offline.
 */
function SectionProblem({ reg, packs }: { reg: RegistryState; packs: TypePacksState }) {
  const dbOpen = useDbLifecycle((s) => s.state === 'open');
  // Mounted with the failure. A visual while the shell's DataBanner alerts
  // the same outage (A11Y-002).
  const alerts = useFailureAlert();
  // `error`, not `status`: a registry already in hand keeps the status 'ready'
  // so pages that can still render do, but the failed rebuild behind it is
  // exactly what this panel exists to say.
  const regFailed = reg.error !== null;
  const packsFailed = packs.status === 'error';
  const retry = () => {
    if (regFailed) reg.retry();
    if (packsFailed) packs.retry();
  };
  // "You're offline" is read at the moment of failure, so back online it
  // would go on saying so; trying again then is what makes it true or gone.
  useOnReconnect(() => {
    if (dbOpen) retry();
  });
  // Another tab deleted or upgraded the database (TEST-002): the failure here
  // is "Database has been closed" and a Retry cannot fix it. The shell's
  // banner says what happened and offers the reload.
  if (!dbOpen) return <p className={DB_CLOSED_NOTE}>Reload this tab to see this section.</p>;
  // Both can fail at once, and a retry that fixes one of them leaves the other
  // unmentioned: say both, and let one press attempt both.
  const lines = [
    regFailed && `The compendium couldn't be loaded${reg.error !== null ? `: ${reg.error}` : ''}`,
    packsFailed &&
      (packs.offline
        ? "You're offline, so the rest of this section can't be downloaded yet."
        : `This section couldn't be downloaded${packs.error !== null ? `: ${packs.error}` : ''}`),
  ].filter((l): l is string => l !== false);
  return (
    <div className={PROBLEM} role={alerts ? 'alert' : undefined}>
      <p className="min-w-0 flex-1 text-caption">
        {lines.map((line) => (
          <span key={line} className="block">
            {line}
          </span>
        ))}
        {packsFailed && packs.offline && (
          <span className="block text-ink-muted">
            Anything already downloaded is still here to read.
          </span>
        )}
      </p>
      <Button variant="outline" size="sm" className="shrink-0" onClick={retry}>
        Retry
      </Button>
    </div>
  );
}

/** A section that holds what a reader may be looking for in this one. */
const SEE_ALSO: Partial<Record<EntityType, { text: string; type: EntityType }>> = {
  item: { text: 'Weapons, armor and gear with no magic are in', type: 'baseitem' },
  baseitem: { text: 'Magic items are in', type: 'item' },
};

/** Sentinel values for the source dropdown, which is otherwise source codes. */
const MY_SOURCES = '';
const EVERY_SOURCE = '*';

/** The class spell lists as last read, for a list mounted again (Back). */
let lookupRead: SpellClassLookup | null = null;

function TypeList({ type, reg }: { type: EntityType; reg: RegistryState }) {
  // A search starting or ending decides More books anew, over an older tap.
  const [filter, setFilter] = useParam('q', 'more');
  // In the URL rather than in state, so a book's index can link straight to
  // "the spells in this book" and so that scope survives a reload or a share.
  const [params, setParams] = useSearchParams();
  const pickedSource = params.get('source') ?? MY_SOURCES;
  const setPickedSource = (next: string) => {
    setParams(
      (prev) => {
        const out = new URLSearchParams(prev);
        if (next === MY_SOURCES) out.delete('source');
        else out.set('source', next);
        return out;
      },
      // Working the dropdown is refining one screen, not a trail of screens to
      // walk back through on the way out of the section.
      REFINE,
    );
  };
  const policy = useSourcePolicy();
  const packs = useTypePacks(type, reg.retry);
  const refreshing = useRegistryRefreshing();
  const registry = reg.registry;
  const failed = reg.error !== null || packs.status === 'error';
  usePageTitle(typeLabelOf(type), 'Library');
  const headingId = useId();

  const { titles, sourceOptions, hiddenBySettings, selected } = useMemo(() => {
    const all = [...(registry?.byType(type) ?? [])].sort((a, b) =>
      nameOf(a).localeCompare(nameOf(b)),
    );
    const mine = applySourcePolicy(all, policy, sourceOf);

    // Tallied case-insensitively, the way identity works everywhere else here
    // (`registry.get`, `uidOf`): a homebrew file writes its own source code by
    // hand, and one that spells it `MyBrew` in its book entry and `mybrew` in
    // its spells must still count as one book on both sides of a link.
    const tally = (list: readonly Entity[]) => {
      const out = new Map<string, { code: string; count: number }>();
      for (const e of list) {
        const row = out.get(sourceKey(e));
        if (row === undefined) out.set(sourceKey(e), { code: sourceOf(e), count: 1 });
        else row.count += 1;
      }
      return out;
    };

    // The dropdown offers the books this type actually has, so it never lists a
    // source that would come back empty. Built from `mine` so the settings stay
    // the default frame; "everything" is a deliberate step outside it.
    const counts = tally(mine);
    const everyCount = tally(all);

    // Resolve first: a source can stop being offered when data updates or the
    // policy changes, and filtering on the raw state would leave the dropdown
    // reading "My sources" over a list scoped to a source it no longer lists.
    // A hidden book still resolves, because the scope now also arrives by link
    // (a book's index), and following one into a book that settings hide
    // should show that book rather than silently widening to everything.
    const known = everyCount.get(pickedSource.toLowerCase());
    // The data's own casing, not the link's, so the value matches an option.
    const picked =
      pickedSource === MY_SOURCES || pickedSource === EVERY_SOURCE
        ? pickedSource
        : (known?.code ?? MY_SOURCES);

    // An option the settings hide is not on the list above, and a `select`
    // whose value names no option renders blank over a list that is scoped. It
    // is named as hidden where it is offered, so a book the player took off
    // their shelf turning up in the dropdown reads as this link's doing rather
    // than as the setting having failed.
    const hiddenPick =
      picked !== MY_SOURCES && picked !== EVERY_SOURCE && !counts.has(picked.toLowerCase())
        ? picked
        : null;
    const offered = [...counts.values()];
    if (hiddenPick !== null) offered.push({ code: hiddenPick, count: known?.count ?? 0 });
    const sources = offered
      .map(({ code, count }): [string, number] => [code, count])
      .sort(
        (a, b) =>
          sourceName(a[0]).localeCompare(sourceName(b[0])) ||
          Number(isHomebrewSource(a[0])) - Number(isHomebrewSource(b[0])) ||
          a[0].localeCompare(b[0]),
      );

    // Qualify entries that share a display title (e.g. an official book and a
    // homebrew file that picked the same full name) so the dropdown options are
    // unambiguous.
    const nameCounts = new Map<string, number>();
    const badgeCounts = new Map<string, number>();
    for (const [code] of sources) {
      const name = sourceName(code);
      nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
      const badgeKey = `${name}\n${sourceAbbreviation(code)}\n${isHomebrewSource(code)}`;
      badgeCounts.set(badgeKey, (badgeCounts.get(badgeKey) ?? 0) + 1);
    }
    const sourceOptions = sources.map(([code, count]) => {
      const name = sourceName(code);
      const dupName = (nameCounts.get(name) ?? 0) > 1;
      const badgeKey = `${name}\n${sourceAbbreviation(code)}\n${isHomebrewSource(code)}`;
      const dupBadge = (badgeCounts.get(badgeKey) ?? 0) > 1;
      const qualifier = dupName
        ? ` [${dupBadge ? code : sourceAbbreviation(code)}]${isHomebrewSource(code) ? ' · homebrew' : ''}`
        : '';
      const hidden = code === hiddenPick ? ' · hidden in settings' : '';
      return {
        code,
        label: `${name}${qualifier} (${count})${hidden}`,
        more: bookShelf(code) === 'more',
      };
    });

    const scoped =
      picked === MY_SOURCES
        ? mine
        : picked === EVERY_SOURCE
          ? all
          : all.filter((e) => sourceKey(e) === picked.toLowerCase());
    return {
      // Grouped after scoping, so a list of one book's spells has one printing
      // per row, and "my sources" never names a book the settings hide.
      titles: groupTitles(type, scoped),
      sourceOptions,
      hiddenBySettings: all.length - mine.length,
      selected: picked,
    };
  }, [registry, type, policy, pickedSource]);

  const filters = filtersFor(type);
  // Every filter's value as the URL has it, as one string for the memos.
  const picks = filterKeys(type)
    .map((k) => `${k}=${params.get(k) ?? ''}`)
    .join('&');
  const anyPicked = filterKeys(type).some((k) => (params.get(k) ?? '') !== '');
  const classPick = type === 'spell' ? (params.get('class') ?? '') : '';
  const classes = useClassLookup(type === 'spell', packs.status);
  if (classes.problem.status === 'ready' && classes.lookup !== null) lookupRead = classes.lookup;
  // The last one read, while this mount reads it again: Back to a list a
  // class filters must have its rows on the first render, or the restored
  // scroll lands on an empty page and is lost.
  const lookup = classes.lookup ?? lookupRead;
  const classesFailed = classes.problem.status === 'error';
  const onList = useMemo(
    () => (lookup === null ? null : classListCheck(lookup, registry?.byType('spell') ?? [])),
    [lookup, registry],
  );
  const { classOptions, moreClassOptions } = useMemo(() => {
    if (type !== 'spell') return { classOptions: [], moreClassOptions: [] };
    const spells = registry?.byType('spell') ?? [];
    const allowed = applySourcePolicy(registry?.byType('class') ?? [], policy, sourceOf);
    const names = new Set(allowed.map(nameOf));
    // A name is with the main books when any of its printings is.
    const main = new Set(allowed.filter((c) => entityShelf(c) === 'main').map(nameOf));
    // Only the classes with a list: a Fighter would filter to nothing. Every
    // class while the lists are not in hand.
    const offered = [...names]
      .filter(
        (name) => onList === null || classesFailed || spells.some((sp) => onList(name, uidOf(sp))),
      )
      .sort((a, b) => a.localeCompare(b));
    return {
      classOptions: offered.filter((name) => main.has(name)),
      moreClassOptions: offered.filter((name) => !main.has(name)),
    };
  }, [registry, type, policy, onList, classesFailed]);
  const clearFilters = () =>
    setParams((prev) => {
      const out = new URLSearchParams(prev);
      for (const k of filterKeys(type)) out.delete(k);
      return out;
    }, REFINE);
  const setPick = (key: string, value: string) =>
    setParams((prev) => {
      const out = new URLSearchParams(prev);
      if (value === '') out.delete(key);
      else out.set(key, value);
      return out;
    }, REFINE);

  // Its own step, so typing in the filter does not group the section again.
  // A title is kept when one of its printings passes every filter, so a
  // spell that is a ritual in one book only is listed under Ritual.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `picks` stands in for the filters' values in `params`
  const items = useMemo(() => {
    const f = filter.trim().toLowerCase();
    const active = filters
      .map((fl) => [fl, params.get(fl.key) ?? ''] as const)
      .filter(([, v]) => v !== '');
    if (f === '' && active.length === 0 && classPick === '') return titles;
    // Until the class lists are read, a class filter keeps nothing.
    if (classPick !== '' && onList === null) return [];
    return titles.filter(
      (t) =>
        (f === '' || t.name.toLowerCase().includes(f)) &&
        t.printings.some(
          (p) =>
            active.every(([fl, v]) => passes(fl, p, v)) &&
            (classPick === '' || onList?.(classPick, uidOf(p)) === true),
        ),
    );
  }, [titles, filter, picks, classPick, onList]);
  // Titles from the main books first; the rest under a More books row that
  // opens a second list below (see `bookShelf.ts`). A title printed in both
  // is with the main books. With nothing from the main books (one partner
  // book's list), the rest is the list, with no row.
  const { mainItems, moreItems } = useMemo(() => {
    const onMain = (t: Title) => t.printings.some((p) => entityShelf(p) === 'main');
    const main = items.filter(onMain);
    const more = items.filter((t) => !onMain(t));
    return main.length > 0
      ? { mainItems: main, moreItems: more }
      : { mainItems: more, moreItems: [] };
  }, [items]);
  // In the URL, so Back from an entry under the row finds it open again.
  const moreParam = params.get('more');
  const moreShown = moreParam === null ? filter.trim() !== '' : moreParam === '1';
  const moreId = useId();
  const readingClasses = classPick !== '' && onList === null;
  const printings = useMemo(() => titles.flatMap((t) => t.printings), [titles]);

  return (
    <main className="flex min-h-0 flex-1 flex-col gap-3 p-4">
      {/* Wraps so "Make your own" drops below a long title with text at 200%. */}
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Link to="/library" aria-label="Back to the library" className={`-ml-3 ${BACK_ICON}`}>
          <ArrowLeft size={20} aria-hidden />
        </Link>
        {/* The count on the title's baseline: centred, it rode up like a footnote mark. */}
        <div className="flex min-w-0 items-baseline gap-2">
          <h1 id={headingId} className="font-display text-title-page">
            {typeLabelOf(type)}
          </h1>
          <span className="text-caption text-ink-muted tabular-nums">{items.length}</span>
        </div>
        {hasEditor(type) && (
          <Link
            to={`/workshop/new/${type}`}
            className={`ml-auto shrink-0 ${buttonClass({ variant: 'outline', size: 'sm' })}`}
          >
            <Plus size={16} aria-hidden />
            Make your own
          </Link>
        )}
      </header>
      {/* The data keeps magic items and the plain ones apart, so a longsword
          is not under Items (Gemini 46): each list says where the other is. */}
      {SEE_ALSO[type] !== undefined && (
        <p className="text-caption text-ink-muted">
          {SEE_ALSO[type].text}{' '}
          <Link to={`/library/${SEE_ALSO[type].type}`} className={`min-h-6 ${LINK}`}>
            {TYPE_LABELS.get(SEE_ALSO[type].type)}
          </Link>
          .
        </p>
      )}
      <FreeRulesNote />
      {/* An empty list and a failed download used to look identical here. */}
      {failed && <SectionProblem reg={reg} packs={packs} />}
      <SearchField
        value={filter}
        onChange={setFilter}
        label={`Filter ${typeLabelOf(type).toLowerCase()}`}
        placeholder={`Filter ${typeLabelOf(type).toLowerCase()}…`}
      />
      <Select
        aria-label="Source"
        value={selected}
        onChange={(e) => setPickedSource(e.target.value)}
      >
        <option value={MY_SOURCES} className="bg-surface-raised text-ink">
          {hiddenBySettings > 0 ? 'My sources' : 'All sources'}
        </option>
        {/* Before the books, so a picker never draws it inside More books. */}
        {hiddenBySettings > 0 && (
          <option value={EVERY_SOURCE} className="bg-surface-raised text-ink">
            Everything, including {hiddenBySettings} hidden in settings
          </option>
        )}
        {sourceOptions
          .filter((o) => !o.more)
          .map(({ code, label }) => (
            <option key={code} value={code} className="bg-surface-raised text-ink">
              {label}
            </option>
          ))}
        {sourceOptions.some((o) => o.more) && (
          <optgroup label={MORE_BOOKS}>
            {sourceOptions
              .filter((o) => o.more)
              .map(({ code, label }) => (
                <option key={code} value={code} className="bg-surface-raised text-ink">
                  {label}
                </option>
              ))}
          </optgroup>
        )}
      </Select>
      {(filters.length > 0 || classOptions.length + moreClassOptions.length > 0) && (
        <ListFilterBar
          filters={filters}
          entries={printings}
          classOptions={classOptions}
          moreClassOptions={moreClassOptions}
          value={(key) => params.get(key) ?? ''}
          onPick={setPick}
          onClear={anyPicked ? clearFilters : undefined}
        />
      )}
      {/* Read failed, the class filter keeps homebrew spells only: said, not
          passed off as the filters matching nothing. */}
      {classPick !== '' && classesFailed && (
        <div className={PROBLEM} role="alert">
          <span className="min-w-0 flex-1 text-caption">
            Couldn&rsquo;t read the class spell lists
          </span>
          <Button variant="outline" size="sm" className="shrink-0" onClick={classes.problem.retry}>
            Retry
          </Button>
        </div>
      )}
      {items.length === 0 && !failed && (
        <p className={NOTE}>
          {/* The registry is what the list reads, so "nothing here" is only
              true once it has finished catching up with the files on disk. */}
          {packs.status === 'loading' || registry === null || refreshing
            ? 'Downloading this section…'
            : readingClasses
              ? 'Reading the class lists…'
              : filter.trim() !== ''
                ? `Nothing here matches “${filter.trim()}”${anyPicked ? ' with these filters' : ''}.`
                : anyPicked
                  ? 'Nothing here matches these filters.'
                  : 'Nothing here yet.'}
        </p>
      )}
      {/* The card only around rows: an empty one would draw an empty frame. */}
      <div className={mainItems.length > 0 ? ROWS : undefined}>
        <VirtualList
          items={mainItems}
          estimateSize={entityRowHeight}
          getKey={keyOfTitle}
          labelledBy={headingId}
          renderRow={(t) => <TitleRow type={type} title={t} />}
        />
      </div>
      {moreItems.length > 0 && (
        <>
          <button
            type="button"
            aria-expanded={moreShown}
            aria-controls={moreId}
            aria-describedby={`${moreId}-detail`}
            onClick={() => setPick('more', moreShown ? '0' : '1')}
            className="flex min-h-tap items-center gap-2 rounded-control bg-surface px-3 py-2 text-left text-body-strong ring ring-line ring-inset hover:bg-surface-hover"
          >
            <ChevronRight
              aria-hidden
              size={14}
              className={`shrink-0 text-ink-muted transition-transform ${moreShown ? 'rotate-90' : ''}`}
            />
            <span id={`${moreId}-label`} className="min-w-0 flex-1 break-words">
              {MORE_BOOKS}
            </span>
            <span className="shrink-0 font-normal text-caption text-ink-muted tabular-nums">
              {moreItems.length}
            </span>
          </button>
          <p id={`${moreId}-detail`} className="-mt-2 px-3 text-caption text-ink-muted">
            {MORE_BOOKS_DETAIL}
          </p>
          <div id={moreId} hidden={!moreShown} className={moreShown ? ROWS : undefined}>
            {moreShown && (
              <VirtualList
                items={moreItems}
                estimateSize={entityRowHeight}
                getKey={keyOfTitle}
                labelledBy={`${moreId}-label`}
                renderRow={(t) => <TitleRow type={type} title={t} />}
              />
            )}
          </div>
        </>
      )}
    </main>
  );
}

/** A dropdown filter, its options those the list has, and the one picked even when none has it. */
function FilterSelect({
  label,
  any,
  options,
  more = [],
  value,
  onChange,
}: {
  label: string;
  any: string;
  options: ReadonlyArray<readonly [string, string]>;
  /** Options from the books off the main shelf, under a "More books" group after the rest. */
  more?: ReadonlyArray<readonly [string, string]>;
  value: string;
  onChange: (next: string) => void;
}) {
  // A link or a change of source can leave a pick no entry has: it stays
  // offered, so the dropdown never reads blank over a list it is narrowing.
  const shown =
    value === '' || options.some(([v]) => v === value) || more.some(([v]) => v === value)
      ? options
      : [...options, [value, value] as const];
  return (
    <div className="min-w-0 flex-1 basis-36">
      <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="" className="bg-surface-raised text-ink">
          {any}
        </option>
        {shown.map(([v, text]) => (
          <option key={v} value={v} className="bg-surface-raised text-ink">
            {text}
          </option>
        ))}
        {more.length > 0 && (
          <optgroup label={MORE_BOOKS}>
            {more.map(([v, text]) => (
              <option key={v} value={v} className="bg-surface-raised text-ink">
                {text}
              </option>
            ))}
          </optgroup>
        )}
      </Select>
    </div>
  );
}

/**
 * A section's own filters (Gemini 44): a dropdown each for level, school,
 * class, rarity or type, a chip each for ritual, concentration or attunement,
 * and a way to clear them all at once. They wrap rather than scroll, so with
 * large text every one stays in sight.
 */
function ListFilterBar({
  filters,
  entries,
  classOptions,
  moreClassOptions,
  value,
  onPick,
  onClear,
}: {
  filters: readonly ListFilter[];
  entries: readonly Entity[];
  classOptions: readonly string[];
  /** Classes printed only off the main shelf (a partner book's), grouped after the rest. */
  moreClassOptions: readonly string[];
  value: (key: string) => string;
  onPick: (key: string, value: string) => void;
  onClear: (() => void) | undefined;
}) {
  const options = useMemo(
    () =>
      filters
        .filter((f): f is SelectFilter => f.kind === 'select')
        .map((f) => [f, optionsOf(f, entries)] as const),
    [filters, entries],
  );
  const toggles = filters.filter((f) => f.kind === 'toggle');
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of filters, not a form to submit
    <div role="group" aria-label="Filters" className="flex flex-wrap items-center gap-2">
      {options.map(([f, list]) => (
        <FilterSelect
          key={f.key}
          label={f.label}
          any={f.any}
          options={list}
          value={value(f.key)}
          onChange={(next) => onPick(f.key, next)}
        />
      ))}
      {classOptions.length + moreClassOptions.length > 0 && (
        <FilterSelect
          label="Class"
          any="Any class"
          options={classOptions.map((c) => [c, c] as const)}
          more={moreClassOptions.map((c) => [c, c] as const)}
          value={value('class')}
          onChange={(next) => onPick('class', next)}
        />
      )}
      <div className="-mx-1.5 flex flex-wrap items-center">
        {toggles.map((f) => (
          <Chip
            key={f.key}
            tone="outline"
            pressed={value(f.key) !== ''}
            onClick={() => onPick(f.key, value(f.key) !== '' ? '' : '1')}
          >
            {f.label}
          </Chip>
        ))}
        {onClear !== undefined && (
          <button type="button" onClick={onClear} className={`min-h-tap px-1.5 ${LINK}`}>
            Clear filters
          </button>
        )}
      </div>
    </div>
  );
}

/** Subclass chips: each its name and the books it is printed in. */
function SubclassChips({ titles }: { titles: readonly Title[] }) {
  // The main books' first; the rest after a "More books" label, as the
  // pickers group them (`bookShelf.ts`).
  const onMain = (t: Title) => t.printings.some((p) => entityShelf(p) === 'main');
  const main = titles.filter(onMain);
  const more = titles.filter((t) => !onMain(t));
  if (main.length === 0 || more.length === 0) return <ChipLinks titles={titles} />;
  return (
    <>
      <ChipLinks titles={main} />
      <p className="text-label text-ink-muted">{MORE_BOOKS}</p>
      <ChipLinks titles={more} />
    </>
  );
}

/** Subclass chips in a wrapping row. */
function ChipLinks({ titles }: { titles: readonly Title[] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {titles.map((t) => (
        <Link
          key={t.key}
          to={`/library/subclass/${encodeURIComponent(uidOf(t.preferred))}`}
          // Wraps the books under the name where both do not fit, as a
          // one-word name and two books do not at 200% text (A11Y-003).
          className="inline-flex min-h-tap flex-wrap items-center gap-x-2 gap-y-1 rounded-control bg-surface px-3 py-1 text-label shadow-card ring ring-line ring-inset transition-colors duration-120 hover:bg-surface-raised"
        >
          {t.name} <SourceBadges printings={t.printings} />
        </Link>
      ))}
    </div>
  );
}

const TABLE_HEAD = 'px-2 py-1.5 text-left align-bottom font-semibold text-ink-muted';
const TABLE_CELL = 'px-2 py-1.5';

/** The header cells of a class table's own columns, under their group titles when there are any. */
function GroupLabels({ groups }: { groups: ClassTable['groups'] }) {
  return groups.flatMap((g, i) =>
    g.labels.map((label, c) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: columns have a fixed order and no id
      <th key={`${i}-${c}`} scope="col" className={TABLE_HEAD}>
        <InlineText text={label} />
      </th>
    )),
  );
}

/**
 * A class's level table (Gemini 43): level, proficiency bonus, the features
 * that level gives (each a link to its page), and the class's own columns.
 */
/** Features as links, comma separated: each opens its own page, where it can be changed for the table. */
function FeatureLinks({ features }: { features: readonly Entity[] }) {
  return features.map((f, i) => (
    <Fragment key={identityKey('classFeature', f)}>
      {i > 0 && ', '}
      <Link to={featurePath('classFeature', f)} className={TEXT_LINK}>
        {nameOf(f)}
      </Link>
    </Fragment>
  ));
}

function ClassLevelTable({
  name,
  table,
  byLevel,
}: {
  name: string;
  table: ClassTable;
  byLevel: ReadonlyMap<number, readonly Entity[]>;
}) {
  const headingId = useId();
  const titled = table.groups.some((g) => g.title !== undefined);
  const span = titled ? 2 : 1;
  // A homebrew feature with no level, or one past 20, has no row: it is named
  // under the table rather than lost.
  const offTable = [...byLevel.entries()]
    .filter(([level]) => level < 1 || level > 20)
    .sort((a, b) => a[0] - b[0])
    .flatMap(([, list]) => list);
  return (
    <section className="flex flex-col gap-2">
      <h3 id={headingId} className="text-heading">
        The {name} table
      </h3>
      {/* Wider than a phone: the table scrolls in its own frame, which takes
          focus so a keyboard can scroll it too. */}
      <section
        aria-labelledby={headingId}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scroll area must take focus to be scrolled by keyboard.
        tabIndex={0}
        className="cg-card overflow-x-auto rounded-card bg-surface shadow-card ring ring-line ring-inset"
      >
        <table className="w-full border-collapse text-caption tabular-nums">
          {/* Column groups, so a group's title (Spell Slots per Spell Level)
              heads the columns under it for a screen reader. */}
          <colgroup span={1} />
          <colgroup span={1} />
          <colgroup span={1} />
          {table.groups.map((g, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: groups have a fixed order and no id
            <colgroup key={i} span={g.labels.length} />
          ))}
          <thead className="border-b border-line">
            <tr>
              <th scope="col" rowSpan={span} className={TABLE_HEAD}>
                Level
              </th>
              <th scope="col" rowSpan={span} className={TABLE_HEAD}>
                Proficiency bonus
              </th>
              <th scope="col" rowSpan={span} className={`${TABLE_HEAD} min-w-40`}>
                Features
              </th>
              {titled ? (
                table.groups.map((g, i) => (
                  <th
                    // biome-ignore lint/suspicious/noArrayIndexKey: groups have a fixed order and no id
                    key={i}
                    scope="colgroup"
                    colSpan={g.labels.length}
                    className={`${TABLE_HEAD} text-center`}
                  >
                    {g.title !== undefined && <InlineText text={g.title} />}
                  </th>
                ))
              ) : (
                <GroupLabels groups={table.groups} />
              )}
            </tr>
            {titled && (
              <tr>
                <GroupLabels groups={table.groups} />
              </tr>
            )}
          </thead>
          <tbody>
            {table.rows.map((row) => (
              <tr key={row.level} className="border-t border-line first:border-t-0">
                <th scope="row" className={`${TABLE_CELL} text-left font-normal`}>
                  {row.level}
                </th>
                <td className={TABLE_CELL}>{signed(proficiencyBonus(row.level))}</td>
                <td className={TABLE_CELL}>
                  <FeatureLinks features={byLevel.get(row.level) ?? []} />
                </td>
                {row.cells.map((cell, c) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: columns have a fixed order and no id
                  <td key={c} className={TABLE_CELL}>
                    <InlineText text={cell} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {offTable.length > 0 && (
        <p className="text-body">
          <span className="text-ink-muted">Other features: </span>
          <FeatureLinks features={offTable} />
        </p>
      )}
    </section>
  );
}

function ClassExtras({ registry, entity }: { registry: EntityRegistry; entity: Entity }) {
  const name = nameOf(entity);
  const source = sourceOf(entity);
  // By title, as the subclass list is: the 2024 classes carry their 2014
  // subclasses beside the 2024 printings, so a Fighter offered Champion twice.
  const subclasses = groupTitles(
    'subclass',
    registry
      .byType('subclass')
      .filter(
        (s) =>
          String(s.className).toLowerCase() === name.toLowerCase() &&
          String(s.classSource).toLowerCase() === source.toLowerCase(),
      ),
  );
  // By the rules each is written for (Gemini 47): a 2024 class lists its own
  // subclasses and the 2014 ones it can still take, which read as one wall
  // with renamed pairs side by side. The page's own edition comes first.
  const own = editionOf(entity);
  const editions = (['2024', '2014'] as const)
    .map((edition) => ({
      edition,
      titles: subclasses.filter((t) => editionOf(t.preferred) === edition),
    }))
    .filter((g) => g.titles.length > 0)
    .sort((a, b) => Number(b.edition === own) - Number(a.edition === own));
  const features = registry
    .byType('classFeature')
    .filter(
      (f) =>
        String(f.className).toLowerCase() === name.toLowerCase() &&
        String(f.classSource).toLowerCase() === source.toLowerCase(),
    );
  const byLevel = new Map<number, Entity[]>();
  for (const f of features) {
    const lvl = typeof f.level === 'number' ? f.level : 0;
    const list = byLevel.get(lvl) ?? [];
    list.push(f);
    byLevel.set(lvl, list);
  }
  const proficiencies = classProficiencies(entity);
  return (
    <div className="flex flex-col gap-4">
      {proficiencies.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="text-heading">Proficiencies</h3>
          <div className="@container">
            <dl className={FACTS}>
              {proficiencies.map(([label, text]) => (
                <div key={label} className="contents">
                  <dt className="text-ink-muted">{label}</dt>
                  <dd className={FACT_VALUE}>
                    <InlineText text={text} />
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      )}
      <ClassLevelTable name={name} table={classTable(entity)} byLevel={byLevel} />
      {editions.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="text-heading">Subclasses</h3>
          {editions.length === 1 ? (
            <SubclassChips titles={editions[0]?.titles ?? []} />
          ) : (
            editions.map((g) => (
              <div key={g.edition} className="flex flex-col gap-2">
                <h4 className="text-label text-ink-muted">{g.edition} rules</h4>
                <SubclassChips titles={g.titles} />
              </div>
            ))
          )}
        </section>
      )}
    </div>
  );
}

/**
 * A book entry is a way into the compendium, not something to read: the data
 * carries the chapter listing and the metadata, while the chapters themselves
 * live in files the app never downloads. So the index comes first (the book's
 * own entries, by section, each link landing on that section already scoped to
 * this book), and the contents below it say what the book covers.
 */
function BookExtras({ registry, entity }: { registry: EntityRegistry; entity: Entity }) {
  const source = sourceOf(entity);
  const sections = bookIndex(registry, source);
  const chapters = bookContents(entity);
  return (
    <div className="flex flex-col gap-4">
      {sections.length > 0 && (
        <section className="flex flex-col gap-1">
          <h3 className="text-heading">In this book</h3>
          {/* Spells and items stream in after boot, so a book opened early can
              honestly hold more than this says. */}
          <p className="text-caption text-ink-muted">
            What has downloaded to this device from {sourceName(source)}.
          </p>
          <div className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {sections.map((s) => (
              <Link
                key={s.type}
                to={`/library/${s.type}?source=${encodeURIComponent(source)}`}
                className={TILE}
              >
                <span className="text-body-strong">{s.label}</span>
                <span className="text-caption text-ink-muted tabular-nums">{s.count}</span>
              </Link>
            ))}
          </div>
        </section>
      )}
      {chapters.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="text-heading">Contents</h3>
          <ol className="flex flex-col gap-2">
            {chapters.map((c) => (
              <li key={c.id} className="flex flex-col">
                <span>
                  {c.ordinal !== undefined && <span className="text-ink-muted">{c.ordinal}. </span>}
                  {c.name}
                </span>
                {c.headers.length > 0 && (
                  <span className="text-caption text-ink-muted">{c.headers.join(' · ')}</span>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

/**
 * Every book a title is printed in, one pressed at a time, to flip the page
 * between them. Chips rather than a segmented control: a title can be in more
 * books than the four that control holds, and chips wrap where a row of book
 * codes would run off a phone at 200% text.
 *
 * A press replaces the URL rather than adding to the history, so a title read
 * in three printings is still one Back from the list, while the URL names the
 * printing on screen for a reload or a shared link.
 */
function PrintingSwitch({
  type,
  printings,
  current,
}: {
  type: EntityType;
  printings: readonly Entity[];
  current: Entity;
}) {
  const navigate = useNavigate();
  const labelId = useId();
  const freeRulesOnly = useContext(FreeRulesOnly);
  if (printings.length < 2) return null;
  const currentUid = uidOf(current);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of toggle buttons, not a fieldset of inputs
    <div role="group" aria-labelledby={labelId} className="flex flex-wrap items-center gap-x-2">
      <span id={labelId} className="text-caption text-ink-muted">
        Printed in
      </span>
      {/* Chips with a 44px tap from their transparent border, so the row
          pulls in by that border to line up with the text. */}
      <div className="-mx-1.5 flex flex-wrap">
        {printings.map((p) => {
          const shown = printingName(sourceOf(p), srdBadgeOf(p, freeRulesOnly));
          const uid = uidOf(p);
          return (
            <Chip
              key={uid}
              tone="outline"
              className="uppercase"
              pressed={uid === currentUid}
              // The book's short name is what shows; the title is what it means.
              aria-label={shown.spoken}
              title={shown.title}
              onClick={() =>
                navigate(`/library/${type}/${encodeURIComponent(uid)}`, { replace: true })
              }
            >
              {shown.short}
            </Chip>
          );
        })}
      </div>
    </div>
  );
}

/** A link inside a line of text, as rules text draws one. */
/**
 * A list of labelled facts: label beside value where the card has room, label
 * over value where it has not (a phone with text at 200%, or 320 px), so a
 * one-word value such as a class's name is never wider than its column.
 */
const FACTS = 'grid gap-x-4 gap-y-1 text-body @min-[18rem]:grid-cols-[auto_1fr]';
const FACT_VALUE = 'min-w-0 @max-[18rem]:pb-1.5';

const TEXT_LINK =
  'inline-flex min-h-6 min-w-6 items-center underline decoration-line-strong underline-offset-3 hover:decoration-ink';

/**
 * Names a weapon property the common ones leave out from the data's own list,
 * which names each one in `name` or its first entry, from the book the weapon
 * gives when there is one (as the sheet's attacks do).
 */
function propertyNamer(registry: EntityRegistry): PropertyNamer {
  return (code, source) => {
    const lower = (v: unknown) => (typeof v === 'string' ? v.toLowerCase() : undefined);
    const all = registry
      .byType('itemProperty')
      .filter((p) => lower(p.abbreviation) === code.toLowerCase());
    const entry =
      all.find((p) => source !== undefined && lower(p.source) === source.toLowerCase()) ?? all[0];
    const entries = entry?.entries ?? entry?.entriesTemplate;
    const first: unknown = Array.isArray(entries) ? entries[0] : undefined;
    const name =
      typeof entry?.name === 'string'
        ? entry.name
        : typeof first === 'object' && first !== null && typeof (first as Entity).name === 'string'
          ? ((first as Entity).name as string)
          : undefined;
    return name;
  };
}

/** Links, comma separated: a list of classes or subclasses in a fact row. */
function LinkList({ links }: { links: ReadonlyArray<{ key: string; to: string; label: string }> }) {
  return (
    <>
      {links.map((l, i) => (
        <Fragment key={l.key}>
          {i > 0 && ', '}
          <Link to={l.to} className={TEXT_LINK}>
            {l.label}
          </Link>
        </Fragment>
      ))}
    </>
  );
}

/**
 * A spell's Classes and Subclasses rows: the lists it is on, in the player's
 * sources (a class from a book they hide is not offered), one entry per name.
 */
function spellListFacts(
  lookup: SpellClassLookup,
  spell: Entity,
  policy: SourcePolicy,
): Array<[string, ReactNode]> {
  // A homebrew spell may name a class without its book: kept, not hidden.
  const classes = applySourcePolicy(
    spellClasses(lookup, spell),
    policy,
    (c) => c.source,
    (c) => c.source === '',
  );
  const subclasses = applySourcePolicy(
    applySourcePolicy(
      spellSubclasses(lookup, spell),
      policy,
      (s) => s.classSource,
      (s) => s.classSource === '',
    ),
    policy,
    (s) => s.source,
    (s) => s.source === '',
  );
  // One entry per name, in alphabetical order. Where a name is listed under
  // both editions' classes (a 2014 spell on the 2014 and 2024 Eldritch Knight's
  // lists), the link goes to the printing of the spell's own edition.
  const edition = editionOf(spell);
  const once = <T,>(list: readonly T[], label: (t: T) => string, bookOf: (t: T) => string) => {
    const seen = new Set<string>();
    const own = (t: T) => (sourceEdition(bookOf(t)) === edition ? 0 : 1);
    return [...list]
      .sort((a, b) => own(a) - own(b))
      .filter((t) => {
        const k = label(t).toLowerCase();
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .sort((a, b) => label(a).localeCompare(label(b)));
  };
  const rows: Array<[string, ReactNode]> = [];
  const classLinks = once(
    classes,
    (c) => c.name,
    (c) => c.source,
  ).map((c) => ({
    key: `${c.name}|${c.source}`,
    label: c.name,
    to: `/library/class/${encodeURIComponent(`${c.name}|${c.source}`)}`,
  }));
  if (classLinks.length > 0) rows.push(['Classes', <LinkList key="c" links={classLinks} />]);
  const subLabel = (s: ListedSubclass) => `${s.name} (${s.className})`;
  const subLinks = once(subclasses, subLabel, (s) => s.classSource).map((s) => ({
    key: `${s.shortName}|${s.className}|${s.classSource}|${s.source}`,
    label: subLabel(s),
    to: `/library/subclass/${encodeURIComponent(
      `${s.shortName}|${s.className}|${s.classSource}|${s.source}`,
    )}`,
  }));
  if (subLinks.length > 0) rows.push(['Subclasses', <LinkList key="s" links={subLinks} />]);
  return rows;
}

function EntityDetail({ type, uid, reg }: { type: EntityType; uid: string; reg: RegistryState }) {
  const back = useBack(`/library/${type}`);
  const packs = useTypePacks(type, reg.retry);
  const refreshing = useRegistryRefreshing();
  const policy = useSourcePolicy();
  const registry = reg.registry;

  const decoded = decodeURIComponent(uid);
  const feature = FEATURE_TYPES.has(type);
  const entity =
    registry === null
      ? undefined
      : feature
        ? (registry.byType(type).find((e) => identityKey(type, e) === decoded.toLowerCase()) ??
          (decoded.split('|').length <= 2 ? findEntity(registry, type, decoded) : undefined))
        : findEntity(registry, type, decoded);

  // This title's printings in the player's sources, and the one on screen
  // even from a book they hide: a link can lead there, and the switch has to
  // show where the page is.
  const printings = useMemo(() => {
    if (registry === null || entity === undefined || feature) return [];
    const key = titleKey(type, entity);
    const same = registry.byType(type).filter((e) => titleKey(type, e) === key);
    const mine = applySourcePolicy(same, policy, sourceOf, (e) => uidOf(e) === uidOf(entity));
    return groupTitles(type, mine)[0]?.printings ?? [];
  }, [registry, type, entity, policy, feature]);

  // The printing whose book's version is on screen, so another printing (or
  // entry) opens on the table's version again.
  const [bookFor, setBookFor] = useState<string | null>(null);
  // The page stays mounted as the printing switch replaces the URL, so coming
  // back to the printing that was flipped must not find it still flipped.
  const [lastUid, setLastUid] = useState(uid);
  if (lastUid !== uid) {
    setLastUid(uid);
    setBookFor(null);
  }
  const owner = useOwner(type, entity);
  // Which classes' lists hold a spell. Read once, beside the spell files; a
  // failed read leaves the lists out rather than the page.
  const { lookup } = useClassLookup(type === 'spell', packs.status);
  const freeRulesOnly = useContext(FreeRulesOnly);

  const typeLabel = typeLabelOf(type);
  const failed = reg.error !== null || packs.status === 'error';
  const settled = registry !== null && packs.status !== 'loading' && !refreshing;
  usePageTitle(
    entity !== undefined ? nameOf(entity) : !failed && settled ? 'Not found' : null,
    typeLabel,
    'Library',
  );

  // Having the entity outranks everything else that could be said. A download
  // that failed for the rest of the section is not this page's problem when
  // this page's subject is already in hand.
  if (entity === undefined) {
    // A failure comes before a spinner. Both of these used to render "Loading…"
    // for as long as the page was open: `useRegistry` swallowed the registry's
    // error, and the pack download was started with a bare `void`, so neither
    // had anywhere to report to.
    if (failed) {
      return (
        <main className="flex flex-1 flex-col gap-3 px-4 pt-3 pb-4">
          <BackLink onClick={back} />
          <SectionProblem reg={reg} packs={packs} />
        </main>
      );
    }

    // `refreshing` is the difference between "not in the data" and "not in the
    // data yet". The registry rebuilds after the files land, so the moment a
    // download finishes there is a window where the packs are ready and the
    // registry is still the older, smaller one. Calling the entity missing in
    // that window offers a re-download for something that just arrived.
    if (registry === null || packs.status === 'loading' || refreshing) {
      return (
        <main className="flex flex-1 flex-col gap-3 px-4 pt-3 pb-4">
          <BackLink onClick={back} />
          <p className={NOTE}>Loading…</p>
        </main>
      );
    }
  }

  if (entity === undefined) {
    // Everything this type needs has downloaded, so "it may not have arrived
    // yet" is no longer an available excuse: either the link is wrong, or what
    // did arrive is not what it should be. The second is the one the ordinary
    // retry cannot fix, because nothing is missing for it to fetch.
    return (
      <main className="flex flex-1 flex-col gap-3 px-4 pt-3 pb-4">
        <BackLink onClick={back} />
        <p className={NOTE}>
          Nothing in {TYPE_LABELS.get(type)?.toLowerCase() ?? type} is called{' '}
          <span className="font-semibold text-ink">{decoded}</span>. The link may be from an older
          version of the app, or from a homebrew file that is no longer installed.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="brand" onClick={packs.repair}>
            Download this section again
          </Button>
          <Link to={`/library/${type}`} className={`min-h-6 ${LINK}`}>
            Browse {TYPE_LABELS.get(type)?.toLowerCase() ?? type}
          </Link>
        </div>
      </main>
    );
  }

  // A change to the books over this entry (ADR-002, D2): the player's own, or a
  // rule pack that reaches every character. The page shows the table's version,
  // which is the one the registry holds, with the book's one tap away, as the
  // sheet's info sheets do. A pack that reaches only some characters is not in
  // the shared registry's version, so the page shows the book's text and no badge.
  const record = changeIn(registry, entity);
  const book = record !== undefined && bookFor === uid;
  const shown = book ? record.base : entity;
  const facts: Array<[string, ReactNode]> = headerFacts(
    type,
    shown,
    registry === null ? undefined : propertyNamer(registry),
  );
  const lists: Array<[string, ReactNode]> =
    type === 'spell' && lookup !== null ? spellListFacts(lookup, shown, policy) : [];
  const higher = shown.entriesHigherLevel;
  const offered = (hasEditor(type) || canChange(type)) && registry !== null;
  // Under the free rules the badge names the SRD the entry is in, not its book.
  const namesSrd = srdBadgeOf(entity, freeRulesOnly) !== undefined;
  const printed = printingName(sourceOf(entity), srdBadgeOf(entity, freeRulesOnly));
  return (
    <main className="flex flex-1 flex-col gap-4 px-4 pt-3 pb-4">
      <BackLink onClick={back} />
      <header className="flex flex-col gap-1">
        {/* Wraps the book and page under a long title where both do not fit (200% text). */}
        <div className="flex flex-wrap items-start justify-between gap-x-2">
          {/* The badge beside the heading, not in it: the heading's name stays
              the entry's, which is what a search for it looks for. */}
          <div className="min-w-0">
            <h1 className="inline font-display text-title-page">{nameOf(shown)}</h1>
            {record !== undefined && <ChangedBadge />}
          </div>
          <span className="flex shrink-0 items-center gap-1.5 pt-1.5 text-caption text-ink-muted">
            <BookBadge printing={entity} quiet />
            {/* A book's page, which an SRD's badge does not name. */}
            {typeof entity.page === 'number' && !namesSrd && <span>p. {entity.page}</span>}
          </span>
        </div>
        {/* Spelled out here because a tooltip is a desktop-only affordance. */}
        <p className="text-caption text-ink-muted">{printed.name}</p>
        {feature && (
          <p className="text-caption text-ink-muted">
            {[entity.className, entity.subclassShortName].filter((v) => v !== undefined).join(', ')}
            {typeof entity.level === 'number' && `, level ${entity.level}`}
          </p>
        )}
      </header>
      <PrintingSwitch type={type} printings={printings} current={entity} />
      {/* One of the player's own keeps its Edit by the title: changing it is
          what they came for. */}
      {offered && owner.state === 'theirs' && hasEditor(type) && (
        <EditOwn type={type} entity={entity} fileId={owner.fileId} />
      )}
      {registry !== null && record !== undefined && (
        <ChangedVersions
          registry={registry}
          record={record}
          book={book}
          same={
            sameWords(record.base.entries, entity.entries) &&
            sameWords(record.base.entriesHigherLevel, entity.entriesHigherLevel) &&
            sameWords(headerFacts(type, record.base), headerFacts(type, entity))
          }
          onFlip={() => setBookFor(book ? null : uid)}
        />
      )}
      {(facts.length > 0 || lists.length > 0) && (
        <div className={`${cardClass} @container`}>
          <dl className={FACTS}>
            {[...facts, ...lists].map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-ink-muted">{label}</dt>
                <dd className={FACT_VALUE}>{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      <EntriesView entries={shown.entries} />
      {/* A spell's "At Higher Levels", which the data keeps apart from its
          text, as the sheet's spell sheet shows it. */}
      {Array.isArray(higher) && higher.length > 0 && <EntriesView entries={higher} />}
      {/* Non-null wherever an entity came out of it. */}
      {type === 'class' && registry !== null && <ClassExtras registry={registry} entity={entity} />}
      {type === 'book' && registry !== null && <BookExtras registry={registry} entity={entity} />}
      {/* After the rules: a lookup mid-session wants the text first, and the
          Workshop's ways in are for later (review finding 45). */}
      {offered && owner.state === 'none' && (
        <MakeItYours type={type} entity={entity} registry={registry} />
      )}
    </main>
  );
}

/** Whether a file's list of one kind holds an entry by this name and book. */
function holds(list: unknown, name: string, source: string): boolean {
  const n = name.toLowerCase();
  const s = source.toLowerCase();
  return (
    Array.isArray(list) &&
    list.some(
      (e: unknown) =>
        typeof e === 'object' &&
        e !== null &&
        String((e as Entity).name).toLowerCase() === n &&
        String((e as Entity).source).toLowerCase() === s,
    )
  );
}

const CHOICE = `${cardClass} flex items-start gap-3 hover:bg-surface-raised`;

/** Whose an entry is, once the player's files are read. */
type Owner = { state: 'reading' } | { state: 'theirs'; fileId: string } | { state: 'none' };

/**
 * Whether one of the player's own files holds the entry. Only a file that
 * holds the entry counts as theirs: one that merely names its book (a
 * collection called PHB) holds none of the book's entries, and their Changes
 * to the books holds changes, not entries of their own. Two files can hold one
 * by this name and book: the one named is the one the registry keeps, an
 * enabled file's, the oldest first.
 */
function useOwner(type: EntityType, entity: Entity | undefined): Owner {
  const owned = useOwnedEntries();
  // Until the files are read the links could be the wrong ones, and a tap on
  // Make one like it for an entry of their own would make a second one.
  if (owned === undefined || entity === undefined) return { state: 'reading' };
  const name = nameOf(entity);
  const source = sourceOf(entity);
  const file = owned.files
    .filter((f) => f.role !== 'changes' && holds(f.json[type], name, source))
    .sort((a, b) => Number(b.enabled) - Number(a.enabled) || compareMergeOrder(a, b))[0];
  return file === undefined ? { state: 'none' } : { state: 'theirs', fileId: file.id };
}

/** Edit for one of the player's own, in the collection that holds it. */
function EditOwn({ type, entity, fileId }: { type: EntityType; entity: Entity; fileId: string }) {
  const key = encodeURIComponent(`${nameOf(entity)}|${sourceOf(entity)}`);
  return (
    <Link
      to={`/workshop/edit/${type}/${key}?file=${encodeURIComponent(fileId)}`}
      className={`self-start ${buttonClass({ variant: 'outline', size: 'sm' })}`}
    >
      <Pencil size={16} aria-hidden />
      Edit
    </Link>
  );
}

/**
 * Into the Workshop from an entry (board 6, pick C) that is not the player's
 * own (those have {@link EditOwn}): a book's entry, or an imported
 * collection's, has two ways in: Change for your table (every character
 * holding it gets the player's version, ADR-002 D2) and Make one like it
 * (today's copy, a new entry under a name of its own).
 */
function MakeItYours({
  type,
  entity,
  registry,
}: {
  type: EntityType;
  entity: Entity;
  registry: EntityRegistry;
}) {
  const key = encodeURIComponent(`${nameOf(entity)}|${sourceOf(entity)}`);
  const headingId = useId();
  const changed = registry.changeOf(entity)?.layers.some((l) => l.from.kind === 'changes') === true;
  const noun = NOUNS[type] ?? type;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h2 id={headingId} className="text-heading">
        Make it yours
      </h2>
      <div className="grid gap-2 sm:grid-cols-2">
        {canChange(type) && !(type === 'condition' && isBuiltInCondition(String(entity.name))) && (
          <Link to={changePath(type, identityKey(type, entity))} className={CHOICE}>
            <Pencil size={18} aria-hidden className="mt-0.5 shrink-0 text-ink-muted" />
            <span className="flex flex-col gap-0.5">
              <span className="text-body-strong">Change for your table</span>
              <span className="text-caption text-ink-muted">
                {changed
                  ? "Your table uses your version. Change it again, or go back to the book's."
                  : 'Every character at your table uses your version.'}
              </span>
            </span>
          </Link>
        )}
        {hasEditor(type) && (
          <Link to={`/workshop/copy/${type}/${key}`} className={CHOICE}>
            <GitFork size={18} aria-hidden className="mt-0.5 shrink-0 text-ink-muted" />
            <span className="flex flex-col gap-0.5">
              <span className="text-body-strong">Make one like it</span>
              <span className="text-caption text-ink-muted">
                A new {noun} that starts as this one, under a name of its own.
              </span>
            </span>
          </Link>
        )}
      </div>
    </section>
  );
}

function NoSuchSection({ type }: { type: string }) {
  usePageTitle('No such section', 'Library');
  return (
    <main className="flex flex-1 flex-col gap-3 px-4 pt-5 pb-4">
      <p className={NOTE}>
        There is no <span className="font-semibold text-ink">{type}</span> section in the library.
      </p>
      <Link to="/library" className={`min-h-tap self-start ${LINK}`}>
        Back to the library
      </Link>
    </main>
  );
}

export function Component() {
  const { type, uid } = useParams();
  const reg = useRegistryState();
  const freeRulesOnly = useFreeRulesOnly();
  return (
    <FreeRulesOnly.Provider value={freeRulesOnly}>
      <LibraryRoute type={type} uid={uid} reg={reg} />
    </FreeRulesOnly.Provider>
  );
}

function LibraryRoute({
  type,
  uid,
  reg,
}: {
  type: string | undefined;
  uid: string | undefined;
  reg: RegistryState;
}) {
  // The `:type` segment came out of a URL, so it is a string until checked.
  // Casting it used to produce a section with a plausible heading and nothing
  // in it, which reads as "the app lost my data" rather than "no such page".
  if (type !== undefined && !isEntityType(type)) return <NoSuchSection type={type} />;

  if (type !== undefined && uid !== undefined) {
    return <EntityDetail type={type} uid={uid} reg={reg} />;
  }
  if (type !== undefined) return <TypeList key={type} type={type} reg={reg} />;
  return <LibraryHome registry={reg.registry} />;
}
