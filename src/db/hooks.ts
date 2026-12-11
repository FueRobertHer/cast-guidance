/**
 * Live reads of the stored tables for the screens. The one React file in
 * `db/`: the architecture test allows React here and nowhere else in the
 * layer, so the repositories stay plain promises. Each hook is the repository
 * read as a live query, `undefined` until its first read resolves.
 */
import { useLiveQuery } from 'dexie-react-hooks';
import { type CharacterListResult, characterRepo } from './characterRepo';
import { type HomebrewListResult, type HomebrewMetaListResult, homebrewRepo } from './homebrewRepo';

/** The player's own homebrew files, with content, and the damaged rows the read set aside. */
export function useOwnedEntries(): HomebrewListResult | undefined {
  return useLiveQuery(() => homebrewRepo.ownedSafe(), []);
}

/** Every homebrew file without its content, and the damaged rows the read set aside. */
export function useHomebrewMeta(): HomebrewMetaListResult | undefined {
  return useLiveQuery(() => homebrewRepo.listMetaSafe(), []);
}

/** Every character, newest first, and the damaged rows the read set aside. */
export function useCharacterList(): CharacterListResult | undefined {
  return useLiveQuery(() => characterRepo.listSafe(), []);
}
