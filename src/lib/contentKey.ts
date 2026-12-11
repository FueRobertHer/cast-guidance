/**
 * Whether two versions of a character hold the same content, by a key that
 * ignores what says nothing about the character. The repositories, the save
 * journal and the session compare content on every read and save, so this is
 * loaded at boot. What differs, in words, is `docDiff.ts`: apart from this,
 * so the session loads it only when a save is recorded in history (ARCH-16).
 */
import { addedSpellsOf } from '@/engine/effects/addedSpells';
import type { ActiveEffect, CharacterDoc, KeptEffect, PlayState } from '@/engine/types';

/**
 * Bookkeeping that says nothing about the character itself. `revision` is the
 * stored row's write token (see `CharacterRow` in src/db/db.ts). The
 * repository strips it from every read, but a history row, journal entry or
 * export written by an older build can still carry it.
 */
const IGNORED_TOP = [
  'id',
  'createdAt',
  'updatedAt',
  'schemaVersion',
  'homebrewDeps',
  'revision',
] as const;

/** JSON with every object's keys in order, so key order never makes two values differ. */
export function sortedJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v !== null && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : v,
  );
}

/**
 * A comparison key for a document's content. Key order, the bookkeeping fields,
 * and zero-valued entries the sheet treats as absent are ignored: the session's
 * copy keeps the `updatedAt` it loaded while the stored row gets a fresh stamp,
 * and ticking a resource pip then unticking it leaves `{used: 0}` where there
 * was no entry, so raw JSON calls two identical characters different.
 *
 * `hpInitialized` stays in: it decides whether current HP keeps following the
 * maximum, so a snapshot that differs there is not the same character.
 *
 * The save journal hashes this to recognise the stored row a snapshot was
 * built on (see `contentHash` in src/stores/saveJournal.ts). Hashes written by
 * the previous app are compared by the next one, so changing what this key
 * includes makes an edit cut off by the update reload drop instead of replay.
 */
export function contentKey(doc: CharacterDoc, revision?: string): string {
  const clone: Record<string, unknown> = { ...doc };
  for (const k of IGNORED_TOP) delete clone[k];
  // The key a build from before `revision` was ignored computed for a row
  // that held one; only the journal asks for it (see `contentHash`).
  if (revision !== undefined) clone.revision = revision;
  const p = doc.play;
  const slots = [...p.slotsSpent];
  while (slots.length > 0 && slots[slots.length - 1] === 0) slots.pop();
  clone.play = {
    ...p,
    slotsSpent: slots,
    hitDiceSpent: Object.fromEntries(Object.entries(p.hitDiceSpent).filter(([, n]) => n !== 0)),
    resources: p.resources
      .filter((r) => r.used !== 0)
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)),
    conditions: p.conditions
      .map((c) => ({ id: c.id, level: c.level ?? 0 }))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    // Older documents predate the turn tracker; absent means nothing used, and
    // no extra box used reads as none listed.
    turn: turnKey(p.turn),
    // Absent on older documents, which are left exactly as saved: settled.
    hpInitialized: p.hpInitialized !== false,
  };
  // None in play reads as absent, so a document from before effects keeps its key.
  if (effectsInPlay(doc).length === 0) delete (clone.play as Record<string, unknown>).activeEffects;
  // None kept reads as absent too.
  if (keptOf(doc).length === 0) delete clone.keptEffects;
  // No spells added reads as absent, as a character from before them.
  if (addedSpellsOf(doc).length === 0) delete clone.addedSpells;
  // Optional class features off reads as absent, as a character from before them.
  if (doc.optionalClassFeatures !== true) delete clone.optionalClassFeatures;
  // No HP rule of its own keys as "average", as it always has, so the save
  // journal still knows rows from before; one chosen keys apart, an average
  // too, since the app's rule may say otherwise.
  clone.hpMethod =
    doc.hpMethod === undefined
      ? 'average'
      : doc.hpMethod === 'average'
        ? 'own average'
        : doc.hpMethod;
  // No rules of its own reads as absent, as a character from before them.
  // Only an empty set, as taking back the last own rule leaves none; an
  // unreadable value (null from an import) hashes as it is, never throws.
  if (
    doc.tableRules === undefined ||
    (typeof doc.tableRules === 'object' &&
      doc.tableRules !== null &&
      Object.keys(doc.tableRules).length === 0)
  ) {
    delete clone.tableRules;
  }
  // Unpinned, blank campaign, empty containers/log, and blank bio all read as
  // absent so equivalent docs match and older documents keep their exact key.
  if (doc.pinned !== true) delete clone.pinned;
  if (
    doc.campaign === undefined ||
    (typeof doc.campaign === 'string' && doc.campaign.trim() === '')
  ) {
    delete clone.campaign;
  }
  if (
    doc.containers === undefined ||
    (Array.isArray(doc.containers) && doc.containers.length === 0)
  ) {
    delete clone.containers;
  }
  if (
    doc.campaignLog === undefined ||
    (Array.isArray(doc.campaignLog) && doc.campaignLog.length === 0)
  ) {
    delete clone.campaignLog;
  }
  if (doc.bio === undefined) {
    delete clone.bio;
  } else if (typeof doc.bio === 'object' && doc.bio !== null && !Array.isArray(doc.bio)) {
    const kept = Object.entries(doc.bio as Record<string, unknown>).filter(
      ([, v]) => v !== undefined && !(typeof v === 'string' && v.trim() === ''),
    );
    if (kept.length === 0) delete clone.bio;
    else clone.bio = Object.fromEntries(kept);
  }
  return sortedJson(clone);
}

/** The turn as the key reads it: an empty `extra` is none, in any order. */
function turnKey(turn: PlayState['turn']) {
  const { extra, ...slices } = turn ?? { action: false, bonus: false, reaction: false };
  return extra === undefined || extra.length === 0
    ? slices
    : { ...slices, extra: [...extra].sort() };
}

export function sameContent(a: CharacterDoc, b: CharacterDoc): boolean {
  return contentKey(a) === contentKey(b);
}

/** The effects in play, none when absent; a stored entry with no name reads as "effect". */
export function effectsInPlay(doc: CharacterDoc): ActiveEffect[] {
  const list: unknown = doc.play.activeEffects;
  // An imported document is only checked when derived, so take what is an object.
  return Array.isArray(list)
    ? list.filter((e): e is ActiveEffect => e !== null && typeof e === 'object')
    : [];
}

/** The effects described and kept, none when absent; taken as stored, as effects in play are. */
export function keptOf(doc: CharacterDoc): KeptEffect[] {
  const list: unknown = doc.keptEffects;
  return Array.isArray(list)
    ? list.filter((e): e is KeptEffect => e !== null && typeof e === 'object')
    : [];
}
