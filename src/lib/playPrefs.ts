import { useMemo, useSyncExternalStore } from 'react';
import { devicePref, devicePrefFamily } from './devicePref';

/**
 * The Play tab's own preferences. They belong to this device, not to the
 * character document, so they live in localStorage like the theme and Quick
 * Roll: whether the saving throws strip shows (one setting for every
 * character), which of a character's Play sections are folded, the order its
 * sections are drawn in, and whether its spell filter panel is open. Reorder
 * mode lives here too, though only in memory: it is never kept.
 *
 * Every key starts with `cast-guidance:`, which is what `resetAppData` sweeps.
 * Storage that refuses a write (blocked, or full) leaves the choice in memory
 * for this tab until it closes, as Quick Roll does.
 */

/**
 * "Saving throws on Play": off until the player turns it on (an owner
 * decision, 2026-12-02). Carried in a full backup, like Quick Roll.
 */
export const SHOW_SAVES_KEY = 'cast-guidance:saves-on-play';

export const showSavesPref = devicePref<boolean>({
  key: SHOW_SAVES_KEY,
  parse: (raw) => raw === '1',
  serialize: (on) => (on ? '1' : null),
  fallback: false,
});

/** Where every per-character Play key starts, which a deleted character's keys are cleared by. */
export const PLAY_PREFIX = 'cast-guidance:play:';

/**
 * Every Play key for one character starts with this. The id is encoded, so an
 * imported id holding a colon cannot pass for another character's prefix, and
 * the closing colon keeps `c1` from matching `c10`. A UUID reads as itself.
 */
export function playKeyPrefix(charId: string): string {
  return `${PLAY_PREFIX}${encodeURIComponent(charId)}:`;
}

/** Which of a character's Play sections are folded: a JSON list of section ids. */
export function collapsedKey(charId: string): string {
  return `${playKeyPrefix(charId)}collapsed`;
}

/** Whether a character's spell filter panel on Play is open: "1", or no key. */
export function spellFiltersKey(charId: string): string {
  return `${playKeyPrefix(charId)}spellFilters`;
}

/** The order of a character's Play sections, when the player has set one: a JSON list of section ids. */
export function sectionOrderKey(charId: string): string {
  return `${playKeyPrefix(charId)}order`;
}

/**
 * The cards of Play's second column, by the id their fold and place are kept
 * under. Here rather than with the cards, so this module needs nothing from
 * the features (PlaySection re-exports it).
 */
export type PlaySectionId =
  | 'resources'
  | 'attacks'
  | 'actions'
  | 'combat-options'
  | 'spellcasting'
  | 'granted-spells';

/** The order the sections are drawn in until the player moves one (DS PlaySection). */
export const DEFAULT_SECTION_ORDER: readonly PlaySectionId[] = [
  'resources',
  'attacks',
  'actions',
  'combat-options',
  'spellcasting',
  'granted-spells',
];

const play = devicePrefFamily(PLAY_PREFIX);
const readRaw = play.read;
const writeRaw = play.write;
const subscribe = play.subscribe;

/** Reorder mode's own listeners: it is in memory only, so storage never touches it. */
const reorderListeners = new Set<() => void>();

function subscribeReorder(onChange: () => void): () => void {
  reorderListeners.add(onChange);
  return () => {
    reorderListeners.delete(onChange);
  };
}

/** Whether the saving throws strip shows on Play. Defaults to `false`. */
export function isShowSaves(): boolean {
  return showSavesPref.get();
}

/** Shows or hides the saving throws strip on Play, for every character. */
export function setShowSaves(on: boolean): void {
  showSavesPref.set(on);
}

/**
 * Said as the strip comes or goes from a control that does not say it itself
 * (the header menu, which closes; the strip's Hide, which goes with it).
 */
export function showSavesSpeech(on: boolean): string {
  return on ? 'Saving throws shown on Play' : 'Saving throws hidden from Play';
}

/** Whether the saving throws strip shows, re-rendering when it changes here or in another tab. */
export function useShowSaves(): boolean {
  return showSavesPref.use();
}

/**
 * Whether this character's spell filter panel is open: closed until the player
 * opens it, then kept, so one who filters by level opens it once (an owner
 * decision, 2026-12-06). Anything but "1" reads as closed.
 */
export function isSpellFiltersOpen(charId: string): boolean {
  return readRaw(spellFiltersKey(charId)) === '1';
}

/** Opens or closes this character's spell filter panel; closed leaves no key. */
export function setSpellFiltersOpen(charId: string, open: boolean): void {
  writeRaw(spellFiltersKey(charId), open ? '1' : null);
}

/** Whether this character's spell filter panel is open, re-rendering when that changes here or in another tab. */
export function useSpellFiltersOpen(charId: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => isSpellFiltersOpen(charId),
    () => false,
  );
}

/**
 * The section ids a stored value names. Anything else (a hand-edited key,
 * unreadable JSON, a list holding other things) reads as nothing folded, or
 * as the strings it does hold.
 */
function parseCollapsed(raw: string | null): readonly string[] {
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((id): id is string => typeof id === 'string'))];
  } catch {
    return [];
  }
}

/** The Play sections this character has folded. */
export function collapsedSections(charId: string): ReadonlySet<string> {
  return new Set(parseCollapsed(readRaw(collapsedKey(charId))));
}

/** Folds or unfolds one of a character's Play sections; nothing folded leaves no key. */
export function setSectionCollapsed(charId: string, section: string, collapsed: boolean): void {
  const ids = new Set(parseCollapsed(readRaw(collapsedKey(charId))));
  if (collapsed) ids.add(section);
  else ids.delete(section);
  writeRaw(collapsedKey(charId), ids.size === 0 ? null : JSON.stringify([...ids].sort()));
}

/**
 * The Play sections this character has folded, re-rendering when that changes
 * here or in another tab. The stored text is the snapshot, so the set is new
 * only when the text is.
 */
export function useCollapsedSections(charId: string): ReadonlySet<string> {
  const raw = useSyncExternalStore(
    subscribe,
    () => readRaw(collapsedKey(charId)),
    () => null,
  );
  return useMemo(() => new Set(parseCollapsed(raw)), [raw]);
}

const isSectionId = (id: unknown): id is PlaySectionId =>
  typeof id === 'string' && (DEFAULT_SECTION_ORDER as readonly string[]).includes(id);

/**
 * The order a stored value names, always every section once. What it cannot
 * use (unreadable JSON, something other than a list, an id no section has, a
 * second copy of one) is dropped, and a section it leaves out, such as one a
 * later version adds, goes after the rest in its usual place among them.
 */
function parseSectionOrder(raw: string | null): PlaySectionId[] {
  let named: PlaySectionId[] = [];
  if (raw !== null) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) named = [...new Set(parsed.filter(isSectionId))];
    } catch {
      // Read as no order at all.
    }
  }
  return [...named, ...DEFAULT_SECTION_ORDER.filter((id) => !named.includes(id))];
}

const isDefaultOrder = (order: readonly PlaySectionId[]) =>
  order.every((id, i) => id === DEFAULT_SECTION_ORDER[i]);

/** The order this character's Play sections are drawn in, every section once. */
export function sectionOrder(charId: string): PlaySectionId[] {
  return parseSectionOrder(readRaw(sectionOrderKey(charId)));
}

/**
 * Keeps an order for this character's Play sections. The whole order, drawn
 * or not, so a card that comes back comes back where it was. The usual order
 * leaves no key.
 */
export function setSectionOrder(charId: string, order: readonly PlaySectionId[]): void {
  const whole = parseSectionOrder(JSON.stringify(order));
  writeRaw(sectionOrderKey(charId), isDefaultOrder(whole) ? null : JSON.stringify(whole));
}

/** Puts this character's Play sections back in the usual order. */
export function resetSectionOrder(charId: string): void {
  writeRaw(sectionOrderKey(charId), null);
}

/**
 * The order with `id` swapped for the section drawn next to it, `by` places
 * up or down among those `drawn`. Each takes the other's place in the whole
 * order, so a section not drawn between them stays where it was. Unchanged
 * when `id` is not drawn or is already at that end.
 */
export function movedSectionOrder(
  order: readonly PlaySectionId[],
  drawn: readonly PlaySectionId[],
  id: PlaySectionId,
  by: -1 | 1,
): PlaySectionId[] {
  const next = [...order];
  const at = drawn.indexOf(id);
  const other = at === -1 ? undefined : drawn[at + by];
  const i = next.indexOf(id);
  const j = other === undefined ? -1 : next.indexOf(other);
  if (other === undefined || i === -1 || j === -1) return next;
  next[i] = other;
  next[j] = id;
  return next;
}

/**
 * The order this character's Play sections are drawn in, re-rendering when it
 * changes here or in another tab. The stored text is the snapshot, so the list
 * is new only when the text is.
 */
export function useSectionOrder(charId: string): readonly PlaySectionId[] {
  const raw = useSyncExternalStore(
    subscribe,
    () => readRaw(sectionOrderKey(charId)),
    () => null,
  );
  return useMemo(() => parseSectionOrder(raw), [raw]);
}

/**
 * Reorder mode: whether Play's cards show their Move up and Move down. Only in
 * memory, for this tab: the Play tab turns it off as it opens and as it
 * closes, so it never outlives the visit it was turned on in. `opener` is the
 * control it was turned on from, which Done gives focus back to.
 */
let reorder: { on: boolean; opener: HTMLElement | null } = { on: false, opener: null };

/** Whether Play's cards are in reorder mode. */
export function isReorderMode(): boolean {
  return reorder.on;
}

/** Turns reorder mode on (from `opener`, which takes focus back from Done) or off. */
export function setReorderMode(on: boolean, opener: HTMLElement | null = null): void {
  if (reorder.on === on && (!on || reorder.opener === opener)) return;
  reorder = { on, opener: on ? opener : null };
  for (const listener of [...reorderListeners]) listener();
}

/** The control reorder mode was turned on from, while it is on. */
export function reorderOpener(): HTMLElement | null {
  return reorder.opener;
}

/**
 * Said as reorder mode comes or goes from a control that does not say it
 * itself (the header menu, which closes; Done, which goes with the mode).
 */
export function reorderSpeech(on: boolean): string {
  return on ? "Move buttons shown on Play's cards" : "Move buttons hidden from Play's cards";
}

/** Whether Play's cards are in reorder mode, re-rendering when that changes. */
export function useReorderMode(): boolean {
  return useSyncExternalStore(subscribeReorder, isReorderMode, () => false);
}

/**
 * Drops every Play key a deleted character left. Guarded, since the character
 * is already gone by the time this runs and a blocked storage must not turn
 * that into a failure.
 */
export function forgetPlayPrefs(charId: string): void {
  play.forget(playKeyPrefix(charId));
}
