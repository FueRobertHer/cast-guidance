import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { useRegistry } from '@/data5e/hooks';
import {
  characterSourceList,
  isPolicyNarrowed,
  SOURCE_PRESETS,
  type SourcePolicy,
} from '@/data5e/sourceFilter';
import {
  characterSourceSwitches,
  SOURCE_GROUP_LABELS,
  SOURCE_GROUPS,
  type SourceGroup,
  sourceAbbreviation,
  sourceGroup,
  sourceName,
} from '@/data5e/sourceNames';
import { homebrewRepo } from '@/db/homebrewRepo';
import type { CharacterDoc, DerivedSheet } from '@/engine/types';
import type { DocUpdater } from '@/stores/characterSession';
import { useDataStatus } from '@/stores/dataStatus';
import { useSourcePolicy } from '@/stores/sourcePolicy';
import { Button, buttonClass } from '@/ui/Button';
import { Chip } from '@/ui/Chip';
import { outOfPolicyPicks } from './sourceCues';

const sorted = (list: Iterable<string>) => [...list].sort();

/** A character's switches as its pickers read them: off wins, codes compared exactly. */
interface Switches {
  on: readonly string[];
  off: readonly string[];
}

/** How a switch under Content sets a book, over the list: `undefined` when none names it. */
function switchOf(switches: Switches, source: string): 'on' | 'off' | undefined {
  if (switches.off.includes(source)) return 'off';
  return switches.on.includes(source) ? 'on' : undefined;
}

/** The core Player's Handbook source code for a character's rules version. */
export function coreBookFor(version: CharacterDoc['rulesVersion']): 'PHB' | 'XPHB' {
  return version === '2024' ? 'XPHB' : 'PHB';
}

/**
 * Whether a character's own sources hide the core Player's Handbook for its
 * rules version, and what hides it: `'switch'` (turned off under Content) or
 * `'list'` (a non-empty `allowedSources` without it). `null` when allowed.
 */
export function coreBookExclusion(
  allowedSources: unknown,
  sourceSwitches: unknown,
  version: CharacterDoc['rulesVersion'],
): 'list' | 'switch' | null {
  const core = coreBookFor(version);
  const list = characterSourceList(allowedSources);
  const switches = characterSourceSwitches(sourceSwitches);
  if (switches.off.includes(core)) return 'switch';
  if (switches.on.includes(core)) return null;
  return list.length > 0 && !list.includes(core) ? 'list' : null;
}

/**
 * The section's summary, from the list and the switches together (E2): a
 * character with switches and no list is not "No restriction".
 */
export function sourcesSummary(list: readonly string[], switches: Switches): string {
  const n = new Set([...switches.off, ...switches.on]).size;
  const listed = `${list.length} book${list.length === 1 ? '' : 's'}`;
  if (n === 0) return list.length === 0 ? 'No restriction' : listed;
  const switched = `${n} switched under Content`;
  return list.length === 0 ? `No list, ${switched}` : `${listed}, ${switched}`;
}
const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((s, i) => s === b[i]);

/**
 * The presets as a character list. "Everything" is no restriction here, which
 * is the empty list rather than a list of every book: a table that allows
 * everything should keep allowing books that arrive later.
 */
const PRESETS: ReadonlyArray<{ id: string; label: string; sources: () => string[] }> =
  SOURCE_PRESETS.map((p) => ({
    id: p.id,
    label: p.id === 'all' ? 'No restriction' : p.label,
    sources: () => {
      const policy = p.policy();
      return policy.mode === 'only' ? sorted(policy.sources) : [];
    },
  }));

/**
 * The device settings as a character list. "All except" becomes every book on
 * this device minus the exceptions; a device that hides nothing becomes no
 * restriction, for the same reason as the "Everything" preset.
 *
 * `undefined` when the device shows nothing at all: as a character list that
 * would be empty, which means the opposite, no restriction.
 */
export function fromDevice(
  device: SourcePolicy,
  onDevice: readonly string[],
): string[] | undefined {
  if (!isPolicyNarrowed(device)) return [];
  const list =
    device.mode === 'only'
      ? sorted(device.sources)
      : sorted(onDevice.filter((s) => !device.except.includes(s)));
  return list.length > 0 ? list : undefined;
}

export function CharacterSourcesBody({
  doc,
  sheet,
  update,
  showChecklist = true,
}: {
  doc: CharacterDoc;
  sheet: DerivedSheet | null;
  update: DocUpdater;
  showChecklist?: boolean;
}) {
  const list = useMemo(() => sorted(characterSourceList(doc.allowedSources)), [doc.allowedSources]);
  // Read as the pickers read them: the reader lets off win.
  const switches = useMemo(() => characterSourceSwitches(doc.sourceSwitches), [doc.sourceSwitches]);
  const hasSwitches = switches.on.length > 0 || switches.off.length > 0;
  const outside = useMemo(
    () => (sheet !== null ? outOfPolicyPicks(doc, sheet.resolvedChoices) : []),
    [doc, sheet],
  );
  const write = (next: string[]) => {
    if (sameList(next, list)) return;
    update((d) => {
      d.allowedSources = next;
    });
  };
  const active = PRESETS.find((p) => sameList(p.sources(), list));
  const coreBook = coreBookFor(doc.rulesVersion);
  const coreExcluded = coreBookExclusion(list, switches, doc.rulesVersion);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-caption text-ink-muted">
        The books this character&apos;s table allows. With a list here, this character&apos;s
        pickers show only these books instead of this device&apos;s source settings. Nothing already
        on the character is removed.
        {hasSwitches &&
          ' The switches under Content go over this list: a book switched off there stays off here.'}
      </p>
      {/* Chips with a 44px tap from their transparent border, so the row
          pulls in by that border to line up with the text (as Settings'
          presets do). */}
      <fieldset className="-mx-1.5 flex flex-wrap">
        <legend className="sr-only">Source presets</legend>
        {PRESETS.map((p) => (
          <Chip
            key={p.id}
            tone="outline"
            pressed={active?.id === p.id}
            onClick={() => write(p.sources())}
          >
            {p.label}
          </Chip>
        ))}
      </fieldset>
      {coreExcluded !== null && (
        <div className="flex flex-col gap-2 rounded-control bg-guide-soft p-3 text-caption">
          <p>
            {coreExcluded === 'switch'
              ? `${sourceName(coreBook)} is switched off under Content, so core ${doc.rulesVersion} options are hidden.`
              : `This character uses ${doc.rulesVersion} rules, but ${sourceName(coreBook)} is not in its sources, so core ${doc.rulesVersion} options are hidden.`}
          </p>
          {coreExcluded === 'list' && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => write(sorted([...list, coreBook]))}
              className="-ml-1 self-start"
            >
              Include {sourceName(coreBook)}
            </Button>
          )}
        </div>
      )}
      {list.length > 0 && (
        <p className="text-caption text-ink-muted">
          A list is fixed: books added later and homebrew imported afterwards are not on it until
          you add them.
        </p>
      )}
      {outside.length > 0 && (
        <div className="flex flex-col gap-1 rounded-control p-3 text-caption ring ring-line ring-inset">
          <span className="font-semibold text-ink-muted">
            Already on this character from books outside its sources ({outside.length})
          </span>
          <p>{outside.map((p) => `${p.label} (${sourceName(p.source)})`).join(', ')}.</p>
          <p className="text-ink-muted">
            {hasSwitches
              ? 'These stay. The list only narrows what you pick next; Content says what each switch there changes.'
              : 'These stay. The list only narrows what you pick next.'}
          </p>
        </div>
      )}
      {/* The full checklist only renders while visible: it can run to a couple
          of hundred books, and it needs the registry. */}
      {showChecklist && <SourceChecklist list={list} switches={switches} onChange={write} />}
    </div>
  );
}

/**
 * One character's own book list, on its Build page: the books its table
 * allows. A non-empty list replaces this device's source settings in this
 * character's pickers; it never removes a pick, so anything already on the
 * character from another book is named here and left alone.
 */
export function CharacterSourcesSection({
  doc,
  sheet,
  update,
}: {
  doc: CharacterDoc;
  sheet: DerivedSheet;
  update: DocUpdater;
}) {
  const [open, setOpen] = useState(false);
  const list = useMemo(() => sorted(characterSourceList(doc.allowedSources)), [doc.allowedSources]);
  const switches = useMemo(() => characterSourceSwitches(doc.sourceSwitches), [doc.sourceSwitches]);

  return (
    <details
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
      className="cg-card group scroll-mt-4 rounded-card bg-surface shadow-card ring ring-line ring-inset"
    >
      {/* As the Build page's other sections: the summary wraps under the
          title where both do not fit (large text). */}
      <summary className="flex min-h-tap cursor-pointer flex-wrap items-center justify-between gap-x-2 px-4 py-2.5">
        <span className="text-heading">Sources</span>
        <span className="flex items-center gap-2 text-caption text-ink-muted">
          {sourcesSummary(list, switches)}
          <ChevronDown
            size={16}
            aria-hidden
            className="transition-transform group-open:rotate-180"
          />
        </span>
      </summary>
      <div className="border-line border-t p-4">
        <CharacterSourcesBody doc={doc} sheet={sheet} update={update} showChecklist={open} />
      </div>
    </details>
  );
}

/** Homebrew gets its own heading rather than falling into "everything else". */
type Section = SourceGroup | 'homebrew';

const SECTION_LABELS: Record<Section, string> = { ...SOURCE_GROUP_LABELS, homebrew: 'Homebrew' };
const SECTION_ORDER: readonly Section[] = [...SOURCE_GROUPS, 'homebrew'];

interface Row {
  source: string;
  name: string;
  onDevice: boolean;
  section: Section;
}

function SourceChecklist({
  list,
  switches,
  onChange,
}: {
  list: readonly string[];
  switches: Switches;
  onChange: (next: string[]) => void;
}) {
  const registry = useRegistry();
  const device = useSourcePolicy();
  // The books "here" come from the registry, which only holds packs that have
  // arrived, so a list written out from it mid-download can miss some.
  const downloading = useDataStatus((s) => s.phase !== 'done');
  const brewSources = useLiveQuery(
    async () => new Set((await homebrewRepo.listMetaSafe()).files.flatMap((r) => r.sourceIds)),
    [],
  );
  const lastHintId = useId();
  const switchHintId = useId();
  const onDevice = useMemo(() => sorted(registry?.sourceCounts().keys() ?? []), [registry]);

  const rows: Row[] = useMemo(() => {
    const here = new Set(onDevice);
    return sorted(new Set([...onDevice, ...list]))
      .map((source) => ({
        source,
        name: sourceName(source),
        onDevice: here.has(source),
        section: brewSources?.has(source) === true ? ('homebrew' as const) : sourceGroup(source),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [onDevice, list, brewSources]);

  const restricted = list.length > 0;
  // A switch under Content wins over the list, as in the pickers, so its
  // book is ticked as the switch says and left to the switch.
  const isOn = (source: string) => {
    const by = switchOf(switches, source);
    return by === undefined ? !restricted || list.includes(source) : by === 'on';
  };

  const toggle = (source: string, enabled: boolean) => {
    // From no restriction, unticking one book means "every book here but
    // this one", written out as a list.
    const base = restricted ? list : onDevice;
    const next = new Set(base);
    if (enabled) next.add(source);
    else next.delete(source);
    onChange(sorted(next));
  };

  const fromDeviceList = fromDevice(device, onDevice);
  const missing = rows.filter((r) => !r.onDevice);

  const checkbox = (r: Row) => {
    // Unticking the only book would leave an empty list, which means no
    // restriction at all: the opposite of what the tap asked for.
    const last = restricted && list.length === 1 && list[0] === r.source;
    const by = switchOf(switches, r.source);
    return (
      <label
        key={r.source}
        className="flex min-h-tap items-center gap-2.5 px-3 py-2 text-body hover:bg-surface-raised"
      >
        <input
          type="checkbox"
          checked={isOn(r.source)}
          disabled={last || by !== undefined}
          aria-describedby={by !== undefined ? switchHintId : last ? lastHintId : undefined}
          onChange={(e) => toggle(r.source, e.target.checked)}
          className="size-4 shrink-0 accent-ink"
        />
        <span className={`min-w-0 flex-1 truncate ${isOn(r.source) ? '' : 'text-ink-muted'}`}>
          {r.name}
        </span>
        {by !== undefined && (
          <span className="shrink-0 text-xs text-ink-muted">Switched {by} under Content</span>
        )}
        {!r.onDevice && <span className="shrink-0 text-xs text-ink-muted">Not on this device</span>}
        {/* A homebrew code with no short name to show can run long: cut, as its title is beside it. */}
        <span className="max-w-24 shrink-0 truncate text-ink-muted text-overline uppercase">
          {sourceAbbreviation(r.source)}
        </span>
      </label>
    );
  };

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={() => {
          if (fromDeviceList !== undefined) onChange(fromDeviceList);
        }}
        disabled={fromDeviceList === undefined || sameList(fromDeviceList, list)}
        className={`${buttonClass({ variant: 'outline', size: 'sm' })} -ml-1 self-start`}
      >
        Copy this device&apos;s settings
      </button>
      {downloading && (
        <p className="text-caption text-ink-muted">
          Game data is still downloading. Unticking a book from No restriction, or copying a device
          setting that hides a few books, writes out the books here now, so it can miss some that
          are still on the way. Check the list again once the download finishes.
        </p>
      )}
      {(switches.on.length > 0 || switches.off.length > 0) && (
        <p id={switchHintId} className="text-caption text-ink-muted">
          A book switched on or off under Content follows that switch here. Change it there.
        </p>
      )}
      {restricted && list.length === 1 && (
        <p id={lastHintId} className="text-caption text-ink-muted">
          A list needs at least one book. Choose No restriction to clear it.
        </p>
      )}
      {rows.length === 0 && (
        <p className="text-body text-ink-muted">Waiting for game data to download.</p>
      )}
      {missing.length > 0 && (
        <div className="flex flex-col overflow-hidden rounded-control ring ring-line ring-inset">
          {missing.map(checkbox)}
        </div>
      )}
      {SECTION_ORDER.map((section) => {
        const inGroup = rows.filter((r) => r.onDevice && r.section === section);
        if (inGroup.length === 0) return null;
        const on = inGroup.filter((r) => isOn(r.source)).length;
        return (
          <details
            key={section}
            open={section === 'core' || section === 'homebrew'}
            className="group/books"
          >
            <summary className="flex min-h-tap cursor-pointer list-none items-center gap-2 rounded-control bg-surface-raised px-3 py-2 text-body-strong">
              <ChevronRight
                aria-hidden
                size={14}
                className="shrink-0 text-ink-muted transition-transform group-open/books:rotate-90"
              />
              <span className="min-w-0 flex-1 truncate">{SECTION_LABELS[section]}</span>
              <span className="shrink-0 font-normal text-caption text-ink-muted">
                {on}/{inGroup.length}
              </span>
            </summary>
            <div className="mt-1 flex flex-col">{inGroup.map(checkbox)}</div>
          </details>
        );
      })}
    </div>
  );
}
