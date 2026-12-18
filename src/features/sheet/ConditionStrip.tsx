import {
  AlertTriangle,
  ChevronsDown,
  ChevronsUp,
  CircleAlert,
  PencilLine,
  Plus,
  Search,
  ShieldCheck,
  Undo2,
  X,
} from 'lucide-react';
import {
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { EntriesView } from '@/data5e/entries/renderEntries';
import { useRegistry } from '@/data5e/hooks';
import { pickForVersion } from '@/data5e/rulesVersion';
import { conditionMechanics, isBuiltInCondition } from '@/engine/conditions';
import { BARDIC_DICE, type BardicDie, bardicEffect } from '@/engine/curated/namedEffects';
import {
  applyEffect,
  conditionEnded,
  conditionEndings,
  conditionsMoved,
  endEffect,
  type HpLimits,
  keepHigherTemp,
  knockedOut,
  restoreEffect,
  setEffectOff,
} from '@/engine/effectLife';
import type {
  ActiveEffect,
  CharacterDoc,
  DerivedSheet,
  KeptEffect,
  PlayState,
} from '@/engine/types';
import { CONDITIONS, conditionEffect } from '@/play/conditionEffects';
import {
  andList,
  countedInstead,
  effectMark,
  effectsInPlay,
  effectWay,
  hpLimits,
  immunityTo,
  lastsLine,
  partLine,
  withMoments,
} from '@/play/effectsInPlay';
import { exhaustionLevel, setExhaustionLevel } from '@/play/exhaustion';
import { announce } from '@/stores/announcer';
import type { DocUpdater } from '@/stores/characterSession';
import { conditionSheetStore } from '@/stores/conditionSheet';
import { type Notice, notify } from '@/stores/notices';
import { Button } from '@/ui/Button';
import { Chip } from '@/ui/Chip';
import { DecodeBoundary } from '@/ui/DecodeBoundary';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { focusSheetOnTouch, Sheet, touchScreen } from '@/ui/sheet';
import { fieldClass } from '@/ui/TextField';
import { ToggleChip } from '@/ui/ToggleChip';
import type { EffectTab, ReturnTo } from './EffectFinder';
import { ExhaustionStepper } from './ExhaustionStepper';
import { forget, keepOn } from './keptList';
import { answersTo, STARTERS, starterEffect } from './namedStarts';
import { useConditionEntry } from './useConditionEntry';

type Condition = CharacterDoc['play']['conditions'][number];

/** A chip's words: "Poisoned", and exhaustion with its level, "Exhausted 2". */
export function conditionLabel(c: Condition): { name: string; level?: number } {
  if (c.id === 'Exhaustion') return { name: 'Exhausted', level: c.level };
  return { name: c.id, level: c.level };
}

/**
 * The search under + Effect, with the table it reads: a chunk of its own,
 * fetched as the Effects sheet opens, so the sheet's first load stays flat.
 */
const loadFinder = () => import('./EffectFinder');
const EffectFinder = lazy(loadFinder);

/** The sheet tabs by their route segment ('' is Play), each leading + Effect with its own effects. */
const EFFECT_TABS: Readonly<Record<string, EffectTab>> = {
  '': 'play',
  stats: 'stats',
  spells: 'spells',
  inventory: 'items',
  features: 'features',
};

/** The tab whose effects + Effect leads with, by its route segment; none for another. */
export function effectTab(segment: string): EffectTab | undefined {
  return Object.hasOwn(EFFECT_TABS, segment) ? EFFECT_TABS[segment] : undefined;
}

/** Folds case and quote marks, as the effect search does. */
const fold = (s: string) => s.toLowerCase().replace(/[’'`]/g, '').replace(/\s+/g, ' ').trim();

/**
 * The conditions a search's words find, by name: all of it, then its start,
 * then anywhere in it, so "blind" finds Blinded and "poison" Poisoned. An empty
 * search finds none. Exhaustion, which has a stepper rather than a chip, is
 * found by the start of "exhaustion" or "exhausted".
 */
export function conditionsMatching(
  names: readonly string[],
  query: string,
): { names: string[]; exhaustion: boolean } {
  const q = fold(query);
  if (q === '') return { names: [], exhaustion: false };
  const rank = (name: string) => (name === q ? 0 : name.startsWith(q) ? 1 : 2);
  const found = names
    .map((name) => ({ name, folded: fold(name) }))
    .filter((x) => x.folded.includes(q))
    .sort((a, b) => rank(a.folded) - rank(b.folded))
    .map((x) => x.name);
  // A word's start, as a name's: "on" is no search for Exhaustion.
  return { names: found, exhaustion: ['exhaustion', 'exhausted'].some((w) => w.startsWith(q)) };
}

/** Where focus lands when nothing nearer is left: the sheet's title, which takes it. */
const sheetTitle = () => document.getElementById('sheet-title');

/**
 * How long after a sheet closes the chips play what changed under it. vaul's
 * slide takes 500ms, but its curve has cleared most of the page by now, so the
 * arrival is seen rather than spent behind the sheet.
 */
const SHEET_CLEARS_MS = 300;

/** A chip in the strip: its name opens its sheet, its x takes it away. */
const CHIP = 'flex h-8 shrink-0 items-center rounded-pill bg-surface-raised';
/**
 * A debuff's chip while it counts: a homebrew condition, unless it only helps,
 * or an effect in play that only hinders. The red edge of the numbers it
 * lowered, around the chip, with its chevrons down.
 */
const DEBUFF = 'ring-[1.5px] ring-danger ring-inset';
const CHIP_NAME =
  '-my-1.5 flex min-h-tap items-center gap-1.5 whitespace-nowrap rounded-l-full pl-3 text-ink text-label underline-offset-2 [--tap-inset:0.375rem] hover:underline';
const CHIP_X =
  'tap -my-1.5 -mr-1.5 rounded-full text-ink-muted [--tap-inset:0.625rem] hover:text-ink';

/**
 * The condition `id` just came on in this draft: what it ends goes
 * (concentration, Rage; see `conditionEndings`), its moments fire, and the
 * notice says so. Null when nothing ended and no moment did anything.
 */
function settleCondition(
  d: CharacterDoc,
  id: string,
  hp: HpLimits | null,
  came: 'added' | 'switchedOn' = 'added',
): Notice | null {
  if (hp === null) return null;
  const focus = d.play.concentratingOn?.label;
  const { ended, moments } = conditionEndings(d.play, id, hp, came);
  const gone = ended.length === 0 ? [] : [`Ended ${andList(ended)}`];
  if (focus !== undefined && d.play.concentratingOn === undefined) {
    const notice: Notice = {
      title: 'Concentration broken',
      detail: [focus, id, ...gone].join(' · '),
      tone: 'warn',
    };
    return withMoments(notice, moments);
  }
  const notice: Notice | null =
    ended.length === 0 ? null : { title: `Ended ${andList(ended)}`, detail: id, tone: 'warn' };
  return withMoments(notice, moments);
}

/**
 * The condition `was` just came off in this draft (`before` is the list as it
 * was): the maximum it moved comes back, and its moments fire, switched off or
 * not, as its `conditionAdded` ones fired when it was added. The notice says
 * what they did, or null.
 */
function settleEnded(
  d: CharacterDoc,
  was: Condition | undefined,
  hp: HpLimits | null,
  before: readonly Condition[],
): Notice | null {
  if (hp === null || was === undefined) return null;
  return withMoments(null, conditionEnded(d.play, was.id, hp, before).moments);
}

/** The conditions as they are, kept before a change to the draft. */
const snapshot = (d: CharacterDoc): Condition[] => d.play.conditions.map((x) => ({ ...x }));

/** The limits with no moments in force. */
function withoutMoments(hp: HpLimits): HpLimits {
  const { moments: _moments, ...rest } = hp;
  return rest;
}

/** "You cannot be poisoned: Periapt of Proof against Poison." */
const cannotBe = (id: string, by: readonly string[]) =>
  `You cannot be ${id.toLowerCase()}: ${by.join(', ')}.`;

/** A chip in On you now, as it was when the sheet's main view was last entered. */
type HeldRow =
  | { kind: 'condition'; key: string; was: Condition }
  | { kind: 'effect'; key: string; was: ActiveEffect };

/** A held chip with what answers to it now; none once it has ended. */
type OnNow =
  | { kind: 'condition'; key: string; was: Condition; live: Condition | undefined }
  | { kind: 'effect'; key: string; was: ActiveEffect; live: ActiveEffect | undefined };

/** What is on, as On you now holds it: the conditions in the strip's order, then the effects. */
const heldRows = (
  conditions: readonly Condition[],
  effects: readonly ActiveEffect[],
): HeldRow[] => [
  ...conditions.map((c): HeldRow => ({ kind: 'condition', key: `c:${c.id}`, was: { ...c } })),
  ...effects.map((e): HeldRow => ({ kind: 'effect', key: `e:${e.id}`, was: structuredClone(e) })),
];

const lower = (s: string) => s.trim().toLowerCase();

/**
 * Each held chip with what answers to it now: a condition by its id, an
 * effect by its id, else by its name among the effects no other held chip
 * has by id. A starter made again has a new id, so Bless ended and tapped on
 * again is the held Bless, on again.
 */
function matchHeld(
  held: readonly HeldRow[],
  conditions: readonly Condition[],
  effects: readonly ActiveEffect[],
): OnNow[] {
  const ids = new Set(effects.map((e) => e.id));
  const claimed = new Set(
    held.flatMap((r) => (r.kind === 'effect' && ids.has(r.was.id) ? [r.was.id] : [])),
  );
  return held.map((r): OnNow => {
    if (r.kind === 'condition') {
      return { ...r, live: conditions.find((c) => c.id === r.was.id) };
    }
    const live =
      effects.find((e) => e.id === r.was.id) ??
      effects.find((e) => !claimed.has(e.id) && lower(e.name) === lower(r.was.name));
    if (live !== undefined) claimed.add(live.id);
    return { ...r, live };
  });
}

/**
 * A held chip's last live self, which it draws once ended, and what Put back
 * restores: the entry as stored (with any part this version cannot read), its
 * place in the stored list, and, for an effect, the concentration held then.
 */
interface Seen {
  live: Condition | ActiveEffect;
  stored: unknown;
  at: number;
  focus: PlayState['concentratingOn'];
}

/** The place in a stored list of the entry with this id, or -1. */
const indexOf = (list: readonly unknown[], id: string) =>
  list.findIndex((x) => x !== null && typeof x === 'object' && (x as { id?: unknown }).id === id);

/** The entry of a stored list with this id, and its place there; none, and the end. */
function storedAt(list: readonly unknown[], id: string): { stored: unknown; at: number } {
  const at = indexOf(list, id);
  return at < 0 ? { stored: undefined, at: list.length } : { stored: list[at], at };
}

/**
 * Where a held chip's entry goes back in the stored list: after the nearest
 * chip of its kind before it in On you now that is on, else before the nearest
 * after it, else at the place it ended at. Put back in any order, the chips
 * come back in the order they were in.
 */
function placeOf(rows: readonly OnNow[], row: OnNow, list: readonly unknown[], at: number): number {
  const same = rows.filter((r) => r.kind === row.kind);
  const i = same.findIndex((r) => r.key === row.key);
  const where = (r: OnNow | undefined) => (r?.live === undefined ? -1 : indexOf(list, r.live.id));
  for (let j = i - 1; j >= 0; j -= 1) {
    const k = where(same[j]);
    if (k >= 0) return k + 1;
  }
  for (let j = i + 1; j < same.length; j += 1) {
    const k = where(same[j]);
    if (k >= 0) return k;
  }
  return Math.min(at, list.length);
}

/**
 * How long after a chip in On you now changes (ended, or put back) its button
 * ignores a tap: Put back is where the x was, and the x where Put back was, so
 * a double tap cannot undo what its first tap did.
 */
export const PUT_BACK_AFTER_MS = 500;

/**
 * The effect strip (the buffs canvas, Strip A): what is on the character now,
 * in sight on every sheet tab, directly under the header and sticky with it.
 * Conditions come first, then what is helping (Bless, Rage): the mark tells
 * them apart, an alert for a condition and the die or a lift for a help, not
 * only the colour.
 *
 * Each is a `surface-raised` chip: its name opens a sheet with what it does,
 * and its x removes it. A condition's sheet also switches its effects off and
 * on: a ruling at the table that it does not apply for now, which leaves it
 * listed (the chip says "off") but takes it out of every roll, speed and hit
 * point the sheet works out. One the character is immune to is held off the
 * same way, with a shield and the reason instead of the switch. An effect's
 * sheet says what it does and switches it off too.
 *
 * The row scrolls sideways when full; its end stays put, says how many chips
 * are out of sight, and opens the sheet that holds every one of them, with
 * every condition and the exhaustion stepper. With nothing on, the end stays
 * by itself, + Effect, on every tab: Build, which edits the character rather
 * than plays it, does not mount the strip.
 *
 * That sheet (the compact effects sheet) puts the search first, then On you
 * now: every chip on the strip, each with its x. The row holds what was on
 * when its view was entered, so nothing under it moves while the player taps:
 * one ended stays, struck through, with Put back, and one put on below joins
 * it only when the view is entered again (the sheet opened, an effect landed,
 * Back, a search cleared). Then the character's own effects of the tab it was
 * opened on (the rolls and casting canvas, Effects C) and Browse all, a page
 * of the tab's whole list; the starters under Helping you; Conditions, A to
 * Z; Exhaustion; and Describe an effect. Search still finds every effect and
 * condition, with the free rules note under what it found.
 *
 * The sheets stay mounted here rather than in a chip, so a chip that goes away
 * (its condition removed in the picker, or Exhaustion stepped down to 0 in its
 * own sheet) does not take an open sheet with it. Each puts focus back where it
 * was opened from, or the nearest thing still there.
 */
export function ConditionStrip({
  doc,
  sheet,
  update,
  tab,
  leading,
}: {
  doc: CharacterDoc;
  /** The derived sheet: what the character is immune to, and their HP maximum. */
  sheet: DerivedSheet | null;
  update: DocUpdater;
  /** The sheet tab it is on, by its route segment ('' is Play): its effects lead the sheet. */
  tab: string;
  /**
   * A control at the row's start, outside the list and the part that scrolls
   * (the HP button, on a phone). The row is then a container, so the control
   * can size itself to the room the row has.
   */
  leading?: ReactNode;
}) {
  const conditions = doc.play.conditions;
  const effects = effectsInPlay(doc.play);
  const edition = doc.rulesVersion;
  const immune = sheet?.conditionImmunities ?? [];
  const registry = useRegistry();
  const row = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const names = useRef(new Map<string, HTMLButtonElement>());
  // The condition or effect whose sheet is open, kept while it closes.
  const [shown, setShown] = useState<{ kind: 'condition' | 'effect'; id: string } | null>(null);
  // The shown effect as last seen, so one that ends (Remove it) still fills its
  // sheet while the sheet slides away.
  const lastEffect = useRef<ActiveEffect | undefined>(undefined);
  const [infoOpen, setInfoOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  // What + Effect's search holds: the words typed, and the result opened.
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  // A description being made, by the name it started with; none otherwise.
  const [describing, setDescribing] = useState<string | null>(null);
  // The Browse page of the tab's whole list shows in the main view's place,
  // and where focus goes as the tab's list or that page comes back.
  const [browsing, setBrowsing] = useState(false);
  const leadRow = useRef<ReturnTo | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const toSearch = useRef(false);
  const finding = query.trim() !== '' || picked !== null || describing !== null;
  // On you now holds what was on when the main view (nothing typed, no entry
  // or page open) was last entered: taken again only as the view is entered,
  // never on a tap inside it. Each chip's last live self is what Put back
  // restores (`Seen`); when it ended, which Put back waits out, and when it
  // was put back, which its x waits out.
  const mainView = pickerOpen && !browsing && !finding;
  const [held, setHeld] = useState<HeldRow[]>([]);
  const [inMain, setInMain] = useState(false);
  const lastSeen = useRef(new Map<string, Seen>());
  const endedAt = useRef(new Map<string, number>());
  const backAt = useRef(new Map<string, number>());
  if (mainView !== inMain) {
    setInMain(mainView);
    if (mainView) {
      setHeld(heldRows(conditions, effects));
      lastSeen.current.clear();
      endedAt.current.clear();
      backAt.current.clear();
    }
  }
  const tooSoon = (since: Map<string, number>, key: string) =>
    Date.now() - (since.get(key) ?? Number.NEGATIVE_INFINITY) < PUT_BACK_AFTER_MS;
  // A removed chip's place: focus goes to the chip now there, the one before
  // it if it was the last, the end of the strip if none is left, then the title.
  const refocus = useRef<number | null>(null);
  // How many chips are out of sight, for the end of the strip to say.
  const [hidden, setHidden] = useState(0);
  // A condition the character cannot have, tapped in the picker: the line saying why.
  const [refused, setRefused] = useState<string | null>(null);
  const refuseTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(refuseTimer.current), []);
  const clearRefused = () => {
    clearTimeout(refuseTimer.current);
    setRefused(null);
  };
  // Every way the picker closes (swiped, Esc, Apply death) leaves it as new.
  const closePicker = () => {
    setPickerOpen(false);
    clearRefused();
    setQuery('');
    setPicked(null);
    setDescribing(null);
    setBrowsing(false);
    leadRow.current = null;
  };
  useEffect(() => {
    if (pickerOpen) void loadFinder();
  }, [pickerOpen]);

  // Tells the attack chips a change is being made over them (conditionSheet.ts).
  const sheetOpen = infoOpen || pickerOpen;
  useEffect(() => {
    if (sheetOpen) {
      conditionSheetStore.setState({ open: true });
      return;
    }
    const timer = setTimeout(() => conditionSheetStore.setState({ open: false }), SHEET_CLEARS_MS);
    return () => clearTimeout(timer);
  }, [sheetOpen]);
  useEffect(() => () => conditionSheetStore.setState({ open: false }), []);

  const starterHeld = new Map<string, ActiveEffect>();
  for (const st of STARTERS) {
    const held = effects.find((e) => answersTo(e, st.name));
    if (held !== undefined) starterHeld.set(st.name, held);
  }
  const bardic = starterHeld.get('Bardic Inspiration');
  const bardicDie = bardicDieOf(bardic);

  const chipCount = conditions.length + effects.length;
  const lead = effectTab(tab);
  useLayoutEffect(() => {
    const at = refocus.current;
    if (at === null) return;
    refocus.current = null;
    const next =
      list.current?.querySelectorAll<HTMLButtonElement>('[data-remove]')[
        Math.min(at, chipCount - 1)
      ];
    (next ?? add.current ?? sheetTitle())?.focus();
  }, [chipCount]);

  const measure = useCallback(() => {
    const strip = row.current;
    const end = add.current;
    if (strip === null || end === null) return;
    const left = strip.getBoundingClientRect().left;
    const edge = end.getBoundingClientRect().left;
    let n = 0;
    for (const chip of strip.querySelectorAll('li')) {
      const r = chip.getBoundingClientRect();
      if (r.right > edge + 1 || r.left < left - 1) n += 1;
    }
    setHidden(n);
  }, []);
  useLayoutEffect(measure);
  useEffect(() => {
    const strip = row.current;
    if (strip === null || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(strip);
    return () => watch.disconnect();
  }, [measure]);

  const conditionEntry = useConditionEntry(registry, edition);
  const limits = () => (sheet === null ? null : hpLimits(sheet, edition, conditionEntry));
  const toggle = (id: string) => {
    const has = conditions.some((x) => x.id === id);
    const by = immunityTo(id, immune);
    // One the character cannot have is not added: the picker says why, which
    // is the moment to tell the DM. One already on can still come off.
    if (!has && by.length > 0) {
      clearTimeout(refuseTimer.current);
      setRefused(null);
      // Emptied first, so a second tap is read out as well.
      refuseTimer.current = setTimeout(() => setRefused(cannotBe(id, by)), 60);
      return;
    }
    clearRefused();
    const hp = limits();
    let notice: Notice | null = null;
    update((d) => {
      const idx = d.play.conditions.findIndex((x) => x.id === id);
      if (idx === -1) {
        d.play.conditions.push({ id });
        notice = settleCondition(d, id, hp);
      } else {
        const before = snapshot(d);
        const [was] = d.play.conditions.splice(idx, 1);
        notice = settleEnded(d, was, hp, before);
      }
    });
    if (notice !== null) notify(notice);
  };
  /**
   * Take a condition off. From the strip, `index` is its chip's place, where
   * focus goes next; from the sheet, focus stays where it is.
   */
  const remove = (id: string, index?: number) => {
    if (index !== undefined) refocus.current = index;
    const hp = limits();
    let notice: Notice | null = null;
    update((d) => {
      const before = snapshot(d);
      const was = d.play.conditions.find((x) => x.id === id);
      d.play.conditions = d.play.conditions.filter((x) => x.id !== id);
      notice = settleEnded(d, was, hp, before);
    });
    if (notice !== null) notify(notice);
  };
  const end = (effect: ActiveEffect, index?: number) => {
    const hp = limits();
    if (hp === null) return;
    if (index !== undefined) refocus.current = index;
    update((d) => void endEffect(d.play, effect.id, hp), `Ended ${effect.name}`);
  };
  /** Put an effect in play, or change one already there (the bard's die). */
  const put = (effect: ActiveEffect) => {
    const hp = limits();
    if (hp === null) return;
    update((d) => void applyEffect(d.play, effect, hp));
  };
  /** A starter's chip, not yet in play: add it. */
  const start = (name: string) => {
    const effect = starterEffect(name, edition);
    if (effect !== undefined) put(effect);
  };
  /**
   * A search result lands: your own concentration spell (Blur) is what you
   * concentrate on now, which ends the last one (`applyEffect` sees to both);
   * temporary hit points it gives go when it ends. A description kept goes on
   * the character's list for its search next time. The search starts over,
   * ready for the next.
   */
  const land = (effect: ActiveEffect, tempHp?: number, kept?: KeptEffect) => {
    const hp = limits();
    if (hp === null) return;
    update((d) => {
      applyEffect(d.play, effect, hp);
      if (tempHp !== undefined) keepHigherTemp(d.play, tempHp, effect.id);
      if (kept !== undefined) d.keptEffects = keepOn(d.keptEffects, kept);
    }, `Added ${effect.name}`);
    setPicked(null);
    setDescribing(null);
    setQuery('');
    setBrowsing(false);
    announce(`${effect.name} added`);
    leadRow.current = null;
    toSearch.current = true;
  };
  const pick = (id: string | null) => {
    setPicked(id);
    // Back from an entry goes to the words that found it; one the tab's own
    // list or its Browse page opened then puts focus on its row there, when
    // it is still listed.
    if (id === null) toSearch.current = true;
  };
  /** An entry opened from the tab's own list or its Browse page, which Back returns to. */
  const pickLead = (id: string | null) => {
    leadRow.current = id === null ? null : { to: 'entry', id };
    setPicked(id);
  };
  /** Open the Browse page, focus on its title, or go back from it to its row. */
  const browse = (open: boolean) => {
    leadRow.current = { to: open ? 'browse page' : 'browse all' };
    setBrowsing(open);
  };
  const takeLeadRow = () => {
    const to = leadRow.current;
    leadRow.current = null;
    return to;
  };
  const describe = (name: string | null) => {
    setDescribing(name);
    // Back from a description goes to the words, as from an entry.
    if (name === null) toSearch.current = true;
  };
  /** A kept description, taken off the list: the search no longer finds it. */
  // The name is the one the search showed, not read again from the stored list.
  const forgetKept = (id: string, name: string) => {
    update((d) => {
      const left = forget(d.keptEffects, id);
      if (left === undefined) delete d.keptEffects;
      else d.keptEffects = left;
    }, `Forgot ${name}`);
    setPicked(null);
    toSearch.current = true;
    announce(`${name} forgotten`);
  };
  // The search field comes back once the entry gives way, and focus goes to
  // it; on a touch screen to the sheet, as when it opened, so no keyboard
  // rises over the lists unasked.
  useLayoutEffect(() => {
    if (!toSearch.current || picked !== null || describing !== null) return;
    toSearch.current = false;
    (touchScreen() ? panel.current : search.current)?.focus();
  });
  const switchEffect = (effect: ActiveEffect, on: boolean) => {
    const hp = limits();
    if (hp === null) return;
    update((d) => void setEffectOff(d.play, effect.id, !on, hp));
  };
  const setExhaustion = (level: number) => {
    const hp = limits();
    let notice: Notice | null = null;
    update((d) => {
      const before = snapshot(d);
      const wasOn = before.find((x) => x.id === 'Exhaustion');
      setExhaustionLevel(d.play.conditions, level);
      const on = d.play.conditions.some((x) => x.id === 'Exhaustion');
      // Coming on from none, or going to none, is a condition added or ended.
      if (wasOn === undefined && on) notice = settleCondition(d, 'Exhaustion', hp);
      else if (wasOn !== undefined && !on) notice = settleEnded(d, wasOn, hp, before);
    });
    if (notice !== null) notify(notice);
  };
  const setApplied = (id: string, applied: boolean) => {
    const hp = limits();
    let notice: Notice | null = null;
    update((d) => {
      const c = d.play.conditions.find((x) => x.id === id);
      if (c === undefined) return;
      if (applied) {
        delete c.ignored;
        // Switched back on, it is no new condition: what it ends goes, no
        // moment fires, and a maximum it raises heals nothing.
        notice = settleCondition(d, id, hp === null ? null : withoutMoments(hp), 'switchedOn');
      } else {
        const before = snapshot(d);
        c.ignored = true;
        // Current HP comes under a maximum it raised; one it lowered comes back.
        if (hp !== null) conditionsMoved(d.play, before, hp);
      }
    });
    if (notice !== null) notify(notice);
  };
  /**
   * A chip's x in On you now: what answers to it now ends, and the chip stays,
   * struck through. An effect's end keeps what Put back needs: the entry as
   * stored, its place, and the concentration the end let go of. A tap too soon
   * after Put back is that button's double tap.
   */
  const takeOff = (row: OnNow) => {
    if (row.live === undefined || tooSoon(backAt.current, row.key)) return;
    if (row.kind === 'condition') {
      endedAt.current.set(row.key, Date.now());
      remove(row.live.id);
      announce(`${row.live.id} removed`, { repeat: true });
      return;
    }
    const hp = limits();
    if (hp === null) return;
    endedAt.current.set(row.key, Date.now());
    const id = row.live.id;
    const seen: Seen = {
      live: row.live,
      ...storedAt(doc.play.activeEffects ?? [], id),
      focus: undefined,
    };
    lastSeen.current.set(row.key, seen);
    update((d) => {
      const now = storedAt(d.play.activeEffects ?? [], id);
      if (now.stored !== undefined) Object.assign(seen, now);
      const held = d.play.concentratingOn;
      endEffect(d.play, id, hp);
      seen.focus = d.play.concentratingOn === undefined ? held : undefined;
    }, `Ended ${row.live.name}`);
    announce(`${row.live.name} removed`, { repeat: true });
  };
  /**
   * Put back what a chip in On you now held, as it was stored, in its place:
   * the same condition, settled as one switched back on is (what it ends goes,
   * no moment fires, a maximum it raises heals nothing), or the same effect,
   * with the concentration its end let go of (`restoreEffect`). `rows` is On
   * you now as drawn, which places it (`placeOf`). A tap too soon after it
   * ended is the x's double tap.
   */
  const putBack = (row: OnNow, rows: readonly OnNow[]) => {
    const seen = lastSeen.current.get(row.key);
    if (seen === undefined || tooSoon(endedAt.current, row.key)) return;
    const hp = limits();
    if (row.kind === 'effect' && hp === null) return;
    backAt.current.set(row.key, Date.now());
    if (row.kind === 'condition') {
      const id = row.was.id;
      let notice: Notice | null = null;
      update((d) => {
        if (d.play.conditions.some((x) => x.id === id)) return;
        const back = structuredClone((seen.stored ?? seen.live) as Condition);
        d.play.conditions.splice(placeOf(rows, row, d.play.conditions, seen.at), 0, back);
        notice = settleCondition(d, id, hp === null ? null : withoutMoments(hp), 'switchedOn');
      }, `Put back ${id}`);
      if (notice !== null) notify(notice);
      announce(`${id} put back`, { repeat: true });
      return;
    }
    const name = (seen.live as ActiveEffect).name;
    const stored = seen.stored ?? seen.live;
    update((d) => {
      if (hp === null) return;
      const at = placeOf(rows, row, d.play.activeEffects ?? [], seen.at);
      restoreEffect(d.play, stored, at, seen.focus, hp);
    }, `Put back ${name}`);
    announce(`${name} put back`, { repeat: true });
  };
  const applyDeath = () => {
    const hp = limits();
    update((d) => {
      d.play.hpInitialized = true; // deliberate 0 HP must stick (no auto-fill)
      d.play.currentHp = 0;
      d.play.tempHp = 0;
      delete d.play.tempHpFrom;
      // Death ends concentration, the character's own effects it held, and
      // Rage. No 0 HP moment fires: what they give is for a character who
      // plays on (temporary HP, a level of exhaustion), not a dead one.
      if (hp === null) delete d.play.concentratingOn;
      else knockedOut(d.play, withoutMoments(hp));
    });
    // The 0 HP it sets is on the page behind the sheet, so close it to show
    // what was done rather than leave the button looking unpressed.
    setInfoOpen(false);
    closePicker();
  };

  // Condition/status rules text for the character's edition: Exhaustion in
  // particular reads very differently between 2014 and 2024.
  const rules = (id: string) => {
    if (registry === null) return undefined;
    const cands = [...registry.byType('condition'), ...registry.byType('status')].filter(
      (e) => String(e.name).toLowerCase() === id.toLowerCase(),
    );
    return pickForVersion(cands, edition);
  };
  // Homebrew conditions (H5), offered after the built-in ones, by name.
  const homebrew = useMemo(() => {
    const names = new Map<string, string>();
    for (const e of registry?.byType('condition') ?? []) {
      const name = typeof e.name === 'string' ? e.name.trim() : '';
      if (name !== '' && !isBuiltInCondition(name) && !names.has(name.toLowerCase()))
        names.set(name.toLowerCase(), name);
    }
    return [...names.values()].sort((a, b) => a.localeCompare(b));
  }, [registry]);

  /**
   * A condition's chip, as the strip and On you now draw it: its mark (a
   * shield while an immunity holds it off, else a homebrew one's chevrons or
   * the alert), its words ("Exhausted 2", "off"), and whether it draws the
   * debuff's red edge.
   */
  const conditionFace = (c: Condition) => {
    const { name, level } = conditionLabel(c);
    const by = immunityTo(c.id, immune);
    const held = by.length > 0;
    // A homebrew condition is a debuff by default (its red edge), and a buff
    // only when everything it does helps.
    const way = isBuiltInCondition(c.id)
      ? undefined
      : effectWay(conditionMechanics(rules(c.id)).parts, 'down');
    const mark = held ? (
      <ShieldCheck size={16} aria-hidden="true" className="shrink-0 text-ward" />
    ) : way === 'down' ? (
      <ChevronsDown size={16} aria-hidden="true" className="shrink-0 text-danger" />
    ) : way === 'up' ? (
      <ChevronsUp size={16} aria-hidden="true" className="shrink-0 text-heal" />
    ) : (
      <CircleAlert size={16} aria-hidden="true" className="shrink-0" />
    );
    // One run of text, so its name has the space: "Exhausted 2".
    const words = (
      <span>
        {name}
        {level !== undefined && (
          <>
            {' '}
            <span className="font-normal text-ink-muted tabular-nums">{level}</span>
          </>
        )}
        {(c.ignored === true || held) && (
          <>
            {' '}
            <span className="font-normal text-ink-muted">off</span>
          </>
        )}
        {held && <span className="sr-only">, held off by {by.join(', ')}</span>}
      </span>
    );
    return { mark, words, debuff: way === 'down' && c.ignored !== true && !held };
  };
  /** An effect's chip, as the strip and On you now draw it: its die or chevrons, and its words. */
  const effectFace = (e: ActiveEffect) => {
    const die = effectMark(e);
    const down = effectWay(e.parts, 'up') === 'down';
    // The space parts the die from the name when it is read out.
    const mark =
      die !== undefined ? (
        <>
          <span className="font-bold text-heal tabular-nums">{die}</span>{' '}
        </>
      ) : down ? (
        <ChevronsDown size={16} aria-hidden="true" className="shrink-0 text-danger" />
      ) : (
        <ChevronsUp size={16} aria-hidden="true" className="shrink-0 text-heal" />
      );
    const words = (
      <span>
        {e.name}
        {e.off === true && (
          <>
            {' '}
            <span className="font-normal text-ink-muted">off</span>
          </>
        )}
      </span>
    );
    return { mark, words, debuff: down && e.off !== true };
  };

  // On you now, while the main view is drawn (as the sheet slides away too):
  // the held chips, each with what answers to it now. One ended some other way
  // (a condition tap ending concentration) turns its x into Put back too, so
  // a tap meant for the x waits out the guard; each chip's last live self, as
  // stored, is kept for Put back.
  const onNow = browsing || finding ? [] : matchHeld(held, conditions, effects);
  // The effects On you now holds, ended ones too: what the tab's own list
  // under it counts as on, so x Rage does not bring a Rage row up under it.
  const heldEffects = held.flatMap((r) => (r.kind === 'effect' ? [r.was] : []));
  for (const row of onNow) {
    if (row.live === undefined) {
      if (!endedAt.current.has(row.key)) endedAt.current.set(row.key, Date.now());
      continue;
    }
    endedAt.current.delete(row.key);
    const list: readonly unknown[] =
      row.kind === 'condition' ? conditions : (doc.play.activeEffects ?? []);
    lastSeen.current.set(row.key, {
      live: row.live,
      ...storedAt(list, row.live.id),
      focus: doc.play.concentratingOn,
    });
  }
  const onYouNow = onNow.length > 0 && (
    <div className="mb-3">
      <h3 id="on-you-now" className="mb-1 text-caption text-ink-muted font-semibold">
        On you now
      </h3>
      {/* Each chip's x keeps its place and its focus as it turns into Put
          back. The chips' margins hold the x's 44px target, taller than the
          32px pill, clear of the row under it. */}
      <ul aria-labelledby="on-you-now" className="-mx-1.5 flex flex-wrap">
        {onNow.map((row) => {
          const ended = row.live === undefined;
          const last = lastSeen.current.get(row.key)?.live;
          const face =
            row.kind === 'condition'
              ? conditionFace(row.live ?? (last as Condition | undefined) ?? row.was)
              : effectFace(row.live ?? (last as ActiveEffect | undefined) ?? row.was);
          const name = row.kind === 'condition' ? row.was.id : (row.live ?? row.was).name;
          return (
            <li
              key={row.key}
              className={`m-1.5 flex min-h-8 max-w-[calc(100%-0.75rem)] items-center rounded-pill ${
                ended
                  ? 'text-ink-muted ring ring-line-strong ring-inset'
                  : `bg-surface-raised text-ink ${face.debuff ? DEBUFF : ''}`
              }`}
            >
              <span className="flex min-w-0 items-center gap-1.5 py-1 pl-3 text-label">
                {face.mark}
                <span className={`min-w-0 wrap-break-word ${ended ? 'line-through' : ''}`}>
                  {face.words}
                </span>
              </span>
              <button
                type="button"
                aria-label={ended ? `Put back ${name}` : `Remove ${name}`}
                onClick={() => (ended ? putBack(row, onNow) : takeOff(row))}
                className={`tap -my-1.5 shrink-0 rounded-full [--tap-inset:0.375rem] ${
                  ended ? 'text-ink' : 'text-ink-muted hover:text-ink'
                }`}
              >
                {ended ? (
                  <Undo2 size={15} aria-hidden="true" />
                ) : (
                  <X size={14} aria-hidden="true" />
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );

  // What the search's words find among the conditions, shown over the effects
  // it finds: they are toggled here, not landed from the catalog.
  const conditionsFound =
    picked === null && describing === null
      ? conditionsMatching([...CONDITIONS, ...homebrew], query)
      : { names: [], exhaustion: false };
  const conditionChip = (c: string) => {
    const by = immunityTo(c, immune);
    const has = conditions.some((x) => x.id === c);
    return (
      <Chip
        key={c}
        pressed={has}
        aria-label={by.length > 0 && !has ? `${c}, you are immune` : undefined}
        aria-describedby={by.length > 0 ? 'immune-why' : undefined}
        onClick={() => toggle(c)}
      >
        {by.length > 0 && (
          <ShieldCheck
            size={16}
            aria-hidden="true"
            className={has ? 'shrink-0' : 'shrink-0 text-ward'}
          />
        )}
        {c}
      </Chip>
    );
  };
  // Mounted from the start, so the status region exists before the first
  // tap; empty, it takes no room.
  const immuneWhy = (
    <p
      id="immune-why"
      role="status"
      className={`flex gap-1.5 text-caption text-ink ${refused === null ? '' : 'mt-1'}`}
    >
      {refused !== null && (
        <>
          <ShieldCheck size={16} aria-hidden="true" className="mt-px shrink-0 text-ward" />
          <span>{refused} Nothing was added.</span>
        </>
      )}
    </p>
  );

  const exhaustion = (
    <ExhaustionStepper
      level={exhaustionLevel(conditions)}
      edition={edition}
      onSet={setExhaustion}
      onDeath={applyDeath}
    />
  );
  const open = (kind: 'condition' | 'effect', id: string) => {
    setShown({ kind, id });
    setInfoOpen(true);
  };
  const shownCondition = shown?.kind === 'condition' ? shown.id : null;
  const liveEffect = shown?.kind === 'effect' ? effects.find((e) => e.id === shown.id) : undefined;
  if (liveEffect !== undefined) lastEffect.current = liveEffect;
  const shownEffect =
    liveEffect ??
    (shown?.kind === 'effect' && lastEffect.current?.id === shown.id
      ? lastEffect.current
      : undefined);
  // One that ends while its sheet is open closes the sheet.
  const gone = infoOpen && shown?.kind === 'effect' && liveEffect === undefined;
  useEffect(() => {
    if (gone) setInfoOpen(false);
  }, [gone]);
  const effect = shownCondition === null ? undefined : conditionEffect(shownCondition, edition);
  const rule = shownCondition === null ? undefined : rules(shownCondition);
  const entries = rule?.entries;
  // What a homebrew one does on the sheet, as derive counts it.
  const brewParts =
    shownCondition === null || isBuiltInCondition(shownCondition)
      ? []
      : conditionMechanics(rule).parts;
  // Exhaustion at 0 has no entry, and so nothing to switch.
  const shownEntry = conditions.find((c) => c.id === shownCondition);
  const shownHeld = shownEntry === undefined ? [] : immunityTo(shownEntry.id, immune);

  return (
    <>
      <div
        className={`flex min-w-0 basis-full items-center ${leading === undefined ? '' : '@container'}`}
      >
        {leading}
        {/* Padded so the chips' 44px targets, wider than the 32px pills, fit
              inside the scrolling row instead of being clipped by it. The
              scroll padding does the same for a chip scrolled to (by focus,
              say): it stops clear of both edges. */}
        <div
          ref={row}
          onScroll={measure}
          className="flex min-w-0 flex-1 scroll-px-3 items-center gap-2 overflow-x-auto py-1.5 pr-1.5 pl-3 [scrollbar-width:none]"
        >
          {chipCount > 0 && (
            <ul ref={list} aria-label="Active effects" className="flex shrink-0 items-center gap-2">
              {conditions.map((c, i) => {
                const face = conditionFace(c);
                return (
                  <li key={`c:${c.id}`} className={`${CHIP} ${face.debuff ? DEBUFF : ''}`}>
                    <button
                      type="button"
                      ref={(el) => {
                        if (el === null) names.current.delete(`c:${c.id}`);
                        else names.current.set(`c:${c.id}`, el);
                      }}
                      aria-haspopup="dialog"
                      aria-expanded={infoOpen && shownCondition === c.id}
                      onClick={() => open('condition', c.id)}
                      className={CHIP_NAME}
                    >
                      {face.mark}
                      {face.words}
                    </button>
                    <button
                      type="button"
                      data-remove=""
                      aria-label={`Remove ${c.id}`}
                      onClick={() => remove(c.id, i)}
                      className={CHIP_X}
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
              {effects.map((e, i) => {
                const face = effectFace(e);
                return (
                  <li key={`e:${e.id}`} className={`${CHIP} ${face.debuff ? DEBUFF : ''}`}>
                    <button
                      type="button"
                      ref={(el) => {
                        if (el === null) names.current.delete(`e:${e.id}`);
                        else names.current.set(`e:${e.id}`, el);
                      }}
                      aria-haspopup="dialog"
                      aria-expanded={infoOpen && shownEffect?.id === e.id}
                      onClick={() => open('effect', e.id)}
                      className={CHIP_NAME}
                    >
                      {face.mark}
                      {face.words}
                    </button>
                    <button
                      type="button"
                      data-remove=""
                      aria-label={`Remove ${e.name}`}
                      onClick={() => end(e, conditions.length + i)}
                      className={CHIP_X}
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        {/* The end holds the row's right edge, outside the scrolling part,
              so a full strip never hides it and a chip scrolled toward it is
              clipped rather than covered. A word while the strip is empty, a
              plus once anything is on, and the plus with how many are out of
              sight when some are, so it still reads as the button that adds
              (DS Conditions). */}
        <button
          ref={add}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={pickerOpen}
          aria-label={hidden > 0 ? `Effects, ${hidden} more not shown` : 'Add an effect'}
          // The search's chunk starts on the press, so the tab's effects are
          // there as the sheet rises rather than arriving over its lists.
          onPointerDown={() => void loadFinder()}
          onClick={() => setPickerOpen(true)}
          className={`relative flex min-h-tap shrink-0 items-center bg-bg pr-3 pl-1.5 text-label ${
            hidden > 0 ? 'text-ink' : 'text-ink-muted hover:text-ink'
          }`}
        >
          {hidden > 0 && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-full w-5 bg-gradient-to-r from-transparent to-bg"
            />
          )}
          <span className="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-pill px-3 ring ring-line-strong ring-inset">
            {hidden > 0 ? (
              <>
                <Plus size={14} aria-hidden="true" />
                <span>{hidden} more</span>
              </>
            ) : (
              <>
                <Plus size={16} aria-hidden="true" />
                {chipCount === 0 && 'Effect'}
              </>
            )}
          </span>
        </button>
      </div>

      <Sheet.Root open={infoOpen} onOpenChange={setInfoOpen}>
        <Sheet.Portal>
          <Sheet.Scrim />
          <Sheet.Panel
            aria-describedby={undefined}
            className="flex max-h-[80dvh] flex-col"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              const name =
                shown === null
                  ? undefined
                  : names.current.get(`${shown.kind === 'condition' ? 'c' : 'e'}:${shown.id}`);
              (name?.isConnected ? name : (add.current ?? sheetTitle()))?.focus();
            }}
          >
            <Sheet.Heading>{shownEffect?.name ?? shownCondition}</Sheet.Heading>
            <div className="min-h-0 flex-1 overflow-y-auto text-body">
              {shownEffect !== undefined ? (
                <EffectInfo
                  effect={shownEffect}
                  insteadOf={countedInstead(effects, shownEffect.id)}
                  weaponName={(id) => sheet?.attacks.find((a) => a.weaponId === id)?.label}
                  onSwitch={(on) => switchEffect(shownEffect, on)}
                  onEnd={() => {
                    end(shownEffect);
                    setInfoOpen(false);
                  }}
                />
              ) : (
                <>
                  {shownCondition === 'Exhaustion' ? (
                    <div className="mb-3">{exhaustion}</div>
                  ) : (
                    effect !== undefined && (
                      <p className="mb-3 flex gap-1 text-caption text-guide">
                        <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                        {effect}
                      </p>
                    )
                  )}
                  {brewParts.length > 0 && (
                    <ul className="mb-3 flex flex-col gap-1 text-caption text-guide">
                      {brewParts.map((p, i) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: the stored parts have no id, and their order is the entry's own
                        <li key={i} className="flex gap-1">
                          <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                          {partLine(p)}
                        </li>
                      ))}
                    </ul>
                  )}
                  {shownEntry !== undefined &&
                    (shownHeld.length > 0 ? (
                      // Held off: the reason takes the switch's place, since
                      // switching it on would not make it apply.
                      <p className="mb-3 flex gap-1.5 text-caption text-ink">
                        <ShieldCheck
                          size={16}
                          aria-hidden="true"
                          className="mt-px shrink-0 text-ward"
                        />
                        <span>
                          Off while you are immune: {shownHeld.join(', ')}. It applies nothing, and
                          comes back if that ends, unless its own time ran out.
                        </span>
                      </p>
                    ) : (
                      <div className="mb-3">
                        <ToggleChip
                          label="Apply its effects"
                          on={shownEntry.ignored !== true}
                          onChange={(on) => setApplied(shownEntry.id, on)}
                          tone="guide"
                        />
                        <p className="mt-1 text-caption text-ink-muted">
                          Off keeps it listed, but the sheet leaves it out of your rolls, speed, hit
                          points and warnings until you switch it back on.
                        </p>
                      </div>
                    ))}
                  {entries !== undefined && <EntriesView entries={entries} />}
                </>
              )}
            </div>
          </Sheet.Panel>
        </Sheet.Portal>
      </Sheet.Root>

      <Sheet.Root
        open={pickerOpen}
        onOpenChange={(next) => (next ? setPickerOpen(true) : closePicker())}
      >
        <Sheet.Portal>
          <Sheet.Scrim />
          <Sheet.Panel
            ref={panel}
            aria-describedby={undefined}
            className="flex max-h-[85dvh] flex-col"
            onOpenAutoFocus={focusSheetOnTouch}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              (add.current ?? sheetTitle())?.focus();
            }}
          >
            <Sheet.Heading>Effects</Sheet.Heading>
            {/* Its padding holds the chip rows, which reach 6px past the text
                column so a chip's clear border sits outside it. Without it
                they overflow the box, and focusing a chip at the right edge
                scrolls the whole picker sideways. */}
            <div className="-mx-4 min-h-0 flex-1 overflow-y-auto px-4">
              {/* The search, over what the sheet already shows (the main view
                  or the Browse page): words typed swap it for what they find,
                  and an entry opened takes the search's place until you go
                  back. */}
              {picked === null && describing === null && (
                <div className="relative mb-3">
                  <Search
                    size={20}
                    aria-hidden="true"
                    className="pointer-events-none absolute top-3.5 left-3.5 text-ink-muted"
                  />
                  <input
                    ref={search}
                    type="search"
                    value={query}
                    onChange={(e) => {
                      // A refusal said for a tap before is about chips no longer shown.
                      clearRefused();
                      setQuery(e.target.value);
                    }}
                    aria-label="Search effects"
                    placeholder="Search spells, potions, conditions"
                    className={`${fieldClass} pl-10.5`}
                  />
                </div>
              )}
              {finding ? (
                <>
                  {/* The conditions the words name come first: a tap puts one
                      on or takes it off, as in the list the search replaced. */}
                  {conditionsFound.names.length > 0 && (
                    <div className="mb-3">
                      <h3
                        id="effect-search-conditions"
                        className="mb-1 text-caption text-ink-muted font-semibold"
                      >
                        Conditions
                      </h3>
                      {/* biome-ignore lint/a11y/useSemanticElements: a group of buttons, not a fieldset of inputs */}
                      <div
                        role="group"
                        aria-labelledby="effect-search-conditions"
                        className="-mx-1.5 flex flex-wrap"
                      >
                        {conditionsFound.names.map(conditionChip)}
                      </div>
                      {immuneWhy}
                    </div>
                  )}
                  {conditionsFound.exhaustion && <div className="mb-3">{exhaustion}</div>}
                  {sheet !== null && (
                    <Suspense
                      fallback={<p className="text-caption text-ink-muted">Loading effects…</p>}
                    >
                      <EffectFinder
                        doc={doc}
                        sheet={sheet}
                        query={query}
                        picked={picked}
                        onPick={pick}
                        onAdd={land}
                        describing={describing}
                        onDescribe={describe}
                        onForget={forgetKept}
                        // An entry the Browse page opened goes back there.
                        backTo={browsing && query.trim() === '' ? lead : undefined}
                        alsoFound={
                          conditionsFound.names.length + (conditionsFound.exhaustion ? 1 : 0)
                        }
                      />
                    </Suspense>
                  )}
                </>
              ) : browsing ? (
                // The tab's whole list, on its own page in the main view's place.
                sheet !== null &&
                lead !== undefined && (
                  <DecodeBoundary label="This tab's list of effects">
                    <Suspense fallback={null}>
                      <EffectFinder
                        doc={doc}
                        sheet={sheet}
                        query=""
                        picked={null}
                        onPick={pickLead}
                        onAdd={land}
                        describing={null}
                        onDescribe={describe}
                        onForget={forgetKept}
                        tab={lead}
                        browse
                        onBrowse={browse}
                        takeReturn={takeLeadRow}
                      />
                    </Suspense>
                  </DecodeBoundary>
                )
              ) : (
                <>
                  {onYouNow}
                  {/* The character's own of the tab's kind lead (Items: the
                      potions they carry; Stats: help for checks and saves),
                      then Browse all, from the search's chunk; the lists below
                      wait for none of it. */}
                  {sheet !== null && lead !== undefined && (
                    // A chunk that fails to load fails here, not over the
                    // conditions below it.
                    <DecodeBoundary label="This tab's list of effects">
                      <Suspense fallback={null}>
                        <EffectFinder
                          doc={doc}
                          sheet={sheet}
                          query=""
                          picked={null}
                          onPick={pickLead}
                          onAdd={land}
                          describing={null}
                          onDescribe={describe}
                          onForget={forgetKept}
                          tab={lead}
                          onBrowse={browse}
                          takeReturn={takeLeadRow}
                          // Its rows move only as On you now catches up.
                          heldOn={heldEffects}
                        />
                      </Suspense>
                    </DecodeBoundary>
                  )}
                  <h3 className="mb-1 text-caption text-ink-muted font-semibold">Helping you</h3>
                  {/* Chips pad themselves to 44px with a 6px clear border, so the
                  row needs no gap of its own. A pressed one is in play;
                  tapping it ends it. The starters keep a fixed order, so one
                  that lands or ends stays where it was tapped; anything else
                  on is in On you now. */}
                  <div className="-mx-1.5 mb-3 flex flex-wrap">
                    {STARTERS.map((st) => {
                      const held = starterHeld.get(st.name);
                      const mark = held === undefined ? st.mark : effectMark(held);
                      return (
                        <Chip
                          key={st.name}
                          pressed={held !== undefined}
                          onClick={() => (held === undefined ? start(st.name) : end(held))}
                        >
                          {mark !== undefined && (
                            <>
                              <span className="font-bold tabular-nums">{mark}</span>{' '}
                            </>
                          )}
                          {held?.name ?? st.name}
                        </Chip>
                      );
                    })}
                  </div>
                  {bardicDie !== undefined && bardic !== undefined && (
                    <div className="mb-3 flex flex-col gap-1">
                      <h3 className="text-caption text-ink-muted font-semibold">
                        The bard's die, by their level
                      </h3>
                      <SegmentedControl
                        label="The bard's die, by their level"
                        options={BARDIC_DICE.map((die) => ({ value: die, label: die }))}
                        value={bardicDie}
                        // Only the die changes: switched off or counting turns, it stays so.
                        onChange={(die) =>
                          put({ ...bardic, parts: bardicEffect(bardic.id, edition, die).parts })
                        }
                        block
                      />
                    </div>
                  )}
                  <h3 className="mb-1 text-caption text-ink-muted font-semibold">Conditions</h3>
                  <div className="-mx-1.5 flex flex-wrap">
                    {[...CONDITIONS, ...homebrew].map(conditionChip)}
                  </div>
                  {immuneWhy}
                  <div className="mt-2 border-line border-t pt-3">{exhaustion}</div>
                  {/* Not among these and not in the search: say what it does.
                      Last, so it moves none of the lists above it. */}
                  <Button
                    variant="outline"
                    className="mt-4"
                    onClick={() => {
                      void loadFinder();
                      describe('');
                    }}
                  >
                    <PencilLine size={18} aria-hidden="true" />
                    Describe an effect
                  </Button>
                </>
              )}
            </div>
          </Sheet.Panel>
        </Sheet.Portal>
      </Sheet.Root>
    </>
  );
}

/** The bard's die a Bardic Inspiration in play offers, when it is one of the four. */
function bardicDieOf(effect: ActiveEffect | undefined): BardicDie | undefined {
  const offer = effect?.parts.find((p) => p.kind === 'rollOffer');
  if (offer?.kind !== 'rollOffer') return undefined;
  const die = offer.dice.replace(/^1d/i, 'd');
  return BARDIC_DICE.find((d) => d === die);
}

/** An effect's sheet: what it does, how long it lasts, and its switch. */
function EffectInfo({
  effect,
  insteadOf,
  weaponName,
  onSwitch,
  onEnd,
}: {
  effect: ActiveEffect;
  /** The effect of the same name that counts instead, when this one counts for nothing. */
  insteadOf: string | undefined;
  /** A carried weapon's name by its equipment id, for a part on one weapon (Magic Weapon). */
  weaponName: (id: string) => string | undefined;
  onSwitch: (on: boolean) => void;
  onEnd: () => void;
}) {
  const lasts = lastsLine(effect);
  return (
    <>
      <ul className="mb-3 flex flex-col gap-1">
        {effect.parts.map((p, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the stored parts have no id, and their order is the effect's own
          <li key={i} className="flex gap-1.5">
            <ChevronsUp size={16} aria-hidden="true" className="mt-0.75 shrink-0 text-heal" />
            {partLine(p, weaponName)}
          </li>
        ))}
      </ul>
      {insteadOf !== undefined && (
        <p className="mb-3 flex gap-1 text-caption text-guide">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          {insteadOf === effect.name
            ? `Another ${effect.name} counts instead: effects of one name never add up.`
            : `${insteadOf} counts instead: effects of one name never add up.`}
        </p>
      )}
      {lasts !== undefined && <p className="mb-3 text-caption text-ink-muted">{lasts}</p>}
      <div className="mb-3">
        <ToggleChip
          label="Apply its effects"
          on={effect.off !== true}
          onChange={onSwitch}
          tone="guide"
        />
        <p className="mt-1 text-caption text-ink-muted">
          Off keeps it listed, but the sheet leaves it out until you switch it back on.
        </p>
      </div>
      <Button variant="secondary" block onClick={onEnd}>
        Remove it
      </Button>
    </>
  );
}
