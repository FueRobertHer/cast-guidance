/**
 * The character-building commands the creator and the build page share
 * (ARCH-14). Each is a recipe on a draft of the character. The page applies it
 * its own way (the creator to its draft, the build page through the sheet's
 * session) and decides when a change is worth an offer to undo it.
 *
 * A change that takes something away has a notice too: the undo line's title
 * and what went. History records the title when the change is undone
 * ("Undo: <title>"). A change without one is worded in history from the
 * document diff.
 *
 * Where the two pages still word a change apart (a subclass, a subrace), the
 * notice takes the page, so each keeps its own words until they are made one.
 */
import {
  ABILITIES,
  type Ability,
  type CharacterDoc,
  type ClassLevelEntry,
  type EntityRef,
  refUid,
} from '@/engine/types';
import { classRemovalParts, listJoin, picksCleared } from '@/lib/describeRemoval';
import { pruneChoicesFor, pruneClass, pruneOrigin } from '@/lib/pruneChoices';
import { raceDisplayName } from '@/lib/raceDisplayName';
import type { UndoNotice } from '@/lib/useUndoOffer';

/** The page whose words a notice uses, where the creator and the build page differ. */
type Wording = 'creator' | 'build';

/** The level no character goes past, across all its classes. */
const MAX_LEVEL = 20;

/** The six base scores, STR first: "15/14/13/12/10/8". */
export const scoresText = (d: CharacterDoc) => ABILITIES.map((a) => d.abilities.base[a]).join('/');

/** The keys of the picks a change took away. */
const picksTaken = (before: CharacterDoc, after: CharacterDoc) =>
  Object.keys(before.choices).filter((key) => !Object.hasOwn(after.choices, key));

/** What went with a class, from {@link classRemovalParts}, as a detail line. */
const classPartsCleared = (parts: string[]) =>
  parts.length > 0 ? `${listJoin(parts)} cleared` : undefined;

export function setName(d: CharacterDoc, name: string): void {
  d.name = name;
}

// --- Classes and levels ----------------------------------------------------

/** Add a class at level 1, after the ones the character has. */
export function addClass(d: CharacterDoc, ref: EntityRef): void {
  d.classes.push({ ref, levels: 1, hp: ['avg'] });
}

/**
 * Make `next` the first class in place of the one there, at its level and with
 * its hit points. What belonged to the old class goes with it: its picks,
 * subclass, ASI feats and spell list. Species and background picks stay.
 */
export function replaceClass(d: CharacterDoc, next: EntityRef): void {
  const old = d.classes[0];
  if (old !== undefined) pruneClass(d, old);
  d.classes = [{ ref: next, levels: old?.levels ?? 1, hp: old?.hp ?? ['avg'] }];
}

export function replaceClassNotice(
  before: CharacterDoc,
  after: CharacterDoc,
  active: ReadonlySet<string>,
): UndoNotice {
  const old = before.classes[0];
  return {
    title: `Class: ${old?.ref.name ?? 'none'} → ${after.classes[0]?.ref.name ?? 'none'}`,
    detail: classPartsCleared(old !== undefined ? classRemovalParts(before, old, active) : []),
  };
}

/** Take a class off, with everything tied to it (see `pruneClass`). */
export function dropClass(d: CharacterDoc, ref: EntityRef): void {
  const uid = refUid(ref);
  const i = d.classes.findIndex((c) => refUid(c.ref) === uid);
  const c = d.classes[i];
  if (c === undefined) return;
  pruneClass(d, c);
  d.classes.splice(i, 1);
}

/**
 * The notice for a class taken off. `parts` is what goes with it, from
 * `classRemovalParts`, as the confirm before it said. The build page also
 * records the title in history.
 */
export function dropClassNotice(name: string, parts: string[]): UndoNotice {
  return { title: `Removed ${name}`, detail: classPartsCleared(parts) };
}

/** One more level in a class, with the hit points it brings: rolled, or the average. */
export function gainLevel(d: CharacterDoc, idx: number, hp: ClassLevelEntry['hp'][number]): void {
  const c = d.classes[idx];
  if (c === undefined || d.classes.reduce((n, k) => n + k.levels, 0) >= MAX_LEVEL) return;
  c.levels += 1;
  c.hp = [...c.hp, hp];
}

/** One level off a class, never below 1. Its hit points for that level go, so it can come back. */
export function loseLevel(d: CharacterDoc, idx: number): void {
  const c = d.classes[idx];
  if (c === undefined || c.levels <= 1) return;
  c.levels -= 1;
  c.hp = c.hp.slice(0, c.levels);
}

export function loseLevelNotice(before: CharacterDoc, idx: number): UndoNotice {
  const c = before.classes[idx];
  const lost = c?.hp[c.levels - 1];
  return {
    title: `${c?.ref.name ?? 'Class'} level ${c?.levels ?? 0} → ${(c?.levels ?? 1) - 1}`,
    detail: typeof lost === 'number' ? `rolled ${lost} HP for that level cleared` : undefined,
  };
}

/** Swap or clear a class's subclass; the old one's picks go with it. */
export function pickSubclass(d: CharacterDoc, idx: number, next: EntityRef | undefined): void {
  const c = d.classes[idx];
  if (c === undefined) return;
  if (c.subclass !== undefined) pruneChoicesFor(d, 'subclass', c.subclass);
  c.subclass = next;
}

export function pickSubclassNotice(
  before: CharacterDoc,
  after: CharacterDoc,
  idx: number,
  active: ReadonlySet<string>,
  wording: Wording,
): UndoNotice {
  const c = before.classes[idx];
  // The build page names the class, since a character there can have several.
  const lead = wording === 'build' ? `${c?.ref.name ?? 'Class'} subclass` : 'Subclass';
  return {
    title: `${lead}: ${c?.subclass?.name ?? 'none'} → ${after.classes[idx]?.subclass?.name ?? 'none'}`,
    detail: picksCleared(before, picksTaken(before, after), c?.subclass?.name, active),
  };
}

// --- Species and background --------------------------------------------------

/** A new species, without a subrace; the old species's and subrace's picks go. */
export function pickSpecies(d: CharacterDoc, next: EntityRef): void {
  if (d.race !== undefined) pruneOrigin(d, 'race', d.race);
  if (d.subrace !== undefined) pruneOrigin(d, 'subrace', d.subrace);
  d.race = next;
  d.subrace = undefined;
}

export function pickSpeciesNotice(
  before: CharacterDoc,
  after: CharacterDoc,
  active: ReadonlySet<string>,
): UndoNotice {
  return {
    title: `Species: ${before.race?.name ?? 'none'} → ${after.race?.name ?? 'none'}`,
    // Named for the species that changed; mixed species and subrace picks
    // are just "picks".
    detail: picksCleared(
      before,
      picksTaken(before, after),
      before.subrace === undefined ? before.race?.name : undefined,
      active,
    ),
  };
}

/** Swap or clear the subrace; the old one's picks go with it. */
export function pickSubrace(d: CharacterDoc, next: EntityRef | undefined): void {
  if (d.subrace !== undefined) pruneOrigin(d, 'subrace', d.subrace);
  d.subrace = next;
}

export function pickSubraceNotice(
  before: CharacterDoc,
  after: CharacterDoc,
  active: ReadonlySet<string>,
  wording: Wording,
): UndoNotice {
  // The creator says a subrace as a player does, with its species ("High
  // Elf"); the build page by its own name ("High").
  const named = (subrace: EntityRef) =>
    wording === 'creator' ? raceDisplayName(before.race, subrace) : subrace.name;
  const was = before.subrace;
  const now = after.subrace;
  return {
    title: `Subrace: ${was !== undefined ? named(was) : 'none'} → ${now !== undefined ? named(now) : 'none'}`,
    detail: picksCleared(
      before,
      picksTaken(before, after),
      was !== undefined ? named(was) : undefined,
      active,
    ),
  };
}

/** A new background; the old one's picks go, with those of the feats it granted. */
export function pickBackground(d: CharacterDoc, next: EntityRef): void {
  if (d.background !== undefined) pruneOrigin(d, 'background', d.background);
  d.background = next;
}

export function pickBackgroundNotice(
  before: CharacterDoc,
  after: CharacterDoc,
  active: ReadonlySet<string>,
): UndoNotice {
  return {
    title: `Background: ${before.background?.name ?? 'none'} → ${after.background?.name ?? 'none'}`,
    detail: picksCleared(before, picksTaken(before, after), before.background?.name, active),
  };
}

// --- Ability scores ----------------------------------------------------------

/** All six base scores at once. */
export function setAbilityScores(d: CharacterDoc, scores: Record<Ability, number>): void {
  d.abilities.base = { ...scores };
}

/** The notice for scores overwritten, under the title the control that did it gives. */
export function scoresNotice(title: string, before: CharacterDoc): UndoNotice {
  return { title, detail: `was ${scoresText(before)}` };
}
