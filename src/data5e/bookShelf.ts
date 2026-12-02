/**
 * Which shelf a picker files an entry on: the main books first, everything
 * else under "More books" in the same list (owner, 2026-12-01). Nothing is
 * hidden by this; what a player can see at all is still their Sources
 * settings' call (`sourceFilter.ts`).
 *
 * Main is the core rulebooks and the rules supplements, as the data's own book
 * list groups them (`sourceGroup`), less the books it files under an
 * alternate group (`isAlternateBook`: novelty, tie-in and Plane Shift).
 * Settings, adventures, partnered books, playtest material and everything else
 * go to More books. So does a monster race the data tags as one (the 2014
 * DMG's Skeleton or Zombie), whose book is otherwise a core one.
 *
 * Homebrew stays on the main shelf: the player brought it. A code the table
 * does not know is taken for homebrew, since every published book in the
 * pinned data has a row, unless it starts with "UA", the playtest convention
 * homebrew Unearthed Arcana files follow too.
 */
import type { Entity } from './copyMod';
import { isAlternateBook, isKnownSource, sourceGroup } from './sourceNames';

export type Shelf = 'main' | 'more';

/** The picker group's name, and what it holds, for the group's caption. */
export const MORE_BOOKS = 'More books';
export const MORE_BOOKS_DETAIL = 'Setting, partner, playtest and novelty books, and monster races';

/** The shelf a book's entries go on, by its code alone. */
export function bookShelf(source: string): Shelf {
  if (!isKnownSource(source)) return source.toLowerCase().startsWith('ua') ? 'more' : 'main';
  const group = sourceGroup(source);
  return (group === 'core' || group === 'supplement') && !isAlternateBook(source) ? 'main' : 'more';
}

/**
 * The shelf an entry goes on: its book's, except that a race the data tags
 * "NPC Race" (the DMG's monster races) goes to More books from any book.
 */
export function entityShelf(e: Entity): Shelf {
  if (bookShelf(String(e.source ?? '')) === 'more') return 'more';
  const tags = e.traitTags;
  return Array.isArray(tags) && tags.includes('NPC Race') ? 'more' : 'main';
}
