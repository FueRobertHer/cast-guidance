/**
 * The names the registry shows renamed entries under, for a reference in rules
 * text that names one by its other name: the book's name of an entry the free
 * rules print under their own ({@spell tasha's hideous laughter} shows as
 * Hideous Laughter), or the free rules' name of one shown under the book's.
 * Both names find the entry (`aliasUids` in `normalize.ts`); this is what the
 * entry renderer, which draws without the registry, shows for it.
 *
 * Set with each registry published (`registry.ts`), as the book titles are
 * (`setRulesBooks`). Not React state: it changes only with the registry, and
 * every screen re-renders on that.
 */
import { srdNameOf } from './contentScope';
import type { EntityRegistry, EntityType } from './normalize';

/** The library type a tag names an entry of by, for the types one route shows together. */
const TAG_TYPE: Readonly<Record<string, string>> = {
  baseitem: 'item',
  itemGroup: 'item',
  magicvariant: 'item',
};

/** `type|other name` and `type|other name|source`, lowercased, to the name shown. */
let shown: ReadonlyMap<string, string> = new Map();

/**
 * Learn the renamed entries of `types` that `reg` shows, replacing those of
 * the registry before it. The caller names the types (`ENTITY_TYPES`), so the
 * renderer that reads this does not load the registry's build.
 */
export function setShownNames(reg: EntityRegistry, types: readonly EntityType[]): void {
  const next = new Map<string, string>();
  for (const type of types) {
    const tagType = TAG_TYPE[type] ?? type;
    for (const e of reg.byType(type)) {
      if (typeof e.name !== 'string') continue;
      for (const other of [e.bookName, srdNameOf(e)]) {
        if (typeof other !== 'string' || other.toLowerCase() === e.name.toLowerCase()) continue;
        const key = `${tagType}|${other}`.toLowerCase();
        if (!next.has(key)) next.set(key, e.name);
        if (typeof e.source !== 'string') continue;
        const exact = `${key}|${e.source.toLowerCase()}`;
        if (!next.has(exact)) next.set(exact, e.name);
      }
    }
  }
  shown = next;
}

/**
 * The name the registry shows the entry a tag names by `name` (and `source`,
 * where the tag gives one) under, where that is another name; else undefined,
 * and the tag shows its own words. `type` is the tag's library type
 * (`LINKED_TYPES`).
 */
export function shownNameOf(
  type: string,
  name: string,
  source: string | undefined,
): string | undefined {
  const key = `${type}|${name}`.toLowerCase();
  return source === undefined ? shown.get(key) : shown.get(`${key}|${source.toLowerCase()}`);
}
