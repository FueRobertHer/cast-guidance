import { builtInConditionId } from './conditionNames';
import { CHARACTER_SCHEMA_VERSION, type CharacterDoc } from './types';

/**
 * Ordered migrations; index N migrates schemaVersion N -> N+1.
 *
 * The save journal (src/stores/saveJournal.ts) matches a stored row to the
 * snapshot it journaled by a hash of the row's content, computed by the app
 * that wrote it. A step that changes the content of an existing row makes
 * those hashes miss after the update reload, so an edit cut off by that one
 * reload is dropped instead of replayed. Safe, but worth knowing. The repairs
 * below, which run on every read, do the same to a document they change.
 */
const MIGRATIONS: Array<(doc: Record<string, unknown>) => Record<string, unknown>> = [
  // v1 is current — future steps append here.
];

export class MigrationError extends Error {}

/** Run on every load and import. Throws only if the doc is beyond this app. */
export function migrateCharacter(raw: unknown): CharacterDoc {
  if (raw === null || typeof raw !== 'object') {
    throw new MigrationError('not a character document');
  }
  let doc = raw as Record<string, unknown>;
  const version = typeof doc.schemaVersion === 'number' ? doc.schemaVersion : 1;
  if (version > CHARACTER_SCHEMA_VERSION) {
    throw new MigrationError(
      `character schema v${version} is newer than this app supports (v${CHARACTER_SCHEMA_VERSION})`,
    );
  }
  for (let v = version; v < CHARACTER_SCHEMA_VERSION; v++) {
    const step = MIGRATIONS[v - 1];
    if (step === undefined) throw new MigrationError(`missing migration from v${v}`);
    doc = step(doc);
    doc.schemaVersion = v + 1;
  }
  return fixExtraActionKinds(fixConditionIds(doc).doc) as unknown as CharacterDoc;
}

/** A condition held under another spelling of a built-in one's id, and what became of it. */
export interface ConditionIdFix {
  /** The id as the document held it ("exhaustion"). */
  from: string;
  /** The id as the sheet spells it ("Exhaustion"). */
  to: string;
  /** The document held `to` as well, so this entry was dropped rather than renamed. */
  dropped?: true;
}

const idOf = (c: unknown): string | undefined =>
  c !== null && typeof c === 'object' && typeof (c as { id?: unknown }).id === 'string'
    ? (c as { id: string }).id
    : undefined;

/** The id `c` should hold, when it holds a built-in condition's under another spelling. */
function wrongId(c: unknown): { from: string; to: string } | undefined {
  const from = idOf(c);
  const to = from === undefined ? undefined : builtInConditionId(from);
  return to === undefined || to === from ? undefined : { from: from as string, to };
}

/**
 * Built-in conditions under the ids the sheet spells them with. The app always
 * stores them so; a character written by hand or by another tool, then
 * imported, may not ("exhaustion"), and the sheet looks the rules up by exact
 * id, so such a condition counted for nothing. A repair rather than a version
 * step: it runs on every read and changes nothing in a document that is right.
 *
 * Where the document also holds the right id, that entry is kept, as the one
 * the sheet was counting, and the other is dropped, so no number moves. A
 * renamed entry keeps its level and switch. Homebrew names stay as written,
 * and a shape this does not expect is left alone, never thrown on: the list
 * reads stored rows before anything checks them. Returns `doc` itself when
 * there is nothing to fix, and never changes it.
 */
export function fixConditionIds(doc: Record<string, unknown>): {
  doc: Record<string, unknown>;
  fixes: ConditionIdFix[];
} {
  const play = doc.play;
  if (play === null || typeof play !== 'object' || Array.isArray(play)) return { doc, fixes: [] };
  const conditions: unknown = (play as Record<string, unknown>).conditions;
  if (!Array.isArray(conditions) || !conditions.some((c) => wrongId(c) !== undefined)) {
    return { doc, fixes: [] };
  }
  const held = new Set<string>(
    conditions.flatMap((c) => {
      const id = idOf(c);
      return id !== undefined && builtInConditionId(id) === id ? [id] : [];
    }),
  );
  const fixes: ConditionIdFix[] = [];
  const fixed: unknown[] = [];
  for (const c of conditions) {
    const wrong = wrongId(c);
    if (wrong === undefined) {
      fixed.push(c);
    } else if (held.has(wrong.to)) {
      fixes.push({ ...wrong, dropped: true });
    } else {
      held.add(wrong.to);
      fixes.push(wrong);
      fixed.push({ ...(c as Record<string, unknown>), id: wrong.to });
    }
  }
  return { doc: { ...doc, play: { ...play, conditions: fixed } }, fixes };
}

/**
 * What + Effect's "One more" wrote for a bonus action and a reaction before
 * a part said which slot it gives one more of (`economy`): its note, and how
 * its label ends ("Ember reaction"). Both are the builder's own words
 * (`describedEffect.ts`, whose tests hold them to these). A Workshop author
 * can type any note, so the label must end the builder's way too.
 */
const OLD_EXTRA: ReadonlyMap<unknown, { economy: 'bonus' | 'reaction'; labelEnd: string }> =
  new Map([
    ['one more bonus action each turn', { economy: 'bonus', labelEnd: ' bonus action' }],
    ['one more reaction each turn', { economy: 'reaction', labelEnd: ' reaction' }],
  ]);

const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

/** The part with the slot its words name, or the part itself when it needs none. */
function fixExtraPart(part: unknown): unknown {
  if (!isRecord(part) || part.kind !== 'extraAction' || part.economy !== undefined) return part;
  const old = OLD_EXTRA.get(part.note);
  return old !== undefined && typeof part.label === 'string' && part.label.endsWith(old.labelEnd)
    ? { ...part, economy: old.economy }
    : part;
}

/** Each effect with its parts fixed, or the list itself when none needed it. */
function fixExtraEffects(list: unknown): unknown {
  if (!Array.isArray(list)) return list;
  let changed = false;
  const fixed = list.map((e: unknown) => {
    if (!isRecord(e) || !Array.isArray(e.parts)) return e;
    const was: unknown[] = e.parts;
    const parts = was.map(fixExtraPart);
    if (parts.every((p, i) => p === was[i])) return e;
    changed = true;
    return { ...e, parts };
  });
  return changed ? fixed : list;
}

/**
 * One more bonus action or reaction that a described effect gives, in play
 * or kept, saying so (`economy`), so This turn marks its tile for its slot
 * and not as an action. An effect described before parts said so held it
 * only in its words; the rest (Haste, one more action, anything this does
 * not recognize) is an action, as a part without `economy` is. A repair
 * like `fixConditionIds`: it runs on every read, never throws on a shape it
 * does not expect, and returns `doc` itself when there is nothing to fix.
 */
export function fixExtraActionKinds(doc: Record<string, unknown>): Record<string, unknown> {
  let out = doc;
  const play = doc.play;
  if (isRecord(play)) {
    const effects = fixExtraEffects(play.activeEffects);
    if (effects !== play.activeEffects) out = { ...out, play: { ...play, activeEffects: effects } };
  }
  const kept = fixExtraEffects(doc.keptEffects);
  if (kept !== doc.keptEffects) out = { ...out, keptEffects: kept };
  return out;
}
