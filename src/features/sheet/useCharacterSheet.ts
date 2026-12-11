import { useEffect, useMemo, useRef } from 'react';
import { engineContextFor } from '@/data5e/engineAdapter';
import { type AsyncStatus, useRegistryState } from '@/data5e/hooks';
import type { EntityRegistry } from '@/data5e/normalize';
import { hasHomebrewCondition } from '@/engine/conditions';
import { outsideFreeRules } from '@/engine/dataNeeds';
import { deriveSheet } from '@/engine/derive';
import type { CharacterDoc, DerivedSheet, PlayState } from '@/engine/types';
import {
  type CharacterLoadStatus,
  type CharacterSaveStatus,
  type CharacterSessionState,
  characterSessionStore,
  type DocUpdater,
  useCharacterSession,
} from '@/stores/characterSession';
import { type AppTableRules, useAppTableRules } from '@/stores/tableRules';
import { type CharacterDataState, useCharacterData } from './useCharacterData';

export interface CharacterSheetState {
  doc: CharacterDoc | null;
  /**
   * The doc's derived sheet. The same object across a change no derive reads
   * (a slot spent, a coin counted: `PLAY_NOT_DERIVED`), so a memo or an effect
   * that reads the doc as well depends on the doc, not on the sheet changing,
   * and nothing writes into it.
   */
  sheet: DerivedSheet | null;
  /**
   * The sheet without the effects in play (Bless, Rage): what the build alone
   * makes, for telling which numbers an effect raised. The same object as
   * `sheet` while none are in play; absent where a test leaves it out, which
   * reads as the same.
   */
  built?: DerivedSheet | null;
  loadStatus: CharacterLoadStatus;
  missing: boolean;
  /**
   * What the character is built on that the free rules leave out, by name
   * (`outsideFreeRules`): while there is any, `sheet` stays null and the
   * layout shows a locked card in place of the tabs. Absent where a test
   * leaves it out, which reads as none.
   */
  locked?: readonly string[];
  error: string | null;
  saveStatus: CharacterSaveStatus;
  update: DocUpdater;
  /** Put back an earlier snapshot as its own history entry (an undo, a restore). */
  restore: CharacterSessionState['restore'];
  retryLoad: () => void;
  /**
   * The game data the sheet is derived from. Until it is here `sheet` stays
   * null, and an `error` is the difference between waiting for it and never
   * getting it (not downloaded, and offline or failing). That includes this
   * character's class files and equipped gear, not only the essentials.
   */
  data: {
    status: AsyncStatus;
    error: string | null;
    retry: () => void;
    equipment?: CharacterDataState['equipment'];
  };
}

/**
 * The play fields `deriveSheet` never reads: counters the sheet shows beside
 * its numbers, not inputs to them. A change to only these keeps the sheet and
 * the build alone as they were, the same objects, so a tap on one derives
 * nothing (`deriveInputKey`); a change to the effects in play as well, which
 * the build alone leaves out, keeps the build alone. A field is listed only
 * once the engine is known not to read it: one left off costs an extra
 * derive, but one listed that a derive reads leaves the sheet stale. Known
 * today by reading the engine: only `derive.ts` reads `doc.play`, and only
 * the effects in play, conditions, hit points and concentration. Adding a
 * read of one of these means taking it off this list; the tripwires in
 * `useCharacterSheet.test.tsx` catch one on the paths their fixtures take (a
 * small one always, the bench's two characters with `BENCH_RELEASE` set), not
 * every path.
 */
export const PLAY_NOT_DERIVED = [
  'tempHp',
  'tempHpFrom',
  'hitDiceSpent',
  'slotsSpent',
  'pactSlotsSpent',
  'arcanumUsed',
  'foretold',
  'deathSaves',
  'resources',
  'inspiration',
  'currency',
  'xp',
  'turn',
  'weaponExtras',
] as const satisfies readonly (keyof PlayState)[];

/**
 * The sheets last derived for a character, with what they were derived from,
 * so the next change that leaves all of that as it was reuses them
 * (`deriveSheets`).
 */
interface KeptSheets {
  /** `deriveInputKey` of the doc they were derived from. */
  key: string;
  registry: EntityRegistry;
  appRules: AppTableRules;
  sheet: DerivedSheet;
  /** The build alone: `sheet` itself while nothing is in play. */
  built: DerivedSheet;
  /**
   * The build alone last worked out, with its own key (`buildKey`), kept while
   * nothing is in play too, for the next effect started.
   */
  build: { key: string; built: DerivedSheet } | null;
}

/**
 * The doc as a derive reads it: all of it but its edit time, its portrait (no
 * derive reads either) and the play fields in `PLAY_NOT_DERIVED`, and without
 * the effects in play too where `effects` is false. A string, since the
 * session clones the doc on every edit, so no object in it is the one before.
 */
function inputKey(doc: CharacterDoc, effects: boolean): string {
  const play: Partial<PlayState> = { ...doc.play };
  for (const field of PLAY_NOT_DERIVED) delete play[field];
  if (!effects) delete play.activeEffects;
  return JSON.stringify({ ...doc, updatedAt: undefined, avatar: undefined, play });
}

/** What the sheet is derived from: two docs with one key derive the same sheet. */
export const deriveInputKey = (doc: CharacterDoc): string => inputKey(doc, true);

/** What the build alone (`deriveSheet` with `active: false`) is derived from. */
const buildKey = (doc: CharacterDoc): string => inputKey(doc, false);

/**
 * The sheet and the build alone for `doc`. A change that leaves the doc's
 * `deriveInputKey`, the game data and the app's table rules as `was` had them
 * (a slot spent, a coin counted) gets `was` itself back and derives nothing;
 * any other derives the sheet again, and the build alone only when its own
 * key moved too. Every consumer gets the same objects back, so none may write
 * into a derived sheet; none does.
 */
export function deriveSheets(
  doc: CharacterDoc,
  registry: EntityRegistry,
  appRules: AppTableRules,
  was: KeptSheets | null,
): KeptSheets {
  const key = deriveInputKey(doc);
  const same = was !== null && was.registry === registry && was.appRules === appRules;
  if (same && was.key === key) return was;
  // The character's own view, as the layout's provider gives every tab.
  const context = engineContextFor(registry, appRules, doc);
  const sheet = deriveSheet(doc, context);
  const kept = same ? was.build : null;
  // A homebrew condition counts as an effect in play does, so the build alone
  // is worked out for it too, and what it lowered wears the red edge.
  const inPlay =
    (doc.play.activeEffects ?? []).length > 0 || hasHomebrewCondition(doc.play.conditions);
  if (!inPlay) return { key, registry, appRules, sheet, built: sheet, build: kept };
  const builtKey = buildKey(doc);
  const build =
    kept !== null && kept.key === builtKey
      ? kept
      : { key: builtKey, built: deriveSheet(doc, context, { active: false }) };
  return { key, registry, appRules, sheet, built: build.built, build };
}

/** Load the character for a route id and derive its sheet reactively. */
export function useCharacterSheet(id: string | undefined): CharacterSheetState {
  const registryState = useRegistryState(['essentials']);
  const registry = registryState.registry;
  const sessionDoc = useCharacterSession((s) => s.doc);
  const rev = useCharacterSession((s) => s.rev);
  const requestedId = useCharacterSession((s) => s.requestedId);
  const loadStatus = useCharacterSession((s) => s.loadStatus);
  const error = useCharacterSession((s) => s.loadError);
  const saveStatus = useCharacterSession((s) => s.saveStatus);
  const saveCharacterId = useCharacterSession((s) => s.saveCharacterId);
  const routeLoadStatus = id !== undefined && requestedId === id ? loadStatus : 'loading';

  const doc =
    id !== undefined && requestedId === id && routeLoadStatus === 'ready' && sessionDoc?.id === id
      ? sessionDoc
      : null;

  useEffect(() => {
    if (id === undefined) return;
    void characterSessionStore.getState().load(id);
    return () => {
      void characterSessionStore
        .getState()
        .flush(id)
        .catch(() => undefined);
    };
  }, [id]);

  const characterData = useCharacterData(doc, registry, rev);
  const dataReady = characterData.status === 'ready';
  // The app's table rules: choosing one in Settings re-derives every sheet.
  const appRules = useAppTableRules();

  // Built on content the free rules leave out: no sheet at all, so no wrong
  // number is shown, and none a rest or a heal could save.
  // biome-ignore lint/correctness/useExhaustiveDependencies: rev tracks doc mutations
  const locked = useMemo(
    () =>
      doc === null || registry === null || !dataReady
        ? []
        : outsideFreeRules(doc, engineContextFor(registry, undefined, doc)),
    [doc, registry, rev, dataReady],
  );
  const isLocked = locked.length > 0;

  // The sheets last derived: a change no derive reads (a slot spent) derives
  // nothing, and one the build alone leaves out (an effect started) derives
  // the sheet alone.
  const kept = useRef<KeptSheets | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: rev tracks doc mutations
  const sheets = useMemo(() => {
    if (doc === null || registry === null || !dataReady || isLocked) {
      kept.current = null;
      return null;
    }
    kept.current = deriveSheets(doc, registry, appRules, kept.current);
    return kept.current;
  }, [doc, registry, rev, dataReady, appRules, isLocked]);
  const sheet = sheets?.sheet ?? null;

  // While a character is still being built (HP never manually touched),
  // currentHp tracks the derived max, so leveling up keeps you at full.
  // The first time the player damages/heals HP in play, it locks (see PlayTab).
  // Never affects saved characters (hpInitialized === undefined).
  // Automatic, since the sheet does this by itself: it never raises a save
  // conflict with another tab, and is not saved over another tab's copy
  // until the person edits (see `scheduleSave` in the session).
  useEffect(() => {
    if (doc === null || sheet === null) return;
    if (doc.play.hpInitialized === false && doc.play.currentHp !== sheet.maxHp.value) {
      characterSessionStore.getState().update(
        (d) => {
          d.play.currentHp = sheet.maxHp.value;
        },
        undefined,
        { automatic: true },
      );
    }
  }, [doc, sheet]);

  return {
    doc,
    sheet,
    built: sheets?.built ?? null,
    loadStatus: routeLoadStatus,
    missing: routeLoadStatus === 'missing',
    locked,
    error: requestedId === id ? error : null,
    saveStatus: saveCharacterId === id ? saveStatus : 'idle',
    update: characterSessionStore.getState().update,
    restore: characterSessionStore.getState().restore,
    retryLoad: () => {
      if (id !== undefined) void characterSessionStore.getState().load(id);
    },
    data: {
      // The essentials come first: nothing can say what else is missing without them.
      status: registryState.status === 'ready' ? characterData.status : registryState.status,
      error: registryState.status === 'ready' ? characterData.error : registryState.error,
      retry: () => {
        registryState.retry();
        characterData.retry();
      },
      equipment: characterData.equipment,
    },
  };
}
