import { raceDisplayName } from '../lib/raceDisplayName';
import { isShelvedItem, lookupItem } from './effects/item';
import type { CharacterDoc, EngineContext, EntityRef } from './types';

/**
 * What a derivation of this character reads that `ctx` does not hold.
 *
 * Everything else the engine looks up (species, backgrounds, feats, base items)
 * ships in the essentials pack every page already waits for. These two do not:
 * a class's hit die, proficiencies, features and slots are in its class file,
 * and most equipped gear is in items.json. Without them `deriveSheet` still
 * returns a complete-looking sheet, because level and proficiency bonus come
 * from the character itself, so a missing file reads as wrong numbers rather
 * than as a failure. Spells stay out of this on purpose: the numbers never read
 * a spell's file. An entry the content scope hides (`EngineContext.isShelved`)
 * is not missing: its file is here, and {@link outsideFreeRules} says what it
 * costs.
 */
export interface CharacterDataNeeds {
  /** Names of the character's classes with no entry. */
  classes: readonly string[];
  /** Whether any equipped item has no entry. Unequipped gear changes no number. */
  items: boolean;
}

export function missingCharacterData(doc: CharacterDoc, ctx: EngineContext): CharacterDataNeeds {
  return {
    classes: doc.classes
      .filter(
        (entry) =>
          ctx.get('class', entry.ref.name, entry.ref.source) === undefined &&
          ctx.isShelved?.('class', entry.ref.name, entry.ref.source) !== true,
      )
      .map((entry) => entry.ref.name),
    items: doc.equipment.some(
      (entry) =>
        entry.equipped &&
        entry.ref !== undefined &&
        lookupItem({ ctx }, entry.ref.name, entry.ref.source) === undefined &&
        !isShelvedItem(ctx, entry.ref.name, entry.ref.source),
    ),
  };
}

export function hasMissingData(needs: CharacterDataNeeds): boolean {
  return needs.classes.length > 0 || needs.items;
}

/**
 * What this character is built on that the content scope hides
 * (`EngineContext.isShelved`): its classes, subclasses, species, background
 * and feats outside the free rules, by name, each once whatever its case.
 * Empty when nothing is, and always under all game data.
 *
 * A sheet derived without one of these shows wrong numbers (a class's hit
 * points and slots, a species' speed) that look right, and a rest could save
 * them, so a character with any opens to a notice instead of a sheet. Spells
 * and items are left out: the numbers never read a spell, and an item outside
 * the free rules costs only what it adds, which its row says.
 *
 * A feat taken through a pick (an Ability Score Improvement's, a background's)
 * is saved as a lowercase `name|source` in `doc.choices`, and is named as
 * saved there.
 */
export function outsideFreeRules(doc: CharacterDoc, ctx: EngineContext): string[] {
  const isShelved = ctx.isShelved;
  if (isShelved === undefined) return [];
  const shelved = (type: string, ref: EntityRef | undefined): boolean =>
    ref !== undefined && ref.source !== '' && isShelved.call(ctx, type, ref.name, ref.source);
  const names: string[] = [];
  const add = (name: string | undefined) => {
    const key = name?.toLowerCase();
    if (name !== undefined && !names.some((n) => n.toLowerCase() === key)) names.push(name);
  };
  for (const entry of doc.classes) {
    if (shelved('class', entry.ref)) add(entry.ref.name);
    if (shelved('subclass', entry.subclass)) add(entry.subclass?.name);
  }
  if (shelved('race', doc.race) || shelved('subrace', doc.subrace)) {
    add(raceDisplayName(doc.race ?? doc.subrace, doc.race === undefined ? undefined : doc.subrace));
  }
  if (shelved('background', doc.background)) add(doc.background?.name);
  for (const { ref } of doc.feats) if (shelved('feat', ref)) add(ref.name);
  for (const value of Object.values(doc.choices)) {
    for (const pick of Array.isArray(value) ? value : [value]) {
      if (typeof pick !== 'string') continue;
      const [name, source, ...rest] = pick.split('|');
      if (name === undefined || source === undefined || rest.length > 0) continue;
      if (shelved('feat', { name, source })) add(name);
    }
  }
  return names;
}
