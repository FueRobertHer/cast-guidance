import { ChevronRight, Search, Star } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type { Entity } from '@/data5e/copyMod';
import { useRegistry, useTypePacks } from '@/data5e/hooks';
import { filterByRulesVersion } from '@/data5e/rulesVersion';
import {
  applySourcePolicy,
  backToSourcesLabel,
  hiddenSourcesLabel,
  policyAllows,
} from '@/data5e/sourceFilter';
import {
  classListCheck,
  classListedSpellUids,
  classSpellUids,
  classSpellUidsFromEntities,
  type SpellClassLookup,
  subclassListedSpellUids,
  subclassSpellUids,
  subclassSpellUidsFromEntities,
} from '@/data5e/spellLookup';
import { basedOn } from '@/engine/effects/mechanics';
import {
  type CharacterDoc,
  type DerivedSheet,
  type EntityRef,
  refUid,
  type SpellcastingBlock,
  type SpellcastingMode,
} from '@/engine/types';
import { castingTime, SCHOOLS, spellIsRitual, spellRange } from '@/features/library/fmt';
import { signed } from '@/lib/signed';
import { useClassLookup } from '@/lib/useClassLookup';
import { usePickSourcePolicy } from '@/lib/usePickSourcePolicy';
import type { DocUpdater } from '@/stores/characterSession';
import { badgeClass } from '@/ui/Badge';
import { Button } from '@/ui/Button';
import { chipClass } from '@/ui/Chip';
import { askConfirm } from '@/ui/dialogs';
import { OutsideSourcesChip } from '@/ui/OutsideSourcesChip';
import { PackProblem } from '@/ui/PackProblem';
import { SourceBadge } from '@/ui/SourceBadge';
import { fieldClass } from '@/ui/TextField';
import { expandedListMatcher } from './expandedSpells';
import { SpellInfoSheet } from './SpellInfoSheet';
import { isRecommendedStarter, recommendedStarters } from './spellHints';
import {
  applySpellTrim,
  arcanumOverage,
  countPrepared,
  describeTrim,
  isArcanumLevel,
  isEmptyTrim,
  planSpellTrim,
  type SpellLimits,
  spellLimits,
} from './spellTrim';

const nameOf = (e: Entity) => String(e.name ?? '?');
const sourceOf = (e: Entity) => String(e.source ?? '?');
const uidOf = (e: Entity) => `${nameOf(e)}|${sourceOf(e)}`.toLowerCase();

/** Short badge + tooltip describing how the class relates to its spells (GAME-002). */
const MODE_LABEL: Record<SpellcastingMode, string | undefined> = {
  known: 'Known',
  prepared: 'Prepared',
  spellbook: 'Spellbook',
  pact: 'Pact Magic',
  none: undefined,
};
const MODE_HINT: Record<SpellcastingMode, string> = {
  known: 'You know a fixed set of chosen spells.',
  prepared: 'You prepare a changeable subset of the whole class list.',
  spellbook: 'You learn spells into a spellbook, then prepare a subset.',
  pact: 'Pact Magic: known spells cast with pact slots.',
  none: '',
};

function levelLabel(lvl: number): string {
  return lvl === 0 ? 'Cantrips' : `Level ${lvl}`;
}

/** Spell levels as a span: "level 3", "levels 3 to 9". */
function levelSpan(levels: readonly number[]): string {
  const lo = Math.min(...levels);
  const hi = Math.max(...levels);
  return lo === hi ? `level ${lo}` : `levels ${lo} to ${hi}`;
}

/** A count past its limit: allowed, and flagged in the guide's gold (DS-001). */
export const OVER = 'font-semibold text-guide';

/**
 * An offer to show what the source settings hide, or to hide it again: an
 * outlined control in `line-strong`, dashed because it changes the list
 * rather than acting on a spell.
 */
const OFFER =
  'min-h-tap rounded-control border border-line-strong border-dashed px-3 py-2 text-left text-caption text-ink-muted transition-colors duration-120 hover:bg-surface-raised hover:text-ink';

/**
 * Split a caster's known-spell list into cantrip vs leveled counts using a
 * caller-supplied level lookup. Kept pure and independent of the on-screen
 * search filter so the header counts and over-limit cues don't shift while the
 * user is searching. A spell whose level can't be resolved counts as neither.
 * A pact caster's Mystic Arcanum picks (6th level and up) are not spells known
 * in either edition, so they are counted apart, by spell level.
 */
export function classifyKnown(
  known: ReadonlyArray<{ name: string; source: string }>,
  levelOf: (ref: { name: string; source: string }) => number | undefined,
  limits: SpellLimits = {},
): { cantrips: number; leveled: number; arcanum: Record<number, number> } {
  let cantrips = 0;
  let leveled = 0;
  const arcanum: Record<number, number> = {};
  for (const ref of known) {
    const lvl = levelOf(ref);
    if (lvl === 0) cantrips += 1;
    else if (lvl !== undefined && isArcanumLevel(limits, lvl))
      arcanum[lvl] = (arcanum[lvl] ?? 0) + 1;
    else if (lvl !== undefined && lvl > 0) leveled += 1;
  }
  return { cantrips, leveled, arcanum };
}

/**
 * A spell's row facts, so a list of names can be told apart without opening
 * each one: "Evocation · 1 action · 120 feet · Ritual · Concentration". Only
 * what the data has.
 */
export function spellRowFacts(e: Entity): string {
  const school = typeof e.school === 'string' ? (SCHOOLS[e.school] ?? e.school) : undefined;
  // "1 bonus action", "10 minutes": the Library's words, read as a phrase.
  const time = Array.isArray(e.time)
    ? castingTime(e.time)
        .replace(/ bonus$/, ' bonus action')
        .replace(/^(\d+) (minute|hour|round|day)$/, (all, n: string, unit: string) =>
          n === '1' ? all : `${n} ${unit}s`,
        )
    : undefined;
  // "1 mile", not "1 miles"; "Special", as "Self" and "Touch" are.
  const rawRange =
    typeof e.range === 'object' && e.range !== null
      ? spellRange(e.range).replace(/^1 miles$/, '1 mile')
      : undefined;
  const range =
    rawRange !== undefined ? rawRange.charAt(0).toUpperCase() + rawRange.slice(1) : undefined;
  return [
    school,
    time,
    range,
    spellIsRitual(e) ? 'Ritual' : undefined,
    spellNeedsConcentration(e) ? 'Concentration' : undefined,
  ]
    .filter((f) => f !== undefined && f !== '' && f !== '?')
    .join(' · ');
}

/**
 * How many spells a spellbook holds at a class level: the data gives the
 * spells added at each level (the Wizard's 6, then 2 a level), so the book
 * holds their sum. Undefined without that row.
 */
export function spellbookSize(row: unknown, classLevel: number | undefined): number | undefined {
  if (!Array.isArray(row) || classLevel === undefined || classLevel < 1) return undefined;
  return row
    .slice(0, Math.min(classLevel, 20))
    .reduce((sum: number, n) => sum + (typeof n === 'number' ? n : 0), 0);
}

/** Does the spell require concentration (from its `duration` block)? */
export function spellNeedsConcentration(e: Entity | undefined): boolean {
  const d = e?.duration;
  return (
    Array.isArray(d) &&
    d.some((x) => (x as { concentration?: boolean } | null)?.concentration === true)
  );
}

function ClassSpells({
  block,
  lookup,
  waiting,
  complete,
  doc,
  update,
  alwaysPrepared,
  granted = [],
}: {
  block: SpellcastingBlock;
  /** Which spells are on which class's list; null until it has been read. */
  lookup: SpellClassLookup | null;
  /** Whether the list is still on its way, rather than failed and said above. */
  waiting: boolean;
  /** Whether everything the list reads is in, so an empty list is the answer. */
  complete: boolean;
  doc: CharacterDoc;
  update: DocUpdater;
  /** Always-prepared grants a trim may unprepare first (empty with several casting classes). */
  alwaysPrepared: readonly EntityRef[];
  /**
   * Spells the character has already from elsewhere (a species' cantrip, a
   * feat's, a domain's), so a row on this list can say so (review item 3).
   */
  granted?: ReadonlyArray<{ name: string; origin: string; className?: string }>;
}) {
  const registry = useRegistry();
  const [filter, setFilter] = useState('');
  const [showHiddenSources, setShowHiddenSources] = useState(false);
  const [showLocked, setShowLocked] = useState(false);
  const { policy, scope } = usePickSourcePolicy(doc.allowedSources, doc.sourceSwitches);

  const subclassOf = block.fromSubclass?.className;
  const subclassShort = block.fromSubclass?.shortName;
  // A Workshop copy of a class reads its original's lists too: a Warden made
  // from the Fighter casts from the Eldritch Knight's list, as the Fighter does.
  const entryRef = doc.classes.find((c) => refUid(c.ref) === block.classUid)?.ref;
  const classEntity =
    entryRef !== undefined ? registry?.get('class', entryRef.name, entryRef.source) : undefined;
  const copied = classEntity !== undefined ? basedOn(classEntity)?.name : undefined;
  // The optional class features rule adds the spells later books put on a list.
  const variants = doc.optionalClassFeatures === true;
  const classUids = useMemo(() => {
    if (lookup === null) return null;
    const also = (name: string) => (copied !== undefined ? [name, copied] : name);
    return subclassOf !== undefined && subclassShort !== undefined
      ? subclassSpellUids(lookup, also(subclassOf), subclassShort)
      : classSpellUids(lookup, also(block.className), { variants });
  }, [lookup, block.className, subclassOf, subclassShort, copied, variants]);

  // The spell levels this class can learn at its own level. Higher ones wait
  // behind an offer, as hidden books do: allowed, but a choice the player makes.
  const upTo = block.learnable?.upTo;
  const levelClass = subclassOf ?? block.className;
  const classLevel = doc.classes.find((c) => refUid(c.ref) === block.classUid)?.levels;
  // A spellbook's size, for a spellbook caster (review item 3): a count to
  // fill, flagged past it as the other limits are, never enforced.
  const bookMax =
    block.mode === 'spellbook' && subclassOf === undefined
      ? spellbookSize(classEntity?.spellsKnownProgressionFixed, classLevel)
      : undefined;
  // What already has each granted spell, by name: a grant's ref often names
  // no book ("thaumaturgy#c"), and the list may show another printing of it.
  // The first grant names it. A grant of this same class is its own business
  // (a 2024 Ranger's Hunter's Mark, always prepared), not something from
  // elsewhere, so it says nothing here.
  const ownClass = (subclassOf ?? block.className).toLowerCase();
  const grantedBy = new Map<string, string>();
  for (const g of granted) {
    if (g.className?.toLowerCase() === ownClass) continue;
    const key = g.name.toLowerCase();
    if (!grantedBy.has(key)) grantedBy.set(key, g.origin);
  }
  const who = classLevel !== undefined ? `${levelClass} ${classLevel}` : levelClass;
  const isLockedLevel = (lvl: number) => upTo !== undefined && lvl > upTo;
  const firstUnlock = block.learnable?.unlocksAt.find((at) => at !== null) ?? undefined;
  const unlockNote = (lvl: number) => {
    const at = block.learnable?.unlocksAt[lvl - 1];
    return at === null || at === undefined
      ? `No ${levelClass} level opens these`
      : `Unlocks at ${levelClass} ${at}`;
  };

  // Homebrew spells carry classes.fromClassList inline: union them in, with
  // the installed spells a homebrew class lists itself (`classSpells`).
  // A subclass caster's block is named for the subclass, so only a class's own
  // block reads the original's name. A subclass caster also reads the spells
  // whose `fromSubclass` names it, by its full name or its short one, and
  // those its subclass lists itself.
  const homebrewUids = useMemo(() => {
    if (registry === null) return new Set<string>();
    const spells = registry.byType('spell');
    const names =
      copied !== undefined && subclassOf === undefined
        ? [block.className, copied]
        : block.className;
    const own = new Set([
      ...classSpellUidsFromEntities(spells, names),
      ...classListedSpellUids(registry.byType('class'), names),
    ]);
    if (subclassOf === undefined || subclassShort === undefined) return own;
    const also = copied !== undefined ? [subclassOf, copied] : subclassOf;
    const subclassNames = [subclassShort, block.className];
    return new Set([
      ...own,
      ...subclassSpellUidsFromEntities(spells, also, subclassNames),
      ...subclassListedSpellUids(registry.byType('subclass'), also, subclassNames),
    ]);
  }, [registry, block.className, copied, subclassOf, subclassShort]);

  // What an expanded list adds (a patron's, Divine Soul's, a dragonmark's), as
  // a primitive key: the block is rebuilt on every derive.
  const expandedKey = JSON.stringify(block.expanded ?? []);
  const expandedFrom = useMemo(
    () =>
      expandedListMatcher(
        JSON.parse(expandedKey) as SpellcastingBlock['expanded'],
        classListCheck(lookup, registry?.byType('spell') ?? [], registry?.byType('class') ?? [], {
          variants,
        }),
      ),
    [expandedKey, lookup, registry, variants],
  );

  const state = doc.spellcasting[block.classUid] ?? { known: [], prepared: [] };
  const knownUids = new Set(state.known.map((r) => `${r.name}|${r.source}`.toLowerCase()));
  const preparedUids = new Set(state.prepared.map((r) => `${r.name}|${r.source}`.toLowerCase()));

  /**
   * Spells already on the sheet, as a primitive so it can be a memo dependency.
   * The character store `structuredClone`s the doc on every write, so depending
   * on `doc.spellcasting` itself would rebuild the whole spell list on an HP
   * tick or a condition toggle. Only these uids actually affect the result.
   */
  const onSheetKey = [...knownUids, ...preparedUids].sort().join(',');

  const { byLevel, sourceHiddenCount, lockedHidden } = useMemo(() => {
    const empty = {
      byLevel: new Map<number, Entity[]>(),
      sourceHiddenCount: 0,
      lockedHidden: { count: 0, levels: [] as number[] },
    };
    if (registry === null || classUids === null) return empty;
    // Hidden sources and the other edition's printings drop out of the list to
    // learn from, but a spell this character already knows or prepares stays
    // put, or the sheet would show a count it can't account for and offer no
    // way to unlearn it (a 2014 pick after a switch to 2024, say).
    const onSheet = new Set(onSheetKey === '' ? [] : onSheetKey.split(','));
    const isOnSheet = (s: Entity) => onSheet.has(uidOf(s));
    const spells = filterByRulesVersion([...registry.byType('spell')], doc.rulesVersion, {
      keep: isOnSheet,
    }).filter(
      (s) =>
        isOnSheet(s) ||
        classUids.has(uidOf(s)) ||
        homebrewUids.has(uidOf(s)) ||
        expandedFrom(s) !== undefined,
    );
    const allowed = showHiddenSources
      ? spells
      : applySourcePolicy(spells, policy, sourceOf, isOnSheet);
    const f = filter.trim().toLowerCase();
    const matchesText = (s: Entity) => f === '' || nameOf(s).toLowerCase().includes(f);
    const levelOfSpell = (s: Entity) => (typeof s.level === 'number' ? s.level : 0);
    // A spell above the class's level waits behind its own offer, unless it is
    // on the sheet already or searched for: a typed name is a choice made.
    const capped = !showLocked && f === '' && upTo !== undefined;
    const heldBack = (s: Entity) => capped && levelOfSpell(s) > (upTo ?? 0) && !isOnSheet(s);
    // Counted after the text filter, and without what the level cap holds
    // back, so the offer never promises spells that revealing hidden books
    // would not produce.
    const sourceHiddenCount = showHiddenSources
      ? 0
      : spells.filter(
          (s) =>
            matchesText(s) && !policyAllows(policy, sourceOf(s)) && !isOnSheet(s) && !heldBack(s),
        ).length;
    const held = allowed.filter(heldBack);
    const lockedHidden = {
      count: held.length,
      levels: [...new Set(held.map(levelOfSpell))].sort((a, b) => a - b),
    };
    const map = new Map<number, Entity[]>();
    for (const s of allowed.filter((s) => matchesText(s) && !heldBack(s))) {
      const lvl = levelOfSpell(s);
      const list = map.get(lvl) ?? [];
      list.push(s);
      map.set(lvl, list);
    }
    for (const list of map.values()) list.sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
    return { byLevel: map, sourceHiddenCount, lockedHidden };
  }, [
    registry,
    classUids,
    homebrewUids,
    expandedFrom,
    doc.rulesVersion,
    onSheetKey,
    policy,
    showHiddenSources,
    showLocked,
    upTo,
    filter,
  ]);
  const anyLockedShown = [...byLevel.keys()].some(isLockedLevel);

  const toggle = (spell: Entity, list: 'known' | 'prepared') => {
    update((d) => {
      const sc = d.spellcasting[block.classUid] ?? { known: [], prepared: [] };
      d.spellcasting[block.classUid] = sc;
      const ref = { name: nameOf(spell), source: sourceOf(spell) };
      const uid = uidOf(spell);
      const idx = sc[list].findIndex((r) => `${r.name}|${r.source}`.toLowerCase() === uid);
      if (idx >= 0) {
        sc[list].splice(idx, 1);
        if (list === 'known') {
          // unknowing also unprepares
          const pIdx = sc.prepared.findIndex((r) => `${r.name}|${r.source}`.toLowerCase() === uid);
          if (pIdx >= 0) sc.prepared.splice(pIdx, 1);
        }
      } else {
        sc[list].push(ref);
        if (list === 'prepared') {
          const kIdx = sc.known.findIndex((r) => `${r.name}|${r.source}`.toLowerCase() === uid);
          if (kIdx < 0) sc.known.push(ref);
        }
      }
    });
  };

  // Classify known spells by their real level via the registry (NOT the
  // search-filtered `byLevel`, which would shrink the counts mid-search and
  // fire a spurious over-limit cue).
  const levelOf = (ref: EntityRef) => {
    const e = registry?.get('spell', ref.name, ref.source);
    return typeof e?.level === 'number' ? e.level : undefined;
  };
  // Over-limit is allowed (house rules, features that add preparations) — flag
  // it, never block it (GAME-002/007 / guidance-not-gatekeeping).
  const limits = spellLimits(block);
  const {
    cantrips: cantripsKnown,
    leveled: knownLeveled,
    arcanum: arcanumKnown,
  } = classifyKnown(state.known, levelOf, limits);
  const preparedCount = countPrepared(state.prepared, limits, levelOf);
  const prepMax = limits.prepared;
  const cantripMax = limits.cantrips;
  const knownMax = limits.known;
  const overPrepared = prepMax !== undefined && preparedCount > prepMax;
  const overCantrips = cantripMax !== undefined && cantripsKnown > cantripMax;
  const overKnown = knownMax !== undefined && knownLeveled > knownMax;
  const overArcanum = arcanumOverage(arcanumKnown, limits);
  const over = overPrepared || overCantrips || overKnown || overArcanum > 0;

  const heading = useRef<HTMLHeadingElement>(null);
  const levelsOffer = useRef<HTMLButtonElement>(null);
  const toggleLocked = () => {
    setShowLocked((v) => !v);
    // Hidden again with every spell there on the sheet, nothing is held back
    // and the control goes. Land on this class's heading, not the page.
    requestAnimationFrame(() => {
      if (levelsOffer.current === null) heading.current?.focus({ preventScroll: true });
    });
  };
  // Offered, never done for the player: the confirm lists exactly what goes,
  // and only this class's entry changes.
  const trim = async () => {
    const plan = planSpellTrim({ state, limits, levelOf, alwaysPrepared });
    if (isEmptyTrim(plan)) return;
    const ok = await askConfirm({
      title: `Trim ${block.className} spells to your limits?`,
      detail: `${describeTrim(plan, block.mode).join('. ')}. ${
        plan.unprepareRedundant.length > 0
          ? 'Otherwise the most recently added go first.'
          : 'The most recently added go first.'
      } Over-limit is allowed, so this is optional.`,
      confirmLabel: 'Trim',
    });
    if (!ok) return;
    update((d) => {
      const sc = d.spellcasting[block.classUid];
      if (sc !== undefined) applySpellTrim(sc, plan);
    }, `Trimmed ${block.className} spells to limit`);
    // The button goes away with the overage, so the dialog cannot hand focus
    // back to it. Land on this class's heading rather than the top of the page.
    requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
  };

  return (
    <section className="flex flex-col gap-2">
      <header className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 px-1">
        <h2
          ref={heading}
          tabIndex={-1}
          className="flex items-baseline gap-2 font-display text-title-card"
        >
          {block.className} spells
          {MODE_LABEL[block.mode] !== undefined && (
            <span className={`self-center font-sans ${badgeClass()}`} title={MODE_HINT[block.mode]}>
              {MODE_LABEL[block.mode]}
            </span>
          )}
        </h2>
        <span className="text-caption text-ink-muted tabular-nums">
          Save DC {block.saveDc.value} · Attack {signed(block.attackMod.value)}
          {cantripMax !== undefined && (
            <>
              {' · cantrips '}
              <span className={overCantrips ? OVER : undefined}>
                {cantripsKnown}/{cantripMax}
              </span>
            </>
          )}
          {prepMax !== undefined && (
            <>
              {' · prepared '}
              <span className={overPrepared ? OVER : undefined}>
                {preparedCount}/{prepMax}
              </span>
            </>
          )}
          {bookMax !== undefined && (
            <>
              {/* Not flagged past its size: a wizard copies found spells in,
                  so a fuller book is ordinary play. */}
              {` · spellbook ${knownLeveled}/${bookMax}`}
            </>
          )}
          {knownMax !== undefined && (
            <>
              {' · known '}
              <span className={overKnown ? OVER : undefined}>
                {knownLeveled}/{knownMax}
              </span>
            </>
          )}
        </span>
      </header>
      {over && (
        <p role="status" className="rounded-control bg-guide-soft px-3 py-2 text-caption text-ink">
          {overPrepared ? `${preparedCount - (prepMax ?? 0)} over your prepared limit. ` : ''}
          {overCantrips ? `${cantripsKnown - (cantripMax ?? 0)} over your cantrip limit. ` : ''}
          {overKnown ? `${knownLeveled - (knownMax ?? 0)} over your spells-known limit. ` : ''}
          {overArcanum > 0
            ? `${overArcanum} over your Mystic Arcanum, one spell per spell level. `
            : ''}
          That&rsquo;s allowed: the extra picks are kept.
        </p>
      )}
      {/* A sibling of the cue, not inside it, so the live region doesn't read the button. */}
      {over && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            void trim();
          }}
          aria-label={`Trim to limit, ${block.className} spells`}
          className="self-start"
        >
          Trim to limit…
        </Button>
      )}
      {(() => {
        const rec = recommendedStarters(block.className);
        if (rec === undefined) return null;
        // Only suggest what the list below actually offers: a starter pick from
        // a book the player has hidden would be advice they cannot take.
        const visible = new Set([...byLevel.values()].flat().map((s) => nameOf(s).toLowerCase()));
        const picks = [...rec.cantrips, ...rec.level1].filter((p) => visible.has(p.toLowerCase()));
        if (picks.length === 0) return null;
        // The guide's voice (DS-001): `guide-soft`, a Star where the ★ was.
        return (
          <p className="rounded-control bg-guide-soft px-3 py-2 text-caption text-ink">
            <span className="font-semibold text-guide">
              <Star size={14} aria-hidden="true" className="mr-1 inline align-[-2px]" />
              New to {block.className}?
            </span>{' '}
            Solid first picks: {picks.join(', ')}.
          </p>
        );
      })()}
      <div className="relative">
        <Search
          size={20}
          aria-hidden="true"
          className="pointer-events-none absolute top-3.5 left-3.5 text-ink-muted"
        />
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          aria-label={`Search ${block.className} spell list`}
          placeholder={`Search ${block.className} spell list…`}
          className={`${fieldClass} pl-10.5`}
        />
      </div>
      {classUids === null && waiting && (
        <p className="px-1 text-body text-ink-muted">Loading spell list…</p>
      )}
      {/* Said, not left as a bare heading: a homebrew class with no list, or a
          search or sources that leave nothing (the offer below then says how
          many are hidden). */}
      {complete && classUids !== null && byLevel.size === 0 && (
        <p className="px-1 text-body text-ink-muted">
          {upTo === 0 && firstUnlock !== undefined && lockedHidden.count > 0
            ? `${block.className} spells start at ${levelClass} ${firstUnlock}.`
            : lockedHidden.count > 0 && sourceHiddenCount === 0
              ? `No ${block.className} spells ${who} can learn yet.`
              : filter.trim() === ''
                ? `No spells on the ${block.className} list to show.`
                : `No ${block.className} spells match “${filter.trim()}”.`}
        </p>
      )}
      {sourceHiddenCount > 0 && (
        <button type="button" onClick={() => setShowHiddenSources(true)} className={OFFER}>
          {hiddenSourcesLabel(
            sourceHiddenCount,
            scope,
            sourceHiddenCount === 1 ? 'spell' : 'spells',
          )}
        </button>
      )}
      {showHiddenSources && (
        <button type="button" onClick={() => setShowHiddenSources(false)} className={OFFER}>
          {backToSourcesLabel(scope)}
        </button>
      )}
      {[...byLevel.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([lvl, spells]) => {
          const knownAtLevel = spells.filter((s) => knownUids.has(uidOf(s)));
          const open = filter !== '' || knownAtLevel.length > 0;
          const locked = isLockedLevel(lvl);
          // Held back, a locked level shows only what is on the sheet, so a
          // count of what it offers would undercount it.
          const partial = locked && !showLocked && filter.trim() === '';
          // An arcanum level the class has holds one pick, so it shows that
          // count against its one in place of a count of what is known.
          const arcanum =
            limits.arcanum?.includes(lvl) === true ? (arcanumKnown[lvl] ?? 0) : undefined;
          const caption = [
            locked ? unlockNote(lvl) : undefined,
            arcanum === undefined && knownAtLevel.length > 0
              ? `${knownAtLevel.length} known`
              : undefined,
            partial ? undefined : `${spells.length} available`,
          ].filter((p) => p !== undefined);
          return (
            <details
              key={lvl}
              open={open}
              className="cg-card group overflow-hidden rounded-card bg-surface shadow-card ring ring-line ring-inset"
            >
              <summary className="flex min-h-tap cursor-pointer list-none items-center gap-2 px-4 py-2 text-body-strong">
                <ChevronRight
                  size={16}
                  aria-hidden="true"
                  className="shrink-0 text-ink-muted transition-transform duration-200 group-open:rotate-90"
                />
                {/* Kept whole: a long caption wraps beside it instead. */}
                <span className="shrink-0">{levelLabel(lvl)}</span>
                <span className="font-normal text-caption text-ink-muted">
                  {arcanum !== undefined && (
                    <>
                      <span className={arcanum > 1 ? OVER : undefined}>
                        Mystic Arcanum {arcanum}/1
                      </span>
                      {caption.length > 0 ? ' · ' : ''}
                    </>
                  )}
                  {caption.join(' · ')}
                </span>
              </summary>
              <div className="flex flex-col divide-y divide-line border-line border-t">
                {spells.map((s) => {
                  const uid = uidOf(s);
                  const known = knownUids.has(uid);
                  const prepared = preparedUids.has(uid);
                  // On the list through an expanded list alone: say what adds it. A
                  // class's own (the 2024 Bard's Magical Secrets) would name the
                  // class on its own list, so it reads as its expanded list.
                  const from =
                    classUids?.has(uid) === true || homebrewUids.has(uid)
                      ? undefined
                      : expandedFrom(s);
                  const addedBy = from === block.className ? 'Expanded list' : from;
                  // Known or prepared, but on no list of this class now: the
                  // optional class features rule turned off, say. Kept, so it
                  // can be unlearned. Said only once every list is read: with
                  // the class lists failing, every spell would look off them.
                  const offList =
                    complete &&
                    classUids?.has(uid) !== true &&
                    !homebrewUids.has(uid) &&
                    from === undefined;
                  const facts = spellRowFacts(s);
                  const already = grantedBy.get(nameOf(s).toLowerCase());
                  return (
                    <div
                      key={uid}
                      className="flex flex-wrap items-center gap-x-2 py-1 pr-2 pl-4 text-body"
                    >
                      <SpellInfoSheet
                        name={nameOf(s)}
                        source={sourceOf(s)}
                        version={doc.rulesVersion}
                        subtitle={
                          addedBy !== undefined
                            ? `${block.className} spell, from ${from === block.className ? 'its expanded list' : addedBy}`
                            : `${block.className} spell`
                        }
                        trigger={
                          <button
                            type="button"
                            className="min-h-6 min-w-24 flex-1 truncate text-left font-semibold underline decoration-line-strong decoration-dotted underline-offset-4 hover:decoration-ink"
                          >
                            {isRecommendedStarter(block.className, nameOf(s), lvl) && (
                              <span
                                className="mr-1 text-guide"
                                title={`Recommended first pick for ${block.className}`}
                              >
                                <Star
                                  size={14}
                                  aria-hidden="true"
                                  className="inline align-[-2px]"
                                />
                                <span className="sr-only">Recommended:</span>
                              </span>
                            )}
                            {nameOf(s)}
                          </button>
                        }
                      />
                      {/* The row's marks and actions, kept together: at a
                          narrow width they wrap under the name as one group,
                          and with large text they wrap within it rather than
                          run past the card's clipped edge. No gap: the
                          controls' transparent tap borders space them
                          already. */}
                      <span className="ml-auto flex min-h-tap max-w-full shrink-0 flex-wrap items-center justify-end">
                        <span className="mr-1 flex flex-wrap items-center justify-end gap-1">
                          {/* Allowed, and flagged in the guide's colour with
                              words, as an over-limit count is. */}
                          {locked && (known || prepared) && (
                            <span
                              className={badgeClass('guide')}
                              title={`${unlockNote(lvl)}. Allowed, just flagging it.`}
                            >
                              Above your level
                            </span>
                          )}
                          {already !== undefined && (
                            <span
                              className={badgeClass()}
                              title={
                                lvl === 0 && !known
                                  ? `Already yours from ${already}. No need to spend a cantrip pick on it.`
                                  : `Already yours from ${already}. Learning it here as well takes a pick.`
                              }
                            >
                              From {already}
                            </span>
                          )}
                          {addedBy !== undefined && (
                            <span
                              className={badgeClass()}
                              title={`On your ${block.className} list from ${from === block.className ? 'its expanded list' : addedBy}`}
                            >
                              {addedBy}
                            </span>
                          )}
                          {offList && (
                            <span
                              className={badgeClass()}
                              title={`Not on your ${block.className} list now`}
                            >
                              Off list
                            </span>
                          )}
                          {scope !== 'device' && !policyAllows(policy, sourceOf(s)) && (
                            <OutsideSourcesChip />
                          )}
                          <SourceBadge source={sourceOf(s)} />
                        </span>
                        {/* Stable verbs for the names, so aria-pressed alone says the state.
                            Known / 2014 Pact casters only learn; Prepared casters (and 2024
                            Pact casters below Mystic Arcanum) only prepare leveled spells
                            unless a spell is already kept in known so it can be unlearned;
                            Spellbook casters keep both Learn and Prepare. Cantrips already
                            granted by species/origin/feat hide Learn so players don't burn
                            a cantrip pick on a duplicate, while keeping Known if it was
                            already picked so it can still be unlearned. */}
                        {(() => {
                          const isPactPrepared =
                            block.mode === 'pact' &&
                            prepMax !== undefined &&
                            !isArcanumLevel(limits, lvl);
                          const prepareOnly =
                            lvl > 0 && (block.mode === 'prepared' || isPactPrepared);
                          const showPrepare =
                            lvl > 0 && (block.mode === 'spellbook' || prepareOnly);
                          const alreadyGrantedCantrip =
                            lvl === 0 && already !== undefined && !known;
                          const showLearn =
                            (!prepareOnly || (known && !prepared)) && !alreadyGrantedCantrip;
                          return (
                            <>
                              {/* Switches, not toggle buttons: the face says the
                                  state (Known, Prepared) while the name stays what
                                  the switch does, as voice control finds it. */}
                              {showLearn && (
                                <button
                                  type="button"
                                  role="switch"
                                  aria-label={`Learn ${nameOf(s)}`}
                                  aria-checked={known}
                                  onClick={() => toggle(s, 'known')}
                                  className={chipClass('outline')}
                                >
                                  {known ? 'Known' : 'Learn'}
                                </button>
                              )}
                              {showPrepare && (
                                <button
                                  type="button"
                                  role="switch"
                                  aria-label={`Prepare ${nameOf(s)}`}
                                  aria-checked={prepared}
                                  onClick={() => toggle(s, 'prepared')}
                                  className={chipClass('outline')}
                                >
                                  {prepared ? 'Prepared' : 'Prepare'}
                                </button>
                              )}
                            </>
                          );
                        })()}
                      </span>
                      {/* Its own line under the name and controls. */}
                      {facts !== '' && (
                        <span className="order-last basis-full pb-1 text-caption text-ink-muted">
                          {facts}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </details>
          );
        })}
      {/* Where the held-back levels would be, and one control both ways, so
          focus stays on it as the list grows and shrinks above. */}
      {filter.trim() === '' && (lockedHidden.count > 0 || (showLocked && anyLockedShown)) && (
        <button type="button" ref={levelsOffer} onClick={toggleLocked} className={OFFER}>
          {showLocked
            ? `Hide spells above what ${who} can learn`
            : `${lockedHidden.count} ${lockedHidden.count === 1 ? 'spell' : 'spells'} at ${levelSpan(
                lockedHidden.levels,
              )}, above what ${who} can learn yet. Show them anyway`}
        </button>
      )}
    </section>
  );
}

/** Choosing spells, for every casting class on the character: the creator's step and the Spells tab's Choose. */
export function SpellManager({
  doc,
  sheet,
  update,
}: {
  doc: CharacterDoc;
  sheet: DerivedSheet;
  update: DocUpdater;
}) {
  const caster = sheet.spellcasting.length > 0;
  // Once for the whole page, not once per class: a character with two casting
  // classes reads the same spell files, and one panel says why both are short.
  // Nothing for a character with no spellcasting, which has no list to fill.
  const packs = useTypePacks(caster ? 'spell' : undefined);
  const { lookup, problem } = useClassLookup(caster, packs.status);
  if (!caster) {
    return <p className="text-body text-ink-muted">This character has no spellcasting.</p>;
  }
  // Always-prepared grants aren't tied to a class, so they only say which of a
  // class's preparations are redundant when there is just the one class.
  const alwaysPrepared =
    sheet.spellcasting.length === 1
      ? sheet.grantedSpells.filter((g) => g.usage === 'prepared')
      : [];
  return (
    <div className="flex flex-col gap-6">
      <PackProblem packs={packs} what="the spell list" />
      {/* Only with the spell files in: while they are failing or being
          retried, the spell list's panel speaks for both (its Retry reads
          the index again too), so one outage is one alert. */}
      {packs.status === 'ready' && (
        <PackProblem
          packs={problem}
          what="the class spell lists"
          message={`The class spell lists couldn't be read on this device${
            problem.error === null ? '.' : `: ${problem.error}`
          }`}
        />
      )}
      {sheet.spellcasting.map((block) => (
        <ClassSpells
          key={block.classUid}
          block={block}
          lookup={lookup}
          waiting={packs.status !== 'error'}
          complete={packs.status === 'ready' && problem.status === 'ready'}
          doc={doc}
          update={update}
          alwaysPrepared={alwaysPrepared}
          granted={sheet.grantedSpells.filter((g) => g.added !== true)}
        />
      ))}
    </div>
  );
}
