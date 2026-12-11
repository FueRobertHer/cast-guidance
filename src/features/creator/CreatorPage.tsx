import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  ChevronRight,
  CircleCheck,
  History,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import type { Entity } from '@/data5e/copyMod';
import { engineContextFor } from '@/data5e/engineAdapter';
import { useRegistryState, useTypePacks } from '@/data5e/hooks';
import { filterByRulesVersion, type RulesVersion } from '@/data5e/rulesVersion';
import { characterSourceList, isPolicyNarrowed } from '@/data5e/sourceFilter';
import { characterSourceSwitches, sourceName } from '@/data5e/sourceNames';
import { subclassOptions } from '@/data5e/subclassOptions';
import { subraceOptions } from '@/data5e/subraceOptions';
import { characterRepo } from '@/db/characterRepo';
import { deriveSheet } from '@/engine/derive';
import { basedOn } from '@/engine/effects/mechanics';
import { subclassUnlockLevel } from '@/engine/multiclass';
import {
  ABILITIES,
  type CharacterDoc,
  type EffectOrigin,
  type EntityRef,
  refUid,
} from '@/engine/types';
import {
  CharacterSourcesBody,
  coreBookExclusion,
  coreBookFor,
  sourcesSummary,
} from '@/features/sheet/CharacterSourcesSection';
import { SpellManager } from '@/features/sheet/SpellManager';
import {
  classRemovalParts,
  listJoin,
  pickCount,
  picksCleared,
  plural,
} from '@/lib/describeRemoval';
import { scrollBehavior } from '@/lib/motion';
import { pruneChoicesFor, pruneClass, pruneOrigin } from '@/lib/pruneChoices';
import { raceDisplayName } from '@/lib/raceDisplayName';
import { signed } from '@/lib/signed';
import { usePageTitle } from '@/lib/usePageTitle';
import { sameForUndo, type UndoNotice, useUndoOffer } from '@/lib/useUndoOffer';
import { notifyFailure } from '@/stores/notices';
import { useSourcePolicy } from '@/stores/sourcePolicy';
import { Badge } from '@/ui/Badge';
import { Button, buttonClass } from '@/ui/Button';
import { askConfirm } from '@/ui/dialogs';
import { EntitySourcesContext } from '@/ui/EntityCardList';
import { GameDataProblem } from '@/ui/GameDataProblem';
import { PackProblem } from '@/ui/PackProblem';
import { Select } from '@/ui/Select';
import { Sheet } from '@/ui/sheet';
import { cardClass } from '@/ui/surfaces';
import { TextField } from '@/ui/TextField';
import { UndoBar } from '@/ui/UndoBar';
import { AbilitiesStep, type ShownMethod } from './AbilitiesStep';
import { abilityIssue, allAt, keepsOnPointBuySwitch } from './abilityMethods';
import { type StagedPick, stagedApply, stagedBase } from './ChoicePromptRenderer';
import { CollapsingCardList } from './CollapsingCardList';
import {
  clearDraft,
  type Draft,
  draftSummary,
  freshDraft,
  isBlankDraft,
  isResumeState,
  readDraft,
  readStaged,
  saveDraftStep,
  writeDraft,
  writeStaged,
} from './draft';
import { replaceWizardWith } from './leaveWizard';
import {
  applyPick,
  hasOriginChoices,
  listsPick,
  OriginChoices,
  type PickStage,
  sameChoice,
} from './OriginChoices';
import { pendingSteps, stepForOrigin, withExtraPending } from './pendingSteps';
import {
  classBlurb,
  collapseDragonbornVersions,
  makeBackgroundBlurb,
  makeSubclassBlurb,
  makeSubclassEntries,
  raceBlurb,
} from './pickerHints';
import { ReviewStats } from './ReviewStats';
import { shortfallWords, spellShortfalls, subraceMissing } from './shortfalls';
import {
  bundleGoldCp,
  bundleToEquipment,
  coinLabel,
  defaultStrings,
  type EquipmentBundle,
  itemsForEquipmentType,
  mergeEquipmentEntries,
  parseGoldAlternative,
  parseStartingEquipment,
  rollGoldAlternative,
} from './startingEquipment';
import { normalizeStep, STEP_LABELS, type Step, stepsFor, wizardDepth, wizardState } from './steps';

const nameOf = (e: Entity) => String(e.name ?? '?');
const sourceOf = (e: Entity) => String(e.source ?? '?');

const rowsKey = (rows: Record<string, string>) => JSON.stringify(Object.entries(rows).sort());

const sameDraft = (a: Draft, b: Draft) =>
  sameForUndo(a.doc, b.doc) &&
  rowsKey(a.bundleChoices) === rowsKey(b.bundleChoices) &&
  rowsKey(a.slotPicks) === rowsKey(b.slotPicks);

const hasCoin = (doc: CharacterDoc) => Object.values(doc.play.currency).some((v) => v !== 0);

const currencyCp = (c: CharacterDoc['play']['currency']) =>
  c.pp * 1000 + c.gp * 100 + c.ep * 50 + c.sp * 10 + c.cp;

/** `bundleChoices` key storing the player's 2014 starting-gold amount (gp) when chosen over gear. */
const GOLD_ALT_KEY = 'class:goldAlt';

const CORE_2014_SOURCES = ['DMG', 'MM', 'PHB'];
const CORE_2024_SOURCES = ['XDMG', 'XMM', 'XPHB'];
const sameSorted = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((s, i) => s === b[i]);

/**
 * Take back the kit when the class or background it was granted for changes
 * (UX-004): the gear, the coin, and the rows picked for that source, which
 * would otherwise pick a row of the new one's kit by position. The gear has to
 * go rather than wait as a leftover: it is equipped and counts toward AC. With
 * the doc's equipment empty again, leaving the Equipment step and Review's
 * "No starting equipment" lead the player to the new kit; the other source's
 * rows stay picked for it. Says whether a granted kit went.
 */
function clearKit(d: Draft, source: 'class' | 'bg'): boolean {
  for (const rows of [d.bundleChoices, d.slotPicks]) {
    for (const key of Object.keys(rows)) if (key.startsWith(`${source}:`)) delete rows[key];
  }
  if (d.doc.equipment.length === 0 && !hasCoin(d.doc)) return false;
  d.doc.equipment = [];
  d.doc.play.currency = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
  return true;
}

const KIT_CLEARED = 'starting equipment cleared, pick it again on the Equipment step';

/**
 * One of a set of exclusive choices, as an option card (DS-001): the ground
 * it sits on, a 2px `ink` edge and a check once picked. Selection is ink,
 * never a hue. `OPTION_ON_PAGE` sits on the page, `OPTION_IN_CARD` inside a
 * card, a raised step above it.
 */
const OPTION =
  'flex w-full items-center gap-3 rounded-control px-4 py-3 text-left ring-inset transition-colors duration-120 aria-pressed:ring-strong aria-pressed:ring-ink';
const OPTION_ON_PAGE = `${OPTION} bg-surface shadow-card ring ring-line hover:bg-surface-raised`;
const OPTION_IN_CARD = `${OPTION} bg-surface-raised hover:bg-surface-hover`;

/** The picked option's check: an `ink` circle, so the pick is not told by the edge alone. */
function OptionCheck({ on }: { on: boolean }) {
  return on ? (
    <span
      aria-hidden="true"
      className="ml-auto flex size-5.5 shrink-0 items-center justify-center rounded-full bg-ink text-bg"
    >
      <Check size={14} strokeWidth={3} />
    </span>
  ) : null;
}

/**
 * The heading over what a pick brings with it, under the picked card, and
 * whether any of it still waits: the guide's count (DS-001), or done.
 * `unpicked` is an optional pick left open (a subrace the race can go
 * without): it says nothing rather than done. A subrace the race needs is
 * in `waiting` instead.
 */
function ChoicesHeading({
  name,
  waiting,
  unpicked = false,
}: {
  name: string;
  waiting: number;
  unpicked?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 pt-2">
      <h3 className="text-heading">{name} choices</h3>
      {waiting > 0 ? (
        <Badge tone="guide">{waiting} to choose</Badge>
      ) : (
        !unpicked && (
          <Badge tone="heal">
            <CircleCheck size={14} aria-hidden /> Done
          </Badge>
        )
      )}
    </div>
  );
}

/** A guide's tip or a step's notice (DS-001's hint): tinted, an icon, 14px words. */
const HINT = 'flex items-start gap-3 rounded-control p-3 text-sm';

/** A stepper's visible circle, inside its 44px target. */
const STEP_DOT = 'flex size-8 items-center justify-center rounded-full bg-surface-raised';

/** An undo line's detail from its parts, or nothing when none apply. */
const detailOf = (...parts: Array<string | undefined>) => {
  const kept = parts.filter((p): p is string => p !== undefined);
  return kept.length > 0 ? kept.join(' · ') : undefined;
};

const scoresText = (d: CharacterDoc) => ABILITIES.map((a) => d.abilities.base[a]).join('/');
/** Ability overwrites offer undo only when a score moved, not for the method alone. */
const scoresChanged = (before: Draft, after: Draft) =>
  scoresText(before.doc) !== scoresText(after.doc);

/**
 * What a rules-version switch would clear from this draft, for its confirm:
 * only what is there, so an empty draft switches without asking.
 */
function rulesSwitchClears(d: Draft, active: ReadonlySet<string>): string[] {
  const { doc } = d;
  const parts: string[] = [];
  if (doc.classes.length > 0) {
    parts.push(
      `class ${listJoin(
        doc.classes.map(
          (c) => `${c.ref.name}${c.subclass !== undefined ? ` (${c.subclass.name})` : ''}`,
        ),
      )}`,
    );
  }
  if (doc.race !== undefined) {
    parts.push(`species ${raceDisplayName(doc.race, doc.subrace) ?? doc.race.name}`);
  }
  if (doc.background !== undefined) parts.push(`background ${doc.background.name}`);
  const picks = pickCount(doc, Object.keys(doc.choices), active);
  if (picks > 0) parts.push(plural(picks, 'pick'));
  const spells = new Set(
    Object.values(doc.spellcasting).flatMap((sc) =>
      [...sc.known, ...sc.prepared].map((r) => refUid(r)),
    ),
  );
  if (spells.size > 0) parts.push(plural(spells.size, 'spell'));
  // Only gear actually granted; kit options picked but not yet granted are
  // still reset, but there is nothing in hand to lose.
  if (doc.equipment.length > 0 || hasCoin(doc)) parts.push('starting equipment');
  return parts;
}

export function Component() {
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const step = normalizeStep(params.get('step'));
  const registryState = useRegistryState(['essentials']);
  const registry = registryState.registry;
  // The in-progress draft survives reloads and trips to the roster via
  // sessionStorage, kit rows included.
  const [entry] = useState(() => {
    const stored = readDraft();
    return {
      draft: stored ?? freshDraft(),
      // Entered afresh (not a step of this load, nor the roster's Resume) on
      // a draft with something in it: say it is being continued, and offer
      // to start over. A line, not a gate: the step is right there.
      // Tied to the draft entered with (see `continuing` below).
      continuing:
        stored !== null &&
        !isBlankDraft(stored) &&
        wizardDepth(location.state) === 0 &&
        !isResumeState(location.state),
    };
  });
  const [draft, setDraftState] = useState<Draft>(() => {
    const { doc, bundleChoices, slotPicks } = entry.draft;
    return { doc, bundleChoices, slotPicks };
  });
  const { doc, bundleChoices, slotPicks } = draft;
  // The draft as last set, which a change builds on before React renders it:
  // two changes in one handler must see each other, and a change is worked out
  // once, here, not in a state updater that StrictMode runs twice (which would
  // also leave an undo with two different "before"s to pick from).
  const latest = useRef(draft);
  const setDraft = (next: Draft) => {
    latest.current = next;
    setDraftState(next);
    writeDraft(next, step);
  };
  /** Apply `recipe` to a copy of the draft, once, and keep both sides. */
  const change = (recipe: (d: Draft) => void) => {
    const before = latest.current;
    const after = structuredClone(before);
    recipe(after);
    setDraft(after);
    return { before, after };
  };
  // Before any early return: hooks run in the same order on every render.
  // The step a Start over took the draft from, so its undo puts back the
  // step to resume as well as the draft.
  const stepBeforeStartOver = useRef<{ id: string; step: Step | undefined } | null>(null);
  // Step-scoped undo offers (such as Abilities presets/resets) dismiss when
  // the player leaves that step; cross-step offers (class, background, start
  // over) stay null so they survive navigation.
  const undoScopedStep = useRef<Step | null>(null);
  const undo = useUndoOffer<Draft>({
    current: draft,
    same: sameDraft,
    restore: (before) => {
      setDraft(before);
      const kept = stepBeforeStartOver.current;
      stepBeforeStartOver.current = null;
      if (kept?.id === before.doc.id && kept.step !== undefined) saveDraftStep(kept.step);
    },
  });
  const dismissUndo = useRef(undo.dismiss);
  dismissUndo.current = undo.dismiss;
  useEffect(() => {
    if (undoScopedStep.current !== null && undoScopedStep.current !== step) {
      undoScopedStep.current = null;
      dismissUndo.current();
    }
  }, [step]);
  // Bumped when a change's own control goes away with it, so focus moves to
  // the Undo button instead of falling to the page body.
  const [undoFocus, setUndoFocus] = useState(0);

  // The fixed block at the bottom (undo line plus step nav) is measured, and
  // the page ends in a spacer that tall, so nothing it covers is out of reach.
  // A fixed padding guessed its height, and a long undo line outgrew it,
  // leaving the Create button stuck under the bar.
  const [bottomBlock, setBottomBlock] = useState<HTMLDivElement | null>(null);
  const [bottomHeight, setBottomHeight] = useState(0);
  useLayoutEffect(() => {
    if (bottomBlock === null) return;
    const measure = () => setBottomHeight(bottomBlock.offsetHeight);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(bottomBlock);
    return () => observer.disconnect();
  }, [bottomBlock]);

  // Fetched from the first step so the class and equipment steps have them by
  // the time they open. The class step says when its download cannot happen;
  // the equipment step reads whatever items arrived.
  const classPacks = useTypePacks('class');
  useTypePacks('item');

  // The step the roster's Resume returns to. Recorded only once the player
  // moves, never for the step the page opened on: a deep link or a plain
  // /create must not overwrite where the draft was left before it is used.
  const openedOn = useRef(step);
  useEffect(() => {
    if (openedOn.current === step) return;
    openedOn.current = step;
    saveDraftStep(step);
  }, [step]);

  // A step change moves focus to the new step's heading, so a keyboard or
  // screen reader user starts at its top rather than on a Next button that
  // now names the step after. Not on the step the page opened on, which the
  // page's own load handles.
  // Start over from a later step moves to Basics and offers its undo, which
  // takes focus first (a child's effect runs before this one): that stays.
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const undoLine = useRef<HTMLDivElement>(null);
  const focusedStep = useRef(step);
  useEffect(() => {
    if (focusedStep.current === step) return;
    focusedStep.current = step;
    if (undoLine.current?.contains(document.activeElement) === true) return;
    stepHeading.current?.focus();
  }, [step]);

  // Set once Create is pressed: the name of the character being opened. From
  // then on the wizard is spent, and its history entries are being unwound.
  const [opening, setOpening] = useState<string | null>(null);
  const creating = useRef(false);
  // Create awaits a save before it unwinds, and the depth it unwinds is the
  // one current when the save lands, not when the button was pressed.
  // A layout effect, so a save that settles right after a Back reads the
  // entry the Back landed on.
  const live = useRef({ location, mounted: true });
  useLayoutEffect(() => {
    live.current.location = location;
  }, [location]);
  useEffect(() => {
    const state = live.current;
    state.mounted = true;
    return () => {
      state.mounted = false;
    };
  }, []);
  // The entry a step push left from, and when. Router state lands in a
  // transition, so a fast double tap could otherwise push twice from the same
  // stale location and miscount the depth Create unwinds. It expires rather
  // than waiting for a new entry: a Back that lands before the push commits
  // returns to the same entry, and a guard waiting on a new one would hold
  // every step button forever.
  const pushed = useRef<{ key: string; at: number } | null>(null);
  // A save slow enough to look stuck (a database blocked by another tab).
  // Only then is leaving offered: leaving mid-save pushes over the wizard's
  // entries, which is the trap Create unwinds, so a normal save never offers it.
  const [slowSave, setSlowSave] = useState(false);
  useEffect(() => {
    if (opening === null) return;
    const timer = setTimeout(() => setSlowSave(true), 3000);
    return () => clearTimeout(timer);
  }, [opening]);

  const [sourcesOpen, setSourcesOpen] = useState(false);
  const sourcesTriggerRef = useRef<HTMLButtonElement>(null);
  const sourcesReturnFocus = useRef<HTMLElement | null>(null);
  const [sourcesAdjustedNote, setSourcesAdjustedNote] = useState<string | null>(null);
  const openSources = (opener: HTMLElement | null = sourcesTriggerRef.current) => {
    sourcesReturnFocus.current = opener;
    setSourcesAdjustedNote(null);
    setSourcesOpen(true);
  };
  const devicePolicy = useSourcePolicy();
  const charSources = useMemo(() => characterSourceList(doc.allowedSources), [doc.allowedSources]);
  const charSwitches = useMemo(
    () => characterSourceSwitches(doc.sourceSwitches),
    [doc.sourceSwitches],
  );
  const entitySources = useMemo(
    () => ({ sources: doc.allowedSources, switches: doc.sourceSwitches }),
    [doc.allowedSources, doc.sourceSwitches],
  );
  const coreBook = coreBookFor(doc.rulesVersion);
  const coreExcluded = coreBookExclusion(charSources, charSwitches, doc.rulesVersion);
  const sourcesLabel =
    charSources.length > 0 || charSwitches.on.length > 0 || charSwitches.off.length > 0
      ? sourcesSummary(charSources, charSwitches)
      : isPolicyNarrowed(devicePolicy)
        ? 'Device settings'
        : 'All books';

  // One context per registry and table rules (`engineContextFor` keeps it), so
  // the sheet is derived again only when the draft or one of those changes.
  const ctx = registry !== null ? engineContextFor(registry) : null;
  const sheet = useMemo(() => (ctx !== null ? deriveSheet(doc, ctx) : null), [doc, ctx]);

  // Taps on pick cards not yet confirmed, by prompt id. Held here rather than in
  // each card, which goes with its step, so walking on never drops them (review
  // top 3): a full pick is applied on the way forward, and one still short
  // waits on its card for the player's return. Kept beside the draft in
  // session storage, so a reload or the roster does not drop them either.
  const [stagedPicks, setStagedPicks] = useState(() => readStaged(entry.draft.doc.id));
  const stagedRef = useRef(stagedPicks);
  // The taps session storage holds. A change the player makes is written by
  // its handler, at once: Back to characters leaves the page in the same tap.
  // Taps dropped as the page renders (below) are written once that render is
  // committed, by the effect after them, never from the render itself.
  const storedStaged = useRef(stagedPicks);
  const holdStaged = (next: Record<string, StagedPick>) => {
    stagedRef.current = next;
    setStagedPicks(next);
  };
  const setStaged = (next: Record<string, StagedPick>) => {
    holdStaged(next);
    storedStaged.current = next;
    writeStaged(latest.current.doc.id, next);
  };
  // Taps on a pick whose origin has gone (another class, species or
  // background) go with it, so they never come back if it does; so do taps
  // over a value that has since changed (an undo), which the card ignores.
  if (sheet !== null) {
    const live = new Set(
      [...sheet.pending, ...sheet.resolvedChoices.map((r) => r.prompt)].map((p) => p.id),
    );
    const kept = Object.entries(stagedPicks).filter(
      ([id, p]) => live.has(id) && p.base === stagedBase(doc.choices[id]),
    );
    if (kept.length !== Object.keys(stagedPicks).length) holdStaged(Object.fromEntries(kept));
  }
  useEffect(() => {
    // Not over a change made since, which its handler has written already.
    if (stagedRef.current !== stagedPicks || storedStaged.current === stagedPicks) return;
    storedStaged.current = stagedPicks;
    writeStaged(latest.current.doc.id, stagedPicks);
  }, [stagedPicks]);
  const pickStage: PickStage = {
    picks: stagedPicks,
    set: (id, pick) => {
      const { [id]: _gone, ...rest } = stagedRef.current;
      setStaged(pick === undefined ? rest : { ...rest, [id]: pick });
    },
  };
  /**
   * Save each held pick its Confirm could save now, one at a time: each is
   * checked against the build as the ones before it left it, so a pick that
   * closes an option, or answers a pick another one depends on, is seen by the
   * next. Parents go first (an ASI before its feat), and a pick whose prompt
   * is gone with one is dropped. `steps` limits it to the picks shown on those
   * steps (the ones being walked past); a pick still short stays held.
   */
  const applyStaged = (steps?: ReadonlySet<Step>) => {
    if (ctx === null) return;
    const remaining = { ...stagedRef.current };
    const ids = Object.keys(remaining).sort((a, b) => a.length - b.length);
    if (ids.length === 0) return;
    let now = deriveSheet(latest.current.doc, ctx);
    for (const id of ids) {
      const held = remaining[id];
      if (held === undefined) continue;
      const prompt = [...now.pending, ...now.resolvedChoices.map((r) => r.prompt)].find(
        (p) => p.id === id,
      );
      if (prompt === undefined) {
        delete remaining[id];
        continue;
      }
      if (steps !== undefined && !steps.has(stepForOrigin(latest.current.doc, prompt.origin))) {
        continue;
      }
      const value = stagedApply(prompt, latest.current.doc.choices[id], held);
      if (value === undefined) continue;
      delete remaining[id];
      if (sameChoice(latest.current.doc.choices[id], value)) continue;
      update((d) => applyPick(d, id, value));
      now = deriveSheet(latest.current.doc, ctx);
    }
    if (Object.keys(remaining).length !== Object.keys(stagedRef.current).length) {
      setStaged(remaining);
    }
  };

  const update = (recipe: (d: CharacterDoc) => void) => {
    change((d) => recipe(d.doc));
  };

  const includeCoreBook = () => {
    setSourcesAdjustedNote(null);
    update((d) => {
      const next = new Set(characterSourceList(d.allowedSources));
      next.add(coreBook);
      d.allowedSources = [...next].sort();
    });
  };

  /**
   * Make a change that takes something away, then offer to put it back
   * (UX-004). The undo restores the whole draft, kit rows included. A change
   * that changed nothing, or took nothing away (`worthUndo`: a first pick of
   * a class or species replaces nothing), offers nothing.
   */
  const undoable = (
    recipe: (d: Draft) => void,
    describe: (before: Draft, after: Draft) => UndoNotice,
    worthUndo: (before: Draft, after: Draft) => boolean = (b, a) => !sameDraft(b, a),
    scopeStep?: Step,
  ) => {
    const { before, after } = change(recipe);
    if (!worthUndo(before, after)) return;
    const { title, detail } = describe(before, after);
    undoScopedStep.current = scopeStep ?? null;
    undo.offer(before, after, title, detail);
  };

  const goto = (s: Step) => {
    const now = performance.now();
    if (pushed.current?.key === location.key && now - pushed.current.at < 1000) return;
    pushed.current = { key: location.key, at: now };
    setParams({ step: s }, { replace: false, state: wizardState(wizardDepth(location.state) + 1) });
  };
  // 2024 takes Background before Abilities (see `stepsFor`).
  const order = stepsFor(doc.rulesVersion);
  const stepIdx = order.indexOf(step);
  const nextStep: Step | undefined = order[stepIdx + 1];

  usePageTitle(
    ...(opening !== null
      ? ['Opening character']
      : [STEP_LABELS[step], `Step ${stepIdx + 1} of ${order.length}`, 'New character']),
  );

  if (opening !== null) {
    return (
      <main className="flex flex-1 flex-col gap-3 p-4">
        <p role="status" className="text-body text-ink-muted">
          Opening {opening}…
        </p>
        {slowSave && (
          <Link
            to="/"
            className="text-body text-ink-muted underline underline-offset-3 hover:text-ink"
          >
            Still saving. Back to characters
          </Link>
        )}
      </main>
    );
  }

  // The wizard's progress (DS-001): the step's name, where it sits, and a bar
  // of one segment per step, done in `ink`, this one in `brand`, the rest on
  // `track`. The bar repeats the count beside it, so it is decoration.
  const header = (
    <header className="flex flex-col gap-3">
      {/* Wraps, so at a large text size the count drops under the title
          rather than pushing the page sideways. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Link
          to="/"
          // Picks tapped full go into the kept draft, as Next would save them.
          onClick={() => applyStaged()}
          aria-label="Back to characters (your draft is kept)"
          className="tap -my-2 -ml-3 rounded-control text-ink-muted hover:text-ink"
        >
          <ArrowLeft size={20} aria-hidden />
        </Link>
        {/* Focused on a step change; not a control, so it draws no ring. */}
        <h1
          ref={stepHeading}
          tabIndex={-1}
          className="font-display font-semibold text-[1.5rem] leading-7.5 outline-none"
        >
          {STEP_LABELS[step]}
        </h1>
        <span className="ml-auto text-caption whitespace-nowrap text-ink-muted tabular-nums">
          Step {stepIdx + 1} of {order.length}
        </span>
      </div>
      <div aria-hidden="true" className="flex gap-0.75">
        {order.map((s, i) => (
          <span
            key={s}
            className={`h-1 flex-1 rounded-pill ${
              i < stepIdx ? 'bg-ink' : i === stepIdx ? 'bg-brand' : 'bg-track'
            }`}
          />
        ))}
      </div>
      {registry !== null && (
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <span className="text-caption text-ink-muted">
            Sources: <span className="text-ink">{sourcesLabel}</span>
          </span>
          <button
            ref={sourcesTriggerRef}
            type="button"
            aria-haspopup="dialog"
            onClick={() => openSources(sourcesTriggerRef.current)}
            className={`${buttonClass({ variant: 'ghost', size: 'sm' })} -mr-2`}
          >
            <BookOpen size={15} aria-hidden /> Change sources
          </button>
        </div>
      )}
      {registry !== null && coreExcluded !== null && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-guide-soft px-3 py-2 text-caption text-ink">
          <span className="min-w-0 flex-1">
            {coreExcluded === 'switch'
              ? `${sourceName(coreBook)} is switched off under Content, so core ${doc.rulesVersion} options are hidden.`
              : `${sourceName(coreBook)} is outside this character’s sources, so core ${doc.rulesVersion} options are hidden.`}
          </span>
          {coreExcluded === 'list' ? (
            <Button variant="outline" size="sm" onClick={includeCoreBook} className="shrink-0">
              Include {sourceName(coreBook)}
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              onClick={(e) => openSources(e.currentTarget)}
              className="shrink-0"
            >
              Open sources
            </Button>
          )}
        </div>
      )}
    </header>
  );

  if (registry === null) {
    return (
      <main className="flex flex-1 flex-col gap-4 p-4">
        {header}
        {registryState.status === 'error' ? (
          // Every step picks from the game data, so a first launch that never
          // downloaded it (offline, or a failed download) has nothing to offer
          // until it arrives. Waiting was the only outcome before.
          <GameDataProblem
            error={registryState.error}
            onRetry={registryState.retry}
            note="Your draft is kept."
          />
        ) : (
          <p className="text-body text-ink-muted">Loading game data…</p>
        )}
      </main>
    );
  }

  const classes = filterByRulesVersion([...registry.byType('class')], doc.rulesVersion);
  const classEntity =
    doc.classes[0] !== undefined
      ? registry.get('class', doc.classes[0].ref.name, doc.classes[0].ref.source)
      : undefined;
  const subclasses =
    doc.classes[0] !== undefined
      ? subclassOptions(
          registry.byType('subclass'),
          doc.classes[0].ref,
          doc.rulesVersion,
          doc.classes[0].subclass,
          basedOn(classEntity),
        )
      : [];
  const races = collapseDragonbornVersions(
    filterByRulesVersion([...registry.byType('race')], doc.rulesVersion),
    doc.race,
  );
  const subraces =
    doc.race !== undefined ? subraceOptions(registry.byType('subrace'), doc.race, doc.subrace) : [];
  const backgrounds = filterByRulesVersion([...registry.byType('background')], doc.rulesVersion);

  // --- Starting equipment (shared by the step body, auto-grant, and review) --
  const bgEntity =
    doc.background !== undefined
      ? registry.get('background', doc.background.name, doc.background.source)
      : undefined;
  const goldAlt = parseGoldAlternative(classEntity);
  const allEqGroups: Array<{ source: string; groupIdx: number; bundles: EquipmentBundle[] }> = [
    ...parseStartingEquipment(classEntity).map((bundles, groupIdx) => ({
      source: 'class',
      groupIdx,
      bundles,
    })),
    ...parseStartingEquipment(bgEntity).map((bundles, groupIdx) => ({
      source: 'bg',
      groupIdx,
      bundles,
    })),
  ];

  /** Rebuild doc.equipment from the draft's bundle + slot selections. */
  const grantKit = ({ doc: d, bundleChoices: choices, slotPicks: picks }: Draft) => {
    const goldAltPick = choices[GOLD_ALT_KEY];
    if (goldAlt !== undefined && goldAltPick !== undefined) {
      const parsedGp = Number.parseInt(goldAltPick, 10);
      const gp = Number.isFinite(parsedGp) && parsedGp > 0 ? parsedGp : goldAlt.averageGp;
      d.equipment = [];
      d.play.currency = { cp: 0, sp: 0, ep: 0, gp, pp: 0 };
      return;
    }
    const chosen: (typeof d.equipment)[number][] = [];
    let goldCp = 0;
    for (const g of allEqGroups) {
      const key = `${g.source}:${g.groupIdx}`;
      const pick = choices[key] ?? g.bundles[0]?.key;
      const bundle = g.bundles.find((b) => b.key === pick);
      if (bundle === undefined) continue;
      const slotForBundle: Record<number, string> = {};
      bundle.items.forEach((item, idx) => {
        const v = picks[`${key}:${idx}`];
        if (item.equipmentType !== undefined && v !== undefined) slotForBundle[idx] = v;
      });
      chosen.push(...bundleToEquipment(bundle, slotForBundle));
      goldCp += bundleGoldCp(bundle);
    }
    d.equipment = mergeEquipmentEntries(chosen);
    // A "gold instead of gear" pick becomes real starting currency to spend.
    d.play.currency = {
      cp: goldCp % 10,
      sp: Math.floor((goldCp % 100) / 10),
      ep: 0,
      gp: Math.floor(goldCp / 100),
      pp: 0,
    };
    // Auto-equip armor, shield, and weapons so AC/attacks reflect the kit.
    for (const item of d.equipment) {
      if (item.ref === undefined) continue;
      const e =
        registry.get('item', item.ref.name, item.ref.source || undefined) ??
        registry.get('baseitem', item.ref.name, item.ref.source || undefined);
      if (e === undefined) continue;
      const type = String(e.type ?? '').split('|')[0];
      if (
        type === 'LA' ||
        type === 'MA' ||
        type === 'HA' ||
        type === 'S' ||
        e.weaponCategory !== undefined
      ) {
        item.equipped = true;
      }
    }
  };

  const pickBundle = (groupKey: string, bundleKey: string) =>
    change((d) => {
      d.bundleChoices[groupKey] = bundleKey;
      grantKit(d);
    });
  const pickSlot = (slotKey: string, uid: string) =>
    change((d) => {
      d.slotPicks[slotKey] = uid;
      grantKit(d);
    });
  const setGoldAltMode = (useGold: boolean) => {
    if (goldAlt === undefined) return;
    change((d) => {
      if (useGold) d.bundleChoices[GOLD_ALT_KEY] = String(goldAlt.averageGp);
      else delete d.bundleChoices[GOLD_ALT_KEY];
      grantKit(d);
    });
  };
  const setGoldAltAmount = (gp: number) => {
    if (goldAlt === undefined) return;
    change((d) => {
      d.bundleChoices[GOLD_ALT_KEY] = String(gp);
      grantKit(d);
    });
  };

  /**
   * Step navigation that never loses work: walking on past the equipment step
   * grants the highlighted defaults if the player didn't touch anything.
   * Stepping back does not: that is usually to fix the class or background
   * just changed, and a grant there would count as a new edit and withdraw
   * the undo offered for that change. Walking forward again grants it.
   */
  const navStep = (s: Step) => {
    const forward = order.indexOf(s) > stepIdx;
    // Picks tapped full but not confirmed are applied going forward, as the
    // kit is: those on the steps being walked past, so an undo offered on
    // another step stays. Going back keeps them held (and an undo offered for
    // the change being fixed): they wait on their cards.
    if (forward) applyStaged(new Set(order.slice(stepIdx, order.indexOf(s))));
    if (
      forward &&
      step === 'equipment' &&
      doc.equipment.length === 0 &&
      !hasCoin(doc) &&
      allEqGroups.length > 0
    ) {
      change(grantKit);
    }
    goto(s);
  };

  const undoShown = undo.pending !== null || undo.undone !== null;

  // Prompts the player can see now, so "N picks cleared" counts only those.
  const activeChoices = new Set(sheet?.resolvedChoices.map((r) => r.prompt.id) ?? []);

  /** Which step shows picks from an origin, for each step's list of them. */
  const onStep = (s: Step) => (o: EffectOrigin) => stepForOrigin(doc, o) === s;
  // The engine's pending picks, by step, and with them what it leaves out: a
  // subrace the race needs, spells not chosen yet (review item 3).
  const enginePending = sheet !== null ? pendingSteps(doc, sheet.pending) : [];
  const missingSubrace =
    registry !== null && subraceMissing(doc, registry.byType('subrace'), subraces);
  const spellsShort =
    sheet !== null && registry !== null
      ? spellShortfalls(doc, sheet, (r) => {
          const level = registry.get('spell', r.name, r.source)?.level;
          return typeof level === 'number' ? level : undefined;
        })
      : [];
  const waiting = withExtraPending(
    doc,
    enginePending,
    new Map<Step, number>([
      ['species', missingSubrace ? 1 : 0],
      ['spells', spellsShort.length],
    ]),
  );
  const toChoose = waiting.reduce((n, w) => n + w.count, 0);
  // The pending count leads to this step's own picks first, else to the
  // first step that has any.
  const waitingHere = waiting.find((w) => w.step === step)?.count ?? 0;
  const pendingHere = waitingHere > 0;
  const pendingTarget = pendingHere ? step : waiting[0]?.step;
  const showPending = () => {
    if (pendingTarget === undefined) return;
    if (pendingTarget !== step) {
      navStep(pendingTarget);
      return;
    }
    document
      .querySelector('[data-pending-choice]')
      ?.scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
  };

  /**
   * Switching rules version starts the build over: every class, species,
   * background, pick, spell and kit came from the other edition's list. So it
   * says first what goes, and asks only when something would.
   */
  const switchRulesVersion = async (v: RulesVersion) => {
    // Re-selecting the current version must be a no-op: an accidental tap
    // must never wipe the in-progress build.
    if (doc.rulesVersion === v) return;
    const clears = rulesSwitchClears(latest.current, activeChoices);
    if (clears.length > 0) {
      const ok = await askConfirm({
        title: `Switch to ${v} rules?`,
        detail: `Clears your ${listJoin(clears)}, since they come from the other rules. Your name and ability scores stay.`,
        confirmLabel: `Switch to ${v}`,
        danger: true,
      });
      if (!ok) return;
    }
    let note: string | null = null;
    change((d) => {
      if (d.doc.rulesVersion === v) return;
      d.doc.rulesVersion = v;
      const prevSources = [...characterSourceList(d.doc.allowedSources)].sort();
      if (coreBookExclusion(prevSources, d.doc.sourceSwitches, v) === 'list') {
        if (v === '2024' && sameSorted(prevSources, CORE_2014_SOURCES)) {
          d.doc.allowedSources = [...CORE_2024_SOURCES];
          note = 'Character sources updated to 2024 core only to match 2024 rules.';
        } else if (v === '2014' && sameSorted(prevSources, CORE_2024_SOURCES)) {
          d.doc.allowedSources = [...CORE_2014_SOURCES];
          note = 'Character sources updated to 2014 core only to match 2014 rules.';
        } else {
          d.doc.allowedSources = [];
          note = `Character sources reset to all books so ${sourceName(coreBookFor(v))} options stay available.`;
        }
      }
      d.doc.classes = [];
      d.doc.race = undefined;
      d.doc.subrace = undefined;
      d.doc.background = undefined;
      d.doc.choices = {};
      d.doc.spellcasting = {};
      d.doc.equipment = [];
      d.doc.play.currency = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
      d.bundleChoices = {};
      d.slotPicks = {};
    });
    setSourcesAdjustedNote(note);
  };

  /**
   * Picking a different class swaps out only what belonged to the old one: its
   * picks, subclass, ASI feats, spell list and kit. Species and background
   * picks stay; this used to clear every choice in the build.
   */
  const selectClass = (next: EntityRef) => {
    let kit = false;
    undoable(
      (d) => {
        const old = d.doc.classes[0];
        if (old !== undefined && refUid(old.ref) === refUid(next)) return;
        if (old !== undefined) pruneClass(d.doc, old);
        d.doc.classes = [{ ref: next, levels: old?.levels ?? 1, hp: old?.hp ?? ['avg'] }];
        kit = clearKit(d, 'class');
      },
      (before) => {
        const old = before.doc.classes[0];
        const parts = old !== undefined ? classRemovalParts(before.doc, old, activeChoices) : [];
        return {
          title: `Class: ${old?.ref.name ?? 'none'} → ${next.name}`,
          detail: detailOf(
            parts.length > 0 ? `${listJoin(parts)} cleared` : undefined,
            kit ? KIT_CLEARED : undefined,
          ),
        };
      },
      (before, after) => !sameDraft(before, after) && (before.doc.classes[0] !== undefined || kit),
    );
  };

  /** One level off. A rolled HP for that level would go with it. */
  const levelDown = () =>
    undoable(
      (d) => {
        const c = d.doc.classes[0];
        if (c === undefined || c.levels <= 1) return;
        c.levels -= 1;
        c.hp = c.hp.slice(0, c.levels);
      },
      (before) => {
        const c = before.doc.classes[0];
        const lost = c?.hp[c.levels - 1];
        return {
          title: `${c?.ref.name ?? 'Class'} level ${c?.levels ?? 0} → ${(c?.levels ?? 1) - 1}`,
          detail: typeof lost === 'number' ? `rolled ${lost} HP for that level cleared` : undefined,
        };
      },
      // At average HP the "+" puts back exactly what went.
      (before, after) =>
        !sameDraft(before, after) && typeof before.doc.classes[0]?.hp.at(-1) === 'number',
    );

  /** Swap or clear the subclass; the old one's picks go with it. */
  const setSubclass = (next: EntityRef | undefined) => {
    const removed: string[] = [];
    undoable(
      (d) => {
        const c = d.doc.classes[0];
        if (c === undefined) return;
        if (c.subclass !== undefined)
          removed.push(...pruneChoicesFor(d.doc, 'subclass', c.subclass));
        c.subclass = next;
      },
      (before) => {
        const c = before.doc.classes[0];
        return {
          title: `Subclass: ${c?.subclass?.name ?? 'none'} → ${next?.name ?? 'none'}`,
          detail: picksCleared(before.doc, removed, c?.subclass?.name, activeChoices),
        };
      },
      (before, after) => !sameDraft(before, after) && before.doc.classes[0]?.subclass !== undefined,
    );
  };

  const selectRace = (next: EntityRef) => {
    const removed: string[] = [];
    undoable(
      (d) => {
        if (d.doc.race !== undefined) removed.push(...pruneOrigin(d.doc, 'race', d.doc.race));
        if (d.doc.subrace !== undefined) {
          removed.push(...pruneOrigin(d.doc, 'subrace', d.doc.subrace));
        }
        d.doc.race = next;
        d.doc.subrace = undefined;
      },
      (before) => ({
        title: `Species: ${before.doc.race?.name ?? 'none'} → ${next.name}`,
        // Named for the species that changed; mixed species and subrace picks
        // are just "picks".
        detail: picksCleared(
          before.doc,
          removed,
          before.doc.subrace === undefined ? before.doc.race?.name : undefined,
          activeChoices,
        ),
      }),
      (before, after) => !sameDraft(before, after) && before.doc.race !== undefined,
    );
  };

  /** Swap or clear the subrace; the old one's picks go with it. */
  const setSubrace = (next: EntityRef | undefined) => {
    const removed: string[] = [];
    undoable(
      (d) => {
        if (d.doc.subrace !== undefined) {
          removed.push(...pruneOrigin(d.doc, 'subrace', d.doc.subrace));
        }
        d.doc.subrace = next;
      },
      (before) => ({
        title: `Subrace: ${
          before.doc.subrace !== undefined
            ? raceDisplayName(before.doc.race, before.doc.subrace)
            : 'none'
        } → ${next !== undefined ? raceDisplayName(before.doc.race, next) : 'none'}`,
        detail: picksCleared(
          before.doc,
          removed,
          raceDisplayName(before.doc.race, before.doc.subrace),
          activeChoices,
        ),
      }),
      (before, after) => !sameDraft(before, after) && before.doc.subrace !== undefined,
    );
  };

  /** A new background takes the old one's picks, its feats' picks, and its kit. */
  const selectBackground = (next: EntityRef) => {
    const removed: string[] = [];
    let kit = false;
    undoable(
      (d) => {
        const old = d.doc.background;
        if (old !== undefined && refUid(old) === refUid(next)) return;
        if (old !== undefined) removed.push(...pruneOrigin(d.doc, 'background', old));
        d.doc.background = next;
        kit = clearKit(d, 'bg');
      },
      (before) => ({
        title: `Background: ${before.doc.background?.name ?? 'none'} → ${next.name}`,
        detail: detailOf(
          picksCleared(before.doc, removed, before.doc.background?.name, activeChoices),
          kit ? KIT_CLEARED : undefined,
        ),
      }),
      (before, after) => !sameDraft(before, after) && (before.doc.background !== undefined || kit),
    );
  };

  /**
   * Switching method never moves a score, except into point buy from scores
   * it cannot price: a legal spread (the standard array costs exactly 27)
   * carries over, anything else starts again from 8s. That reset offers undo,
   * unless it reset the untouched all-10 state, which loses nothing.
   */
  const setMethod = (m: ShownMethod) =>
    undoable(
      ({ doc: d }) => {
        // Re-selecting the current method is a no-op: otherwise re-tapping
        // "Point buy" re-zeroes allocated scores.
        if (d.abilities.method === m) return;
        d.abilities.method = m;
        if (m === 'pointbuy' && !keepsOnPointBuySwitch(d.abilities.base)) {
          d.abilities.base = { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 };
        }
      },
      (before) => ({
        title: 'Point buy: every score back to 8',
        detail: `was ${scoresText(before.doc)}`,
      }),
      (before, after) => scoresChanged(before, after) && !allAt(before.doc.abilities.base, 10),
      'abilities',
    );

  /**
   * Begin a new character in place of the draft, from the Basics step. Undo
   * brings the whole draft back, kit rows included.
   */
  const startOver = () => {
    setSourcesAdjustedNote(null);
    stepBeforeStartOver.current = { id: latest.current.doc.id, step: readDraft()?.step };
    undoable(
      (d) => Object.assign(d, freshDraft()),
      (before) => ({
        title: 'Started a new character',
        detail: `was ${draftSummary(before.doc)}`,
      }),
    );
    setUndoFocus((n) => n + 1);
    if (step !== 'basics') setParams({ step: 'basics' }, { replace: true, state: location.state });
  };

  // The line stays with the draft it was shown for: Start over begins a new
  // doc (a new id) and hides it for good, and its undo brings both back.
  const continuing =
    entry.continuing && draft.doc.id === entry.draft.doc.id && !isBlankDraft(draft);

  const stepBody = () => {
    switch (step) {
      case 'basics':
        return (
          <div className="flex flex-col gap-4">
            <TextField
              label="Character name"
              value={doc.name}
              onChange={(e) => update((d) => void (d.name = e.target.value))}
              placeholder="For example, Thorin"
            />
            <fieldset className="flex flex-col gap-2">
              <span className="text-label text-ink-muted">Rules version</span>
              {(
                [
                  ['2014', 'Classic (2014 Player’s Handbook and expansions)'],
                  ['2024', 'Revised (2024 Player’s Handbook)'],
                ] as const
              ).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={doc.rulesVersion === v}
                  onClick={() => void switchRulesVersion(v)}
                  className={`${OPTION_ON_PAGE} text-body aria-pressed:font-semibold`}
                >
                  {label}
                  <OptionCheck on={doc.rulesVersion === v} />
                </button>
              ))}
              <p className="text-caption text-ink-muted">
                Playing with a group? Match whichever books your table uses. Starting fresh on your
                own? Either works: 2014 has the most expansion content, 2024 is the newest rules.
                Older books still work in a 2024 game.
              </p>
              {sourcesAdjustedNote !== null && (
                <p className="rounded-control bg-guide-soft px-3 py-2 text-caption text-ink">
                  {sourcesAdjustedNote}
                </p>
              )}
            </fieldset>
          </div>
        );

      case 'class': {
        const entry = doc.classes[0];
        const unlockLevel = subclassUnlockLevel(classEntity);
        return (
          <div className="flex flex-col gap-4">
            <PackProblem packs={classPacks} what="the class list" />
            <CollapsingCardList
              noun="class"
              fill
              curated
              describe={classBlurb}
              infoType="class"
              entities={classes}
              sources={doc.allowedSources}
              switches={doc.sourceSwitches}
              selectedUid={
                entry !== undefined
                  ? `${entry.ref.name}|${entry.ref.source}`.toLowerCase()
                  : undefined
              }
              onSelect={(e) => selectClass({ name: nameOf(e), source: sourceOf(e) })}
            />
            {entry !== undefined && (
              <>
                <ChoicesHeading name={entry.ref.name} waiting={waitingHere} />
                {/* Not a <label>: that handed the steppers' "Level" name to the
                    minus alone (and a tap on the word to it), leaving plus nameless.
                    The value says "Level N" itself, and announces each change. */}
                <div className="cg-card flex items-center justify-between rounded-card bg-surface py-1 pr-1 pl-4 shadow-card ring ring-line ring-inset">
                  <span aria-hidden="true" className="text-body-strong">
                    Level
                  </span>
                  {/* 44px targets around a 32px circle (A11Y-002), as the
                      ability steppers draw theirs. */}
                  <span className="flex items-center">
                    <button
                      type="button"
                      aria-label="Decrease level"
                      onClick={levelDown}
                      className="tap rounded-full text-lg"
                    >
                      <span aria-hidden="true" className={STEP_DOT}>
                        −
                      </span>
                    </button>
                    <span
                      aria-live="polite"
                      className="w-8 text-center text-lg font-bold tabular-nums"
                    >
                      <span className="sr-only">Level</span> {entry.levels}
                    </span>
                    <button
                      type="button"
                      aria-label="Increase level"
                      onClick={() =>
                        update((d) => {
                          const c = d.classes[0];
                          if (c === undefined || c.levels >= 20) return;
                          c.levels += 1;
                          c.hp = [...c.hp, 'avg'];
                        })
                      }
                      className="tap rounded-full text-lg"
                    >
                      <span aria-hidden="true" className={STEP_DOT}>
                        +
                      </span>
                    </button>
                  </span>
                </div>
                {subclasses.length > 0 && entry.levels < unlockLevel && (
                  <p className={`${HINT} bg-surface-raised text-ink-muted`}>
                    Subclass unlocks at level {unlockLevel}. You'll pick one when you get there.
                  </p>
                )}
                {subclasses.length > 0 && entry.levels >= unlockLevel && (
                  // Unpicked, the subclass is one of the class's pending picks.
                  <div
                    className="flex flex-col gap-2"
                    data-pending-choice={entry.subclass === undefined ? '' : undefined}
                  >
                    <span className="px-1 text-heading">Subclass</span>
                    <CollapsingCardList
                      noun="subclass"
                      heading="h4"
                      entities={subclasses}
                      sources={doc.allowedSources}
                      switches={doc.sourceSwitches}
                      describe={makeSubclassBlurb(registry)}
                      infoType="subclass"
                      infoEntries={makeSubclassEntries(registry)}
                      selectedUid={
                        entry.subclass !== undefined
                          ? `${entry.subclass.name}|${entry.subclass.source}`.toLowerCase()
                          : undefined
                      }
                      onSelect={(e) => setSubclass({ name: nameOf(e), source: sourceOf(e) })}
                      onDeselect={() => setSubclass(undefined)}
                    />
                  </div>
                )}
                {sheet !== null && (
                  <OriginChoices
                    sheet={sheet}
                    doc={doc}
                    update={update}
                    registry={registry}
                    stage={pickStage}
                    match={onStep('class')}
                  />
                )}
              </>
            )}
          </div>
        );
      }

      case 'species': {
        const speciesChoices = sheet !== null && hasOriginChoices(sheet, onStep('species'));
        return (
          <div className="flex flex-col gap-4">
            <CollapsingCardList
              noun="species"
              fill
              curated
              describe={raceBlurb}
              infoType="race"
              entities={races}
              sources={doc.allowedSources}
              switches={doc.sourceSwitches}
              selectedUid={
                doc.race !== undefined
                  ? `${doc.race.name}|${doc.race.source}`.toLowerCase()
                  : undefined
              }
              onSelect={(e) => selectRace({ name: nameOf(e), source: sourceOf(e) })}
            />
            {doc.race !== undefined && (subraces.length > 0 || speciesChoices) && (
              <ChoicesHeading
                name={doc.race.name}
                waiting={waitingHere}
                unpicked={subraces.length > 0 && doc.subrace === undefined}
              />
            )}
            {subraces.length > 0 && (
              <div
                className="flex flex-col gap-2"
                data-pending-choice={missingSubrace ? '' : undefined}
              >
                <span className="px-1 text-heading">Subrace</span>
                <CollapsingCardList
                  noun="subrace"
                  heading="h4"
                  entities={subraces}
                  sources={doc.allowedSources}
                  switches={doc.sourceSwitches}
                  describe={raceBlurb}
                  infoType="subrace"
                  selectedUid={
                    doc.subrace !== undefined
                      ? `${doc.subrace.name}|${doc.subrace.source}`.toLowerCase()
                      : undefined
                  }
                  onSelect={(e) => setSubrace({ name: nameOf(e), source: sourceOf(e) })}
                  onDeselect={() => setSubrace(undefined)}
                />
              </div>
            )}
            {sheet !== null && (
              <OriginChoices
                sheet={sheet}
                doc={doc}
                update={update}
                registry={registry}
                stage={pickStage}
                match={onStep('species')}
              />
            )}
          </div>
        );
      }

      case 'abilities':
        return (
          <AbilitiesStep
            abilities={doc.abilities}
            finals={sheet?.abilities}
            className={doc.classes[0]?.ref.name}
            onMethod={setMethod}
            onScores={(base) => update((d) => void (d.abilities.base = { ...base }))}
            onReplace={(base, title) =>
              undoable(
                (d) => void (d.doc.abilities.base = { ...base }),
                (before) => ({ title, detail: `was ${scoresText(before.doc)}` }),
                scoresChanged,
                'abilities',
              )
            }
          />
        );

      case 'background':
        return (
          <div className="flex flex-col gap-4">
            <CollapsingCardList
              noun="background"
              fill
              curated
              describe={makeBackgroundBlurb(sheet?.skills)}
              infoType="background"
              entities={backgrounds}
              sources={doc.allowedSources}
              switches={doc.sourceSwitches}
              selectedUid={
                doc.background !== undefined
                  ? `${doc.background.name}|${doc.background.source}`.toLowerCase()
                  : undefined
              }
              onSelect={(e) => selectBackground({ name: nameOf(e), source: sourceOf(e) })}
            />
            {doc.background !== undefined &&
              sheet !== null &&
              hasOriginChoices(sheet, onStep('background')) && (
                <ChoicesHeading name={doc.background.name} waiting={waitingHere} />
              )}
            {sheet !== null && (
              <OriginChoices
                sheet={sheet}
                doc={doc}
                update={update}
                registry={registry}
                stage={pickStage}
                match={onStep('background')}
              />
            )}
          </div>
        );

      case 'equipment': {
        const fallback =
          parseStartingEquipment(classEntity).length === 0 ? defaultStrings(classEntity) : [];
        const baseitems = registry.byType('baseitem');
        const itemEntities = registry.byType('item');
        const usingGoldAlt = goldAlt !== undefined && bundleChoices[GOLD_ALT_KEY] !== undefined;
        const currentGoldAltGp =
          goldAlt !== undefined && bundleChoices[GOLD_ALT_KEY] !== undefined
            ? (() => {
                const n = Number.parseInt(bundleChoices[GOLD_ALT_KEY] ?? '', 10);
                return Number.isFinite(n) && n > 0 ? n : goldAlt.averageGp;
              })()
            : (goldAlt?.averageGp ?? 0);
        const startCoinCp = currencyCp(doc.play.currency);
        return (
          <div className="flex flex-col gap-4">
            {goldAlt !== undefined && (
              <fieldset className={`${cardClass} flex flex-col gap-2`}>
                <legend className="sr-only">Starting gear or gold</legend>
                <span className="text-overline text-ink-muted uppercase">Starting wealth</span>
                <button
                  type="button"
                  aria-pressed={!usingGoldAlt}
                  onClick={() => setGoldAltMode(false)}
                  className={`${OPTION_IN_CARD} text-body`}
                >
                  <span className="min-w-0">Starting equipment bundles</span>
                  <OptionCheck on={!usingGoldAlt} />
                </button>
                <button
                  type="button"
                  aria-pressed={usingGoldAlt}
                  onClick={() => setGoldAltMode(true)}
                  className={`${OPTION_IN_CARD} text-body`}
                >
                  <span className="flex min-w-0 flex-col">
                    <span>Take starting gold instead of gear</span>
                    <span className="text-caption text-ink-muted">
                      {goldAlt.label} · average {goldAlt.averageGp} gp
                    </span>
                  </span>
                  <OptionCheck on={usingGoldAlt} />
                </button>
              </fieldset>
            )}
            {usingGoldAlt && goldAlt !== undefined ? (
              <div className={`${cardClass} flex flex-col gap-3`}>
                <div>
                  <p className="font-display text-title-card tabular-nums">{currentGoldAltGp} gp</p>
                  <p className="text-caption text-ink-muted">
                    Replaces your class and background starting gear so you can buy equipment in
                    Inventory.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setGoldAltAmount(rollGoldAlternative(goldAlt))}
                  >
                    Roll {goldAlt.label}
                  </Button>
                  {currentGoldAltGp !== goldAlt.averageGp && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setGoldAltAmount(goldAlt.averageGp)}
                    >
                      Use average ({goldAlt.averageGp} gp)
                    </Button>
                  )}
                </div>
              </div>
            ) : (
              <>
                {allEqGroups.length > 0 && (
                  <p className="text-body text-ink-muted">
                    Pick one option per row. It's added to your inventory and equipped
                    automatically.
                  </p>
                )}
                {allEqGroups.map((g) => {
                  const key = `${g.source}:${g.groupIdx}`;
                  const current = bundleChoices[key] ?? g.bundles[0]?.key;
                  const currentBundle = g.bundles.find((b) => b.key === current);
                  return (
                    <fieldset key={key} className={`${cardClass} flex flex-col gap-2`}>
                      <legend className="sr-only">Equipment option</legend>
                      <span className="text-overline text-ink-muted uppercase">
                        {g.source === 'class' ? 'Class equipment' : 'Background equipment'}
                      </span>
                      {g.bundles.map((b) => (
                        <button
                          key={b.key}
                          type="button"
                          aria-pressed={current === b.key}
                          onClick={() => pickBundle(key, b.key)}
                          className={`${OPTION_IN_CARD} text-body`}
                        >
                          <span className="min-w-0">{b.label}</span>
                          <OptionCheck on={current === b.key} />
                        </button>
                      ))}
                      {/* Open slots ("any martial weapon") get a concrete picker. */}
                      {currentBundle?.items.map((item, idx) => {
                        if (item.equipmentType === undefined) return null;
                        const slotKey = `${key}:${idx}`;
                        const options = itemsForEquipmentType(
                          item.equipmentType,
                          baseitems,
                          itemEntities,
                          doc.rulesVersion,
                        ).sort((a, b) => String(a.name).localeCompare(String(b.name)));
                        if (options.length === 0) return null;
                        return (
                          // biome-ignore lint/a11y/noLabelWithoutControl: the Select inside is its control
                          <label key={slotKey} className="flex items-center gap-2">
                            <span className="shrink-0 text-caption text-ink-muted">
                              {item.label}: pick one
                            </span>
                            <div className="min-w-0 flex-1">
                              <Select
                                value={slotPicks[slotKey] ?? ''}
                                onChange={(e) => pickSlot(slotKey, e.target.value)}
                              >
                                <option value="" disabled>
                                  Choose…
                                </option>
                                {options.map((o) => (
                                  <option
                                    key={String(o.name)}
                                    value={`${String(o.name)}|${String(o.source ?? '')}`.toLowerCase()}
                                  >
                                    {String(o.name)}
                                  </option>
                                ))}
                              </Select>
                            </div>
                          </label>
                        );
                      })}
                    </fieldset>
                  );
                })}
                {fallback.length > 0 && (
                  <div className={`${cardClass} text-sm text-ink-muted`}>
                    <p className="mb-1 font-semibold text-ink">
                      Starting equipment (add manually in Inventory):
                    </p>
                    {fallback.map((s) => (
                      <p key={s}>• {s}</p>
                    ))}
                  </div>
                )}
              </>
            )}
            {(doc.equipment.length > 0 || startCoinCp > 0) && (
              <div className="rounded-control bg-heal-soft p-4 text-sm">
                <p className="mb-1 text-overline text-heal uppercase">You'll start with</p>
                <p className="text-ink-muted">
                  {[
                    ...doc.equipment.map(
                      (i) =>
                        `${i.ref?.name ?? i.custom?.name ?? '?'}${i.qty > 1 ? ` ×${i.qty}` : ''}`,
                    ),
                    ...(startCoinCp > 0 ? [coinLabel(startCoinCp)] : []),
                  ].join(' · ')}
                </p>
              </div>
            )}
          </div>
        );
      }

      case 'spells':
        return sheet !== null ? (
          <div className="flex flex-col gap-3">
            {spellsShort.length > 0 && (
              <p className={`${HINT} flex-col bg-guide-soft`} data-pending-choice="">
                {spellsShort.map((short) => (
                  <span key={short.className}>
                    {short.className}: {shortfallWords(short)} still to choose
                  </span>
                ))}
              </p>
            )}
            <SpellManager doc={doc} sheet={sheet} update={update} />
          </div>
        ) : null;

      case 'choices': {
        // Race, class, and background picks now live on their own steps. This
        // step is the catch-all for anything else a build generates — feat picks
        // (from an ASI) and other origins without their own screen.
        const isOther = onStep('choices');
        const hasOther =
          sheet !== null &&
          (sheet.pending.some((p) => isOther(p.origin) && listsPick(p)) ||
            sheet.resolvedChoices.some((r) => isOther(r.prompt.origin)));
        return (
          <div className="flex flex-col gap-3">
            {/* Nothing of its own, with picks waiting elsewhere: say where,
                rather than that nothing is left (review item 3). */}
            {!hasOther && waiting.length > 0 && (
              <div className={`${HINT} flex-col bg-guide-soft`}>
                <span>Nothing to pick on this step. Still to choose:</span>
                <span className="flex flex-wrap gap-2">
                  {waiting.map((w) => (
                    <Button
                      key={w.step}
                      variant="outline"
                      size="sm"
                      onClick={() => navStep(w.step)}
                    >
                      {STEP_LABELS[w.step]}: {w.count}
                    </Button>
                  ))}
                </span>
              </div>
            )}
            {!hasOther && waiting.length === 0 && (
              <p className={`${HINT} bg-heal-soft`}>
                <Check size={18} aria-hidden className="mt-0.5 shrink-0 text-heal" />
                <span>
                  Nothing else to decide here: your skills, languages, and other picks live on the
                  Class, Species, and Background steps.
                </span>
              </p>
            )}
            {sheet !== null && (
              <OriginChoices
                sheet={sheet}
                doc={doc}
                update={update}
                registry={registry}
                stage={pickStage}
                match={isOther}
              />
            )}
          </div>
        );
      }

      case 'review': {
        const create = async () => {
          // A second tap would start a second unwind, and two queued pops can
          // walk right out of the app.
          if (creating.current) return;
          creating.current = true;
          applyStaged();
          const final = structuredClone(latest.current.doc);
          if (final.name.trim() === '') final.name = 'Unnamed hero';
          // From the build as saved, held picks included (a Tough feat).
          final.play.currentHp = ctx !== null ? deriveSheet(final, ctx).maxHp.value : 0;
          setOpening(final.name);
          let created: CharacterDoc;
          try {
            // Never over another character: a duplicated tab carries this
            // draft's id too, and the second to create gets a fresh one.
            created = await characterRepo.create(final);
          } catch (err) {
            creating.current = false;
            setOpening(null);
            notifyFailure('Create', err);
            return;
          }
          clearDraft();
          // Left while the save was in flight: the character is saved, and
          // the page the player went to is not this flow's to replace.
          if (!live.current.mounted) return;
          await replaceWizardWith(
            navigate,
            wizardDepth(live.current.location.state),
            `/c/${created.id}`,
          );
        };
        // Everything a new player might have missed, each one tap from its fix.
        const issues: Array<{ key: string; text: string; step: Step }> = [];
        if (doc.classes.length === 0) {
          issues.push({ key: 'class', text: 'No class picked yet', step: 'class' });
        }
        const abilityProblem = abilityIssue(doc.abilities);
        if (abilityProblem !== undefined) {
          issues.push({ key: 'abilities', text: abilityProblem, step: 'abilities' });
        }
        if (allEqGroups.length > 0 && doc.equipment.length === 0 && !hasCoin(doc)) {
          issues.push({ key: 'equipment', text: 'No starting equipment', step: 'equipment' });
        }
        if (
          doc.classes.length > 0 &&
          sheet !== null &&
          !sheet.attacks.some((a) => a.label !== 'Unarmed Strike')
        ) {
          issues.push({
            key: 'weapon',
            text: 'No weapon: only Unarmed Strike',
            step: 'equipment',
          });
        }
        if (missingSubrace && doc.race !== undefined) {
          issues.push({
            key: 'subrace',
            text: `No subrace picked for ${doc.race.name}`,
            step: 'species',
          });
        }
        for (const short of spellsShort) {
          issues.push({
            key: `spells:${short.className}`,
            text: `${short.className}: ${shortfallWords(short)} still to choose`,
            step: 'spells',
          });
        }
        // One fix per step with picks waiting, each leading to where they are.
        for (const { step: s, count } of enginePending) {
          issues.push({
            key: `choices:${s}`,
            text: `${count} choice${count > 1 ? 's' : ''} still pending on ${STEP_LABELS[s]}`,
            step: s,
          });
        }
        return (
          <div className="flex flex-col gap-4">
            {/* An empty name is a choice still to make, so it takes the guide's
                edge rather than an error's. */}
            <TextField
              label="Name"
              value={doc.name}
              onChange={(e) => update((d) => void (d.name = e.target.value))}
              placeholder="For example, Thorin"
              className={doc.name.trim() === '' ? 'ring ring-guide' : undefined}
            />

            {/* Who you built */}
            <div className={cardClass}>
              <p className="font-display text-title-card">
                {raceDisplayName(doc.race, doc.subrace) ?? 'No species'} ·{' '}
                {doc.classes
                  .map(
                    (c) =>
                      `${c.ref.name} ${c.levels}${c.subclass !== undefined ? ` (${c.subclass.name})` : ''}`,
                  )
                  .join(' / ') || 'no class'}
                {doc.background !== undefined ? ` · ${doc.background.name}` : ''}
              </p>
              <div className="mt-2 flex flex-col gap-1 text-caption text-ink-muted">
                {(sheet?.languages.length ?? 0) > 0 && (
                  <p>Languages: {sheet?.languages.join(', ')}</p>
                )}
                {(sheet?.resists.length ?? 0) > 0 && (
                  <p>
                    Resistances: {[...new Set(sheet?.resists.map((r) => r.damageType))].join(', ')}
                  </p>
                )}
                {doc.equipment.length > 0 && (
                  <p>
                    Gear:{' '}
                    {doc.equipment
                      .map(
                        (i) =>
                          `${i.ref?.name ?? i.custom?.name ?? '?'}${i.qty > 1 ? ` ×${i.qty}` : ''}`,
                      )
                      .join(', ')}
                  </p>
                )}
                {currencyCp(doc.play.currency) > 0 && (
                  <p>Starting gold: {coinLabel(currencyCp(doc.play.currency))}</p>
                )}
              </div>
            </div>

            {sheet !== null && (
              <div className="grid grid-cols-3 gap-2 text-center">
                {(
                  [
                    ['HP', sheet.maxHp.value],
                    ['AC', sheet.ac.value],
                    ['Initiative', signed(sheet.initiative.value)],
                    ['Prof', `+${sheet.profBonus.value}`],
                    ['Speed', `${sheet.speedWalk.value} ft`],
                    ['Passive Per.', sheet.passivePerception.value],
                  ] as const
                ).map(([label, v]) => (
                  <div
                    key={label}
                    className="cg-card rounded-card bg-surface p-3 shadow-card ring ring-line ring-inset"
                  >
                    <div className="text-stat tabular-nums">{v}</div>
                    <div className="text-caption text-ink-muted">{label}</div>
                  </div>
                ))}
              </div>
            )}

            {issues.length > 0 && (
              <div className="flex flex-col gap-1.5">
                {issues.map((issue) => (
                  <button
                    key={issue.key}
                    type="button"
                    onClick={() => navStep(issue.step)}
                    className="flex min-h-tap items-center justify-between gap-2 rounded-control bg-guide-soft px-3 py-2.5 text-left text-sm transition-colors duration-120 hover:brightness-108"
                  >
                    <span>{issue.text}</span>
                    <span className="inline-flex shrink-0 items-center gap-0.5 font-bold text-guide">
                      Fix <ChevronRight size={16} aria-hidden="true" />
                    </span>
                  </button>
                ))}
              </div>
            )}

            {sheet !== null && sheet.warnings.length > 0 && (
              <details className={`${cardClass} text-caption text-ink-muted`}>
                <summary className="cursor-pointer text-body">
                  {sheet.warnings.length} note
                  {sheet.warnings.length > 1 ? 's' : ''}
                </summary>
                {sheet.warnings.map((w) => (
                  <p key={w} className="mt-1">
                    • {w}
                  </p>
                ))}
              </details>
            )}
            {/* The full numbers, abilities to skills, as the sheet will show them.
                Below the fixes, so a long list never pushes those out of view. */}
            {sheet !== null && <ReviewStats sheet={sheet} />}

            <Button variant="brand" size="lg" onClick={() => void create()}>
              <Check size={18} aria-hidden />
              <span>
                Create character
                {issues.length > 0 ? ' anyway' : ''}
              </span>
            </Button>
          </div>
        );
      }
    }
  };

  return (
    <main className="flex flex-1 flex-col gap-4 p-4">
      {header}

      {continuing && (
        <p className="flex items-start gap-2 rounded-control bg-surface-raised px-3 py-2 text-sm text-ink-muted">
          {/* The icon keeps to the first line while a long name wraps. */}
          <History size={16} aria-hidden className="mt-0.5 shrink-0" />
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>
              Continuing your unfinished character,{' '}
              <strong className="text-ink">{draftSummary(doc)}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={startOver}
              className="font-semibold text-ink underline underline-offset-3"
            >
              Start over
            </button>
          </span>
        </p>
      )}

      {/* Live summary bar: the "like a game" feedback loop. Choices still to
          make are the guide's gold (DS-001), and jump to where they wait. */}
      {sheet !== null && doc.classes.length > 0 && (
        <div className="flex min-h-10 flex-wrap items-center gap-x-4 gap-y-1 rounded-control bg-surface px-3 py-2 text-caption text-ink-muted shadow-card tabular-nums ring ring-line ring-inset">
          <span>
            HP <strong className="text-ink">{sheet.maxHp.value}</strong>
          </span>
          <span>
            AC <strong className="text-ink">{sheet.ac.value}</strong>
          </span>
          <span>
            Init <strong className="text-ink">{signed(sheet.initiative.value)}</strong>
          </span>
          {pendingTarget !== undefined && (
            <button
              type="button"
              onClick={showPending}
              className="-my-2 ml-auto inline-flex min-h-tap items-center gap-1 font-bold text-guide"
              aria-label={`${toChoose} to choose: ${pendingHere ? 'show the first on this step' : `go to the ${STEP_LABELS[pendingTarget]} step`}`}
              title={
                pendingHere
                  ? 'Picks still to make are on this step'
                  : `Picks still to make are on the ${STEP_LABELS[pendingTarget]} step`
              }
            >
              {toChoose} to choose <ChevronRight size={16} aria-hidden />
            </button>
          )}
        </div>
      )}

      <EntitySourcesContext value={entitySources}>{stepBody()}</EntitySourcesContext>

      <Sheet.Root open={sourcesOpen} onOpenChange={setSourcesOpen}>
        <Sheet.Portal>
          <Sheet.Scrim />
          <Sheet.Panel
            aria-describedby={undefined}
            className="flex max-h-[85dvh] flex-col"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              const target =
                sourcesReturnFocus.current?.isConnected === true
                  ? sourcesReturnFocus.current
                  : sourcesTriggerRef.current;
              sourcesReturnFocus.current = null;
              target?.focus();
            }}
          >
            <Sheet.Heading close>Character sources</Sheet.Heading>
            <Sheet.Body>
              {sourcesOpen && (
                <CharacterSourcesBody doc={doc} sheet={sheet} update={update} showChecklist />
              )}
            </Sheet.Body>
            <Sheet.CloseButton />
          </Sheet.Panel>
        </Sheet.Portal>
      </Sheet.Root>

      {/* Room for the fixed block below, measured so a long undo line fits.
          A short screen (a phone on its side, 200% text) has the block in
          the page instead, so it needs no room. */}
      <div
        aria-hidden="true"
        className="shrink-0 [@media(max-height:30rem)]:hidden"
        style={{ height: bottomHeight }}
      />

      {/* The undo line rides on top of the step navigation, in the same fixed
          block, so the bar never covers it and it stays in reach while the
          step scrolls. On a short screen the navigation would take a fifth
          of it or more, so the two join the page after the step: Back and
          Next at the end, and only the undo line, while it shows, pinned to
          the bottom, where it settles just above them. */}
      <div
        ref={setBottomBlock}
        className="fixed inset-x-0 bottom-0 flex flex-col [@media(max-height:30rem)]:contents"
      >
        <div
          ref={undoLine}
          className={`[@media(max-height:30rem)]:sticky [@media(max-height:30rem)]:bottom-0 ${
            undoShown ? 'mx-auto w-full max-w-5xl px-3 pb-2' : ''
          }`}
        >
          <UndoBar
            pending={undo.pending}
            undone={undo.undone}
            onUndo={() => void undo.run()}
            focusRequest={undoFocus}
          />
        </div>
        {/* Step navigation: a ghost Back beside the one primary Next (DS-001),
            above the safe area. Next names the step it goes to, as that
            step's heading does, so a press never lands somewhere unsaid. */}
        {/* The bar runs the full width; its buttons line up with the step's
            cards, which the app keeps to max-w-5xl. */}
        <nav className="border-line border-t bg-bg pt-3 pb-[max(env(safe-area-inset-bottom),0.75rem)]">
          <div className="mx-auto flex w-full max-w-5xl gap-2 px-4 [@media(max-height:30rem)]:px-0">
            <Button
              variant="ghost"
              size="lg"
              disabled={stepIdx === 0}
              onClick={() => {
                const prev = order[stepIdx - 1];
                if (prev !== undefined) navStep(prev);
              }}
            >
              <ArrowLeft size={18} aria-hidden /> Back
            </Button>
            {nextStep !== undefined && (
              <Button
                variant="brand"
                size="lg"
                onClick={() => navStep(nextStep)}
                className="flex-1"
              >
                Next: {STEP_LABELS[nextStep]} <ArrowRight size={18} aria-hidden />
              </Button>
            )}
          </div>
        </nav>
      </div>
    </main>
  );
}
