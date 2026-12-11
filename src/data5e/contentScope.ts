/**
 * Which official entries the free rules hold: the parts of the game its
 * publisher lets anyone share (the SRD, 5.1 and 5.2), which the game data marks
 * on each entry. `normalizeDataset` reads this to build a registry of the free
 * rules alone (`scope: 'srd'`), or of every official entry (`'full'`).
 *
 * Pure, and imported by relative path, as `normalize.ts` is: the data audit
 * runs both under plain Bun.
 */
import type { Entity } from './copyMod';

/** What a registry shows: the free rules, or every official entry in the download. */
export type ContentScope = 'srd' | 'full';

/**
 * The flags that mark an entry as part of the free rules: `srd` (SRD 5.1, on
 * the 2014 books' rows) and `srd52` (SRD 5.2, on the 2024 books'). Each is
 * `true`, or the name the SRD prints the entry under where the book's name is
 * not free to share. `basicRules` and `basicRules2024` do not count: those
 * documents are free to read, not free to share.
 */
const SRD_FLAGS = ['srd', 'srd52'] as const;

/**
 * Kinds of entry the data marks none of, though the free rules use them: the
 * words an item's type, properties and extra text are named by, and the
 * scripts languages are written in. Kept for the core books, whose items and
 * languages the free rules hold.
 */
const VOCABULARY_TYPES: ReadonlySet<string> = new Set([
  'itemProperty',
  'itemType',
  'itemEntry',
  'languageScript',
]);

/** The core books, whose vocabulary (`VOCABULARY_TYPES`) the free rules keep. */
const CORE_BOOKS: ReadonlySet<string> = new Set(['PHB', 'XPHB', 'DMG', 'XDMG']);

/** A flag's own value on `o`, never one its prototype gives it. */
function flagOf(o: Record<string, unknown>, flag: string): unknown {
  return Object.hasOwn(o, flag) ? o[flag] : undefined;
}

/** Whether `o` carries `flag`: `true`, or a name to print it under. */
function marks(o: Record<string, unknown>, flag: string): boolean {
  const v = flagOf(o, flag);
  return v === true || (typeof v === 'string' && v.trim() !== '');
}

/** Whether `o` carries a free-rules flag. */
function flagged(o: unknown): boolean {
  if (typeof o !== 'object' || o === null) return false;
  return SRD_FLAGS.some((flag) => marks(o as Record<string, unknown>, flag));
}

/**
 * Whether an official entry of `type` is part of the free rules. Either flag
 * counts: which rules edition shows is the 2014 and 2024 filter's job. A magic
 * variant's flags sit in what it gives the items it makes (`inherits`). The
 * vocabulary (`VOCABULARY_TYPES`) counts for the core books, and a book's own
 * entry never does: it names a book, which the free rules are not.
 */
export function isOpenContent(type: string, entity: Entity): boolean {
  if (type === 'book') return false;
  if (flagged(entity)) return true;
  if (type === 'magicvariant') return flagged(flagOf(entity, 'inherits'));
  if (VOCABULARY_TYPES.has(type)) {
    const source = flagOf(entity, 'source');
    return typeof source === 'string' && CORE_BOOKS.has(source);
  }
  return false;
}

/**
 * The name the free rules print an entry under, where it is not the book's
 * (Tasha's Hideous Laughter is Hideous Laughter there), or undefined.
 */
export function srdNameOf(entity: Entity): string | undefined {
  for (const flag of SRD_FLAGS) {
    const v = flagOf(entity, flag);
    if (typeof v === 'string' && v.trim() !== '') return v;
  }
  return undefined;
}

/** Which SRD an entry of the free rules is in, by its flag: 5.1 (`srd`) or 5.2 (`srd52`). */
export type SrdVersion = '5.1' | '5.2';

/**
 * The SRD whose flag marks `entity` (`srd` for 5.1, `srd52` for 5.2), or
 * undefined for an entry neither marks; a magic variant's flags are in what
 * it gives its items (`inherits`). What a source badge names under the free
 * rules, where the book is not what puts an entry on the screen.
 */
export function srdVersionOf(entity: Entity): SrdVersion | undefined {
  const inherits = flagOf(entity, 'inherits');
  const holders = [entity];
  if (typeof inherits === 'object' && inherits !== null && !Array.isArray(inherits)) {
    holders.push(inherits as Entity);
  }
  for (const o of holders) {
    if (marks(o, 'srd')) return '5.1';
    if (marks(o, 'srd52')) return '5.2';
  }
  return undefined;
}
