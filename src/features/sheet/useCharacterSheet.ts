import { useEffect, useMemo } from 'react';
import { engineContextFor } from '@/data5e/engineAdapter';
import { type AsyncStatus, useRegistryState } from '@/data5e/hooks';
import { conditionMaxHp, hasHomebrewCondition } from '@/engine/conditions';
import { deriveSheet } from '@/engine/derive';
import type { CharacterDoc, DerivedSheet } from '@/engine/types';
import {
  type CharacterLoadStatus,
  type CharacterSaveStatus,
  type CharacterSessionState,
  characterSessionStore,
  type DocUpdater,
  useCharacterSession,
} from '@/stores/characterSession';
import { notify } from '@/stores/notices';
import { useAppTableRules } from '@/stores/tableRules';
import { conditionsInForce } from './effectsInPlay';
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

/** A derive warning that an entry the character has was not found (`Race not found: …`). */
const NOT_FOUND = / not found: /;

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

  // biome-ignore lint/correctness/useExhaustiveDependencies: rev tracks doc mutations
  const sheets = useMemo(() => {
    if (doc === null || registry === null || !dataReady) return null;
    // The character's own view, as the layout's provider gives every tab.
    const context = engineContextFor(registry, appRules, doc);
    const sheet = deriveSheet(doc, context);
    // A homebrew condition counts as an effect in play does, so the build alone
    // is worked out for it too, and what it lowered wears the red edge.
    const inPlay =
      (doc.play.activeEffects ?? []).length > 0 || hasHomebrewCondition(doc.play.conditions);
    return { sheet, built: inPlay ? deriveSheet(doc, context, { active: false }) : sheet };
  }, [doc, registry, rev, dataReady, appRules]);
  const sheet = sheets?.sheet ?? null;

  // While a character is still being built (HP never manually touched),
  // currentHp tracks the derived max — so leveling up keeps you at full.
  // The first time the player damages/heals HP in play, it locks (see PlayTab).
  // Never affects saved characters (hpInitialized === undefined).
  // Automatic, since the sheet does this by itself: it never raises a save
  // conflict with another tab, and is not saved over another tab's copy
  // until the person edits (see `scheduleSave` in the session).
  //
  // Hit points never sit above the maximum in play, whatever lowered it: a
  // build change, 2014 exhaustion's halving, an import. Held to it here, on
  // every tab, as the sheet derives, and automatically for the same reasons,
  // with a notice saying so. Not while an entry the character has is missing
  // (a class still landing, a homebrew pack switched off), which derives a
  // maximum too low: cutting to it would lose hit points for good.
  useEffect(() => {
    if (doc === null || sheet === null) return;
    const set = (hp: number) =>
      characterSessionStore.getState().update(
        (d) => {
          d.play.currentHp = hp;
        },
        undefined,
        { automatic: true },
      );
    if (doc.play.hpInitialized === false) {
      if (doc.play.currentHp !== sheet.maxHp.value) set(sheet.maxHp.value);
      return;
    }
    if (sheet.classDataMissing || sheet.warnings.some((w) => NOT_FOUND.test(w))) return;
    const immune = sheet.conditionImmunities;
    const max = conditionMaxHp(
      sheet.maxHp.value,
      conditionsInForce(doc.play.conditions, immune),
      doc.rulesVersion,
      { immune },
    ).value;
    if (doc.play.currentHp > max) {
      const was = doc.play.currentHp;
      set(max);
      notify({
        title: 'HP held to your maximum',
        detail: `Was ${String(was)}. Your maximum is ${String(max)} now.`,
        tone: 'info',
      });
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
