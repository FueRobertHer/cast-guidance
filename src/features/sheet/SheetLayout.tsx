import {
  ArrowLeft,
  ArrowUpDown,
  Backpack,
  Cloud,
  CloudAlert,
  CloudCheck,
  Copy,
  Download,
  Gauge,
  History,
  Info,
  LoaderCircle,
  Pencil,
  Printer,
  ScrollText,
  Shield,
  Sparkles,
  Swords,
  Trash2,
} from 'lucide-react';
import {
  type MouseEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  Link,
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
  useParams,
  useResolvedPath,
} from 'react-router';
import { DiceTray } from '@/features/dice/DiceTray';
import {
  reorderSpeech,
  setReorderMode,
  setShowSaves,
  showSavesSpeech,
  useReorderMode,
  useShowSaves,
} from '@/lib/playPrefs';
import { raceDisplayName } from '@/lib/raceDisplayName';
import { useBack } from '@/lib/useBack';
import { useMediaQuery } from '@/lib/useMediaQuery';
import { usePageTitle } from '@/lib/usePageTitle';
import { useStickyHeight } from '@/lib/useStickyHeight';
import { announce } from '@/stores/announcer';
import { useCharacterSession } from '@/stores/characterSession';
import { diceTrayStore } from '@/stores/diceTray';
import { type HpShown, useHpGlance } from '@/stores/hpGlance';
import { notify, notifyFailure } from '@/stores/notices';
import { RegistryViewProvider } from '@/stores/registryViewContext';
import { Banner } from '@/ui/Banner';
import { Button, ButtonCount, buttonClass } from '@/ui/Button';
import { D20Icon } from '@/ui/D20Icon';
import { GameDataProblem } from '@/ui/GameDataProblem';
import { PackProblem } from '@/ui/PackProblem';
import {
  confirmDeleteCharacter,
  deleteCharacter,
  duplicateCharacter,
  exportCharacter,
} from '../characters/characterActions';
import { ConditionStrip } from './ConditionStrip';
import { HistoryDrawer } from './HistoryDrawer';
import { LockedSheet } from './LockedSheet';
import { useRollOfferSpending } from './rollOfferSpending';
import { SheetMenu } from './SheetMenu';
import { type CharacterSheetState, useCharacterSheet } from './useCharacterSheet';
import { useOpenElsewhere } from './useOpenElsewhere';

// The tab bar, in the design system's order. `label` is sized for the bar;
// `title` is what the document title says, where "Items" would not tell a
// history list which screen it was. Build is not a tab: the header's Edit
// opens it (see BUILD).
const tabs = [
  { to: '.', label: 'Play', title: 'Play', icon: Swords, end: true },
  { to: 'stats', label: 'Stats', title: 'Stats', icon: Gauge, end: false },
  { to: 'spells', label: 'Spells', title: 'Spells', icon: Sparkles, end: false },
  { to: 'inventory', label: 'Items', title: 'Inventory', icon: Backpack, end: false },
  { to: 'features', label: 'Features', title: 'Features', icon: ScrollText, end: false },
] as const;

/** Build's route segment, reached from the header's Edit rather than the tab bar. */
const BUILD = 'build';

/**
 * Location state on the way into Build: the tab it was opened from, so Back
 * on Build returns there. It rides on the history entry, so a Build reached
 * again by the browser's own Back and Forward still knows where it came from.
 * FeaturesTab's link to Build sets it too.
 */
export interface BuildFrom {
  sheetFrom: string;
}

/**
 * Child segment of the sheet route ('' on Play, 'inventory', 'build', …).
 * Derived from the layout's own resolved path rather than a segment index, so
 * it survives the sheet being mounted somewhere other than `/c/:id`.
 */
export function sheetTab(basePath: string, pathname: string): string {
  return pathname.slice(basePath.length).replaceAll(/^\/+|\/+$/g, '');
}

/**
 * Whether the header carries the dice tray trigger: every sheet tab (Play,
 * Stats, Spells, Items, Features), and not Build, which edits the character
 * rather than plays it (matching ConditionStrip).
 */
export function tabRolls(tab: string): boolean {
  return tabFor(tab) !== undefined;
}

function tabFor(tab: string) {
  return tabs.find((t) => (t.to === '.' ? '' : t.to) === tab);
}

/** Document-title name for a tab segment ('' is Play); undefined if unknown. */
export function tabTitle(tab: string): string | undefined {
  return tab === BUILD ? 'Build' : tabFor(tab)?.title;
}

/** The tab a Build visit was opened from, if its location state names one. */
export function buildFrom(state: unknown): (typeof tabs)[number] | undefined {
  if (typeof state !== 'object' || state === null || !('sheetFrom' in state)) return undefined;
  return typeof state.sheetFrom === 'string' ? tabFor(state.sheetFrom) : undefined;
}

/** Edit's accessible name, which says the count its badge shows. */
export function editLabel(pending: number): string {
  if (pending === 0) return 'Edit character';
  return `Edit character, ${pending} ${pending === 1 ? 'choice' : 'choices'} to make`;
}

/** The HP button's accessible name: what it shows, then what it does. */
export function hpButtonLabel(hp: HpShown): string {
  const temp = hp.temp > 0 ? `, plus ${hp.temp} temporary` : '';
  return `HP ${hp.current} of ${hp.max}${temp}, change`;
}

/**
 * The HP button (DS SheetHeader): the Play tab's HP card in brief, shown while
 * no part of the card is in view, as an outline pill like the condition
 * strip's end. Current HP in bold (`danger` at 0, as on the card), the max
 * after a slash in `ink-muted`, temp HP in `ward` while any is held. It opens
 * the HP sheet as the card's number does.
 *
 * In the header it leads the buttons (see {@link useHpInHeader}). In the
 * strip's row it gives way as the row narrows in rem, a large text size, so
 * the strip's end stays whole on screen: the max below 19rem, temp HP below
 * 15rem, the button itself below 12.25rem (measured at 200% text, 412px wide:
 * the row is 12.4rem, and the current HP and the end take about 11.8). Its name
 * still says all of it.
 */
function HpButton({
  hp,
  open,
  inStrip,
  onHeld,
}: {
  hp: HpShown;
  open: (from: HTMLElement) => void;
  inStrip: boolean;
  /** Whether focus is on it: it stays while it is, so a scroll never drops focus. */
  onHeld: (held: boolean) => void;
}) {
  // React fires no blur for a focused button it removes (a tab change, or the
  // move between strip and header), so going lets go too.
  useEffect(() => () => onHeld(false), [onHeld]);
  const label = hpButtonLabel(hp);
  return (
    <button
      type="button"
      aria-label={label}
      aria-haspopup="dialog"
      title={label}
      onClick={(event) => open(event.currentTarget)}
      onFocus={() => onHeld(true)}
      onBlur={() => onHeld(false)}
      className={`group min-h-tap shrink-0 items-center text-label text-ink tabular-nums ${
        inStrip ? 'hidden pl-3 @min-[12.25rem]:flex' : 'flex px-1'
      }`}
    >
      <span className="flex h-8 items-center gap-1 whitespace-nowrap rounded-pill px-3 ring ring-line-strong ring-inset group-hover:bg-surface-raised">
        <span className={`font-bold ${hp.current === 0 && hp.max > 0 ? 'text-danger' : ''}`}>
          {hp.current}
        </span>
        <span
          className={`font-normal text-ink-muted ${inStrip ? 'hidden @min-[19rem]:inline' : ''}`}
        >
          / {hp.max}
        </span>
        {hp.temp > 0 && (
          <span className={`font-bold text-ward ${inStrip ? 'hidden @min-[15rem]:inline' : ''}`}>
            +{hp.temp}
          </span>
        )}
      </span>
    </button>
  );
}

/** The window's width over the page's own rem: 640 / 16 at the default text size. */
function remsWide(): number {
  return window.innerWidth / Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
}

function onResize(changed: () => void): () => void {
  window.addEventListener('resize', changed);
  return () => window.removeEventListener('resize', changed);
}

/**
 * Whether the HP button goes in the header rather than the strip: from `sm`,
 * and only while the window is 40rem wide in the page's own text size too. At
 * 200% text that is 1280px: at 640 and 800px the button wrapped the header's
 * buttons onto a line of their own, and the button must never change the
 * header's height (the Play tab's first column and the button's own watch
 * both read it). Measured where the window is read, so a text size set after
 * load counts by the time the button shows.
 */
function useHpInHeader(): boolean {
  const sm = useMediaQuery('(min-width: 40rem)');
  // NaN where nothing is laid out (jsdom): then `sm` alone decides.
  const narrow = useSyncExternalStore(onResize, () => remsWide() < 40);
  return sm && !narrow;
}

/** A click a link should take as it would without script: new tab, window, download. */
function modifiedClick(event: MouseEvent): boolean {
  return event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
}

/** The warning when the same character is open in another tab, shown and said. */
export const OPEN_ELSEWHERE_TEXT =
  'This character is open in another tab. If both change it, you will be asked which version to keep.';

/**
 * The header's save state as an icon and a word, or null before the first
 * save. A failure is in `danger` with CloudAlert, the one state that needs the
 * person. Not CircleAlert, which the app shell's banners use: an icon imported
 * both here and by the entry had Vite's bundler fold the data registry chunk
 * into the entry (+150 KB, DS-001), as sharing the tab marker did (see TabPill).
 */
function saveIndicator(
  status: CharacterSheetState['saveStatus'],
): { icon: ReactNode; word: string; failed: boolean } | null {
  switch (status) {
    case 'pending':
      return { icon: <Cloud size={14} aria-hidden="true" />, word: 'Unsaved', failed: false };
    case 'saving':
      return {
        icon: <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />,
        word: 'Saving',
        failed: false,
      };
    case 'saved':
      return { icon: <CloudCheck size={14} aria-hidden="true" />, word: 'Saved', failed: false };
    case 'error':
      return {
        icon: <CloudAlert size={14} aria-hidden="true" />,
        word: 'Save failed',
        failed: true,
      };
    case 'conflict':
      return { icon: <CloudAlert size={14} aria-hidden="true" />, word: 'Not saved', failed: true };
    default:
      return null;
  }
}

/**
 * The pill behind a tab's icon, filled `surface-raised` for the open tab
 * (DS-001). With the label's bold weight it marks the open tab by more than
 * colour alone (A11Y-002). Decorative: NavLink reports the page through
 * `aria-current`. On the side rail the whole row takes the fill instead.
 * AppNav draws the same one. Sharing a module between the two pulled the data
 * registry chunk into the entry bundle (+140 KB), so each keeps its own copy.
 */
function TabPill({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <span
      {...(active ? { 'data-indicator': '' } : {})}
      className={`flex h-[30px] w-[56px] items-center justify-center rounded-pill transition-colors duration-200 ease-out lg:size-auto lg:bg-transparent ${active ? 'bg-surface-raised' : ''}`}
    >
      {children}
    </span>
  );
}

export function Component() {
  const { id } = useParams();
  return (
    <CharacterView id={id}>
      <Sheet id={id} />
    </CharacterView>
  );
}

/**
 * This character's view of the game data around everything the sheet draws
 * (ADR-002, D3): the header, every tab, the pickers and the info sheets read
 * the versions its own collection switches pick. Keyed by what the switches
 * say, since each edit clones the doc, and only once the route's character
 * has loaded, as `useCharacterSheet` reads it, so no other character's view
 * shows for a frame.
 */
function CharacterView({ id, children }: { id: string | undefined; children: ReactNode }) {
  const doc = useCharacterSession((s) =>
    id !== undefined && s.requestedId === id && s.loadStatus === 'ready' && s.doc?.id === id
      ? s.doc
      : null,
  );
  const switches = doc === null ? undefined : JSON.stringify(doc.sourceSwitches ?? {});
  const character = useMemo(
    () =>
      id === undefined || switches === undefined
        ? undefined
        : { id, sourceSwitches: JSON.parse(switches) },
    [id, switches],
  );
  return <RegistryViewProvider value={character}>{children}</RegistryViewProvider>;
}

function Sheet({ id }: { id: string | undefined }) {
  // Published for a tab's own sticky bar to sit under, and for the scroll
  // padding that keeps a focused control out from behind the header.
  const header = useStickyHeight('--sheet-header-h');
  const state = useCharacterSheet(id);
  // The roll toast spends the dice it offers through this (Bardic Inspiration).
  useRollOfferSpending(state.doc, state.sheet, state.update);
  const openElsewhere = useOpenElsewhere(id);
  // Said through the announcer when it starts (A11Y-002): the banner mounts
  // with its text, and a status region that does that is heard unreliably.
  useEffect(() => {
    if (openElsewhere) announce(OPEN_ELSEWHERE_TEXT, { key: 'open-elsewhere' });
  }, [openElsewhere]);
  const location = useLocation();
  const navigate = useNavigate();
  const tab = sheetTab(useResolvedPath('.').pathname, location.pathname);
  const rollsHere = tabRolls(tab);
  const onBuild = tab === BUILD;
  // Back on Build returns to the tab Build was opened from, a step back
  // through history (or to that tab, on a first entry). Build reached any
  // other way (a link from outside, a new blank character) goes up to the
  // roster, as every tab does.
  const from = onBuild ? buildFrom(location.state) : undefined;
  const back = useBack(from?.to ?? '/');
  const menuButton = useRef<HTMLButtonElement>(null);
  const showSaves = useShowSaves();
  const reorderMode = useReorderMode();
  const [historyOpen, setHistoryOpen] = useState(false);
  // The HP card's numbers, while Play is open and the card is out of view:
  // the HP button in the header where it has room, at the strip's start if not.
  const wide = useHpInHeader();
  const hp = useHpGlance((s) => s.hp);
  const hpOffscreen = useHpGlance((s) => s.offscreen);
  const openHp = useHpGlance((s) => s.open);
  const [hpHeld, setHpHeld] = useState(false);
  // The layout owns the title for every tab (see usePageTitle): the tabs are
  // its children, and their effects would run first and lose to it anyway.
  usePageTitle(
    ...(state.loadStatus === 'loading' || state.loadStatus === 'idle'
      ? ['Loading character']
      : state.loadStatus === 'error'
        ? ['Could not load character']
        : state.missing
          ? ['Character not found']
          : [tabTitle(tab), state.doc?.name.trim() || 'Unnamed character']),
  );

  if (state.loadStatus === 'loading' || state.loadStatus === 'idle') {
    return (
      <main className="flex flex-1 items-center gap-2 p-4 text-body text-ink-muted" role="status">
        <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
        Loading character…
      </main>
    );
  }

  if (state.loadStatus === 'error') {
    return (
      <main className="flex flex-1 flex-col gap-3 p-4" role="alert">
        <p className="text-body text-danger">Could not load this character: {state.error}</p>
        <div className="flex items-center gap-3">
          <Button variant="brand" onClick={state.retryLoad}>
            Retry
          </Button>
          <Link to="/" className="tap px-2 text-body-strong text-ink-muted hover:text-ink">
            Back to characters
          </Link>
        </div>
      </main>
    );
  }

  if (state.missing) {
    return (
      <main className="flex flex-1 flex-col gap-3 p-4">
        <p className="text-body text-ink-muted">Character not found.</p>
        <Link to="/" className="tap self-start text-body-strong text-brand">
          Back to characters
        </Link>
      </main>
    );
  }

  // Built on content the free rules leave out: the notice alone, with nothing
  // that could change the character (see `LockedSheet`).
  const lockedDoc = state.doc;
  if (lockedDoc !== null && state.locked !== undefined && state.locked.length > 0) {
    return (
      <LockedSheet
        name={lockedDoc.name}
        names={state.locked}
        onExport={() => {
          exportCharacter(lockedDoc).catch((err) => notifyFailure('Export', err));
        }}
      />
    );
  }

  const doc = state.doc;
  const pending = state.sheet?.pending.length ?? 0;
  // Species as a player says it ("High Elf"), class and level.
  const who = [raceDisplayName(doc?.race, doc?.subrace), state.sheet?.classLabel]
    .filter(Boolean)
    .join(' ');
  const saveState = saveIndicator(state.saveStatus);
  const hpButton =
    tab === '' && hp !== null && openHp !== null && (hpOffscreen || hpHeld) ? (
      <HpButton hp={hp} open={openHp} inStrip={!wide} onHeld={setHpHeld} />
    ) : undefined;

  const menu = [
    { label: 'History', icon: History, dialog: true, onSelect: () => setHistoryOpen(true) },
    {
      label: 'Duplicate',
      icon: Copy,
      onSelect: async () => {
        if (doc === null) return;
        try {
          const copy = await duplicateCharacter(doc);
          notify({ title: `Duplicated as ${copy.name}`, tone: 'good' });
          await navigate(`/c/${copy.id}`);
        } catch (err) {
          notifyFailure('Duplicate', err);
        }
      },
    },
    {
      label: 'Print',
      icon: Printer,
      onSelect: () => {
        window.print();
      },
    },
    {
      label: 'Export',
      icon: Download,
      // The character as it is on screen, an edit still waiting to save included.
      onSelect: () => {
        if (doc !== null) exportCharacter(doc).catch((err) => notifyFailure('Export', err));
      },
    },
    // On Play, set apart below the usual items: settings rather than things
    // done to the character (DS SheetHeader). The saving throws strip is one
    // for every character, as is the strip's own Hide and Stats' "Show on
    // Play". Reorder cards turns on a mode the Play tab ends as it closes,
    // whose Done gives focus back to the menu's button (DS PlaySection). It is
    // offered once the sheet is worked out: before then (data still coming,
    // or a data problem in Play's place) there are no cards to move. The
    // menu closes on either, so the change is said.
    ...(tab === ''
      ? [
          {
            label: 'Saving throws on Play',
            icon: Shield,
            checked: showSaves,
            separatorBefore: true,
            onSelect: () => {
              setShowSaves(!showSaves);
              announce(showSavesSpeech(!showSaves), { key: 'saves-on-play' });
            },
          },
          ...(state.sheet === null
            ? []
            : [
                {
                  label: 'Reorder cards',
                  icon: ArrowUpDown,
                  checked: reorderMode,
                  onSelect: () => {
                    setReorderMode(!reorderMode, menuButton.current);
                    announce(reorderSpeech(!reorderMode), { key: 'play-reorder' });
                  },
                },
              ]),
        ]
      : []),
    // Last on every tab, behind its own separator, so no routine item sits
    // under the one that destroys (DS SheetHeader).
    {
      label: 'Delete',
      icon: Trash2,
      danger: true,
      dialog: true,
      separatorBefore: true,
      onSelect: async () => {
        if (doc === null || !(await confirmDeleteCharacter(doc.name))) return;
        // Off the sheet first, so it never draws the character going away
        // under the person. A failed delete is reported over the roster,
        // where the character is still listed.
        await navigate('/', { replace: true });
        await deleteCharacter(doc.id).catch((err) => notifyFailure('Delete', err));
      },
    },
  ];

  return (
    <div className="flex flex-1 flex-col">
      <header
        ref={header}
        // On a short screen it scrolls away instead of sticking (app.css).
        data-sheet-header=""
        // Opaque `bg` (DS-001): content scrolling under a translucent wash
        // showed through behind the name. It wraps at a large text size: the
        // name keeps 6rem, and Edit and the menu go under it as a pair before
        // they squeeze it out of sight. A `line` hairline under it, as over
        // the tab bar, so a card scrolling under it is cut at an edge rather
        // than in the middle of its own paper (light most of all). From `lg`
        // the hairline is a border image outset to the screen's edges, as a
        // banner's fill is (see Banner): the page is centred, and the line
        // stopped short of the right edge on a wide screen.
        className="sticky top-0 z-20 flex min-h-header flex-wrap items-center gap-1 border-line border-b bg-bg py-1 pr-1 pl-1 lg:pl-40 lg:[border-image:conic-gradient(var(--cg-line)_0_0)_0_0_1_0/0_0_var(--cg-border)_0/0_100vmax]"
      >
        <Link
          to={from?.to ?? '/'}
          aria-label={from === undefined ? 'Back to characters' : `Back to ${from.label}`}
          onClick={(event) => {
            if (from === undefined || modifiedClick(event)) return;
            event.preventDefault();
            back();
          }}
          className="tap shrink-0 rounded-control text-ink-muted hover:bg-surface-raised hover:text-ink"
        >
          <ArrowLeft size={20} />
        </Link>
        {typeof doc?.avatar === 'string' && doc.avatar.startsWith('data:image/') && (
          <img
            src={doc.avatar}
            alt=""
            aria-hidden="true"
            className="size-8 shrink-0 rounded-full object-cover ring ring-line"
          />
        )}
        <div className="min-w-24 flex-1 px-1">
          {/* Focusable, so resolving a save conflict (SaveConflictBanner) can
              land here once the banner and its buttons go away. */}
          <h1
            id="sheet-title"
            tabIndex={-1}
            className="truncate font-display text-title-sheet outline-none"
          >
            {doc?.name ?? '…'}
          </h1>
          <p className="flex min-w-0 items-center gap-1 text-caption text-ink-muted">
            {who !== '' && <span className="truncate">{who}</span>}
            {who !== '' && saveState !== null && (
              <span aria-hidden="true" className="print-hidden">
                ·
              </span>
            )}
            {/* Visual only (A11Y-002). As a live region it said "Unsaved,
                Saving, Saved" for every HP tap. A failure or a refused save
                is announced by the app shell's banners, and the recovery after
                one by the announcer. Never truncated: the class line gives
                way to it. Always there, empty and out of the layout while
                nothing has been saved yet, so what waits on it finds it. */}
            <span
              data-save-indicator=""
              className={`flex shrink-0 items-center gap-1 empty:hidden ${
                saveState?.failed === true ? 'font-semibold text-danger' : ''
              }`}
            >
              {saveState?.icon}
              {saveState?.word}
            </span>
          </p>
        </div>
        {/* Dice tray, Build's Edit, and the overflow menu. The dice trigger sits
            in the sticky header on every play/reference tab rather than floating
            in the bottom-right corner over row actions. Edit's count keeps
            unmade choices in sight wherever the player is ("Edit 2"). On Build
            Edit is the current page, and passes Build's own state on: a link to
            the page it is on replaces that history entry. */}
        <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-1">
          {wide && hpButton}
          {rollsHere && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Dice tray"
              aria-haspopup="dialog"
              title="Dice tray"
              onClick={(event) => diceTrayStore.getState().show('roll', event.currentTarget)}
            >
              <D20Icon size={20} />
            </Button>
          )}
          <NavLink
            to={BUILD}
            state={onBuild ? location.state : ({ sheetFrom: tab } satisfies BuildFrom)}
            aria-label={editLabel(pending)}
            className={({ isActive }) =>
              `${buttonClass({ variant: 'outline', size: 'sm' })} ${isActive ? 'bg-surface-raised' : ''}`
            }
          >
            <Pencil size={16} aria-hidden="true" />
            {/* Below 640px the Pencil and the count stand alone, so a long
                name and class line keep their room; the link's name still
                says Edit. */}
            <span className="hidden sm:inline">Edit</span>
            {pending > 0 && <ButtonCount>{pending}</ButtonCount>}
          </NavLink>
          <SheetMenu
            label="More: history, duplicate, print, export, delete"
            items={menu}
            buttonRef={menuButton}
          />
        </div>
        {/* Its own row, inside the header so it sticks with it and counts in
            the height the header publishes. Not on Build, which edits the
            character rather than plays it. */}
        {doc !== null && !onBuild && (
          <ConditionStrip
            doc={doc}
            sheet={state.sheet}
            update={state.update}
            tab={tab}
            leading={wide ? undefined : hpButton}
          />
        )}
        {id !== undefined && (
          <HistoryDrawer
            charId={id}
            open={historyOpen}
            onOpenChange={setHistoryOpen}
            returnFocus={menuButton}
          />
        )}
      </header>
      {openElsewhere && (
        <div className="print-hidden">
          <Banner tone="neutral" icon={Info}>
            {OPEN_ELSEWHERE_TEXT}
          </Banner>
        </div>
      )}
      {/* Boxed as the app nav is (see AppNav). Before `main` in the page,
          though drawn at the bottom (or as the rail from `lg`): Tab and a
          screen reader reach the tabs straight after the header, rather than
          after every control on the tab (66 presses on a level 1 Play tab).
          As the rail it is drawn over the header, whose `bg` spans the
          centred page and otherwise cut a notch out of the rail's right edge
          (1280px wide: 16px of it, down to the header's foot). */}
      <nav
        aria-label="Character sheet"
        className="fixed inset-x-0 bottom-0 z-10 lg:z-30 box-content flex h-tabbar border-line border-t bg-surface px-1 pb-[env(safe-area-inset-bottom)] lg:inset-y-0 lg:box-border lg:right-auto lg:h-auto lg:w-36 lg:flex-col lg:gap-1 lg:border-t-0 lg:border-r lg:px-2 lg:pt-4 lg:pb-0"
      >
        {tabs.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={label}
            to={to}
            end={end}
            className={({ isActive }) =>
              `flex min-w-0 flex-1 flex-col items-center gap-[3px] pt-[6px] text-tab lg:min-h-tap lg:flex-none lg:flex-row lg:gap-2.5 lg:rounded-control lg:px-3 lg:text-label ${
                isActive
                  ? 'font-bold text-ink lg:bg-surface-raised'
                  : 'text-ink-muted hover:text-ink'
              }`
            }
          >
            {({ isActive }) => (
              <>
                {/* The current tab is marked by weight and a pill, not by
                    colour alone (A11Y-002); NavLink sets aria-current. */}
                <TabPill active={isActive}>
                  <Icon size={20} aria-hidden className="lg:size-4.5" />
                </TabPill>
                {label}
              </>
            )}
          </NavLink>
        ))}
      </nav>
      <main className="flex-1 px-4 pt-1 pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-4 lg:pl-40">
        {state.sheet === null && state.data.status === 'error' ? (
          // Every tab is derived from the game data, so none of them can draw
          // without it; the header above still names the character, which is
          // safe on the device either way.
          <GameDataProblem
            error={state.data.error}
            onRetry={state.data.retry}
            note="Your character is saved on this device."
          />
        ) : (
          <>
            {state.data.equipment !== undefined && (
              <div className="mb-3">
                <PackProblem
                  packs={state.data.equipment}
                  what="equipped items"
                  message="Some equipped items aren't downloaded, so AC and attacks leave them out."
                />
              </div>
            )}
            <Outlet context={state} />
          </>
        )}
      </main>
      {/* On every page of the sheet, so both the header's dice button and a tap
          on the roll toast can open it without a floating corner button covering
          content. */}
      <DiceTray />
    </div>
  );
}
