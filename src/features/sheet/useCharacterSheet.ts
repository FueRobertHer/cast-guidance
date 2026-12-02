import { useEffect, useMemo, useRef } from 'react';
import { engineContextFor } from '@/data5e/engineAdapter';
import { type AsyncStatus, useRegistryState } from '@/data5e/hooks';
import { hasHomebrewCondition } from '@/engine/conditions';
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
import { useAppTableRules } from '@/stores/tableRules';
import { type CharacterDataState, useCharacterData } from './useCharacterData';

export interface CharacterSheetState {
  doc: CharacterDoc | null;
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
 * its numbers, not inputs to them. A change to only these (and to the effects
 * in play, which the build alone leaves out) keeps the build alone as it was.
 * A field is listed only once the engine is known not to read it; one left
 * off costs an extra derive, never a stale sheet. Known today by reading the
 * engine: only `derive.ts` reads `doc.play`, and only the effects in play,
 * conditions, hit points and concentration. Adding a read of one of these
 * means taking it off this list; the tripwire in `useCharacterSheet.test.tsx`
 * catches one on the paths its small fixture takes, not every path.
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

/** The build alone, with what it was derived from. */
interface KeptBuild {
  key: string;
  registry: unknown;
  appRules: unknown;
  built: DerivedSheet;
}

/**
 * What the build alone (`deriveSheet` with `active: false`) is derived from:
 * the whole doc but its edit time, the effects in play and the play fields no
 * derive reads.
 */
function buildKey(doc: CharacterDoc): string {
  const { activeEffects: _inPlay, ...play } = doc.play;
  for (const field of PLAY_NOT_DERIVED) delete play[field];
  return JSON.stringify({ ...doc, updatedAt: undefined, play });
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

  // The build alone, kept across the play changes it does not read (a slot
  // spent, an effect started), so those derive the sheet once, not twice.
  const kept = useRef<KeptBuild | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: rev tracks doc mutations
  const sheets = useMemo(() => {
    if (doc === null || registry === null || !dataReady) {
      kept.current = null;
      return null;
    }
    // The character's own view, as the layout's provider gives every tab.
    const context = engineContextFor(registry, appRules, doc);
    const sheet = deriveSheet(doc, context);
    // A homebrew condition counts as an effect in play does, so the build alone
    // is worked out for it too, and what it lowered wears the red edge.
    const inPlay =
      (doc.play.activeEffects ?? []).length > 0 || hasHomebrewCondition(doc.play.conditions);
    if (!inPlay) return { sheet, built: sheet };
    const key = buildKey(doc);
    const was = kept.current;
    if (was !== null && was.key === key && was.registry === registry && was.appRules === appRules) {
      return { sheet, built: was.built };
    }
    const built = deriveSheet(doc, context, { active: false });
    kept.current = { key, registry, appRules, built };
    return { sheet, built };
  }, [doc, registry, rev, dataReady, appRules]);
  const sheet = sheets?.sheet ?? null;

  // While a character is still being built (HP never manually touched),
  // currentHp tracks the derived max — so leveling up keeps you at full.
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
